// Tutorial content. One object = one page. Edit text here; layout lives in index.html.
// Placeholders: {REPO} is replaced with REPO_URL from index.html.
window.STEPS = [
  {
    id: "welcome",
    nav: "Welcome",
    title: "Build a Farcaster mini app in 60 minutes",
    body: [
      "A mini app is a small web app that opens inside Farcaster, right from a cast in the feed.",
      "In the next hour you will build one with a coding agent. Then you will playtest each other's apps for 30 minutes.",
      "Each page has one step. Copy the prompt, paste it into your agent, and click Next when the check passes.",
    ],
    checklist: [
      "A laptop with Node.js 22 or later (run node -v)",
      "A coding agent, for example Claude Code",
      "The Farcaster app on your phone, signed in",
      "A free Vercel account (vercel.com) to put your app online",
    ],
  },
  {
    id: "devmode",
    nav: "Turn on developer mode",
    title: "Turn on Developer Mode in Farcaster",
    body: [
      "Developer Mode adds the tools you need to preview and check your mini app.",
      "Open the link below and switch on Developer Mode. A laptop is easiest. A Developers section then appears in the left menu.",
    ],
    links: [{ label: "Developer tools settings", href: "https://farcaster.xyz/~/settings/developer-tools" }],
    check: "You see a Developers section in Farcaster.",
  },
  {
    id: "clone",
    nav: "Get the starter",
    title: "Get the starter and run it",
    body: [
      "The starter is a working mini app. It already shows who opened it, talks to an AI and shares to the feed.",
      "Give this prompt to your agent. It downloads the starter and starts it on your laptop.",
    ],
    prompt: `Clone {REPO} into a new folder called my-miniapp, run npm install, then start it with npm run dev. Tell me when http://localhost:3000 is up. Then read AGENTS.md so you know the rules of this project.`,
    commands: ["git clone {REPO} my-miniapp", "cd my-miniapp", "npm install", "npm run dev"],
    check: "http://localhost:3000 shows the demo app with \"Browser mode\" under your name.",
  },
  {
    id: "idea",
    nav: "Pick an idea",
    title: "Pick one small idea",
    body: [
      "You have about 40 minutes of building. Pick something a friend can try in 30 seconds on a phone.",
      "Good shapes: a quiz, a daily question, a tiny game, a poll, a tool that does one thing, an AI character.",
      "Fill in the blanks and give the prompt to your agent.",
    ],
    prompt: `Read AGENTS.md. I want to build a Farcaster mini app about: [YOUR TOPIC]. The person who opens it should be able to: [ONE THING THEY DO]. Suggest the smallest version I can build and deploy in 40 minutes. Give me 3 options in one line each, then recommend one. Do not write code yet.`,
    check: "You can say your idea in one sentence.",
  },
  {
    id: "brand",
    nav: "Name and colors",
    title: "Give it a name and colors",
    body: [
      "lib/config.ts holds the name, button text and colors. The app icon, the share card and the splash screen are drawn from it.",
    ],
    prompt: `Update lib/config.ts for my idea: name "[NAME]", a short subtitle and description, buttonTitle "[BUTTON TEXT]", logoText as 1 or 2 characters, and colors that fit the idea. Keep every limit in the comments of that file. Then open http://localhost:3000/images/embed.png and tell me if it looks right.`,
    check: "/images/embed.png shows your name and colors.",
  },
  {
    id: "build",
    nav: "Build the core",
    title: "Build the one thing your app does",
    body: [
      "Now replace the demo with your idea. Keep it to one screen and one main action.",
      "Ask for small changes, look at the result, then ask for the next change.",
    ],
    prompt: `Replace the demo in app/App.tsx with my idea: [YOUR IDEA IN ONE SENTENCE]. Keep useMiniApp() so the splash screen hides. Design for a phone: one column, big tap targets, no hover-only UI. Use the user's name and profile picture from useMiniApp(). Run npm run typecheck when you are done and fix any errors.`,
    check: "The main action works at http://localhost:3000.",
  },
  {
    id: "ai",
    nav: "Add AI",
    optional: true,
    title: "Optional: give your app an AI",
    body: [
      "The starter has an AI route at /api/ai. You only change its instructions.",
      "You need an Anthropic API key. Put it in a file called .env.local, never in your code or in a chat.",
    ],
    commands: ["cp .env.example .env.local", "# then open .env.local and paste your key after ANTHROPIC_API_KEY="],
    prompt: `In app/api/ai/route.ts, change SYSTEM_PROMPT so the AI acts as: [ROLE, FOR EXAMPLE "a coach who asks one question at a time"]. Then connect it to my UI in app/App.tsx through POST /api/ai. Keep replies short for a phone screen.`,
    check: "The AI answers in your app.",
  },
  {
    id: "share",
    nav: "Share to the feed",
    title: "Let people share it",
    body: [
      "Sharing is how mini apps spread. A cast with your link shows a card with a button that opens your app.",
    ],
    prompt: `After the main action in my app, show a "Share" button that calls share() from lib/useMiniApp.ts with a fun line about what the person just did, for example their result or score.`,
    check: "In the browser, clicking Share prints \"would cast\" in the console.",
  },
  {
    id: "deploy",
    nav: "Put it online",
    title: "Put it online",
    body: [
      "Farcaster can only open apps on a public https address. Vercel gives you one in about a minute.",
      "Use --prod. Other Vercel links are private by default and Farcaster cannot open them.",
    ],
    prompt: `Deploy this app to Vercel production with npx vercel --prod. If I use the AI, add ANTHROPIC_API_KEY to Vercel production with npx vercel env add ANTHROPIC_API_KEY production and deploy again. Then run npm run check -- <my production URL> and fix everything it reports.`,
    commands: ["npx vercel --prod", "npm run check -- https://YOUR-APP.vercel.app"],
    check: "npm run check says PASSED for your .vercel.app URL.",
  },
  {
    id: "preview",
    nav: "Open it in Farcaster",
    title: "Open it inside Farcaster",
    body: [
      "Paste your URL into the box below and open the preview link. It runs your app inside Farcaster.",
    ],
    previewTool: true,
    check: "Your app opens and the splash screen goes away.",
    help: "Stuck on the splash screen? Ask your agent: My mini app is stuck on the splash screen in the Farcaster preview. Read AGENTS.md Troubleshooting, find the cause and fix it. If you turned on Vercel Bot Protection, it blocks Farcaster.",
  },
  {
    id: "cast",
    nav: "Cast it",
    title: "Cast your app",
    body: [
      "Write a cast in Farcaster and paste your URL. The card with your image and button appears.",
      "Post it in the workshop channel so everyone can find it for the playtest.",
    ],
    check: "Your cast shows a card, and tapping the button opens your app.",
    help: "Farcaster saves the card the first time a link is shared. Changed your images? Share the link with ?v=2 at the end so Farcaster reads it again.",
  },
  {
    id: "playtest",
    nav: "Playtest",
    title: "Playtest each other's apps",
    body: [
      "For the last 30 minutes, open other people's casts and try their apps on your phone.",
      "Leave one reply per app: one thing you liked and one thing that confused you.",
      "When you get feedback, paste it to your agent with this prompt, then deploy again.",
    ],
    prompt: `Here is playtest feedback on my mini app: [PASTE REPLIES]. Pick the 2 changes that help new players most, make them, run npm run typecheck, then deploy with npx vercel --prod.`,
    check: "You tried at least 3 apps and shipped one fix.",
  },
  {
    id: "next",
    nav: "Keep going",
    optional: true,
    title: "Next steps",
    body: [
      "Leaderboards and multiplayer need a shared database. AGENTS.md has a recipe with Upstash Redis.",
      "To let people add your app and get notifications, sign your manifest. AGENTS.md explains how.",
      "To appear in Farcaster search, register your manifest with the manifest tool, remove noindex from the manifest, and get real people to use your app.",
    ],
    prompt: `Read AGENTS.md. Add a leaderboard to my app with the Upstash Redis recipe. Only save scores from verified users through authFetch() and getFid(). Then deploy with npx vercel --prod.`,
    links: [
      { label: "Manifest tool", href: "https://farcaster.xyz/~/developers/mini-apps/manifest" },
      { label: "Mini app docs", href: "https://miniapps.farcaster.xyz" },
      { label: "Ask mini app devs", href: "https://farcaster.xyz/~/group/X2P7HNc4PHTriCssYHNcmQ" },
    ],
  },
];
