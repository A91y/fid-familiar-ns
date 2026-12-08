import { brandImage } from "@/lib/og";

export function GET() {
  return brandImage(200, 200, { withText: false });
}
