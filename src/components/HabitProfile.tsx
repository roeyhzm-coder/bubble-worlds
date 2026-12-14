import { ChevronDown, Target } from "lucide-react";
import { useEffect, useState } from "react";
import { todayKey } from "../lib/defaults";
import { supportsWeeklyTarget } from "../lib/habitReport";
import { NO_TOPIC_LABEL, resolveTopic, topicKey } from "../lib/habitTopics";
import {
  INTERVAL_STATE_STYLES,
  MONTH_LABELS,
  NEW_HABIT_LABEL,
  NEW_HABIT_STYLE,
  TIER_LABELS,
  TIER_STYLES,
  WEEK_LABELS,
  effectiveIntervalDays,
  getIntervalStatus,
  intervalLabel,
  monthlyScorecard,
  monthlyTargetLabel,
  normalizeDurationMin,
  weeklyScorecard,
  type IntervalStatus,
  type MonthlyScorecard,
  type WeekTier,
  type WeeklyScorecard,
} from "../lib/weeklyTracking";
import { useApp } from "../state/AppProvider";
import type { Bubble, TriangleType } from "../types";

function dayLabel(key: string): string {
  const [, m, d] = key.split("-");
  return `${Number(d)}.${Number(m)}`;
}

/** Two-week grid (this week, last week) colored by the completion ladder. */
export function WeeklyScorecardView({ card }: { card: WeeklyScorecard }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
        <Target size={12} className="shrink-0" />
        יעד שבועי: {card.target} פעמים (ראשון–שבת)
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {card.weeks.map((week, index) =>
          week.applicable ? (
            <div
              key={week.start}
              className={`min-w-0 rounded-lg border px-1 py-1.5 text-center ${TIER_STYLES[week.tier].chip}`}
              title={`${dayLabel(week.start)}–${dayLabel(week.end)}`}
            >
              <div className="truncate text-[10px] font-bold opacity-80">{WEEK_LABELS[index]}</div>
              <div className="text-[16px] font-black leading-tight">
                {week.count}/{week.target}
              </div>
              <div className="mx-auto mt-0.5 h-1 w-4/5 overflow-hidden rounded-full bg-white/70">
                <div className={`h-full rounded-full ${TIER_STYLES[week.tier].bar}`} style={{ width: `${week.ratio * 100}%` }} />
              </div>
              <div className="mt-0.5 truncate text-[10px] font-extrabold">{TIER_LABELS[week.tier]}</div>
            </div>
          ) : (
            <div
              key={week.start}
              className={`grid min-w-0 place-items-center rounded-lg border px-1 py-1.5 text-center ${NEW_HABIT_STYLE}`}
              title={`${dayLabel(week.start)}–${dayLabel(week.end)}`}
            >
              <div className="truncate text-[10px] font-bold opacity-80">{WEEK_LABELS[index]}</div>
              <div className="text-[12px] font-extrabold">✨ {NEW_HABIT_LABEL}</div>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

/** Two-month grid (this month, last month) on the same color ladder as the weeks. */
export function MonthlyScorecardView({ card }: { card: MonthlyScorecard }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
        <Target size={12} className="shrink-0" />
        יעד חודשי: {monthlyTargetLabel(card.target)} (חודש קלנדרי)
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {card.months.map((month, index) =>
          month.applicable ? (
            <div
              key={month.start}
              className={`min-w-0 rounded-lg border px-1 py-1.5 text-center ${TIER_STYLES[month.tier].chip}`}
              title={`${dayLabel(month.start)}–${dayLabel(month.end)}`}
            >
              <div className="truncate text-[10px] font-bold opacity-80">
                {MONTH_LABELS[index]} · {month.name}
              </div>
              <div className="text-[16px] font-black leading-tight">
                {month.count}/{month.target}
              </div>
              <div className="mx-auto mt-0.5 h-1 w-4/5 overflow-hidden rounded-full bg-white/70">
                <div className={`h-full rounded-full ${TIER_STYLES[month.tier].bar}`} style={{ width: `${month.ratio * 100}%` }} />
              </div>
              <div className="mt-0.5 truncate text-[10px] font-extrabold">{TIER_LABELS[month.tier]}</div>
            </div>
          ) : (
            <div
              key={month.start}
              className={`grid min-w-0 place-items-center rounded-lg border px-1 py-1.5 text-center ${NEW_HABIT_STYLE}`}
              title={`${dayLabel(month.start)}–${dayLabel(month.end)}`}
            >
              <div className="truncate text-[10px] font-bold opacity-80">
                {MONTH_LABELS[index]} · {month.name}
              </div>
              <div className="text-[12px] font-extrabold">✨ {NEW_HABIT_LABEL}</div>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

/** What a compact pill needs from a week or a month. */
interface PeriodStat {
  count: number;
  target: number;
  applicable: boolean;
  tier: WeekTier;
}

/** One compact read-only pill for a single week or month ("השבוע 2/3", "החודש 1/1"). */
export function WeekPill({ week, label }: { week: PeriodStat; label: string }) {
  if (!week.applicable) {
    return (
      <span className={`inline-flex h-5 shrink-0 items-center rounded-md border px-1.5 text-[10px] font-extrabold ${NEW_HABIT_STYLE}`}>
        {NEW_HABIT_LABEL}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10px] font-extrabold ${TIER_STYLES[week.tier].chip}`}
      aria-label={`${label}: ${week.count} מתוך ${week.target}`}
    >
      <span className="opacity-75">{label}</span>
      <span dir="ltr">
        {week.count}/{week.target}
      </span>
    </span>
  );
}

/** Both weeks as compact pills for hub cards (this week first in reading order). */
export function WeeklyPills({ card }: { card: WeeklyScorecard }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {card.weeks.map((week, index) => (
        <WeekPill key={week.start} week={week} label={WEEK_LABELS[index] ?? ""} />
      ))}
    </span>
  );
}

/** Both months as compact pills for hub cards; last month only once it applies (no "new" noise). */
export function MonthlyPills({ card }: { card: MonthlyScorecard }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {card.months.map((month, index) =>
        index === 0 || month.applicable ? <WeekPill key={month.start} week={month} label={MONTH_LABELS[index] ?? ""} /> : null,
      )}
    </span>
  );
}

/** An every-X-days habit's status, or null when it has no interval (or its type has no dates). */
export function intervalStatusOf(item: Bubble, today: string = todayKey()): IntervalStatus | null {
  const days = effectiveIntervalDays(item);
  return days === null ? null : getIntervalStatus(item.tracking_history ?? [], days, today);
}

/** Compact status pill for an every-X-days habit ("✓ עוד 5 ימים", "עברו 16/14 ימים"…). */
export function IntervalPill({ item }: { item: Bubble }) {
  const status = intervalStatusOf(item);
  if (!status) return null;
  return (
    <span
      className={`inline-flex h-5 max-w-full shrink-0 items-center gap-1 truncate rounded-md border px-1.5 text-[10px] font-extrabold ${INTERVAL_STATE_STYLES[status.state]}`}
      title={intervalLabel(status.intervalDays)}
    >
      <span aria-hidden="true">⏱️</span>
      <span className="truncate">{status.label}</span>
    </span>
  );
}

/** Profile card of an every-X-days habit: last completion and where it stands. */
function IntervalSummaryView({ status }: { status: IntervalStatus }) {
  return (
    <div className={`space-y-0.5 rounded-lg border px-2 py-1.5 text-[12px] font-bold ${INTERVAL_STATE_STYLES[status.state]}`}>
      <div className="flex items-center gap-1 text-[11px] opacity-80">
        <Target size={12} className="shrink-0" />
        {intervalLabel(status.intervalDays)} (נמדד מהביצוע האחרון)
      </div>
      <div className="font-extrabold">{status.label}</div>
      {status.lastDoneKey && <div className="text-[11px] opacity-80">ביצוע אחרון: {dayLabel(status.lastDoneKey)}</div>}
    </div>
  );
}

function DurationField({ item }: { item: Bubble }) {
  const { updateBubble } = useApp();
  const stored = normalizeDurationMin(item.habit_duration_min);
  const [draft, setDraft] = useState(stored === null ? "" : String(stored));
  useEffect(() => {
    setDraft(stored === null ? "" : String(stored));
  }, [stored]);
  return (
    <label className="flex h-10 items-center gap-2 rounded-xl bg-white px-3 ring-1 ring-slate-200">
      <span className="shrink-0 text-[11px] font-extrabold text-slate-500">דקות לפעם (משוער)</span>
      <input
        type="number"
        min={1}
        max={1440}
        inputMode="numeric"
        value={draft}
        placeholder="—"
        onChange={(e) => {
          setDraft(e.target.value);
          if (e.target.value === "") {
            updateBubble(item.id, { habit_duration_min: null });
            return;
          }
          const next = normalizeDurationMin(Number(e.target.value));
          if (next !== null) updateBubble(item.id, { habit_duration_min: next });
        }}
        className="h-9 min-w-0 flex-1 bg-transparent text-end text-sm font-extrabold text-slate-800 outline-none"
        aria-label="דקות לפעם"
      />
    </label>
  );
}

/**
 * Habit profile: the history card of the habit's frequency (2-week / 2-month scorecard, or the
 * every-X-days status), plus topic, "why" and estimated duration. The frequency itself is edited
 * only in the "תדירות" control beside the category pill (FrequencyControl). No schema change.
 */
export function HabitProfile({ item, type }: { item: Bubble; type: TriangleType }) {
  const { updateBubble, habitTopics } = useApp();
  const [open, setOpen] = useState(false);
  const dated = supportsWeeklyTarget(type.template);
  const card = dated ? weeklyScorecard(item, todayKey()) : null;
  const monthCard = dated ? monthlyScorecard(item, todayKey()) : null;
  const interval = dated ? intervalStatusOf(item) : null;
  const topic = resolveTopic(habitTopics, item.habit_topic);
  const orphan = topic && !habitTopics.some((name) => topicKey(name) === topicKey(topic)) ? topic : null;
  const topicChips = orphan ? [...habitTopics, orphan] : habitTopics;

  return (
    <div className="space-y-2 px-3 pb-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-9 w-full items-center gap-1.5 rounded-xl bg-slate-50 px-2.5 text-start text-[12px] font-extrabold text-slate-600 hover:bg-slate-100"
      >
        <span className="min-w-0 flex-1 truncate">
          פרופיל הרגל · {topic ?? NO_TOPIC_LABEL}
        </span>
        <ChevronDown size={15} className={`shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-2">
          {(card || monthCard || interval) && (
            <div className="space-y-2 rounded-xl bg-slate-50 p-2">
              <div className="text-[11px] font-bold text-slate-400">היסטוריית תדירות (משנים בכפתור התדירות למעלה)</div>
              {card && <WeeklyScorecardView card={card} />}
              {monthCard && <MonthlyScorecardView card={monthCard} />}
              {interval && <IntervalSummaryView status={interval} />}
            </div>
          )}
          <div className="space-y-1.5 rounded-xl bg-slate-50 p-2">
            <div className="text-[11px] font-bold text-slate-400">תחום</div>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="תחום">
              <button
                type="button"
                role="radio"
                aria-checked={!topic}
                onClick={() => updateBubble(item.id, { habit_topic: "" })}
                className={`h-8 rounded-lg px-2.5 text-xs font-bold ${
                  !topic ? "bg-slate-700 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"
                }`}
              >
                {NO_TOPIC_LABEL}
              </button>
              {topicChips.map((name) => {
                const active = Boolean(topic) && topicKey(name) === topicKey(topic ?? "");
                return (
                  <button
                    key={name}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => updateBubble(item.id, { habit_topic: name })}
                    className={`h-8 max-w-full truncate rounded-lg px-2.5 text-xs font-bold ${
                      active ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="block rounded-xl bg-slate-50 p-2">
            <span className="text-[11px] font-bold text-slate-400">למה / התועלת</span>
            <textarea
              value={item.habit_why ?? ""}
              maxLength={2000}
              rows={2}
              onChange={(e) => updateBubble(item.id, { habit_why: e.target.value })}
              placeholder="למה ההרגל הזה חשוב לי?"
              className="mt-1 w-full resize-y rounded-lg bg-white px-2.5 py-2 text-sm font-semibold text-slate-800 outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-indigo-200"
            />
          </label>
          <DurationField item={item} />
        </div>
      )}
    </div>
  );
}
