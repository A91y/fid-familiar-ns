import type { Metadata, Viewport } from "next";
import { baseUrl, config, embed } from "@/lib/config";
import "./globals.css";

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(baseUrl()),
    title: config.name,
    description: config.description,
    openGraph: { title: config.name, description: config.description, images: ["/images/og.png"] },
    other: {
      // Makes any shared link to this app render as a launchable card in Farcaster.
      "fc:miniapp": JSON.stringify(embed()),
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
      <head>
        {/* Inter is the Farcaster font. Loaded at runtime so builds never depend on the network. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" />
        {/* Speeds up Quick Auth (authFetch). */}
        <link rel="preconnect" href="https://auth.farcaster.xyz" />
      </head>
      <body>{children}</body>
    </html>
  );
}
