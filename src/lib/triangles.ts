// Pure (no runtime imports) so scripts/verify-tracking-types.ts loads it under Node.
import type { ActionStep, Bubble, BubbleStatus, ToolTemplate, TriangleType } from "../types";

function localId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export const TRI_TRACK = "tri-track";
export const TRI_ACTION = "tri-action";
export const TRI_THOUGHT = "tri-thought";
export const TRI_COUNTER = "tri-counter";
export const TRI_MULTI_DAILY = "tri-multi-daily";

export const TRACK_COLOR = "#2563EB";
export const MULTI_DAILY_COLOR = "#06B6D4";
/** The habit tracker's original sky blue, now reserved for the multi-daily family. */
const LEGACY_TRACK_COLOR = "#38bdf8";

export const DEFAULT_TRIANGLE_TYPES: TriangleType[] = [
  {
    id: TRI_TRACK,
    name: "מעקב הרגלים",
    color: TRACK_COLOR,
    template: "tracking",
    order_index: 0,
  },
  {
    id: TRI_ACTION,
    name: "משימה עכשיו",
    color: "#34d399",
    template: "action",
    order_index: 1,
  },
  {
    id: TRI_THOUGHT,
    name: "חקירה והעמקה",
    color: "#f472b6",
    template: "thought",
    order_index: 2,
  },
  {
    id: TRI_COUNTER,
    name: "מעקב פעמים",
    color: "#7C3AED",
    template: "counter",
    order_index: 3,
  },
  {
    id: TRI_MULTI_DAILY,
    name: "מעקב מרובה ביום",
    color: MULTI_DAILY_COLOR,
    template: "multi_daily",
    order_index: 4,
  },
];

/**
 * Retired built-in cadence categories ("מעקב שבועי" / "מעקב חודשי", Dec 2026). Frequency is now a
 * habit setting (bubble_extras), not a category: these ids are always tombstoned and any habit
 * still pointing at one is moved to the habit tracker with its quota kept (retireCadenceTypes).
 */
export const TRI_WEEKLY = "tri-weekly";
export const TRI_MONTHLY = "tri-monthly";
export const RETIRED_CADENCE_TYPE_IDS: readonly string[] = [TRI_WEEKLY, TRI_MONTHLY];

const DEFAULT_IDS = new Set(DEFAULT_TRIANGLE_TYPES.map((type) => type.id));

export function isDefaultTriangleId(id: string): boolean {
  return DEFAULT_IDS.has(id);
}

/**
 * Cross-device merge of two type lists: by id, the copy with the newer `updated_at` wins (ties
 * keep `prefer`); tombstoned ids are dropped on both sides. The result is normalized (defaults,
 * legacy upgrades) and has unique ids.
 */
export function mergeTriangleTypeLists(
  local: readonly TriangleType[],
  remote: readonly TriangleType[],
  deletedIds: Iterable<string> = [],
  prefer: "local" | "remote" = "local",
): TriangleType[] {
  const deleted = new Set(deletedIds);
  const byId = new Map<string, TriangleType>();
  for (const type of local) if (!deleted.has(type.id)) byId.set(type.id, type);
  for (const type of remote) {
    if (deleted.has(type.id)) continue;
    const mine = byId.get(type.id);
    if (!mine) {
      byId.set(type.id, type);
      continue;
    }
    const mineAt = mine.updated_at ?? 0;
    const theirAt = type.updated_at ?? 0;
    const remoteWins = theirAt > mineAt || (theirAt === mineAt && prefer === "remote");
    byId.set(type.id, remoteWins ? type : mine);
  }
  return mergeTriangleTypes([...byId.values()], deleted);
}

/** Where a deleted type's items go: the daily habit tracker, else the first remaining type. */
export function deleteFallbackType(remaining: readonly TriangleType[]): TriangleType | undefined {
  const sorted = [...remaining].sort((a, b) => a.order_index - b.order_index);
  return sorted.find((type) => type.id === TRI_TRACK) ?? sorted[0];
}

/** Unique "סוג מעקב חדש" / "סוג מעקב חדש 2"… among the existing names. */
export function uniqueTypeName(types: readonly Pick<TriangleType, "name">[], base = "סוג מעקב חדש"): string {
  const taken = new Set(types.map((type) => type.name.trim()));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** First palette color no type uses yet (cycles when all are taken). */
export function distinctTypeColor(types: readonly Pick<TriangleType, "color">[], palette: readonly string[]): string {
  const used = new Set(types.map((type) => type.color.trim().toLowerCase()));
  return palette.find((color) => !used.has(color.toLowerCase())) ?? palette[types.length % palette.length] ?? "#94a3b8";
}

type RetirableBubble = Pick<Bubble, "triangle_id" | "weekly_target" | "monthly_target" | "weekly_frequency"> & {
  interval_days?: number | null;
  extras_updated_at?: number;
};

function clampInt(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const n = Math.round(value);
  return n >= min && n <= max ? n : null;
}

/**
 * Idempotent cleanup of the retired cadence categories. A habit on "מעקב שבועי" keeps its weekly
 * quota (default 1), one on "מעקב חודשי" its monthly quota (default 1); the other quotas are
 * cleared and it moves to `fallback` (the habit tracker) with that category's color / status.
 * Same id, history, notes and everything else untouched. Items on any other type are returned as is.
 */
export function retireCadenceTypes<T extends RetirableBubble>(
  bubbles: readonly T[],
  fallback: TriangleType | undefined,
  now: number,
): T[] {
  return bubbles.map((bubble) => {
    if (bubble.triangle_id !== TRI_WEEKLY && bubble.triangle_id !== TRI_MONTHLY) return bubble;
    const move: Partial<Bubble> = fallback ? trianglePatch(fallback) : { triangle_id: null };
    const quota =
      bubble.triangle_id === TRI_WEEKLY
        ? (() => {
            const target = clampInt(bubble.weekly_target, 1, 7) ?? clampInt(bubble.weekly_frequency, 1, 6) ?? 1;
            return { weekly_target: target, weekly_frequency: target, monthly_target: null };
          })()
        : { monthly_target: clampInt(bubble.monthly_target, 1, 4) ?? 1, weekly_target: null, weekly_frequency: 7 };
    return { ...bubble, ...move, ...quota, interval_days: null, extras_updated_at: now };
  });
}

export const WEEKDAYS = [
  { index: 0, label: "ראשון" },
  { index: 1, label: "שני" },
  { index: 2, label: "שלישי" },
  { index: 3, label: "רביעי" },
  { index: 4, label: "חמישי" },
  { index: 5, label: "שישי" },
  { index: 6, label: "שבת" },
] as const;

export function asTemplate(value: unknown): ToolTemplate {
  return value === "action" ||
    value === "thought" ||
    value === "tracking" ||
    value === "counter" ||
    value === "multi_daily"
    ? value
    : "tracking";
}

export function asTriangleTypes(value: unknown, deletedIds: Iterable<string> = []): TriangleType[] {
  if (!Array.isArray(value)) return mergeTriangleTypes([], deletedIds);
  const parsed = value
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
    .map((row, index): TriangleType => {
      return {
        id: typeof row.id === "string" && row.id ? row.id : localId("tri"),
        name: typeof row.name === "string" && row.name.trim() ? row.name.trim() : "סוג חדש",
        color: typeof row.color === "string" && row.color ? row.color : "#94a3b8",
        template: asTemplate(row.template),
        order_index: typeof row.order_index === "number" ? row.order_index : index,
        ...(row.counter_migrated === true ? { counter_migrated: true } : {}),
        ...(row.recolor_migrated === true ? { recolor_migrated: true } : {}),
        ...(typeof row.updated_at === "number" && Number.isFinite(row.updated_at) ? { updated_at: row.updated_at } : {}),
      };
    });
  return mergeTriangleTypes(parsed, deletedIds);
}

const COUNTER_NAME = "מעקב פעמים";
const COUNTER_COLORS = new Set(["#7c3aed", "#8b5cf6"]);

/** Legacy purple "מעקב פעמים" triangles saved before the counter template existed. */
function isLegacyCounter(type: TriangleType): boolean {
  return (
    type.id === TRI_COUNTER ||
    type.name.trim() === COUNTER_NAME ||
    COUNTER_COLORS.has(type.color.trim().toLowerCase())
  );
}

/** One-time fix: upgrades a legacy counter triangle stuck on "tracking" and flags it as done. */
export function upgradeCounterTriangle(type: TriangleType): TriangleType {
  if (type.counter_migrated || type.template !== "tracking" || !isLegacyCounter(type)) return type;
  return { ...type, template: "counter", counter_migrated: true };
}

/**
 * One-time fix: the saved habit tracker still on its original sky blue becomes royal blue so it
 * reads apart from the cyan multi-daily type. Any other color was chosen by hand and is kept.
 */
export function upgradeTrackColor(type: TriangleType): TriangleType {
  if (type.id !== TRI_TRACK || type.recolor_migrated) return type;
  const legacy = type.color.trim().toLowerCase() === LEGACY_TRACK_COLOR;
  return { ...type, ...(legacy ? { color: TRACK_COLOR } : {}), recolor_migrated: true };
}

const MULTI_DAILY_NAMES = ["מרובה", "תכלת"];
const MULTI_DAILY_COLORS = new Set(["#06b6d4", "#0ea5e9", "#22d3ee"]);

/** The cyan "מעקב מרובה ביום" family, whichever way it was saved. */
function isMultiDailyCandidate(type: TriangleType): boolean {
  if (type.id === TRI_TRACK) return false;
  return (
    type.id === TRI_MULTI_DAILY ||
    MULTI_DAILY_NAMES.some((word) => type.name.includes(word)) ||
    MULTI_DAILY_COLORS.has(type.color.trim().toLowerCase())
  );
}

/**
 * Restores the multi-daily template on a cyan triangle that an older app version saved back
 * as "tracking". Runs on every normalize (old cached clients can downgrade it again), but a
 * template picked by hand (counter_migrated) is final.
 */
export function upgradeMultiDailyTriangle(type: TriangleType): TriangleType {
  if (type.counter_migrated || type.template !== "tracking" || !isMultiDailyCandidate(type)) return type;
  const deepBlue = type.color.trim().toLowerCase() === TRACK_COLOR.toLowerCase();
  return { ...type, template: "multi_daily", ...(deepBlue ? { color: MULTI_DAILY_COLOR } : {}) };
}

/**
 * Normalizes a type list: defaults that were never deleted, unique ids (the last copy of an id
 * wins), tombstoned ids dropped (the retired cadence types always), legacy upgrades. A `cadence`
 * field written by the Dec 2026 version is dropped: frequency belongs to each habit now.
 */
export function mergeTriangleTypes(existing: readonly TriangleType[], deletedIds: Iterable<string> = []): TriangleType[] {
  const deleted = new Set([...deletedIds, ...RETIRED_CADENCE_TYPE_IDS]);
  const map = new Map<string, TriangleType>();
  for (const item of DEFAULT_TRIANGLE_TYPES) if (!deleted.has(item.id)) map.set(item.id, item);
  for (const raw of existing.map(upgradeTrackColor)) {
    const { cadence: _retired, ...item } = raw as TriangleType & { cadence?: unknown };
    if (!deleted.has(item.id)) map.set(item.id, { ...map.get(item.id), ...item });
  }
  return [...map.values()]
    .map(upgradeCounterTriangle)
    .map(upgradeMultiDailyTriangle)
    .sort((a, b) => a.order_index - b.order_index);
}

export function asActionSteps(value: unknown): ActionStep[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
    .map((row) => ({
      id: typeof row.id === "string" && row.id ? row.id : localId("step"),
      title: typeof row.title === "string" ? row.title : "",
      done: Boolean(row.done),
    }));
}

export function findTriangle(
  types: TriangleType[],
  id: string | null | undefined,
): TriangleType | undefined {
  if (!id) return undefined;
  return types.find((item) => item.id === id);
}

export function inferTriangleId(
  bubble: Pick<Bubble, "triangle_id" | "is_tracking" | "status">,
): string | null {
  if (bubble.triangle_id) return bubble.triangle_id;
  if (bubble.is_tracking || bubble.status === "active_tracking") return TRI_TRACK;
  if (bubble.status === "focus") return TRI_ACTION;
  if (bubble.status === "deep_thought") return TRI_THOUGHT;
  return null;
}

export function clearTrianglePatch(defaultColor: string): Partial<Bubble> {
  return {
    triangle_id: null,
    color: defaultColor,
    is_tracking: false,
    status: "default",
  };
}

export function trianglePatch(type: TriangleType): Partial<Bubble> {
  const status: BubbleStatus =
    type.template === "tracking" || type.template === "counter" || type.template === "multi_daily"
      ? "active_tracking"
      : type.template === "action"
        ? "focus"
        : "deep_thought";
  return {
    triangle_id: type.id,
    color: type.color,
    is_tracking: type.template === "tracking" || type.template === "multi_daily",
    status,
  };
}

export function nextWeekdayIso(dayIndex: number): string {
  const now = new Date();
  const delta = (dayIndex - now.getDay() + 7) % 7;
  const date = new Date(now);
  date.setDate(now.getDate() + delta);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function dueText(item: Pick<Bubble, "due_at" | "due_label">): string {
  if (item.due_label?.trim()) return item.due_label.trim();
  if (!item.due_at) return "";
  const date = item.due_at.slice(0, 10);
  const weekday = WEEKDAYS[new Date(`${date}T12:00:00`).getDay()];
  return weekday ? `עד יום ${weekday.label} · ${date}` : date;
}
