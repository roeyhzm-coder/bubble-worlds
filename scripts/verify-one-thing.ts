// Build-time checks for "🎯 הדבר האחד" (run by `npm run build` before bundling).
// Node strips the types; oneThing.ts has no runtime imports.
import {
  BUCKET_INTERVAL,
  DAY_MS,
  asOneThing,
  completeSetup,
  confirmLadder,
  computeStaggeredSchedule,
  createDefaultOneThingState,
  getDueQueue,
  hasOneThingAlert,
  isWorldFilled,
  ladderAgeDays,
  ladderOf,
  markPurposeReviewed,
  markWorldReviewed,
  mergeOneThingState,
  orderedWorldIds,
  patchLadder,
  patchPurpose,
  patchWorld,
  purposeOf,
  restagger,
  withCategories,
} from "../src/lib/oneThing.ts";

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
check("new state has no weekly focus", fresh.weeklyFocus === undefined);
check("new worlds have no small step", Object.values(fresh.worlds).every((w) => w.smallFocus === undefined));
check("personal default 60d", ["cat-health", "cat-mind", "cat-relationships", "cat-experiences"].every((id) => fresh.worlds[id].bucket === "personal" && fresh.worlds[id].intervalDays === 60));
check("professional default 90d", ["cat-career", "cat-finance"].every((id) => fresh.worlds[id].bucket === "professional" && fresh.worlds[id].intervalDays === 90));
check("user-added world gets an entry", Boolean(withCategories(fresh, [...categories, { id: "cat-new", order_index: 9 }]).worlds["cat-new"]));

// ---------- filled ----------
check("filled by big picture", isWorldFilled(patchWorld(fresh, "cat-health", { bigPicture: "x" }, NOW).worlds["cat-health"]));
check("filled by active domino", isWorldFilled(patchWorld(fresh, "cat-health", { activeOneThing: "x" }, NOW).worlds["cat-health"]));
check("legacy small step alone does not count", !isWorldFilled({ ...fresh.worlds["cat-health"], smallFocus: "x" }));

// ---------- stagger ----------
const staggered = computeStaggeredSchedule(NOW, fresh.worlds, order);
const offsets = Object.fromEntries(order.map((id) => [id, day(staggered[id].nextReviewAt ?? 0)]));
check("personal 15/30/45/60", [offsets["cat-health"], offsets["cat-mind"], offsets["cat-relationships"], offsets["cat-experiences"]].join() === "15,30,45,60", JSON.stringify(offsets));
check("professional 22/67", [offsets["cat-career"], offsets["cat-finance"]].join() === "22,67", JSON.stringify(offsets));
check("no same-day collisions", new Set(Object.values(offsets)).size === 6);
const allPersonal = Object.fromEntries(order.map((id) => [id, { ...fresh.worlds[id], bucket: "personal" as const, intervalDays: 60 }]));
const crowded = computeStaggeredSchedule(NOW, allPersonal, order);
check("no collisions even with 6 worlds in one bucket", new Set(order.map((id) => day(crowded[id].nextReviewAt ?? 0))).size === 6);
const setUp = completeSetup(fresh, order, NOW);
check("setup stamps setupCompletedAt", setUp.setupCompletedAt === NOW);
check("setup staggers", setUp.worlds["cat-health"].nextReviewAt === NOW + 15 * DAY_MS);
const re = restagger(markWorldReviewed(setUp, "cat-health", NOW + DAY_MS), order, NOW + 10 * DAY_MS);
check("restagger re-spreads from the new day", re.worlds["cat-health"].nextReviewAt === NOW + 25 * DAY_MS && re.setupCompletedAt === NOW);

// ---------- mark reviewed ----------
const reviewAt = NOW + 15 * DAY_MS;
const reviewed = markWorldReviewed(setUp, "cat-health", reviewAt);
check("review advances by intervalDays (60)", reviewed.worlds["cat-health"].nextReviewAt === reviewAt + 60 * DAY_MS);
check("review stamps lastReviewedAt + updatedAt", reviewed.worlds["cat-health"].lastReviewedAt === reviewAt && reviewed.worlds["cat-health"].updatedAt === reviewAt);
const reviewedPro = markWorldReviewed(setUp, "cat-career", reviewAt);
check("review advances by intervalDays (90)", reviewedPro.worlds["cat-career"].nextReviewAt === reviewAt + 90 * DAY_MS);
check(
  "review leaves the other 5 worlds untouched",
  order.filter((id) => id !== "cat-health").every((id) => reviewed.worlds[id] === setUp.worlds[id]),
);
const custom = markWorldReviewed(patchWorld(setUp, "cat-mind", { intervalDays: 45 }, NOW), "cat-mind", reviewAt);
check("custom cadence honoured", custom.worlds["cat-mind"].nextReviewAt === reviewAt + 45 * DAY_MS);

// ---------- bucket switch ----------
const toPro = patchWorld(setUp, "cat-health", { bucket: "professional" }, NOW + 1);
check("bucket switch moves a default cadence to the new bucket", toPro.worlds["cat-health"].intervalDays === BUCKET_INTERVAL.professional);
const customized = patchWorld(patchWorld(setUp, "cat-health", { intervalDays: 30 }, NOW), "cat-health", { bucket: "professional" }, NOW + 1);
check("bucket switch keeps a customized cadence", customized.worlds["cat-health"].intervalDays === 30);
check("patch stamps only that world", toPro.worlds["cat-health"].updatedAt === NOW + 1 && toPro.worlds["cat-mind"] === setUp.worlds["cat-mind"]);

// ---------- merge ----------
const base = setUp;
const phone = patchWorld(base, "cat-health", { bigPicture: "phone big picture" }, NOW + 1000);
const desktop = patchWorld(base, "cat-career", { activeOneThing: "desktop domino" }, NOW + 2000);
const m1 = mergeOneThingState(phone, desktop);
const m2 = mergeOneThingState(desktop, phone);
check("merge keeps phone's bigPicture", m1?.worlds["cat-health"].bigPicture === "phone big picture" && m2?.worlds["cat-health"].bigPicture === "phone big picture");
check("merge keeps desktop's activeOneThing", m1?.worlds["cat-career"].activeOneThing === "desktop domino" && m2?.worlds["cat-career"].activeOneThing === "desktop domino");
const older = patchWorld(base, "cat-health", { bigPicture: "older" }, NOW + 500);
check("merge: older edit loses either side", mergeOneThingState(older, phone)?.worlds["cat-health"].bigPicture === "phone big picture" && mergeOneThingState(phone, older)?.worlds["cat-health"].bigPicture === "phone big picture");
check("merge: setupCompletedAt newest non-null", mergeOneThingState({ ...base, setupCompletedAt: null }, { ...base, setupCompletedAt: NOW + 5 })?.setupCompletedAt === NOW + 5);
check("merge: union of world keys", Boolean(mergeOneThingState(fresh, withCategories(fresh, [...categories, { id: "cat-x", order_index: 7 }]))?.worlds["cat-x"]));
check("merge: missing side keeps the other", mergeOneThingState(undefined, base) === base && mergeOneThingState(base, undefined) === base);
check("merge: no weekly focus invented", mergeOneThingState(phone, desktop)?.weeklyFocus === undefined);

// ---------- legacy payloads (weeklyFocus / smallFocus) ----------
const legacyRaw = {
  weeklyFocus: { text: "old weekly", sourceCategoryId: "cat-mind", lastPlannedAt: NOW - 30 * DAY_MS, weeklyIntervalDays: 7, updatedAt: NOW - 10 },
  setupCompletedAt: NOW - DAY_MS,
  worlds: {
    "cat-health": { categoryId: "cat-health", bucket: "personal", bigPicture: "legacy big", activeOneThing: "legacy one", smallFocus: "legacy step", intervalDays: 60, nextReviewAt: NOW + 5 * DAY_MS, updatedAt: NOW - 10 },
    "cat-mind": { smallFocus: 3 },
    bad: "nope",
  },
};
const legacy = asOneThing(JSON.stringify(legacyRaw));
check("legacy parses", Boolean(legacy));
check("legacy weeklyFocus preserved", legacy?.weeklyFocus?.text === "old weekly" && legacy?.weeklyFocus?.updatedAt === NOW - 10);
check("legacy smallFocus preserved", legacy?.worlds["cat-health"].smallFocus === "legacy step" && legacy?.worlds["cat-health"].bigPicture === "legacy big");
check("legacy bad fields tolerated per world", Boolean(legacy?.worlds["cat-mind"]) && legacy?.worlds["cat-mind"].smallFocus === undefined && !legacy?.worlds.bad);
check("legacy round-trip stable", JSON.stringify(asOneThing(JSON.stringify(legacy))) === JSON.stringify(legacy));
if (legacy) {
  const edited = patchWorld(legacy, "cat-health", { bigPicture: "new big" }, NOW);
  const mergedLegacy = mergeOneThingState(edited, legacy);
  check("legacy merge: new edit wins, legacy fields kept", mergedLegacy?.worlds["cat-health"].bigPicture === "new big" && mergedLegacy?.worlds["cat-health"].smallFocus === "legacy step");
  check("legacy merge: weeklyFocus carried from either side", mergeOneThingState(fresh, legacy)?.weeklyFocus?.text === "old weekly" && mergeOneThingState(legacy, fresh)?.weeklyFocus?.text === "old weekly");
  check("legacy payload: empty purpose and ladder defaults", purposeOf(legacy).direction === "" && ladderOf(legacy).today === "" && legacy.purposeCard === undefined);
}
check("parse garbage = unset", asOneThing("{oops") === undefined && asOneThing(42) === undefined);

// ---------- due queue & alert ----------
const q0 = getDueQueue(undefined, categories, NOW);
check("fresh: setup pending", !q0.setupDone && q0.filledCount === 0 && q0.worldCount === 6);
check("alert while setup is pending", hasOneThingAlert(undefined, categories, NOW));
check("alert while setup is pending (filled worlds)", hasOneThingAlert(patchWorld(fresh, "cat-health", { bigPicture: "x" }, NOW), categories, NOW));
const filled = order.reduce((s, id) => patchWorld(s, id, { bigPicture: "x" }, NOW), setUp);
/** Everything up to date, with the ladder confirmed at `at`. */
const ready = (at: number) => confirmLadder(filled, at);
check("no alert when everything is up to date", !hasOneThingAlert(ready(NOW), categories, NOW));
check("alert while fewer than 6 worlds are filled", hasOneThingAlert(confirmLadder(setUp, NOW), categories, NOW));
check("alert when the ladder was never updated", hasOneThingAlert(filled, categories, NOW));
check("ladder alert exactly after 7 days", !hasOneThingAlert(ready(NOW), categories, NOW + 6 * DAY_MS) && hasOneThingAlert(ready(NOW), categories, NOW + 7 * DAY_MS));
check("confirming the ladder clears the alert", !hasOneThingAlert(ready(NOW + 7 * DAY_MS), categories, NOW + 7 * DAY_MS));
const purposed = patchPurpose(ready(NOW), { direction: "כיוון" }, NOW);
check("first purpose edit schedules +90 days", day(purposeOf(purposed).nextReviewDate ?? 0) === 90);
// Keep every world and the ladder current at day 90, so only the purpose review can alert.
const at90 = NOW + 90 * DAY_MS;
const current = confirmLadder(order.reduce((s, id) => markWorldReviewed(s, id, at90 - DAY_MS), purposed), at90 - DAY_MS);
check("purpose alert on day 90, not on day 89", hasOneThingAlert(current, categories, at90) && !hasOneThingAlert(current, categories, at90 - DAY_MS));
const reviewedPurpose = markPurposeReviewed(current, at90);
check("purpose review clears it and sets the next one", !hasOneThingAlert(reviewedPurpose, categories, at90) && purposeOf(reviewedPurpose).lastReviewedAt === at90);

// ---------- ladder: one value for both screens, merged per level ----------
const ladderPhone = patchLadder(filled, { today: "מהטלפון" }, NOW + 1000);
const ladderDesktop = patchLadder(filled, { week: "מהמחשב" }, NOW + 2000);
for (const merged of [mergeOneThingState(ladderPhone, ladderDesktop), mergeOneThingState(ladderDesktop, ladderPhone)]) {
  const l = ladderOf(merged);
  check("ladder edits on two devices both survive", l.today === "מהטלפון" && l.week === "מהמחשב" && l.lastUpdatedAt === NOW + 2000);
}
const full = patchLadder(purposed, { year: "א", month: "ב", week: "ג", today: "ד" }, NOW);
const parts = (s: typeof full | undefined) => JSON.stringify([s?.purposeCard, s?.priorityLadder]);
check("purpose and ladder round-trip through JSON", parts(asOneThing(JSON.stringify(full))) === parts(full));
check("older cloud copy never drops purpose or ladder", parts(mergeOneThingState(full, filled)) === parts(full) && parts(mergeOneThingState(filled, full)) === parts(full));
check("ladder age counts calendar days", ladderAgeDays(ladderOf(full), NOW + 3 * DAY_MS) === 3 && ladderAgeDays(ladderOf(undefined), NOW) === null);
const q1 = getDueQueue(setUp, categories, NOW + 6 * DAY_MS);
check("caught up: next upcoming is health, 9 days left", q1.dueWorlds.length === 0 && q1.nextUpcomingWorld?.categoryId === "cat-health" && q1.nextUpcomingWorld.daysLeft === 9, JSON.stringify(q1.nextUpcomingWorld));
const dueDay = NOW + 15 * DAY_MS;
check("world alert from the morning of the review day", hasOneThingAlert(ready(dueDay - DAY_MS), categories, dueDay - 5 * 3_600_000) && !hasOneThingAlert(ready(dueDay - DAY_MS), categories, dueDay - DAY_MS));
const later = NOW + 40 * DAY_MS;
const q3 = getDueQueue(setUp, categories, later);
check("40d: health, career, mind due", q3.dueWorlds.map((w) => w.categoryId).join() === "cat-health,cat-career,cat-mind", q3.dueWorlds.map((w) => w.categoryId).join());
check("most overdue first (health 25d)", q3.dueWorlds[0].overdueDays === 25);
check("nothing upcoming reported while a world is due", q3.nextUpcomingWorld === null);
const afterReview = markWorldReviewed(markWorldReviewed(markWorldReviewed(ready(later), "cat-health", later), "cat-career", later), "cat-mind", later);
check("reviewing the due worlds clears the alert", !hasOneThingAlert(afterReview, categories, later));
check("deleted category is ignored by the queue", getDueQueue(setUp, categories.filter((c) => c.id !== "cat-health"), later).dueWorlds[0]?.categoryId === "cat-career");

if (failures) {
  console.error(`verify-one-thing: ${failures} check(s) failed`);
  process.exit(1);
}
console.log("verify-one-thing: all checks passed");
