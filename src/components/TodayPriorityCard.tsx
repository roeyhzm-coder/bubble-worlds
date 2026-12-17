import { TIME_BLOCK_HELP } from "../lib/helpContent";
import { ladderOf } from "../lib/oneThing";
import { useApp } from "../state/AppProvider";
import { HelpPopover } from "./HelpPopover";
import { AutoGrowTextarea, useDraft, useFlushOnLeave } from "./oneThingParts";

/** Top of משימות להיום: the ladder's `today` (same stored value, edited from either screen). */
export function TodayPriorityCard() {
  const { snapshot, updatePriorityLadder } = useApp();
  const ladder = ladderOf(snapshot.oneThing);
  const draft = useDraft(ladder.today, (today) => updatePriorityLadder({ today }));
  useFlushOnLeave(draft.flush);
  const week = ladder.week.trim();
  return (
    <section
      aria-label="העדיפות #1 של היום"
      className="rounded-2xl border border-violet-300/70 bg-gradient-to-l from-violet-50 to-indigo-50 px-3 pb-2.5 pt-1.5 shadow-soft"
    >
      <div className="flex items-center gap-1.5">
        <h3 className="shrink-0 text-[13px] font-extrabold text-violet-900">🎯 העדיפות #1 של היום</h3>
        <span className="min-w-0 flex-1 truncate text-[11px] text-slate-500" title={week || undefined}>
          {week ? `השבוע: ${week}` : ""}
        </span>
        <HelpPopover {...TIME_BLOCK_HELP} />
      </div>
      <AutoGrowTextarea
        rows={1}
        singleLine
        value={draft.value}
        onChange={draft.change}
        onBlur={draft.flush}
        label="העדיפות #1 של היום"
        placeholder="מה הדבר האחד שחייב לקרות היום?"
        className="rounded-xl border border-violet-200 bg-white px-3 py-2 text-base font-extrabold leading-snug text-slate-900 placeholder:font-semibold focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
      />
    </section>
  );
}
