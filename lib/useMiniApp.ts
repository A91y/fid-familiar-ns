"use client";

import { sdk, type Context } from "@farcaster/miniapp-sdk";
import { useEffect, useState } from "react";

export type User = Context.UserContext;

/** Used when the page is opened in a normal browser (local dev), so you can build without Farcaster. */
const BROWSER_USER: User = { fid: 0, username: "browser", displayName: "Browser Tester" };

// React runs effects twice in dev. ready() must only be sent once.
let readySent = false;

export type MiniApp = {
  /** false until the SDK has answered. Render a skeleton until then. */
  loaded: boolean;
  /** true inside a Farcaster client, false in a normal browser tab. */
  inMiniApp: boolean;
  /** Who opened the app. Display only: NOT verified. Use authFetch + lib/auth.ts for anything that matters. */
  user: User;
  /** Full context: client (platform, safeAreaInsets, added), location (e.g. the cast it was opened from). null in a browser. */
  context: Context.MiniAppContext | null;
};

/**
 * Call once at the top of your app. Handles the one thing every mini app MUST do:
 * call sdk.actions.ready() to hide the splash screen. Without it, users see the splash forever.
 */
export function useMiniApp(): MiniApp {
  const [state, setState] = useState<MiniApp>({ loaded: false, inMiniApp: false, user: BROWSER_USER, context: null });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const inMiniApp = await sdk.isInMiniApp();
      if (!inMiniApp) {
        if (!cancelled) setState({ loaded: true, inMiniApp: false, user: BROWSER_USER, context: null });
        return;
      }
      const context = await sdk.context;
      if (!cancelled) setState({ loaded: true, inMiniApp: true, user: context.user, context });
      // Host safe areas win over env(): the host sheet already sits below the status bar.
      const inset = context.client.safeAreaInsets;
      if (inset) {
        const root = document.documentElement.style;
        for (const side of ["top", "bottom", "left", "right"] as const) root.setProperty(`--safe-${side}`, `${inset[side]}px`);
      }
      if (!readySent) {
        readySent = true;
        await sdk.actions.ready();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}

/** fetch() that adds a verified Farcaster identity (Quick Auth JWT) when inside Farcaster. Server side: lib/auth.ts. */
export async function authFetch(input: string, init?: RequestInit): Promise<Response> {
  if (await sdk.isInMiniApp()) return sdk.quickAuth.fetch(input, init);
  return fetch(input, init);
}

/** Opens the cast composer with your app attached as a launchable card. In a browser it only logs. */
export async function share(text: string, path = "/"): Promise<void> {
  const url = new URL(path, window.location.origin).toString();
  if (await sdk.isInMiniApp()) {
    await sdk.actions.composeCast({ text, embeds: [url] });
  } else {
    console.log("[share] would cast:", { text, embeds: [url] });
  }
}

/** Light haptic tap on mobile. No-op elsewhere. */
export function tap(): void {
  sdk.haptics.impactOccurred("light").catch(() => {});
}

export { sdk };
