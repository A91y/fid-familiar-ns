import Anthropic from "@anthropic-ai/sdk";

/**
 * POST /api/ai  { messages: [{ role: "user" | "assistant", content: string }, ...] }
 *   -> { text: string }
 * Change SYSTEM_PROMPT to give the AI its job in your app. Needs ANTHROPIC_API_KEY.
 */
const SYSTEM_PROMPT = `You are the AI inside a Farcaster mini app that runs on a phone.
Reply in 1 to 3 short sentences. Plain text only, no markdown.`;

const MODEL = "claude-opus-5-5";
const MAX_MESSAGES = 30;
const MAX_CHARS = 4000;

type Msg = { role: "user" | "assistant"; content: string };

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "ANTHROPIC_API_KEY is not set. See README." }, { status: 500 });
  }

  const body = (await req.json().catch(() => null)) as { messages?: Msg[] } | null;
  const messages = (body?.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-MAX_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return Response.json({ error: "Send messages ending with a user message." }, { status: 400 });
  }

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4096,
      output_config: { effort: "low" }, // fast replies; raise to "medium"/"high" for harder reasoning
      system: SYSTEM_PROMPT,
      messages,
      // If the model declines for policy reasons, the API retries on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    if (response.stop_reason === "refusal") {
      return Response.json({ text: "Sorry, I can't help with that one." });
    }
    const text = response.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("")
      .trim();
    return Response.json({ text });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return Response.json({ error: "Rate limited. Try again in a few seconds." }, { status: 429 });
    }
    if (err instanceof Anthropic.APIError) {
      return Response.json({ error: `AI error: ${err.message}` }, { status: 502 });
    }
    throw err;
  }
}
