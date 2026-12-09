"use client";

import { LogoMark } from "@/lib/logo";
import { useCallback, useEffect, useState } from "react";
import { config } from "@/lib/config";
import {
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
async function getPersona(f: Familiar): Promise<Persona> {
  const cached = cachedPersona(f.fid);
  if (cached) return cached;
  const persona = sanitizePersona(await withTimeout(askAI({ task: "familiar", fid: f.fid }), AI_TIMEOUT_MS));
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
          <p className="fade-pulse text-[14px] text-(--fc-muted-fg)">Reading your Farcaster ID...</p>
        ) : (
          <>
            <p className="text-(--fc-muted-fg)">Could not verify your Farcaster account.</p>
            <button className={BTN_PRIMARY} onClick={verify}>
              Try again
            </button>
          </>
        )}
      </main>
    );
  }

  if (!activeFid) return <OpenInFarcaster />;
  const fid = activeFid;
  const familiar = summon(fid);

  async function onSummon() {
    if (phase === "summoning") return;
    tap();
    setPhase("summoning");
    const [p] = await Promise.all([getPersona(familiar), wait(MIN_SPIN_MS)]);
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
    <main className="mx-auto flex min-h-dvh max-w-md flex-col pb-[calc(var(--safe-bottom)+32px)]">
      {notice && (
        <div
          role="status"
          className="reveal fixed inset-x-0 bottom-[calc(var(--safe-bottom)+16px)] z-50 mx-auto w-fit max-w-[92%] rounded-full border border-white/10 bg-(--fc-muted)/95 px-4 py-2.5 text-center text-[13px] text-(--fc-fg)/80 shadow-2xl backdrop-blur"
          onClick={() => setNotice(null)}
        >
          {notice}
        </div>
      )}
      <AppBar fid={fid} pfpUrl={user.pfpUrl} />

      <div className="flex flex-1 flex-col gap-10 px-[max(20px,var(--safe-left))] pt-4">
        {phase !== "revealed" || !persona ? (
          <SummonCircle fid={fid} spinning={phase === "summoning" || restoring} onSummon={onSummon} />
        ) : (
          <>
            <section className="reveal flex flex-col gap-3">
              <Card f={familiar} p={persona} />
              <button className={BTN_PRIMARY} onClick={shareCard}>
                Cast my familiar
              </button>
              {verified.admin && (
                <button
                  className={`press h-10 rounded-full text-[13px] font-medium ${resetState === "armed" || resetState === "failed" ? "bg-(--fc-destructive)/12 text-(--fc-destructive)" : "text-(--fc-muted-fg)"}`}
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
            </section>

            <section className="reveal flex flex-col gap-4 [animation-delay:120ms]">
              <SectionHead title="Duel" sub="Pick someone you follow, or search anyone on Farcaster." />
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
                <label className="flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-(--fc-muted) px-4 ring-1 ring-white/[0.06] transition-shadow focus-within:ring-2 focus-within:ring-(--fc-primary)">
                  <SearchIcon />
                  <input
                    className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-(--fc-muted-fg)"
                    placeholder="Search Farcaster"
                    aria-label="Search or type @username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <button className={query.trim() ? BTN_PRIMARY : BTN_SECONDARY} disabled={dueling || !query.trim()}>
                  {dueling ? "Fighting" : "Duel"}
                </button>
              </form>
              {duelError && <p className="px-1 text-[13px] text-(--fc-destructive)">{duelError}</p>}
              {inviting && (
                <div className="reveal flex flex-col gap-4 rounded-3xl bg-(--fc-muted) p-4 ring-1 ring-white/[0.06]">
                  <div className="flex items-center gap-3">
                    <Avatar url={inviting.pfpUrl} size={44} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold">@{inviting.username}</p>
                      <p className="text-[13px] text-(--fc-muted-fg)">Hasn&apos;t summoned yet. Call them out.</p>
                    </div>
                    <button
                      className="press flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-(--fc-muted-fg)"
                      aria-label="Close"
                      onClick={() => setInviting(null)}
                    >
                      ×
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button className={BTN_PRIMARY} onClick={() => challengePublicly(inviting)}>
                      Post a challenge
                    </button>
                    <button className={BTN_SECONDARY} onClick={() => inviteByDm(inviting)}>
                      Send a DM
                    </button>
                  </div>
                </div>
              )}
              {dueling && !duelState && <p className="fade-pulse text-center text-[13px] text-(--fc-muted-fg)">Familiars squaring up...</p>}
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

const BTN_PRIMARY =
  "press inline-flex h-12 shrink-0 items-center justify-center rounded-full bg-(--fc-primary) px-5 text-[15px] font-semibold text-white disabled:opacity-40";
const BTN_SECONDARY =
  "press inline-flex h-12 shrink-0 items-center justify-center rounded-full bg-white/[0.07] px-5 text-[15px] font-semibold text-(--fc-fg) disabled:opacity-40";
const FRIENDS_PREVIEW = 8;

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-(--fc-muted-fg)" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function Avatar({ url, size }: { url: string | null | undefined; size: number }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} loading="lazy" />
  ) : (
    <span className="block shrink-0 rounded-full bg-white/[0.08]" style={{ width: size, height: size }} />
  );
}

function AppBar({ fid, pfpUrl }: { fid: number; pfpUrl?: string }) {
  return (
    <header className="glass sticky top-0 z-20 px-[max(20px,var(--safe-left))] pt-(--safe-top)">
      <div className="flex h-14 items-center gap-2.5">
        <LogoMark size={28} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-[16px] font-semibold tracking-tight">{config.name}</span>
        <span className="text-[13px] text-(--fc-muted-fg) tabular-nums">FID {fmt(fid)}</span>
        <Avatar url={pfpUrl} size={28} />
      </div>
    </header>
  );
}

function SectionHead({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="px-1">
      <h2 className="text-[22px] leading-tight font-semibold tracking-[-0.02em]">{title}</h2>
      {sub && <p className="mt-1 text-[14px] text-(--fc-muted-fg)">{sub}</p>}
    </div>
  );
}

function SummonLoader() {
  return (
    <div className="relative h-20 w-20" role="status" aria-label="Loading">
      <svg className="summon-ring fast-ish absolute inset-0" viewBox="0 0 100 100" aria-hidden>
        <circle cx="50" cy="50" r="44" fill="none" stroke="#7959ff" strokeWidth="3" strokeDasharray="60 220" strokeLinecap="round" />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <LogoMark size={32} />
      </div>
    </div>
  );
}

const LANDING_STEPS = [
  { title: "Open it in Farcaster", text: "Your verified Farcaster ID is the seed. No sign up." },
  { title: "Summon your familiar", text: "Your number becomes a creature with a type, a tier and stats." },
  { title: "Duel and cast", text: "Challenge someone you follow, then cast the result." },
];

function OpenInFarcaster() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-12 px-6 pt-[calc(var(--safe-top)+20px)] pb-[calc(var(--safe-bottom)+40px)]">
      <div className="flex items-center gap-2.5">
        <LogoMark size={28} />
        <span className="text-[16px] font-semibold tracking-tight">{config.name}</span>
      </div>

      <section className="reveal flex flex-col items-center gap-6 text-center">
        <RingMark size={168} />
        <div>
          <h1 className="text-[40px] leading-[1.05] font-semibold tracking-[-0.03em]">
            Summon the creature <span className="text-(--fc-primary-soft)">in your number.</span>
          </h1>
          <p className="mx-auto mt-4 max-w-sm text-[16px] leading-relaxed text-(--fc-muted-fg)">{config.description}</p>
        </div>
      </section>

      <ol className="flex flex-col gap-5">
        {LANDING_STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-4">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[13px] font-semibold tabular-nums">{i + 1}</span>
            <span>
              <span className="block text-[16px] font-semibold">{s.title}</span>
              <span className="mt-0.5 block text-[14px] leading-relaxed text-(--fc-muted-fg)">{s.text}</span>
            </span>
          </li>
        ))}
      </ol>

      <section className="rounded-3xl bg-(--fc-muted) p-6 text-center ring-1 ring-white/[0.06]">
        <h2 className="text-[18px] font-semibold tracking-tight">Open this inside Farcaster</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-(--fc-muted-fg)">
          Your familiar comes from your verified Farcaster ID, so it only opens inside Farcaster. Tap this link in a cast, or find {config.name} in mini apps.
        </p>
      </section>
    </main>
  );
}

/** The summoning circle, used on the landing and summon screens. */
function RingMark({ size, spinning = false, children }: { size: number; spinning?: boolean; children?: React.ReactNode }) {
  return (
    <div className={`relative flex items-center justify-center ${spinning ? "charging" : ""}`} style={{ width: size, height: size }}>
      <div className="summon-glow absolute inset-[18%] rounded-full" style={{ background: "radial-gradient(circle, #7959ff40 0%, transparent 70%)" }} />
      {spinning && <div className="summon-burst absolute inset-0 rounded-full" />}
      <svg className={`summon-ring absolute inset-0 ${spinning ? "fast" : ""}`} viewBox="0 0 200 200" aria-hidden>
        <circle cx="100" cy="100" r="96" fill="none" stroke="#ffffff1f" strokeWidth="1" />
        <circle cx="100" cy="100" r="96" fill="none" stroke="#7959ff" strokeWidth="2" strokeDasharray="90 513" strokeLinecap="round" />
        <circle cx="100" cy="100" r="80" fill="none" stroke="#ffffff14" strokeWidth="1" strokeDasharray="2 6" />
        <polygon points="100,28 162,136 38,136" fill="none" stroke="#ffffff1a" strokeWidth="1" />
        <polygon points="100,172 38,64 162,64" fill="none" stroke="#ffffff1a" strokeWidth="1" />
      </svg>
      <div className="relative">{children ?? <span className="float block text-6xl" aria-hidden>🐉</span>}</div>
    </div>
  );
}

function SummonCircle({ fid, spinning, onSummon }: { fid: number; spinning: boolean; onSummon: () => void }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-8 py-6 text-center">
      <div>
        <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.025em]">{spinning ? "Something stirs..." : "Every number hides a creature."}</h1>
        <p className="mt-2 text-[15px] text-(--fc-muted-fg)">{spinning ? "Reading the digits of your number" : "Your FID decides its type, tier and stats."}</p>
      </div>
      <RingMark size={248} spinning={spinning}>
        <div className={spinning ? "fade-pulse" : ""}>
          <div className="text-[12px] font-medium text-(--fc-muted-fg)">FID</div>
          <div className={`font-semibold tracking-tight tabular-nums ${fmt(fid).length > 7 ? "text-[30px]" : "text-[36px]"}`}>{fmt(fid)}</div>
        </div>
      </RingMark>
      <button className={`${BTN_PRIMARY} h-14 w-full max-w-xs text-[16px]`} onClick={onSummon} disabled={spinning}>
        {spinning ? "Summoning..." : "Summon"}
      </button>
    </section>
  );
}

function Card({ f, p }: { f: Familiar; p: Persona }) {
  const rare = f.shiny || f.tier.name === "Mythic" || f.tier.name === "Legendary";
  return (
    <article
      className="relative overflow-hidden rounded-[28px] bg-(--fc-muted) p-5 ring-1"
      style={{ ["--tw-ring-color" as string]: rare ? `${f.tier.color}80` : "rgb(255 255 255 / 0.06)" }}
    >
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-56" style={{ background: `radial-gradient(70% 100% at 50% 0%, ${f.element.color}22, transparent)` }} />
      <div className="relative flex items-center justify-between text-[13px]">
        <span className="flex items-center gap-2 font-semibold" style={{ color: f.tier.color }}>
          <span className="h-2 w-2 rounded-full" style={{ background: f.tier.color }} />
          {f.tier.name}
          {f.shiny && <span className="shiny-text">· Shiny</span>}
        </span>
        <span className="text-(--fc-muted-fg) tabular-nums">#{fmt(f.fid)}</span>
      </div>

      <div className="creature-pop relative mx-auto mt-3 flex h-32 w-32 items-center justify-center rounded-full" style={{ background: `${f.element.color}14` }}>
        <span className="float text-[72px] leading-none" aria-hidden>
          {f.species.emoji}
        </span>
      </div>

      <div className="relative mt-4 text-center">
        <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.025em]">{capitalize(p.name)}</h1>
        <p className="mt-1 text-[14px] text-(--fc-muted-fg)">
          {f.element.emoji} {f.element.name} {f.species.name} · {f.cls}
        </p>
      </div>

      <div className="relative mt-5 grid grid-cols-3 gap-2">
        <Stat label="Power" value={f.stats.power} />
        <Stat label="Guard" value={f.stats.guard} />
        <Stat label="Luck" value={f.stats.luck} />
      </div>

      <div className="relative mt-2 grid grid-cols-2 gap-2 text-[13px]">
        <div className="rounded-2xl bg-white/[0.04] px-3 py-2.5">
          <div className="text-(--fc-muted-fg)">Strong vs</div>
          <div className="mt-0.5 font-semibold">
            {elementEmoji(f.strongVs)} {f.strongVs}
          </div>
        </div>
        <div className="rounded-2xl bg-white/[0.04] px-3 py-2.5">
          <div className="text-(--fc-muted-fg)">Weak vs</div>
          <div className="mt-0.5 font-semibold">
            {elementEmoji(f.weakVs)} {f.weakVs}
          </div>
        </div>
      </div>

      <p className="relative mt-5 text-[15px] leading-relaxed text-(--fc-fg)/90">{p.quirk}</p>
      <p className="relative mt-2 text-[13px] text-(--fc-muted-fg)">
        Weakness: <span className="text-(--fc-fg)/80">{p.weakness}</span>
      </p>
    </article>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] px-3 py-2.5">
      <div className="text-[12px] text-(--fc-muted-fg)">{label}</div>
      <div className="text-[22px] leading-tight font-semibold tracking-tight tabular-nums">{value}</div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.08]">
        <div className="stat-fill h-full rounded-full bg-(--fc-primary)" style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

function Fighter({ f, p, owner, score, advantage, won }: { f: Familiar; p: Persona; owner: string; score: number; advantage: boolean; won: boolean }) {
  return (
    <div
      className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-2xl bg-white/[0.04] px-2 py-4 text-center ${won ? "ring-1 ring-(--fc-gold)/60" : "opacity-60"}`}
    >
      <span className="text-[12px] font-semibold" style={{ color: f.tier.color }}>
        {f.tier.name}
      </span>
      <span className="my-1 text-[44px] leading-none" aria-hidden>
        {f.species.emoji}
      </span>
      <span className="line-clamp-1 w-full text-[14px] font-semibold">{capitalize(p.name)}</span>
      <span className="line-clamp-1 w-full text-[12px] text-(--fc-muted-fg)">{owner}</span>
      <span className={`mt-1 text-[28px] font-semibold tracking-tight tabular-nums ${won ? "text-(--fc-gold)" : ""}`}>{score}</span>
      {advantage && <span className="text-[12px] font-medium text-(--fc-success)">+25 type edge</span>}
    </div>
  );
}

function FriendRow({ f, disabled, onPick }: { f: Friend; disabled: boolean; onPick: (f: Friend) => void }) {
  const fam = summon(f.fid);
  return (
    <li>
      <button
        className="press flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition-colors active:bg-white/[0.04] disabled:opacity-50"
        onClick={() => onPick(f)}
        disabled={disabled}
      >
        <span className="relative shrink-0">
          <Avatar url={f.pfpUrl} size={44} />
          {f.summoned && (
            <span
              className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full text-[10px] ring-2 ring-(--fc-bg)"
              style={{ background: fam.element.color }}
              aria-hidden
            >
              {fam.species.emoji}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{f.displayName}</span>
          <span className="block truncate text-[13px] text-(--fc-muted-fg)">
            @{f.username} ·{" "}
            {f.summoned ? <span style={{ color: fam.tier.color }}>{fam.tier.name}</span> : <span>❔ Mystery</span>}
          </span>
        </span>
        {f.summoned ? (
          <span className="shrink-0 rounded-full bg-(--fc-primary)/15 px-3.5 py-1.5 text-[13px] font-semibold text-(--fc-primary-soft)">Duel</span>
        ) : (
          <span className="shrink-0 rounded-full bg-white/[0.07] px-3.5 py-1.5 text-[13px] font-semibold text-(--fc-fg)/80">Invite</span>
        )}
      </button>
    </li>
  );
}

function FriendSection({ label, users, disabled, onPick }: { label: string; users: Friend[]; disabled: boolean; onPick: (f: Friend) => void }) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? users : users.slice(0, FRIENDS_PREVIEW);
  return (
    <div>
      <p className="mb-1 px-2 text-[13px] font-semibold text-(--fc-muted-fg)">{label}</p>
      <ul className="-mx-2 flex flex-col">
        {shown.map((f) => (
          <FriendRow key={f.fid} f={f} disabled={disabled} onPick={onPick} />
        ))}
      </ul>
      {users.length > shown.length && (
        <button className="press mt-1 h-10 w-full rounded-full text-[14px] font-semibold text-(--fc-primary-soft)" onClick={() => setShowAll(true)}>
          Show {users.length - shown.length} more
        </button>
      )}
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
      <ul className="flex flex-col gap-1" role="status" aria-label="Finding who you follow">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex items-center gap-3 py-2.5">
            <span className="skeleton h-11 w-11 shrink-0 rounded-full" />
            <span className="flex flex-1 flex-col gap-1.5">
              <span className="skeleton h-3 w-2/5 rounded-full" />
              <span className="skeleton h-2.5 w-1/4 rounded-full" />
            </span>
            <span className="skeleton h-8 w-16 rounded-full" />
          </li>
        ))}
      </ul>
    );
  if (!q && friends?.length === 0)
    return (
      <button className={BTN_SECONDARY} onClick={onRetry}>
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
    <div className="flex flex-col gap-5">
      {following.length > 0 && <FriendSection label="Following" users={following} disabled={disabled} onPick={onPick} />}
      {others.length > 0 && <FriendSection label="On Farcaster" users={others} disabled={disabled} onPick={onPick} />}
      {q && searching && <p className="fade-pulse px-1 text-[13px] text-(--fc-muted-fg)">Searching Farcaster...</p>}
      {q && !searching && results !== null && following.length === 0 && others.length === 0 && (
        <p className="px-1 text-[14px] text-(--fc-muted-fg)">No one called @{q} on Farcaster.</p>
      )}
    </div>
  );
}

function DuelView({ d, onShare }: { d: DuelState; onShare: () => void }) {
  const { result, mine, theirs, rival, line } = d;
  const verdict = result.winner === "a" ? "Victory" : result.winner === "b" ? "Defeat" : "Draw";
  const tone = result.winner === "a" ? "text-(--fc-gold)" : result.winner === "b" ? "text-(--fc-destructive)" : "text-(--fc-fg)";
  return (
    <div className="reveal flex flex-col gap-4 rounded-3xl bg-(--fc-muted) p-4 ring-1 ring-white/[0.06]">
      <div className="flex items-baseline justify-between px-1">
        <p className={`slam text-[26px] leading-none font-semibold tracking-[-0.02em] ${tone}`}>{verdict}</p>
        <p className="text-[13px] text-(--fc-muted-fg)">vs @{rival.username}</p>
      </div>
      <div className="flex items-stretch gap-2">
        <Fighter f={result.a.familiar} p={mine} owner="You" score={result.a.score} advantage={result.a.advantage} won={result.winner === "a"} />
        <div className="flex items-center text-[12px] font-semibold text-(--fc-muted-fg)">vs</div>
        <Fighter f={result.b.familiar} p={theirs} owner={`@${rival.username}`} score={result.b.score} advantage={result.b.advantage} won={result.winner === "b"} />
      </div>
      <p className="px-1 text-[15px] leading-relaxed text-(--fc-fg)/90">{line}</p>
      <button className={BTN_PRIMARY} onClick={onShare}>
        {result.winner === "a" ? "Cast my victory" : result.winner === "b" ? "Cast my defeat" : "Cast the draw"}
      </button>
    </div>
  );
}

const RULES = [
  { label: "Tier", text: "Lower FID, rarer. Mythic under 1,000, then Legendary, Epic, Rare, Uncommon, Common." },
  { label: "Species", text: "Sum of the digits, divided by 12. Element: FID divided by 6." },
  { label: "Power", text: "Higher for earlier numbers." },
  { label: "Guard", text: "Higher for bigger digits." },
  { label: "Luck", text: "Every 7, repeated digits, mirror numbers and round numbers." },
  { label: "Shiny", text: "Numbers that read the same backwards, like 4224 or 777." },
  { label: "Elements", text: "Storm beats Ember beats Moss beats Void beats Neon beats Frost beats Storm." },
  { label: "Duels", text: "Power plus Guard plus Luck, +25 for the winning element." },
];

function HowItWorks() {
  return (
    <details className="group rounded-3xl bg-(--fc-muted) ring-1 ring-white/[0.06]">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between px-5 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
        How your number decides
        <span className="text-lg text-(--fc-muted-fg) transition-transform group-open:rotate-45" aria-hidden>
          +
        </span>
      </summary>
      <dl className="flex flex-col px-5 pb-4">
        {RULES.map((r) => (
          <div key={r.label} className="flex gap-4 border-t border-white/[0.06] py-3 text-[14px]">
            <dt className="w-20 shrink-0 font-semibold">{r.label}</dt>
            <dd className="text-(--fc-muted-fg)">{r.text}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
