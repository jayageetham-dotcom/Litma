"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * How big the writing shows on a phone's screen (owner, 5 Dec 2026: "a little big", "don't make
 * it too tight"). The work's own size (12 pt) stays the printed size; phones show it a little
 * smaller with slightly closer lines, and a two-finger pinch zooms it for this device. Same
 * numbers as the phone app's `lib/editor/text_zoom.dart`.
 */
export const PHONE_TEXT_SCALE = 15 / 16;
export const PHONE_LINE_SCALE = 0.92;
export const MIN_ZOOM = 0.7;
export const MAX_ZOOM = 1.8;
const KEY = "litma:editor-zoom";

/** A zoom from a pinch: kept inside the limits, and close to 100% it settles on 100%. */
export function clampZoom(z: number): number {
  const c = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  return Math.abs(c - 1) < 0.04 ? 1 : c;
}

function saved(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return v > 0 ? clampZoom(v) : 1;
  } catch {
    return 1;
  }
}

/**
 * Pinch to zoom the writing inside [ref] while [on] (the phone's one continuous sheet). The
 * page's own pinch zoom is off (viewport maximum-scale=1), so two fingers here change the text
 * size instead; one finger scrolls and selects as before. Returns the zoom and whether a pinch
 * is under way.
 */
export function usePinchZoom(ref: RefObject<HTMLElement | null>, on: boolean): { zoom: number; pinching: boolean } {
  const [zoom, setZoom] = useState(1);
  const [pinching, setPinching] = useState(false);
  useEffect(() => setZoom(saved()), []);
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    let from = 0;
    let zoomFrom = 1;
    let now = saved();
    const span = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      from = span(e.touches);
      zoomFrom = now;
      setPinching(true);
    };
    const move = (e: TouchEvent) => {
      if (!from || e.touches.length !== 2) return;
      e.preventDefault(); // no scrolling while two fingers zoom
      const z = clampZoom((zoomFrom * span(e.touches)) / from);
      if (Math.abs(z - now) < 0.01) return;
      now = z;
      setZoom(z);
    };
    const end = (e: TouchEvent) => {
      if (!from || e.touches.length >= 2) return;
      from = 0;
      setPinching(false);
      try {
        localStorage.setItem(KEY, String(now));
      } catch {
        /* private mode: the zoom lasts this visit */
      }
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end, { passive: true });
    el.addEventListener("touchcancel", end, { passive: true });
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [ref, on]);
  return { zoom, pinching };
}
