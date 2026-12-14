import { ChevronDown } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { accentFill, tint } from "../lib/accent";
import { supportsWeeklyTarget } from "../lib/habitReport";
import { findTriangle } from "../lib/triangles";
import { useEscape } from "../lib/useEscape";
import {
  DEFAULT_INTERVAL_DAYS,
  INTERVAL_MAX,
  INTERVAL_MIN,
  INTERVAL_QUICK_OPTIONS,
  INTERVAL_SECTION_MIN,
  MONTHLY_TARGET_OPTIONS,
  WEEKLY_TARGET_OPTIONS,
  effectiveIntervalDays,
  effectiveMonthlyTarget,
  effectiveWeeklyTarget,
  habitCadence,
  intervalDaysPatch,
  intervalLabel,
  monthlyTargetLabel,
  monthlyTargetPatch,
  normalizeIntervalDays,
  weeklyTargetPatch,
  type Cadence,
} from "../lib/weeklyTracking";
import { useApp } from "../state/AppProvider";
import type { Bubble } from "../types";
import { Drawer, TrianglePicker } from "./ItemTools";

const MODES: readonly { id: Cadence; label: string }[] = [
  { id: "daily", label: "יומי" },
  { id: "weekly", label: "שבועי" },
  { id: "monthly", label: "חודשי" },
  { id: "interval", label: "כל X ימים" },
];

/** Short pill text for the habit's current frequency. */
export function frequencySummary(item: Bubble): string {
  const interval = effectiveIntervalDays(item);
  if (interval !== null) return `⏱️ ${intervalLabel(interval)}`;
  const monthly = effectiveMonthlyTarget(item);
  if (monthly !== null) return `🗓️ ${monthlyTargetLabel(monthly)}`;
  const weekly = effectiveWeeklyTarget(item);
  if (weekly === 1) return "📅 פעם בשבוע";
  if (weekly !== null) return `📅 ${weekly}× בשבוע`;
  return "🔁 יומי";
}

type Panel = "type" | "frequency" | null;

/**
 * Category and frequency side by side at the top of an open card: the category pill (color /
 * template) and, for date-based habits, the "תדירות" pill. One editor opens below the row at a
 * time. These are two independent settings: changing one never touches the other.
 */
export function CategoryFrequencyBar({
  item,
  onTypeChange,
  trailing,
}: {
  item: Bubble;
  onTypeChange: (id: string | null) => void;
  trailing?: ReactNode;
}) {
  const { snapshot } = useApp();
  const [panel, setPanel] = useState<Panel>(null);
  useEscape(panel !== null, () => setPanel(null));
  const type = findTriangle(snapshot.triangleTypes, item.triangle_id);
  const color = type?.color ?? "#94a3b8";
  const dated = supportsWeeklyTarget(type?.template);
  const toggle = (next: Exclude<Panel, null>) => setPanel((current) => (current === next ? null : next));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => toggle("type")}
          aria-expanded={panel === "type"}
          className="chip max-w-full text-slate-700"
          style={{ background: tint(color, 12), borderColor: tint(color, 45) }}
        >
          <span style={{ color }}>{type ? "▼" : "∅"}</span>
          <span className="truncate">{type?.name ?? "ללא משולש"}</span>
          <ChevronDown size={13} className={`shrink-0 text-slate-400 transition-transform ${panel === "type" ? "rotate-180" : ""}`} />
        </button>
        {dated && (
          <button
            type="button"
            onClick={() => toggle("frequency")}
            aria-expanded={panel === "frequency"}
            aria-label={`תדירות: ${frequencySummary(item)}`}
            className="chip max-w-full border-slate-200 bg-white text-slate-700"
          >
            <span className="text-[10px] font-bold text-slate-400">תדירות</span>
            <span className="truncate">{frequencySummary(item)}</span>
            <ChevronDown
              size={13}
              className={`shrink-0 text-slate-400 transition-transform ${panel === "frequency" ? "rotate-180" : ""}`}
            />
          </button>
        )}
        {trailing && <span className="ms-auto shrink-0">{trailing}</span>}
      </div>
      <Drawer open={panel === "type"}>
        <div className="mt-1.5 rounded-xl bg-slate-50 p-2">
          <TrianglePicker
            value={item.triangle_id}
            onChange={(id) => {
              onTypeChange(id);
              setPanel(null);
            }}
          />
        </div>
      </Drawer>
      <Drawer open={panel === "frequency" && dated}>
        <FrequencyEditor item={item} color={color} />
      </Drawer>
    </div>
  );
}

/** Small explanation under the choice: which "לפי סוג" area the habit lands in. */
function SectionNote({ children }: { children: ReactNode }) {
  return <p className="text-[11px] font-bold text-slate-400">{children}</p>;
}

/**
 * The only place a habit's frequency is edited: every day, 1–7× a week, 1–4× a month or every
 * X days. Each choice saves at once (bubble_extras, fresh extras_updated_at) and clears the
 * other modes; category, color, notes and history stay as they are.
 */
function FrequencyEditor({ item, color }: { item: Bubble; color: string }) {
  const { updateBubble } = useApp();
  const cadence = habitCadence(item);
  const weekly = effectiveWeeklyTarget(item);
  const monthly = effectiveMonthlyTarget(item);
  const interval = effectiveIntervalDays(item);
  // Back to weekly reuses the last weekly choice still mirrored on the column, else once a week.
  const lastWeekly = weekly ?? (item.weekly_frequency && item.weekly_frequency < 7 ? item.weekly_frequency : null);

  const pick = (mode: Cadence) => {
    if (mode === cadence) return;
    if (mode === "daily") updateBubble(item.id, weeklyTargetPatch(null));
    else if (mode === "weekly") updateBubble(item.id, weeklyTargetPatch(lastWeekly ?? 1));
    else if (mode === "monthly") updateBubble(item.id, monthlyTargetPatch(1));
    else updateBubble(item.id, intervalDaysPatch(DEFAULT_INTERVAL_DAYS));
  };

  const optionClass = (active: boolean) =>
    `h-9 min-w-9 rounded-lg px-2.5 text-xs font-bold ${active ? "text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`;

  return (
    <div className="mt-1.5 space-y-2 rounded-xl bg-slate-50 p-2">
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="תדירות">
        {MODES.map((mode) => {
          const active = cadence === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => pick(mode.id)}
              className={`h-10 min-w-0 truncate rounded-lg px-1 text-[12px] font-extrabold ${
                active ? "bg-slate-800 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"
              }`}
            >
              {mode.label}
            </button>
          );
        })}
      </div>

      {cadence === "daily" && <SectionNote>כל יום · נשאר עם היומיים</SectionNote>}

      {cadence === "weekly" && (
        <>
          <div className="text-[11px] font-bold text-slate-400">פעמים בשבוע (ראשון–שבת)</div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="פעמים בשבוע">
            {WEEKLY_TARGET_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={weekly === n}
                onClick={() => updateBubble(item.id, weeklyTargetPatch(n))}
                className={optionClass(weekly === n)}
                style={weekly === n ? accentFill(color) : undefined}
              >
                {n}
              </button>
            ))}
          </div>
          <SectionNote>{weekly === 1 ? "פעם בשבוע · מופיע באזור השבועי" : "יותר מפעם בשבוע · נשאר עם היומיים"}</SectionNote>
        </>
      )}

      {cadence === "monthly" && (
        <>
          <div className="text-[11px] font-bold text-slate-400">פעמים בחודש</div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="פעמים בחודש">
            {MONTHLY_TARGET_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={monthly === n}
                onClick={() => updateBubble(item.id, monthlyTargetPatch(n))}
                className={optionClass(monthly === n)}
                style={monthly === n ? accentFill(color) : undefined}
              >
                {monthlyTargetLabel(n)}
              </button>
            ))}
          </div>
          <SectionNote>מופיע באזור החודשי</SectionNote>
        </>
      )}

      {cadence === "interval" && interval !== null && (
        <IntervalEditor
          value={interval}
          color={color}
          onChange={(days) => updateBubble(item.id, intervalDaysPatch(days))}
        />
      )}
    </div>
  );
}

function IntervalEditor({ value, color, onChange }: { value: number; color: string; onChange: (days: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [editing, value]);
  const invalid = draft.trim() !== "" && normalizeIntervalDays(Number(draft)) === null;

  return (
    <>
      <label className="flex h-11 items-center gap-2 rounded-xl bg-white px-3 ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-indigo-200">
        <span className="shrink-0 text-[12px] font-extrabold text-slate-500">כל</span>
        <input
          type="number"
          inputMode="numeric"
          min={INTERVAL_MIN}
          max={INTERVAL_MAX}
          value={draft}
          enterKeyHint="done"
          onFocus={() => setEditing(true)}
          onChange={(e) => {
            setDraft(e.target.value);
            const next = normalizeIntervalDays(Number(e.target.value));
            if (e.target.value.trim() !== "" && next !== null && next !== value) onChange(next);
          }}
          onBlur={() => {
            setEditing(false);
            setDraft(String(value));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          aria-invalid={invalid || undefined}
          aria-label="כל כמה ימים"
          className="h-10 w-16 min-w-0 bg-transparent text-center text-base font-extrabold text-slate-800 outline-none"
        />
        <span className="shrink-0 text-[12px] font-extrabold text-slate-500">ימים</span>
        {invalid && <span className="ms-auto truncate text-[11px] font-bold text-amber-700">2–365</span>}
      </label>
      <div className="flex flex-wrap gap-1.5">
        {INTERVAL_QUICK_OPTIONS.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            onClick={() => onChange(n)}
            className={`h-9 rounded-lg px-2.5 text-xs font-bold ${
              value === n ? "text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"
            }`}
            style={value === n ? accentFill(color) : undefined}
          >
            {intervalLabel(n)}
          </button>
        ))}
      </div>
      <SectionNote>
        {value >= INTERVAL_SECTION_MIN ? "מופיע באזור התקופתי · נמדד מהביצוע האחרון" : "יותר מפעם בשבוע · נשאר עם היומיים"}
      </SectionNote>
    </>
  );
}
