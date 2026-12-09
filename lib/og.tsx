import { ImageResponse } from "next/og";
import { config } from "@/lib/config";
import { ELEMENTS } from "@/lib/familiar";

const VIOLET = config.accentColor;
const GOLD = config.textColor;
const HERO_EMOJI = "🐉";
const SHOWCASE = ["🦊", "🦉", "🐸", "🦀", "🗿", "🦋"];
/** Below this size the element emoji on the ring are too small to read, so they are left out. */
const MIN_RING_EMOJI_SIZE = 300;

/** The summoning circle from the app: glow, two rings, a hexagram, the six elements and a creature. */
function Circle({ size }: { size: number }) {
  const showElements = size >= MIN_RING_EMOJI_SIZE;
  const emojiSize = Math.round(size * 0.075);
  return (
    <div style={{ position: "relative", width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: size,
          height: size,
          borderRadius: size,
          backgroundImage: `radial-gradient(circle, ${VIOLET}aa 0%, ${VIOLET}33 38%, transparent 68%)`,
        }}
      />
      <svg width={size} height={size} viewBox="0 0 200 200" style={{ position: "absolute", top: 0, left: 0 }}>
        <circle cx="100" cy="100" r="94" fill="none" stroke={VIOLET} strokeWidth="2" strokeDasharray="4 6" />
        <circle cx="100" cy="100" r="80" fill="none" stroke={GOLD} strokeWidth="1.4" opacity="0.75" />
        <circle cx="100" cy="100" r="62" fill="none" stroke={GOLD} strokeWidth="0.8" strokeDasharray="2 4" opacity="0.45" />
        <polygon points="100,28 162,136 38,136" fill="none" stroke={VIOLET} strokeWidth="1.4" opacity="0.7" />
        <polygon points="100,172 38,64 162,64" fill="none" stroke={VIOLET} strokeWidth="1.4" opacity="0.7" />
      </svg>
      {showElements &&
        ELEMENTS.map((e, i) => {
          const a = (i / ELEMENTS.length) * Math.PI * 2 - Math.PI / 2;
          const r = size * 0.435;
          return (
            <div
              key={e.name}
              style={{
                position: "absolute",
                left: size / 2 + r * Math.cos(a) - emojiSize * 0.75,
                top: size / 2 + r * Math.sin(a) - emojiSize * 0.75,
                width: emojiSize * 1.5,
                height: emojiSize * 1.5,
                borderRadius: emojiSize,
                background: config.backgroundColor,
                border: `${Math.max(2, Math.round(size * 0.004))}px solid ${e.color}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: emojiSize * 0.8,
              }}
            >
              {e.emoji}
            </div>
          );
        })}
      <div style={{ display: "flex", fontSize: Math.round(size * 0.36), lineHeight: 1 }}>{HERO_EMOJI}</div>
    </div>
  );
}

/** Draws the brand PNGs from lib/config.ts. The background is opaque: Farcaster wants an icon with no transparency. */
export function brandImage(width: number, height: number, opts: { withText: boolean }) {
  const short = Math.min(width, height);
  const circle = Math.round(opts.withText ? Math.min(height * 0.8, width * 0.48) : short * 0.92);
  // Text scales with the shorter 1.91:1 og height so the taller embed does not overflow its width.
  const t = Math.min(height, width * 0.53);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: Math.round(width * 0.04),
          backgroundColor: config.backgroundColor,
          backgroundImage: `radial-gradient(circle at ${opts.withText ? "30%" : "50%"} 50%, #2e2070 0%, ${config.backgroundColor} 70%)`,
          color: GOLD,
        }}
      >
        <Circle size={circle} />
        {opts.withText && (
          <div style={{ display: "flex", flexDirection: "column", maxWidth: width * 0.44 }}>
            <div style={{ fontSize: Math.round(t * 0.035), letterSpacing: 4, color: "#b9a8ff", textTransform: "uppercase" }}>
              {config.subtitle}
            </div>
            <div style={{ fontSize: Math.round(t * 0.115), fontWeight: 700, lineHeight: 1.05, marginTop: Math.round(t * 0.015) }}>
              {config.name}
            </div>
            <div style={{ fontSize: Math.round(t * 0.048), color: "#f5f1ff", opacity: 0.85, marginTop: Math.round(t * 0.025) }}>
              {config.tagline}
            </div>
            <div style={{ display: "flex", gap: Math.round(t * 0.015), marginTop: Math.round(t * 0.05) }}>
              {SHOWCASE.map((emoji) => (
                <div
                  key={emoji}
                  style={{
                    width: Math.round(t * 0.085),
                    height: Math.round(t * 0.085),
                    borderRadius: Math.round(t * 0.025),
                    background: "#221a45",
                    border: "2px solid #342a63",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: Math.round(t * 0.05),
                  }}
                >
                  {emoji}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    ),
    { width, height, emoji: "twemoji", headers: { "Cache-Control": "public, immutable, no-transform, max-age=300" } },
  );
}
