// Build-time checks for weekly habit tracking (run by `npm run verify` before bundling).
// Node strips the types; weeklyTracking.ts is import-free and rows.ts only loads types.ts.
import {
  WEEK_LABELS,
  adherenceRate,
  estimateWeeklyMinutes,
  effectiveWeeklyTarget,
  habitFrequency,
  habitStartDay,
  isNewHabit,
  israeliWeekStart,
  normalizeWeeklyTarget,
  weekTier,
  weeklyScorecard,
  weeklyTargetPatch,
  addMonths,
  effectiveMonthlyTarget,
  habitCadence,
  monthEnd,
  monthStart,
  monthTier,
  monthlyAdherence,
  monthlyScorecard,
  monthlyStreak,
  monthlyTargetPatch,
  normalizeMonthlyTarget,
  effectiveIntervalDays,
  getHabitCadenceSection,
  getIntervalStatus,
  intervalDaysPatch,
  intervalLabel,
  intervalStreak,
  normalizeIntervalDays,
  type WeekTier,
} from "../src/lib/weeklyTracking.ts";
import { toBubbleRow } from "../src/lib/rows.ts";
import { BUBBLE_EXTRA_KEYS, type Bubble } from "../src/types.ts";

let failures = 0;
function check(name: string, ok: boolean): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures += 1;
}

// Thursday 2026-11-26: current week Sun 22.11 – Sat 28.11, last week 15.11 – 21.11.
const TODAY = "2026-11-26";

// Sun–Sat weeks and tolerant parsing.
{
  check("week starts on Sunday", israeliWeekStart(TODAY) === "2026-11-22" && israeliWeekStart("2026-11-22") === "2026-11-22");
  check("Saturday stays in its week", israeliWeekStart("2026-11-28") === "2026-11-22");
  check("weekly target outside 1–7 is ignored", normalizeWeeklyTarget(0) === null && normalizeWeeklyTarget(9) === null && normalizeWeeklyTarget("3") === null);
}

// Exactly two weeks: this week + last week.
{
  const card = weeklyScorecard(
    {
      weekly_target: 3,
      created_at: "2026-10-01T08:00:00.000Z",
      tracking_history: ["2026-11-22", "2026-11-23", "2026-11-23", "2026-11-17", "2026-11-08", "2026-12-30"],
    },
    TODAY,
  );
  check("only 2 week labels", WEEK_LABELS.length === 2 && WEEK_LABELS[0] === "השבוע" && WEEK_LABELS[1] === "שבוע שעבר");
  check("scorecard returns exactly 2 weeks", card?.weeks.length === 2);
  check(
    "weeks are the current Sun–Sat week then last week",
    card?.weeks[0]?.start === "2026-11-22" && card.weeks[0].end === "2026-11-28" && card.weeks[1]?.start === "2026-11-15",
  );
  check("counts distinct past days per week (future + older weeks ignored)", card?.weeks[0]?.count === 2 && card.weeks[1]?.count === 1);
  check("current week is open, last week closed", card?.weeks[0]?.closed === false && card.weeks[1]?.closed === true);
  check("established habit: both weeks apply", card?.weeks.every((week) => week.applicable) === true && !isNewHabit(card));
  check("no target means no scorecard", weeklyScorecard({ tracking_history: ["2026-11-22"] }, TODAY) === null);
}

// New-habit grace: a habit created 4 days ago (this week) is never a 0/X miss for last week.
{
  const created = new Date(2026, 10, 22, 9, 30).toISOString(); // Sunday, 4 days before TODAY
  const card = weeklyScorecard({ weekly_target: 4, created_at: created, tracking_history: ["2026-11-24"] }, TODAY);
  check("habit start = creation day", habitStartDay({ created_at: created }) === "2026-11-22");
  check("new habit: last week is not applicable", card?.weeks[1]?.applicable === false && card.weeks[0]?.applicable === true);
  check("new habit flagged as new", card !== null && isNewHabit(card));
  check("new habit's empty last week doesn't hurt adherence", adherenceRate([card]) === null);
  const backfilled = weeklyScorecard({ weekly_target: 4, created_at: created, tracking_history: ["2026-11-19"] }, TODAY);
  check("older check-ins make last week applicable again", backfilled?.weeks[1]?.applicable === true && backfilled.weeks[1].count === 1);
  const lastSaturday = weeklyScorecard({ weekly_target: 2, created_at: new Date(2026, 10, 21, 20).toISOString() }, TODAY);
  check("habit created during last week still counts last week", lastSaturday?.weeks[1]?.applicable === true);
  const legacy = weeklyScorecard({ weekly_target: 2, tracking_history: [] }, TODAY);
  check("unknown start never hides a week", legacy?.weeks[1]?.applicable === true);
}

// Progressive color ladder.
{
  const tiers = (target: number, counts: number[]): WeekTier[] => counts.map((count) => weekTier(count, target));
  const five = tiers(5, [0, 1, 2, 3, 4, 5, 6]);
  check("target 5 ladder", five.join() === ["zero", "one", "two", "three", "three", "met", "exceeded"].join());
  check("0/1/2/3/target/>target are distinct tiers", new Set([five[0], five[1], five[2], five[3], five[5], five[6]]).size === 6);
  check("target 2 ladder", tiers(2, [0, 1, 2, 3]).join() === ["zero", "two", "met", "exceeded"].join());
  check("target 3 ladder", tiers(3, [0, 1, 2, 3, 4]).join() === ["zero", "one", "two", "met", "exceeded"].join());
  check("target 1 ladder", tiers(1, [0, 1, 2]).join() === ["zero", "met", "exceeded"].join());
  check("target 7 ladder", tiers(7, [3, 6, 7]).join() === ["three", "three", "met"].join());
}

// Unified frequency: legacy weekly_frequency is read as the target, the control writes both fields.
{
  check("weekly_target wins over legacy frequency", effectiveWeeklyTarget({ weekly_target: 4, weekly_frequency: 2 }) === 4);
  check("legacy frequency 1–6 becomes the target", effectiveWeeklyTarget({ weekly_frequency: 3 }) === 3);
  check("frequency 7 = every day, no quota", effectiveWeeklyTarget({ weekly_frequency: 7 }) === null && habitFrequency({ weekly_frequency: 7 }) === 7);
  check("legacy-only habit still gets a scorecard", weeklyScorecard({ weekly_frequency: 3, tracking_history: [] }, TODAY)?.target === 3);
  const none = weeklyTargetPatch(null);
  const three = weeklyTargetPatch(3);
  check("every-day option clears both fields", none.weekly_target === null && none.weekly_frequency === 7);
  check("a target sets both fields", three.weekly_target === 3 && three.weekly_frequency === 3);
}

// toBubbleRow strips every bubble_extras key (no new columns ever reach bw_bubbles).
{
  const bubble = {
    id: "b1",
    parent_bubble_id: null,
    category_id: "c1",
    title: "ריצה",
    notes: "",
    color: "#000",
    status: "active",
    position_x: 0,
    position_y: 0,
    size_multiplier: 1,
    created_at: "2026-11-22T09:30:00.000Z",
    is_tracking: true,
    target_days: 120,
    weekly_frequency: 3,
    tracking_history: ["2026-11-24"],
    streak_mode: "strict",
    weekly_target: 3,
    habit_topic: "כושר",
    habit_why: "בריאות",
    habit_duration_min: 30,
    challenge_done: false,
    order_index: 2,
    routine_time: "morning",
    extras_updated_at: 123,
  } as unknown as Bubble;
  const row = toBubbleRow(bubble) as Record<string, unknown>;
  const leaked = BUBBLE_EXTRA_KEYS.filter((key) => key in row);
  check(`toBubbleRow strips extras keys (leaked: ${leaked.join(", ") || "none"})`, leaked.length === 0);
  check("toBubbleRow strips the local extras clock", !("extras_updated_at" in row));
  check("toBubbleRow keeps custom day goals and history", row.target_days === 120 && row.weekly_frequency === 3 && Array.isArray(row.tracking_history));
}

// Monthly cadence ("מעקב חודשי"): calendar months, local time. TODAY = Thu 2026-11-26.
{
  check("month boundaries", monthStart("2026-11-30") === "2026-11-01" && monthEnd("2026-11-01") === "2026-11-30" && monthStart("2026-12-01") === "2026-12-01");
  check("February / leap-year month end", monthEnd("2028-02-10") === "2028-02-29" && monthEnd("2026-02-10") === "2026-02-28");
  check("addMonths crosses the year", addMonths("2026-01-15", -1) === "2025-12-01" && addMonths(TODAY, -1) === "2026-10-01");
  check("monthly target outside 1–4 is ignored", normalizeMonthlyTarget(0) === null && normalizeMonthlyTarget(5) === null && normalizeMonthlyTarget("1") === null && normalizeMonthlyTarget(2) === 2);
  check(
    "month tiers: 0/1 stone, 1/2 amber, 1/1 emerald, 2/1 teal",
    monthTier(0, 1) === "zero" && monthTier(1, 2) === "two" && monthTier(1, 3) === "two" && monthTier(1, 1) === "met" && monthTier(2, 1) === "exceeded",
  );

  const base = { monthly_target: 1, created_at: "2026-09-01T08:00:00.000Z" };
  const met = monthlyScorecard({ ...base, tracking_history: ["2026-11-03", "2026-10-31", "2026-11-27"] }, TODAY);
  check("no monthly target → no month scorecard", monthlyScorecard({ tracking_history: ["2026-11-03"] }, TODAY) === null);
  check("exactly two months: this month, last month", met?.months.length === 2 && met.months[0]?.start === "2026-11-01" && met.months[1]?.start === "2026-10-01");
  check("1/1 this month is emerald (future days ignored)", met?.months[0]?.count === 1 && met.months[0].tier === "met");
  check("Oct 31 lands in last month", met?.months[1]?.count === 1 && met.months[1].closed && met.months[1].applicable);
  check("Hebrew month names", met?.months[0]?.name === "נובמבר" && met.months[1]?.name === "אוקטובר");

  const missed = monthlyScorecard({ ...base, tracking_history: [] }, TODAY);
  check("0/1 last month is stone and counts as missed", missed?.months[1]?.tier === "zero" && missed.months[1].applicable);
  const over = monthlyScorecard({ ...base, tracking_history: ["2026-11-02", "2026-11-20"] }, TODAY);
  check("2/1 this month is teal", over?.months[0]?.count === 2 && over.months[0].tier === "exceeded");

  const fresh = monthlyScorecard({ monthly_target: 1, created_at: "2026-11-10T09:00:00.000Z", tracking_history: [] }, TODAY);
  check("grace: habit created this month does not miss last month", fresh?.months[1]?.applicable === false && fresh.months[0]?.applicable === true);
  const backfilled = monthlyScorecard({ monthly_target: 1, created_at: "2026-11-10T09:00:00.000Z", tracking_history: ["2026-10-20"] }, TODAY);
  check("grace: older history makes last month applicable", backfilled?.months[1]?.applicable === true && backfilled.months[1].tier === "met");

  const adherence = monthlyAdherence([missed, met, fresh, null]);
  check("monthly adherence counts closed, applicable months only", adherence.hit === 1 && adherence.total === 2);

  check("monthly streak: Oct + Nov on target = 2", monthlyStreak(["2026-10-05", "2026-11-03"], 1, TODAY) === 2);
  check("monthly streak: gap month breaks it", monthlyStreak(["2026-09-05", "2026-11-03"], 1, TODAY) === 1);
  check("monthly streak: open month still reachable keeps last month", monthlyStreak(["2026-10-05"], 1, TODAY) === 1);
}

// Weekly ↔ monthly are mutually exclusive.
{
  const monthly = monthlyTargetPatch();
  check("חודשי defaults to once a month and clears the weekly quota", monthly.monthly_target === 1 && monthly.weekly_target === null && monthly.weekly_frequency === 7);
  check("monthly patch clamps to 1–4", monthlyTargetPatch(9).monthly_target === 1 && monthlyTargetPatch(4).monthly_target === 4);
  const weekly = weeklyTargetPatch(3);
  check("שבועי clears the monthly target", weekly.monthly_target === null && weekly.weekly_target === 3);
  const daily = weeklyTargetPatch(null);
  check("כל יום clears both", daily.monthly_target === null && daily.weekly_target === null && daily.weekly_frequency === 7);
  const both = { weekly_target: 3, weekly_frequency: 3, monthly_target: 2 };
  check("monthly wins if both linger (no weekly scorecard)", effectiveWeeklyTarget(both) === null && weeklyScorecard(both, TODAY) === null && habitFrequency(both) === 7);
  check("cadence modes", habitCadence(both) === "monthly" && habitCadence({ weekly_target: 2 }) === "weekly" && habitCadence({}) === "daily" && habitCadence({ weekly_frequency: 4 }) === "weekly");
  check("effectiveMonthlyTarget reads extras only", effectiveMonthlyTarget({ monthly_target: 3 }) === 3 && effectiveMonthlyTarget({}) === null);
  const row = toBubbleRow({ id: "m1", title: "פילטר מזגן", monthly_target: 1, weekly_target: null, tracking_history: [] } as unknown as Bubble) as Record<string, unknown>;
  check("toBubbleRow strips monthly_target", !("monthly_target" in row) && row.title === "פילטר מזגן");
  check("monthly_target is a registered extras key", (BUBBLE_EXTRA_KEYS as readonly string[]).includes("monthly_target"));
}

// ---------- Every X days + cadence sections ----------
{
  // Sections: anything more than once a week stays with the daily habits.
  check("section: plain daily", getHabitCadenceSection({}) === "daily");
  check("section: legacy every-day column", getHabitCadenceSection({ weekly_frequency: 7 }) === "daily");
  for (const n of [2, 3, 4, 5, 6, 7]) check(`section: ${n}×/week stays daily`, getHabitCadenceSection({ weekly_target: n }) === "daily");
  check("section: legacy 3×/week column stays daily", getHabitCadenceSection({ weekly_frequency: 3 }) === "daily");
  check("section: once a week → weekly", getHabitCadenceSection({ weekly_target: 1 }) === "weekly");
  check("section: legacy once-a-week column → weekly", getHabitCadenceSection({ weekly_frequency: 1 }) === "weekly");
  for (const n of [1, 2, 3, 4]) check(`section: ${n}×/month → monthly`, getHabitCadenceSection({ monthly_target: n }) === "monthly");
  for (const n of [2, 3, 4, 5, 6]) check(`section: every ${n} days stays daily`, getHabitCadenceSection({ interval_days: n }) === "daily");
  for (const n of [7, 10, 14, 45, 90, 365]) check(`section: every ${n} days → interval`, getHabitCadenceSection({ interval_days: n }) === "interval");
  check("section: out-of-range interval ignored", getHabitCadenceSection({ interval_days: 1 }) === "daily" && getHabitCadenceSection({ interval_days: 400, weekly_target: 1 }) === "weekly");
  check("section: interval wins over lingering quotas", getHabitCadenceSection({ interval_days: 14, weekly_target: 1, monthly_target: 2 }) === "interval");

  // Normalization + mutual exclusivity.
  check("normalizeIntervalDays clamps 2–365", normalizeIntervalDays(14) === 14 && normalizeIntervalDays(1) === null && normalizeIntervalDays(366) === null && normalizeIntervalDays("7") === null && normalizeIntervalDays(6.6) === 7);
  const every = intervalDaysPatch(10);
  check("כל X ימים clears weekly + monthly", every.interval_days === 10 && every.weekly_target === null && every.monthly_target === null && every.weekly_frequency === 7);
  check("interval patch falls back to 14 when invalid", intervalDaysPatch(0).interval_days === 14);
  check("weekly patch clears the interval", weeklyTargetPatch(1).interval_days === null);
  check("monthly patch clears the interval", monthlyTargetPatch(2).interval_days === null);
  check("every day clears the interval", weeklyTargetPatch(null).interval_days === null);
  const lingering = { interval_days: 14, weekly_target: 3, weekly_frequency: 3, monthly_target: 2 };
  check("interval owns the habit (no weekly / monthly scorecards)", effectiveWeeklyTarget(lingering) === null && effectiveMonthlyTarget(lingering) === null && weeklyScorecard(lingering, TODAY) === null && monthlyScorecard(lingering, TODAY) === null);
  check("habitCadence: interval", habitCadence(lingering) === "interval" && effectiveIntervalDays(lingering) === 14);
  check("Hebrew interval labels", intervalLabel(2) === "כל 2 ימים" && intervalLabel(14) === "כל 14 יום" && intervalLabel(90) === "כל 90 יום");

  // Status from the last completion.
  const never = getIntervalStatus([], 14, "2026-12-14");
  check("status: never", never.state === "never" && never.lastDoneKey === null && never.label === "טרם בוצע · כל 14 יום");
  const today = getIntervalStatus(["2026-12-01", "2026-12-14"], 14, "2026-12-14");
  check("status: done today", today.state === "done" && today.daysSinceLast === 0 && today.label === "✓ בוצע היום");
  const done = getIntervalStatus(["2026-12-10"], 14, "2026-12-14");
  check("status: done, 10 days left", done.state === "done" && done.daysSinceLast === 4 && done.daysRemaining === 10 && done.label === "✓ עוד 10 ימים");
  const due = getIntervalStatus(["2026-11-30"], 14, "2026-12-14");
  check("status: due exactly on day X", due.state === "due" && due.daysRemaining === 0 && due.label === "היום בתור (כל 14 יום)");
  const overdue = getIntervalStatus(["2026-11-24", "2026-12-20"], 14, "2026-12-14");
  check("status: overdue (future days ignored)", overdue.state === "overdue" && overdue.lastDoneKey === "2026-11-24" && overdue.daysSinceLast === 20 && overdue.label === "עברו 20/14 ימים");
  check("status: across a month boundary", getIntervalStatus(["2026-11-29"], 3, "2026-12-01").daysSinceLast === 2);

  // Streak: check-ins at most X days apart.
  check("interval streak counts spaced check-ins", intervalStreak(["2026-11-01", "2026-11-12", "2026-11-25", "2026-12-08"], 14, "2026-12-14") === 4);
  check("interval streak breaks on a long gap", intervalStreak(["2026-10-01", "2026-11-25", "2026-12-08"], 14, "2026-12-14") === 2);
  check("interval streak is 0 once overdue", intervalStreak(["2026-11-20"], 14, "2026-12-14") === 0);

  // Wire format: extras key, stripped from bw_bubbles, merged per item by extras_updated_at.
  check("interval_days is a registered extras key", (BUBBLE_EXTRA_KEYS as readonly string[]).includes("interval_days"));
  const row = toBubbleRow({ id: "i1", title: "החלפת מצעים", interval_days: 14, tracking_history: ["2026-12-01"] } as unknown as Bubble) as Record<string, unknown>;
  check("toBubbleRow strips interval_days", !("interval_days" in row) && row.title === "החלפת מצעים" && Array.isArray(row.tracking_history));
  // Same rule as storage.mergeBubbleExtras: every registered extras key follows the newer clock.
  const mergeExtras = (a: Partial<Bubble>, b: Partial<Bubble>) => {
    const winner = (a.extras_updated_at ?? 0) >= (b.extras_updated_at ?? 0) ? a : b;
    const out: Record<string, unknown> = { ...a };
    for (const key of BUBBLE_EXTRA_KEYS) out[key] = winner[key];
    return out as Partial<Bubble>;
  };
  const phone = { id: "i1", interval_days: 14, weekly_target: null, monthly_target: null, extras_updated_at: 200 };
  const desktop = { id: "i1", interval_days: null, weekly_target: 1, monthly_target: null, extras_updated_at: 100 };
  const merged1 = mergeExtras(desktop, phone);
  const merged2 = mergeExtras(phone, desktop);
  check("newer interval edit wins the merge either way", merged1.interval_days === 14 && merged1.weekly_target === null && merged2.interval_days === 14 && merged2.weekly_target === null);
}

// Estimated weekly time: minutes × times per day × days per week.
{
  const item = (patch: Partial<Bubble>) => ({ weekly_frequency: 7, habit_duration_min: 2, ...patch }) as Bubble;
  check("3 times a day × 2 min, daily = 42 min a week", estimateWeeklyMinutes(item({}), 3) === 42);
  check("3 times a day × 2 min, 5 days a week = 30", estimateWeeklyMinutes(item({ weekly_target: 5 }), 3) === 30);
  check("once a day × 20 min, 3 a week = 60", estimateWeeklyMinutes(item({ habit_duration_min: 20, weekly_target: 3 }), 1) === 60);
  check("every 14 days × 30 min = 15", estimateWeeklyMinutes(item({ habit_duration_min: 30, interval_days: 14 }), 1) === 15);
  check("monthly × 52 min = 12", estimateWeeklyMinutes(item({ habit_duration_min: 52, monthly_target: 1 }), 1) === 12);
  check("no duration = 0", estimateWeeklyMinutes(item({ habit_duration_min: null }), 3) === 0);
}

if (failures) {
  console.error(`verify-weekly: ${failures} check(s) failed`);
  process.exit(1);
}
console.log("verify-weekly: all checks passed");
