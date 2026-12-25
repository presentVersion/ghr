import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return Response.json({ error: "GEMINI_API_KEY secret missing" }, { status: 500 });

  const { transcript = "", currentReport = {}, systemInstruction = "" } = await req.json();

  for (const model of ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-helium"]) {
    const res = await fetch(`${BASE}/interactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        model,
        store: false,
        system_instruction: `${systemInstruction}\nReturn ONLY valid JSON matching the schema.`,
        input: `Current handover JSON: ${JSON.stringify(currentReport)}\nTranscript:\n${transcript}`,
        response_format: { type: "text", mime_type: "application/json" },
      }),
    });
    if (res.ok) {
      return new Response(await res.text(), {
        status: res.status,
        headers: { "Content-Type": "application/json" },
      });
    }
  }
  return Response.json({ error: "All fallback models unavailable" }, { status: 503 });
});
