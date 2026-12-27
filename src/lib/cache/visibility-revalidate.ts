"use client";

let lastFocusAt = 0;
const MIN_FOCUS_GAP_MS = 2_000;

/** Coalesce rapid visibility/focus events (CACHE-TEST-020). */
export function shouldRunVisibilityRevalidate() {
  const now = Date.now();
  if (now - lastFocusAt < MIN_FOCUS_GAP_MS) return false;
  lastFocusAt = now;
  return true;
}