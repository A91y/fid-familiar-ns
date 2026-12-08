# Farcaster Mini App Starter

Build a Farcaster mini app in 60 minutes. It works out of the box: change one file, deploy, and share it in the feed.

## Start

```bash
git clone <REPO_URL> my-app && cd my-app
npm install
npm run dev        # open http://localhost:3000
```

Then tell your coding agent: **"Read AGENTS.md. My idea is: …"**

## Ship it

```bash
npx vercel --prod                          # gives you https://<name>.vercel.app
npx vercel env add ANTHROPIC_API_KEY production   # only if you use the AI. Then redeploy.
```

Post your `.vercel.app` link in a cast. It shows as a card with a button. Tap it to open your app.

## What to edit

| File | What it is |
| --- | --- |
| `app/App.tsx` | Your app. Replace the demo. |
| `lib/config.ts` | Name, colors, button text. Images update from it. |
| `app/api/ai/route.ts` | The AI's instructions (optional). |

## Today

| Time | Do |
| --- | --- |
| 0–10 min | Clone, run, pick one small idea |
| 10–50 min | Build it with your agent |
| 50–60 min | Deploy and cast your link |
| 60–90 min | Playtest each other's apps |

Stuck? Run `npm run check` and read the Troubleshooting part of [AGENTS.md](AGENTS.md).
