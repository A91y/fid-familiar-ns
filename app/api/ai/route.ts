import Anthropic from "@anthropic-ai/sdk";
import { getFid } from "@/lib/auth";

/**
 * POST /api/ai  { messages: [{ role: "user" | "assistant", content: string }, ...] }
 *   -> { text: string }
 * Change SYSTEM_PROMPT to give the AI its job in your app. Needs ANTHROPIC_API_KEY.
 *
 * Your API key pays for every call. Once deployed, the URL is public, so in
 * production only verified Farcaster users can call this route, with a per-user limit.
 */
const SYSTEM_PROMPT = `You are the AI inside a Farcaster mini app that runs on a phone.
Reply in 1 to 3 short sentences. Plain text only, no markdown.`;

const MODEL = "claude-opus-5-5";
const MAX_MESSAGES = 20;
const MAX_CHARS = 1000;
const MAX_TOKENS = 2048;
// Per Farcaster user. Best effort: kept in memory, so it resets when Vercel starts a new instance.
const LIMIT_PER_WINDOW = 30;
const WINDOW_MS = 10 * 60 * 1000;
// Local dev (npm run dev) has no Farcaster sign-in, so the check only runs on the production deploy.
const REQUIRE_SIGN_IN = process.env.VERCEL_ENV === "production";

type Msg = { role: "user" | "assistant"; content: string };

const calls = new Map<number, number[]>();
function overLimit(fid: number): boolean {
  const now = Date.now();
  const recent = (calls.get(fid) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  calls.set(fid, recent);
  return recent.length > LIMIT_PER_WINDOW;
}

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "ANTHROPIC_API_KEY is not set. See AGENTS.md." }, { status: 500 });
  }
  if (REQUIRE_SIGN_IN) {
    const fid = await getFid(req);
    if (fid === null) return Response.json({ error: "Open the app inside Farcaster to use the AI." }, { status: 401 });
    if (overLimit(fid)) return Response.json({ error: "Too many messages. Try again in a few minutes." }, { status: 429 });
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
      max_tokens: MAX_TOKENS,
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
