# AGENTS.md: guide for coding agents

You help a person build a **Farcaster mini app** during a 60-minute workshop. After that, people playtest each other's apps on their phones for 30 minutes.

**What success means:** at minute 50, the app is deployed at a public https URL, it opens inside Farcaster, and one core interaction works. One finished interaction is better than three half-built features. Deploy early (by minute 20) and redeploy often.

## How to work

1. Ask the person for their idea in one sentence if they have not given it. Suggest the smallest playable version.
2. Edit `app/App.tsx` and `lib/config.ts` first. Add files only when needed.
3. After each change, run `npm run typecheck`. Before a deploy, run `npm run build`.
4. Deploy with `npx vercel --prod`. Then run `npm run check -- https://<app>.vercel.app`.
5. Do not add a dependency if the browser or Next.js can do the job.

## Stack

Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4. Deploys to Vercel with no settings. Node 22 recommended (20.9 minimum).

The look follows the Farcaster web client: Inter 15px, violet `#7959ff`, light and dark from the system setting. The tokens are CSS variables in `app/globals.css` (`--fc-bg`, `--fc-fg`, `--fc-muted`, `--fc-muted-fg`, `--fc-border`, `--fc-primary`, `--fc-brand-light`). Use them in Tailwind as `bg-(--fc-muted)`. Buttons: `h-12 rounded-full`, semibold. Inputs: `h-12 rounded-full border`.

## File map

| Path | Purpose | Edit? |
| --- | --- | --- |
| `app/App.tsx` | Client component. The whole app UI. Demo: user header, AI chat, share button. | **Yes, replace it** |
| `lib/config.ts` | App name, texts, colors, category. Source for the meta tag, manifest and images. | **Yes** |
| `app/api/ai/route.ts` | `POST /api/ai` calls Claude. Change `SYSTEM_PROMPT`. | Optional |
| `lib/useMiniApp.ts` | `useMiniApp()` hook + `authFetch`, `share`, `tap`, `sdk`. Calls `sdk.actions.ready()`. | Rarely |
| `lib/auth.ts` | `getFid(req)`: verified Farcaster ID on the server (Quick Auth). | Rarely |
| `app/api/me/route.ts` | Example of a verified endpoint. | Copy it |
| `app/layout.tsx` | Adds the `fc:miniapp` meta tag, Inter font, Quick Auth preconnect. | No |
| `app/.well-known/farcaster.json/route.ts` | Manifest, built from config + env. | No |
| `app/images/*/route.tsx`, `lib/og.tsx` | Generated PNGs: icon 1024x1024 (no transparency), embed 1200x800 (3:2), splash 200x200, og/hero 1200x630. | Optional |
| `scripts/check.mjs` | `npm run check [url]`: validates embed, manifest, image sizes and the signature with Farcaster's own schemas. | No |
| `docs/` | The click-through tutorial for humans (static HTML, GitHub Pages). | No |

## Hard rules (break these and the app fails in Farcaster)

- **`sdk.actions.ready()` must run.** `useMiniApp()` does it. If you remove the hook, the splash screen never goes away.
- **Config limits.** `name` and `buttonTitle`: max 32 chars. `subtitle` and `tagline`: max 30. `description`: max 170. These text fields must not contain `@ # $ % ^ & * + = / \ | ~` or repeated punctuation (`!!`, `??`, `--`). `npm run check` catches this.
- **Farcaster needs a public https URL.** It cannot open `localhost`. Use `npx vercel --prod`. Vercel preview URLs (from `npx vercel` without `--prod`) are behind Vercel login by default, so Farcaster cannot load them.
- **`useMiniApp().user` is not verified.** It is fine for display. For scores, votes or anything a person could fake, call the API with `authFetch()` and read `await getFid(req)` on the server.
- **Mobile first.** On phones the app fills a vertical sheet. On web it is 424x695px. Use one column, tap targets of 44px or more, and no hover-only UI. Pad with the `--safe-top/bottom/left/right` CSS variables; `useMiniApp()` fills them from the host. The demo shows how.
- **Only `fc:miniapp`.** Do not add `fc:frame`, `fc:frame:image`, `fc:frame:button` or other Frames v1 tags. Use `"version": "1"` and `launch_miniapp`. Do not invent manifest fields: the schema is in `@farcaster/miniapp-core`.
- **Do not post for the user.** Use `composeCast` (or `share()`) so the person posts from their own composer.
- **Do not turn on Vercel Bot Protection or Attack Challenge Mode.** They block Farcaster from reading `/`, the manifest and the images. The splash then hangs and cards break.
- **No secrets in client code.** API keys stay in route handlers and env vars. Never ask the person to paste a key into the chat. Let them run `npx vercel env add` or edit `.env.local` themselves.
- **Keep `/api/ai` protected.** In production it needs a verified Farcaster user and has a per-user limit. Anyone can read a public URL, and the person's key pays for each call.
- **Keep `package-lock.json`.** It pins versions that are at least a week old. Do not run `npm update` or upgrade packages during the workshop.
- **`localStorage` is per device.** For anything other players must see, use a server store (see Recipes).

## SDK cheat sheet (`@farcaster/miniapp-sdk` 0.4)

Import with `import { sdk } from "@/lib/useMiniApp"` or from `@farcaster/miniapp-sdk`. All calls are async. In a normal browser, `sdk.isInMiniApp()` returns false and most actions do nothing. Use the helpers, which handle that case.

```ts
const { loaded, inMiniApp, user, context } = useMiniApp();
// user: { fid, username?, displayName?, pfpUrl? }
// context.client: { platformType?: "web"|"mobile", added, safeAreaInsets? }
// context.location?: { type: "cast_embed", cast } | { type: "launcher" } | { type: "notification", ... } | ...

await sdk.actions.composeCast({ text, embeds: [url] });  // max 2 embeds. Or use share(text, path)
await sdk.actions.viewProfile({ fid });
await sdk.actions.viewCast({ hash });
await sdk.actions.openUrl("https://...");                // external link. Do not use window.open
await sdk.actions.addMiniApp();                           // "add to my apps". Needs a signed manifest
await sdk.actions.close();
await sdk.haptics.impactOccurred("light" | "medium" | "heavy");   // or tap()
await sdk.haptics.notificationOccurred("success" | "warning" | "error");
const res = await sdk.quickAuth.fetch("/api/x");          // or authFetch(). Adds Authorization: Bearer <jwt>
const provider = await sdk.wallet.getEthereumProvider();  // EIP-1193 wallet of the user
```

Full reference for agents: https://miniapps.farcaster.xyz/llms-full.txt (start with the agents checklist at https://miniapps.farcaster.xyz/docs/guides/agents-checklist). Read the types in `node_modules/@farcaster/miniapp-sdk/dist/types.d.ts` if unsure. The SDK is 0.4: older examples on the web use `@farcaster/frame-sdk`, which is outdated.

## AI route

`POST /api/ai` with `{ messages: [{ role: "user" | "assistant", content }] }` returns `{ text }`. It uses the Anthropic SDK with model `claude-opus-5-5` at effort `low` for fast replies. Give the AI its role in `SYSTEM_PROMPT`. Keep the whole chat history on the client and send it each time. The route keeps the last 20 messages, 1000 characters each.

The person's API key pays for every call, and the deployed URL is public. So on the production deploy (`VERCEL_ENV=production`) the route only answers verified Farcaster users (`getFid`), with a limit of 30 messages per user per 10 minutes. Local `npm run dev` skips the check, because Quick Auth works only inside Farcaster. Call the route with `authFetch("/api/ai")`, never plain `fetch`. Do not remove the check or raise the limits unless the person asks.

Structured output (e.g. a game state as JSON): ask for JSON in `SYSTEM_PROMPT` and call `JSON.parse` in a `try` block.

## Recipes

**Shared state (leaderboard, votes, multiplayer).** In the Vercel dashboard: project → Storage → add Upstash Redis (Marketplace). It sets the env vars. Then run `npm i @upstash/redis`:

```ts
import { Redis } from "@upstash/redis";
const redis = Redis.fromEnv(); // reads UPSTASH_REDIS_REST_URL/TOKEN or KV_REST_API_URL/TOKEN
await redis.zadd("scores", { score: 42, member: String(fid) });
const top = await redis.zrange("scores", 0, 9, { rev: true, withScores: true });
```

For "live" multiplayer, poll an API route every 1 to 2 s. This is simpler and safer than websockets for a 60-minute build. For local dev, run `npx vercel env pull .env.local`.

**Share a result with its own card.** Create a page route like `app/r/[id]/page.tsx`. In `generateMetadata`, return `other: { "fc:miniapp": JSON.stringify({...embed(), imageUrl: <your image>}) }`. Add an image route with `ImageResponse` (copy `lib/og.tsx`). Then call `share("I scored 42", "/r/abc")`.

**Wallet / onchain.** Use `sdk.wallet.getEthereumProvider()` directly, or wagmi with the connector `@farcaster/miniapp-wagmi-connector`. Skip it unless it is the core of the idea. It takes much of the hour.

**Look and feel.** Change `backgroundColor`, `accentColor` and `logoText` in `lib/config.ts`. Background colors are also set in `app/globals.css`. Keep them the same.

## Sign the manifest (optional)

You do not need this to open or share the app. You need it for "Add app", notifications and listing in the app directory.

1. Turn on Developer Mode (https://farcaster.xyz/~/settings/developer-tools).
2. Open https://farcaster.xyz/~/developers/mini-apps/manifest?domain=my-app.vercel.app (use your domain, no `https://`) and sign.
3. Copy `header`, `payload` and `signature` into Vercel as `FARCASTER_HEADER`, `FARCASTER_PAYLOAD` and `FARCASTER_SIGNATURE` (`npx vercel env add NAME production`).
4. Redeploy and run `npm run check -- https://<domain>`. The signed domain must equal the deployed domain exactly (`www.` counts) and cannot be changed later.
5. To appear in search, also remove `noindex: true` from the manifest route. Search also needs real usage, and tunnels are never listed.

## Test inside Farcaster

- Turn on Developer Mode: https://farcaster.xyz/~/settings/developer-tools
- Preview: `https://farcaster.xyz/~/developers/mini-apps/preview?url=<url-encoded app URL>`
- Embed checker: https://farcaster.xyz/~/developers/mini-apps/embed
- Or post a cast with the URL. The card shows the embed image and button. Tap it.
- Farcaster saves a card the first time a URL is shared and does not update it. After changing images, share the URL with a new query (for example `?v=2`).
- Testing before deploy (optional): `cloudflared tunnel --url http://localhost:3000` gives a temporary https URL for the preview tool. Set `NEXT_PUBLIC_URL` to it and restart `npm run dev`. `addMiniApp()` and notifications do not work on tunnels. Deploying to Vercel is usually faster.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| Splash screen does not go away | `sdk.actions.ready()` did not run. Keep `useMiniApp()` in `App.tsx`. A render error before it also blocks it, so check the browser console. |
| Link shows as plain text, no card | Meta tag missing or invalid, or the URL is not public. Run `npm run check -- <url>`. |
| `homeUrl` / image URLs show `localhost` after deploy | Set `NEXT_PUBLIC_URL=https://<domain>` in Vercel and redeploy. |
| Vercel login page instead of the app | You used a preview deploy. Use `npx vercel --prod`. |
| `ANTHROPIC_API_KEY is not set` | Add it to `.env.local` (local) or `npx vercel env add ANTHROPIC_API_KEY production`, then redeploy. |
| `/api/me` returns 401 in the browser | Expected. Quick Auth works only inside Farcaster. |
| `/api/ai` says "Open the app inside Farcaster" | Expected in a normal browser after deploy. Inside Farcaster, make sure the UI calls `authFetch`, not `fetch`. |
| `/api/ai` returns 401 inside Farcaster | The app is open on a different domain than `baseUrl()`. Open the production URL, or set `NEXT_PUBLIC_URL` to the domain you use and redeploy. |
| `npm install` fails with 403 or "No matching version" | A security tool may block packages published in the last few days. Keep `package-lock.json` as it is and do not upgrade packages during the workshop. |
| Splash hangs or card is broken, but `npm run check` passes | Vercel Bot Protection or Attack Challenge Mode is on. Turn it off, or add Firewall bypass rules for `/` and `/.well-known/` in the Vercel dashboard. |
| iOS keyboard covers the input | The keyboard overlays the webview instead of resizing it. Put inputs near the top, or scroll the input into view on focus. |
| `addMiniApp()` throws `InvalidDomainManifestJson` | The manifest is not signed for this exact domain, or you are on a tunnel. |
| Check fails "Special characters are not allowed" | Remove `& / + @ #` etc. from `subtitle`, `description` and `tagline`. |

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
