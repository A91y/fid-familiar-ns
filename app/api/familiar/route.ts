import { getFid, isAdmin, SIGN_IN_REQUIRED } from "@/lib/auth";
import { overLimit, removeKey } from "@/lib/limits";

/** DELETE /api/familiar: an admin clears their own saved familiar, to show a fresh summon. */
const LIMIT_PER_10_MIN = 20;

export async function DELETE(req: Request) {
  let fid = await getFid(req);
  if (fid === null && !SIGN_IN_REQUIRED) fid = Number(new URL(req.url).searchParams.get("fid")) || null;
  if (!isAdmin(fid)) return Response.json({ error: "Not allowed." }, { status: 403 });
  if (await overLimit(`reset:${fid}`, LIMIT_PER_10_MIN, 600)) {
    return Response.json({ error: "Too many resets. Try again in a few minutes." }, { status: 429 });
  }
  await removeKey(`persona:${fid}`);
  return Response.json({ ok: true });
}
