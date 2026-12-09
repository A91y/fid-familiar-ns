import { createClient } from "@farcaster/quick-auth";
import { baseUrl } from "@/lib/config";

const client = createClient();
/** Real Quick Auth tokens are far shorter; longer headers are refused before parsing. */
const MAX_TOKEN_CHARS = 4096;

/** Only `next dev` runs without Farcaster sign-in; every deployed build, preview included, requires it. */
export const SIGN_IN_REQUIRED = process.env.NODE_ENV === "production";

/**
 * Returns the verified Farcaster ID (fid) of the caller, or null.
 * The client must call the API with authFetch() from lib/useMiniApp.ts.
 * The token is checked against the app's own domain (baseUrl), never a request header,
 * so a token issued to another mini app is rejected.
 */
export async function getFid(req: Request): Promise<number | null> {
  const header = req.headers.get("authorization");
  if (!header?.startsWith("Bearer ") || header.length > MAX_TOKEN_CHARS) return null;
  const domain = new URL(baseUrl()).host;
  try {
    const payload = await client.verifyJwt({ token: header.slice("Bearer ".length), domain });
    return Number(payload.sub);
  } catch {
    // Forged, expired or malformed tokens throw many error types; none of them is a signed-in caller.
    return null;
  }
}

/** True when `fid` is listed in the comma-separated ADMIN_FIDS env var. */
export function isAdmin(fid: number | null): boolean {
  if (fid === null) return false;
  return (process.env.ADMIN_FIDS ?? "").split(",").some((s) => Number(s.trim()) === fid);
}
