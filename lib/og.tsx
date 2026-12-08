import { ImageResponse } from "next/og";
import { config } from "@/lib/config";

/**
 * Draws a simple branded PNG from lib/config.ts. Replace with a static file in /public if you prefer.
 * The background fills the whole image: Farcaster wants an icon with no transparency.
 */
export function brandImage(width: number, height: number, opts: { withText: boolean }) {
  const logoSize = Math.round(Math.min(width, height) * (opts.withText ? 0.35 : 0.55));
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: Math.round(height * 0.04),
          background: config.backgroundColor,
          color: config.textColor,
        }}
      >
        <div
          style={{
            width: logoSize,
            height: logoSize,
            borderRadius: Math.round(logoSize * 0.22),
            background: config.accentColor,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: Math.round(logoSize * 0.55),
            fontWeight: 700,
          }}
        >
          {config.logoText}
        </div>
        {opts.withText && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <div style={{ fontSize: Math.round(height * 0.09), fontWeight: 700 }}>{config.name}</div>
            <div style={{ fontSize: Math.round(height * 0.05), opacity: 0.7 }}>{config.tagline}</div>
          </div>
        )}
      </div>
    ),
    { width, height, headers: { "Cache-Control": "public, immutable, no-transform, max-age=300" } },
  );
}
