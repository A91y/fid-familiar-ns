import type { Metadata, Viewport } from "next";
import { baseUrl, config, embed } from "@/lib/config";
import "./globals.css";

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(baseUrl()),
    title: config.name,
    description: config.description,
    openGraph: { title: config.name, description: config.description, images: ["/images/embed.png"] },
    other: {
      // Makes any shared link to this app render as a launchable card in Farcaster.
      "fc:miniapp": JSON.stringify(embed("launch_miniapp")),
      // Same card for older clients.
      "fc:frame": JSON.stringify(embed("launch_frame")),
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
