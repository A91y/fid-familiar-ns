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
const RESET_CONFIRM_MS = 4000;
const SEARCH_DEBOUNCE_MS = 350;
const MIN_SEARCH_CHARS = 2;
const FARCASTER_DM_URL = "https://farcaster.xyz/~/inbox/create";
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
  const [results, setResults] = useState<Friend[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [dueling, setDueling] = useState(false);
  const [duelState, setDuelState] = useState<DuelState | null>(null);
  const [duelError, setDuelError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [inviting, setInviting] = useState<Friend | null>(null);
  const [resetState, setResetState] = useState<"idle" | "armed" | "busy" | "failed">("idle");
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

  // Searches all of Farcaster once typing pauses; a newer query cancels the older request.
  useEffect(() => {
    const q = query.trim().replace(/^@/, "");
    setResults(null);
    if (!activeFid || q.length < MIN_SEARCH_CHARS) return setSearching(false);
    setSearching(true);
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await authFetch(friendsUrl(activeFid, inMiniApp, `q=${encodeURIComponent(q)}`), { signal: ctrl.signal });
        const data = (await res.json()) as { users?: Friend[] };
        setResults(res.ok ? (data.users ?? []) : []);
      } catch {
        if (!ctrl.signal.aborted) setResults([]);
      }
      if (!ctrl.signal.aborted) setSearching(false);
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, activeFid, inMiniApp]);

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
    setInviting(null);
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
    setDuelError(null);
    setDuelState(null);
    setInviting(target);
  }

  function challengePublicly(target: Friend) {
    tap();
    setInviting(null);
    share(`@${target.username} your familiar is still a mystery 👀\nSummon it and come duel mine ⚔️`, `/f/${fid}`);
  }

  /** Opens a direct cast to them with the invite filled in. */
  function inviteByDm(target: Friend) {
    tap();
    setInviting(null);
    const text = `Your familiar is still a mystery. Summon it and duel mine: ${window.location.origin}/f/${fid}`;
    const url = `${FARCASTER_DM_URL}/${target.fid}?text=${encodeURIComponent(text)}`;
    if (inMiniApp) sdk.actions.openUrl(url).catch(() => {});
    else window.open(url, "_blank", "noopener");
  }

  /** Admin only: forgets this FID's familiar here and on the server, so the next summon is fresh. */
  // Hosts sandbox the app without modal dialogs, so window.confirm never asks; the button asks for a second tap instead.
  async function resetSummon() {
    tap();
    if (resetState !== "armed") {
      setResetState("armed");
      setTimeout(() => setResetState((r) => (r === "armed" ? "idle" : r)), RESET_CONFIRM_MS);
      return;
    }
    setResetState("busy");
    const res = await authFetch(`/api/familiar${inMiniApp ? "" : `?fid=${fid}`}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setResetState("failed");
    setResetState("idle");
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
    <main className="mx-auto flex min-h-dvh max-w-md flex-col pb-[calc(var(--safe-bottom)+24px)]">
      {notice && (
        <div
          role="status"
          className="reveal fixed inset-x-0 bottom-[calc(var(--safe-bottom)+12px)] z-50 mx-auto w-fit max-w-[92%] rounded-full border border-(--fc-border) bg-(--fc-muted)/90 px-4 py-2 text-center text-xs text-(--fc-muted-fg) shadow-lg backdrop-blur"
          onClick={() => setNotice(null)}
        >
          {notice}
        </div>
      )}
      <AppBar fid={fid} pfpUrl={user.pfpUrl} handle={inMiniApp ? `@${user.username}` : "Local preview"} />

      <div className="flex flex-1 flex-col gap-6 px-[max(16px,var(--safe-left))] pt-4">
        {phase !== "revealed" || !persona ? (
          <SummonCircle fid={fid} spinning={phase === "summoning" || restoring} onSummon={onSummon} />
        ) : (
          <>
            <div className="reveal">
              <Card f={familiar} p={persona} />
            </div>
            <div className="-mt-2 flex flex-col gap-2">
              <button className="btn-primary press h-12 rounded-full text-white" style={{ background: config.accentColor }} onClick={shareCard}>
                Cast my familiar
              </button>
              {verified.admin && (
                <button
                  className={`press h-11 rounded-full border border-dashed text-xs ${resetState === "armed" || resetState === "failed" ? "border-(--fc-destructive) text-(--fc-destructive)" : "border-(--fc-border) text-(--fc-muted-fg)"}`}
                  onClick={resetSummon}
                  disabled={resetState === "busy"}
                >
                  {resetState === "armed"
                    ? "Tap again to delete your familiar"
                    : resetState === "busy"
                      ? "Resetting..."
                      : resetState === "failed"
                        ? "Reset failed. Tap to try again"
                        : "Admin: reset my summon"}
                </button>
              )}
            </div>

            <section className="reveal flex flex-col gap-4 [animation-delay:150ms]">
              <SectionHead kicker="Arena" title="Duel a friend" sub="Pick someone you follow. Their familiar answers the call." />
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = query.trim().replace(/^@/, "").toLowerCase();
                  const exact = [...(friends ?? []), ...(results ?? [])].find((f) => f.username.toLowerCase() === q);
                  if (exact) onDuel(exact);
                  else findByUsername();
                }}
              >
                <label className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full border border-(--fc-border) bg-(--fc-muted)/70 px-4 transition-colors focus-within:border-(--fc-primary)">
                  <span className="text-(--fc-muted-fg)" aria-hidden>
                    @
                  </span>
                  <input
                    className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--fc-muted-fg)"
                    placeholder="Search or type a username"
                    aria-label="Search or type @username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <button
                  className="btn-primary press h-12 rounded-full px-5 text-white disabled:opacity-50"
                  style={{ background: config.accentColor }}
                  disabled={dueling || !query.trim()}
                >
                  {dueling ? "Fighting" : "Duel"}
                </button>
              </form>
              {duelError && (
                <p className="rounded-2xl border border-(--fc-destructive)/40 bg-(--fc-destructive)/10 px-3 py-2 text-sm text-(--fc-destructive)">{duelError}</p>
              )}
              {inviting && (
                <div className="reveal flex flex-col gap-3 rounded-2xl border border-dashed border-(--fc-gold)/50 bg-(--fc-gold)/5 p-4">
                  <div className="flex items-center gap-3">
                    {inviting.pfpUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={inviting.pfpUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                    ) : (
                      <div className="h-10 w-10 shrink-0 rounded-full bg-(--fc-border)" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">@{inviting.username} is still a mystery ❔</p>
                      <p className="text-xs text-(--fc-muted-fg)">They have not summoned yet. Call them out:</p>
                    </div>
                    <button className="press h-11 w-11 shrink-0 rounded-full text-lg text-(--fc-muted-fg)" aria-label="Close" onClick={() => setInviting(null)}>
                      ×
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      className="btn-primary press h-12 rounded-full text-sm font-semibold text-white"
                      style={{ background: config.accentColor }}
                      onClick={() => challengePublicly(inviting)}
                    >
                      ⚔️ Challenge publicly
                    </button>
                    <button className="press h-12 rounded-full border border-(--fc-border) text-sm font-semibold" onClick={() => inviteByDm(inviting)}>
                      ✉️ Send a DM
                    </button>
                  </div>
                </div>
              )}
              {dueling && !duelState && <p className="fade-pulse text-center text-sm text-(--fc-muted-fg)">Familiars squaring up...</p>}
              {duelState && <DuelView d={duelState} onShare={shareDuel} />}
              <FriendList
                friends={friends}
                loading={friendsLoading}
                query={query}
                results={results}
                searching={searching}
                disabled={dueling}
                onPick={onDuel}
                onRetry={loadFriends}
              />
            </section>
          </>
        )}

        <HowItWorks />
      </div>
    </main>
  );
}

function AppBar({ fid, pfpUrl, handle }: { fid: number; pfpUrl?: string; handle: string }) {
  return (
    <header className="glass sticky top-0 z-20 flex items-center gap-2.5 border-b border-(--fc-border)/70 px-[max(16px,var(--safe-left))] pt-[calc(var(--safe-top)+10px)] pb-2.5">
      <LogoMark size={32} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate text-[17px] font-bold tracking-tight">{config.name}</span>
      <span className="flex h-9 shrink-0 items-center gap-2 rounded-full border border-(--fc-border) bg-(--fc-muted)/80 py-1 pr-3 pl-1">
        {pfpUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={pfpUrl} alt="" className="h-7 w-7 rounded-full object-cover" />
        ) : (
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-(--fc-primary)/25 text-xs" aria-hidden>
            ✦
          </span>
        )}
        <span className="flex flex-col leading-none">
          <span className="max-w-[96px] truncate text-[11px] text-(--fc-muted-fg)">{handle}</span>
          <span className="text-[13px] font-semibold text-(--fc-gold) tabular-nums">#{fmt(fid)}</span>
        </span>
      </span>
    </header>
  );
}

function SectionHead({ kicker, title, sub }: { kicker: string; title: string; sub?: string }) {
  return (
    <div>
      <p className="text-[11px] font-semibold tracking-[0.22em] text-(--fc-primary) uppercase">{kicker}</p>
      <h2 className="mt-0.5 text-[22px] leading-tight font-bold tracking-tight">{title}</h2>
      {sub && <p className="mt-1 text-sm text-(--fc-muted-fg)">{sub}</p>}
    </div>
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
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-10 px-5 pt-[calc(var(--safe-top)+20px)] pb-[calc(var(--safe-bottom)+32px)]">
      <div className="flex items-center gap-2.5">
        <LogoMark size={32} />
        <span className="text-[17px] font-bold tracking-tight">{config.name}</span>
      </div>

      <section className="reveal flex flex-col items-center gap-5 text-center">
        <div className="relative flex h-44 w-44 items-center justify-center">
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
          <p className="inline-flex items-center rounded-full border border-(--fc-border) bg-(--fc-muted)/70 px-3 py-1 text-[11px] font-semibold tracking-[0.2em] text-(--fc-muted-fg) uppercase">
            {config.subtitle}
          </p>
          <h1 className="mt-4 text-[44px] leading-[1.02] font-bold tracking-[-0.03em]">
            Summon the creature
            <br />
            <span className="gold-text">in your number.</span>
          </h1>
          <p className="mx-auto mt-4 max-w-sm text-[15px] leading-relaxed text-(--fc-muted-fg)">{config.description}</p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-(--fc-primary) uppercase">How it works</p>
        <ol className="overflow-hidden rounded-3xl border border-(--fc-border) bg-(--fc-muted)/50">
          {LANDING_STEPS.map((s, i) => (
            <li key={s.title} className="flex items-center gap-3 border-(--fc-border)/70 p-4 not-first:border-t">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-(--fc-bg) text-xl" aria-hidden>
                {s.emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{s.title}</span>
                <span className="block text-sm text-(--fc-muted-fg)">{s.text}</span>
              </span>
              <span className="text-xs font-semibold text-(--fc-muted-fg) tabular-nums">0{i + 1}</span>
            </li>
          ))}
        </ol>
      </section>

      <SampleCard />

      <section className="flex flex-col gap-2 rounded-3xl border border-(--fc-primary)/50 bg-[linear-gradient(160deg,#7959ff33,#7959ff0d)] p-5 text-center">
        <h2 className="text-lg font-semibold tracking-tight">Open this inside Farcaster</h2>
        <p className="text-sm leading-relaxed text-(--fc-muted-fg)">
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
      <p className="mb-3 text-[11px] font-semibold tracking-[0.22em] text-(--fc-primary) uppercase">What you will summon</p>
      <div className="frame-mythic rounded-[28px] p-[2px] shadow-[0_0_40px_#7959ff33]">
        <div className="card-face holo relative flex flex-col items-center gap-4 overflow-hidden rounded-[26px] p-5">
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
              <div key={c} className="h-2 overflow-hidden rounded-full bg-(--fc-bg)">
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
    <section className="flex flex-1 flex-col items-center justify-center gap-7 py-2">
      <div className="text-center">
        <p className="text-[11px] font-semibold tracking-[0.22em] text-(--fc-primary) uppercase">The summoning</p>
        <h1 className="mt-1 text-[28px] leading-tight font-bold tracking-tight">
          {spinning ? "Something stirs..." : <>Every number <span className="gold-text">hides a creature.</span></>}
        </h1>
      </div>
      <div className={`relative flex h-68 w-68 items-center justify-center ${spinning ? "charging" : ""}`}>
        <div className="summon-glow absolute inset-6 rounded-full" style={{ background: "radial-gradient(circle, #7959ff66 0%, transparent 70%)" }} />
        {spinning && <div className="summon-burst absolute inset-0 rounded-full" />}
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
          <div className="text-[11px] font-semibold tracking-[0.3em] text-(--fc-muted-fg)">FID</div>
          <div className={`gold-text font-bold tracking-tight tabular-nums ${fmt(fid).length > 7 ? "text-3xl" : "text-4xl"}`}>{fmt(fid)}</div>
        </div>
      </div>
      <p className="min-h-5 text-center text-sm text-(--fc-muted-fg)">{spinning ? "Reading the digits of your number" : "Your FID decides its type, tier and stats."}</p>
      <button
        className="btn-primary press h-14 w-full max-w-xs rounded-full text-lg text-white shadow-[0_8px_32px_#7959ff77] disabled:opacity-70"
        style={{ background: config.accentColor }}
        onClick={onSummon}
        disabled={spinning}
      >
        {spinning ? "Summoning..." : "✦ Summon"}
      </button>
    </section>
  );
}

function Frame({ f, children }: { f: Familiar; children: React.ReactNode }) {
  const tier = f.tier.name;
  const style: React.CSSProperties =
    tier === "Mythic"
      ? { boxShadow: "0 0 40px #ff5fd255, 0 20px 48px #0008" }
      : tier === "Legendary"
        ? { background: "linear-gradient(135deg, #f2d27a, #c9a13b, #fff1c2, #c9a13b)", boxShadow: "0 0 32px #f2c14e44, 0 20px 48px #0008" }
        : { background: `linear-gradient(160deg, ${f.tier.color}, ${f.tier.color}55 55%, ${f.tier.color})`, boxShadow: "0 20px 48px #0008" };
  const holo = f.shiny || tier === "Mythic" || tier === "Legendary";
  return (
    <div className={`rounded-[28px] p-[2.5px] ${tier === "Mythic" ? "frame-mythic" : ""}`} style={style}>
      <div className={`card-face relative overflow-hidden rounded-[25.5px] ${holo ? "holo" : ""}`}>{children}</div>
    </div>
  );
}

function Chip({ children, color }: { children: React.ReactNode; color: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold" style={{ borderColor: `${color}66`, background: `${color}1a`, color }}>
      {children}
    </span>
  );
}

function Card({ f, p }: { f: Familiar; p: Persona }) {
  const cls = CLASSES[f.cls];
  const total = f.stats.power + f.stats.guard + f.stats.luck;
  return (
    <Frame f={f}>
      <div className="relative flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <Chip color={f.tier.color}>{f.tier.name}</Chip>
            {f.shiny && (
              <span className="rounded-full border border-(--fc-gold)/50 bg-(--fc-gold)/10 px-2.5 py-1 text-xs font-semibold">
                <span className="shiny-text">✦ Shiny</span>
              </span>
            )}
          </span>
          <span className="text-xs font-semibold text-(--fc-muted-fg) tabular-nums">#{fmt(f.fid)}</span>
        </div>

        <div
          className="creature-pop relative mx-auto flex h-40 w-40 items-center justify-center rounded-full"
          style={{ background: `radial-gradient(circle, ${f.element.color}66 0%, ${f.element.color}14 58%, transparent 72%)` }}
        >
          <div className="absolute inset-2 rounded-full border" style={{ borderColor: `${f.element.color}33` }} />
          <span className="float text-[84px] leading-none drop-shadow-[0_8px_16px_rgba(0,0,0,.55)]" aria-hidden>
            {f.species.emoji}
          </span>
        </div>

        <div className="text-center">
          <h1 className={`text-[28px] leading-tight font-bold tracking-tight ${f.shiny ? "shiny-text" : ""}`}>{capitalize(p.name)}</h1>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
            <Chip color={f.element.color}>
              {f.element.emoji} {f.element.name}
            </Chip>
            <span className="rounded-full bg-(--fc-bg)/70 px-2.5 py-1 text-xs font-semibold text-(--fc-muted-fg)">
              {f.species.name} · {cls.emoji} {f.cls}
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-(--fc-bg)/60 p-3">
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-[11px] font-semibold tracking-[0.18em] text-(--fc-muted-fg) uppercase">Stats</span>
            <span className="text-xs text-(--fc-muted-fg)">
              Total <span className="text-sm font-bold text-(--fc-fg) tabular-nums">{total}</span>
            </span>
          </div>
          <div className="flex flex-col gap-2">
            <StatBar label="⚡ Power" value={f.stats.power} color="#4da3ff" />
            <StatBar label="🛡 Guard" value={f.stats.guard} color="#5fd16f" />
            <StatBar label="✨ Luck" value={f.stats.luck} color="#f2d27a" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-2xl border border-(--fc-success)/35 bg-(--fc-success)/10 px-3 py-2">
            <div className="text-[11px] font-semibold tracking-wider text-(--fc-success) uppercase">Strong vs</div>
            <div className="font-semibold">
              {elementEmoji(f.strongVs)} {f.strongVs}
            </div>
          </div>
          <div className="rounded-2xl border border-(--fc-destructive)/35 bg-(--fc-destructive)/10 px-3 py-2">
            <div className="text-[11px] font-semibold tracking-wider text-(--fc-destructive) uppercase">Weak vs</div>
            <div className="font-semibold">
              {elementEmoji(f.weakVs)} {f.weakVs}
            </div>
          </div>
        </div>

        <div className="border-t border-(--fc-border)/70 pt-3 text-sm">
          <p className="leading-relaxed italic">&ldquo;{p.quirk}&rdquo;</p>
          <p className="mt-1.5 text-(--fc-muted-fg)">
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
      <span className="w-20 shrink-0 text-(--fc-muted-fg)">{label}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-(--fc-muted)">
        <div className="stat-fill h-full rounded-full" style={{ width: `${value}%`, background: `linear-gradient(90deg, ${color}99, ${color})`, boxShadow: `0 0 10px ${color}66` }} />
      </div>
      <span className="w-7 text-right font-bold tabular-nums">{value}</span>
    </div>
  );
}

function Fighter({ f, p, owner, score, advantage, won }: { f: Familiar; p: Persona; owner: string; score: number; advantage: boolean; won: boolean }) {
  return (
    <div
      className={`relative flex min-w-0 flex-1 flex-col items-center gap-1 rounded-3xl border p-3 pt-4 text-center transition-opacity ${won ? "winner-glow" : "opacity-60 saturate-50"}`}
      style={{ borderColor: won ? "#f2d27a" : "var(--fc-border)", background: `radial-gradient(100% 70% at 50% 0%, ${f.element.color}33, transparent 70%), #1a1338` }}
    >
      {won && <span className="absolute -top-3 rounded-full bg-(--fc-gold) px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-(--fc-bg) uppercase">👑 Winner</span>}
      <span className="text-[11px] font-semibold tracking-wider uppercase" style={{ color: f.tier.color }}>
        {f.shiny ? "✦ " : ""}
        {f.tier.name}
      </span>
      <span className="text-5xl leading-tight" aria-hidden>
        {f.species.emoji}
      </span>
      <span className="line-clamp-1 w-full text-sm font-semibold">{capitalize(p.name)}</span>
      <span className="text-xs text-(--fc-muted-fg)">
        {f.element.emoji} {f.element.name}
      </span>
      <span className="line-clamp-1 w-full text-xs text-(--fc-muted-fg)">
        {owner} · #{fmt(f.fid)}
      </span>
      <span className={`mt-1 text-3xl font-bold tracking-tight tabular-nums ${won ? "text-(--fc-gold)" : ""}`}>{score}</span>
      {advantage && <span className="rounded-full bg-(--fc-success)/15 px-2 py-0.5 text-[11px] font-semibold text-(--fc-success)">+25 type edge</span>}
    </div>
  );
}

function FriendRow({ f, disabled, onPick }: { f: Friend; disabled: boolean; onPick: (f: Friend) => void }) {
  const fam = summon(f.fid);
  return (
    <li key={f.fid} className="border-(--fc-border)/60 not-first:border-t">
      <button
        className="flex min-h-15 w-full items-center gap-3 px-3 py-2.5 text-left transition-colors active:bg-(--fc-bg)/70 disabled:opacity-50"
        onClick={() => onPick(f)}
        disabled={disabled}
      >
        <span className="relative shrink-0">
          {f.pfpUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={f.pfpUrl} alt="" className="h-10 w-10 rounded-full object-cover" loading="lazy" />
          ) : (
            <span className="block h-10 w-10 rounded-full bg-(--fc-border)" />
          )}
          {f.summoned && (
            <span
              className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-(--fc-bg) text-[10px]"
              style={{ background: fam.element.color }}
              aria-hidden
            >
              {fam.species.emoji}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{f.displayName}</span>
          <span className="block truncate text-[13px] text-(--fc-muted-fg)">@{f.username}</span>
        </span>
        {f.summoned ? (
          <span
            className="flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold"
            style={{ borderColor: `${fam.tier.color}66`, background: `${fam.tier.color}1a`, color: fam.tier.color }}
          >
            {fam.element.emoji} {fam.tier.name}
            <span className="text-(--fc-fg)" aria-hidden>
              ⚔️
            </span>
          </span>
        ) : (
          <span className="mystery flex shrink-0 flex-col items-end rounded-2xl border border-dashed border-(--fc-gold)/50 bg-(--fc-gold)/8 px-3 py-1 text-right text-xs font-semibold text-(--fc-gold)">
            ❔ Mystery
            <span className="block text-[10px] font-normal text-(--fc-muted-fg)">Tap to invite</span>
          </span>
        )}
      </button>
    </li>
  );
}

function FriendSection({ label, users, disabled, onPick }: { label: string; users: Friend[]; disabled: boolean; onPick: (f: Friend) => void }) {
  return (
    <div>
      <p className="mb-2 px-1 text-[11px] font-semibold tracking-[0.18em] text-(--fc-muted-fg) uppercase">{label}</p>
      <ul className="flex max-h-96 flex-col overflow-y-auto rounded-3xl border border-(--fc-border) bg-(--fc-muted)/40">
        {users.map((f) => (
          <FriendRow key={f.fid} f={f} disabled={disabled} onPick={onPick} />
        ))}
      </ul>
    </div>
  );
}

/** People you follow who match the search first, then matches from all of Farcaster once the search settles. */
function FriendList({
  friends,
  loading,
  query,
  results,
  searching,
  disabled,
  onPick,
  onRetry,
}: {
  friends: Friend[] | null;
  loading: boolean;
  query: string;
  results: Friend[] | null;
  searching: boolean;
  disabled: boolean;
  onPick: (f: Friend) => void;
  onRetry: () => void;
}) {
  const q = query.trim().replace(/^@/, "").toLowerCase();
  if (!q && (loading || friends === null))
    return (
      <ul className="flex flex-col overflow-hidden rounded-3xl border border-(--fc-border) bg-(--fc-muted)/40" role="status" aria-label="Finding who you follow">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex min-h-15 items-center gap-3 border-(--fc-border)/60 px-3 py-2.5 not-first:border-t">
            <span className="skeleton h-10 w-10 shrink-0 rounded-full" />
            <span className="flex flex-1 flex-col gap-1.5">
              <span className="skeleton h-3 w-2/5 rounded-full" />
              <span className="skeleton h-2.5 w-1/4 rounded-full" />
            </span>
            <span className="skeleton h-7 w-16 rounded-full" />
          </li>
        ))}
      </ul>
    );
  if (!q && friends?.length === 0)
    return (
      <button className="press h-11 rounded-full border border-(--fc-border) text-sm" onClick={onRetry}>
        Reload who you follow
      </button>
    );
  const following = (q ? (friends ?? []).filter((f) => f.username.toLowerCase().includes(q) || f.displayName.toLowerCase().includes(q)) : (friends ?? [])).slice(
    0,
    MAX_LISTED,
  );
  const known = new Set(following.map((f) => f.fid));
  const others = q ? (results ?? []).filter((f) => !known.has(f.fid)) : [];
  return (
    <div className="flex flex-col gap-4">
      {following.length > 0 && <FriendSection label="Following" users={following} disabled={disabled} onPick={onPick} />}
      {others.length > 0 && <FriendSection label="On Farcaster" users={others} disabled={disabled} onPick={onPick} />}
      {q && searching && <p className="fade-pulse px-1 text-sm text-(--fc-muted-fg)">Searching Farcaster...</p>}
      {q && !searching && results !== null && following.length === 0 && others.length === 0 && (
        <p className="rounded-2xl bg-(--fc-muted)/50 px-3 py-3 text-sm text-(--fc-muted-fg)">No one called @{q} on Farcaster.</p>
      )}
    </div>
  );
}

function DuelView({ d, onShare }: { d: DuelState; onShare: () => void }) {
  const { result, mine, theirs, rival, line } = d;
  const verdict = result.winner === "a" ? "Victory" : result.winner === "b" ? "Defeat" : "Draw";
  const tone = result.winner === "a" ? "text-(--fc-gold)" : result.winner === "b" ? "text-(--fc-destructive)" : "text-(--fc-muted-fg)";
  return (
    <div className="reveal versus flex flex-col gap-4 rounded-3xl border border-(--fc-border) p-4">
      <p className={`slam text-center text-[32px] leading-none font-black tracking-tight uppercase ${tone}`}>{verdict}</p>
      <div className="flex items-stretch gap-2 pt-2">
        <Fighter f={result.a.familiar} p={mine} owner="You" score={result.a.score} advantage={result.a.advantage} won={result.winner === "a"} />
        <div className="flex items-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-(--fc-border) bg-(--fc-bg) text-xs font-black text-(--fc-muted-fg)">VS</span>
        </div>
        <Fighter f={result.b.familiar} p={theirs} owner={`@${rival.username}`} score={result.b.score} advantage={result.b.advantage} won={result.winner === "b"} />
      </div>
      <p className="text-center text-sm leading-relaxed text-balance italic">&ldquo;{line}&rdquo;</p>
      <button className="btn-primary press h-12 rounded-full text-white" style={{ background: config.accentColor }} onClick={onShare}>
        {result.winner === "a" ? "Cast my victory" : result.winner === "b" ? "Cast my defeat" : "Cast the draw"}
      </button>
    </div>
  );
}

const RULES = [
  { icon: "👑", label: "Tier", text: "Lower FID, rarer. Mythic under 1,000, then Legendary, Epic, Rare, Uncommon, Common." },
  { icon: "🧬", label: "Species", text: "Digit sum, divided by 12. Type: FID divided by 6." },
  { icon: "⚡", label: "Power", text: "Higher for earlier numbers. 🛡 Guard: bigger digits." },
  { icon: "✨", label: "Luck", text: "Every 7, repeated digits, mirror numbers and round numbers." },
  { icon: "✦", label: "Shiny", text: "Numbers that read the same backwards, like 4224 or 777." },
  { icon: "🔁", label: "Types", text: "Storm beats Ember beats Moss beats Void beats Neon beats Frost beats Storm." },
  { icon: "⚔️", label: "Duels", text: "Power plus Guard plus Luck, +25 for the winning type." },
];

function HowItWorks() {
  return (
    <details className="group rounded-3xl border border-(--fc-border) bg-(--fc-muted)/30">
      <summary className="flex min-h-13 cursor-pointer list-none items-center justify-between px-4 font-semibold [&::-webkit-details-marker]:hidden">
        How your number decides
        <span className="text-(--fc-muted-fg) transition-transform group-open:rotate-45" aria-hidden>
          +
        </span>
      </summary>
      <ul className="flex flex-col px-4 pb-3">
        {RULES.map((r) => (
          <li key={r.label} className="flex gap-3 border-t border-(--fc-border)/60 py-2.5 text-sm">
            <span className="w-5 shrink-0 text-center" aria-hidden>
              {r.icon}
            </span>
            <span className="w-16 shrink-0 font-semibold">{r.label}</span>
            <span className="text-(--fc-muted-fg)">{r.text}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
