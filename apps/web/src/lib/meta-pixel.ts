"use client";
/**
 * Meta Pixel for Litma's ads (website only; the phone app uses the Meta SDK, lib/data/meta_ads.dart).
 *
 * Loaded only when NEXT_PUBLIC_META_PIXEL_ID is set (repo variable META_PIXEL_ID), never in the
 * desktop app, never in local mode, and never when the writer has switched off Settings → Usage
 * statistics. It runs only on the public pages people reach from an ad (home, download, sign-up,
 * help), never inside the writing app, so it can't see works, titles or document ids. Automatic
 * events (button clicks, page metadata) are switched off with `autoConfig`; the pixel sends only a
 * PageView on those pages and CompleteRegistration after an email sign-up.
 */
import { usageStatsOn } from "./analytics";
import { isSupabaseConfigured } from "./supabase/config";

type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue: unknown[][]; loaded: boolean; version: string; push: unknown };

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "";
const DESKTOP = process.env.NEXT_PUBLIC_DESKTOP === "1";

/** Public pages an ad leads to. Paths are matched without the trailing slash. */
const AD_PAGES = ["", "/download", "/signup", "/help"];

export function isAdPage(pathname: string) {
  const p = pathname.replace(/\/+$/, "");
  return AD_PAGES.some((a) => p === a || (a === "/help" && p.startsWith("/help/")));
}

export const metaPixelOn = () =>
  typeof window !== "undefined" && !!META_PIXEL_ID && !DESKTOP && isSupabaseConfigured && !("litmaDesktop" in window) && usageStatsOn();

let loaded = false;

function load() {
  if (loaded || window.fbq) return (loaded = true);
  const q: Fbq = Object.assign(
    (...args: unknown[]) => (q.callMethod ? q.callMethod(...args) : q.queue.push(args)),
    { queue: [] as unknown[][], loaded: true, version: "2.0", push: undefined as unknown },
  );
  q.push = q;
  window.fbq = window._fbq = q;
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(s);
  // no automatic button-click or page-metadata events: only the events below are sent
  q("set", "autoConfig", false, META_PIXEL_ID);
  q("init", META_PIXEL_ID);
  loaded = true;
  return true;
}

/** A PageView for a public ad page (called on every route change; does nothing elsewhere). */
export function metaPageView(pathname: string) {
  if (!metaPixelOn() || !isAdPage(pathname)) return;
  load();
  window.fbq?.("track", "PageView");
}

/** A standard Meta event, e.g. CompleteRegistration after an email sign-up. */
export function metaEvent(name: "CompleteRegistration" | "Lead") {
  if (!metaPixelOn()) return;
  load();
  window.fbq?.("track", name);
}
