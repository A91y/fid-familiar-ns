import { getFid, isAdmin } from "@/lib/auth";

/** The caller's verified FID, and whether they may use the admin tools. */
export async function GET(req: Request) {
  const fid = await getFid(req);
  if (fid === null) return Response.json({ error: "Not signed in. Open the app inside Farcaster." }, { status: 401 });
  return Response.json({ fid, admin: isAdmin(fid) });
}
