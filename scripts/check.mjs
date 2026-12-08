#!/usr/bin/env node
// Validates a running mini app against Farcaster's own schemas (@farcaster/miniapp-core).
// Usage: npm run check                      (checks http://localhost:3000)
//        npm run check -- https://your-app.vercel.app
import { domainMiniAppConfigSchema, miniAppEmbedNextSchema } from "@farcaster/miniapp-core";

const target = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const host = new URL(target).host;
const local = /^(localhost|127\.|\[::1\])/.test(host);
let errors = 0;
let warnings = 0;
const ok = (m) => console.log(`  ok    ${m}`);
const bad = (m) => (errors++, console.log(`  FAIL  ${m}`));
const warn = (m) => (warnings++, console.log(`  warn  ${m}`));

// Locally, URLs are http://localhost, which Farcaster rejects. That is expected until you deploy.
const LOCAL_ONLY = ["Must be an https url", "URL must not use IP addresses or localhost"];
function report(label, result) {
  if (result.success) return ok(label);
  const issues = result.error.issues.filter((i) => !(local && LOCAL_ONLY.includes(i.message)));
  if (issues.length === 0) return ok(`${label} (localhost URLs are fine until you deploy)`);
  for (const i of issues) bad(`${label}: ${i.path.join(".") || "(root)"}: ${i.message}`);
}

function unescape(s) {
  return s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

async function get(url) {
  try {
    return await fetch(url, { redirect: "follow" });
  } catch (e) {
    bad(`cannot reach ${url}: ${e.message}`);
    return null;
  }
}

console.log(`Checking ${target}\n`);

// 1. Embed meta tag on the home page
console.log("Embed (what a shared link looks like in the feed)");
const page = await get(target);
let embedImage;
if (page) {
  const html = await page.text();
  for (const name of ["fc:miniapp", "fc:frame"]) {
    const m = html.match(new RegExp(`<meta[^>]+name="${name}"[^>]+content="([^"]*)"`));
    if (!m) {
      (name === "fc:miniapp" ? bad : warn)(`no <meta name="${name}"> tag`);
      continue;
    }
    let json;
    try {
      json = JSON.parse(unescape(m[1]));
    } catch {
      bad(`${name} content is not valid JSON`);
      continue;
    }
    report(`${name} meta tag`, miniAppEmbedNextSchema.safeParse(json));
    embedImage ??= json.imageUrl;
  }
}

// 2. Manifest
console.log("\nManifest (/.well-known/farcaster.json)");
const res = await get(`${target}/.well-known/farcaster.json`);
let manifest;
if (res) {
  if (!res.ok) bad(`manifest returned HTTP ${res.status}`);
  else manifest = await res.json().catch(() => bad("manifest is not JSON"));
}
if (manifest) {
  const app = manifest.miniapp ?? manifest.frame;
  if (!app) bad('manifest has no "miniapp" object');
  else {
    report("miniapp fields", domainMiniAppConfigSchema.safeParse(app));
    const homeHost = app.homeUrl && new URL(app.homeUrl).host;
    if (!local && homeHost !== host) bad(`homeUrl host is ${homeHost}, expected ${host}. Set NEXT_PUBLIC_URL or redeploy.`);
  }
  const aa = manifest.accountAssociation;
  if (!aa) warn("not signed (no accountAssociation). Fine for playtesting; needed for 'Add app' and notifications. See AGENTS.md.");
  else {
    try {
      const payload = JSON.parse(Buffer.from(aa.payload, "base64url").toString());
      if (payload.domain === host) ok(`signed for ${payload.domain}`);
      else bad(`signed for ${payload.domain}, but served from ${host}. Re-sign for this domain.`);
    } catch {
      bad("accountAssociation.payload is not valid base64url JSON");
    }
  }

  // 3. Images
  console.log("\nImages");
  const imgs = { iconUrl: app?.iconUrl, splashImageUrl: app?.splashImageUrl, embedImageUrl: embedImage };
  for (const [label, url] of Object.entries(imgs)) {
    if (!url) continue;
    const local2 = url.replace(/^https?:\/\/[^/]+/, target); // fetch from the target even if URL says otherwise
    const r = await get(local2);
    if (!r) continue;
    const type = r.headers.get("content-type") ?? "";
    if (r.ok && type.startsWith("image/")) ok(`${label} (${type})`);
    else bad(`${label} ${url} returned HTTP ${r.status} ${type}`);
  }
}

console.log(`\n${errors ? "FAILED" : "PASSED"}: ${errors} error(s), ${warnings} warning(s)`);
if (!errors && local) console.log("Next: deploy (npx vercel --prod) and run: npm run check -- https://<your-app>.vercel.app");
process.exit(errors ? 1 : 0);
