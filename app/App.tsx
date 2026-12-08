"use client";

/**
 * YOUR APP LIVES HERE. Replace this demo with your idea.
 * It shows the 3 building blocks most mini apps need:
 *   1. who is playing   (useMiniApp().user)
 *   2. an AI reply      (POST /api/ai, see app/api/ai/route.ts)
 *   3. share to feed    (share(), posts a cast with your app attached)
 */
import { useState } from "react";
import { config } from "@/lib/config";
import { authFetch, share, tap, useMiniApp } from "@/lib/useMiniApp";

type Msg = { role: "user" | "assistant"; content: string };

export default function App() {
  const { loaded, inMiniApp, user } = useMiniApp();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    tap();
    const next: Msg[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setMessages([...next, { role: "assistant", content: data.text }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return <main className="min-h-dvh" />;

  return (
    // Safe areas come from CSS vars set by useMiniApp (see app/globals.css).
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 px-[max(16px,var(--safe-left))] pt-[calc(var(--safe-top)+16px)] pb-[calc(var(--safe-bottom)+16px)]">
      <header className="flex items-center gap-3">
        {user.pfpUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.pfpUrl} alt="" className="h-10 w-10 rounded-full" />
        ) : (
          <div className="h-10 w-10 rounded-full" style={{ background: config.accentColor }} />
        )}
        <div className="flex-1">
          <div className="font-semibold">{user.displayName ?? user.username ?? `fid ${user.fid}`}</div>
          <div className="text-sm text-(--fc-muted-fg)">{inMiniApp ? `@${user.username}` : "Browser mode (not in Farcaster)"}</div>
        </div>
      </header>

      <h1 className="text-2xl font-semibold">{config.name}</h1>

      <section className="flex flex-1 flex-col gap-2">
        {messages.map((m, i) => (
          <p
            key={i}
            className={`max-w-[85%] rounded-2xl px-3 py-2 ${m.role === "user" ? "self-end text-white" : "self-start bg-(--fc-muted)"}`}
            style={m.role === "user" ? { background: config.accentColor } : undefined}
          >
            {m.content}
          </p>
        ))}
        {busy && <p className="self-start text-(--fc-muted-fg)">Thinking...</p>}
        {error && <p className="text-sm text-(--fc-destructive)">{error}</p>}
      </section>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          className="h-12 flex-1 rounded-full border border-(--fc-border) bg-(--fc-bg) px-4 outline-none focus:border-(--fc-primary)"
          placeholder="Say something to the AI"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button className="h-12 rounded-full px-5 text-white active:scale-[.98] disabled:opacity-50" style={{ background: config.accentColor }} disabled={busy}>
          Send
        </button>
      </form>

      <button
        className="h-12 rounded-full border border-(--fc-border) active:scale-[.98]"
        onClick={() => {
          tap();
          share(`I'm trying ${config.name}`);
        }}
      >
        Share to feed
      </button>
    </main>
  );
}
