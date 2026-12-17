// Weekly-target scorecard (Israeli Sun–Sat weeks). Pure and import-free so the
// build-time verify script can load it directly under Node's type stripping.

/**
 * Progressive color ladder driven by the completion count against the weekly target:
 * zero → one → two → three (still below target) → met (count === target) → exceeded.
 */
export type WeekTier = "zero" | "one" | "two" | "three" | "met" | "exceeded";

export interface WeekStat {
  /** Sunday of the week (YYYY-MM-DD). */
  start: string;
  /** Saturday of the week (YYYY-MM-DD). */
  end: string;
  count: number;
  target: number;
  /** False only for the current (still open) week. */
  closed: boolean;
  /**
   * False when the habit started after this week ended (a brand-new habit), so the week is
   * shown as "הרגל חדש" instead of a missed 0/X.
   */
  applicable: boolean;
  tier: WeekTier;
  /** count / target, capped at 1, for progress bars. */
  ratio: number;
}

export interface WeeklyScorecard {
  target: number;
  /** Exactly two weeks: [current week, last week]. */
  weeks: WeekStat[];
}

export const WEEK_COUNT = 2;
export const WEEK_LABELS = ["השבוע", "שבוע שעבר"] as const;
export const WEEKLY_TARGET_OPTIONS = [1, 2, 3, 4, 5, 6, 7] as const;
export const NEW_HABIT_LABEL = "הרגל חדש";
/** The unified frequency control's "no weekly quota" option. */
export const EVERY_DAY_LABEL = "כל יום (רגיל)";

export const TIER_LABELS: Record<WeekTier, string> = {
  zero: "לא בוצע",
  one: "התחלה",
  two: "בתנופה",
  three: "התקדמות טובה",
  met: "עמדת ביעד",
  exceeded: "מעל היעד",
};

/** Third-person wording for the AI report. */
export const TIER_REPORT_LABELS: Record<WeekTier, string> = {
  zero: "לא בוצע",
  one: "התחלה",
  two: "בתנופה",
  three: "התקדמות טובה",
  met: "עמד ביעד",
  exceeded: "מעל היעד",
};

/**
 * The `dark:` variants only apply under Tailwind's class strategy (tailwind.config.js), which
 * the app never toggles today, so a dark-mode phone keeps the same light chips as the rest of the UI.
 */
export const TIER_STYLES: Record<WeekTier, { chip: string; bar: string; dot: string }> = {
  zero: {
    chip: "bg-stone-200/90 text-stone-600 border-stone-300 dark:bg-stone-800/80 dark:text-stone-400 dark:border-stone-700",
    bar: "bg-stone-400",
    dot: "bg-stone-400",
  },
  one: {
    chip: "bg-orange-100/80 text-orange-800 border-orange-300/70 dark:bg-orange-950/45 dark:text-orange-300 dark:border-orange-800/60",
    bar: "bg-orange-400",
    dot: "bg-orange-400",
  },
  two: {
    chip: "bg-amber-100/90 text-amber-800 border-amber-300/80 dark:bg-amber-950/45 dark:text-amber-300 dark:border-amber-700/60",
    bar: "bg-amber-400",
    dot: "bg-amber-400",
  },
  three: {
    chip: "bg-lime-100/90 text-lime-800 border-lime-300/80 dark:bg-lime-950/45 dark:text-lime-300 dark:border-lime-700/60",
    bar: "bg-lime-500",
    dot: "bg-lime-500",
  },
  met: {
    chip: "bg-emerald-500/15 text-emerald-700 border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-500/40",
    bar: "bg-emerald-500",
    dot: "bg-emerald-500",
  },
  exceeded: {
    chip: "bg-teal-500/15 text-teal-700 border-teal-500/50 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-500/50",
    bar: "bg-teal-500",
    dot: "bg-teal-500",
  },
};

/** Neutral chip for a week before the habit existed. */
export const NEW_HABIT_STYLE = "bg-slate-50 text-slate-500 border-slate-200 border-dashed";

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

function parseDay(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function localDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(key: string, days: number): string {
  const date = parseDay(key);
  date.setDate(date.getDate() + days);
  return localDayKey(date);
}

/** Sunday (local time) of the week containing `key`. */
export function israeliWeekStart(key: string): string {
  const date = parseDay(key);
  date.setDate(date.getDate() - date.getDay());
  return localDayKey(date);
}

/** 1–7, or null for "no weekly quota" (anything else that was stored). */
export function normalizeWeeklyTarget(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded >= 1 && rounded <= 7 ? rounded : null;
}

interface FrequencySource {
  weekly_target?: number | null;
  weekly_frequency?: number;
  monthly_target?: number | null;
  interval_days?: number | null;
}

/**
 * The single weekly target for a habit. `weekly_target` (bubble_extras) wins; otherwise a legacy
 * `weekly_frequency` of 1–6 set through the retired "⚡ תדירות" picker is read as the target, so
 * old choices keep working without rewriting any stored data. 7 / unset = every day, no quota.
 */
export function effectiveWeeklyTarget(item: FrequencySource): number | null {
  // A monthly or every-X-days cadence owns the habit: no weekly quota, even if an old value lingers.
  if (normalizeIntervalDays(item.interval_days) !== null) return null;
  if (normalizeMonthlyTarget(item.monthly_target) !== null) return null;
  const target = normalizeWeeklyTarget(item.weekly_target);
  if (target !== null) return target;
  const legacy = normalizeWeeklyTarget(item.weekly_frequency);
  return legacy !== null && legacy < 7 ? legacy : null;
}

/** Days per week the streak logic expects (7 = every day). */
export function habitFrequency(item: FrequencySource): number {
  return effectiveWeeklyTarget(item) ?? 7;
}

/**
 * Patch for the unified frequency control: both fields move together so the streak (column)
 * and the scorecard (extras) can never disagree again. `null` = every day, no weekly quota.
 */
export function weeklyTargetPatch(target: number | null): {
  weekly_target: number | null;
  weekly_frequency: number;
  monthly_target: null;
  interval_days: null;
} {
  const next = normalizeWeeklyTarget(target);
  // Every day and weekly both clear the other cadences: exactly one cadence at a time.
  return { weekly_target: next, weekly_frequency: next ?? 7, monthly_target: null, interval_days: null };
}

/** Positive minutes (max 24h), or null. */
export function normalizeDurationMin(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded >= 1 ? Math.min(1440, rounded) : null;
}

/** Color tier for `count` completions against `target` (see WeekTier). */
export function weekTier(count: number, target: number): WeekTier {
  const goal = Math.max(1, Math.round(target));
  const done = Math.max(0, Math.round(count));
  if (done > goal) return "exceeded";
  if (done === goal) return "met";
  if (done === 0) return "zero";
  // A single step short of a small target (1 of 2) already reads as "building momentum".
  if (done === 1) return goal <= 2 ? "two" : "one";
  if (done === 2) return "two";
  return "three";
}

/**
 * Distinct completed days per Sun–Sat week. `tracking_history` already holds one entry per
 * fully completed day for both the habit tracker and the multi-daily (Cyan) template, which
 * mirrors a day into it only once that day's count reaches its target, so partial days don't count.
 */
export function weeklyCounts(history: readonly string[], today: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const day of new Set(history)) {
    if (!DAY_KEY.test(day) || day > today) continue;
    const week = israeliWeekStart(day);
    counts.set(week, (counts.get(week) ?? 0) + 1);
  }
  return counts;
}

/**
 * First day the habit existed: the earlier of its creation day and its oldest check-in
 * (imported or back-filled history can predate `created_at`). Null when neither is known.
 */
export function habitStartDay(item: { created_at?: string; tracking_history?: readonly string[] }): string | null {
  let start: string | null = null;
  if (typeof item.created_at === "string" && item.created_at) {
    const created = DAY_KEY.test(item.created_at) ? parseDay(item.created_at) : new Date(item.created_at);
    if (!Number.isNaN(created.getTime())) start = localDayKey(created);
  }
  for (const day of item.tracking_history ?? []) {
    if (DAY_KEY.test(day) && (start === null || day < start)) start = day;
  }
  return start;
}

/** Current week + last week, or null when the item has no weekly target. */
export function weeklyScorecard(
  item: {
    tracking_history?: readonly string[];
    weekly_target?: number | null;
    weekly_frequency?: number;
    created_at?: string;
  },
  today: string,
): WeeklyScorecard | null {
  const target = effectiveWeeklyTarget(item);
  if (target === null) return null;
  const counts = weeklyCounts(item.tracking_history ?? [], today);
  const current = israeliWeekStart(today);
  const start = habitStartDay(item);
  const weeks: WeekStat[] = Array.from({ length: WEEK_COUNT }, (_, back) => {
    const weekStart = addDays(current, -7 * back);
    const end = addDays(weekStart, 6);
    const count = counts.get(weekStart) ?? 0;
    return {
      start: weekStart,
      end,
      count,
      target,
      closed: back > 0,
      // The current week always applies; an earlier week only if the habit existed by its end.
      applicable: back === 0 || start === null || start <= end,
      tier: weekTier(count, target),
      ratio: Math.min(1, count / target),
    };
  });
  return { target, weeks };
}

/** True for a habit whose only tracked week is the current one. */
export function isNewHabit(card: WeeklyScorecard): boolean {
  return card.weeks.slice(1).every((week) => !week.applicable);
}

/** Share of applicable closed weeks (last week) that met or beat the target, or null if none apply. */
export function adherenceRate(cards: readonly (WeeklyScorecard | null)[]): number | null {
  let hit = 0;
  let total = 0;
  for (const card of cards) {
    if (!card) continue;
    for (const week of card.weeks) {
      if (!week.closed || !week.applicable) continue;
      total += 1;
      if (week.count >= week.target) hit += 1;
    }
  }
  return total ? Math.round((hit / total) * 100) : null;
}

// ---------------------------------------------------------------------------------------------
// Monthly cadence ("מעקב חודשי"): calendar months in local time, same history source and the
// same tier ladder / styles as the weekly scorecard. Stored as bubble_extras.monthly_target.
// ---------------------------------------------------------------------------------------------

export const MONTHLY_TARGET_OPTIONS = [1, 2, 3, 4] as const;
export const MONTH_COUNT = 2;
export const MONTH_LABELS = ["החודש", "חודש שעבר"] as const;
export const WEEKLY_MODE_LABEL = "שבועי";
export const MONTHLY_MODE_LABEL = "חודשי";
export const HEBREW_MONTHS = [
  "ינואר",
  "פברואר",
  "מרץ",
  "אפריל",
  "מאי",
  "יוני",
  "יולי",
  "אוגוסט",
  "ספטמבר",
  "אוקטובר",
  "נובמבר",
  "דצמבר",
] as const;

export type Cadence = "daily" | "weekly" | "monthly" | "interval";

/** 1–4 times per calendar month, or null for "not monthly". */
export function normalizeMonthlyTarget(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded >= 1 && rounded <= 4 ? rounded : null;
}

/** The monthly quota, or null when the habit is daily / weekly / every X days. */
export function effectiveMonthlyTarget(item: { monthly_target?: number | null; interval_days?: number | null }): number | null {
  if (normalizeIntervalDays(item.interval_days) !== null) return null;
  return normalizeMonthlyTarget(item.monthly_target);
}

/** Which of the four modes the frequency control shows (every X days wins, then monthly, weekly). */
export function habitCadence(item: FrequencySource): Cadence {
  if (effectiveIntervalDays(item) !== null) return "interval";
  if (effectiveMonthlyTarget(item) !== null) return "monthly";
  return effectiveWeeklyTarget(item) !== null ? "weekly" : "daily";
}

/**
 * Estimated minutes per week, unrounded: minutes per time × times per day × days per week.
 * Monthly habits spread over the year's 52 weeks, every-X-days habits count 7/X days a week.
 * 0 when the duration was never set.
 */
export function estimateWeeklyMinutes(
  item: FrequencySource & { habit_duration_min?: number | null },
  timesPerDay: number,
): number {
  const minutes = normalizeDurationMin(item.habit_duration_min);
  if (minutes === null) return 0;
  const perDay = minutes * Math.max(1, timesPerDay);
  const monthly = effectiveMonthlyTarget(item);
  if (monthly !== null) return (perDay * monthly * 12) / 52;
  const interval = effectiveIntervalDays(item);
  if (interval !== null) return (perDay * 7) / interval;
  return perDay * habitFrequency(item);
}

/** "פעם בחודש" / "3 פעמים בחודש". */
export function monthlyTargetLabel(target: number): string {
  return target === 1 ? "פעם בחודש" : `${target} פעמים בחודש`;
}

/**
 * Patch for the "חודשי" mode: sets the monthly quota (default 1) and clears the weekly one, with
 * the weekly_frequency column back to 7 so the weekly streak logic stays out of the way.
 */
export function monthlyTargetPatch(target: number = 1): {
  monthly_target: number;
  weekly_target: null;
  weekly_frequency: number;
  interval_days: null;
} {
  return { monthly_target: normalizeMonthlyTarget(target) ?? 1, weekly_target: null, weekly_frequency: 7, interval_days: null };
}

/** First day (YYYY-MM-01) of the calendar month containing `key`. */
export function monthStart(key: string): string {
  const date = parseDay(key);
  return localDayKey(new Date(date.getFullYear(), date.getMonth(), 1));
}

/** Last day of the calendar month containing `key`. */
export function monthEnd(key: string): string {
  const date = parseDay(key);
  return localDayKey(new Date(date.getFullYear(), date.getMonth() + 1, 0));
}

/** First day of the month `months` calendar months away from the one containing `key`. */
export function addMonths(key: string, months: number): string {
  const date = parseDay(key);
  return localDayKey(new Date(date.getFullYear(), date.getMonth() + months, 1));
}

/** Hebrew name of the month containing `key` ("נובמבר"). */
export function hebrewMonthName(key: string): string {
  return HEBREW_MONTHS[parseDay(key).getMonth()] ?? "";
}

/** Distinct completed days per calendar month (same day rules as weeklyCounts). */
export function monthlyCounts(history: readonly string[], today: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const day of new Set(history)) {
    if (!DAY_KEY.test(day) || day > today) continue;
    const month = monthStart(day);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  return counts;
}

export interface MonthStat {
  /** First day of the month (YYYY-MM-01). */
  start: string;
  /** Last day of the month. */
  end: string;
  /** Hebrew month name. */
  name: string;
  count: number;
  target: number;
  /** False only for the current (still open) month. */
  closed: boolean;
  /** False when the habit started after this month ended (shown as "הרגל חדש"). */
  applicable: boolean;
  tier: WeekTier;
  ratio: number;
}

export interface MonthlyScorecard {
  target: number;
  /** Exactly two months: [current month, last month]. */
  months: MonthStat[];
}

/**
 * Month color: a simpler 4-step ladder than the weeks (targets are only 1–4): none = stone,
 * any partial progress = amber ("two"), exactly on target = emerald, above it = teal.
 */
export function monthTier(count: number, target: number): WeekTier {
  const goal = Math.max(1, Math.round(target));
  const done = Math.max(0, Math.round(count));
  if (done > goal) return "exceeded";
  if (done === goal) return "met";
  return done === 0 ? "zero" : "two";
}

/** Current calendar month + last month, or null when the habit has no monthly target. */
export function monthlyScorecard(
  item: { tracking_history?: readonly string[]; monthly_target?: number | null; created_at?: string },
  today: string,
): MonthlyScorecard | null {
  const target = effectiveMonthlyTarget(item);
  if (target === null) return null;
  const counts = monthlyCounts(item.tracking_history ?? [], today);
  const start = habitStartDay(item);
  const months: MonthStat[] = Array.from({ length: MONTH_COUNT }, (_, back) => {
    const first = addMonths(today, -back);
    const end = monthEnd(first);
    const count = counts.get(first) ?? 0;
    return {
      start: first,
      end,
      name: hebrewMonthName(first),
      count,
      target,
      closed: back > 0,
      applicable: back === 0 || start === null || start <= end,
      tier: monthTier(count, target),
      ratio: Math.min(1, count / target),
    };
  });
  return { target, months };
}

/**
 * Monthly streak in completions: the current month counts while it can still reach the target,
 * then every consecutive earlier month that met it (the same shape as the weekly streak).
 */
export function monthlyStreak(history: readonly string[], target: number, today: string): number {
  const goal = normalizeMonthlyTarget(target) ?? 1;
  const counts = monthlyCounts(history, today);
  const current = monthStart(today);
  const currentCount = counts.get(current) ?? 0;
  const doneToday = history.includes(today);
  const openDays = Number(monthEnd(today).slice(8)) - Number(today.slice(8)) + (doneToday ? 0 : 1);
  if (currentCount + openDays < goal) return currentCount;
  let streak = currentCount;
  for (let back = 1; ; back += 1) {
    const count = counts.get(addMonths(today, -back)) ?? 0;
    if (count < goal) break;
    streak += count;
  }
  return streak;
}

/** Monthly closed months join the same "met or beat the target" share as weekly ones. */
export function monthlyAdherence(cards: readonly (MonthlyScorecard | null)[]): { hit: number; total: number } {
  let hit = 0;
  let total = 0;
  for (const card of cards) {
    if (!card) continue;
    for (const month of card.months) {
      if (!month.closed || !month.applicable) continue;
      total += 1;
      if (month.count >= month.target) hit += 1;
    }
  }
  return { hit, total };
}

// ---------------------------------------------------------------------------------------------
// Every-X-days cadence ("כל X ימים"): bubble_extras.interval_days (2–365), exclusive with the
// weekly / monthly quotas. Measured from the last completed day, not from a calendar period.
// ---------------------------------------------------------------------------------------------

export const INTERVAL_MIN = 2;
export const INTERVAL_MAX = 365;
/** Quick chips of the frequency control. */
export const INTERVAL_QUICK_OPTIONS = [2, 3, 14, 30, 90] as const;
/** Default when switching a habit to "כל X ימים". */
export const DEFAULT_INTERVAL_DAYS = 14;
/** From this many days a habit leaves the daily area for "⏱️ תקופתי". */
export const INTERVAL_SECTION_MIN = 7;

/** 2–365 whole days, or null for "not every-X-days". */
export function normalizeIntervalDays(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded >= INTERVAL_MIN && rounded <= INTERVAL_MAX ? rounded : null;
}

export function effectiveIntervalDays(item: { interval_days?: number | null }): number | null {
  return normalizeIntervalDays(item.interval_days);
}

/** "כל 3 ימים" / "כל 14 יום" (Hebrew counts above ten take the singular). */
export function intervalLabel(days: number): string {
  return days <= 10 ? `כל ${days} ימים` : `כל ${days} יום`;
}

/**
 * Patch for the "כל X ימים" mode: sets the interval and clears the weekly / monthly quotas, with
 * the weekly_frequency column back to 7 so the weekly streak logic stays out of the way.
 */
export function intervalDaysPatch(days: number = DEFAULT_INTERVAL_DAYS): {
  interval_days: number;
  weekly_target: null;
  monthly_target: null;
  weekly_frequency: number;
} {
  return {
    interval_days: normalizeIntervalDays(days) ?? DEFAULT_INTERVAL_DAYS,
    weekly_target: null,
    monthly_target: null,
    weekly_frequency: 7,
  };
}

/**
 * Where a habit is listed in "לפי סוג". Anything done more than once a week stays in "daily":
 * every day, multi-daily, 2–7×/week and every 2–6 days. Once a week → "weekly", 1–4×/month →
 * "monthly", every 7+ days → "interval".
 */
export type HabitSection = "daily" | "weekly" | "monthly" | "interval";

export function getHabitCadenceSection(item: FrequencySource): HabitSection {
  const interval = effectiveIntervalDays(item);
  if (interval !== null) return interval >= INTERVAL_SECTION_MIN ? "interval" : "daily";
  if (effectiveMonthlyTarget(item) !== null) return "monthly";
  return effectiveWeeklyTarget(item) === 1 ? "weekly" : "daily";
}

export type IntervalState = "never" | "done" | "due" | "overdue";

export interface IntervalStatus {
  state: IntervalState;
  intervalDays: number;
  /** Most recent completed day on or before today, or null. */
  lastDoneKey: string | null;
  /** Whole days from lastDoneKey to today (null when never done). */
  daysSinceLast: number | null;
  /** intervalDays − daysSinceLast (negative once overdue; null when never done). */
  daysRemaining: number | null;
  label: string;
}

function dayDiff(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000);
}

/** Where an every-X-days habit stands today, measured from its last completed day. */
export function getIntervalStatus(history: readonly string[], intervalDays: number, today: string): IntervalStatus {
  const every = normalizeIntervalDays(intervalDays) ?? DEFAULT_INTERVAL_DAYS;
  let last: string | null = null;
  for (const day of history) {
    if (DAY_KEY.test(day) && day <= today && (last === null || day > last)) last = day;
  }
  if (last === null) {
    return {
      state: "never",
      intervalDays: every,
      lastDoneKey: null,
      daysSinceLast: null,
      daysRemaining: null,
      label: `טרם בוצע · ${intervalLabel(every)}`,
    };
  }
  const since = dayDiff(last, today);
  const remaining = every - since;
  const state: IntervalState = since < every ? "done" : since === every ? "due" : "overdue";
  const label =
    state === "done"
      ? since === 0
        ? "✓ בוצע היום"
        : `✓ עוד ${remaining} ${remaining === 1 ? "יום" : "ימים"}`
      : state === "due"
        ? `היום בתור (${intervalLabel(every)})`
        : `עברו ${since}/${every} ימים`;
  return { state, intervalDays: every, lastDoneKey: last, daysSinceLast: since, daysRemaining: remaining, label };
}

/** Chip colors per interval state (light only, like TIER_STYLES). */
export const INTERVAL_STATE_STYLES: Record<IntervalState, string> = {
  never: "bg-stone-100 text-stone-600 border-stone-300",
  done: "bg-emerald-500/15 text-emerald-700 border-emerald-500/40",
  due: "bg-amber-100/90 text-amber-800 border-amber-300/80",
  overdue: "bg-rose-100/80 text-rose-700 border-rose-300/70",
};

/**
 * Every-X-days streak in completions: consecutive check-ins at most `intervalDays` apart, ending
 * at the last one; 0 once the last completion is more than one interval old.
 */
export function intervalStreak(history: readonly string[], intervalDays: number, today: string): number {
  const every = normalizeIntervalDays(intervalDays) ?? DEFAULT_INTERVAL_DAYS;
  const days = [...new Set(history)].filter((day) => DAY_KEY.test(day) && day <= today).sort();
  const last = days[days.length - 1];
  if (!last || dayDiff(last, today) > every) return 0;
  let streak = 1;
  for (let i = days.length - 1; i > 0; i -= 1) {
    if (dayDiff(days[i - 1] ?? last, days[i] ?? last) > every) break;
    streak += 1;
  }
  return streak;
}
