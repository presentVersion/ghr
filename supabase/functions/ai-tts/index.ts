import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return Response.json({ error: "GEMINI_API_KEY secret missing" }, { status: 500 });

  const { text = "" } = await req.json();
  if (!String(text).trim()) return Response.json({ error: "text required" }, { status: 400 });

  const res = await fetch(`${BASE}/interactions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      model: "gemini-3.8-flash-lite-tts",
      store: false,
      input: String(text),
      response_modalities: ["audio"],
      generation_config: { speech_config: [{ voice: "Fola", language: "en-US" }] },
    }),
  });
  return new Response(await res.text(), {
    status: res.status,
    headers: { "Content-Type": "application/json" },
  });
});
