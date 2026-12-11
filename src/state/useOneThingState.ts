import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  completeSetup,
  markWorldReviewed,
  orderedWorldIds,
  patchWorld,
  restagger,
  withCategories,
  type WorldPatch,
} from "../lib/oneThing";
import { syncOneThing } from "../lib/supabase";
import type { OneThingState } from "../types";
import type { Store } from "./store";

/** Typing is batched: the cloud read-merge-write runs once the edits pause. */
const ONE_THING_SYNC_DELAY_MS = 600;

export interface OneThingStateApi {
  /** Edits one world (stamps only that world's updatedAt, so devices merge per world). */
  updateOneThingWorld: (categoryId: string, patch: WorldPatch) => void;
  /** "סיימתי סקירת עומק היום": lastReviewedAt = now, next review = now + intervalDays. */
  markOneThingWorldReviewed: (categoryId: string) => void;
  /** Initial setup done: stamps it and staggers every world's next deep review. */
  completeOneThingSetup: () => void;
  /** Re-balances all review dates evenly from today. */
  restaggerOneThing: () => void;
  /** Sends any pending debounced edit to the cloud right now (back button, unmount). */
  flushOneThingSync: () => void;
}

export function useOneThingState(store: Store): OneThingStateApi {
  const { snapshotRef, commit } = store;
  const timer = useRef<number | null>(null);

  const flushSync = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    store.ignoreRemoteUntil.current = Date.now() + 1500;
    void syncOneThing(snapshotRef.current.oneThing);
  }, [snapshotRef, store.ignoreRemoteUntil]);

  const flushOneThingSync = useCallback(() => {
    if (timer.current) flushSync();
  }, [flushSync]);

  const scheduleSync = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flushSync, ONE_THING_SYNC_DELAY_MS);
  }, [flushSync]);

  // A pending debounced write must not be lost when the PWA is backgrounded.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && timer.current) flushSync();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, [flushSync]);

  const apply = useCallback(
    (edit: (state: OneThingState, now: number) => OneThingState, immediate = false) => {
      const prev = snapshotRef.current;
      const base = withCategories(prev.oneThing, prev.categories);
      const oneThing = edit(base, Date.now());
      if (oneThing === base) return;
      commit({ ...prev, oneThing }, 900);
      if (immediate) flushSync();
      else scheduleSync();
    },
    [commit, flushSync, scheduleSync, snapshotRef],
  );

  const updateOneThingWorld = useCallback(
    (categoryId: string, patch: WorldPatch) => apply((s, now) => patchWorld(s, categoryId, patch, now)),
    [apply],
  );
  const markOneThingWorldReviewed = useCallback(
    (categoryId: string) => apply((s, now) => markWorldReviewed(s, categoryId, now), true),
    [apply],
  );
  const completeOneThingSetup = useCallback(
    () => apply((s, now) => completeSetup(s, orderedWorldIds(snapshotRef.current.categories), now), true),
    [apply, snapshotRef],
  );
  const restaggerOneThing = useCallback(
    () => apply((s, now) => restagger(s, orderedWorldIds(snapshotRef.current.categories), now), true),
    [apply, snapshotRef],
  );

  return useMemo(
    () => ({
      updateOneThingWorld,
      markOneThingWorldReviewed,
      completeOneThingSetup,
      restaggerOneThing,
      flushOneThingSync,
    }),
    [completeOneThingSetup, flushOneThingSync, markOneThingWorldReviewed, restaggerOneThing, updateOneThingWorld],
  );
}
