// Build-time checks for tracking categories (triangle_types): built-in weekly / monthly seeding,
// cross-device merge without duplicates, tombstones, and the cadence patch on assignment.
// Node strips the types; triangles.ts has no runtime imports.
import {
  BUILT_IN_TRACKING_TYPES,
  DEFAULT_TRIANGLE_TYPES,
  TRI_MONTHLY,
  TRI_TRACK,
  TRI_WEEKLY,
  asTriangleTypes,
  deleteFallbackType,
  distinctTypeColor,
  ensureBuiltInTrackingTypes,
  habitCadencePatch,
  mergeTriangleTypeLists,
  mergeTriangleTypes,
  trianglePatch,
  uniqueTypeName,
} from "../src/lib/triangles.ts";
import type { TriangleType } from "../src/types.ts";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) return;
  failures += 1;
  console.error(`✗ ${name}${detail ? ` — ${detail}` : ""}`);
}

const ids = (list: readonly TriangleType[]) => list.map((type) => type.id);
const unique = (list: readonly TriangleType[]) => new Set(ids(list)).size === list.length;
const count = (list: readonly TriangleType[], id: string) => list.filter((type) => type.id === id).length;

// ---------- ensureBuiltInTrackingTypes ----------
const base = [...DEFAULT_TRIANGLE_TYPES];
const seeded = ensureBuiltInTrackingTypes(base);
check("seeds weekly + monthly once", count(seeded, TRI_WEEKLY) === 1 && count(seeded, TRI_MONTHLY) === 1);
check("seeded cadences", seeded.find((t) => t.id === TRI_WEEKLY)?.cadence === "weekly" && seeded.find((t) => t.id === TRI_MONTHLY)?.cadence === "monthly");
check("built-ins pinned against legacy auto-upgrades", BUILT_IN_TRACKING_TYPES.every((t) => t.counter_migrated === true && t.template === "tracking"));
const twice = ensureBuiltInTrackingTypes(ensureBuiltInTrackingTypes(seeded));
check("idempotent on repeated calls", twice.length === seeded.length && unique(twice));
const tombstoned = ensureBuiltInTrackingTypes(base, [TRI_WEEKLY]);
check("tombstoned weekly is not re-seeded", count(tombstoned, TRI_WEEKLY) === 0 && count(tombstoned, TRI_MONTHLY) === 1);
const byName = ensureBuiltInTrackingTypes([...base, { id: "tri-user", name: "  מעקב שבועי ", color: "#000", template: "tracking", order_index: 9 }]);
check("same-name custom type blocks the seed", count(byName, TRI_WEEKLY) === 0 && count(byName, TRI_MONTHLY) === 1);
const renamed = ensureBuiltInTrackingTypes([...base, { ...BUILT_IN_TRACKING_TYPES[0], name: "שבועי שלי" }]);
check("renamed built-in (same id) is not duplicated", count(renamed, TRI_WEEKLY) === 1);
const lostCadence = ensureBuiltInTrackingTypes([...base, { ...BUILT_IN_TRACKING_TYPES[0], cadence: undefined }]);
check("built-in cadence restored when an old client dropped it", lostCadence.find((t) => t.id === TRI_WEEKLY)?.cadence === "weekly");
const userDaily = ensureBuiltInTrackingTypes([...base, { ...BUILT_IN_TRACKING_TYPES[0], cadence: "daily" as const }]);
check("an explicit cadence choice on a built-in sticks", userDaily.find((t) => t.id === TRI_WEEKLY)?.cadence === "daily");

// ---------- normalize (mergeTriangleTypes / asTriangleTypes) ----------
const normalized = mergeTriangleTypes([]);
check("normalize adds defaults + built-ins", ids(DEFAULT_TRIANGLE_TYPES).every((id) => normalized.some((t) => t.id === id)) && count(normalized, TRI_WEEKLY) === 1);
const deletedDefault = mergeTriangleTypes(DEFAULT_TRIANGLE_TYPES, ["tri-action"]);
check("a deleted default stays deleted", count(deletedDefault, "tri-action") === 0);
const dupInput = mergeTriangleTypes([{ ...BUILT_IN_TRACKING_TYPES[0] }, { ...BUILT_IN_TRACKING_TYPES[0], name: "later copy" }]);
check("duplicate ids collapse to one", count(dupInput, TRI_WEEKLY) === 1 && unique(dupInput));
const parsed = asTriangleTypes([{ id: "tri-x", name: "x", color: "#123456", template: "tracking", cadence: "monthly", updated_at: 5, order_index: 8 }, { id: "tri-y", name: "y", cadence: "yearly" }]);
check("parse keeps cadence + updated_at", parsed.find((t) => t.id === "tri-x")?.cadence === "monthly" && parsed.find((t) => t.id === "tri-x")?.updated_at === 5);
check("parse drops an unknown cadence", parsed.find((t) => t.id === "tri-y")?.cadence === undefined);
check("parse honours tombstones", count(asTriangleTypes(seeded, [TRI_MONTHLY]), TRI_MONTHLY) === 0);
check("parse of garbage = defaults + built-ins", count(asTriangleTypes("nope"), TRI_WEEKLY) === 1);

// ---------- cross-device merge ----------
const phone = mergeTriangleTypes([]);
const desktop = mergeTriangleTypes([]);
const both = mergeTriangleTypeLists(phone, desktop);
check("both devices seeding at once: zero duplicates", unique(both) && count(both, TRI_WEEKLY) === 1 && count(both, TRI_MONTHLY) === 1);
const custom: TriangleType = { id: "tri-custom", name: "ריצה", color: "#22c55e", template: "tracking", cadence: "weekly", order_index: 9, counter_migrated: true, updated_at: 100 };
const withCustom = mergeTriangleTypeLists(phone, [...desktop, custom]);
check("a type added on the other device is kept", withCustom.some((t) => t.id === "tri-custom" && t.cadence === "weekly"));
const newer = { ...custom, name: "ריצה ארוכה", updated_at: 200 };
check("newer edit wins either way", mergeTriangleTypeLists([custom], [newer]).find((t) => t.id === "tri-custom")?.name === "ריצה ארוכה" && mergeTriangleTypeLists([newer], [custom]).find((t) => t.id === "tri-custom")?.name === "ריצה ארוכה");
check("tie keeps the preferred side", mergeTriangleTypeLists([custom], [{ ...custom, name: "remote" }], [], "remote").find((t) => t.id === "tri-custom")?.name === "remote" && mergeTriangleTypeLists([custom], [{ ...custom, name: "remote" }], [], "local").find((t) => t.id === "tri-custom")?.name === "ריצה");
const oldClient = { ...custom, cadence: undefined, updated_at: undefined, name: "ריצה" };
check("cadence survives an old client's write (no cadence field)", mergeTriangleTypeLists([custom], [oldClient], [], "remote").find((t) => t.id === "tri-custom")?.cadence === "weekly");
const afterDelete = mergeTriangleTypeLists([custom], [custom], ["tri-custom"]);
check("deleted type is not resurrected by the other device", count(afterDelete, "tri-custom") === 0);
check("merge result has unique ids", unique(mergeTriangleTypeLists([...phone, custom], [...desktop, newer, custom])));

// ---------- helpers ----------
check("unique new names", uniqueTypeName([{ name: "סוג מעקב חדש" }, { name: "סוג מעקב חדש 2" }]) === "סוג מעקב חדש 3" && uniqueTypeName([]) === "סוג מעקב חדש");
check("distinct color", distinctTypeColor([{ color: "#AAAAAA" }], ["#aaaaaa", "#bbbbbb"]) === "#bbbbbb");
check("delete fallback = daily habit tracker", deleteFallbackType(seeded.filter((t) => t.id !== TRI_WEEKLY))?.id === TRI_TRACK);

// ---------- cadence on assignment ----------
const weeklyType = BUILT_IN_TRACKING_TYPES[0];
const monthlyType = BUILT_IN_TRACKING_TYPES[1];
const history = ["2026-12-01", "2026-12-03"];
const fresh = { weekly_target: null, monthly_target: null, weekly_frequency: 7, tracking_history: history };
const toWeekly = habitCadencePatch(fresh, weeklyType);
check("weekly: default target 1, monthly cleared", toWeekly.weekly_target === 1 && toWeekly.monthly_target === null && toWeekly.weekly_frequency === 1);
check("weekly: existing target kept", habitCadencePatch({ ...fresh, weekly_target: 4 }, weeklyType).weekly_target === 4);
check("weekly: legacy 3x/week frequency kept", habitCadencePatch({ ...fresh, weekly_frequency: 3 }, weeklyType).weekly_target === 3);
check("weekly: clears an old monthly target", habitCadencePatch({ ...fresh, monthly_target: 2 }, weeklyType).monthly_target === null);
const toMonthly = habitCadencePatch({ ...fresh, weekly_target: 5 }, monthlyType);
check("monthly: default target 1, weekly cleared", toMonthly.monthly_target === 1 && toMonthly.weekly_target === null && toMonthly.weekly_frequency === 7);
check("monthly: existing target kept", habitCadencePatch({ ...fresh, monthly_target: 3 }, monthlyType).monthly_target === 3);
const toDaily = habitCadencePatch({ ...fresh, weekly_target: 5 }, DEFAULT_TRIANGLE_TYPES[0]);
check("daily category leaves quotas alone", Object.keys(toDaily).length === 0);
const assigned = { ...fresh, ...trianglePatch(weeklyType), ...habitCadencePatch(fresh, weeklyType) };
check("assignment never touches tracking history", assigned.tracking_history === history && assigned.triangle_id === TRI_WEEKLY);
check("patch has no history / id fields", !("tracking_history" in toWeekly) && !("id" in toWeekly) && !("tracking_history" in trianglePatch(weeklyType)));

if (failures) {
  console.error(`verify-tracking-types: ${failures} check(s) failed`);
  process.exit(1);
}
console.log("verify-tracking-types: all checks passed");
