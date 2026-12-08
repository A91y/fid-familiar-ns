import { createClient, Errors } from "@farcaster/quick-auth";

const client = createClient();

/**
 * Returns the verified Farcaster ID (fid) of the caller, or null.
 * The client must call the API with authFetch() from lib/useMiniApp.ts.
 * The token is checked against the domain the request came in on.
 */
export async function getFid(req: Request): Promise<number | null> {
  const header = req.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const domain = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!domain) return null;
  try {
    const payload = await client.verifyJwt({ token: header.slice("Bearer ".length), domain });
    return Number(payload.sub);
  } catch (err) {
    if (err instanceof Errors.InvalidTokenError) return null;
    throw err;
  }
}
