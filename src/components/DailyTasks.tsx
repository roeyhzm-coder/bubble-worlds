import { AnimatePresence, Reorder, motion, useDragControls } from "framer-motion";
import { FileText, Flag, GripVertical, Moon, Plus, Star, Sun, Trash2 } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { activeBacklog } from "../lib/backlog";
import { archivedTasks, bangs, dateTasks, tomorrowKey } from "../lib/daily";
import { todayKey } from "../lib/defaults";
import { useApp } from "../state/AppProvider";
import { BacklogTasksView } from "./BacklogTasksView";
import { DailyImportantSelector } from "./DailyImportantSelector";
import { DailyStarSelector } from "./DailyStarSelector";
import { DailyTaskNoteModal } from "./DailyTaskNoteModal";
import type { DailyTask } from "../types";

export function DailyTasks() {
  const {
    snapshot,
    addDailyTask,
    updateDailyTask,
    updateDailyTaskDetails,
    deleteDailyTask,
    toggleDailyTask,
    dailyViewDate,
    setDailyViewDate,
    moveDailyTask,
    reorderDailyTasks,
    setPage,
  } = useApp();
  const weeklyFocus = snapshot.oneThing?.weeklyFocus.text.trim() ?? "";
  const [showArchive, setShowArchive] = useState(false);
  const [starPicker, setStarPicker] = useState(false);
  const [importantPicker, setImportantPicker] = useState(false);
  const [noteId, setNoteId] = useState<string | null>(null);
  // Third tab; the today/tomorrow choice itself stays in dailyViewDate. Today is the default.
  const [backlogOpen, setBacklogOpen] = useState(false);
  const backlogCount = useMemo(
    () => activeBacklog(snapshot.backlog).filter((item) => item.text.trim()).length,
    [snapshot.backlog],
  );
  const today = todayKey();
  const tomorrow = tomorrowKey();
  const planningTomorrow = dailyViewDate === tomorrow;
  const viewDate = planningTomorrow ? tomorrow : today;
  const items = useMemo(
    () => dateTasks(snapshot.dailyTasks, viewDate),
    [snapshot.dailyTasks, viewDate],
  );
  const archive = useMemo(
    () => archivedTasks(snapshot.dailyTasks, today),
    [snapshot.dailyTasks, today],
  );
  const done = items.filter((item) => item.completed && item.text.trim()).length;
  const total = items.filter((item) => item.text.trim()).length;
  const starred = items.filter((item) => item.is_black_star);
  const regular = useMemo(() => items.filter((item) => !item.is_black_star), [items]);
  const importantCount = regular.filter((item) => item.is_important).length;
  const regularIds = useMemo(() => regular.map((item) => item.id), [regular]);
  const regularById = useMemo(() => new Map(regular.map((item) => [item.id, item])), [regular]);
  // While a row is held, the order lives only here; the store is written once, on drop.
  const [dragIds, setDragIdsState] = useState<string[] | null>(null);
  const dragIdsRef = useRef<string[] | null>(null);
  const setDragIds = useCallback((ids: string[]) => {
    dragIdsRef.current = ids;
    setDragIdsState(ids);
  }, []);
  const commitDrag = useCallback(() => {
    const ids = dragIdsRef.current;
    dragIdsRef.current = null;
    setDragIdsState(null);
    if (ids) reorderDailyTasks(viewDate, ids);
  }, [reorderDailyTasks, viewDate]);
  // Guard against a drag order that no longer matches the rows (a task added/removed mid-drag).
  const orderIds =
    dragIds && dragIds.length === regularIds.length && dragIds.every((id) => regularById.has(id))
      ? dragIds
      : regularIds;
  const noteTask = noteId ? items.find((item) => item.id === noteId) ?? null : null;
  // Badge number: focus cards count first, then the regular rows in their shown order.
  const noteSlot = noteTask
    ? noteTask.is_black_star
      ? starred.findIndex((item) => item.id === noteTask.id) + 1
      : orderIds.indexOf(noteTask.id) + 1
    : 0;

  return (
    <section className="flex h-full min-w-0 flex-col overflow-x-hidden">
      <div className="px-3 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <div className="min-w-0 truncate text-[15px] font-extrabold text-slate-800">
            {snapshot.pageLabels.daily}
          </div>
          {total > 0 && !backlogOpen && (
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setImportantPicker(true)}
                aria-haspopup="dialog"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-orange-300/80 bg-gradient-to-b from-orange-50 to-amber-50 px-2.5 text-[11px] font-extrabold text-orange-700 shadow-sm hover:from-orange-100 hover:to-amber-100"
              >
                <Flag size={13} className="fill-orange-500 text-orange-500" aria-hidden="true" />
                משימות חשובות
                {importantCount > 0 && (
                  <span className="rounded-full bg-orange-500 px-1.5 text-[10px] leading-4 text-white">{importantCount}</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setStarPicker(true)}
                aria-haspopup="dialog"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-indigo-900/40 bg-gradient-to-r from-blue-950 to-indigo-950 px-3 text-[11px] font-extrabold text-blue-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_8px_18px_-10px_rgba(30,27,75,0.8)]"
              >
                <Star size={13} fill="black" color="rgba(255,255,255,0.55)" strokeWidth={1.5} aria-hidden="true" />
                ניהול משימות מיקוד
                {starred.length > 0 && (
                  <span className="rounded-full bg-white/15 px-1.5 text-[10px] leading-4">{starred.length}</span>
                )}
              </button>
            </div>
          )}
        </div>
        <div className="mb-2 text-[11px] font-bold text-slate-400">
          {backlogOpen
            ? "רשימה פתוחה · בלי הגבלה · העבר להיום כשמתפנה מקום"
            : planningTomorrow
            ? "תכנון לילה למחר · ללא סימני דחייה"
            : `${done}/${total || 6} הושלמו · דחייה רק ממשימות אתמול`}
        </div>
        <div role="tablist" aria-label="תצוגת משימות" className="card grid grid-cols-[1fr_1fr_1.35fr] gap-1 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={!backlogOpen && !planningTomorrow}
            onClick={() => {
              setBacklogOpen(false);
              setDailyViewDate(today);
            }}
            className={`flex h-10 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-1 text-[12px] font-extrabold sm:text-sm ${
              !backlogOpen && !planningTomorrow ? "bg-gradient-to-b from-amber-100 to-amber-200/70 text-amber-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]" : "text-slate-500 hover:bg-slate-50"
            }`}
          >
            <Sun size={14} className="shrink-0" aria-hidden="true" />
            <span className="sm:hidden">להיום</span>
            <span className="hidden sm:inline">משימות להיום</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!backlogOpen && planningTomorrow}
            onClick={() => {
              setBacklogOpen(false);
              setDailyViewDate(tomorrow);
            }}
            className={`flex h-10 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-1 text-[12px] font-extrabold sm:text-sm ${
              !backlogOpen && planningTomorrow ? "bg-gradient-to-b from-indigo-100 to-indigo-200/70 text-indigo-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]" : "text-slate-500 hover:bg-slate-50"
            }`}
          >
            <Moon size={14} className="shrink-0" aria-hidden="true" />
            <span className="sm:hidden">למחר</span>
            <span className="hidden sm:inline">תכנון למחר</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={backlogOpen}
            onClick={() => setBacklogOpen(true)}
            className={`flex h-10 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-1 text-[12px] font-extrabold sm:text-sm ${
              backlogOpen ? "bg-gradient-to-b from-sky-100 to-sky-200/70 text-sky-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]" : "text-slate-500 hover:bg-slate-50"
            }`}
          >
            <span aria-hidden="true">📌</span>
            לזכור לעשות
            {backlogCount > 0 && (
              <span className="rounded-full bg-sky-600 px-1.5 text-[10px] leading-4 text-white" aria-label={`${backlogCount} פתוחים`}>
                {backlogCount}
              </span>
            )}
          </button>
        </div>
        {weeklyFocus && (
          <button
            type="button"
            onClick={() => setPage(4)}
            className="mt-1.5 flex h-8 w-full min-w-0 items-center gap-1.5 rounded-xl border border-indigo-200/80 bg-indigo-50/80 px-2.5 text-start text-[12px] font-extrabold text-indigo-900"
            aria-label={`הדבר האחד של השבוע: ${weeklyFocus}. מעבר ללשונית הדבר האחד`}
          >
            <span aria-hidden="true" className="shrink-0">🎯</span>
            <span className="shrink-0 text-indigo-500">השבוע:</span>
            <span className="min-w-0 flex-1 truncate">{weeklyFocus}</span>
          </button>
        )}
      </div>

      {backlogOpen ? (
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 scroll-clear no-scrollbar">
          <BacklogTasksView />
        </div>
      ) : (
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden px-3 scroll-clear no-scrollbar">
        <AnimatePresence initial={false}>
          {starred.length > 0 && (
            <motion.section
              key="focus-zone"
              layout
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
              aria-label="משימות מיקוד"
              className="relative space-y-2 overflow-hidden rounded-3xl bg-gradient-to-br from-blue-950 via-indigo-950 to-blue-950 p-2.5 shadow-[0_18px_40px_-18px_rgba(30,27,75,0.9)] ring-1 ring-indigo-400/15"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-16 left-1/2 h-32 w-56 -translate-x-1/2 rounded-full bg-blue-400/15 blur-3xl"
              />
              <div className="relative flex h-6 items-center gap-1.5 px-1 text-[12px] font-extrabold text-blue-100">
                <Star size={14} fill="black" color="rgba(255,255,255,0.45)" strokeWidth={1.5} aria-hidden="true" />
                משימות מיקוד
                <span className="font-bold text-blue-300/70">· {starred.length}</span>
              </div>
              <AnimatePresence initial={false}>
                {starred.map((item) => {
                  const marks = planningTomorrow ? "" : bangs(item.rollover_count);
                  return (
                    <motion.div
                      key={item.id}
                      layout
                      initial={{ opacity: 0, scale: 0.96, y: -8 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      className={`relative flex min-h-14 items-center gap-2 rounded-2xl border border-white/10 bg-gradient-to-r from-blue-950 to-indigo-950 px-2 shadow-xl ${
                        item.completed ? "opacity-60" : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleDailyTask(item.id)}
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-extrabold ${
                          item.completed
                            ? "bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-[0_6px_14px_-6px_rgba(16,185,129,0.8)]"
                            : "bg-white/10 text-blue-200/70 hover:bg-white/15"
                        }`}
                        aria-label={item.completed ? "בטל סימון" : "סמן כהושלם"}
                      >
                        V
                      </button>
                      <Star
                        fill="black"
                        color="rgba(255,255,255,0.4)"
                        strokeWidth={1.5}
                        size={22}
                        className="shrink-0 drop-shadow-[0_0_6px_rgba(251,191,36,0.45)]"
                        aria-label="משימת מיקוד"
                      />
                      {marks && (
                        <span className="shrink-0 text-[15px] font-black leading-none text-rose-400">{marks}</span>
                      )}
                      <input
                        value={item.text}
                        onChange={(e) => updateDailyTask(item.id, { text: e.target.value })}
                        placeholder="משימת מיקוד…"
                        className={`h-11 min-w-0 flex-1 bg-transparent text-[15px] font-bold text-white outline-none placeholder:text-blue-300/50 ${
                          item.completed ? "line-through" : ""
                        }`}
                      />
                      <NoteButton task={item} tone="dark" onOpen={() => setNoteId(item.id)} />
                      <button
                        type="button"
                        onClick={() => updateDailyTask(item.id, { is_black_star: false })}
                        className="grid h-10 w-9 shrink-0 place-items-center rounded-xl text-blue-200/70 hover:bg-white/10"
                        aria-label={`הסרת ${item.text || "המשימה"} ממשימות המיקוד`}
                        title="הסר מהמיקוד"
                      >
                        <Star size={16} strokeWidth={1.75} />
                      </button>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </motion.section>
          )}
        </AnimatePresence>

        <Reorder.Group
          as="div"
          axis="y"
          values={orderIds}
          onReorder={setDragIds}
          className="space-y-2"
        >
          {orderIds.map((id, index) => {
            const item = regularById.get(id);
            if (!item) return null;
            return (
              <DailyTaskRow
                key={id}
                item={item}
                index={index}
                planningTomorrow={planningTomorrow}
                onDragStart={() => {
                  dragIdsRef.current = regularIds;
                  setDragIds(regularIds);
                }}
                onDragEnd={commitDrag}
                onToggle={() => toggleDailyTask(id)}
                onText={(text) => updateDailyTask(id, { text })}
                onDelete={() => deleteDailyTask(id)}
                onNote={() => setNoteId(id)}
                onMove={() => moveDailyTask(id, planningTomorrow ? today : tomorrow)}
              />
            );
          })}
        </Reorder.Group>

        <button
          type="button"
          onClick={addDailyTask}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white/70 text-sm font-extrabold text-slate-600 hover:bg-white"
        >
          <Plus size={16} />
          הוסף משימה
        </button>

        {!planningTomorrow && archive.length > 0 && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setShowArchive((v) => !v)}
              className="h-8 text-[11px] font-extrabold text-slate-400"
            >
              {showArchive ? "הסתר היסטוריה" : `היסטוריה (${archive.length})`}
            </button>
            {showArchive && (
              <div className="space-y-1.5">
                {archive.map((item) => (
                  <div
                    key={item.id}
                    className="flex min-h-10 items-center gap-2 rounded-xl border border-slate-200/60 bg-white/70 px-3 text-[13px] text-slate-500"
                  >
                    <span className="text-[11px] font-bold">{item.date.slice(5)}</span>
                    <span className="min-w-0 flex-1 truncate line-through">{item.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      )}
      <DailyTaskNoteModal
        task={noteTask}
        slot={noteSlot}
        onSave={updateDailyTaskDetails}
        onClose={() => setNoteId(null)}
      />
      <DailyImportantSelector
        open={importantPicker}
        date={viewDate}
        tasks={items}
        onClose={() => setImportantPicker(false)}
      />
      <DailyStarSelector
        open={starPicker}
        date={viewDate}
        tasks={items}
        onClose={() => setStarPicker(false)}
      />
    </section>
  );
}

interface DailyTaskRowProps {
  item: DailyTask;
  index: number;
  planningTomorrow: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onToggle: () => void;
  onText: (text: string) => void;
  onDelete: () => void;
  onNote: () => void;
  onMove: () => void;
}

/** Opens the note modal: faint when empty, amber pill with a dot once the task has a note. */
function NoteButton({ task, tone, onOpen }: { task: DailyTask; tone: "light" | "dark"; onOpen: () => void }) {
  const hasNote = Boolean(task.notes?.trim());
  const idle =
    tone === "dark"
      ? "text-blue-200/80 opacity-40 hover:bg-white/10 hover:opacity-90"
      : "text-slate-500 opacity-40 hover:bg-slate-100 hover:opacity-90";
  const active =
    tone === "dark"
      ? "bg-amber-300/15 text-amber-200 ring-1 ring-amber-300/30"
      : "bg-amber-50 text-amber-600 ring-1 ring-amber-200";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className={`relative grid h-9 w-8 shrink-0 place-items-center rounded-xl transition-opacity focus-visible:opacity-100 ${
        hasNote ? active : idle
      }`}
      aria-label={hasNote ? `פתק המשימה ${task.text || ""} (יש פתק)` : `הוספת פתק למשימה ${task.text || ""}`}
      title={hasNote ? "פתיחת הפתק" : "הוספת פתק"}
    >
      <FileText size={15} aria-hidden="true" />
      {hasNote && (
        <span
          aria-hidden="true"
          className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${tone === "dark" ? "bg-amber-300" : "bg-amber-500"}`}
        />
      )}
    </button>
  );
}

/** One sortable daily row. Only the grip starts a drag, so the input stays freely typable. */
function DailyTaskRow({
  item,
  index,
  planningTomorrow,
  onDragStart,
  onDragEnd,
  onToggle,
  onText,
  onDelete,
  onNote,
  onMove,
}: DailyTaskRowProps) {
  const controls = useDragControls();
  const [dragging, setDragging] = useState(false);
  const marks = planningTomorrow ? "" : bangs(item.rollover_count);
  const important = Boolean(item.is_important);
  return (
    <Reorder.Item
      as="div"
      value={item.id}
      dragListener={false}
      dragControls={controls}
      onDragStart={() => {
        setDragging(true);
        onDragStart();
      }}
      onDragEnd={() => {
        setDragging(false);
        onDragEnd();
      }}
      whileDrag={{ scale: 1.02, boxShadow: "0px 5px 15px rgba(0,0,0,0.1)" }}
      transition={{ type: "spring", stiffness: 520, damping: 40 }}
      className={`card relative px-2 py-1 ${
        important ? "border-orange-300/80 border-r-4 border-r-orange-500 bg-orange-50/75 shadow-sm" : ""
      } ${item.completed && !dragging ? "opacity-55" : ""} ${dragging ? "z-10" : ""}`}
    >
      <div className="flex min-h-12 items-center gap-1.5">
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            controls.start(e);
          }}
          className={`grid h-10 w-6 shrink-0 touch-none select-none place-items-center rounded-lg text-slate-400 opacity-50 transition-opacity hover:bg-slate-100 hover:opacity-100 focus-visible:opacity-100 ${
            dragging ? "cursor-grabbing opacity-100" : "cursor-grab"
          }`}
          aria-label={`גרירה לשינוי סדר המשימה ${item.text || index + 1}`}
          title="גרור לשינוי סדר"
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
        {important ? (
          <span
            className="flex w-4 shrink-0 flex-col items-center gap-0.5 text-[11px] font-extrabold leading-none text-orange-600"
            title="משימה חשובה"
          >
            <Flag className="h-3.5 w-3.5 shrink-0 fill-orange-500 text-orange-500" aria-label="משימה חשובה" />
            {index + 1}
          </span>
        ) : (
          <span className="w-4 shrink-0 text-center text-[12px] font-extrabold text-slate-400">
            {index + 1}
          </span>
        )}
        <button
          type="button"
          onClick={onToggle}
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-extrabold ${
            item.completed ? "bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_6px_14px_-6px_rgba(16,185,129,0.7)]" : "bg-slate-100 text-slate-400 hover:bg-slate-200/70"
          }`}
          aria-label={item.completed ? "בטל סימון" : "סמן כהושלם"}
        >
          V
        </button>
        {marks && (
          <span className="shrink-0 text-[15px] font-black leading-none text-rose-500">
            {marks}
          </span>
        )}
        <input
          value={item.text}
          onChange={(e) => onText(e.target.value)}
          placeholder={planningTomorrow ? "משימה למחר…" : "משימה להיום…"}
          className={`h-11 min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-slate-800 outline-none ${
            item.completed ? "line-through" : ""
          }`}
        />
        <NoteButton task={item} tone="light" onOpen={onNote} />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="grid h-10 w-8 shrink-0 place-items-center text-rose-400"
          aria-label={`מחיקת המשימה ${item.text || index + 1}`}
          title="מחיקה"
        >
          <Trash2 size={15} />
        </button>
      </div>
      {item.text.trim() && (
        <button
          type="button"
          onClick={onMove}
          className="mb-1 h-7 w-full rounded-lg text-[11px] font-extrabold text-slate-400 hover:bg-slate-50"
        >
          {planningTomorrow ? "העבר להיום" : "העבר למחר"}
        </button>
      )}
    </Reorder.Item>
  );
}
