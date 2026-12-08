# Farcaster Mini App Starter

Build a Farcaster mini app in 60 minutes with a coding agent. It works out of the box: change one file, deploy, cast the link.

**Follow the tutorial:** https://vrnvrn.github.io/farcaster-miniapp-starter/ (or open `docs/index.html` in your browser). One step per page, each with a prompt to copy.

## Quick start

```bash
git clone https://github.com/vrnvrn/farcaster-miniapp-starter my-miniapp && cd my-miniapp
npm install
npm run dev        # http://localhost:3000
```

Then tell your agent: **"Read AGENTS.md. My idea is: [your idea]"**

## Ship it

```bash
npx vercel --prod                                  # gives you https://<name>.vercel.app
npm run check -- https://<name>.vercel.app         # checks it the way Farcaster does
```

Post the link in a cast. It shows as a card with a button that opens your app.

## What to edit

| File | What it is |
| --- | --- |
| `app/App.tsx` | Your app. Replace the demo. |
| `lib/config.ts` | Name, colors, button text. The icon and share images follow it. |
| `app/api/ai/route.ts` | The AI's instructions. Optional, needs `ANTHROPIC_API_KEY`. |

You need Node.js 22 (20.9 or later works), a free Vercel account and the Farcaster app. No secrets are in this repo: keys go in `.env.local` or in Vercel.
