import { useCallback, useEffect, useMemo, useRef } from "react";
import { applyDailyRollover, ensureDateSlots } from "../lib/daily";
import { todayKey } from "../lib/defaults";
import {
  addTextToDailyDate,
  completeSetup,
  computeStaggeredSchedule,
  markWeeklyPlanned,
  markWorldReviewed,
  orderedWorldIds,
  patchWeekly,
  patchWorld,
  weeklyFromWorld,
  withCategories,
  type WeeklyPatch,
  type WorldPatch,
} from "../lib/oneThing";
import { syncOneThing, upsertSetting } from "../lib/supabase";
import type { OneThingState } from "../types";
import type { Store } from "./store";

/** Typing is batched: the cloud read-merge-write runs once the edits pause. */
const ONE_THING_SYNC_DELAY_MS = 700;

export type SendFocusOutcome = "ok" | "full" | "empty" | "duplicate";

export interface OneThingStateApi {
  updateOneThingWorld: (categoryId: string, patch: WorldPatch) => void;
  updateWeeklyFocus: (patch: WeeklyPatch) => void;
  markOneThingWeeklyPlanned: () => void;
  markOneThingWorldReviewed: (categoryId: string) => void;
  /** Initial setup done: stamps it and staggers every world's next deep review. */
  completeOneThingSetup: () => void;
  /** Re-balances all review dates evenly from today. */
  restaggerOneThing: () => void;
  /** Copies a world's small step into the weekly focus (with its world badge). */
  setWeeklyFocusFromWorld: (categoryId: string) => void;
  /** Puts the weekly focus into the first free daily slot of `date` (flagged important). */
  sendWeeklyFocusToDaily: (date: string) => SendFocusOutcome;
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
    return () => document.removeEventListener("visibilitychange", onHide);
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
  const updateWeeklyFocus = useCallback(
    (patch: WeeklyPatch) => apply((s, now) => patchWeekly(s, patch, now)),
    [apply],
  );
  const markOneThingWeeklyPlanned = useCallback(
    () => apply((s, now) => markWeeklyPlanned(s, now), true),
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
    () =>
      apply((s, now) => {
        const order = orderedWorldIds(snapshotRef.current.categories);
        const scoped = Object.fromEntries(order.filter((id) => s.worlds[id]).map((id) => [id, s.worlds[id]]));
        return { ...s, worlds: { ...s.worlds, ...computeStaggeredSchedule(now, scoped, order) } };
      }, true),
    [apply, snapshotRef],
  );
  const setWeeklyFocusFromWorld = useCallback(
    (categoryId: string) => apply((s, now) => weeklyFromWorld(s, categoryId, now), true),
    [apply],
  );

  const sendWeeklyFocusToDaily = useCallback(
    (date: string): SendFocusOutcome => {
      const prev = snapshotRef.current;
      const text = prev.oneThing?.weeklyFocus.text ?? "";
      const deleted = new Set(prev.deletedIds ?? []);
      // The day gets its 6 slots first (as opening its tab would), so the focus fills one.
      const prepared = ensureDateSlots(prev.dailyTasks, date, deleted);
      const result = addTextToDailyDate(prepared, date, text, { important: true });
      if (!result.ok) return result.reason;
      const dailyTasks = applyDailyRollover(result.dailyTasks, todayKey(), { trimBlanks: false, deleted });
      commit({ ...prev, dailyTasks }, 1500);
      void upsertSetting("daily_tasks", dailyTasks);
      return "ok";
    },
    [commit, snapshotRef],
  );

  return useMemo(
    () => ({
      updateOneThingWorld,
      updateWeeklyFocus,
      markOneThingWeeklyPlanned,
      markOneThingWorldReviewed,
      completeOneThingSetup,
      restaggerOneThing,
      setWeeklyFocusFromWorld,
      sendWeeklyFocusToDaily,
    }),
    [
      completeOneThingSetup,
      markOneThingWeeklyPlanned,
      markOneThingWorldReviewed,
      restaggerOneThing,
      sendWeeklyFocusToDaily,
      setWeeklyFocusFromWorld,
      updateOneThingWorld,
      updateWeeklyFocus,
    ],
  );
}
