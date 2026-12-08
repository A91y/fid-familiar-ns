import { brandImage } from "@/lib/og";

// 1200x630 (1.91:1): hero image in the app store and link preview outside Farcaster.
export function GET() {
  return brandImage(1200, 630, { withText: true });
}
