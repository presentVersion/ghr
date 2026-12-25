import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

function toBidiSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map(toBidiSchema);
  const obj = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = k === "type" && typeof v === "string" ? v.toUpperCase() : toBidiSchema(v);
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return Response.json({ error: "GEMINI_API_KEY secret missing" }, { status: 500 });

  const { preferredModel = "gemini-4-live", systemInstruction = "", tools = [] } = await req.json();

  const tryG4Live = async () => {
    const functionDeclarations = (Array.isArray(tools) ? tools : [])
      .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === "object"))
      .map((t) => ({
        name: String(t.name ?? ""),
        description: String(t.description ?? ""),
        parameters: toBidiSchema(t.parameters),
      }))
      .filter((t) => t.name);

    const setup: Record<string, unknown> = {
      model: "models/gemini-4-live",
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: "Fola" } },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    };
    if (String(systemInstruction).trim()) {
      setup.systemInstruction = { parts: [{ text: String(systemInstruction) }] };
    }
    if (functionDeclarations.length) {
      setup.tools = [{ functionDeclarations }];
    }

    const tokRes = await fetch(`${BASE}/auth_tokens`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ uses: 1, bidiGenerateContentSetup: setup }),
    });
    const txt = await tokRes.text();
    if (!tokRes.ok) return { ok: false as const, status: tokRes.status, detail: txt };
    const tok = JSON.parse(txt) as { name?: string };
    return {
      ok: true as const,
      payload: { mode: "bidi", model: "gemini-4-live", authToken: tok.name },
    };
  };

  const tryLive1 = async () => {
    const createRes = await fetch(`${BASE}/interactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        model: "gemini-live-1",
        store: false,
        system_instruction: systemInstruction,
        tools,
        generation_config: {
          thinking_level: "low",
          speech_config: [{ voice: "Fola", language: "en-US" }],
        },
      }),
    });
    const interactionText = await createRes.text();
    if (!createRes.ok) return { ok: false as const, status: createRes.status, detail: interactionText };
    const interaction = JSON.parse(interactionText) as { id?: string };
    if (!interaction.id) return { ok: false as const, status: 502, detail: interactionText };

    const tokRes = await fetch(`${BASE}/interactions/${interaction.id}/auth_tokens`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({}),
    });
    const tokText = await tokRes.text();
    if (!tokRes.ok) return { ok: false as const, status: tokRes.status, detail: tokText };
    const tok = JSON.parse(tokText) as { auth_token?: string; name?: string };
    return {
      ok: true as const,
      payload: {
        mode: "interactions",
        model: "gemini-live-1",
        interactionId: interaction.id,
        authToken: tok.auth_token ?? tok.name,
      },
    };
  };

  const attempts = preferredModel === "gemini-live-1" ? [tryLive1, tryG4Live] : [tryG4Live, tryLive1];
  let lastErr: { status: number; detail: string } = { status: 502, detail: "No live model available" };
  for (const fn of attempts) {
    const result = await fn();
    if (result.ok) return Response.json(result.payload);
    lastErr = { status: result.status, detail: result.detail };
  }
  return Response.json({ error: "All Gemini Live models unavailable", detail: lastErr.detail }, { status: lastErr.status });
});
