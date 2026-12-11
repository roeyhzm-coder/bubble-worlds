// "🎯 הדבר האחד": weekly focus + one compass per world, stored as the `one_thing` app setting.
// Pure (only daily.ts at runtime) so scripts/verify-one-thing.ts loads it under Node.
import type {
  Category,
  DailyTask,
  OneThingBucket,
  OneThingState,
  OneThingWeeklyFocus,
  OneThingWorldEntry,
} from "../types.ts";
import { DAILY_SLOT_COUNT, dateTasks, hasDailyContent } from "./daily.ts";

export const DAY_MS = 86_400_000;
export const WEEKLY_INTERVAL_DAYS = 7;
export const BUCKET_INTERVAL: Record<OneThingBucket, number> = { personal: 60, professional: 90 };

/** Foundation order: personal bucket (health → mind → relationships → experiences), then professional. */
export const FOUNDATION_ORDER = [
  "cat-health",
  "cat-mind",
  "cat-relationships",
  "cat-experiences",
  "cat-career",
  "cat-finance",
] as const;

const PROFESSIONAL_DEFAULTS = new Set<string>(["cat-career", "cat-finance"]);

export const FOCUSING_QUESTION =
  "מהו הדבר האחד שאני יכול לעשות, שבעשייתו כל השאר יהפוך לקל יותר או למיותר?";

type CategoryRef = Pick<Category, "id" | "order_index">;

export function defaultBucket(categoryId: string): OneThingBucket {
  return PROFESSIONAL_DEFAULTS.has(categoryId) ? "professional" : "personal";
}

export function defaultWorldEntry(categoryId: string, updatedAt = 0): OneThingWorldEntry {
  const bucket = defaultBucket(categoryId);
  return {
    categoryId,
    bucket,
    bigPicture: "",
    activeOneThing: "",
    activeBubbleId: null,
    smallFocus: "",
    intervalDays: BUCKET_INTERVAL[bucket],
    lastReviewedAt: null,
    nextReviewAt: null,
    updatedAt,
  };
}

function defaultWeekly(): OneThingWeeklyFocus {
  return { text: "", sourceCategoryId: null, lastPlannedAt: null, weeklyIntervalDays: WEEKLY_INTERVAL_DAYS, updatedAt: 0 };
}

/** World ids in display order: the foundation six first, then user-added worlds by order_index. */
export function orderedWorldIds(categories: readonly CategoryRef[]): string[] {
  const present = new Set(categories.map((c) => c.id));
  const foundation: string[] = FOUNDATION_ORDER.filter((id) => present.has(id));
  const rest = categories
    .filter((c) => !(FOUNDATION_ORDER as readonly string[]).includes(c.id))
    .sort((a, b) => a.order_index - b.order_index)
    .map((c) => c.id);
  return [...foundation, ...rest];
}

export function createDefaultOneThingState(categories: readonly CategoryRef[]): OneThingState {
  const worlds: Record<string, OneThingWorldEntry> = {};
  for (const id of orderedWorldIds(categories)) worlds[id] = defaultWorldEntry(id);
  return { weeklyFocus: defaultWeekly(), setupCompletedAt: null, worlds };
}

/** The stored state with a (clock-0) default entry for every world that has none yet. */
export function withCategories(state: OneThingState | undefined, categories: readonly CategoryRef[]): OneThingState {
  if (!state) return createDefaultOneThingState(categories);
  const missing = orderedWorldIds(categories).filter((id) => !state.worlds[id]);
  if (!missing.length) return state;
  const worlds = { ...state.worlds };
  for (const id of missing) worlds[id] = defaultWorldEntry(id);
  return { ...state, worlds };
}

// ---------- parsing ----------

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function interval(value: unknown, fallback: number): number {
  const n = finite(value);
  return n !== null && n >= 1 && n <= 3650 ? Math.round(n) : fallback;
}

function asWorld(key: string, raw: unknown): OneThingWorldEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const categoryId = typeof r.categoryId === "string" && r.categoryId ? r.categoryId : key;
  const bucket: OneThingBucket =
    r.bucket === "personal" || r.bucket === "professional" ? r.bucket : defaultBucket(categoryId);
  return {
    categoryId,
    bucket,
    bigPicture: text(r.bigPicture),
    activeOneThing: text(r.activeOneThing),
    activeBubbleId: typeof r.activeBubbleId === "string" && r.activeBubbleId ? r.activeBubbleId : null,
    smallFocus: text(r.smallFocus),
    intervalDays: interval(r.intervalDays, BUCKET_INTERVAL[bucket]),
    lastReviewedAt: finite(r.lastReviewedAt),
    nextReviewAt: finite(r.nextReviewAt),
    updatedAt: finite(r.updatedAt) ?? 0,
  };
}

/**
 * Tolerant parse of the stored / cloud value (object or JSON string). Unreadable payloads count
 * as "never set" (undefined) so a merge keeps the other side; a bad world is skipped alone.
 */
export function asOneThing(value: unknown): OneThingState | undefined {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return undefined;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  const rec = parsed as Record<string, unknown>;
  const wf = rec.weeklyFocus && typeof rec.weeklyFocus === "object" ? (rec.weeklyFocus as Record<string, unknown>) : {};
  const weeklyFocus: OneThingWeeklyFocus = {
    text: text(wf.text),
    sourceCategoryId: typeof wf.sourceCategoryId === "string" && wf.sourceCategoryId ? wf.sourceCategoryId : null,
    lastPlannedAt: finite(wf.lastPlannedAt),
    weeklyIntervalDays: interval(wf.weeklyIntervalDays, WEEKLY_INTERVAL_DAYS),
    updatedAt: finite(wf.updatedAt) ?? 0,
  };
  const worlds: Record<string, OneThingWorldEntry> = {};
  if (rec.worlds && typeof rec.worlds === "object" && !Array.isArray(rec.worlds)) {
    for (const [key, raw] of Object.entries(rec.worlds as Record<string, unknown>)) {
      const entry = asWorld(key, raw);
      if (entry) worlds[entry.categoryId] = entry;
    }
  }
  return { weeklyFocus, setupCompletedAt: finite(rec.setupCompletedAt), worlds };
}

// ---------- merge ----------

/**
 * Per-part last-write-wins: weeklyFocus and every world pick the copy with the newer updatedAt
 * independently (ties keep `local`), so edits to different worlds on two devices both survive.
 * setupCompletedAt keeps the newest non-null stamp.
 */
export function mergeOneThingState(
  local: OneThingState | undefined,
  remote: OneThingState | undefined,
): OneThingState | undefined {
  if (!local) return remote;
  if (!remote) return local;
  const weeklyFocus =
    remote.weeklyFocus.updatedAt > local.weeklyFocus.updatedAt ? remote.weeklyFocus : local.weeklyFocus;
  const worlds: Record<string, OneThingWorldEntry> = {};
  for (const id of new Set([...Object.keys(local.worlds), ...Object.keys(remote.worlds)])) {
    const l = local.worlds[id];
    const r = remote.worlds[id];
    worlds[id] = !l ? r : !r ? l : r.updatedAt > l.updatedAt ? r : l;
  }
  const stamps = [local.setupCompletedAt, remote.setupCompletedAt].filter(
    (v): v is number => typeof v === "number",
  );
  return { weeklyFocus, setupCompletedAt: stamps.length ? Math.max(...stamps) : null, worlds };
}

// ---------- edits (every edit stamps `now`) ----------

export type WorldPatch = Partial<
  Pick<
    OneThingWorldEntry,
    "bucket" | "bigPicture" | "activeOneThing" | "activeBubbleId" | "smallFocus" | "intervalDays" | "nextReviewAt"
  >
>;

export function patchWorld(state: OneThingState, id: string, patch: WorldPatch, now: number): OneThingState {
  const current = state.worlds[id] ?? defaultWorldEntry(id);
  const next: OneThingWorldEntry = { ...current, ...patch, updatedAt: now };
  if (patch.intervalDays !== undefined) next.intervalDays = interval(patch.intervalDays, current.intervalDays);
  return { ...state, worlds: { ...state.worlds, [id]: next } };
}

export type WeeklyPatch = Partial<Pick<OneThingWeeklyFocus, "text" | "sourceCategoryId" | "weeklyIntervalDays">>;

export function patchWeekly(state: OneThingState, patch: WeeklyPatch, now: number): OneThingState {
  return { ...state, weeklyFocus: { ...state.weeklyFocus, ...patch, updatedAt: now } };
}

export function markWeeklyPlanned(state: OneThingState, now: number): OneThingState {
  return { ...state, weeklyFocus: { ...state.weeklyFocus, lastPlannedAt: now, updatedAt: now } };
}

/** "סמן כנבדק היום": the next review lands exactly intervalDays later, keeping the stagger. */
export function markWorldReviewed(state: OneThingState, id: string, now: number): OneThingState {
  const current = state.worlds[id] ?? defaultWorldEntry(id);
  return {
    ...state,
    worlds: {
      ...state.worlds,
      [id]: { ...current, lastReviewedAt: now, nextReviewAt: now + current.intervalDays * DAY_MS, updatedAt: now },
    },
  };
}

/** "הגדר כהדבר האחד של השבוע": the world's small step becomes this week's focus. */
export function weeklyFromWorld(state: OneThingState, id: string, now: number): OneThingState {
  const entry = state.worlds[id];
  if (!entry || !entry.smallFocus.trim()) return state;
  return patchWeekly(state, { text: entry.smallFocus.trim(), sourceCategoryId: id }, now);
}

// ---------- schedule ----------

/** Integer day offsets for each world, so no two worlds are ever due on the same day. */
export function staggerOffsets(worlds: readonly Pick<OneThingWorldEntry, "categoryId" | "bucket" | "intervalDays">[]): Map<string, number> {
  const offsets = new Map<string, number>();
  const used = new Set<number>();
  const place = (id: string, day: number) => {
    let d = Math.max(1, day);
    while (used.has(d)) d += 1;
    used.add(d);
    offsets.set(id, d);
  };
  const cadence = (list: readonly { intervalDays: number }[], bucket: OneThingBucket) =>
    list.length ? Math.round(list.reduce((n, w) => n + w.intervalDays, 0) / list.length) : BUCKET_INTERVAL[bucket];
  const personal = worlds.filter((w) => w.bucket === "personal");
  const professional = worlds.filter((w) => w.bucket === "professional");
  // Personal: evenly across one cycle (60d / 4 → 15, 30, 45, 60).
  const pc = cadence(personal, "personal");
  personal.forEach((w, i) => place(w.categoryId, Math.floor(((i + 1) * pc) / personal.length)));
  // Professional: half-step shifted so it interleaves with personal (90d / 2 → 22, 67).
  const fc = cadence(professional, "professional");
  professional.forEach((w, i) =>
    place(w.categoryId, Math.floor(fc / (2 * professional.length) + (i * fc) / professional.length)),
  );
  return offsets;
}

/**
 * Spreads every world's next deep review so roughly one world comes due every 10–15 days.
 * `order` is the display order (foundation first). Returns a new worlds record.
 */
export function computeStaggeredSchedule(
  now: number,
  worlds: Record<string, OneThingWorldEntry>,
  order: readonly string[] = Object.keys(worlds),
): Record<string, OneThingWorldEntry> {
  const ids = [...order.filter((id) => worlds[id]), ...Object.keys(worlds).filter((id) => !order.includes(id))];
  const offsets = staggerOffsets(ids.map((id) => worlds[id]));
  const next: Record<string, OneThingWorldEntry> = { ...worlds };
  for (const id of ids) {
    const day = offsets.get(id);
    if (day === undefined) continue;
    next[id] = { ...worlds[id], nextReviewAt: now + day * DAY_MS, updatedAt: now };
  }
  return next;
}

/** "סיימתי הקמה": stamps setup and staggers the worlds currently on the map. */
export function completeSetup(state: OneThingState, order: readonly string[], now: number): OneThingState {
  const scoped = Object.fromEntries(order.filter((id) => state.worlds[id]).map((id) => [id, state.worlds[id]]));
  return {
    ...state,
    setupCompletedAt: now,
    worlds: { ...state.worlds, ...computeStaggeredSchedule(now, scoped, order) },
  };
}

export function isWorldFilled(entry: OneThingWorldEntry | undefined): boolean {
  return Boolean(entry && (entry.bigPicture.trim() || entry.activeOneThing.trim() || entry.smallFocus.trim()));
}

export type ReviewStatus =
  | { kind: "pending" }
  | { kind: "due"; overdueDays: number }
  | { kind: "upcoming"; daysLeft: number };

export function reviewStatus(entry: OneThingWorldEntry | undefined, now: number): ReviewStatus {
  if (!entry || typeof entry.nextReviewAt !== "number") return { kind: "pending" };
  const diff = entry.nextReviewAt - now;
  if (diff <= 0) return { kind: "due", overdueDays: Math.floor(-diff / DAY_MS) };
  return { kind: "upcoming", daysLeft: Math.ceil(diff / DAY_MS) };
}

export interface DueQueue {
  setupDone: boolean;
  /** Worlds with at least one filled field (for the setup progress bar). */
  filledCount: number;
  worldCount: number;
  isWeeklyDue: boolean;
  /** Days until the next weekly planning (0 when due). */
  weeklyDaysLeft: number;
  /** Whole days past the weekly deadline (0 when not due or never planned). */
  weeklyOverdueDays: number;
  /** Due worlds, most overdue first; the UI surfaces only the first. */
  dueWorlds: { categoryId: string; overdueDays: number }[];
  /** When nothing is due: the single next world coming up. */
  nextUpcomingWorld: { categoryId: string; daysLeft: number } | null;
}

export function getDueQueue(
  state: OneThingState | undefined,
  categories: readonly CategoryRef[],
  now: number,
): DueQueue {
  const full = withCategories(state, categories);
  const ids = orderedWorldIds(categories);
  const wf = full.weeklyFocus;
  const span = Math.max(1, wf.weeklyIntervalDays) * DAY_MS;
  const since = typeof wf.lastPlannedAt === "number" ? now - wf.lastPlannedAt : null;
  const isWeeklyDue = since === null || since >= span;
  const due: { categoryId: string; overdueDays: number; at: number }[] = [];
  let upcoming: { categoryId: string; daysLeft: number; at: number } | null = null;
  for (const id of ids) {
    const entry = full.worlds[id];
    const status = reviewStatus(entry, now);
    const at = entry?.nextReviewAt ?? 0;
    if (status.kind === "due") due.push({ categoryId: id, overdueDays: status.overdueDays, at });
    if (status.kind === "upcoming" && (!upcoming || at < upcoming.at))
      upcoming = { categoryId: id, daysLeft: status.daysLeft, at };
  }
  due.sort((a, b) => a.at - b.at || ids.indexOf(a.categoryId) - ids.indexOf(b.categoryId));
  return {
    setupDone: typeof full.setupCompletedAt === "number",
    filledCount: ids.filter((id) => isWorldFilled(full.worlds[id])).length,
    worldCount: ids.length,
    isWeeklyDue,
    weeklyDaysLeft: isWeeklyDue || since === null ? 0 : Math.ceil((span - since) / DAY_MS),
    weeklyOverdueDays: since !== null && since >= span ? Math.floor((since - span) / DAY_MS) : 0,
    dueWorlds: due.map(({ categoryId, overdueDays }) => ({ categoryId, overdueDays })),
    nextUpcomingWorld: due.length || !upcoming ? null : { categoryId: upcoming.categoryId, daysLeft: upcoming.daysLeft },
  };
}

/** Tab dot: weekly planning is due or a world is due for its deep review. */
export function hasOneThingAlert(state: OneThingState | undefined, categories: readonly CategoryRef[], now: number): boolean {
  const queue = getDueQueue(state, categories, now);
  return queue.isWeeklyDue || queue.dueWorlds.length > 0;
}

// ---------- daily tasks integration ----------

export type SendToDailyResult =
  | { ok: true; dailyTasks: DailyTask[]; taskId: string }
  | { ok: false; reason: "empty" | "full" | "duplicate" };

/**
 * Puts `text` into the first empty slot of `date` (the caller pads the day to its slots first),
 * strictly within the 6-task limit. An open task with the same text on that day is not added twice.
 */
export function addTextToDailyDate(
  dailyTasks: DailyTask[],
  date: string,
  rawText: string,
  options: { important?: boolean; now?: number; taskId?: string } = {},
): SendToDailyResult {
  const value = rawText.trim();
  if (!value) return { ok: false, reason: "empty" };
  const now = options.now ?? Date.now();
  const taskId = options.taskId ?? `day-${crypto.randomUUID()}`;
  const target = dateTasks(dailyTasks, date);
  if (target.some((row) => row.text.trim() === value && !row.completed)) return { ok: false, reason: "duplicate" };
  if (target.filter((row) => hasDailyContent(row)).length >= DAILY_SLOT_COUNT) return { ok: false, reason: "full" };
  const slot = target.find((row) => !hasDailyContent(row));
  const task: DailyTask = {
    id: taskId,
    text: value,
    completed: false,
    date,
    rollover_count: 0,
    order_index: slot ? slot.order_index : target.reduce((max, row) => Math.max(max, row.order_index + 1), 0),
    updated_at: now,
    ...(options.important ? { is_important: true } : {}),
  };
  return { ok: true, dailyTasks: [...dailyTasks.filter((row) => row.id !== slot?.id), task], taskId };
}
