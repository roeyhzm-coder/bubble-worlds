// "🎯 הדבר האחד": one big-picture compass per world + staggered deep reviews, stored as the
// `one_thing` app setting. Pure (no runtime imports) so scripts/verify-one-thing.ts loads it under Node.
import type {
  Category,
  OneThingBucket,
  OneThingState,
  OneThingWeeklyFocus,
  OneThingWorldEntry,
  PriorityLadder,
  PriorityLevel,
  PurposeCard,
} from "../types.ts";

export const DAY_MS = 86_400_000;
export const BUCKET_INTERVAL: Record<OneThingBucket, number> = { personal: 60, professional: 90 };
/** The purpose card is reviewed every 90 days. */
export const PURPOSE_INTERVAL_DAYS = 90;
/** The priority ladder is stale once this many calendar days passed since its last update. */
export const LADDER_STALE_DAYS = 7;
/** Initial setup is complete once this many worlds are filled (fewer only if fewer exist). */
export const SETUP_WORLD_COUNT = 6;
/** Top to bottom: every level is derived from the one above it. */
export const PRIORITY_LEVELS: readonly PriorityLevel[] = ["year", "month", "week", "today"];
/** Only used to parse the retired weekly focus of older payloads. */
const LEGACY_WEEKLY_INTERVAL_DAYS = 7;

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

/** The book's focusing question, anchored to one world. */
export function focusingQuestion(worldName: string): string {
  const name = worldName.trim();
  return name
    ? `מהו הדבר האחד שאני יכול לעשות ב${name}, שבעשייתו כל השאר יהפוך לקל יותר או למיותר?`
    : "מהו הדבר האחד שאני יכול לעשות, שבעשייתו כל השאר יהפוך לקל יותר או למיותר?";
}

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
    intervalDays: BUCKET_INTERVAL[bucket],
    lastReviewedAt: null,
    nextReviewAt: null,
    updatedAt,
  };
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
  return { setupCompletedAt: null, worlds };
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
    // Retired field: carried as-is so an older payload never loses it.
    ...(typeof r.smallFocus === "string" ? { smallFocus: r.smallFocus } : {}),
    intervalDays: interval(r.intervalDays, BUCKET_INTERVAL[bucket]),
    lastReviewedAt: finite(r.lastReviewedAt),
    nextReviewAt: finite(r.nextReviewAt),
    updatedAt: finite(r.updatedAt) ?? 0,
  };
}

function asLegacyWeekly(raw: unknown): OneThingWeeklyFocus | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const wf = raw as Record<string, unknown>;
  return {
    text: text(wf.text),
    sourceCategoryId: typeof wf.sourceCategoryId === "string" && wf.sourceCategoryId ? wf.sourceCategoryId : null,
    lastPlannedAt: finite(wf.lastPlannedAt),
    weeklyIntervalDays: interval(wf.weeklyIntervalDays, LEGACY_WEEKLY_INTERVAL_DAYS),
    updatedAt: finite(wf.updatedAt) ?? 0,
  };
}

function asPurpose(raw: unknown): PurposeCard | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  return {
    direction: text(r.direction),
    bigWhy: text(r.bigWhy),
    lastReviewedAt: finite(r.lastReviewedAt),
    nextReviewDate: finite(r.nextReviewDate),
    updatedAt: finite(r.updatedAt) ?? 0,
  };
}

function asLadder(raw: unknown): PriorityLadder | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const clocks = (r.fieldUpdatedAt && typeof r.fieldUpdatedAt === "object" ? r.fieldUpdatedAt : {}) as Record<string, unknown>;
  return {
    year: text(r.year),
    month: text(r.month),
    week: text(r.week),
    today: text(r.today),
    lastUpdatedAt: finite(r.lastUpdatedAt),
    fieldUpdatedAt: {
      year: finite(clocks.year) ?? 0,
      month: finite(clocks.month) ?? 0,
      week: finite(clocks.week) ?? 0,
      today: finite(clocks.today) ?? 0,
    },
  };
}

/** The purpose card, or an empty one for older data. */
export function purposeOf(state: OneThingState | undefined): PurposeCard {
  return state?.purposeCard ?? { direction: "", bigWhy: "", lastReviewedAt: null, nextReviewDate: null, updatedAt: 0 };
}

/** The priority ladder, or an empty one for older data. */
export function ladderOf(state: OneThingState | undefined): PriorityLadder {
  return (
    state?.priorityLadder ?? {
      year: "",
      month: "",
      week: "",
      today: "",
      lastUpdatedAt: null,
      fieldUpdatedAt: { year: 0, month: 0, week: 0, today: 0 },
    }
  );
}

/**
 * Tolerant parse of the stored / cloud value (object or JSON string). Unreadable payloads count
 * as "never set" (undefined) so a merge keeps the other side; a bad world is skipped alone.
 * A legacy `weeklyFocus` is preserved (never required).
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
  const worlds: Record<string, OneThingWorldEntry> = {};
  if (rec.worlds && typeof rec.worlds === "object" && !Array.isArray(rec.worlds)) {
    for (const [key, raw] of Object.entries(rec.worlds as Record<string, unknown>)) {
      const entry = asWorld(key, raw);
      if (entry) worlds[entry.categoryId] = entry;
    }
  }
  const weeklyFocus = asLegacyWeekly(rec.weeklyFocus);
  const purposeCard = asPurpose(rec.purposeCard);
  const priorityLadder = asLadder(rec.priorityLadder);
  return {
    ...(weeklyFocus ? { weeklyFocus } : {}),
    setupCompletedAt: finite(rec.setupCompletedAt),
    ...(purposeCard ? { purposeCard } : {}),
    ...(priorityLadder ? { priorityLadder } : {}),
    worlds,
  };
}

// ---------- merge ----------

/** Each level follows its own clock; the ladder's age follows the latest update on either side. */
function mergeLadders(l: PriorityLadder | undefined, r: PriorityLadder | undefined): PriorityLadder | undefined {
  if (!l || !r) return l ?? r;
  const out: PriorityLadder = { ...l, fieldUpdatedAt: { ...l.fieldUpdatedAt } };
  for (const level of PRIORITY_LEVELS) {
    if (r.fieldUpdatedAt[level] <= l.fieldUpdatedAt[level]) continue;
    out[level] = r[level];
    out.fieldUpdatedAt[level] = r.fieldUpdatedAt[level];
  }
  const latest = Math.max(l.lastUpdatedAt ?? 0, r.lastUpdatedAt ?? 0);
  out.lastUpdatedAt = latest || null;
  return out;
}

/**
 * Per-world last-write-wins: every world picks the copy with the newer updatedAt independently
 * (ties keep `local`), so edits to different worlds on two devices both survive. The legacy
 * weeklyFocus (when either side has it) follows the same rule. setupCompletedAt keeps the newest
 * non-null stamp.
 */
export function mergeOneThingState(
  local: OneThingState | undefined,
  remote: OneThingState | undefined,
): OneThingState | undefined {
  if (!local) return remote;
  if (!remote) return local;
  const lw = local.weeklyFocus;
  const rw = remote.weeklyFocus;
  const weeklyFocus = !lw ? rw : !rw ? lw : rw.updatedAt > lw.updatedAt ? rw : lw;
  const worlds: Record<string, OneThingWorldEntry> = {};
  for (const id of new Set([...Object.keys(local.worlds), ...Object.keys(remote.worlds)])) {
    const l = local.worlds[id];
    const r = remote.worlds[id];
    worlds[id] = !l ? r : !r ? l : r.updatedAt > l.updatedAt ? r : l;
  }
  const stamps = [local.setupCompletedAt, remote.setupCompletedAt].filter(
    (v): v is number => typeof v === "number",
  );
  const lp = local.purposeCard;
  const rp = remote.purposeCard;
  const purposeCard = !lp ? rp : !rp ? lp : rp.updatedAt > lp.updatedAt ? rp : lp;
  const priorityLadder = mergeLadders(local.priorityLadder, remote.priorityLadder);
  return {
    ...(weeklyFocus ? { weeklyFocus } : {}),
    setupCompletedAt: stamps.length ? Math.max(...stamps) : null,
    ...(purposeCard ? { purposeCard } : {}),
    ...(priorityLadder ? { priorityLadder } : {}),
    worlds,
  };
}

// ---------- edits (every edit stamps `now` on that world only) ----------

export type WorldPatch = Partial<
  Pick<
    OneThingWorldEntry,
    "bucket" | "bigPicture" | "activeOneThing" | "activeBubbleId" | "intervalDays" | "lastReviewedAt" | "nextReviewAt"
  >
>;

/**
 * Applies `patch` to one world and stamps its updatedAt. Switching bucket also moves the cadence
 * to the new bucket's default, unless the cadence was customized (or is set in the same patch).
 */
export function patchWorld(state: OneThingState, id: string, patch: WorldPatch, now: number): OneThingState {
  const current = state.worlds[id] ?? defaultWorldEntry(id);
  const next: OneThingWorldEntry = { ...current, ...patch, updatedAt: now };
  if (patch.intervalDays !== undefined) next.intervalDays = interval(patch.intervalDays, current.intervalDays);
  else if (
    patch.bucket !== undefined &&
    patch.bucket !== current.bucket &&
    current.intervalDays === BUCKET_INTERVAL[current.bucket]
  )
    next.intervalDays = BUCKET_INTERVAL[patch.bucket];
  return { ...state, worlds: { ...state.worlds, [id]: next } };
}

/** "סיימתי סקירת עומק היום": the next review lands exactly intervalDays later, keeping the stagger. */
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

/** Edits the purpose card. The first edit schedules the first review, 90 days ahead. */
export function patchPurpose(
  state: OneThingState,
  patch: Partial<Pick<PurposeCard, "direction" | "bigWhy">>,
  now: number,
): OneThingState {
  const current = purposeOf(state);
  return {
    ...state,
    purposeCard: {
      ...current,
      ...patch,
      nextReviewDate: current.nextReviewDate ?? addCalendarDays(now, PURPOSE_INTERVAL_DAYS),
      updatedAt: now,
    },
  };
}

/** "✓ סיימתי סקירת עומק היום" on the purpose card: reviewed today, next in 90 days. */
export function markPurposeReviewed(state: OneThingState, now: number): OneThingState {
  return {
    ...state,
    purposeCard: {
      ...purposeOf(state),
      lastReviewedAt: now,
      nextReviewDate: addCalendarDays(now, PURPOSE_INTERVAL_DAYS),
      updatedAt: now,
    },
  };
}

/** Edits ladder levels (from either screen); only the edited levels get a new clock. */
export function patchLadder(
  state: OneThingState,
  patch: Partial<Record<PriorityLevel, string>>,
  now: number,
): OneThingState {
  const current = ladderOf(state);
  const fieldUpdatedAt = { ...current.fieldUpdatedAt };
  for (const level of PRIORITY_LEVELS) if (patch[level] !== undefined) fieldUpdatedAt[level] = now;
  return { ...state, priorityLadder: { ...current, ...patch, lastUpdatedAt: now, fieldUpdatedAt } };
}

/** "✓ אישרתי סולם לשבוע": the text stays, the weekly clock restarts. */
export function confirmLadder(state: OneThingState, now: number): OneThingState {
  return { ...state, priorityLadder: { ...ladderOf(state), lastUpdatedAt: now } };
}

// ---------- schedule ----------

function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function addCalendarDays(ms: number, days: number): number {
  const d = new Date(ms);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier); DST-safe. */
export function calendarDaysBetween(from: number, to: number): number {
  return Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS);
}

/** Days since the ladder was last updated or confirmed; null = never. */
export function ladderAgeDays(ladder: PriorityLadder, now: number): number | null {
  return ladder.lastUpdatedAt === null ? null : Math.max(0, calendarDaysBetween(ladder.lastUpdatedAt, now));
}

export function isLadderStale(ladder: PriorityLadder, now: number): boolean {
  const age = ladderAgeDays(ladder, now);
  return age === null || age >= LADDER_STALE_DAYS;
}

/** Due from the start of the review day; a card that was never filled has no date yet. */
export function isPurposeDue(card: PurposeCard, now: number): boolean {
  return card.nextReviewDate !== null && calendarDaysBetween(now, card.nextReviewDate) <= 0;
}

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

function scopedWorlds(state: OneThingState, order: readonly string[]): Record<string, OneThingWorldEntry> {
  return Object.fromEntries(order.filter((id) => state.worlds[id]).map((id) => [id, state.worlds[id]]));
}

/** "סיימתי הקמה": stamps setup and staggers the worlds currently on the map. */
export function completeSetup(state: OneThingState, order: readonly string[], now: number): OneThingState {
  return {
    ...state,
    setupCompletedAt: now,
    worlds: { ...state.worlds, ...computeStaggeredSchedule(now, scopedWorlds(state, order), order) },
  };
}

/** "פזר מחדש תאריכים": re-balances every review date evenly from today (content untouched). */
export function restagger(state: OneThingState, order: readonly string[], now: number): OneThingState {
  return { ...state, worlds: { ...state.worlds, ...computeStaggeredSchedule(now, scopedWorlds(state, order), order) } };
}

/** Setup progress: a world counts once its big picture or its active domino is written. */
export function isWorldFilled(entry: OneThingWorldEntry | undefined): boolean {
  return Boolean(entry && (entry.bigPicture.trim() || entry.activeOneThing.trim()));
}

export type ReviewStatus =
  | { kind: "pending" }
  | { kind: "due"; overdueDays: number }
  | { kind: "upcoming"; daysLeft: number };

export function reviewStatus(entry: OneThingWorldEntry | undefined, now: number): ReviewStatus {
  if (!entry || typeof entry.nextReviewAt !== "number") return { kind: "pending" };
  // By calendar day, so a review is due from the morning of its date.
  const days = calendarDaysBetween(now, entry.nextReviewAt);
  if (days <= 0) return { kind: "due", overdueDays: -days };
  return { kind: "upcoming", daysLeft: days };
}

export interface DueQueue {
  setupDone: boolean;
  /** Worlds with a big picture or an active domino (for the setup progress bar). */
  filledCount: number;
  worldCount: number;
  /** Worlds that must be filled for setup to count as complete. */
  requiredCount: number;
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
    requiredCount: Math.min(SETUP_WORLD_COUNT, ids.length),
    dueWorlds: due.map(({ categoryId, overdueDays }) => ({ categoryId, overdueDays })),
    nextUpcomingWorld: due.length || !upcoming ? null : { categoryId: upcoming.categoryId, daysLeft: upcoming.daysLeft },
  };
}

/**
 * Tab dot, only when something is waiting: setup is incomplete (fewer than 6 worlds filled, or
 * review dates never scheduled), a world review is due, the purpose review is due, or the
 * priority ladder is a week old.
 */
export function hasOneThingAlert(state: OneThingState | undefined, categories: readonly CategoryRef[], now: number): boolean {
  const queue = getDueQueue(state, categories, now);
  return (
    !queue.setupDone ||
    queue.filledCount < queue.requiredCount ||
    queue.dueWorlds.length > 0 ||
    isPurposeDue(purposeOf(state), now) ||
    isLadderStale(ladderOf(state), now)
  );
}
