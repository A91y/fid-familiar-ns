import type { Metadata, Viewport } from "next";
import { baseUrl, config, embed } from "@/lib/config";
import "./globals.css";

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(baseUrl()),
    title: `${config.name}: ${config.subtitle}`,
    description: config.description,
    applicationName: config.name,
    keywords: ["Farcaster", "mini app", "FID", "creatures", "duel", "game"],
    alternates: { canonical: "/" },
    appleWebApp: { title: config.name, statusBarStyle: "black-translucent" },
    formatDetection: { telephone: false },
    openGraph: {
      type: "website",
      url: "/",
      siteName: config.name,
      title: config.name,
      description: config.description,
      images: [{ url: "/images/og.png", width: 1200, height: 630, alt: config.tagline }],
    },
    twitter: { card: "summary_large_image", title: config.name, description: config.description, images: ["/images/og.png"] },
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
  themeColor: config.backgroundColor,
  colorScheme: "dark",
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
