import { config } from "@/lib/config";

const VIOLET = config.accentColor;
const GOLD = config.textColor;

/** The app mark: the summoning circle from the icon image with the dragon at its centre. */
export function LogoMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} role="img" aria-label={config.name}>
      <defs>
        <radialGradient id="logo-glow">
          <stop offset="0" stopColor={VIOLET} stopOpacity="0.7" />
          <stop offset="0.7" stopColor={VIOLET} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={config.backgroundColor} />
      <circle cx="32" cy="32" r="28" fill="url(#logo-glow)" />
      <circle cx="32" cy="32" r="27" fill="none" stroke={VIOLET} strokeWidth="1.6" strokeDasharray="2.5 3" />
      <circle cx="32" cy="32" r="22.5" fill="none" stroke={GOLD} strokeWidth="1.3" opacity="0.85" />
      <polygon points="32,12 49.3,42 14.7,42" fill="none" stroke={VIOLET} strokeWidth="1.2" opacity="0.8" />
      <polygon points="32,52 14.7,22 49.3,22" fill="none" stroke={VIOLET} strokeWidth="1.2" opacity="0.8" />
      <text x="32" y="33" textAnchor="middle" dominantBaseline="central" fontSize="20">
        🐉
      </text>
    </svg>
  );
}
