// Anti-wipe guard: compares this device with the cloud before a manual push.
// Pure (type-only imports) so scripts/verify-safety.ts loads it under Node.
import type { AppSnapshot } from "../types.ts";

/** A collection that shrinks by this share (or more) needs an explicit confirmation. */
export const DROP_THRESHOLD = 0.3;

interface Counts {
  worlds: number;
  bubbles: number;
  habits: number;
  checkins: number;
  daily: number;
  backlog: number;
  successes: number;
  oneThing: number;
}

const LABELS: Record<keyof Counts, string> = {
  worlds: "עולמות",
  bubbles: "בועות ופריטים",
  habits: "פריטי מעקב",
  checkins: "ימי ביצוע בהיסטוריה",
  daily: "משימות יומיות",
  backlog: "לזכור לעשות",
  successes: "הצלחות",
  oneThing: "הדבר האחד (שדות מלאים)",
};

export interface PushCountRow {
  key: keyof Counts;
  label: string;
  cloud: number;
  device: number;
  /** Empty on the device while the cloud has data, or a drop of DROP_THRESHOLD or more. */
  risky: boolean;
}

export interface PushSafetyReport {
  risky: boolean;
  rows: PushCountRow[];
}

function filledOneThing(snapshot: AppSnapshot): number {
  const state = snapshot.oneThing;
  if (!state) return 0;
  const filled = (...values: (string | undefined)[]): number => values.filter((v) => v?.trim()).length;
  const ladder = state.priorityLadder;
  return (
    Object.values(state.worlds).reduce((n, w) => n + filled(w.bigPicture, w.activeOneThing), 0) +
    filled(state.purposeCard?.direction, state.purposeCard?.bigWhy) +
    filled(ladder?.year, ladder?.month, ladder?.week, ladder?.today)
  );
}

/** Real content only: tombstoned rows and blank daily slots don't count. */
export function countContent(snapshot: AppSnapshot): Counts {
  const deleted = new Set(snapshot.deletedIds ?? []);
  const bubbles = snapshot.bubbles.filter((b) => !deleted.has(b.id));
  const gone = new Set(snapshot.backlog?.deleted_ids ?? []);
  return {
    worlds: snapshot.categories.filter((c) => !deleted.has(c.id)).length,
    bubbles: bubbles.length,
    habits: bubbles.filter((b) => Boolean(b.triangle_id)).length,
    checkins: bubbles.reduce((n, b) => n + (b.tracking_history?.length ?? 0), 0),
    daily: snapshot.dailyTasks.filter((t) => !deleted.has(t.id) && Boolean(t.text.trim() || t.notes?.trim())).length,
    backlog: (snapshot.backlog?.items ?? []).filter((t) => !gone.has(t.id)).length,
    successes: snapshot.successes.filter((s) => !deleted.has(s.id)).length,
    oneThing: filledOneThing(snapshot),
  };
}

export function isRiskyDrop(cloud: number, device: number): boolean {
  if (cloud <= 0 || device >= cloud) return false;
  return device === 0 || (cloud - device) / cloud >= DROP_THRESHOLD;
}

export function assessPush(device: AppSnapshot, cloud: AppSnapshot): PushSafetyReport {
  const d = countContent(device);
  const c = countContent(cloud);
  const rows = (Object.keys(LABELS) as (keyof Counts)[]).map((key) => ({
    key,
    label: LABELS[key],
    cloud: c[key],
    device: d[key],
    risky: isRiskyDrop(c[key], d[key]),
  }));
  return { risky: rows.some((row) => row.risky), rows };
}

/** A new or cleared device: nothing the user made, only defaults. It may pull, never auto-push. */
export function isFreshSnapshot(snapshot: AppSnapshot): boolean {
  return Object.values(countContent(snapshot)).every((n) => n === 0);
}
