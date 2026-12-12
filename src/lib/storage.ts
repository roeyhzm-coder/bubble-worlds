import { BUBBLE_EXTRA_KEYS, type AppSnapshot, type Bubble } from "../types";
import { mergeDailyTasks } from "./daily";
import { EMPTY_SNAPSHOT, STORAGE_KEY, mergeSeed } from "./defaults";
import { asBacklog, mergeBacklogTasks } from "./backlog";
import { asHabitTopics, mergeHabitTopics } from "./habitTopics";
import { asOneThing, mergeOneThingState } from "./oneThing";
import { mergeSuccesses } from "./successes";
import { mergeTriangleTypeLists } from "./triangles";

export function loadLocal(): AppSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return mergeSeed(EMPTY_SNAPSHOT);
    const parsed = JSON.parse(raw) as Partial<AppSnapshot>;
    return mergeSeed({
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      bubbles: Array.isArray(parsed.bubbles) ? parsed.bubbles : [],
      colorRoles: parsed.colorRoles ?? EMPTY_SNAPSHOT.colorRoles,
      pageLabels: parsed.pageLabels ?? EMPTY_SNAPSHOT.pageLabels,
      listViews: parsed.listViews ?? {},
      triangleTypes: Array.isArray(parsed.triangleTypes) ? parsed.triangleTypes : [],
      dailyTasks: Array.isArray(parsed.dailyTasks) ? parsed.dailyTasks : [],
      successes: Array.isArray(parsed.successes) ? parsed.successes : [],
      deletedIds: Array.isArray(parsed.deletedIds) ? parsed.deletedIds : [],
      habitTopics: asHabitTopics(parsed.habitTopics),
      backlog: safeBacklog(parsed.backlog),
      oneThing: safeOneThing(parsed.oneThing),
      ...(typeof parsed.hierarchyEpoch === "string" ? { hierarchyEpoch: parsed.hierarchyEpoch } : {}),
    });
  } catch {
    // Keep the unreadable payload instead of letting the next save overwrite it.
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) localStorage.setItem(`${STORAGE_KEY}-corrupt-${Date.now()}`, raw);
    } catch {
      /* storage unavailable */
    }
    return mergeSeed(EMPTY_SNAPSHOT);
  }
}

/** A corrupt local backlog falls back to "unset" instead of failing the whole load. */
function safeBacklog(value: unknown) {
  try {
    return asBacklog(value);
  } catch {
    return undefined;
  }
}

/** A corrupt local one_thing copy falls back to "unset" (the cloud copy then fills it). */
function safeOneThing(value: unknown) {
  try {
    return asOneThing(value);
  } catch {
    return undefined;
  }
}

export function saveLocal(snapshot: AppSnapshot): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch (error) {
    console.warn("local save failed", error);
  }
}

export const BACKUP_KEY = `${STORAGE_KEY}-backup`;

/** Stores a full copy of the device snapshot before any cloud merge touches it. */
export function backupLocal(snapshot: AppSnapshot): void {
  try {
    localStorage.setItem(
      BACKUP_KEY,
      JSON.stringify({ saved_at: new Date().toISOString(), snapshot }),
    );
  } catch (error) {
    console.warn("local backup failed", error);
  }
}

/** Downloads the snapshot as a JSON file the user can keep outside the browser. */
export function downloadBackup(snapshot: AppSnapshot): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = `bubble-worlds-backup-${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export type MergePreference = "local" | "remote";

function fillBlanks<T extends object>(primary: T, secondary?: T): T {
  if (!secondary) return primary;
  const out = { ...secondary, ...primary } as Record<string, unknown>;
  const fallback = secondary as Record<string, unknown>;
  for (const [field, value] of Object.entries(out)) {
    if (value === undefined || value === null) out[field] = fallback[field] ?? value;
  }
  return out as T;
}

function mergeById<T extends { id: string }>(
  local: T[],
  remote: T[],
  deleted: Set<string>,
  prefer: MergePreference,
): T[] {
  const remoteById = new Map(remote.map((item) => [item.id, item]));
  const localIds = new Set(local.map((item) => item.id));
  const merged = local
    .filter((item) => !deleted.has(item.id))
    .map((item) => {
      const other = remoteById.get(item.id);
      return prefer === "local" ? fillBlanks(item, other) : other ? fillBlanks(other, item) : item;
    });
  for (const item of remote) {
    if (!localIds.has(item.id) && !deleted.has(item.id)) merged.push(item);
  }
  return merged;
}

/**
 * Extras fields follow the side whose `extras_updated_at` is newer, per item, regardless of
 * `prefer`, so edits from another device are never lost to a stale local copy (or vice versa).
 * Equal clocks (including legacy items with none) keep the `prefer` result untouched.
 */
function mergeBubbleExtras(merged: Bubble[], local: Bubble[], remote: Bubble[]): Bubble[] {
  const localById = new Map(local.map((item) => [item.id, item]));
  const remoteById = new Map(remote.map((item) => [item.id, item]));
  return merged.map((item) => {
    const l = localById.get(item.id);
    const r = remoteById.get(item.id);
    if (!l || !r) return item;
    const lt = l.extras_updated_at ?? 0;
    const rt = r.extras_updated_at ?? 0;
    if (lt === rt) return item;
    const winner = lt > rt ? l : r;
    const next: Record<string, unknown> = { ...item, extras_updated_at: Math.max(lt, rt) };
    for (const key of BUBBLE_EXTRA_KEYS) next[key] = winner[key];
    return next as unknown as Bubble;
  });
}

/**
 * Never drops local data: every local category, bubble, task, success and setting survives.
 * Remote-only items are added. `prefer` only decides whose field values win on shared ids:
 * "local" (default, startup + manual push) or "remote" (live updates from another device).
 */
export function mergeSnapshots(
  local: AppSnapshot,
  remote: AppSnapshot,
  prefer: MergePreference = "local",
): AppSnapshot {
  // Deletes from any device stick everywhere: tombstones are the union of both sides.
  const deleted = new Set([...(local.deletedIds ?? []), ...(remote.deletedIds ?? [])]);
  const pick = <V extends object>(l: V, r: V): V =>
    prefer === "local" ? { ...r, ...l } : { ...l, ...r };
  // mergeDailyTasks / mergeSuccesses let their second argument win on shared ids.
  const [dailyA, dailyB] =
    prefer === "local" ? [remote.dailyTasks, local.dailyTasks] : [local.dailyTasks, remote.dailyTasks];
  const [winsA, winsB] =
    prefer === "local" ? [remote.successes, local.successes] : [local.successes, remote.successes];

  return mergeSeed({
    categories: mergeById(local.categories, remote.categories, deleted, prefer),
    bubbles: mergeBubbleExtras(
      mergeById(local.bubbles, remote.bubbles, deleted, prefer),
      local.bubbles,
      remote.bubbles,
    ),
    colorRoles: pick(local.colorRoles, remote.colorRoles),
    pageLabels: pick(local.pageLabels, remote.pageLabels),
    listViews: pick(local.listViews, remote.listViews),
    triangleTypes: mergeTriangleTypeLists(local.triangleTypes ?? [], remote.triangleTypes ?? [], deleted, prefer),
    dailyTasks: mergeDailyTasks(dailyA ?? [], dailyB ?? [], deleted),
    successes: mergeSuccesses(winsA ?? [], winsB ?? []).filter((item) => !deleted.has(item.id)),
    deletedIds: [...deleted],
    habitTopics: mergeHabitTopics(local.habitTopics, remote.habitTopics, prefer),
    backlog: mergeBacklogTasks(local.backlog, remote.backlog),
    oneThing: mergeOneThingState(local.oneThing, remote.oneThing),
    hierarchyEpoch: newerEpoch(local.hierarchyEpoch, remote.hierarchyEpoch),
  });
}

function newerEpoch(a?: string, b?: string): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

/** True when the cloud carries a structure version this device has not adopted yet. */
export function needsHierarchyAdoption(local: AppSnapshot, remote: AppSnapshot): boolean {
  return Boolean(remote.hierarchyEpoch) && remote.hierarchyEpoch !== local.hierarchyEpoch;
}

/**
 * One-off adoption of a cloud reorganization: cloud values win on shared ids (category, parent,
 * title), local-only items survive. Any bubble left pointing at a missing world or parent is
 * re-homed (nearest valid ancestor's world, else the first world) so pushes never hit a broken
 * foreign key and nothing disappears.
 */
export function adoptRemoteHierarchy(local: AppSnapshot, remote: AppSnapshot): AppSnapshot {
  const merged = mergeSnapshots(local, remote, "remote");
  const categoryIds = new Set(merged.categories.map((category) => category.id));
  const fallback = [...merged.categories].sort((a, b) => a.order_index - b.order_index)[0]?.id;
  const byId = new Map(merged.bubbles.map((bubble) => [bubble.id, bubble]));
  const resolveCategory = (bubble: Bubble): string | undefined => {
    const seen = new Set<string>();
    let current: Bubble | undefined = bubble;
    while (current && !seen.has(current.id)) {
      if (categoryIds.has(current.category_id)) return current.category_id;
      seen.add(current.id);
      current = current.parent_bubble_id ? byId.get(current.parent_bubble_id) : undefined;
    }
    return undefined;
  };
  const bubbles = merged.bubbles.map((bubble) => {
    const parent = bubble.parent_bubble_id ? byId.get(bubble.parent_bubble_id) : undefined;
    const parentId = parent ? parent.id : null;
    const category = parent ? resolveCategory(parent) : resolveCategory(bubble);
    if (category && parentId === bubble.parent_bubble_id && category === bubble.category_id) return bubble;
    if (category) return { ...bubble, parent_bubble_id: parentId, category_id: category };
    return fallback ? { ...bubble, parent_bubble_id: null, category_id: fallback } : bubble;
  });
  return { ...merged, bubbles, hierarchyEpoch: remote.hierarchyEpoch };
}
