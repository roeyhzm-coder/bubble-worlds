import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BW_TABLES,
  type AppSnapshot,
  type BacklogSetting,
  type Bubble,
  type BubbleExtrasEntry,
  type Category,
  type ColorRoles,
  type DailyTask,
  type HabitTopicsSetting,
  type OneThingState,
  type PageLabels,
  type RoutineTime,
  type Success,
  type TriangleType,
  type WorldKind,
} from "../types";
import { asOneThing, mergeOneThingState } from "./oneThing";
import { asBacklog, mergeBacklogTasks } from "./backlog";
import { applyDailyRollover, asDailyTasks, mergeDailyTasks } from "./daily";
import { asHabitTopics } from "./habitTopics";
import { toBubbleRow, toCategoryRow } from "./rows";
import { DEFAULT_COLOR_ROLES, DEFAULT_PAGE_LABELS, migrateHubLabel, todayKey } from "./defaults";
import { asSuccesses } from "./successes";
import { asDayMap, asSessionLog } from "./tracking";
import { asActionSteps, asTriangleTypes, mergeTriangleTypeLists } from "./triangles";
import { normalizeDurationMin, normalizeIntervalDays, normalizeMonthlyTarget, normalizeWeeklyTarget } from "./weeklyTracking";

export { toBubbleRow, toCategoryRow, type BubbleRow, type CategoryRow } from "./rows";

function stripQuotes(value: string | undefined): string {
  return (value ?? "").trim().replace(/^["']|["']$/g, "").trim();
}

/** Accepts a JWT anon key (dropping pasted suffixes like "-Legacy") or an sb_publishable_ key. */
export function sanitizeAnonKey(raw: string | undefined): string {
  const value = stripQuotes(raw);
  const jwt = value.match(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}/);
  if (jwt) return jwt[0];
  const publishable = value.match(/^sb_publishable_[A-Za-z0-9_-]+/);
  return publishable ? publishable[0] : value.split(/\s/)[0] ?? "";
}

function refFromJwt(key: string): string | null {
  const payload = key.split(".")[1];
  if (!payload) return null;
  try {
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/")) as string;
    const ref = (JSON.parse(json) as { ref?: unknown }).ref;
    return typeof ref === "string" && /^[a-z0-9]{20}$/.test(ref) ? ref : null;
  } catch {
    return null;
  }
}

/**
 * Normalizes to https://<ref>.supabase.co, stripping trailing slashes and /rest/v1 paths.
 * When the anon key names a different project ref than a *.supabase.co URL (a typo in the
 * env var), the key's ref wins because the key only authenticates against its own project.
 */
export function sanitizeUrl(raw: string | undefined, key: string): string {
  const value = stripQuotes(raw);
  const keyRef = refFromJwt(key);
  if (/^[a-z0-9]{20}$/.test(value)) return `https://${keyRef ?? value}.supabase.co`;
  try {
    const parsed = new URL(value.startsWith("http") ? value : `https://${value}`);
    if (keyRef && parsed.host.endsWith(".supabase.co")) return `https://${keyRef}.supabase.co`;
    return `https://${parsed.host}`;
  } catch {
    return keyRef ? `https://${keyRef}.supabase.co` : "";
  }
}

const key = sanitizeAnonKey(import.meta.env.VITE_SUPABASE_ANON_KEY);
const url = sanitizeUrl(import.meta.env.VITE_SUPABASE_URL, key);

const configured = Boolean(url && key);
let clientPromise: Promise<SupabaseClient> | null = null;

/**
 * The Supabase SDK (~55 KB gzip) is loaded on first use instead of at startup, so the
 * first paint never waits for it. Resolves to null when the cloud isn't configured.
 */
export function getAuthClient(): Promise<SupabaseClient | null> {
  if (!configured) return Promise.resolve(null);
  clientPromise ??= import("@supabase/supabase-js")
    .then(({ createClient }) =>
      createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }),
    )
    .catch((error: unknown) => {
      // A failed chunk download must not poison every later attempt.
      clientPromise = null;
      throw error;
    });
  return clientPromise;
}

let accessGranted = false;
let cloudPulled = false;

/** Opened by AuthGate only while the owner is signed in; closed, no data request can leave. */
export function setCloudAccess(granted: boolean): void {
  accessGranted = granted;
  if (!granted) cloudPulled = false;
}

/** Called once the cloud was read and merged into this device; content writes wait for it. */
export function markCloudPulled(): void {
  cloudPulled = accessGranted;
}

/** Data client: null without a signed-in owner. */
function getClient(): Promise<SupabaseClient | null> {
  return accessGranted ? getAuthClient() : Promise.resolve(null);
}

/**
 * Client for content writes: also null until the first successful pull, so a new, cleared or
 * stale device can never write before it has seen the cloud. Edits made meanwhile stay local and
 * go out with the sync that follows the pull.
 */
function getWriteClient(): Promise<SupabaseClient | null> {
  return cloudPulled ? getClient() : Promise.resolve(null);
}

export const isCloudEnabled = configured;

type RemoteBubble = Omit<Bubble, "tracking_history"> & {
  tracking_history: unknown;
};

/** jsonb normally arrives parsed; a value stored as a JSON string is parsed here (throws if corrupt). */
function parseJsonish(value: unknown): unknown {
  return typeof value === "string" ? (JSON.parse(value) as unknown) : value;
}

/** Throws on a corrupted payload so the caller can fall back to the local copy of that item. */
function asHistory(value: unknown): string[] {
  const parsed = parseJsonish(value);
  if (parsed === null || parsed === undefined) return [];
  if (!Array.isArray(parsed)) throw new Error("tracking_history is not an array");
  return parsed.filter((item): item is string => typeof item === "string");
}

function asRoles(value: unknown): ColorRoles {
  if (!value || typeof value !== "object") return { ...DEFAULT_COLOR_ROLES };
  return { ...DEFAULT_COLOR_ROLES, ...(value as Partial<ColorRoles>) };
}

function asPageLabels(value: unknown): PageLabels {
  if (!value || typeof value !== "object") return { ...DEFAULT_PAGE_LABELS };
  const rec = value as Partial<PageLabels>;
  return {
    map: rec.map?.trim() || DEFAULT_PAGE_LABELS.map,
    hub: migrateHubLabel(rec.hub?.trim() || DEFAULT_PAGE_LABELS.hub),
    daily: rec.daily?.trim() || DEFAULT_PAGE_LABELS.daily,
    successes: rec.successes?.trim() || DEFAULT_PAGE_LABELS.successes,
    studio: rec.studio?.trim() || DEFAULT_PAGE_LABELS.studio,
    oneThing: rec.oneThing?.trim() || DEFAULT_PAGE_LABELS.oneThing,
  };
}

/** Tombstoned ids (deleted tasks, bubbles, wins) shared by every device. */
export function asIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === "string" && id.length > 0))];
}

function asListViews(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object") return {};
  return value as Record<string, boolean>;
}

function asWorldKind(value: unknown): WorldKind | null {
  return value === "bubbles" || value === "list" ? value : null;
}

function normalizeCategory(row: Category): Category {
  return { ...row, container_type: asWorldKind(row.container_type) };
}

/** Rows whose last table write is still in flight or failed. */
const unconfirmedRows = new Set<string>();

/**
 * Collects every non-default extra field, keyed by bubble id. Items that were ever edited
 * keep an entry (even when back at defaults) so a reset carries its timestamp and wins merges.
 */
export function collectBubbleExtras(bubbles: Bubble[]): Record<string, BubbleExtrasEntry> {
  const out: Record<string, BubbleExtrasEntry> = {};
  for (const bubble of bubbles) {
    const extras: BubbleExtrasEntry = {};
    if (bubble.challenge_done) extras.challenge_done = true;
    if (bubble.done_offset) extras.done_offset = bubble.done_offset;
    if (bubble.streak_offset) extras.streak_offset = bubble.streak_offset;
    if (bubble.archived) extras.archived = true;
    if (bubble.session_count) extras.session_count = bubble.session_count;
    if (bubble.session_target) extras.session_target = bubble.session_target;
    if (bubble.session_taken) extras.session_taken = bubble.session_taken;
    if (bubble.session_missed) extras.session_missed = bubble.session_missed;
    if (bubble.session_log?.length) extras.session_log = bubble.session_log;
    if (bubble.routine_time && bubble.routine_time !== "general") extras.routine_time = bubble.routine_time;
    if (bubble.daily_target) extras.daily_target = bubble.daily_target;
    if (bubble.daily_counts && Object.keys(bubble.daily_counts).length) extras.daily_counts = bubble.daily_counts;
    if (bubble.daily_targets_by_date && Object.keys(bubble.daily_targets_by_date).length) {
      extras.daily_targets_by_date = bubble.daily_targets_by_date;
    }
    if (typeof bubble.order_index === "number") extras.order_index = bubble.order_index;
    const weeklyTarget = normalizeWeeklyTarget(bubble.weekly_target);
    if (weeklyTarget !== null) extras.weekly_target = weeklyTarget;
    const monthlyTarget = normalizeMonthlyTarget(bubble.monthly_target);
    if (monthlyTarget !== null) extras.monthly_target = monthlyTarget;
    const intervalDays = normalizeIntervalDays(bubble.interval_days);
    if (intervalDays !== null) extras.interval_days = intervalDays;
    if (bubble.habit_topic?.trim()) extras.habit_topic = bubble.habit_topic.trim();
    if (bubble.habit_why?.trim()) extras.habit_why = bubble.habit_why;
    const duration = normalizeDurationMin(bubble.habit_duration_min);
    if (duration !== null) extras.habit_duration_min = duration;
    if (bubble.extras_updated_at) extras.updated_at = bubble.extras_updated_at;
    // Never announce a row edit the table hasn't accepted yet.
    if (bubble.row_updated_at && !unconfirmedRows.has(bubble.id)) extras.row_updated_at = bubble.row_updated_at;
    if (Object.keys(extras).length) out[bubble.id] = extras;
  }
  return out;
}

const EXTRA_DEFAULTS: BubbleExtrasEntry = {
  challenge_done: false,
  done_offset: 0,
  streak_offset: 0,
  archived: false,
  session_count: 0,
  session_target: 0,
  session_taken: 0,
  session_missed: 0,
  session_log: [],
  routine_time: "general",
  daily_target: 0,
  daily_counts: {},
  daily_targets_by_date: {},
  order_index: undefined,
  weekly_target: null,
  monthly_target: null,
  interval_days: null,
  habit_topic: "",
  habit_why: "",
  habit_duration_min: null,
};

function asRoutineTime(value: unknown): RoutineTime {
  return value === "morning" || value === "noon" || value === "evening" ? value : "general";
}

interface ParsedExtras {
  entries: Record<string, BubbleExtrasEntry>;
  /** Ids whose remote entry was unreadable: callers keep the local values for these. */
  corrupt: Set<string>;
}

/** Per-entry tolerant parse: one bad entry never fails the map, it is reported in `corrupt`. */
function parseExtras(value: unknown): ParsedExtras {
  const entries: Record<string, BubbleExtrasEntry> = {};
  const corrupt = new Set<string>();
  const parsed = parseJsonish(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { entries, corrupt };
  for (const [id, raw] of Object.entries(parsed as Record<string, unknown>)) {
    try {
      const entry = parseJsonish(raw);
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("not an object");
      entries[id] = asExtrasEntry(entry as Record<string, unknown>);
    } catch (error) {
      console.warn(`bubble_extras entry ${id} is corrupted; keeping the local copy`, error);
      corrupt.add(id);
    }
  }
  return { entries, corrupt };
}

/** Lenient read used by the fetch-before-write merge: unreadable payloads count as empty. */
function asExtras(value: unknown): Record<string, BubbleExtrasEntry> {
  try {
    return parseExtras(value).entries;
  } catch (error) {
    console.warn("bubble_extras payload is corrupted; treating the cloud copy as empty", error);
    return {};
  }
}

function asExtrasEntry(rec: Record<string, unknown>): BubbleExtrasEntry {
  return {
      challenge_done: Boolean(rec.challenge_done),
      done_offset: typeof rec.done_offset === "number" ? rec.done_offset : 0,
      streak_offset: typeof rec.streak_offset === "number" ? rec.streak_offset : 0,
      archived: Boolean(rec.archived),
      session_count: typeof rec.session_count === "number" ? rec.session_count : 0,
      session_target: typeof rec.session_target === "number" ? rec.session_target : 0,
      session_taken: typeof rec.session_taken === "number" ? rec.session_taken : 0,
      session_missed: typeof rec.session_missed === "number" ? rec.session_missed : 0,
      session_log: asSessionLog(rec.session_log),
      routine_time: asRoutineTime(rec.routine_time),
      daily_target:
        typeof rec.daily_target === "number" && Number.isFinite(rec.daily_target) && rec.daily_target > 0
          ? Math.min(50, Math.round(rec.daily_target))
          : 0,
      daily_counts: asDayMap(rec.daily_counts),
      daily_targets_by_date: asDayMap(rec.daily_targets_by_date),
      order_index: typeof rec.order_index === "number" ? rec.order_index : undefined,
      weekly_target: normalizeWeeklyTarget(rec.weekly_target),
      monthly_target: normalizeMonthlyTarget(rec.monthly_target),
      interval_days: normalizeIntervalDays(rec.interval_days),
      habit_topic: typeof rec.habit_topic === "string" ? rec.habit_topic.trim().slice(0, 40) : "",
      habit_why: typeof rec.habit_why === "string" ? rec.habit_why.slice(0, 2000) : "",
      habit_duration_min: normalizeDurationMin(rec.habit_duration_min),
      updated_at: typeof rec.updated_at === "number" ? rec.updated_at : undefined,
      ...(typeof rec.row_updated_at === "number" ? { row_updated_at: rec.row_updated_at } : {}),
  };
}

/**
 * Per-item merge of two bubble_extras maps: the newer `updated_at` wins each id (ties go to
 * `local`), ids only one side knows are kept, and tombstoned ids are dropped.
 */
export function mergeExtrasMaps(
  remote: Record<string, BubbleExtrasEntry>,
  local: Record<string, BubbleExtrasEntry>,
  deleted: Set<string>,
): Record<string, BubbleExtrasEntry> {
  const out: Record<string, BubbleExtrasEntry> = {};
  for (const [id, entry] of Object.entries(remote)) {
    if (!deleted.has(id)) out[id] = entry;
  }
  for (const [id, entry] of Object.entries(local)) {
    const other = out[id];
    const winner = !other || (entry.updated_at ?? 0) >= (other.updated_at ?? 0) ? entry : other;
    // The row clock is independent of the extras clock: the newest one always survives.
    const rowClock = Math.max(entry.row_updated_at ?? 0, other?.row_updated_at ?? 0);
    out[id] = rowClock ? { ...winner, row_updated_at: rowClock } : winner;
  }
  return out;
}

function normalizeBubble(row: RemoteBubble, entry?: BubbleExtrasEntry): Bubble {
  const { updated_at, row_updated_at, ...extras } = entry ?? {};
  return {
    ...row,
    title: row.title ?? "",
    notes: row.notes ?? "",
    tracking_history: asHistory(row.tracking_history),
    container_type: asWorldKind(row.container_type),
    triangle_id: typeof row.triangle_id === "string" && row.triangle_id ? row.triangle_id : null,
    due_at: typeof row.due_at === "string" && row.due_at ? row.due_at : null,
    due_label: typeof row.due_label === "string" ? row.due_label : "",
    action_done: Boolean(row.action_done),
    action_steps: asActionSteps(row.action_steps),
    ...(entry ? extras : {}),
    ...(updated_at ? { extras_updated_at: updated_at } : {}),
    ...(row_updated_at ? { row_updated_at } : {}),
  };
}

export async function fetchRemoteSnapshot(): Promise<AppSnapshot | null> {
  const supabase = await getClient();
  if (!supabase) return null;
  const [cats, bubs, settings] = await Promise.all([
    supabase.from(BW_TABLES.categories).select("*"),
    supabase.from(BW_TABLES.bubbles).select("*"),
    supabase.from(BW_TABLES.settings).select("*"),
  ]);
  // A failed settings read must fail the whole pull: treating it as "empty" would let the sync that
  // follows push this device's tasks and successes over the cloud's.
  if (cats.error || bubs.error || settings.error) {
    console.warn("Supabase fetch failed, using local fallback", cats.error ?? bubs.error ?? settings.error);
    return null;
  }
  const map = Object.fromEntries(
    (settings.data ?? []).map((row: { key: string; value: unknown }) => [row.key, row.value]),
  );
  const deletedIds = asIdList(map.deleted_ids);
  // Without the setting row (or when it is unreadable), extras stay undefined so merging keeps
  // the local values. A single corrupted entry only falls back for that one item.
  let extras: ParsedExtras | null = null;
  if (map.bubble_extras !== undefined) {
    try {
      extras = parseExtras(map.bubble_extras);
    } catch (error) {
      console.warn("bubble_extras payload is corrupted; keeping local extras", error);
    }
  }
  // A row that fails to normalize is left out of the remote snapshot, so the merge keeps the
  // device's copy of that item instead of failing the whole sync.
  const bubbles: Bubble[] = [];
  for (const row of (bubs.data ?? []) as RemoteBubble[]) {
    try {
      const entry =
        !extras || extras.corrupt.has(row.id) ? undefined : (extras.entries[row.id] ?? EXTRA_DEFAULTS);
      bubbles.push(normalizeBubble(row, entry));
    } catch (error) {
      console.warn(`remote bubble ${row.id} is corrupted; keeping the local copy`, error);
    }
  }
  return {
    categories: ((cats.data ?? []) as Category[]).map(normalizeCategory),
    bubbles,
    colorRoles: asRoles(map.color_roles),
    pageLabels: asPageLabels(map.page_labels),
    listViews: asListViews(map.list_views),
    triangleTypes: asTriangleTypes(map.triangle_types, deletedIds),
    dailyTasks: applyDailyRollover(asDailyTasks(map.daily_tasks), todayKey(), {
      deleted: new Set(deletedIds),
    }),
    successes: asSuccesses(map.successes),
    deletedIds,
    habitTopics: readHabitTopics(map.habit_topics),
    backlog: readBacklog(map.backlog_tasks),
    oneThing: readOneThing(map.one_thing),
    ...(typeof map.hierarchy_epoch === "string" && map.hierarchy_epoch
      ? { hierarchyEpoch: map.hierarchy_epoch }
      : {}),
  };
}

/** Unreadable or missing cloud topics count as "never set", so the local list is kept. */
function readHabitTopics(value: unknown): HabitTopicsSetting | undefined {
  try {
    return asHabitTopics(value);
  } catch (error) {
    console.warn("habit_topics payload is corrupted; keeping the local list", error);
    return undefined;
  }
}

/** Unreadable or missing cloud backlog counts as "never set", so the local list is kept. */
function readOneThing(value: unknown): OneThingState | undefined {
  try {
    return asOneThing(value);
  } catch (error) {
    console.warn("one_thing payload is corrupted; keeping the local copy", error);
    return undefined;
  }
}

let oneThingChain: Promise<unknown> = Promise.resolve();

/**
 * Fetch-before-write for one_thing: each world (and any legacy weeklyFocus) merges by its own updatedAt, so
 * edits to different worlds on two devices never overwrite each other. Writes are serialized and
 * skipped when the read fails or nothing changed.
 */
export function syncOneThing(local: OneThingState | undefined): Promise<string | null> {
  const run = oneThingChain.then(async (): Promise<string | null> => {
    if (!local) return null;
    const supabase = await getWriteClient();
    if (!supabase) return null;
    const { data, error } = await supabase
      .from(BW_TABLES.settings)
      .select("value")
      .eq("key", "one_thing")
      .maybeSingle();
    if (error) {
      console.warn("one_thing read failed; skipping write", error.message);
      return error.message;
    }
    const remote = readOneThing((data as { value?: unknown } | null)?.value);
    const merged = mergeOneThingState(local, remote) ?? local;
    if (remote && JSON.stringify(remote) === JSON.stringify(merged)) return null;
    const { error: writeError } = await supabase
      .from(BW_TABLES.settings)
      .upsert({ key: "one_thing", value: merged });
    if (writeError) console.warn("one_thing write failed", writeError.message);
    return writeError?.message ?? null;
  });
  oneThingChain = run.catch(() => null);
  return run;
}

function readBacklog(value: unknown): BacklogSetting | undefined {
  try {
    return asBacklog(value);
  } catch (error) {
    console.warn("backlog_tasks payload is corrupted; keeping the local list", error);
    return undefined;
  }
}

export async function upsertCategory(category: Category): Promise<void> {
  const supabase = await getWriteClient();
  if (!supabase) return;
  const { error } = await supabase.from(BW_TABLES.categories).upsert(toCategoryRow(category));
  if (error) console.warn("upsert category", error.message);
}

export async function upsertBubble(bubble: Bubble): Promise<void> {
  unconfirmedRows.add(bubble.id);
  const supabase = await getWriteClient();
  if (!supabase) return;
  const { error } = await supabase.from(BW_TABLES.bubbles).upsert(toBubbleRow(bubble));
  if (error) console.warn("upsert bubble", error.message);
  else unconfirmedRows.delete(bubble.id);
}

export async function deleteCategoryRemote(id: string): Promise<void> {
  const supabase = await getClient();
  if (!supabase) return;
  await supabase.from(BW_TABLES.categories).delete().eq("id", id);
}

export async function deleteBubbleRemote(ids: string | string[]): Promise<void> {
  const supabase = await getClient();
  if (!supabase) return;
  const list = Array.isArray(ids) ? ids : [ids];
  if (list.length === 0) return;
  const { error } = await supabase.from(BW_TABLES.bubbles).delete().in("id", list);
  if (error) console.warn("delete bubble", error.message);
}

export async function upsertSetting(key: string, value: unknown): Promise<void> {
  const supabase = await getWriteClient();
  if (!supabase) return;
  await supabase.from(BW_TABLES.settings).upsert({ key, value });
}

let extrasChain: Promise<unknown> = Promise.resolve();

/**
 * Fetch-before-write for bubble_extras: reads the cloud map, merges it per item with this
 * device's entries (newer `updated_at` wins), then writes the result. Calls are serialized so
 * two writes from this device never race each other. Returns an error message, or null.
 * If the read fails nothing is written, so a blind overwrite can never happen.
 */
export function syncBubbleExtras(bubbles: Bubble[], deletedIds: string[] = []): Promise<string | null> {
  const run = extrasChain.then(async (): Promise<string | null> => {
    const supabase = await getWriteClient();
    if (!supabase) return null;
    const { data, error } = await supabase
      .from(BW_TABLES.settings)
      .select("value")
      .eq("key", "bubble_extras")
      .maybeSingle();
    if (error) {
      console.warn("bubble_extras read failed; skipping write", error.message);
      return error.message;
    }
    const remote = asExtras((data as { value?: unknown } | null)?.value);
    const merged = mergeExtrasMaps(remote, collectBubbleExtras(bubbles), new Set(deletedIds));
    const { error: writeError } = await supabase
      .from(BW_TABLES.settings)
      .upsert({ key: "bubble_extras", value: merged });
    if (writeError) console.warn("bubble_extras write failed", writeError.message);
    return writeError?.message ?? null;
  });
  extrasChain = run.catch(() => null);
  return run;
}

let triangleChain: Promise<unknown> = Promise.resolve();

/**
 * Read-merge-write of triangle_types: per type the newer `updated_at` wins (ties keep this
 * device), types only the cloud knows are kept, tombstoned ids are dropped, and ids stay unique,
 * so two devices adding or seeding types at once never lose or duplicate one. Writes are
 * serialized and skipped when the read fails or nothing changed. Returns the merged list.
 */
export function syncTriangleTypes(
  local: TriangleType[],
  deletedIds: string[] = [],
): Promise<{ error: string | null; merged: TriangleType[] | null }> {
  const run = triangleChain.then(async () => {
    const supabase = await getWriteClient();
    if (!supabase) return { error: null, merged: null };
    const { data, error } = await supabase
      .from(BW_TABLES.settings)
      .select("value")
      .eq("key", "triangle_types")
      .maybeSingle();
    if (error) {
      console.warn("triangle_types read failed; skipping write", error.message);
      return { error: error.message, merged: null };
    }
    let remote: TriangleType[] = [];
    const raw = (data as { value?: unknown } | null)?.value;
    try {
      remote = Array.isArray(raw) ? asTriangleTypes(raw, deletedIds) : [];
    } catch (parseError) {
      console.warn("triangle_types payload is corrupted; writing the local list", parseError);
    }
    const merged = mergeTriangleTypeLists(local, remote, deletedIds, "local");
    if (Array.isArray(raw) && JSON.stringify(raw) === JSON.stringify(merged)) return { error: null, merged };
    const { error: writeError } = await supabase
      .from(BW_TABLES.settings)
      .upsert({ key: "triangle_types", value: merged });
    if (writeError) console.warn("triangle_types write failed", writeError.message);
    return { error: writeError?.message ?? null, merged };
  });
  triangleChain = run.catch(() => null);
  return run;
}

let tombstoneChain: Promise<unknown> = Promise.resolve();

/**
 * Read-merge-write of the shared tombstone list: this device's ids are added to the cloud's,
 * so one device can never wipe another's deletes; `restored` (undo) is the only way out.
 * Nothing is written when the read fails.
 */
export function syncDeletedIds(ids: string[], restored: string[] = []): Promise<string | null> {
  const run = tombstoneChain.then(async (): Promise<string | null> => {
    const supabase = await getClient();
    if (!supabase) return null;
    const { data, error } = await supabase
      .from(BW_TABLES.settings)
      .select("value")
      .eq("key", "deleted_ids")
      .maybeSingle();
    if (error) {
      console.warn("deleted_ids read failed; skipping write", error.message);
      return error.message;
    }
    const back = new Set(restored);
    const remote = asIdList((data as { value?: unknown } | null)?.value);
    const merged = [...new Set([...remote, ...ids])].filter((id) => !back.has(id));
    if (merged.length === remote.length && merged.every((id, index) => id === remote[index])) return null;
    const { error: writeError } = await supabase
      .from(BW_TABLES.settings)
      .upsert({ key: "deleted_ids", value: merged });
    if (writeError) console.warn("deleted_ids write failed", writeError.message);
    return writeError?.message ?? null;
  });
  tombstoneChain = run.catch(() => null);
  return run;
}

let topicsChain: Promise<unknown> = Promise.resolve();

/**
 * Fetch-before-write for habit_topics: the cloud copy is replaced only when this device's list
 * is newer (by `updated_at`), so a stale device can never undo another's rename or delete.
 * Nothing is written when the read fails or the list was never initialized here.
 */
export function syncHabitTopics(local: HabitTopicsSetting | undefined): Promise<string | null> {
  const run = topicsChain.then(async (): Promise<string | null> => {
    if (!local) return null;
    const supabase = await getWriteClient();
    if (!supabase) return null;
    const { data, error } = await supabase
      .from(BW_TABLES.settings)
      .select("value")
      .eq("key", "habit_topics")
      .maybeSingle();
    if (error) {
      console.warn("habit_topics read failed; skipping write", error.message);
      return error.message;
    }
    const remote = readHabitTopics((data as { value?: unknown } | null)?.value);
    if (remote && remote.updated_at >= local.updated_at) return null;
    const { error: writeError } = await supabase
      .from(BW_TABLES.settings)
      .upsert({ key: "habit_topics", value: local });
    if (writeError) console.warn("habit_topics write failed", writeError.message);
    return writeError?.message ?? null;
  });
  topicsChain = run.catch(() => null);
  return run;
}

let backlogChain: Promise<unknown> = Promise.resolve();

/**
 * Fetch-before-write for backlog_tasks: the cloud list is merged per item with this device's
 * (newer `updated_at` wins, tombstones unioned) and the result written back. Serialized, and
 * nothing is written when the read fails or nothing changed.
 */
export function syncBacklog(local: BacklogSetting | undefined): Promise<string | null> {
  const run = backlogChain.then(async (): Promise<string | null> => {
    if (!local) return null;
    const supabase = await getWriteClient();
    if (!supabase) return null;
    const { data, error } = await supabase
      .from(BW_TABLES.settings)
      .select("value")
      .eq("key", "backlog_tasks")
      .maybeSingle();
    if (error) {
      console.warn("backlog_tasks read failed; skipping write", error.message);
      return error.message;
    }
    const remote = readBacklog((data as { value?: unknown } | null)?.value);
    const merged = mergeBacklogTasks(local, remote) ?? local;
    if (remote && JSON.stringify(remote) === JSON.stringify(merged)) return null;
    const { error: writeError } = await supabase
      .from(BW_TABLES.settings)
      .upsert({ key: "backlog_tasks", value: merged });
    if (writeError) console.warn("backlog_tasks write failed", writeError.message);
    return writeError?.message ?? null;
  });
  backlogChain = run.catch(() => null);
  return run;
}

interface ListJob<T> {
  items: T[];
  deletedIds: string[];
}

/**
 * Read-merge-write of a list setting. Calls are serialized, and while one is running only the
 * latest list waits (typing never piles up requests). Nothing is written when the read fails.
 */
function listSync<T>(key: string, merge: (local: T[], remote: unknown, deleted: Set<string>) => T[]) {
  let chain: Promise<unknown> = Promise.resolve();
  let pending: ListJob<T> | null = null;
  return (items: T[], deletedIds: string[] = []): Promise<string | null> => {
    pending = { items, deletedIds };
    const run = chain.then(async (): Promise<string | null> => {
      const job = pending;
      pending = null;
      if (!job) return null;
      const supabase = await getWriteClient();
      if (!supabase) return null;
      const { data, error } = await supabase.from(BW_TABLES.settings).select("value").eq("key", key).maybeSingle();
      if (error) {
        console.warn(`${key} read failed; skipping write`, error.message);
        return error.message;
      }
      const remote = (data as { value?: unknown } | null)?.value;
      const merged = merge(job.items, remote, new Set(job.deletedIds));
      if (JSON.stringify(remote) === JSON.stringify(merged)) return null;
      const { error: writeError } = await supabase.from(BW_TABLES.settings).upsert({ key, value: merged });
      if (writeError) console.warn(`${key} write failed`, writeError.message);
      return writeError?.message ?? null;
    });
    chain = run.catch(() => null);
    return run;
  };
}

/** daily_tasks: per task the newer `updated_at` wins; tasks only the cloud knows are kept. */
export const syncDailyTasks = listSync<DailyTask>("daily_tasks", (local, remote, deleted) =>
  mergeDailyTasks(asDailyTasks(remote), local, deleted),
);

/** successes: this device's copy wins per id; wins only the cloud knows are kept. */
export const syncSuccesses = listSync<Success>("successes", (local, remote, deleted) => {
  const known = new Set(local.map((item) => item.id));
  return [...local, ...asSuccesses(remote).filter((item) => !known.has(item.id) && !deleted.has(item.id))].sort(
    (a, b) => b.created_at.localeCompare(a.created_at),
  );
});

export async function upsertColorRoles(colorRoles: ColorRoles): Promise<void> {
  return upsertSetting("color_roles", colorRoles);
}

export interface PushResult {
  ok: boolean;
  categories: number;
  bubbles: number;
  errors: string[];
}

/** Upserts the whole local snapshot to the cloud and reports every failure. */
export async function pushSnapshotToCloud(snapshot: AppSnapshot): Promise<PushResult> {
  const result: PushResult = {
    ok: false,
    categories: snapshot.categories.length,
    bubbles: snapshot.bubbles.length,
    errors: [],
  };
  const supabase = await getWriteClient();
  if (!supabase) {
    result.errors.push("אין חיבור מאומת לענן");
    return result;
  }
  const client = supabase;
  // Lists and per-item settings go through their own read-merge-write below, never blind.
  const settings = [
    { key: "color_roles", value: snapshot.colorRoles },
    { key: "page_labels", value: snapshot.pageLabels },
    { key: "list_views", value: snapshot.listViews },
  ];
  // Categories first so bubbles never reference a missing parent row.
  if (snapshot.categories.length) {
    const { error } = await client.from(BW_TABLES.categories).upsert(snapshot.categories.map(toCategoryRow));
    if (error) result.errors.push(`עולמות: ${error.message}`);
  }
  if (snapshot.bubbles.length) {
    for (const bubble of snapshot.bubbles) unconfirmedRows.add(bubble.id);
    const { error } = await client.from(BW_TABLES.bubbles).upsert(snapshot.bubbles.map(toBubbleRow));
    if (error) result.errors.push(`בועות: ${error.message}`);
    else for (const bubble of snapshot.bubbles) unconfirmedRows.delete(bubble.id);
  }
  const { error: settingsError } = await client.from(BW_TABLES.settings).upsert(settings);
  if (settingsError) result.errors.push(`הגדרות: ${settingsError.message}`);
  const dailyError = await syncDailyTasks(snapshot.dailyTasks, snapshot.deletedIds);
  if (dailyError) result.errors.push(`משימות יומיות: ${dailyError}`);
  const successesError = await syncSuccesses(snapshot.successes, snapshot.deletedIds);
  if (successesError) result.errors.push(`הצלחות: ${successesError}`);
  const extrasError = await syncBubbleExtras(snapshot.bubbles, snapshot.deletedIds);
  if (extrasError) result.errors.push(`נתוני פריטים: ${extrasError}`);
  const tombstoneError = await syncDeletedIds(snapshot.deletedIds);
  if (tombstoneError) result.errors.push(`מחיקות: ${tombstoneError}`);
  const triangles = await syncTriangleTypes(snapshot.triangleTypes, snapshot.deletedIds);
  if (triangles.error) result.errors.push(`סוגי מעקב: ${triangles.error}`);
  const topicsError = await syncHabitTopics(snapshot.habitTopics);
  if (topicsError) result.errors.push(`תחומים: ${topicsError}`);
  const backlogError = await syncBacklog(snapshot.backlog);
  if (backlogError) result.errors.push(`לזכור לעשות: ${backlogError}`);
  const oneThingError = await syncOneThing(snapshot.oneThing);
  if (oneThingError) result.errors.push(`הדבר האחד: ${oneThingError}`);
  result.ok = result.errors.length === 0;
  return result;
}

/**
 * Force sync: makes the cloud mirror this device. No fetch and no merge: categories, bubbles,
 * every setting, bubble_extras and deleted_ids are written straight from `snapshot`, replacing
 * the cloud values. Cloud rows this device doesn't know are left in place (upsert, never delete).
 */
export async function forcePushSnapshotToCloud(snapshot: AppSnapshot): Promise<PushResult> {
  const result: PushResult = {
    ok: false,
    categories: snapshot.categories.length,
    bubbles: snapshot.bubbles.length,
    errors: [],
  };
  const client = await getClient();
  if (!client) {
    result.errors.push("אין חיבור מאומת לענן");
    return result;
  }
  // Every row is written right here, so its clock may be announced together with it.
  for (const bubble of snapshot.bubbles) unconfirmedRows.delete(bubble.id);
  const settings = [
    { key: "color_roles", value: snapshot.colorRoles },
    { key: "page_labels", value: snapshot.pageLabels },
    { key: "list_views", value: snapshot.listViews },
    { key: "triangle_types", value: snapshot.triangleTypes },
    { key: "daily_tasks", value: snapshot.dailyTasks },
    { key: "successes", value: snapshot.successes },
    { key: "bubble_extras", value: collectBubbleExtras(snapshot.bubbles) },
    { key: "deleted_ids", value: asIdList(snapshot.deletedIds) },
    ...(snapshot.habitTopics ? [{ key: "habit_topics", value: snapshot.habitTopics }] : []),
    ...(snapshot.backlog ? [{ key: "backlog_tasks", value: snapshot.backlog }] : []),
    ...(snapshot.oneThing ? [{ key: "one_thing", value: snapshot.oneThing }] : []),
  ];
  // Categories first so bubbles never reference a missing parent row; the rest goes in parallel.
  if (snapshot.categories.length) {
    const { error } = await client.from(BW_TABLES.categories).upsert(snapshot.categories.map(toCategoryRow));
    if (error) result.errors.push(`עולמות: ${error.message}`);
  }
  const [bubblesWrite, settingsWrite] = await Promise.all([
    snapshot.bubbles.length
      ? client.from(BW_TABLES.bubbles).upsert(snapshot.bubbles.map(toBubbleRow))
      : Promise.resolve({ error: null }),
    client.from(BW_TABLES.settings).upsert(settings),
  ]);
  if (bubblesWrite.error) result.errors.push(`בועות: ${bubblesWrite.error.message}`);
  if (settingsWrite.error) result.errors.push(`הגדרות: ${settingsWrite.error.message}`);
  result.ok = result.errors.length === 0;
  return result;
}

export type RemoteChangeHandler = (snapshot: AppSnapshot) => void;

export function subscribeRealtime(onChange: RemoteChangeHandler): () => void {
  if (!configured) return () => undefined;
  let cancelled = false;
  let cleanup: (() => void) | null = null;
  const refresh = () => {
    void fetchRemoteSnapshot().then((snap) => {
      if (snap) onChange(snap);
    });
  };
  void getClient().then((client) => {
    if (!client || cancelled) return;
    const channel = client
      .channel("bubble-worlds-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: BW_TABLES.categories }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: BW_TABLES.bubbles }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: BW_TABLES.settings }, refresh)
      .subscribe();
    cleanup = () => {
      void client.removeChannel(channel);
    };
  });
  return () => {
    cancelled = true;
    cleanup?.();
  };
}
