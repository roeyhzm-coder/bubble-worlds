import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  addBacklogTask as applyAdd,
  deleteBacklogTasks,
  patchBacklogTask,
  promoteBacklogTask as applyPromote,
  reorderBacklog,
} from "../lib/backlog";
import { applyDailyRollover, ensureDateSlots } from "../lib/daily";
import { todayKey } from "../lib/defaults";
import { syncBacklog, syncDailyTasks } from "../lib/supabase";
import type { AppSnapshot, BacklogSetting, BacklogTask } from "../types";
import type { Store } from "./store";

/** Typing is batched: the cloud read-merge-write runs once the edits pause. */
const BACKLOG_SYNC_DELAY_MS = 700;

export type PromoteOutcome = "ok" | "full" | "missing";

export interface BacklogState {
  /** Returns the new item's id, or null for empty text. */
  addBacklogTask: (text: string) => string | null;
  updateBacklogTask: (id: string, patch: Partial<Pick<BacklogTask, "text" | "notes" | "completed">>) => void;
  toggleBacklogTask: (id: string) => void;
  deleteBacklogTask: (id: string) => void;
  clearCompletedBacklog: () => void;
  reorderBacklogTasks: (ids: string[]) => void;
  /** Moves the item into the first free daily slot of `date`; "full" when all 6 are taken. */
  promoteBacklogTask: (id: string, date: string) => PromoteOutcome;
}

export function useBacklogState(store: Store): BacklogState {
  const { snapshotRef, commit } = store;
  const timer = useRef<number | null>(null);

  const flushSync = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    store.ignoreRemoteUntil.current = Date.now() + 1500;
    void syncBacklog(snapshotRef.current.backlog);
  }, [snapshotRef, store.ignoreRemoteUntil]);

  const scheduleSync = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flushSync, BACKLOG_SYNC_DELAY_MS);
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
    (edit: (backlog: BacklogSetting | undefined) => BacklogSetting, immediate = false) => {
      const prev = snapshotRef.current;
      const backlog = edit(prev.backlog);
      if (backlog === prev.backlog) return;
      commit({ ...prev, backlog }, 900);
      if (immediate) flushSync();
      else scheduleSync();
    },
    [commit, flushSync, scheduleSync, snapshotRef],
  );

  const addBacklogTask = useCallback(
    (text: string) => {
      const prev = snapshotRef.current;
      const result = applyAdd(prev.backlog, text);
      if (!result.id) return null;
      commit({ ...prev, backlog: result.setting }, 900);
      flushSync();
      return result.id;
    },
    [commit, flushSync, snapshotRef],
  );

  const updateBacklogTask = useCallback(
    (id: string, patch: Partial<Pick<BacklogTask, "text" | "notes" | "completed">>) => {
      apply((backlog) => patchBacklogTask(backlog, id, patch));
    },
    [apply],
  );

  const toggleBacklogTask = useCallback(
    (id: string) => {
      const item = snapshotRef.current.backlog?.items.find((entry) => entry.id === id);
      if (!item) return;
      apply((backlog) => patchBacklogTask(backlog, id, { completed: !item.completed }), true);
    },
    [apply, snapshotRef],
  );

  const deleteBacklogTask = useCallback(
    (id: string) => apply((backlog) => deleteBacklogTasks(backlog, [id]), true),
    [apply],
  );

  const clearCompletedBacklog = useCallback(() => {
    apply(
      (backlog) =>
        deleteBacklogTasks(
          backlog,
          (backlog?.items ?? []).filter((item) => item.completed).map((item) => item.id),
        ),
      true,
    );
  }, [apply]);

  const reorderBacklogTasks = useCallback(
    (ids: string[]) => apply((backlog) => reorderBacklog(backlog, ids), true),
    [apply],
  );

  const promoteBacklogTask = useCallback(
    (id: string, date: string): PromoteOutcome => {
      const prev: AppSnapshot = snapshotRef.current;
      const deleted = new Set(prev.deletedIds ?? []);
      const today = todayKey();
      // The target day gets its 6 slots first (as opening its tab would), so the item fills one.
      const prepared = ensureDateSlots(prev.dailyTasks, date, deleted);
      const result = applyPromote(prepared, prev.backlog, id, date);
      if (!result.ok) return result.reason;
      const dailyTasks = applyDailyRollover(result.dailyTasks, today, { trimBlanks: false, deleted });
      commit({ ...prev, dailyTasks, backlog: result.backlog }, 1500);
      void syncDailyTasks(dailyTasks, prev.deletedIds);
      flushSync();
      return "ok";
    },
    [commit, flushSync, snapshotRef],
  );

  return useMemo(
    () => ({
      addBacklogTask,
      updateBacklogTask,
      toggleBacklogTask,
      deleteBacklogTask,
      clearCompletedBacklog,
      reorderBacklogTasks,
      promoteBacklogTask,
    }),
    [
      addBacklogTask,
      clearCompletedBacklog,
      deleteBacklogTask,
      promoteBacklogTask,
      reorderBacklogTasks,
      toggleBacklogTask,
      updateBacklogTask,
    ],
  );
}
