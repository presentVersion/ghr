import {
  buildClinicalSystemInstruction,
  GEMINI_LIVE_TOOLS,
} from './medicalProtocols';
import type { HandoverEditableField, HandoverReport, RoleId } from '../types/domain';

export interface LiveToolHandlers {
  onTranscript: (speaker: 'caller' | 'ai_prompt', text: string, final: boolean) => void;
  onUpdateFields: (patch: Partial<Record<HandoverEditableField, string>>, esiLevel?: number) => Promise<void>;
  onSetNextQuestion: (q: { question: string; options: string[]; rationale?: string }) => Promise<void>;
  onShowProtocol: (protocolId: string, step: number) => Promise<void>;
  onSuggestRouting: (specialty: string, reason: string) => void;
  onSendAlert: (targetRole: RoleId, message: string) => Promise<void>;
  onStatusChange: (status: 'idle' | 'connecting' | 'listening' | 'speaking' | 'updating' | 'error', note?: string) => void;
  onLevelChange: (rms: number) => void;
}

function pcm16ToBase64(float32: Float32Array, inputRate: number, outputRate = 16000): string {
  const ratio = inputRate / outputRate;
  const outLen = Math.floor(float32.length / ratio);
  const int16 = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const idx = Math.min(float32.length - 1, Math.floor(i * ratio));
    const s = Math.max(-1, Math.min(1, float32[idx]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToFloat32Pcm24k(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const int16 = new Int16Array(bytes.buffer);
  const out = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) out[i] = int16[i] / 0x8000;
  return out;
}

export class GeminiLiveController {
  private ws: WebSocket | null = null;
  private mode: 'bidi' | 'interactions' = 'bidi';
  private modelName = 'gemini-4-live';
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private playCtx: AudioContext | null = null;
  private nextPlayTime = 0;
  private meterRaf = 0;
  private mutedOutput = false;
  private intentionalStop = false;
  private handshakeSettled = false;
  private bidiInputBuf = '';
  private bidiOutputBuf = '';
  private transcriptSources = new Map<string, 'caller' | 'ai_prompt'>();
  private transcriptBuffers = new Map<string, string>();
  private handlers: LiveToolHandlers;

  constructor(handlers: LiveToolHandlers) {
    this.handlers = handlers;
  }

  setOutputMuted(muted: boolean) {
    this.mutedOutput = muted;
  }

  async start(role: RoleId): Promise<void> {
    this.stop();
    this.intentionalStop = false;
    this.handshakeSettled = false;
    this.bidiInputBuf = '';
    this.bidiOutputBuf = '';
    this.transcriptSources.clear();
    this.transcriptBuffers.clear();
    this.handlers.onStatusChange('connecting', 'Requesting mic & token…');

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const msg =
        name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? 'Microphone permission blocked — allow mic access in browser settings'
          : name === 'NotFoundError'
          ? 'No microphone detected — connect a mic to start Gemini Live'
          : `Microphone error: ${err instanceof Error ? err.message : String(err)}`;
      this.handlers.onStatusChange('error', msg);
      throw new Error(msg);
    }

    const systemInstruction = buildClinicalSystemInstruction(role);
    const tokenRes = await fetch('/api/live-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preferredModel: 'gemini-4-live',
        systemInstruction,
        tools: GEMINI_LIVE_TOOLS,
      }),
    });

    if (!tokenRes.ok) {
      this.cleanupAudio();
      const errBody = await tokenRes.text();
      this.handlers.onStatusChange('error', `Token failed (${tokenRes.status})`);
      throw new Error(`Live token error (${tokenRes.status}): ${errBody}`);
    }

    const tokenData = (await tokenRes.json()) as {
      mode: 'bidi' | 'interactions';
      model: string;
      interactionId?: string;
      authToken: string;
    };

    this.mode = tokenData.mode;
    this.modelName = tokenData.model;

    const wsUrl =
      this.mode === 'bidi'
        ? `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(tokenData.authToken)}`
        : `wss://generativelanguage.googleapis.com/v1beta/interactions/live?auth_token=${encodeURIComponent(tokenData.authToken)}`;

    this.ws = new WebSocket(wsUrl);

    await new Promise<void>((resolve, reject) => {
      if (!this.ws) return reject(new Error('WebSocket missing'));
      const timeout = window.setTimeout(() => reject(new Error(`${this.modelName} handshake timed out`)), 12000);

      this.ws.onopen = () => {
        if (this.mode === 'bidi') {
          // Server ephemeral token locks full bidiGenerateContentSetup (model, tools,
          // systemInstruction, transcription, voice). Sending minimal setup keeps the
          // constrained handshake exact and prevents client overrides from being ignored.
          this.ws?.send(JSON.stringify({ setup: { model: 'models/gemini-4-live' } }));
        } else {
          // Live Interactions WS requires `id` (NOT `interaction_id`).
          this.ws?.send(
            JSON.stringify({
              event_type: 'interaction.connect',
              id: tokenData.interactionId,
            }),
          );
        }
      };

      this.ws.onmessage = async (ev) => {
        const raw = ev.data instanceof Blob ? await ev.data.text() : String(ev.data);
        if (!this.handshakeSettled && (raw.includes('"setupComplete"') || raw.includes('"interaction.connected"'))) {
          this.handshakeSettled = true;
          window.clearTimeout(timeout);
          resolve();
        }
        void this.handleEvent(raw);
      };

      this.ws.onerror = () => {
        window.clearTimeout(timeout);
        if (!this.handshakeSettled) {
          this.handshakeSettled = true;
          reject(new Error(`${this.modelName} WebSocket error`));
        } else {
          this.handlers.onStatusChange('error', `${this.modelName} WebSocket error`);
        }
      };

      this.ws.onclose = (ev) => {
        window.clearTimeout(timeout);
        this.flushBidiBuffers();
        this.cleanupAudio();
        if (!this.intentionalStop) {
          const reason = ev.reason ? ` (${ev.code}: ${ev.reason})` : ` (code ${ev.code})`;
          const msg = `${this.modelName} closed${reason}`;
          this.handlers.onStatusChange('error', msg);
          if (!this.handshakeSettled) {
            this.handshakeSettled = true;
            reject(new Error(msg));
          }
        } else {
          this.handlers.onStatusChange('idle');
        }
      };
    });

    this.setupMicPipeline();
    this.handlers.onStatusChange('listening', `${this.modelName} connected`);
  }

  private setupMicPipeline() {
    if (!this.stream) return;
    this.audioCtx = new AudioContext();
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }
    const source = this.audioCtx.createMediaStreamSource(this.stream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 256;
    source.connect(this.analyser);

    const data = new Uint8Array(this.analyser.frequencyBinCount);
    const loop = () => {
      if (!this.analyser) return;
      this.analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.min(1, Math.sqrt(sum / data.length) / 120);
      this.handlers.onLevelChange(rms);
      this.meterRaf = requestAnimationFrame(loop);
    };
    this.meterRaf = requestAnimationFrame(loop);

    this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
    const rate = this.audioCtx.sampleRate;
    this.processor.onaudioprocess = (e) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const input = e.inputBuffer.getChannelData(0);
      const b64 = pcm16ToBase64(input, rate, 16000);
      if (this.mode === 'bidi') {
        this.ws.send(
          JSON.stringify({
            realtimeInput: {
              audio: {
                mimeType: 'audio/pcm;rate=16000',
                data: b64,
              },
            },
          }),
        );
      } else {
        this.ws.send(JSON.stringify({ event_type: 'input.audio.append', data: b64 }));
      }
    };
    source.connect(this.processor);
    const muteGain = this.audioCtx.createGain();
    muteGain.gain.value = 0;
    this.processor.connect(muteGain);
    muteGain.connect(this.audioCtx.destination);
  }

  private queueAudio24k(b64: string) {
    if (this.mutedOutput) return;
    if (!this.playCtx) this.playCtx = new AudioContext({ sampleRate: 24000 });
    if (this.playCtx.state === 'suspended') {
      void this.playCtx.resume();
    }
    const floats = base64ToFloat32Pcm24k(b64);
    const buf = this.playCtx.createBuffer(1, floats.length, 24000);
    buf.getChannelData(0).set(floats);
    const src = this.playCtx.createBufferSource();
    src.buffer = buf;
    src.connect(this.playCtx.destination);
    const startAt = Math.max(this.playCtx.currentTime, this.nextPlayTime);
    src.start(startAt);
    this.nextPlayTime = startAt + buf.duration;
  }

  private async runTool(name: string, args: Record<string, unknown>): Promise<{ result: Record<string, unknown>; isError: boolean }> {
    this.handlers.onStatusChange('updating', name);
    let result: Record<string, unknown> = { ok: true };
    let isError = false;
    try {
      if (name === 'update_handover_fields') {
        const patch: Partial<Record<HandoverEditableField, string>> = {};
        const keys: HandoverEditableField[] = [
          'age_sex', 'chief_symptom', 'mechanism_onset', 'breathing_consciousness',
          'injuries', 'interventions', 'allergies', 'medications',
          'mlc', 'destination', 'callback_contact', 'crew_notes',
        ];
        for (const k of keys) {
          if (typeof args[k] === 'string' && String(args[k]).trim()) {
            patch[k] = String(args[k]).trim();
          }
        }
        const esi = typeof args.esi_level === 'number' ? args.esi_level : undefined;
        await this.handlers.onUpdateFields(patch, esi);
        result = { updated: Object.keys(patch), esi_level: esi ?? null };
      } else if (name === 'set_next_question') {
        await this.handlers.onSetNextQuestion({
          question: String(args.question ?? ''),
          options: Array.isArray(args.options) ? args.options.map(String) : ['Yes', 'No', 'Unknown'],
          rationale: typeof args.rationale === 'string' ? args.rationale : undefined,
        });
      } else if (name === 'show_first_aid_visual') {
        await this.handlers.onShowProtocol(
          String(args.protocol_id ?? 'cpr'),
          typeof args.step === 'number' ? args.step : 1,
        );
      } else if (name === 'suggest_hospital_routing') {
        this.handlers.onSuggestRouting(
          String(args.target_specialty ?? 'Emergency'),
          String(args.reason ?? ''),
        );
      } else if (name === 'send_handoff_alert') {
        await this.handlers.onSendAlert(
          String(args.target_role ?? 'crew') as RoleId,
          String(args.message ?? ''),
        );
      }
    } catch (err) {
      isError = true;
      result = { error: err instanceof Error ? err.message : String(err) };
    }
    this.handlers.onStatusChange('listening');
    return { result, isError };
  }

  private async handleEvent(raw: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    // --- BidiGenerateContent (gemini-4-live) ---
    if (this.mode === 'bidi') {
      const sc = msg.serverContent as {
        inputTranscription?: { text?: string };
        outputTranscription?: { text?: string };
        interrupted?: boolean;
        turnComplete?: boolean;
        modelTurn?: { parts?: { inlineData?: { data?: string }; text?: string }[] };
      } | undefined;

      // Buffer incremental transcription chunks so Supabase transcripts receive
      // clean sentences on turnComplete rather than 1-word DB rows.
      if (sc?.inputTranscription?.text) {
        this.bidiInputBuf += sc.inputTranscription.text;
        const preview = this.bidiInputBuf.trim();
        if (preview) this.handlers.onTranscript('caller', preview, false);
      }
      if (sc?.outputTranscription?.text) {
        this.bidiOutputBuf += sc.outputTranscription.text;
        const preview = this.bidiOutputBuf.trim();
        if (preview) this.handlers.onTranscript('ai_prompt', preview, false);
      }
      if (sc?.modelTurn?.parts) {
        for (const p of sc.modelTurn.parts) {
          if (p.inlineData?.data) {
            // Skip tiny <=4-byte leading all-zero PCM chunks
            if (p.inlineData.data.length <= 8) continue;
            this.handlers.onStatusChange('speaking', this.modelName);
            this.queueAudio24k(p.inlineData.data);
          }
        }
      }
      if (sc?.interrupted) {
        this.nextPlayTime = 0;
        this.flushBidiBuffers();
        this.handlers.onStatusChange('listening', `${this.modelName} connected`);
      }
      if (sc?.turnComplete) {
        this.flushBidiBuffers();
        this.handlers.onStatusChange('listening', `${this.modelName} connected`);
      }

      const tc = msg.toolCall as {
        functionCalls?: { id: string; name: string; args?: Record<string, unknown> }[];
      } | undefined;
      if (tc?.functionCalls?.length) {
        const responses = [];
        for (const fc of tc.functionCalls) {
          const { result } = await this.runTool(fc.name, fc.args ?? {});
          responses.push({ id: fc.id, name: fc.name, response: result });
        }
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
        }
      }
      return;
    }

    // --- Live Interactions (gemini-live-1) ---
    const type = String(msg.event_type ?? '');
    if (type === 'output.transcript.start') {
      const tid = String(msg.transcript_id ?? 'default');
      const src = msg.source === 'model' ? 'ai_prompt' : 'caller';
      this.transcriptSources.set(tid, src);
      this.transcriptBuffers.set(tid, '');
    } else if (type === 'output.transcript.delta') {
      const tid = String(msg.transcript_id ?? 'default');
      const src = this.transcriptSources.get(tid) ?? 'caller';
      const full = (this.transcriptBuffers.get(tid) ?? '') + String(msg.text ?? '');
      this.transcriptBuffers.set(tid, full);
      if (full.trim()) this.handlers.onTranscript(src, full.trim(), false);
    } else if (type === 'output.transcript.stop') {
      const tid = String(msg.transcript_id ?? 'default');
      const src = this.transcriptSources.get(tid) ?? 'caller';
      const full = (this.transcriptBuffers.get(tid) ?? String(msg.text ?? '')).trim();
      this.transcriptBuffers.delete(tid);
      this.transcriptSources.delete(tid);
      if (full) this.handlers.onTranscript(src, full, true);
    } else if (type === 'output.audio.append' && typeof msg.data === 'string') {
      this.handlers.onStatusChange('speaking');
      this.queueAudio24k(msg.data);
    } else if (type === 'output.audio.stop' || type === 'output.interrupted') {
      if (type === 'output.interrupted') this.nextPlayTime = 0;
      this.handlers.onStatusChange('listening');
    } else if (type === 'function_call') {
      const { result, isError } = await this.runTool(
        String(msg.name ?? ''),
        (msg.arguments ?? {}) as Record<string, unknown>,
      );
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            event_type: 'function_result',
            call_id: String(msg.call_id ?? ''),
            name: String(msg.name ?? ''),
            is_error: isError,
            result,
          }),
        );
      }
    } else if (type === 'error') {
      const errMsg = String((msg.error as { message?: string } | undefined)?.message ?? 'Live API error');
      this.handlers.onStatusChange('error', errMsg);
    }
  }

  private flushBidiBuffers() {
    const inp = this.bidiInputBuf.trim();
    const out = this.bidiOutputBuf.trim();
    this.bidiInputBuf = '';
    this.bidiOutputBuf = '';
    if (inp) this.handlers.onTranscript('caller', inp, true);
    if (out) this.handlers.onTranscript('ai_prompt', out, true);
  }

  private cleanupAudio() {
    cancelAnimationFrame(this.meterRaf);
    this.processor?.disconnect();
    this.processor = null;
    this.analyser?.disconnect();
    this.analyser = null;
    void this.audioCtx?.close();
    this.audioCtx = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.handlers.onLevelChange(0);
  }

  stop() {
    this.intentionalStop = true;
    if (this.ws) {
      try {
        if (this.mode === 'interactions' && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ event_type: 'interaction.complete' }));
        }
        this.ws.close();
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }
    this.cleanupAudio();
    this.handlers.onStatusChange('idle');
  }
}

/** Structured extraction fallback using gemini-3.5-flash-lite -> gemini-3.1-flash-lite -> gemini-helium */
export async function extractFromTranscript(params: {
  role: RoleId;
  transcript: string;
  currentReport: HandoverReport;
}): Promise<{
  report_updates?: Partial<Record<HandoverEditableField, string>>;
  esi_level?: number;
  next_question?: string;
  next_question_options?: string[];
  next_question_rationale?: string;
  protocol_id?: string;
  protocol_step?: number;
  target_specialty?: string;
  routing_reason?: string;
}> {
  const res = await fetch('/api/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: buildClinicalSystemInstruction(params.role),
      transcript: params.transcript,
      currentReport: params.currentReport,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  const data = (await res.json()) as {
    steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
    output_text?: string;
  };

  let jsonText = data.output_text ?? '';
  if (!jsonText && Array.isArray(data.steps)) {
    for (const step of data.steps) {
      if (step.type === 'model_output' && Array.isArray(step.content)) {
        for (const c of step.content) {
          if (c.type === 'text' && c.text) jsonText += c.text;
        }
      }
    }
  }
  return JSON.parse(jsonText);
}

/** One-tap spoken prompt using gemini-3.8-flash-lite-tts via /api/tts */
export async function speakWithGeminiTTS(text: string): Promise<void> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error(await res.text());
  const data = (await res.json()) as {
    steps?: { type?: string; content?: { type?: string; data?: string; mime_type?: string }[] }[];
  };

  for (const step of data.steps ?? []) {
    if (step.type !== 'model_output') continue;
    for (const c of step.content ?? []) {
      if (c.type === 'audio' && c.data) {
        const mime = c.mime_type || 'audio/wav';
        const bin = atob(c.data);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: mime });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play();
        return;
      }
    }
  }
}
