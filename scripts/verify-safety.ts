// Build-time checks for the anti-wipe rules: row clocks, push guard, fresh-device detection, RLS file.
import { readFileSync } from "node:fs";
import { assessPush, isFreshSnapshot, isRiskyDrop } from "../src/lib/pushSafety.ts";
import { mergeBubblePair, rowChanged, stampChangedRows } from "../src/lib/rowMerge.ts";
import type { AppSnapshot, Bubble } from "../src/types.ts";

let failures = 0;
function check(name: string, ok: boolean): void {
  if (ok) return;
  failures += 1;
  console.error(`✗ ${name}`);
}

const bubble = (patch: Partial<Bubble> = {}): Bubble =>
  ({
    id: "b1",
    parent_bubble_id: null,
    category_id: "c1",
    title: "הליכה",
    notes: "",
    color: "#000",
    status: "active_tracking",
    position_x: 1,
    position_y: 1,
    size_multiplier: 1,
    created_at: "2026-01-01T00:00:00Z",
    is_tracking: true,
    target_days: 30,
    weekly_frequency: 7,
    tracking_history: [],
    streak_mode: "flexible",
    container_type: null,
    triangle_id: "tri-track",
    due_at: null,
    due_label: "",
    action_done: false,
    action_steps: [],
    ...patch,
  }) as Bubble;
const days = (b: Bubble) => b.tracking_history.join();

// ---------- a stale device never wipes newer check-ins ----------
const phone = bubble({ tracking_history: ["2026-12-10", "2026-12-11", "2026-12-12"], notes: "חדש", row_updated_at: 200 });
const stale = bubble({ tracking_history: ["2026-12-10"], notes: "ישן", row_updated_at: 100 });
const startup = mergeBubblePair(stale, stale, phone, true);
check("stale device adopts the cloud's newer row", days(startup) === days(phone) && startup.notes === "חדש" && startup.row_updated_at === 200);
const noClock = mergeBubblePair(
  bubble({ tracking_history: ["2026-12-09"] }),
  bubble({ tracking_history: ["2026-12-09"], notes: "ישן" }),
  bubble({ tracking_history: ["2026-12-10"], notes: "ענן" }),
  true,
);
check("legacy rows without clocks: cloud fields, all days kept", noClock.notes === "ענן" && days(noClock) === "2026-12-09,2026-12-10");
const offline = bubble({ tracking_history: ["2026-12-10", "2026-12-13"], notes: "נערך בלי רשת", row_updated_at: 300 });
const back = mergeBubblePair(offline, offline, phone, true);
check("offline edit wins but keeps the cloud's days", back.notes === "נערך בלי רשת" && days(back) === "2026-12-10,2026-12-11,2026-12-12,2026-12-13");
const unmarked = bubble({ tracking_history: ["2026-12-10"], row_updated_at: 400 });
check("live update: an unmarked day stays unmarked", days(mergeBubblePair(phone, phone, unmarked, false)) === "2026-12-10");
check("moving to the top level survives the merge", mergeBubblePair(stale, bubble({ parent_bubble_id: "p", row_updated_at: 1 }), bubble({ row_updated_at: 2 }), true).parent_bubble_id === null);
const counts = mergeBubblePair(
  stale,
  bubble({ daily_counts: { "2026-12-13": 2 }, extras_updated_at: 9, row_updated_at: 9 }),
  bubble({ daily_counts: { "2026-12-12": 3 }, extras_updated_at: 5, row_updated_at: 5 }),
  true,
);
check("daily counts of both sides kept on catch-up", counts.daily_counts?.["2026-12-12"] === 3 && counts.daily_counts?.["2026-12-13"] === 2);

// ---------- stamping ----------
check("extras are not a row change", !rowChanged(bubble(), bubble({ habit_why: "x" })));
const prev = [bubble(), bubble({ id: "b2" })];
const stamped = stampChangedRows(prev, [bubble({ title: "ריצה" }), prev[1]], 50);
check("only the edited row is stamped", stamped[0].row_updated_at === 50 && stamped[1] === prev[1]);
check("no change returns the same array", ((next) => stampChangedRows(prev, next, 50) === next)([{ ...prev[0] }, prev[1]]));

// ---------- push guard ----------
const snap = (patch: Partial<AppSnapshot> = {}): AppSnapshot =>
  ({ categories: [], bubbles: [], colorRoles: {}, pageLabels: {}, listViews: {}, triangleTypes: [], dailyTasks: [], successes: [], deletedIds: [], ...patch }) as unknown as AppSnapshot;
const many = (n: number) => Array.from({ length: n }, (_, i) => bubble({ id: `b${i}` }));
check("threshold: 30% is risky, 29% is not", isRiskyDrop(100, 70) && !isRiskyDrop(100, 71));
check("empty over populated is risky; growth and empty cloud are not", isRiskyDrop(1, 0) && !isRiskyDrop(5, 9) && !isRiskyDrop(0, 0));
check("empty device over a full cloud is risky", assessPush(snap(), snap({ bubbles: many(10) })).risky);
check("same data is safe", !assessPush(snap({ bubbles: many(10) }), snap({ bubbles: many(10) })).risky);
check("cloud rows already deleted there don't count", !assessPush(snap({ bubbles: many(5) }), snap({ bubbles: many(10), deletedIds: ["b5", "b6", "b7", "b8", "b9"] })).risky);

// ---------- fresh device ----------
const blankDay = { id: "day-1", text: "", completed: false, date: "2026-12-17", rollover_count: 0, order_index: 0 };
check("defaults and blank slots are a fresh device", isFreshSnapshot(snap({ dailyTasks: [blankDay], deletedIds: ["tri-weekly"] })));
check("one written task is not", !isFreshSnapshot(snap({ dailyTasks: [{ ...blankDay, text: "x" }] })));

// ---------- SQL stays closed ----------
const sql = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/--.*$/gm, "").toLowerCase();
const lockdown = sql("../supabase/rls_lockdown.sql");
check("lockdown is non-destructive", !/\b(drop\s+table|truncate|delete\s+from|update\s+public)\b/.test(lockdown));
check("no script opens access to everyone", !/using\s*\(\s*true\s*\)/.test(lockdown + sql("./init-db.sql")));

if (failures) {
  console.error(`verify-safety: ${failures} check(s) failed`);
  process.exit(1);
}
console.log("verify-safety: all checks passed");
