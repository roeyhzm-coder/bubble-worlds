import type { AppSnapshot, OneThingState } from "../types";

function stampOneThing(state: OneThingState, now: number): OneThingState {
  return {
    ...state,
    ...(state.weeklyFocus ? { weeklyFocus: { ...state.weeklyFocus, updatedAt: now } } : {}),
    ...(state.purposeCard ? { purposeCard: { ...state.purposeCard, updatedAt: now } } : {}),
    ...(state.priorityLadder
      ? { priorityLadder: { ...state.priorityLadder, fieldUpdatedAt: { year: now, month: now, week: now, today: now } } }
      : {}),
    worlds: Object.fromEntries(
      Object.entries(state.worlds).map(([id, entry]) => [id, { ...entry, updatedAt: now }]),
    ),
  };
}

/**
 * Same data, fresh clocks: every per-item entry is stamped now, so the last-write-wins merges on
 * other devices accept this copy instead of a stale one. Used by force push and backup restore.
 */
export function stampSnapshot(snapshot: AppSnapshot, now: number): AppSnapshot {
  return {
    ...snapshot,
    bubbles: snapshot.bubbles.map((bubble) => ({ ...bubble, extras_updated_at: now, row_updated_at: now })),
    dailyTasks: snapshot.dailyTasks.map((task) => ({ ...task, updated_at: now })),
    triangleTypes: snapshot.triangleTypes.map((type) => ({ ...type, updated_at: now })),
    ...(snapshot.habitTopics ? { habitTopics: { ...snapshot.habitTopics, updated_at: now } } : {}),
    ...(snapshot.backlog
      ? { backlog: { ...snapshot.backlog, items: snapshot.backlog.items.map((item) => ({ ...item, updated_at: now })) } }
      : {}),
    ...(snapshot.oneThing ? { oneThing: stampOneThing(snapshot.oneThing, now) } : {}),
  };
}
