/**
 * THE one place for your app's identity. Everything public (embed meta tag,
 * manifest, generated images) is derived from this file.
 *
 * Rules (enforced by Farcaster, checked by `npm run check`):
 * - name, buttonTitle: max 32 chars
 * - subtitle, tagline: max 30 chars. description: max 170 chars.
 *   These must not contain @ # $ % ^ & * + = / \ | ~ or repeated punctuation (!! ?? --).
 * - colors: hex like #RRGGBB
 */
export const config = {
  name: "FID Familiar",
  subtitle: "What lives in your number",
  description: "Every Farcaster ID hides a creature. Summon yours, see its type, tier and stats, then duel a friend's number and cast the result.",
  buttonTitle: "Summon",
  /** Shown big on the generated icon / embed / splash images. Keep it to 1-2 characters. */
  logoText: "FF",
  /** Short line under the name on the generated share image. */
  tagline: "Tap to summon your familiar",
  /** Background of the generated images and the splash screen. */
  backgroundColor: "#140f2e",
  /** Main button and highlight color. #7959ff is the Farcaster violet. */
  accentColor: "#7959ff",
  /** Text color on the generated images. */
  textColor: "#f2d27a",
  primaryCategory: "games" as const, // games social finance utility productivity health-fitness news-media music shopping education developer-tools entertainment art-creativity
  tags: ["game", "fid", "creatures", "duel", "ai"], // max 5, each max 20 chars, no spaces
};

/**
 * Public https URL of the app, without trailing slash.
 * Priority: NEXT_PUBLIC_URL > Vercel production domain > Vercel deployment URL > localhost.
 */
export function baseUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (prod) return `https://${prod}`;
  const preview = process.env.VERCEL_URL;
  if (preview) return `https://${preview}`;
  return "http://localhost:3000";
}

/** Absolute URLs of the generated images (see app/images/*). */
export function imageUrls() {
  const url = baseUrl();
  return {
    icon: `${url}/images/icon.png`, // 1024x1024
    embed: `${url}/images/embed.png`, // 1200x800 (3:2), shown in the feed
    splash: `${url}/images/splash.png`, // 200x200, shown while loading
    og: `${url}/images/og.png`, // 1200x630, app store hero and link previews
  };
}

/** The JSON that goes in the `fc:miniapp` meta tag. Makes a shared link render as a card with a button. */
export function embed() {
  const images = imageUrls();
  return {
    version: "1",
    imageUrl: images.embed,
    button: {
      title: config.buttonTitle,
      action: {
        type: "launch_miniapp",
        name: config.name,
        url: baseUrl(),
        splashImageUrl: images.splash,
        splashBackgroundColor: config.backgroundColor,
      },
    },
  };
}
