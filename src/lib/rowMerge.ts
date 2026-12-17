// Per-row conflict rules for bw_bubbles, whose table has no updated_at column: the clock travels
// in the bubble_extras entry as `row_updated_at`. Pure, so scripts/verify-safety.ts loads it under Node.
import { BUBBLE_COLUMNS, toBubbleRow } from "./rows.ts";
import { BUBBLE_EXTRA_KEYS, type Bubble } from "../types.ts";

/** True when any bw_bubbles column differs (extras and clocks are ignored). */
export function rowChanged(a: Bubble, b: Bubble): boolean {
  if (a === b) return false;
  const left = toBubbleRow(a);
  const right = toBubbleRow(b);
  return BUBBLE_COLUMNS.some((key) => {
    const l = left[key];
    const r = right[key];
    return l !== r && JSON.stringify(l ?? null) !== JSON.stringify(r ?? null);
  });
}

/**
 * Stamps `now` on every bubble whose table columns were edited (or that is new), so the edit can
 * be told apart from a stale copy on another device. Returns `next` itself when nothing changed.
 */
export function stampChangedRows(prev: readonly Bubble[], next: Bubble[], now: number): Bubble[] {
  if (prev === next) return next;
  const before = new Map(prev.map((item) => [item.id, item]));
  let changed = false;
  const out = next.map((item) => {
    const old = before.get(item.id);
    if (old === item) return item;
    if (old && (item.row_updated_at !== old.row_updated_at || !rowChanged(old, item))) return item;
    changed = true;
    return { ...item, row_updated_at: now };
  });
  return changed ? out : next;
}

function unionDates(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])].sort();
}

/**
 * Resolves one bubble both sides know.
 * - Table columns follow the newer `row_updated_at`. Equal clocks take the cloud copy, because
 *   every online edit reaches the cloud at once: a device that was closed for a week must never
 *   push its old check-ins over newer ones.
 * - Extras follow the newer `extras_updated_at` (equal clocks keep `merged`).
 * - `catchUp` (startup / manual sync): when this device's copy wins, or neither side has a clock,
 *   check-in days only the cloud knows are kept. Losing a day is worse than re-showing one.
 */
export function mergeBubblePair(merged: Bubble, local: Bubble, remote: Bubble, catchUp: boolean): Bubble {
  const localRow = local.row_updated_at ?? 0;
  const remoteRow = remote.row_updated_at ?? 0;
  const winner = localRow > remoteRow ? local : remote;
  const other = winner === local ? remote : local;
  const next: Record<string, unknown> = { ...merged };
  for (const key of BUBBLE_COLUMNS) next[key] = winner[key] === undefined ? other[key] : winner[key];
  const rowClock = Math.max(localRow, remoteRow);
  if (rowClock) next.row_updated_at = rowClock;
  if (catchUp && (localRow > remoteRow || rowClock === 0)) {
    const l = local.tracking_history ?? [];
    const r = remote.tracking_history ?? [];
    if (r.some((day) => !l.includes(day)) || l.some((day) => !r.includes(day))) {
      next.tracking_history = unionDates(l, r);
    }
  }

  const localExtras = local.extras_updated_at ?? 0;
  const remoteExtras = remote.extras_updated_at ?? 0;
  if (localExtras !== remoteExtras) {
    const source = localExtras > remoteExtras ? local : remote;
    for (const key of BUBBLE_EXTRA_KEYS) next[key] = source[key];
    next.extras_updated_at = Math.max(localExtras, remoteExtras);
    if (catchUp && source === local) {
      next.daily_counts = { ...remote.daily_counts, ...local.daily_counts };
      next.daily_targets_by_date = { ...remote.daily_targets_by_date, ...local.daily_targets_by_date };
    }
  }
  return next as unknown as Bubble;
}

/** Applies mergeBubblePair to every bubble present on both sides. */
export function mergeBubbleClocks(
  merged: Bubble[],
  local: readonly Bubble[],
  remote: readonly Bubble[],
  catchUp: boolean,
): Bubble[] {
  const localById = new Map(local.map((item) => [item.id, item]));
  const remoteById = new Map(remote.map((item) => [item.id, item]));
  return merged.map((item) => {
    const l = localById.get(item.id);
    const r = remoteById.get(item.id);
    return l && r ? mergeBubblePair(item, l, r, catchUp) : item;
  });
}
