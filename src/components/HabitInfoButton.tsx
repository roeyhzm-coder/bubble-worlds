import { HABIT_TEMPLATES, weeklyLoadLabel } from "../lib/habitReport";
import { normalizeDurationMin } from "../lib/weeklyTracking";
import type { Bubble, TriangleType } from "../types";
import { HelpPopover } from "./HelpPopover";

function InfoBlock({ label, text }: { label: string; text: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
      <div className="text-[11px] font-extrabold text-slate-400">{label}</div>
      <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-slate-800">
        {text}
      </p>
    </div>
  );
}

/** Read-only "?" on a collapsed habit row: why, minutes and personal notes. Hidden when all are empty. */
export function HabitInfoButton({ item, type }: { item: Bubble; type: TriangleType }) {
  if (!HABIT_TEMPLATES.includes(type.template) && !item.habit_topic?.trim()) return null;
  const why = item.habit_why?.trim();
  const notes = item.notes?.trim();
  const minutes = normalizeDurationMin(item.habit_duration_min);
  if (!why && !notes && minutes === null) return null;
  const name = item.title.trim() || "ללא שם";
  const load = weeklyLoadLabel(item, type);
  return (
    <HelpPopover title={name} ariaLabel={`פרטי ההרגל ${name}`}>
      <div className="space-y-2">
        {why && <InfoBlock label="למה / התועלת" text={why} />}
        {minutes !== null && (
          <InfoBlock label="דקות לפעם (משוער)" text={load ? `${minutes} דקות\n${load}` : `${minutes} דקות`} />
        )}
        {notes && <InfoBlock label="הערות / הסכם אישי" text={notes} />}
      </div>
    </HelpPopover>
  );
}
