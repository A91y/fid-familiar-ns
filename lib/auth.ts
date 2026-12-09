import { createClient, Errors } from "@farcaster/quick-auth";
import { baseUrl } from "@/lib/config";

const client = createClient();

/**
 * Returns the verified Farcaster ID (fid) of the caller, or null.
 * The client must call the API with authFetch() from lib/useMiniApp.ts.
 * The token is checked against the app's own domain (baseUrl), never a request header,
 * so a token issued to another mini app is rejected.
 */
export async function getFid(req: Request): Promise<number | null> {
  const header = req.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const domain = new URL(baseUrl()).host;
  try {
    const payload = await client.verifyJwt({ token: header.slice("Bearer ".length), domain });
    return Number(payload.sub);
  } catch (err) {
    if (err instanceof Errors.InvalidTokenError) return null;
    // A malformed or expired token surfaces as a raw jose error (ERR_JWS_*, ERR_JWT_*), not InvalidTokenError.
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && code.startsWith("ERR_JW")) return null;
    throw err;
  }
}

/** True when `fid` is listed in the comma-separated ADMIN_FIDS env var. */
export function isAdmin(fid: number | null): boolean {
  if (fid === null) return false;
  return (process.env.ADMIN_FIDS ?? "").split(",").some((s) => Number(s.trim()) === fid);
}
