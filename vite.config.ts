import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function toBidiSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map(toBidiSchema);
  const obj = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = k === 'type' && typeof v === 'string' ? v.toUpperCase() : toBidiSchema(v);
  }
  return out;
}

function geminiDevProxy(apiKey: string, mapsKey: string): Plugin {
  const BASE = 'https://generativelanguage.googleapis.com/v1beta';

  return {
    name: 'goldenhour-gemini-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();

        const isMapsRoute = req.url.startsWith('/api/hospitals/') || req.url.startsWith('/api/routes/');
        if (isMapsRoute && !mapsKey) {
          return sendJson(res, 500, { error: 'GOOGLE_MAPS_API_KEY missing in .env.local' });
        }
        if (!isMapsRoute && !apiKey) {
          return sendJson(res, 500, { error: 'GEMINI_API_KEY missing in .env.local' });
        }

        if (req.method !== 'POST') {
          return sendJson(res, 405, { error: 'Method not allowed' });
        }

        try {
          const body = await readJsonBody(req);

          // 1. Ephemeral Live token: Gemini 4 Live (BidiGenerateContentConstrained) first,
          //    then Gemini Live 1 (Live Interactions) fallback — no master key in browser!
          if (req.url === '/api/live-token') {
            const preferred = body.preferredModel === 'gemini-live-1' ? 'gemini-live-1' : 'gemini-4-live';
            const systemInstruction = String(body.systemInstruction ?? '');
            const tools = Array.isArray(body.tools) ? body.tools : [];

            const tryG4Live = async () => {
              const functionDeclarations = tools
                .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
                .map((t) => ({
                  name: String(t.name ?? ''),
                  description: String(t.description ?? ''),
                  parameters: toBidiSchema(t.parameters),
                }))
                .filter((t) => t.name);

              const setup: Record<string, unknown> = {
                model: 'models/gemini-4-live',
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: 'Fola' },
                    },
                  },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
              };
              if (systemInstruction.trim()) {
                setup.systemInstruction = { parts: [{ text: systemInstruction }] };
              }
              if (functionDeclarations.length) {
                setup.tools = [{ functionDeclarations }];
              }

              // Per docs: when field_mask is empty and bidiGenerateContentSetup is set,
              // the server uses THIS setup exclusively and ignores the client WS setup.
              const tokRes = await fetch(`${BASE}/auth_tokens`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                },
                body: JSON.stringify({
                  uses: 1,
                  bidiGenerateContentSetup: setup,
                }),
              });
              const txt = await tokRes.text();
              if (!tokRes.ok) return { ok: false as const, status: tokRes.status, detail: txt };
              const tok = JSON.parse(txt) as { name?: string };
              return {
                ok: true as const,
                payload: {
                  mode: 'bidi',
                  model: 'gemini-4-live',
                  authToken: tok.name,
                },
              };
            };

            const tryLive1 = async () => {
              const createRes = await fetch(`${BASE}/interactions`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                },
                body: JSON.stringify({
                  model: 'gemini-live-1',
                  store: false,
                  system_instruction: systemInstruction,
                  tools,
                  generation_config: {
                    thinking_level: 'low',
                    speech_config: [{ voice: 'Fola', language: 'en-US' }],
                  },
                }),
              });
              const interactionText = await createRes.text();
              if (!createRes.ok) return { ok: false as const, status: createRes.status, detail: interactionText };
              const interaction = JSON.parse(interactionText) as { id?: string };
              if (!interaction.id) return { ok: false as const, status: 502, detail: interactionText };

              const tokRes = await fetch(`${BASE}/interactions/${interaction.id}/auth_tokens`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                },
                body: JSON.stringify({}),
              });
              const tokText = await tokRes.text();
              if (!tokRes.ok) return { ok: false as const, status: tokRes.status, detail: tokText };
              const tok = JSON.parse(tokText) as { auth_token?: string; name?: string };
              return {
                ok: true as const,
                payload: {
                  mode: 'interactions',
                  model: 'gemini-live-1',
                  interactionId: interaction.id,
                  authToken: tok.auth_token ?? tok.name,
                },
              };
            };

            const attempts = preferred === 'gemini-live-1' ? [tryLive1, tryG4Live] : [tryG4Live, tryLive1];
            let lastErr: { status: number; detail: string } = { status: 502, detail: 'No live model available' };
            for (const fn of attempts) {
              const result = await fn();
              if (result.ok) return sendJson(res, 200, result.payload);
              lastErr = { status: result.status, detail: result.detail };
            }
            return sendJson(res, lastErr.status, {
              error: 'All Gemini Live models unavailable',
              detail: lastErr.detail,
            });
          }

          // 2. Structured clinical extraction fallback (gemini-helium via Interactions API)
          if (req.url === '/api/extract') {
            const transcript = String(body.transcript ?? '');
            const currentReport = JSON.stringify(body.currentReport ?? {});
            const systemInstruction = String(body.systemInstruction ?? '');

            const models = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-helium'];
            let lastStatus = 502;
            let lastDetail = '';
            for (const model of models) {
              const extRes = await fetch(`${BASE}/interactions`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                },
                body: JSON.stringify({
                  model,
                  store: false,
                  system_instruction: `${systemInstruction}\nReturn ONLY valid JSON matching the schema.`,
                  input: `Current handover JSON: ${currentReport}\nTranscript:\n${transcript}`,
                  response_format: {
                    type: 'text',
                    mime_type: 'application/json',
                    schema: {
                      type: 'object',
                      properties: {
                        report_updates: {
                          type: 'object',
                          properties: {
                            age_sex: { type: 'string' },
                            chief_symptom: { type: 'string' },
                            mechanism_onset: { type: 'string' },
                            breathing_consciousness: { type: 'string' },
                            injuries: { type: 'string' },
                            interventions: { type: 'string' },
                            allergies: { type: 'string' },
                            medications: { type: 'string' },
                            mlc: { type: 'string' },
                            callback_contact: { type: 'string' },
                            crew_notes: { type: 'string' },
                          },
                        },
                        esi_level: { type: 'integer' },
                        next_question: { type: 'string' },
                        next_question_options: { type: 'array', items: { type: 'string' } },
                        next_question_rationale: { type: 'string' },
                        protocol_id: { type: 'string' },
                        protocol_step: { type: 'integer' },
                        target_specialty: { type: 'string' },
                        routing_reason: { type: 'string' },
                      },
                    },
                  },
                }),
              });
              const extText = await extRes.text();
              if (extRes.ok) {
                return sendJson(res, 200, JSON.parse(extText));
              }
              lastStatus = extRes.status;
              lastDetail = extText;
            }
            return sendJson(res, lastStatus, {
              error: 'Gemini extraction failed across fallback models',
              detail: lastDetail,
            });
          }

          // 3. Gemini 3.8 Flash Lite TTS for spoken guidance & alerts
          if (req.url === '/api/tts') {
            const text = String(body.text ?? '').trim();
            if (!text) return sendJson(res, 400, { error: 'text required' });

            const ttsRes = await fetch(`${BASE}/interactions`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
              },
              body: JSON.stringify({
                model: 'gemini-3.8-flash-lite-tts',
                store: false,
                input: text,
                response_modalities: ['audio'],
                generation_config: {
                  speech_config: [{ voice: 'Fola', language: 'en-US' }],
                },
              }),
            });

            const ttsText = await ttsRes.text();
            if (!ttsRes.ok) {
              return sendJson(res, ttsRes.status, {
                error: 'Gemini TTS failed',
                detail: ttsText,
              });
            }
            return sendJson(res, 200, JSON.parse(ttsText));
          }

          // 4. Google Places API (New): real nearby emergency hospitals
          if (req.url === '/api/hospitals/nearby') {
            const lat = Number(body.lat);
            const lng = Number(body.lng);
            const radiusMeters = Math.min(25000, Math.max(2000, Number(body.radiusMeters ?? 10000)));
            const specialtyQuery = String(body.query ?? '').trim();
            const textQuery = specialtyQuery
              ? `emergency hospital ${specialtyQuery}`
              : 'emergency hospital trauma';

            if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
              return sendJson(res, 400, { error: 'Valid lat and lng required' });
            }

            const placesRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Goog-Api-Key': mapsKey,
                'X-Goog-FieldMask':
                  'places.id,places.displayName,places.location,places.formattedAddress,places.nationalPhoneNumber,places.regularOpeningHours.openNow,places.rating,places.userRatingCount,places.types',
              },
              body: JSON.stringify({
                textQuery,
                languageCode: 'en',
                includedType: 'hospital',
                maxResultCount: 6,
                locationBias: {
                  circle: {
                    center: { latitude: lat, longitude: lng },
                    radius: radiusMeters,
                  },
                },
              }),
            });
            const placesText = await placesRes.text();
            if (!placesRes.ok) {
              return sendJson(res, placesRes.status, {
                error: 'Google Places API failed',
                detail: placesText,
              });
            }
            const parsed = JSON.parse(placesText) as {
              places?: {
                id: string;
                displayName?: { text?: string };
                location?: { latitude: number; longitude: number };
                formattedAddress?: string;
                nationalPhoneNumber?: string;
                regularOpeningHours?: { openNow?: boolean };
                rating?: number;
                userRatingCount?: number;
              }[];
            };
            const list = (parsed.places ?? [])
              .filter((p) => p.displayName?.text && p.location)
              .map((p) => ({
                osm_id: `gmaps-${p.id}`,
                name: p.displayName!.text!,
                lat: p.location!.latitude,
                lng: p.location!.longitude,
                address: p.formattedAddress,
                phone: p.nationalPhoneNumber,
                openNow: p.regularOpeningHours?.openNow,
                rating: p.rating,
                specialties: specialtyQuery ? [specialtyQuery, 'Emergency'] : ['Emergency', 'Trauma'],
              }));
            return sendJson(res, 200, { hospitals: list });
          }

          // 5. Google Routes API: TRAFFIC_AWARE_OPTIMAL + alternative routes
          if (req.url === '/api/routes/compute') {
            const origin = body.origin as { lat?: number; lng?: number } | undefined;
            const dest = body.destination as { lat?: number; lng?: number } | undefined;
            const alternatives = Boolean(body.alternatives ?? true);
            if (
              !origin || !dest ||
              !Number.isFinite(Number(origin.lat)) || !Number.isFinite(Number(origin.lng)) ||
              !Number.isFinite(Number(dest.lat)) || !Number.isFinite(Number(dest.lng))
            ) {
              return sendJson(res, 400, { error: 'Valid origin and destination lat/lng required' });
            }

            const parseSeconds = (dur?: string): number => {
              if (!dur) return 0;
              const n = parseFloat(dur.replace('s', ''));
              return Number.isFinite(n) ? n : 0;
            };

            const rRes = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Goog-Api-Key': mapsKey,
                'X-Goog-FieldMask':
                  'routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.routeLabels,routes.description,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters',
              },
              body: JSON.stringify({
                origin: {
                  location: { latLng: { latitude: Number(origin.lat), longitude: Number(origin.lng) } },
                },
                destination: {
                  location: { latLng: { latitude: Number(dest.lat), longitude: Number(dest.lng) } },
                },
                travelMode: 'DRIVE',
                languageCode: 'en-US',
                routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
                computeAlternativeRoutes: alternatives,
                departureTime: new Date(Date.now() + 30_000).toISOString(),
              }),
            });
            const rText = await rRes.text();
            if (!rRes.ok) {
              return sendJson(res, rRes.status, {
                error: 'Google Routes API failed',
                detail: rText,
              });
            }
            const rJson = JSON.parse(rText) as {
              routes?: {
                duration?: string;
                staticDuration?: string;
                distanceMeters?: number;
                description?: string;
                routeLabels?: string[];
                polyline?: { encodedPolyline?: string };
                legs?: { steps?: { navigationInstruction?: { instructions?: string }; distanceMeters?: number }[] }[];
              }[];
            };
            const routes = (rJson.routes ?? [])
              .map((rt) => {
                const durSec = parseSeconds(rt.duration);
                const staticSec = parseSeconds(rt.staticDuration) || durSec;
                const delayMin = Math.max(0, Math.round((durSec - staticSec) / 60));
                const firstStep = rt.legs?.[0]?.steps?.find((s) => s.navigationInstruction?.instructions);
                return {
                  distanceKm: Number(((rt.distanceMeters ?? 0) / 1000).toFixed(1)),
                  durationSec: durSec,
                  etaMin: Math.max(1, Math.round(durSec / 60)),
                  delayMin,
                  summary: rt.description || 'Fastest corridor',
                  labels: rt.routeLabels ?? [],
                  encodedPolyline: rt.polyline?.encodedPolyline ?? '',
                  nextTurn: firstStep?.navigationInstruction?.instructions ?? '',
                };
              })
              .sort((a, b) => a.durationSec - b.durationSec);

            return sendJson(res, 200, { routes });
          }

          return sendJson(res, 404, { error: 'Unknown API endpoint' });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return sendJson(res, 500, { error: msg });
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const geminiKey = env.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '';
  const mapsKey = env.GOOGLE_MAPS_API_KEY || env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';

  return {
    plugins: [react(), geminiDevProxy(geminiKey, mapsKey)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  };
});
