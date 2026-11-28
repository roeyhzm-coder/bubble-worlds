// "📌 לזכור לעשות": an unlimited parking-lot list, stored as the `backlog_tasks` app setting
// ({ items, deleted_ids }). Pure (only daily.ts at runtime) so the verify script loads it under Node.
import type { BacklogSetting, BacklogTask, DailyTask } from "../types.ts";
import { DAILY_SLOT_COUNT, dateTasks, hasDailyContent } from "./daily.ts";

export const EMPTY_BACKLOG: BacklogSetting = { items: [], deleted_ids: [] };

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Stable display order: `order`, then `created_at`, then id (so every device agrees). */
export function sortBacklog(items: readonly BacklogTask[]): BacklogTask[] {
  return [...items].sort((a, b) => a.order - b.order || a.created_at - b.created_at || a.id.localeCompare(b.id));
}

/**
 * Tolerant parse of the stored / cloud value (object or JSON string). Unreadable payloads count
 * as "never set" (undefined) so a merge keeps the other side; bad rows are skipped one by one.
 */
export function asBacklog(value: unknown): BacklogSetting | undefined {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return undefined;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  const rec = parsed as { items?: unknown; deleted_ids?: unknown };
  if (!Array.isArray(rec.items)) return undefined;
  const deleted_ids = Array.isArray(rec.deleted_ids)
    ? [...new Set(rec.deleted_ids.filter((id): id is string => typeof id === "string" && id.length > 0))]
    : [];
  const tomb = new Set(deleted_ids);
  const seen = new Set<string>();
  const items: BacklogTask[] = [];
  rec.items.forEach((row: unknown, index: number) => {
    if (!row || typeof row !== "object") return;
    const r = row as Record<string, unknown>;
    if (typeof r.id !== "string" || !r.id || tomb.has(r.id) || seen.has(r.id)) return;
    seen.add(r.id);
    const created_at = finite(r.created_at, 0);
    items.push({
      id: r.id,
      text: typeof r.text === "string" ? r.text : "",
      ...(typeof r.notes === "string" ? { notes: r.notes } : {}),
      completed: r.completed === true,
      order: finite(r.order, index),
      created_at,
      updated_at: finite(r.updated_at, created_at),
    });
  });
  return { items: sortBacklog(items), deleted_ids };
}

/**
 * Multi-device merge: tombstones are the union of both sides (a delete anywhere sticks
 * everywhere); on a shared id the newer `updated_at` wins whole (text, notes, order, done),
 * ties keep `local`. An unset side never beats a set one.
 */
export function mergeBacklogTasks(
  local: BacklogSetting | undefined,
  remote: BacklogSetting | undefined,
): BacklogSetting | undefined {
  if (!local) return remote;
  if (!remote) return local;
  const deleted_ids = [...new Set([...local.deleted_ids, ...remote.deleted_ids])];
  const tomb = new Set(deleted_ids);
  const map = new Map<string, BacklogTask>();
  for (const item of local.items) if (!tomb.has(item.id)) map.set(item.id, item);
  for (const item of remote.items) {
    if (tomb.has(item.id)) continue;
    const prev = map.get(item.id);
    if (!prev || item.updated_at > prev.updated_at) map.set(item.id, item);
  }
  return { items: sortBacklog([...map.values()]), deleted_ids };
}

/** Uncompleted items in display order. */
export function activeBacklog(setting: BacklogSetting | undefined): BacklogTask[] {
  return sortBacklog((setting ?? EMPTY_BACKLOG).items.filter((item) => !item.completed));
}

/** Completed items, most recently finished first. */
export function completedBacklog(setting: BacklogSetting | undefined): BacklogTask[] {
  return (setting ?? EMPTY_BACKLOG).items
    .filter((item) => item.completed)
    .sort((a, b) => b.updated_at - a.updated_at || a.id.localeCompare(b.id));
}

/** Adds a new item at the top of the active list. Returns the setting unchanged for empty text. */
export function addBacklogTask(
  setting: BacklogSetting | undefined,
  rawText: string,
  now = Date.now(),
  id = newId("todo"),
): { setting: BacklogSetting; id: string | null } {
  const base = setting ?? EMPTY_BACKLOG;
  const text = rawText.replace(/\s+/g, " ").trim();
  if (!text) return { setting: base, id: null };
  const minOrder = base.items.reduce((min, item) => Math.min(min, item.order), Number.POSITIVE_INFINITY);
  const order = Number.isFinite(minOrder) ? minOrder - 1 : 0;
  const item: BacklogTask = { id, text, completed: false, order, created_at: now, updated_at: now };
  return { setting: { ...base, items: sortBacklog([...base.items, item]) }, id };
}

/** Patches one item (text / notes / completed) and stamps it `now`; unchanged when nothing differs. */
export function patchBacklogTask(
  setting: BacklogSetting | undefined,
  id: string,
  patch: Partial<Pick<BacklogTask, "text" | "notes" | "completed">>,
  now = Date.now(),
): BacklogSetting {
  const base = setting ?? EMPTY_BACKLOG;
  let changed = false;
  const items = base.items.map((item) => {
    if (item.id !== id) return item;
    const next: BacklogTask = { ...item, ...patch };
    if (next.text === item.text && (next.notes ?? "") === (item.notes ?? "") && next.completed === item.completed) {
      return item;
    }
    changed = true;
    // A restored item returns to the top of the active list.
    const order = item.completed && next.completed === false ? topOrder(base.items) : next.order;
    return { ...next, order, updated_at: now };
  });
  return changed ? { ...base, items } : base;
}

function topOrder(items: readonly BacklogTask[]): number {
  const active = items.filter((item) => !item.completed);
  return active.length ? Math.min(...active.map((item) => item.order)) - 1 : 0;
}

/** Permanently removes items: their ids become tombstones so no device's copy comes back. */
export function deleteBacklogTasks(setting: BacklogSetting | undefined, ids: readonly string[]): BacklogSetting {
  const base = setting ?? EMPTY_BACKLOG;
  const drop = new Set(ids);
  if (!drop.size) return base;
  return {
    items: base.items.filter((item) => !drop.has(item.id)),
    deleted_ids: [...new Set([...base.deleted_ids, ...drop])],
  };
}

/**
 * Drag-and-drop: the active items take order 0..n-1 in `orderedIds` order. Only items whose
 * order changed are stamped `now`. Unchanged when the ids don't match the active list exactly.
 */
export function reorderBacklog(
  setting: BacklogSetting | undefined,
  orderedIds: readonly string[],
  now = Date.now(),
): BacklogSetting {
  const base = setting ?? EMPTY_BACKLOG;
  const active = activeBacklog(base);
  const activeIds = new Set(active.map((item) => item.id));
  const unique = new Set(orderedIds);
  if (unique.size !== orderedIds.length || unique.size !== activeIds.size || orderedIds.some((id) => !activeIds.has(id))) {
    return base;
  }
  const nextOrder = new Map(orderedIds.map((id, index) => [id, index]));
  let changed = false;
  const items = base.items.map((item) => {
    const order = nextOrder.get(item.id);
    if (order === undefined || order === item.order) return item;
    changed = true;
    return { ...item, order, updated_at: now };
  });
  return changed ? { ...base, items: sortBacklog(items) } : base;
}

export type PromoteResult =
  | { ok: true; dailyTasks: DailyTask[]; backlog: BacklogSetting; taskId: string }
  | { ok: false; reason: "full" | "missing" };

/**
 * Moves a backlog item into `date`'s daily tasks (text + notes kept) and tombstones it in the
 * backlog. It takes the first blank slot; with no blank slot it is appended only while the date
 * holds fewer than DAILY_SLOT_COUNT rows with content. Never exceeds the 6-slot limit.
 */
export function promoteBacklogTask(
  dailyTasks: DailyTask[],
  setting: BacklogSetting | undefined,
  id: string,
  date: string,
  now = Date.now(),
  taskId = newId("day"),
): PromoteResult {
  const base = setting ?? EMPTY_BACKLOG;
  const item = base.items.find((entry) => entry.id === id);
  if (!item || !item.text.trim()) return { ok: false, reason: "missing" };
  const target = dateTasks(dailyTasks, date);
  const filled = target.filter((row) => hasDailyContent(row)).length;
  if (filled >= DAILY_SLOT_COUNT) return { ok: false, reason: "full" };
  const slot = target.find((row) => !hasDailyContent(row));
  const task: DailyTask = {
    id: taskId,
    text: item.text.trim(),
    completed: false,
    date,
    rollover_count: 0,
    order_index: slot ? slot.order_index : target.reduce((max, row) => Math.max(max, row.order_index + 1), 0),
    updated_at: now,
    ...(item.notes?.trim() ? { notes: item.notes } : {}),
  };
  return {
    ok: true,
    dailyTasks: [...dailyTasks.filter((row) => row.id !== slot?.id), task],
    backlog: deleteBacklogTasks(base, [id]),
    taskId,
  };
}
