import { getFid } from "@/lib/auth";

/** Example of a verified endpoint. Copy this pattern for anything users must not fake (scores, votes, ownership). */
export async function GET(req: Request) {
  const fid = await getFid(req);
  if (fid === null) return Response.json({ error: "Not signed in. Open the app inside Farcaster." }, { status: 401 });
  return Response.json({ fid });
}
