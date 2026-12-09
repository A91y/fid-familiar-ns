# FID Familiar

**Every Farcaster ID hides a creature.** Summon yours, duel the people you follow, cast the result.

🟣 **Live on Farcaster:** open [fid-familiar-ns.vercel.app](https://fid-familiar-ns.vercel.app) inside Farcaster, or cast the link and tap **Summon**.

Built live at a Farcaster mini app workshop at [NS (Network School)](https://ns.com), starting from the [Farcaster Mini App Starter](https://github.com/vrnvrn/farcaster-miniapp-starter).

## How it plays

1. **Summon.** The app reads your verified Farcaster ID and summons its familiar: a species, an element, a tier, three stats and sometimes a Shiny. An AI gives it a name, a quirk and a weakness. Your familiar is yours for good: it is saved once and comes back every time you open the app.
2. **Duel.** Pick someone you follow, or search anyone on Farcaster. If they have summoned, the duel runs right away and a narrator calls the result. If not, their familiar stays a ❔ mystery and you can challenge them in a public cast or a DM.
3. **Cast.** Share your familiar or a duel result. Each cast gets its own card image with a button that brings people straight into the app.

## The rules

Everything comes from the number itself, so nobody can reroll or fake a familiar.

| Trait | Rule |
| --- | --- |
| Species (12) | Sum of the digits % 12, from Moth to Dragonet. Each species has a class: Brute, Swift, Mystic or Chaos. |
| Element (6) | FID % 6: Storm, Ember, Frost, Moss, Void or Neon |
| Tier | Mythic under 1,000 · Legendary under 10k · Epic under 100k · Rare under 300k · Uncommon under 700k · Common after that |
| Shiny | The FID is a palindrome (12321) or one repeated digit (7777) |
| Power | 99 − 12 × log₁₀(FID): early accounts hit harder |
| Guard | Digit sum ÷ (9 × number of digits) × 99: heavy digits defend better |
| Luck | 10 + FID % 23, +20 for every 7, +15 for every pair of repeated neighbours, +30 for a palindrome, +25 for an FID ending in 00 |
| Class bonus | Brute +10 Guard · Swift +10 Power · Mystic +10 Luck · Chaos +5 to each |

Stats stay between 1 and 99. A duel score is Power + Guard + Luck, plus 25 if your element beats theirs on the wheel Storm › Ember › Moss › Void › Neon › Frost › Storm. A tie goes to the higher Luck.

## Built to be fair

- **Verified identity.** Your familiar comes only from your Farcaster sign-in (Quick Auth), checked on the server. You cannot summon or change anyone else's.
- **Server truth.** Stats and duel winners are recomputed on the server from the FIDs. Names come from the server store, never from the client.
- **Mysteries stay hidden.** Nobody sees the stats of a familiar that hasn't been summoned, in the app or in share images.
- **Never blocked by the AI.** If the AI is busy or out of budget, you get a classic familiar and a quiet notice, and the game keeps working.
- **Rate limits** on every route, plus a daily cap on AI calls across all players.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · `@farcaster/miniapp-sdk` · Upstash Redis · Anthropic Claude Haiku for names and duel lines · Vercel.

## Run it yourself

You need Node.js 22, a Vercel account with an Upstash Redis store, and the Farcaster app.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000/?fid=12345 previews any FID locally
```

Outside Farcaster there is no sign-in, so local dev takes `?fid=` instead. Every deployed build requires a real Farcaster sign-in.

**Deploy.** Push to a Vercel project, add the env vars from `.env.example` (`npx vercel env add NAME production`), then check it the way Farcaster does:

```bash
npm run check -- https://<your-app>.vercel.app
```

## Where things are

| Path | What it is |
| --- | --- |
| `lib/familiar.ts` | The rules: species, elements, tiers, stats and duels |
| `app/App.tsx` | The whole app UI |
| `app/api/ai/route.ts` | AI names and duel lines, saved once per FID, with the classic fallback |
| `app/api/friends/route.ts` | Who you follow, username lookup and search, with the summoned flag |
| `app/f/[fid]`, `app/d/[a]/[b]` | Share pages; their card images are drawn in `lib/cards.tsx` |
| `lib/config.ts` | Name, texts and colours used for the manifest and images |
| `AGENTS.md` | Notes for working on the codebase |

## Credits

Built at NS on top of the [Farcaster Mini App Starter](https://github.com/vrnvrn/farcaster-miniapp-starter) and its [tutorial](https://vrnvrn.github.io/farcaster-miniapp-starter/).
