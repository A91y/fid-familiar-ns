import { getFid } from "@/lib/auth";
import { cacheGet, cacheSet, existing, overLimit } from "@/lib/limits";

/**
 * GET /api/friends                  -> { users: Friend[] }  people the caller follows
 * GET /api/friends?username=alice   -> { users: [Friend] }  one profile by username
 * GET /api/friends?q=ali            -> { users: Friend[] }  search across Farcaster, for typeahead
 * Reads the public Farcaster client API on the server, because it sends no CORS headers.
 */
const FARCASTER_API = "https://api.farcaster.xyz/v2";
const PAGE_SIZE = 50; // API maximum
const MAX_PAGES = 6;
const FETCH_TIMEOUT_MS = 8000;
const CACHE_SEC = 600;
const LIMIT_PER_10_MIN = 40;
const SEARCH_LIMIT_PER_10_MIN = 150;
const SEARCH_RESULTS = 10;
const SEARCH_CACHE_SEC = 120;
// Local dev (npm run dev) has no Farcaster sign-in, so it takes ?fid= instead.
const REQUIRE_SIGN_IN = process.env.VERCEL_ENV === "production";

export type Friend = { fid: number; username: string; displayName: string; pfpUrl: string | null; summoned?: boolean };

/** Marks who has summoned a familiar, summoned first. Read fresh, never from the following cache. */
async function withSummoned(users: Friend[]): Promise<Friend[]> {
  const flags = await existing(users.map((u) => `persona:${u.fid}`));
  const marked = users.map((u, i) => ({ ...u, summoned: flags[i] }));
  return [...marked.filter((u) => u.summoned), ...marked.filter((u) => !u.summoned)];
}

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
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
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
  const res = await fetch(`${FARCASTER_API}/user-by-username?username=${encodeURIComponent(username)}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { result?: { user?: ApiUser } };
  return data.result?.user ? toFriend(data.result.user) : null;
}

async function search(q: string): Promise<Friend[]> {
  const res = await fetch(`${FARCASTER_API}/search-users?q=${encodeURIComponent(q)}&limit=${SEARCH_RESULTS}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { result?: { users?: ApiUser[] } };
  return (data.result?.users ?? []).map(toFriend).filter((f): f is Friend => f !== null);
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  let fid = await getFid(req);
  if (fid === null && !REQUIRE_SIGN_IN) fid = Number(params.get("fid")) || null;
  if (fid === null) return Response.json({ error: "Open the app inside Farcaster to pick a rival." }, { status: 401 });

  const q = params.get("q")?.trim().replace(/^@/, "").toLowerCase().slice(0, 40);
  if (q) {
    if (!/^[a-z0-9 ._-]+$/.test(q)) return Response.json({ users: [] });
    if (await overLimit(`search:${fid}`, SEARCH_LIMIT_PER_10_MIN, 600)) {
      return Response.json({ error: "Too many searches. Try again in a few minutes." }, { status: 429 });
    }
    try {
      const cacheKey = `search:${q}`;
      let users = await cacheGet<Friend[]>(cacheKey);
      if (!users) {
        users = await search(q);
        await cacheSet(cacheKey, users, SEARCH_CACHE_SEC);
      }
      return Response.json({ users: await withSummoned(users) });
    } catch {
      return Response.json({ error: "Could not reach Farcaster. Try again." }, { status: 502 });
    }
  }

  if (await overLimit(`friends:${fid}`, LIMIT_PER_10_MIN, 600)) {
    return Response.json({ error: "Too many lookups. Try again in a few minutes." }, { status: 429 });
  }

  const username = params.get("username")?.trim().replace(/^@/, "").toLowerCase();
  try {
    if (username) {
      if (!/^[a-z0-9][a-z0-9.-]{0,40}$/.test(username)) return Response.json({ users: [] });
      const friend = await byUsername(username);
      return Response.json({ users: await withSummoned(friend ? [friend] : []) });
    }
    const cacheKey = `following:${fid}`;
    let users = await cacheGet<Friend[]>(cacheKey);
    if (!users) {
      users = await following(fid);
      if (users.length) await cacheSet(cacheKey, users, CACHE_SEC);
    }
    return Response.json({ users: await withSummoned(users) });
  } catch {
    return Response.json({ error: "Could not reach Farcaster. Try again." }, { status: 502 });
  }
}
