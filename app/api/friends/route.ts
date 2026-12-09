import { getFid } from "@/lib/auth";

/**
 * GET /api/friends                  -> { users: Friend[] }  people the caller follows
 * GET /api/friends?username=alice   -> { users: [Friend] }  one profile by username
 * Reads the public Farcaster client API on the server, because it sends no CORS headers.
 */
const FARCASTER_API = "https://api.farcaster.xyz/v2";
const PAGE_SIZE = 50; // API maximum
const MAX_PAGES = 6;
// Local dev (npm run dev) has no Farcaster sign-in, so it takes ?fid= instead.
const REQUIRE_SIGN_IN = process.env.VERCEL_ENV === "production";

export type Friend = { fid: number; username: string; displayName: string; pfpUrl: string | null };

type ApiUser = { fid: number; username?: string; displayName?: string; pfp?: { url?: string } };

function toFriend(u: ApiUser): Friend | null {
  if (!u.fid || !u.username) return null;
  return { fid: u.fid, username: u.username, displayName: u.displayName || u.username, pfpUrl: u.pfp?.url ?? null };
}

async function following(fid: number): Promise<Friend[]> {
  const friends: Friend[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${FARCASTER_API}/following?fid=${fid}&limit=${PAGE_SIZE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) break;
    const data = (await res.json()) as { result?: { users?: ApiUser[] }; next?: { cursor?: string } };
    for (const u of data.result?.users ?? []) {
      const f = toFriend(u);
      if (f) friends.push(f);
    }
    cursor = data.next?.cursor;
    if (!cursor) break;
  }
  return friends;
}

async function byUsername(username: string): Promise<Friend | null> {
  const res = await fetch(`${FARCASTER_API}/user-by-username?username=${encodeURIComponent(username)}`, { cache: "no-store" });
  if (!res.ok) return null;
  const data = (await res.json()) as { result?: { user?: ApiUser } };
  return data.result?.user ? toFriend(data.result.user) : null;
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  let fid = await getFid(req);
  if (fid === null && !REQUIRE_SIGN_IN) fid = Number(params.get("fid")) || null;
  if (fid === null) return Response.json({ error: "Open the app inside Farcaster to pick a rival." }, { status: 401 });

  const username = params.get("username")?.trim().replace(/^@/, "").toLowerCase();
  try {
    if (username) {
      if (!/^[a-z0-9][a-z0-9.-]{0,40}$/.test(username)) return Response.json({ users: [] });
      const friend = await byUsername(username);
      return Response.json({ users: friend ? [friend] : [] });
    }
    return Response.json({ users: await following(fid) });
  } catch {
    return Response.json({ error: "Could not reach Farcaster. Try again." }, { status: 502 });
  }
}
