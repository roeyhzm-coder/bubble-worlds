import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  completeSetup,
  confirmLadder,
  markPurposeReviewed,
  markWorldReviewed,
  orderedWorldIds,
  patchLadder,
  patchPurpose,
  patchWorld,
  restagger,
  withCategories,
  type WorldPatch,
} from "../lib/oneThing";
import { syncOneThing } from "../lib/supabase";
import type { OneThingState, PriorityLevel, PurposeCard } from "../types";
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
  updatePurposeCard: (patch: Partial<Pick<PurposeCard, "direction" | "bigWhy">>) => void;
  /** Purpose review finished: reviewed today, next one in 90 days. */
  markPurposeCardReviewed: () => void;
  /** One source for both screens: the ladder card and "העדיפות #1 של היום" in daily tasks. */
  updatePriorityLadder: (patch: Partial<Record<PriorityLevel, string>>) => void;
  confirmPriorityLadder: () => void;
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

  const updatePurposeCard = useCallback(
    (patch: Partial<Pick<PurposeCard, "direction" | "bigWhy">>) => apply((s, now) => patchPurpose(s, patch, now)),
    [apply],
  );
  const markPurposeCardReviewed = useCallback(() => apply((s, now) => markPurposeReviewed(s, now), true), [apply]);
  const updatePriorityLadder = useCallback(
    (patch: Partial<Record<PriorityLevel, string>>) => apply((s, now) => patchLadder(s, patch, now)),
    [apply],
  );
  const confirmPriorityLadder = useCallback(() => apply((s, now) => confirmLadder(s, now), true), [apply]);

  return useMemo(
    () => ({
      updatePurposeCard,
      markPurposeCardReviewed,
      updatePriorityLadder,
      confirmPriorityLadder,
      updateOneThingWorld,
      markOneThingWorldReviewed,
      completeOneThingSetup,
      restaggerOneThing,
      flushOneThingSync,
    }),
    [
      completeOneThingSetup,
      confirmPriorityLadder,
      flushOneThingSync,
      markOneThingWorldReviewed,
      markPurposeCardReviewed,
      restaggerOneThing,
      updateOneThingWorld,
      updatePriorityLadder,
      updatePurposeCard,
    ],
  );
}
