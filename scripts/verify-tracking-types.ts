// Build-time checks for tracking categories (triangle_types) after frequency moved to the habit:
// no built-in weekly / monthly categories, safe retirement of the Dec 2026 ones (tri-weekly /
// tri-monthly), cross-device merge without duplicates, tombstones, and category changes that
// never touch a habit's frequency. Node strips the types; triangles.ts has no runtime imports.
import {
  DEFAULT_TRIANGLE_TYPES,
  RETIRED_CADENCE_TYPE_IDS,
  TRI_MONTHLY,
  TRI_TRACK,
  TRI_WEEKLY,
  asTriangleTypes,
  deleteFallbackType,
  distinctTypeColor,
  mergeTriangleTypeLists,
  mergeTriangleTypes,
  retireCadenceTypes,
  trianglePatch,
  uniqueTypeName,
} from "../src/lib/triangles.ts";
import type { Bubble, TriangleType } from "../src/types.ts";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (condition) return;
  failures += 1;
  console.error(`✗ ${name}${detail ? ` — ${detail}` : ""}`);
}

const ids = (list: readonly TriangleType[]) => list.map((type) => type.id);
const unique = (list: readonly TriangleType[]) => new Set(ids(list)).size === list.length;
const count = (list: readonly TriangleType[], id: string) => list.filter((type) => type.id === id).length;

// The Dec 2026 built-ins as an older client stored them (with the now-retired cadence field).
const legacyWeekly = { id: TRI_WEEKLY, name: "מעקב שבועי", color: "#8b5cf6", template: "tracking", cadence: "weekly", order_index: 5, counter_migrated: true, updated_at: 0 } as TriangleType;
const legacyMonthly = { id: TRI_MONTHLY, name: "מעקב חודשי", color: "#f59e0b", template: "tracking", cadence: "monthly", order_index: 6, counter_migrated: true, updated_at: 0 } as TriangleType;

// ---------- no more built-in cadence categories ----------
const normalized = mergeTriangleTypes([]);
check("normalize adds the defaults", ids(DEFAULT_TRIANGLE_TYPES).every((id) => normalized.some((t) => t.id === id)));
check("normalize never seeds tri-weekly / tri-monthly", count(normalized, TRI_WEEKLY) === 0 && count(normalized, TRI_MONTHLY) === 0);
const withLegacy = mergeTriangleTypes([...DEFAULT_TRIANGLE_TYPES, legacyWeekly, legacyMonthly]);
check("stored tri-weekly / tri-monthly are dropped", count(withLegacy, TRI_WEEKLY) === 0 && count(withLegacy, TRI_MONTHLY) === 0);
check("retired ids are the two Dec 2026 built-ins", RETIRED_CADENCE_TYPE_IDS.length === 2 && RETIRED_CADENCE_TYPE_IDS.includes(TRI_WEEKLY) && RETIRED_CADENCE_TYPE_IDS.includes(TRI_MONTHLY));
const userWeekly: TriangleType = { id: "tri-user", name: "מעקב שבועי", color: "#000000", template: "tracking", order_index: 9, counter_migrated: true };
check("a user's own category named 'מעקב שבועי' (other id) is kept", count(mergeTriangleTypes([userWeekly]), "tri-user") === 1);
const withCadence = mergeTriangleTypes([{ ...userWeekly, cadence: "weekly" } as TriangleType]);
check("a stored cadence field is stripped (frequency is per habit)", !("cadence" in (withCadence.find((t) => t.id === "tri-user") ?? {})));
const deletedDefault = mergeTriangleTypes(DEFAULT_TRIANGLE_TYPES, ["tri-action"]);
check("a deleted default stays deleted", count(deletedDefault, "tri-action") === 0);
const dupInput = mergeTriangleTypes([userWeekly, { ...userWeekly, name: "later copy" }]);
check("duplicate ids collapse to one (last wins)", count(dupInput, "tri-user") === 1 && unique(dupInput) && dupInput.find((t) => t.id === "tri-user")?.name === "later copy");
const parsed = asTriangleTypes([{ id: "tri-x", name: "x", color: "#123456", template: "tracking", cadence: "monthly", updated_at: 5, order_index: 8 }, legacyWeekly]);
check("parse keeps updated_at, drops cadence", parsed.find((t) => t.id === "tri-x")?.updated_at === 5 && !("cadence" in (parsed.find((t) => t.id === "tri-x") ?? {})));
check("parse drops a cloud copy of tri-weekly", count(parsed, TRI_WEEKLY) === 0);
check("parse of garbage = defaults only", unique(asTriangleTypes("nope")) && count(asTriangleTypes("nope"), TRI_WEEKLY) === 0);

// ---------- cross-device merge ----------
const phone = mergeTriangleTypes([]);
const desktop = mergeTriangleTypes([]);
const both = mergeTriangleTypeLists(phone, desktop);
check("two fresh devices: zero duplicates", unique(both) && both.length === DEFAULT_TRIANGLE_TYPES.length);
const oldClient = mergeTriangleTypeLists(phone, [...desktop, legacyWeekly, legacyMonthly], [], "remote");
check("an old client still sending tri-weekly / tri-monthly cannot resurrect them", count(oldClient, TRI_WEEKLY) === 0 && count(oldClient, TRI_MONTHLY) === 0 && unique(oldClient));
const custom: TriangleType = { id: "tri-custom", name: "מעקב בריאות", color: "#22c55e", template: "tracking", order_index: 9, counter_migrated: true, updated_at: 100 };
check("a category added on the other device is kept", mergeTriangleTypeLists(phone, [...desktop, custom]).some((t) => t.id === "tri-custom"));
const newer = { ...custom, name: "מעקב בריאות מוח", updated_at: 200 };
check("newer edit wins either way", mergeTriangleTypeLists([custom], [newer]).find((t) => t.id === "tri-custom")?.name === "מעקב בריאות מוח" && mergeTriangleTypeLists([newer], [custom]).find((t) => t.id === "tri-custom")?.name === "מעקב בריאות מוח");
check("tie keeps the preferred side", mergeTriangleTypeLists([custom], [{ ...custom, name: "remote" }], [], "remote").find((t) => t.id === "tri-custom")?.name === "remote" && mergeTriangleTypeLists([custom], [{ ...custom, name: "remote" }], [], "local").find((t) => t.id === "tri-custom")?.name === "מעקב בריאות");
check("deleted category is not resurrected by the other device", count(mergeTriangleTypeLists([custom], [custom], ["tri-custom"]), "tri-custom") === 0);
check("merge result has unique ids", unique(mergeTriangleTypeLists([...phone, custom], [...desktop, newer, custom, legacyWeekly])));

// ---------- retiring tri-weekly / tri-monthly on habits ----------
type Habit = Pick<Bubble, "id" | "title" | "notes" | "triangle_id" | "color" | "is_tracking" | "status" | "weekly_target" | "monthly_target" | "weekly_frequency" | "tracking_history" | "interval_days" | "extras_updated_at">;
const history = ["2026-12-01", "2026-12-08"];
const habit = (over: Partial<Habit>): Habit => ({
  id: "h",
  title: "ריצה",
  notes: "הערה",
  triangle_id: TRI_TRACK,
  color: "#2563EB",
  is_tracking: true,
  status: "active_tracking",
  weekly_target: null,
  monthly_target: null,
  weekly_frequency: 7,
  tracking_history: history,
  interval_days: null,
  ...over,
});
const types = mergeTriangleTypes([]);
const fallback = deleteFallbackType(types);
check("fallback is the habit tracker (מעקב הרגלים)", fallback?.id === TRI_TRACK);
const input: Habit[] = [
  habit({ id: "w-fresh", triangle_id: TRI_WEEKLY, color: "#8b5cf6" }),
  habit({ id: "w-3x", triangle_id: TRI_WEEKLY, weekly_target: 3, weekly_frequency: 3, monthly_target: 2 }),
  habit({ id: "w-legacy", triangle_id: TRI_WEEKLY, weekly_frequency: 2 }),
  habit({ id: "m-fresh", triangle_id: TRI_MONTHLY, weekly_target: 4 }),
  habit({ id: "m-2x", triangle_id: TRI_MONTHLY, monthly_target: 2 }),
  habit({ id: "other", triangle_id: "tri-custom", weekly_target: 5 }),
];
const retired = retireCadenceTypes(input, fallback, 1_000);
const byId = (id: string) => retired.find((b) => b.id === id);
check("no habit is left on a retired category", retired.every((b) => b.triangle_id !== TRI_WEEKLY && b.triangle_id !== TRI_MONTHLY));
check("moved habits go to tri-track with its color", ["w-fresh", "m-fresh"].every((id) => byId(id)?.triangle_id === TRI_TRACK && byId(id)?.color === fallback?.color && byId(id)?.is_tracking === true));
check("weekly habit with no quota → once a week", byId("w-fresh")?.weekly_target === 1 && byId("w-fresh")?.weekly_frequency === 1 && byId("w-fresh")?.monthly_target === null);
check("weekly habit keeps 3×/week, monthly cleared", byId("w-3x")?.weekly_target === 3 && byId("w-3x")?.monthly_target === null);
check("weekly habit keeps a legacy 2×/week column", byId("w-legacy")?.weekly_target === 2);
check("monthly habit with no quota → once a month, weekly cleared", byId("m-fresh")?.monthly_target === 1 && byId("m-fresh")?.weekly_target === null && byId("m-fresh")?.weekly_frequency === 7);
check("monthly habit keeps 2×/month", byId("m-2x")?.monthly_target === 2);
check("moved habits get no interval and a fresh extras clock", ["w-fresh", "m-2x"].every((id) => byId(id)?.interval_days === null && byId(id)?.extras_updated_at === 1_000));
check("same ids, history, title and notes untouched", retired.length === input.length && retired.every((b, i) => b.id === input[i]?.id && b.tracking_history === history && b.title === "ריצה" && b.notes === "הערה"));
check("habits on other categories are returned untouched", byId("other") === input[5]);
const again = retireCadenceTypes(retired, fallback, 2_000);
check("idempotent: a second pass changes nothing", again.every((b, i) => b === retired[i]));

// ---------- category vs frequency ----------
const toCustom = trianglePatch(custom);
check("changing category never touches frequency fields", !["weekly_target", "monthly_target", "interval_days", "weekly_frequency", "tracking_history", "id"].some((key) => key in toCustom));
check("category patch = id + color + template behavior", toCustom.triangle_id === "tri-custom" && toCustom.color === custom.color && toCustom.is_tracking === true);

// ---------- helpers ----------
check("unique new names", uniqueTypeName([{ name: "סוג מעקב חדש" }, { name: "סוג מעקב חדש 2" }]) === "סוג מעקב חדש 3" && uniqueTypeName([]) === "סוג מעקב חדש");
check("distinct color", distinctTypeColor([{ color: "#AAAAAA" }], ["#aaaaaa", "#bbbbbb"]) === "#bbbbbb");

if (failures) {
  console.error(`verify-tracking-types: ${failures} check(s) failed`);
  process.exit(1);
}
console.log("verify-tracking-types: all checks passed");
