import { brandImage } from "@/lib/og";

export function GET() {
  return brandImage(1200, 800, { withText: true });
}
