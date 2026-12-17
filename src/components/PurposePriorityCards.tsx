import { Check } from "lucide-react";
import { Fragment } from "react";
import { LADDER_HELP, PURPOSE_HELP } from "../lib/helpContent";
import {
  PRIORITY_LEVELS,
  PURPOSE_INTERVAL_DAYS,
  calendarDaysBetween,
  isLadderStale,
  isPurposeDue,
  ladderAgeDays,
} from "../lib/oneThing";
import type { PriorityLadder, PriorityLevel, PurposeCard } from "../types";
import { HelpPopover } from "./HelpPopover";
import { AutoGrowTextarea, daysLabel, shortDate, useDraft, useFlushOnLeave } from "./oneThingParts";

const FIELD =
  "rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-base leading-snug text-slate-800 focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100";
const BADGE = "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold";
const WARM = "bg-amber-50 text-amber-800 ring-1 ring-amber-200";
const CALM = "bg-sky-50 text-sky-700";

function purposeBadge(card: PurposeCard, now: number): { text: string; warm: boolean } {
  if (card.nextReviewDate === null) return { text: "טרם מולא", warm: false };
  if (isPurposeDue(card, now)) return { text: "בתור לסקירה!", warm: true };
  return { text: `סקירה בעוד ${daysLabel(calendarDaysBetween(now, card.nextReviewDate))}`, warm: false };
}

/** Card 1: "🧭 הכיוון והדלק שלי", on a 90-day review cycle. */
export function PurposeSection({
  card,
  now,
  onPatch,
  onReviewed,
}: {
  card: PurposeCard;
  now: number;
  onPatch: (patch: Partial<Pick<PurposeCard, "direction" | "bigWhy">>) => void;
  onReviewed: () => void;
}) {
  const direction = useDraft(card.direction, (value) => onPatch({ direction: value }));
  const bigWhy = useDraft(card.bigWhy, (value) => onPatch({ bigWhy: value }));
  const flush = () => {
    direction.flush();
    bigWhy.flush();
  };
  useFlushOnLeave(flush);
  const badge = purposeBadge(card, now);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-soft" aria-label="הכיוון והדלק שלי">
      <div className="flex items-center gap-1.5">
        <h3 className="min-w-0 flex-1 text-[14px] font-extrabold text-slate-800">🧭 הכיוון והדלק שלי (Purpose)</h3>
        <span className={`${BADGE} ${badge.warm ? WARM : CALM}`}>{badge.text}</span>
        <HelpPopover {...PURPOSE_HELP} />
      </div>
      <div className="mt-2 space-y-2">
        <div>
          <div className="mb-1 text-[11px] font-extrabold text-slate-500">הכיוון שלי לתקופה</div>
          <AutoGrowTextarea
            rows={1}
            value={direction.value}
            onChange={direction.change}
            onBlur={direction.flush}
            label="הכיוון שלי לתקופה"
            placeholder="אני רוצה להשיג [מה] באמצעות [איך]..."
            className={FIELD}
          />
        </div>
        <div>
          <div className="mb-1 text-[11px] font-extrabold text-slate-500">הדלק שלי — Big Why</div>
          <AutoGrowTextarea
            rows={1}
            value={bigWhy.value}
            onChange={bigWhy.change}
            onBlur={bigWhy.flush}
            label="הדלק שלי, Big Why"
            placeholder="מה מניע אותי גם בימים עייפים ושחוקים?"
            className={FIELD}
          />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400">
          {card.lastReviewedAt ? `נבדק ${shortDate(card.lastReviewedAt)}` : `סקירה כל ${PURPOSE_INTERVAL_DAYS} יום`}
          {card.nextReviewDate ? ` · הבאה ${shortDate(card.nextReviewDate)}` : ""}
        </span>
        <button
          type="button"
          onClick={() => {
            flush();
            onReviewed();
          }}
          className="inline-flex h-9 items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 text-[12px] font-extrabold text-emerald-700 active:scale-95"
        >
          ✓ סיימתי סקירת עומק היום
        </button>
      </div>
    </section>
  );
}

const LEVELS: Record<PriorityLevel, { label: string; question: string }> = {
  year: { label: "השנה", question: "מה הדבר האחד השנה שיקרב אותי לכיוון?" },
  month: { label: "החודש", question: "בהתבסס על השנה, מה הדבר האחד החודש?" },
  week: { label: "השבוע", question: "בהתבסס על החודש, מה הדבר האחד השבוע?" },
  today: { label: "היום", question: "בהתבסס על השבוע, מה העדיפות העליונה האחת היום?" },
};

function ageLabel(age: number | null): string {
  if (age === null) return "טרם עודכן";
  if (age === 0) return "עודכן היום";
  return age === 1 ? "עודכן אתמול" : `עודכן לפני ${age} ימים`;
}

function LadderField({
  level,
  value,
  onCommit,
}: {
  level: PriorityLevel;
  value: string;
  onCommit: (value: string) => void;
}) {
  const draft = useDraft(value, onCommit);
  useFlushOnLeave(draft.flush);
  const { label, question } = LEVELS[level];
  return (
    <div className="flex items-center gap-2">
      <span className="w-12 shrink-0 text-[12px] font-extrabold text-violet-700">{label}</span>
      <div className="min-w-0 flex-1">
        <AutoGrowTextarea
          rows={1}
          singleLine
          value={draft.value}
          onChange={draft.change}
          onBlur={draft.flush}
          label={`${label}: ${question}`}
          placeholder={question}
          className={`${FIELD} placeholder:text-[13px]`}
        />
      </div>
    </div>
  );
}

/** Card 2: "🎯 סולם עדיפויות", refreshed weekly. `today` is shared with משימות להיום. */
export function LadderSection({
  ladder,
  now,
  onPatch,
  onConfirm,
}: {
  ladder: PriorityLadder;
  now: number;
  onPatch: (patch: Partial<Record<PriorityLevel, string>>) => void;
  onConfirm: () => void;
}) {
  const stale = isLadderStale(ladder, now);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-soft" aria-label="סולם עדיפויות">
      <div className="flex items-center gap-1.5">
        <h3 className="min-w-0 flex-1 text-[14px] font-extrabold text-slate-800">🎯 סולם עדיפויות — גזירה להווה</h3>
        <span className={`${BADGE} ${stale ? WARM : CALM}`}>{ageLabel(ladderAgeDays(ladder, now))}</span>
        <HelpPopover {...LADDER_HELP} />
      </div>
      <div className="mt-2">
        {PRIORITY_LEVELS.map((level, index) => (
          <Fragment key={level}>
            {index > 0 && (
              <div aria-hidden="true" className="w-12 py-0.5 text-center text-[12px] leading-none text-slate-300">
                ↓
              </div>
            )}
            <LadderField level={level} value={ladder[level]} onCommit={(value) => onPatch({ [level]: value })} />
          </Fragment>
        ))}
      </div>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          onClick={onConfirm}
          className={`inline-flex h-9 items-center gap-1 rounded-full border px-3 text-[12px] font-extrabold active:scale-95 ${
            stale ? "border-amber-300 bg-amber-50 text-amber-800" : "border-slate-200 bg-white text-slate-600"
          }`}
        >
          <Check size={13} aria-hidden="true" />
          אישרתי סולם לשבוע
        </button>
      </div>
    </section>
  );
}
