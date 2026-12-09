import { getFid, isAdmin } from "@/lib/auth";
import { overLimit, removeKey } from "@/lib/limits";

/** DELETE /api/familiar: an admin clears their own saved familiar, to show a fresh summon. */
const LIMIT_PER_10_MIN = 20;
// Local dev (npm run dev) has no Farcaster sign-in, so it takes ?fid= instead.
const REQUIRE_SIGN_IN = process.env.VERCEL_ENV === "production";

export async function DELETE(req: Request) {
  let fid = await getFid(req);
  if (fid === null && !REQUIRE_SIGN_IN) fid = Number(new URL(req.url).searchParams.get("fid")) || null;
  if (!isAdmin(fid)) return Response.json({ error: "Not allowed." }, { status: 403 });
  if (await overLimit(`reset:${fid}`, LIMIT_PER_10_MIN, 600)) {
    return Response.json({ error: "Too many resets. Try again in a few minutes." }, { status: 429 });
  }
  await removeKey(`persona:${fid}`);
  return Response.json({ ok: true });
}
