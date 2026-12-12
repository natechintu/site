import { useEffect, useLayoutEffect, useRef } from "react";

import { Spinner } from "./ui";

// --------------------------------------------------------------------------
// Smooth page opens (2026-12).
//
// Admin pages used to fetch their data in an effect AFTER they mounted, so a
// page switch went: old page → blank → content pops in. Now each page also
// has a route `loader` built with `adminLoader`, and the router:
//   - runs it when a nav link is hovered (links use preload="intent"),
//   - keeps the current page on screen until it resolves (up to pendingMs),
//   - then mounts the new page with its data already there.
// The page seeds its state from the loader and skips its own first fetch when
// that data is fresh, so nothing is fetched twice. Its own `load()` stays the
// way to refresh after an edit.
//
// Loaders never throw and never run on the server: on the server (a hard
// refresh) or on an error they return null and the page falls back to
// fetching for itself, showing its own spinner or error exactly as before.
// --------------------------------------------------------------------------

export type Preloaded<T> = { value: T; at: number } | null;

/** A route loader that fetches on the client only and never throws. */
export function adminLoader<T, A = unknown>(fetch: (args: A) => Promise<T>) {
  return async (args: A): Promise<Preloaded<T>> => {
    if (typeof window === "undefined") return null;
    try {
      return { value: await fetch(args), at: Date.now() };
    } catch {
      return null;
    }
  };
}

/** Route options every admin page shares: how long to hold the old page, and what to show after that. */
export const adminRoute = {
  // Hold the current page for up to 600ms while the next one loads; past
  // that, show the spinner so a slow connection still gets feedback.
  pendingMs: 600,
  pendingMinMs: 250,
  pendingComponent: () => <Spinner />,
  // Data fetched on hover counts as fresh for 20s, so the click reuses it
  // instead of fetching again. (The router-wide default is 0 because the
  // public pages want fresh data on every visit.)
  preloadStaleTime: 20_000,
} as const;

/** Loader data younger than this is used as-is; older (a revisit from the cache) is shown and then refreshed. */
const FRESH_MS = 5_000;

export function freshValue<T>(pre: Preloaded<T> | undefined): T | null {
  return pre ? pre.value : null;
}

/**
 * Runs `load` on mount unless the loader's data is fresh. Use in place of
 * `useEffect(() => { void load() }, [load])`.
 */
export function useFirstLoad(pre: Preloaded<unknown> | undefined, load: () => unknown) {
  const skip = useRef(Boolean(pre && Date.now() - pre.at < FRESH_MS));
  useEffect(() => {
    if (skip.current) {
      skip.current = false;
      return;
    }
    void load();
  }, [load]);
}

/**
 * For effects that fetch with parameters (range, view): returns a function
 * that answers true exactly once, on the first run, when the loader's data is
 * fresh, so that run can be skipped.
 */
export function useSkipFirst(pre: Preloaded<unknown> | undefined) {
  const skip = useRef(Boolean(pre && Date.now() - pre.at < FRESH_MS));
  return () => {
    if (!skip.current) return false;
    skip.current = false;
    return true;
  };
}

// Layout effect on the client so preloaded data is applied before the first
// paint (no blank frame); plain effect on the server, where layout effects warn.
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The usual page shape: `load(given?)` fetches (or takes `given`) and sets
 * the page's state. On mount this hands it the loader's data when fresh, or
 * lets it fetch. Replaces `useEffect(() => { void load() }, [])`.
 */
export function usePreloaded<T>(pre: Preloaded<T> | undefined, load: (given?: T) => unknown) {
  useIsoLayoutEffect(() => {
    void load(pre && Date.now() - pre.at < FRESH_MS ? pre.value : undefined);
    // Mount only, like the effect it replaces.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
