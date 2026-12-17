import type { AppSnapshot, Bubble } from "../types";
import { mergeDailyTasks } from "./daily";
import {
  DEFAULT_COLOR_ROLES,
  DEFAULT_PAGE_LABELS,
  EMPTY_SNAPSHOT,
  STORAGE_KEY,
  mergeSeed,
  newId,
} from "./defaults";
import { asBacklog, mergeBacklogTasks } from "./backlog";
import { asHabitTopics, mergeHabitTopics } from "./habitTopics";
import { asOneThing, mergeOneThingState } from "./oneThing";
import { mergeBubbleClocks } from "./rowMerge";
import { mergeSuccesses } from "./successes";
import { mergeTriangleTypeLists } from "./triangles";

/** Tolerant read of a saved snapshot: any older or partial shape gets today's defaults. */
function parseSnapshot(parsed: Partial<AppSnapshot>): AppSnapshot {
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
}

export function loadLocal(): AppSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return mergeSeed(EMPTY_SNAPSHOT);
    return parseSnapshot(JSON.parse(raw) as Partial<AppSnapshot>);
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

export type BackupRead = { ok: true; snapshot: AppSnapshot } | { ok: false; error: string };

/** Reads a file made by downloadBackup (or the on-device backup wrapper). Never throws. */
export function readBackup(raw: string): BackupRead {
  let value: unknown;
  try {
    value = JSON.parse(raw.replace(/^\uFEFF/, "")) as unknown;
  } catch {
    return { ok: false, error: "הקובץ אינו קובץ גיבוי תקין (JSON)" };
  }
  const outer = value as { snapshot?: unknown } | null;
  const inner = (outer && typeof outer === "object" && outer.snapshot ? outer.snapshot : value) as
    | Partial<AppSnapshot>
    | null;
  if (!inner || typeof inner !== "object" || !Array.isArray(inner.categories) || !Array.isArray(inner.bubbles)) {
    return { ok: false, error: "הקובץ אינו גיבוי של האפליקציה" };
  }
  const withId = <T extends { id: string }>(rows: T[]): T[] =>
    rows.filter((row) => Boolean(row) && typeof row === "object" && typeof row.id === "string" && row.id.length > 0);
  try {
    const snapshot = parseSnapshot({ ...inner, categories: withId(inner.categories), bubbles: withId(inner.bubbles) });
    if (!snapshot.categories.length && !snapshot.bubbles.length) return { ok: false, error: "קובץ הגיבוי ריק" };
    return { ok: true, snapshot };
  } catch {
    return { ok: false, error: "לא ניתן לקרוא את קובץ הגיבוי" };
  }
}

/**
 * Restore: everything in the backup comes back as saved (including items deleted since), and
 * anything created after the backup stays, check-in days included. `backup` must already carry fresh clocks, so it also
 * wins the merges on every other device.
 */
export function restoreSnapshot(current: AppSnapshot, backup: AppSnapshot): { next: AppSnapshot; revived: string[] } {
  const alive = new Set(
    [...backup.categories, ...backup.bubbles, ...backup.dailyTasks, ...backup.successes, ...backup.triangleTypes].map(
      (item) => item.id,
    ),
  );
  const revived = (current.deletedIds ?? []).filter((id) => alive.has(id));
  const back = new Set(revived);
  // Backlog tombstones are permanent in the cloud, so a deleted item returns under a new id.
  const buried = new Set(current.backlog?.deleted_ids ?? []);
  const backlog = backup.backlog
    ? {
        items: backup.backlog.items.map((item) => (buried.has(item.id) ? { ...item, id: newId("todo") } : item)),
        // Deletions recorded in the backup must not remove newer items of this device.
        deleted_ids: [],
      }
    : undefined;
  const next = mergeSnapshots(
    { ...backup, backlog, deletedIds: [] },
    { ...current, deletedIds: (current.deletedIds ?? []).filter((id) => !back.has(id)) },
    "local",
  );
  return { next, revived };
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

/** Map settings: a value still at its default never beats a customized one from the other side. */
function pickCustom<T extends object>(local: T, remote: T, defaults: T, prefer: MergePreference): T {
  const out = { ...remote, ...local } as Record<string, unknown>;
  const l = local as Record<string, unknown>;
  const r = remote as Record<string, unknown>;
  const d = defaults as Record<string, unknown>;
  for (const key of Object.keys(out)) {
    if (l[key] === undefined || r[key] === undefined) continue;
    if (l[key] === d[key]) out[key] = r[key];
    else if (r[key] === d[key]) out[key] = l[key];
    else out[key] = prefer === "local" ? l[key] : r[key];
  }
  return out as T;
}

/**
 * Never drops local data: every local category, bubble, task, success and setting survives.
 * Remote-only items are added. `prefer` only decides whose field values win on shared ids:
 * "local" (default, startup + manual push) or "remote" (live updates from another device).
 * Bubbles are the exception: they follow their own clocks (see rowMerge.ts).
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
    bubbles: mergeBubbleClocks(
      mergeById(local.bubbles, remote.bubbles, deleted, prefer),
      local.bubbles,
      remote.bubbles,
      prefer === "local",
    ),
    colorRoles: pickCustom(local.colorRoles, remote.colorRoles, DEFAULT_COLOR_ROLES, prefer),
    pageLabels: pickCustom(local.pageLabels, remote.pageLabels, DEFAULT_PAGE_LABELS, prefer),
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
  const base = mergeSnapshots(local, remote, "remote");
  // The cloud's placement wins even for a row edited more recently on this device.
  const placed = new Map(remote.bubbles.map((bubble) => [bubble.id, bubble]));
  const merged: AppSnapshot = {
    ...base,
    bubbles: base.bubbles.map((bubble) => {
      const cloud = placed.get(bubble.id);
      return cloud
        ? { ...bubble, category_id: cloud.category_id, parent_bubble_id: cloud.parent_bubble_id }
        : bubble;
    }),
  };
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
