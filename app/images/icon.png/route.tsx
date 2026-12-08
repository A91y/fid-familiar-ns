import { brandImage } from "@/lib/og";

export function GET() {
  return brandImage(1024, 1024, { withText: false });
}
