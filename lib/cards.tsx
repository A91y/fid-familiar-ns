import { ImageResponse } from "next/og";
import { config } from "@/lib/config";
import { duel, summon, title, type Familiar, type Persona } from "@/lib/familiar";

/** Share images: 1200x800 (3:2), the size Farcaster shows for a cast embed. */
const W = 1200;
const H = 800;
const BG = config.backgroundColor;
const GOLD = config.textColor;
const VIOLET = config.accentColor;
const SOFT = "#c9bfff";

const fmt = (n: number) => n.toLocaleString("en-US");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function render(body: React.ReactElement, maxAge: number) {
  return new ImageResponse(body, {
    width: W,
    height: H,
    emoji: "twemoji",
    headers: { "Cache-Control": `public, no-transform, max-age=${maxAge}, s-maxage=${maxAge}` },
  });
}

function Footer({ right }: { right: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", fontSize: 26, color: SOFT }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            border: `2px solid ${VIOLET}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 26,
            background: "#221a45",
          }}
        >
          🐉
        </div>
        <span style={{ color: GOLD, fontWeight: 700 }}>{config.name}</span>
      </div>
      <span>{right}</span>
    </div>
  );
}

function Stat({ label, icon, value, color }: { label: string; icon: string; value: number; color: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 30 }}>
      <span style={{ width: 150, display: "flex", gap: 10, color: SOFT }}>
        {icon} {label}
      </span>
      <div style={{ display: "flex", flex: 1, height: 18, borderRadius: 9, background: "#2a2150" }}>
        <div style={{ width: `${value}%`, height: 18, borderRadius: 9, background: color }} />
      </div>
      <span style={{ width: 56, textAlign: "right", fontWeight: 700, color: "#fff" }}>{value}</span>
    </div>
  );
}

function Portrait({ f, size, mystery = false }: { f: Familiar; size: number; mystery?: boolean }) {
  const color = mystery ? "#4a3f80" : f.tier.color;
  return (
    <div
      style={{
        width: size,
        height: size * 1.25,
        borderRadius: 36,
        padding: 6,
        display: "flex",
        background: mystery ? "#2a2150" : `linear-gradient(160deg, ${color}, ${VIOLET} 60%, ${color})`,
        boxShadow: `0 0 80px ${color}66`,
      }}
    >
      <div
        style={{
          flex: 1,
          borderRadius: 30,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 18,
          backgroundImage: `radial-gradient(circle at 50% 40%, ${mystery ? "#2e2070" : `${color}55`} 0%, #1a1338 70%)`,
        }}
      >
        <div style={{ display: "flex", fontSize: Math.round(size * 0.48), lineHeight: 1 }}>{mystery ? "❔" : f.species.emoji}</div>
        <div
          style={{
            display: "flex",
            padding: "6px 18px",
            borderRadius: 999,
            whiteSpace: "nowrap",
            fontSize: Math.round(Math.min(24, size * 0.072)),
            fontWeight: 700,
            letterSpacing: 2,
            color: mystery ? SOFT : BG,
            background: mystery ? "#3a2f6b" : color,
            textTransform: "uppercase",
          }}
        >
          {mystery ? "Unsummoned" : `${f.shiny ? "✨ Shiny " : ""}${f.tier.name}`}
        </div>
      </div>
    </div>
  );
}

/** The familiar of `fid` as a collectible card. Without a saved persona it stays a mystery and shows no stats. */
export function familiarCard(fid: number, persona: Persona | null) {
  const f = summon(fid);
  const glow = persona ? f.tier.color : VIOLET;
  return render(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        padding: "56px 64px 44px",
        gap: 36,
        color: "#fff",
        backgroundColor: BG,
        backgroundImage: `radial-gradient(circle at 22% 45%, ${glow}40 0%, ${BG} 55%)`,
      }}
    >
      <div style={{ display: "flex", flex: 1, gap: 56, alignItems: "center" }}>
        <Portrait f={f} size={400} mystery={!persona} />
        {persona ? (
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 14 }}>
            <div style={{ display: "flex", fontSize: 26, letterSpacing: 4, color: SOFT, textTransform: "uppercase" }}>
              {f.element.emoji} {f.element.name} · {f.cls}
            </div>
            <div style={{ display: "flex", fontSize: 84, fontWeight: 800, lineHeight: 1, color: GOLD }}>{cap(persona.name)}</div>
            <div style={{ display: "flex", fontSize: 32, color: SOFT }}>{title(f)}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 22 }}>
              <Stat label="Power" icon="⚡" value={f.stats.power} color="#ff7a5c" />
              <Stat label="Guard" icon="🛡" value={f.stats.guard} color="#5fd1a0" />
              <Stat label="Luck" icon="✨" value={f.stats.luck} color={GOLD} />
            </div>
            <div style={{ display: "flex", fontSize: 28, fontStyle: "italic", color: "#e9e4ff", marginTop: 18, lineHeight: 1.3 }}>
              “{persona.quirk.length > 90 ? `${persona.quirk.slice(0, 88)}…` : persona.quirk}”
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 18 }}>
            <div style={{ display: "flex", fontSize: 26, letterSpacing: 4, color: SOFT, textTransform: "uppercase" }}>FID {fmt(fid)}</div>
            <div style={{ display: "flex", fontSize: 78, fontWeight: 800, lineHeight: 1.05, color: GOLD }}>Still a mystery</div>
            <div style={{ display: "flex", fontSize: 34, color: SOFT, lineHeight: 1.3 }}>
              Something lives in this number. Only its owner can summon it.
            </div>
          </div>
        )}
      </div>
      <Footer right={persona ? `FID ${fmt(fid)}` : "Summon yours"} />
    </div>,
    persona ? 3600 : 60,
  );
}

function Side({ f, p, score, won }: { f: Familiar; p: Persona; score: number; won: boolean }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, width: 400, opacity: won ? 1 : 0.72 }}>
      <div style={{ display: "flex", height: 44, fontSize: 30, fontWeight: 800, color: GOLD, letterSpacing: 3 }}>{won ? "👑 WINNER" : ""}</div>
      <Portrait f={f} size={250} />
      <div style={{ display: "flex", fontSize: 46, fontWeight: 800, color: won ? GOLD : "#fff" }}>{cap(p.name)}</div>
      <div style={{ display: "flex", fontSize: 26, color: SOFT }}>
        {f.element.emoji} {f.element.name} {f.species.name}
      </div>
      <div style={{ display: "flex", fontSize: 56, fontWeight: 800, color: won ? GOLD : SOFT }}>{score}</div>
    </div>
  );
}

/** Versus card for a duel between two summoned familiars. The result is recomputed from the FIDs. */
export function duelCard(a: number, b: number, pa: Persona, pb: Persona) {
  const r = duel(summon(a), summon(b));
  return render(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        padding: "36px 64px 44px",
        color: "#fff",
        backgroundColor: BG,
        backgroundImage: `radial-gradient(circle at 50% 45%, ${VIOLET}55 0%, ${BG} 60%)`,
      }}
    >
      <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "space-between" }}>
        <Side f={r.a.familiar} p={pa} score={r.a.score} won={r.winner === "a"} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <div style={{ display: "flex", fontSize: 96, fontWeight: 900, color: VIOLET, fontStyle: "italic" }}>VS</div>
          <div style={{ display: "flex", fontSize: 26, color: SOFT }}>{r.winner === "draw" ? "Draw" : "⚔️"}</div>
        </div>
        <Side f={r.b.familiar} p={pb} score={r.b.score} won={r.winner === "b"} />
      </div>
      <Footer right="Summon yours and duel" />
    </div>,
    3600,
  );
}
