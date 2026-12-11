// Build-time checks for "🎯 הדבר האחד" (run by `npm run build` before bundling).
// Node strips the types; only oneThing.ts and daily.ts are loaded (no other runtime imports).
import {
  DAY_MS,
  addTextToDailyDate,
  asOneThing,
  completeSetup,
  computeStaggeredSchedule,
  createDefaultOneThingState,
  getDueQueue,
  hasOneThingAlert,
  markWeeklyPlanned,
  markWorldReviewed,
  mergeOneThingState,
  orderedWorldIds,
  patchWeekly,
  patchWorld,
  weeklyFromWorld,
  withCategories,
} from "../src/lib/oneThing.ts";
import { DAILY_SLOT_COUNT, dateTasks, emptyDailyTask } from "../src/lib/daily.ts";
import type { DailyTask } from "../src/types.ts";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) return;
  failures += 1;
  console.error(`✗ ${name}${detail ? ` — ${detail}` : ""}`);
}

// Map order is deliberately shuffled: the foundation order must come from the ids, not the input.
const categories = [
  { id: "cat-finance", order_index: 3 },
  { id: "cat-health", order_index: 0 },
  { id: "cat-career", order_index: 2 },
  { id: "cat-mind", order_index: 1 },
  { id: "cat-experiences", order_index: 5 },
  { id: "cat-relationships", order_index: 4 },
];
const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const day = (ms: number) => Math.round((ms - NOW) / DAY_MS);

// ---------- defaults ----------
const order = orderedWorldIds(categories);
check(
  "foundation order",
  order.join(",") === "cat-health,cat-mind,cat-relationships,cat-experiences,cat-career,cat-finance",
  order.join(","),
);
const fresh = createDefaultOneThingState(categories);
check("6 default worlds", Object.keys(fresh.worlds).length === 6);
check("personal default 60d", ["cat-health", "cat-mind", "cat-relationships", "cat-experiences"].every((id) => fresh.worlds[id].bucket === "personal" && fresh.worlds[id].intervalDays === 60));
check("professional default 90d", ["cat-career", "cat-finance"].every((id) => fresh.worlds[id].bucket === "professional" && fresh.worlds[id].intervalDays === 90));
check("user-added world gets an entry", Boolean(withCategories(fresh, [...categories, { id: "cat-new", order_index: 9 }]).worlds["cat-new"]));

// ---------- stagger ----------
const staggered = computeStaggeredSchedule(NOW, fresh.worlds, order);
const offsets = Object.fromEntries(order.map((id) => [id, day(staggered[id].nextReviewAt ?? 0)]));
check("personal 15/30/45/60", [offsets["cat-health"], offsets["cat-mind"], offsets["cat-relationships"], offsets["cat-experiences"]].join() === "15,30,45,60", JSON.stringify(offsets));
check("professional 22/67", [offsets["cat-career"], offsets["cat-finance"]].join() === "22,67", JSON.stringify(offsets));
check("personal 15 days apart", offsets["cat-mind"] - offsets["cat-health"] === 15 && offsets["cat-experiences"] - offsets["cat-relationships"] === 15);
check("professional 45 days apart", offsets["cat-finance"] - offsets["cat-career"] === 45);
check("no same-day collisions", new Set(Object.values(offsets)).size === 6);
const setUp = completeSetup(fresh, order, NOW);
check("setup stamps setupCompletedAt", setUp.setupCompletedAt === NOW);
check("setup staggers", setUp.worlds["cat-health"].nextReviewAt === NOW + 15 * DAY_MS);

// ---------- mark reviewed ----------
const reviewAt = NOW + 15 * DAY_MS;
const reviewed = markWorldReviewed(setUp, "cat-health", reviewAt);
check("review advances by intervalDays (60)", reviewed.worlds["cat-health"].nextReviewAt === reviewAt + 60 * DAY_MS);
check("review stamps lastReviewedAt", reviewed.worlds["cat-health"].lastReviewedAt === reviewAt);
const reviewedPro = markWorldReviewed(setUp, "cat-career", reviewAt);
check("review advances by intervalDays (90)", reviewedPro.worlds["cat-career"].nextReviewAt === reviewAt + 90 * DAY_MS);
check(
  "review leaves the other 5 worlds untouched",
  order.filter((id) => id !== "cat-health").every((id) => reviewed.worlds[id] === setUp.worlds[id]),
);
const custom = markWorldReviewed(patchWorld(setUp, "cat-mind", { intervalDays: 45 }, NOW), "cat-mind", reviewAt);
check("custom cadence honoured", custom.worlds["cat-mind"].nextReviewAt === reviewAt + 45 * DAY_MS);

// ---------- merge ----------
const base = setUp;
const phone = patchWorld(base, "cat-health", { smallFocus: "phone edit" }, NOW + 1000);
const desktop = patchWorld(patchWeekly(base, { text: "desktop weekly" }, NOW + 2000), "cat-career", { bigPicture: "desktop edit" }, NOW + 2000);
const m1 = mergeOneThingState(phone, desktop);
const m2 = mergeOneThingState(desktop, phone);
check("merge keeps phone's health edit", m1?.worlds["cat-health"].smallFocus === "phone edit" && m2?.worlds["cat-health"].smallFocus === "phone edit");
check("merge keeps desktop's career edit", m1?.worlds["cat-career"].bigPicture === "desktop edit" && m2?.worlds["cat-career"].bigPicture === "desktop edit");
check("merge weeklyFocus newest wins", m1?.weeklyFocus.text === "desktop weekly" && m2?.weeklyFocus.text === "desktop weekly");
const older = patchWorld(base, "cat-health", { smallFocus: "older" }, NOW + 500);
check("merge: older edit loses either side", mergeOneThingState(older, phone)?.worlds["cat-health"].smallFocus === "phone edit" && mergeOneThingState(phone, older)?.worlds["cat-health"].smallFocus === "phone edit");
check("merge: setupCompletedAt newest non-null", mergeOneThingState({ ...base, setupCompletedAt: null }, { ...base, setupCompletedAt: NOW + 5 })?.setupCompletedAt === NOW + 5);
check("merge: union of world keys", Boolean(mergeOneThingState(fresh, withCategories(fresh, [...categories, { id: "cat-x", order_index: 7 }]))?.worlds["cat-x"]));
check("merge: missing side keeps the other", mergeOneThingState(undefined, base) === base && mergeOneThingState(base, undefined) === base);

// ---------- parse ----------
const roundTrip = asOneThing(JSON.stringify(m1));
check("parse round-trip", JSON.stringify(roundTrip) === JSON.stringify(m1));
check("parse garbage = unset", asOneThing("{oops") === undefined && asOneThing(42) === undefined);
const partial = asOneThing({ weeklyFocus: { text: "x" }, worlds: { "cat-health": { smallFocus: 3 }, bad: "nope" } });
check("parse tolerant per world", partial?.worlds["cat-health"].smallFocus === "" && !partial?.worlds.bad && partial?.weeklyFocus.weeklyIntervalDays === 7);

// ---------- due queue ----------
const q0 = getDueQueue(undefined, categories, NOW);
check("never planned = weekly due", q0.isWeeklyDue && !q0.setupDone && q0.filledCount === 0 && q0.worldCount === 6);
check("alert before anything is planned", hasOneThingAlert(undefined, categories, NOW));
const planned = markWeeklyPlanned(setUp, NOW);
const q1 = getDueQueue(planned, categories, NOW + 6 * DAY_MS);
check("6 days after planning: not due, 1 day left", !q1.isWeeklyDue && q1.weeklyDaysLeft === 1, JSON.stringify(q1));
const q2 = getDueQueue(planned, categories, NOW + 7 * DAY_MS);
check("7 days after planning: weekly due", q2.isWeeklyDue);
check("caught up: next upcoming is health, 9 days left", q1.dueWorlds.length === 0 && q1.nextUpcomingWorld?.categoryId === "cat-health" && q1.nextUpcomingWorld.daysLeft === 9, JSON.stringify(q1.nextUpcomingWorld));
check("no alert when caught up", !hasOneThingAlert(planned, categories, NOW + 6 * DAY_MS));
const later = NOW + 40 * DAY_MS;
const q3 = getDueQueue(markWeeklyPlanned(setUp, later), categories, later);
check("40d: health, career, mind due", q3.dueWorlds.map((w) => w.categoryId).join() === "cat-health,cat-career,cat-mind", q3.dueWorlds.map((w) => w.categoryId).join());
check("most overdue first (health 25d)", q3.dueWorlds[0].overdueDays === 25);
check("nothing upcoming reported while a world is due", q3.nextUpcomingWorld === null);
check("alert when a world is due", hasOneThingAlert(markWeeklyPlanned(setUp, later), categories, later));
check("deleted category is ignored by the queue", getDueQueue(setUp, categories.filter((c) => c.id !== "cat-health"), later).dueWorlds[0]?.categoryId === "cat-career");

// ---------- weekly from world ----------
const fromWorld = weeklyFromWorld(patchWorld(setUp, "cat-mind", { smallFocus: "  לקרוא 10 דקות  " }, NOW), "cat-mind", NOW + 1);
check("weekly from world copies small step + source", fromWorld.weeklyFocus.text === "לקרוא 10 דקות" && fromWorld.weeklyFocus.sourceCategoryId === "cat-mind" && fromWorld.weeklyFocus.updatedAt === NOW + 1);
check("weekly from empty small step is a no-op", weeklyFromWorld(setUp, "cat-mind", NOW) === setUp);

// ---------- send to daily (6-slot limit) ----------
const DATE = "2026-12-11";
const slots = (filled: number): DailyTask[] =>
  Array.from({ length: DAILY_SLOT_COUNT }, (_, i) => ({
    ...emptyDailyTask(DATE, i),
    id: `t${i}`,
    ...(i < filled ? { text: `task ${i}` } : {}),
  }));
const sent = addTextToDailyDate(slots(2), DATE, "  הדבר האחד  ", { important: true, now: NOW, taskId: "focus" });
check("send fills the first empty slot", sent.ok && dateTasks(sent.dailyTasks, DATE).find((t) => t.id === "focus")?.order_index === 2);
check("send keeps 6 rows", sent.ok && dateTasks(sent.dailyTasks, DATE).length === DAILY_SLOT_COUNT);
check("send marks important + trims", sent.ok && sent.dailyTasks.some((t) => t.id === "focus" && t.is_important === true && t.text === "הדבר האחד"));
const full = addTextToDailyDate(slots(6), DATE, "x", { now: NOW });
check("full day refuses (6-slot limit)", !full.ok && full.reason === "full");
check("empty text refused", (() => { const r = addTextToDailyDate(slots(0), DATE, "   "); return !r.ok && r.reason === "empty"; })());
if (sent.ok) {
  const again = addTextToDailyDate(sent.dailyTasks, DATE, "הדבר האחד", { now: NOW });
  check("same open task not added twice", !again.ok && again.reason === "duplicate");
}
const emptyDay = addTextToDailyDate([], DATE, "focus", { now: NOW, taskId: "solo" });
check("unpadded day: becomes slot #1", emptyDay.ok && emptyDay.dailyTasks.length === 1 && emptyDay.dailyTasks[0].order_index === 0);

if (failures) {
  console.error(`verify-one-thing: ${failures} check(s) failed`);
  process.exit(1);
}
console.log("verify-one-thing: all checks passed");
