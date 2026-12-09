"use client";

import { LogoMark } from "@/lib/logo";
import { useCallback, useEffect, useState } from "react";
import { config } from "@/lib/config";
import {
  CLASSES,
  ELEMENTS,
  duel,
  fallbackPersona,
  isValidFid,
  sanitizePersona,
  summon,
  title,
  type DuelResult,
  type ElementName,
  type Familiar,
  type Persona,
} from "@/lib/familiar";
import { authFetch, sdk, share, tap, useMiniApp } from "@/lib/useMiniApp";
import type { Friend } from "@/app/api/friends/route";

/** Outside Farcaster there is no verified FID, so only the local dev server offers a ?fid= preview. */
const DEV_PREVIEW = process.env.NODE_ENV === "development";
const MIN_SPIN_MS = 1400;
const AI_TIMEOUT_MS = 12_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sends one JSON task to /api/ai and returns the JSON object the model replied with, or null. */
const AI_NOTICE_EVENT = "fid-familiar:ai-notice";
const AI_DOWN = "AI is busy right now (the API key is being overused), so this one is a classic.";
const NOTICE_MS = 6000;

/** Tells the app, quietly, that a classic fallback stood in for the AI. */
function aiNotice(text: string) {
  window.dispatchEvent(new CustomEvent(AI_NOTICE_EVENT, { detail: text }));
}

async function askAI(task: object): Promise<Record<string, unknown> | null> {
  const peek = (task as { peek?: unknown }).peek === true;
  try {
    const res = await authFetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(task),
    });
    if (!res.ok) {
      if (!peek && res.status >= 429) aiNotice(AI_DOWN);
      return null;
    }
    const { text, notice } = (await res.json()) as { text?: string; notice?: string };
    if (notice) aiNotice(notice);
    const match = text?.match(/\{[\s\S]*\}/);
    return match ? (JSON.parse(match[0]) as Record<string, unknown>) : null;
  } catch {
    if (!peek) aiNotice(AI_DOWN);
    return null;
  }
}

function cleanText(v: unknown, maxChars: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s ? s.slice(0, maxChars) : null;
}

const personaKey = (fid: number) => `fid-familiar:persona:${fid}`;

function cachedPersona(fid: number): Persona | null {
  try {
    const raw = localStorage.getItem(personaKey(fid));
    return raw ? sanitizePersona(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function savePersona(fid: number, persona: Persona) {
  try {
    localStorage.setItem(personaKey(fid), JSON.stringify(persona));
  } catch {}
}

/** Reads a persona saved on the server (from any device) without generating one. */
async function savedPersona(fid: number): Promise<Persona | null> {
  const local = cachedPersona(fid);
  if (local) return local;
  const remote = sanitizePersona(await withTimeout(askAI({ task: "familiar", fid, peek: true }), AI_TIMEOUT_MS));
  if (remote) savePersona(fid, remote);
  return remote;
}

/** This device first, then the server, which generates a persona only for a never-summoned FID. */
async function getPersona(f: Familiar, owner: string): Promise<Persona> {
  const cached = cachedPersona(f.fid);
  if (cached) return cached;
  const persona = sanitizePersona(await withTimeout(askAI({ task: "familiar", fid: f.fid, owner }), AI_TIMEOUT_MS));
  if (!persona) return fallbackPersona(f);
  savePersona(f.fid, persona);
  return persona;
}

/** In a browser (local dev) the route has no sign-in, so it gets the preview FID. */
function friendsUrl(fid: number, inMiniApp: boolean, params = "") {
  const parts = [params, inMiniApp ? "" : `fid=${fid}`].filter(Boolean).join("&");
  return `/api/friends${parts ? `?${parts}` : ""}`;
}

const elementEmoji = (name: ElementName) => ELEMENTS.find((e) => e.name === name)!.emoji;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fmt = (n: number) => n.toLocaleString("en-US");

type DuelState = { result: DuelResult; mine: Persona; theirs: Persona; rival: Friend; line: string };

const MAX_LISTED = 30;

export default function App() {
  const { loaded, inMiniApp, user } = useMiniApp();
  // Inside Farcaster the familiar uses only the Quick Auth FID; the context FID is not verified.
  const [verified, setVerified] = useState<{ status: "pending" | "ok" | "failed"; fid?: number; admin?: boolean }>({ status: "pending" });

  const verify = useCallback(async () => {
    setVerified({ status: "pending" });
    try {
      const res = await authFetch("/api/me");
      const data = (await res.json()) as { fid?: number; admin?: boolean };
      setVerified(res.ok && data.fid && isValidFid(data.fid) ? { status: "ok", fid: data.fid, admin: data.admin === true } : { status: "failed" });
    } catch {
      setVerified({ status: "failed" });
    }
  }, []);

  useEffect(() => {
    if (loaded && inMiniApp) verify();
  }, [loaded, inMiniApp, verify]);
  const [phase, setPhase] = useState<"idle" | "summoning" | "revealed">("idle");
  const [persona, setPersona] = useState<Persona | null>(null);
  const [query, setQuery] = useState("");
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [dueling, setDueling] = useState(false);
  const [duelState, setDuelState] = useState<DuelState | null>(null);
  const [duelError, setDuelError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (e: Event) => {
      setNotice((e as CustomEvent<string>).detail);
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), NOTICE_MS);
    };
    window.addEventListener(AI_NOTICE_EVENT, show);
    return () => {
      window.removeEventListener(AI_NOTICE_EVENT, show);
      clearTimeout(timer);
    };
  }, []);

  const previewParam = loaded && DEV_PREVIEW && !inMiniApp ? Number(new URLSearchParams(window.location.search).get("fid")) : NaN;
  const activeFid = inMiniApp ? verified.fid : isValidFid(previewParam) ? previewParam : undefined;

  // A familiar summoned before, on this device or any other, opens straight to its card.
  useEffect(() => {
    if (!activeFid) return;
    let cancelled = false;
    (async () => {
      const saved = await savedPersona(activeFid);
      if (cancelled) return;
      if (saved) {
        setPersona(saved);
        setPhase("revealed");
      }
      setRestoring(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeFid]);

  const loadFriends = useCallback(async () => {
    if (!activeFid) return;
    setFriendsLoading(true);
    try {
      const res = await authFetch(friendsUrl(activeFid, inMiniApp));
      const data = (await res.json()) as { users?: Friend[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not load who you follow.");
      setFriends((data.users ?? []).filter((f) => f.fid !== activeFid));
      setDuelError(null);
    } catch (e) {
      setFriends([]);
      setDuelError(e instanceof Error ? e.message : String(e));
    } finally {
      setFriendsLoading(false);
    }
  }, [activeFid, inMiniApp]);

  useEffect(() => {
    if (phase === "revealed" && friends === null) loadFriends();
  }, [phase, friends, loadFriends]);

  if (!loaded)
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <SummonLoader />
      </main>
    );

  if (inMiniApp && verified.status !== "ok") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
        <SummonLoader />
        {verified.status === "pending" ? (
          <p className="fade-pulse text-sm tracking-wide text-(--fc-muted-fg)">Reading your Farcaster ID...</p>
        ) : (
          <>
            <p className="text-(--fc-muted-fg)">Could not verify your Farcaster account.</p>
            <button className="btn-primary h-12 rounded-full px-6 text-white transition-transform active:scale-[.98]" style={{ background: config.accentColor }} onClick={verify}>
              Try again
            </button>
          </>
        )}
      </main>
    );
  }

  if (!activeFid) return <OpenInFarcaster />;
  const fid = activeFid;
  const owner = user.username ?? `fid ${fid}`;
  const familiar = summon(fid);

  async function onSummon() {
    if (phase === "summoning") return;
    tap();
    setPhase("summoning");
    const [p] = await Promise.all([getPersona(familiar, owner), wait(MIN_SPIN_MS)]);
    setPersona(p);
    setPhase("revealed");
    sdk.haptics.notificationOccurred("success").catch(() => {});
  }

  async function findByUsername() {
    const name = query.trim().replace(/^@/, "");
    if (!name || dueling) return;
    tap();
    setDuelError(null);
    try {
      const res = await authFetch(friendsUrl(fid, inMiniApp, `username=${encodeURIComponent(name)}`));
      const data = (await res.json()) as { users?: Friend[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Lookup failed.");
      const found = data.users?.[0];
      if (!found) return setDuelError(`No Farcaster user called @${name}.`);
      onDuel(found);
    } catch (e) {
      setDuelError(e instanceof Error ? e.message : String(e));
    }
  }

  async function onDuel(target: Friend) {
    if (target.fid === fid) return setDuelError("That is you. Pick a rival.");
    if (!persona || dueling) return;
    if (!target.summoned) return invite(target);
    tap();
    setDuelError(null);
    setDueling(true);
    const rival = summon(target.fid);
    const theirs = await savedPersona(rival.fid);
    if (!theirs) {
      setDueling(false);
      return invite(target);
    }
    const result = duel(familiar, rival);
    const data = await withTimeout(askAI({ task: "duel", a: { fid: familiar.fid }, b: { fid: rival.fid } }), AI_TIMEOUT_MS);
    const winnerName = result.winner === "a" ? persona.name : theirs.name;
    const line =
      cleanText(data?.line, 200) ??
      (result.winner === "draw"
        ? "Both familiars stared each other down, then wandered off for snacks."
        : `${capitalize(winnerName)} won the clash and refuses to stop talking about it.`);
    setDuelState({ result, mine: persona, theirs, rival: target, line });
    setDueling(false);
    sdk.haptics.notificationOccurred(result.winner === "a" ? "success" : "warning").catch(() => {});
  }

  /** A friend who never summoned stays a mystery: nobody sees their familiar until they open the app. */
  function invite(target: Friend) {
    tap();
    setDuelError(`@${target.username} has not summoned a familiar yet. Cast them an invite.`);
    share(`@${target.username} your familiar is still a mystery. Summon it and duel me.`);
  }

  /** Admin only: forgets this FID's familiar here and on the server, so the next summon is fresh. */
  async function resetSummon() {
    if (!window.confirm("Delete your saved familiar so you can summon it again?")) return;
    tap();
    const res = await authFetch(`/api/familiar${inMiniApp ? "" : `?fid=${fid}`}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setDuelError("Reset failed. Try again.");
    try {
      localStorage.removeItem(personaKey(fid));
    } catch {}
    setPersona(null);
    setDuelState(null);
    setDuelError(null);
    setPhase("idle");
  }

  function shareCard() {
    if (!persona) return;
    tap();
    const s = familiar.stats;
    share(
      `${capitalize(persona.name)} answered my summon ✦ ${title(familiar)}\n⚡${s.power} 🛡${s.guard} ✨${s.luck}\n\nWhat lives in your FID?`,
      `/f/${fid}`,
    );
  }

  function shareDuel() {
    if (!duelState) return;
    tap();
    const { result, mine, theirs, rival } = duelState;
    const who = `@${rival.username}`;
    const text =
      result.winner === "a"
        ? `My ${capitalize(mine.name)} just beat ${who}'s ${capitalize(theirs.name)}, ${result.a.score} to ${result.b.score} ⚔️\nThink yours can take it?`
        : result.winner === "b"
          ? `${who}'s ${capitalize(theirs.name)} took down my ${capitalize(mine.name)}, ${result.b.score} to ${result.a.score}. Rematch soon ⚔️`
          : `My ${capitalize(mine.name)} and ${who}'s ${capitalize(theirs.name)}: dead even ⚔️\nWho breaks the tie?`;
    share(text, `/d/${fid}/${rival.fid}`);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 px-[max(16px,var(--safe-left))] pt-[calc(var(--safe-top)+16px)] pb-[calc(var(--safe-bottom)+24px)]">
      {notice && (
        <div
          role="status"
          className="reveal fixed inset-x-0 bottom-[calc(var(--safe-bottom)+12px)] z-50 mx-auto w-fit max-w-[92%] rounded-full border border-(--fc-border) bg-(--fc-muted)/90 px-4 py-2 text-center text-xs text-(--fc-muted-fg) shadow-lg backdrop-blur"
          onClick={() => setNotice(null)}
        >
          {notice}
        </div>
      )}
      <header className="flex items-center gap-3">
        {user.pfpUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.pfpUrl} alt="" className="h-10 w-10 shrink-0 rounded-full border border-(--fc-border) object-cover" />
        ) : (
          <LogoMark size={40} className="shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{user.displayName ?? user.username ?? config.name}</div>
          <div className="truncate text-sm text-(--fc-muted-fg)">
            {inMiniApp ? `@${user.username}` : "Local preview"}
          </div>
        </div>
        <div className="text-right text-xs text-(--fc-muted-fg)">
          FID
          <div className="text-sm font-semibold text-(--fc-gold)">{fmt(fid)}</div>
        </div>
      </header>

      {phase !== "revealed" || !persona ? (
        <SummonCircle fid={fid} spinning={phase === "summoning" || restoring} onSummon={onSummon} />
      ) : (
        <>
          <div className="reveal">
            <Card f={familiar} p={persona} />
          </div>
          <button
            className="btn-primary h-12 rounded-full text-white transition-transform active:scale-[.98]"
            style={{ background: config.accentColor }}
            onClick={shareCard}
          >
            Cast my familiar
          </button>
          {verified.admin && (
            <button className="-mt-2 h-11 rounded-full border border-dashed border-(--fc-border) text-xs text-(--fc-muted-fg) active:scale-[.98]" onClick={resetSummon}>
              Admin: reset my summon
            </button>
          )}

          <section className="reveal flex flex-col gap-3 rounded-3xl border border-(--fc-border) bg-(--fc-muted)/60 p-4 shadow-[0_8px_32px_#0006] [animation-delay:150ms]">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">⚔️ Duel a friend</h2>
              <p className="text-sm text-(--fc-muted-fg)">Pick someone you follow. Their familiar answers the call.</p>
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const q = query.trim().replace(/^@/, "").toLowerCase();
                const exact = friends?.find((f) => f.username.toLowerCase() === q);
                if (exact) onDuel(exact);
                else findByUsername();
              }}
            >
              <input
                className="h-12 min-w-0 flex-1 rounded-full border border-(--fc-border) bg-(--fc-bg) px-4 outline-none focus:border-(--fc-primary)"
                placeholder="Search or type @username"
                autoCapitalize="none"
                autoCorrect="off"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                className="btn-primary h-12 rounded-full px-5 text-white transition-transform active:scale-[.98] disabled:opacity-50"
                style={{ background: config.accentColor }}
                disabled={dueling || !query.trim()}
              >
                {dueling ? "Fighting" : "Duel"}
              </button>
            </form>
            {duelError && <p className="text-sm text-(--fc-destructive)">{duelError}</p>}
            {duelState && <DuelView d={duelState} onShare={shareDuel} />}
            <FriendList
              friends={friends}
              loading={friendsLoading}
              query={query}
              disabled={dueling}
              onPick={onDuel}
              onRetry={loadFriends}
            />
          </section>
        </>
      )}

      <HowItWorks />
    </main>
  );
}

function SummonLoader() {
  return (
    <div className="relative h-24 w-24" role="status" aria-label="Loading">
      <div className="summon-glow absolute inset-2 rounded-full" style={{ background: "radial-gradient(circle, #7959ff99 0%, transparent 70%)" }} />
      <svg className="summon-ring fast-ish absolute inset-0" viewBox="0 0 100 100" aria-hidden>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#7959ff" strokeWidth="2" strokeDasharray="3 5" />
      </svg>
      <svg className="summon-ring reverse absolute inset-0" viewBox="0 0 100 100" aria-hidden>
        <circle cx="50" cy="50" r="36" fill="none" stroke="#f2d27a" strokeWidth="1.5" strokeDasharray="40 30" strokeLinecap="round" opacity="0.8" />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-xl text-(--fc-gold)">✦</div>
    </div>
  );
}

const LANDING_STEPS = [
  { emoji: "🔮", title: "Open it in Farcaster", text: "Your verified Farcaster ID is the seed. No sign up." },
  { emoji: "✨", title: "Summon your familiar", text: "Your number becomes a creature with a type, a tier and stats." },
  { emoji: "⚔️", title: "Duel and cast", text: "Challenge someone you follow, then cast the result." },
];

function OpenInFarcaster() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-8 px-5 pt-[calc(var(--safe-top)+32px)] pb-[calc(var(--safe-bottom)+32px)]">
      <section className="reveal flex flex-col items-center gap-4 text-center">
        <div className="relative flex h-40 w-40 items-center justify-center">
          <div className="summon-glow absolute inset-4 rounded-full" style={{ background: "radial-gradient(circle, #7959ff88 0%, transparent 70%)" }} />
          <svg className="summon-ring absolute inset-0" viewBox="0 0 200 200" aria-hidden>
            <circle cx="100" cy="100" r="94" fill="none" stroke="#7959ff" strokeWidth="2" strokeDasharray="4 6" />
            <circle cx="100" cy="100" r="78" fill="none" stroke="#f2d27a" strokeWidth="1.2" opacity="0.6" />
            <polygon points="100,28 162,136 38,136" fill="none" stroke="#7959ff" strokeWidth="1.2" opacity="0.6" />
            <polygon points="100,172 38,64 162,64" fill="none" stroke="#7959ff" strokeWidth="1.2" opacity="0.6" />
          </svg>
          <span className="float relative text-6xl drop-shadow-[0_6px_16px_rgba(121,89,255,.6)]" aria-hidden>
            🐉
          </span>
        </div>
        <div>
          <p className="text-xs font-semibold tracking-[0.25em] text-(--fc-muted-fg) uppercase">{config.subtitle}</p>
          <h1 className="mt-1 text-4xl font-bold tracking-tight text-(--fc-gold)">{config.name}</h1>
          <p className="mt-3 text-(--fc-muted-fg)">{config.description}</p>
        </div>
      </section>

      <ol className="flex flex-col gap-2">
        {LANDING_STEPS.map((s, i) => (
          <li key={s.title} className="flex items-center gap-3 rounded-2xl border border-(--fc-border) bg-(--fc-muted)/60 p-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-(--fc-bg) text-xl" aria-hidden>
              {s.emoji}
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">
                <span className="text-(--fc-muted-fg)">{i + 1}.</span> {s.title}
              </span>
              <span className="block text-sm text-(--fc-muted-fg)">{s.text}</span>
            </span>
          </li>
        ))}
      </ol>

      <SampleCard />

      <section className="flex flex-col gap-2 rounded-3xl border border-(--fc-primary)/60 bg-(--fc-primary)/10 p-4 text-center">
        <h2 className="font-semibold">Open this inside Farcaster</h2>
        <p className="text-sm text-(--fc-muted-fg)">
          Your familiar comes from your verified Farcaster ID, so it only opens inside Farcaster. Tap this link in a cast, or open the Farcaster app and find {config.name} in mini apps.
        </p>
      </section>
    </main>
  );
}

/** Decorative only: a hidden creature with no FID, name or numbers. */
function SampleCard() {
  return (
    <div aria-hidden className="relative">
      <p className="mb-2 text-center text-xs font-semibold tracking-[0.2em] text-(--fc-muted-fg) uppercase">What you will summon</p>
      <div className="frame-mythic rounded-3xl p-[2px] shadow-[0_0_32px_#7959ff33]">
        <div className="card-face flex flex-col items-center gap-4 rounded-[22px] p-5">
          <div className="flex w-full items-center justify-between">
            <span className="skeleton h-3 w-16 rounded-full" />
            <span className="skeleton h-3 w-12 rounded-full" />
          </div>
          <div className="relative flex h-28 w-28 items-center justify-center rounded-full" style={{ background: "radial-gradient(circle, #7959ff55 0%, transparent 70%)" }}>
            <span className="text-6xl brightness-0 drop-shadow-[0_0_14px_#7959ff]">🦊</span>
            <span className="absolute -top-1 -right-1 text-2xl font-bold text-(--fc-gold)">?</span>
          </div>
          <div className="flex gap-2 text-xl">
            {ELEMENTS.map((e) => (
              <span key={e.name} className="flex h-9 w-9 items-center justify-center rounded-full border bg-(--fc-bg)" style={{ borderColor: e.color }}>
                {e.emoji}
              </span>
            ))}
          </div>
          <div className="flex w-full flex-col gap-2">
            {["#4da3ff", "#5fd16f", "#f2d27a"].map((c, i) => (
              <div key={c} className="h-2.5 overflow-hidden rounded-full bg-(--fc-bg)">
                <div className="h-full rounded-full opacity-70" style={{ width: `${[72, 48, 60][i]}%`, background: c }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function SummonCircle({ fid, spinning, onSummon }: { fid: number; spinning: boolean; onSummon: () => void }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-6 py-4">
      <div className={`relative flex h-64 w-64 items-center justify-center ${spinning ? "charging" : ""}`}>
        <div className="summon-glow absolute inset-6 rounded-full" style={{ background: "radial-gradient(circle, #7959ff66 0%, transparent 70%)" }} />
        <svg className={`summon-ring reverse absolute inset-10 ${spinning ? "fast" : ""}`} viewBox="0 0 100 100" aria-hidden>
          <circle cx="50" cy="50" r="48" fill="none" stroke="#f2d27a" strokeWidth="0.8" strokeDasharray="2 5" opacity="0.5" />
        </svg>
        <svg className={`summon-ring absolute inset-0 ${spinning ? "fast" : ""}`} viewBox="0 0 200 200" aria-hidden>
          <circle cx="100" cy="100" r="94" fill="none" stroke="#7959ff" strokeWidth="1.5" strokeDasharray="4 6" />
          <circle cx="100" cy="100" r="80" fill="none" stroke="#f2d27a" strokeWidth="1" opacity="0.6" />
          {ELEMENTS.map((e, i) => {
            const a = (i / ELEMENTS.length) * Math.PI * 2 - Math.PI / 2;
            return (
              <text key={e.name} x={100 + 87 * Math.cos(a)} y={100 + 87 * Math.sin(a)} fontSize="16" textAnchor="middle" dominantBaseline="central">
                {e.emoji}
              </text>
            );
          })}
          <polygon points="100,28 162,136 38,136" fill="none" stroke="#7959ff" strokeWidth="1" opacity="0.5" />
          <polygon points="100,172 38,64 162,64" fill="none" stroke="#7959ff" strokeWidth="1" opacity="0.5" />
        </svg>
        <div className={`relative text-center ${spinning ? "fade-pulse" : ""}`}>
          <div className="text-xs tracking-[0.3em] text-(--fc-muted-fg)">FID</div>
          <div className={`font-bold text-(--fc-gold) ${fmt(fid).length > 7 ? "text-3xl" : "text-4xl"}`}>{fmt(fid)}</div>
        </div>
      </div>
      <p className="min-h-6 text-center text-(--fc-muted-fg)">
        {spinning ? "Something stirs inside your number..." : "Every number hides a creature."}
      </p>
      <button
        className="btn-primary h-12 w-full max-w-xs rounded-full text-lg text-white shadow-[0_0_24px_#7959ff88] transition-transform active:scale-[.98] disabled:opacity-70"
        style={{ background: config.accentColor }}
        onClick={onSummon}
        disabled={spinning}
      >
        {spinning ? "Summoning..." : "Summon"}
      </button>
    </section>
  );
}

function Frame({ f, children }: { f: Familiar; children: React.ReactNode }) {
  const tier = f.tier.name;
  const style: React.CSSProperties =
    tier === "Mythic"
      ? { boxShadow: "0 0 32px #ff5fd255" }
      : tier === "Legendary"
        ? { background: "linear-gradient(135deg, #f2d27a, #c9a13b, #fff1c2, #c9a13b)", boxShadow: "0 0 28px #f2c14e44" }
        : { background: f.tier.color };
  return (
    <div className={`rounded-3xl p-[2px] ${tier === "Mythic" ? "frame-mythic" : ""}`} style={style}>
      <div className="card-face rounded-[22px]">{children}</div>
    </div>
  );
}

function Card({ f, p }: { f: Familiar; p: Persona }) {
  const cls = CLASSES[f.cls];
  return (
    <Frame f={f}>
      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between text-xs font-semibold tracking-wider uppercase">
          <span className="flex items-center gap-2">
            <span style={{ color: f.tier.color }}>{f.tier.name}</span>
            {f.shiny && <span className="shiny-text">✦ Shiny</span>}
          </span>
          <span className="text-(--fc-muted-fg)">FID {fmt(f.fid)}</span>
        </div>

        <div
          className="creature-pop relative mx-auto flex h-36 w-36 items-center justify-center rounded-full"
          style={{ background: `radial-gradient(circle, ${f.element.color}55 0%, ${f.element.color}11 60%, transparent 72%)` }}
        >
          <span className="text-7xl drop-shadow-[0_4px_12px_rgba(0,0,0,.5)]" aria-hidden>
            {f.species.emoji}
          </span>
          <span
            className="absolute right-2 bottom-2 flex h-9 w-9 items-center justify-center rounded-full border text-lg"
            style={{ borderColor: f.element.color, background: "#140f2e" }}
            title={f.element.name}
          >
            {f.element.emoji}
          </span>
        </div>

        <div className="text-center">
          <h1 className={`text-2xl font-bold tracking-tight ${f.shiny ? "shiny-text" : ""}`}>{capitalize(p.name)}</h1>
          <p className="text-sm text-(--fc-muted-fg)">
            {f.element.name} {f.species.name} · {cls.emoji} {f.cls}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <StatBar label="⚡ Power" value={f.stats.power} color="#4da3ff" />
          <StatBar label="🛡 Guard" value={f.stats.guard} color="#5fd16f" />
          <StatBar label="✨ Luck" value={f.stats.luck} color="#f2d27a" />
        </div>

        <div className="flex justify-between rounded-2xl bg-(--fc-bg)/70 px-3 py-2 text-sm">
          <span>
            Strong vs {elementEmoji(f.strongVs)} {f.strongVs}
          </span>
          <span className="text-(--fc-muted-fg)">
            Weak vs {elementEmoji(f.weakVs)} {f.weakVs}
          </span>
        </div>

        <div className="text-sm">
          <p className="italic">&ldquo;{p.quirk}&rdquo;</p>
          <p className="mt-1 text-(--fc-muted-fg)">
            <span className="font-semibold text-(--fc-fg)">Weakness:</span> {p.weakness}
          </p>
        </div>
      </div>
    </Frame>
  );
}

function StatBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="w-20 shrink-0">{label}</span>
      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-(--fc-bg)">
        <div className="stat-fill h-full rounded-full" style={{ width: `${value}%`, background: color }} />
      </div>
      <span className="w-7 text-right font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function MiniCard({ f, p, owner, score, advantage, won }: { f: Familiar; p: Persona; owner: string; score: number; advantage: boolean; won: boolean }) {
  return (
    <div
      className={`flex flex-1 flex-col items-center gap-1 rounded-2xl border p-3 text-center ${won ? "" : "opacity-70"}`}
      style={{ borderColor: won ? "#f2d27a" : "var(--fc-border)", background: "#1a1338" }}
    >
      <span className="text-xs font-semibold uppercase" style={{ color: f.tier.color }}>
        {f.shiny ? "✦ " : ""}
        {f.tier.name}
      </span>
      <span className="text-4xl" aria-hidden>
        {f.species.emoji}
      </span>
      <span className="line-clamp-1 text-sm font-semibold">{capitalize(p.name)}</span>
      <span className="text-xs text-(--fc-muted-fg)">
        {f.element.emoji} {f.element.name}
      </span>
      <span className="line-clamp-1 text-xs text-(--fc-muted-fg)">
        {owner} · FID {fmt(f.fid)}
      </span>
      <span className="text-xl font-bold tabular-nums">{score}</span>
      {advantage && <span className="text-xs text-(--fc-success)">+25 type advantage</span>}
      {won && <span className="text-xs font-semibold text-(--fc-gold)">Winner</span>}
    </div>
  );
}

function FriendList({
  friends,
  loading,
  query,
  disabled,
  onPick,
  onRetry,
}: {
  friends: Friend[] | null;
  loading: boolean;
  query: string;
  disabled: boolean;
  onPick: (f: Friend) => void;
  onRetry: () => void;
}) {
  if (loading || friends === null)
    return (
      <ul className="flex flex-col gap-1" role="status" aria-label="Finding who you follow">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex min-h-12 items-center gap-3 px-2 py-1.5">
            <span className="skeleton h-9 w-9 shrink-0 rounded-full" />
            <span className="flex flex-1 flex-col gap-1.5">
              <span className="skeleton h-3 w-2/5 rounded-full" />
              <span className="skeleton h-2.5 w-1/4 rounded-full" />
            </span>
            <span className="skeleton h-3 w-14 rounded-full" />
          </li>
        ))}
      </ul>
    );
  if (friends.length === 0)
    return (
      <button className="h-11 rounded-full border border-(--fc-border) text-sm active:scale-[.98]" onClick={onRetry}>
        Reload who you follow
      </button>
    );
  const q = query.trim().replace(/^@/, "").toLowerCase();
  const shown = (q ? friends.filter((f) => f.username.toLowerCase().includes(q) || f.displayName.toLowerCase().includes(q)) : friends).slice(
    0,
    MAX_LISTED,
  );
  if (shown.length === 0)
    return <p className="text-sm text-(--fc-muted-fg)">Not in your following. Tap Duel to look up @{q} anyway.</p>;
  return (
    <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
      {shown.map((f) => {
        const fam = summon(f.fid);
        return (
          <li key={f.fid}>
            <button
              className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 py-1.5 text-left active:scale-[.99] active:bg-(--fc-bg) disabled:opacity-50"
              onClick={() => onPick(f)}
              disabled={disabled}
            >
              {f.pfpUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={f.pfpUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" loading="lazy" />
              ) : (
                <div className="h-9 w-9 shrink-0 rounded-full bg-(--fc-border)" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{f.displayName}</span>
                <span className="block truncate text-xs text-(--fc-muted-fg)">@{f.username}</span>
              </span>
              {f.summoned ? (
                <span className="shrink-0 text-xs font-semibold" style={{ color: fam.tier.color }}>
                  {fam.element.emoji} {fam.tier.name}
                </span>
              ) : (
                <span className="shrink-0 text-right text-xs font-semibold text-(--fc-muted-fg)">
                  ❔ Mystery
                  <span className="block text-[10px] font-normal">Tap to invite</span>
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function DuelView({ d, onShare }: { d: DuelState; onShare: () => void }) {
  const { result, mine, theirs, rival, line } = d;
  return (
    <div className="reveal flex flex-col gap-3">
      <div className="flex items-stretch gap-2">
        <MiniCard f={result.a.familiar} p={mine} owner="You" score={result.a.score} advantage={result.a.advantage} won={result.winner === "a"} />
        <div className="flex items-center text-sm font-bold text-(--fc-muted-fg)">VS</div>
        <MiniCard f={result.b.familiar} p={theirs} owner={`@${rival.username}`} score={result.b.score} advantage={result.b.advantage} won={result.winner === "b"} />
      </div>
      <p className="text-center text-sm italic">{line}</p>
      <button className="h-12 rounded-full border border-(--fc-border) active:scale-[.98]" onClick={onShare}>
        {result.winner === "a" ? "Cast my victory" : result.winner === "b" ? "Cast my defeat" : "Cast the draw"}
      </button>
    </div>
  );
}

function HowItWorks() {
  return (
    <details className="rounded-2xl border border-(--fc-border) px-4 py-3 text-sm text-(--fc-muted-fg)">
      <summary className="cursor-pointer font-semibold text-(--fc-fg)">How your number decides</summary>
      <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
        <li>Tier: lower FID, rarer. Mythic under 1,000, then Legendary, Epic, Rare, Uncommon, Common.</li>
        <li>Species: digit sum, divided by 12. Type: FID divided by 6.</li>
        <li>⚡ Power: higher for earlier numbers. 🛡 Guard: bigger digits.</li>
        <li>✨ Luck: every 7, repeated digits, mirror numbers and round numbers.</li>
        <li>✦ Shiny: numbers that read the same backwards, like 4224 or 777.</li>
        <li>Types: Storm beats Ember beats Moss beats Void beats Neon beats Frost beats Storm.</li>
        <li>Duels: Power plus Guard plus Luck, +25 for the winning type.</li>
      </ul>
    </details>
  );
}
