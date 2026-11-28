import { AnimatePresence, Reorder, motion, useDragControls } from "framer-motion";
import { ChevronDown, FileText, GripVertical, Moon, Plus, RotateCcw, Sun, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { activeBacklog, completedBacklog } from "../lib/backlog";
import { tomorrowKey } from "../lib/daily";
import { todayKey } from "../lib/defaults";
import { useApp } from "../state/AppProvider";
import type { BacklogTask, DailyTask } from "../types";
import { DailyTaskNoteModal } from "./DailyTaskNoteModal";

type Toast = { id: number; text: string; tone: "ok" | "warn" };

const FULL_MESSAGE: Record<"today" | "tomorrow", string> = {
  today: "כל 6 המשימות להיום מלאות — פנה מקום כדי להעביר",
  tomorrow: "כל 6 המשימות למחר מלאות — פנה מקום כדי להעביר",
};

/** "📌 לזכור לעשות": an unlimited parking-lot list beside the 6 daily slots. */
export function BacklogTasksView() {
  const {
    snapshot,
    addBacklogTask,
    updateBacklogTask,
    toggleBacklogTask,
    deleteBacklogTask,
    clearCompletedBacklog,
    reorderBacklogTasks,
    promoteBacklogTask,
  } = useApp();
  const [draft, setDraft] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [noteId, setNoteId] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | null>(null);
  // Guards against a double tap promoting the same item twice before the list re-renders.
  const promoting = useRef(false);

  const active = useMemo(() => activeBacklog(snapshot.backlog), [snapshot.backlog]);
  const done = useMemo(() => completedBacklog(snapshot.backlog), [snapshot.backlog]);
  const activeIds = useMemo(() => active.map((item) => item.id), [active]);
  const byId = useMemo(() => new Map(active.map((item) => [item.id, item])), [active]);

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
    if (ids) reorderBacklogTasks(ids);
  }, [reorderBacklogTasks]);
  const orderIds =
    dragIds && dragIds.length === activeIds.length && dragIds.every((id) => byId.has(id)) ? dragIds : activeIds;

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const showToast = useCallback((text: string, tone: Toast["tone"]) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (addBacklogTask(draft)) setDraft("");
  };

  const promote = (id: string, target: "today" | "tomorrow") => {
    if (promoting.current) return;
    promoting.current = true;
    window.setTimeout(() => {
      promoting.current = false;
    }, 400);
    const outcome = promoteBacklogTask(id, target === "today" ? todayKey() : tomorrowKey());
    if (outcome === "full") showToast(FULL_MESSAGE[target], "warn");
    else if (outcome === "ok") showToast(target === "today" ? "הועבר למשימות להיום ✓" : "הועבר לתכנון למחר ✓", "ok");
  };

  const noteItem = noteId ? snapshot.backlog?.items.find((item) => item.id === noteId) ?? null : null;
  const noteTask: DailyTask | null = noteItem
    ? {
        id: noteItem.id,
        text: noteItem.text,
        notes: noteItem.notes ?? "",
        completed: noteItem.completed,
        date: "",
        rollover_count: 0,
        order_index: noteItem.order,
      }
    : null;

  return (
    <div className="space-y-3">
      <form onSubmit={submit} className="card flex items-center gap-2 p-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          enterKeyHint="done"
          placeholder="הוסף משהו לזכור לעשות... (למשל: לקרוא על journaling)"
          aria-label="משימה חדשה לזכור לעשות"
          className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-[15px] font-semibold text-slate-800 outline-none placeholder:text-[13px] placeholder:font-medium placeholder:text-slate-400 focus:border-sky-300 focus:bg-white focus:ring-2 focus:ring-sky-200/60"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          className="inline-flex h-11 shrink-0 items-center gap-1 rounded-xl bg-gradient-to-b from-sky-500 to-sky-600 px-3.5 text-sm font-extrabold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_6px_14px_-8px_rgba(2,132,199,0.9)] disabled:opacity-40"
        >
          <Plus size={16} aria-hidden="true" />
          הוסף
        </button>
      </form>

      {active.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-4 py-8 text-center text-[13px] font-bold leading-relaxed text-slate-400">
          אין כרגע משהו לזכור 🎈
          <br />
          כל מה שעולה לך בראש ולא שייך להיום — שים כאן.
        </div>
      )}

      <Reorder.Group as="div" axis="y" values={orderIds} onReorder={setDragIds} className="space-y-2.5">
        {orderIds.map((id) => {
          const item = byId.get(id);
          if (!item) return null;
          return (
            <BacklogRow
              key={id}
              item={item}
              onDragStart={() => setDragIds(activeIds)}
              onDragEnd={commitDrag}
              onToggle={() => toggleBacklogTask(id)}
              onText={(text) => updateBacklogTask(id, { text })}
              onNote={() => setNoteId(id)}
              onDelete={() => deleteBacklogTask(id)}
              onPromote={(target) => promote(id, target)}
            />
          );
        })}
      </Reorder.Group>

      {done.length > 0 && (
        <section className="pt-1">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowDone((v) => !v)}
              aria-expanded={showDone}
              className="inline-flex h-9 items-center gap-1 rounded-lg px-1.5 text-[12px] font-extrabold text-slate-500 hover:bg-slate-100"
            >
              <ChevronDown
                size={15}
                aria-hidden="true"
                className={`transition-transform ${showDone ? "rotate-180" : ""}`}
              />
              הושלמו ({done.length})
            </button>
            {showDone && (
              <button
                type="button"
                onClick={clearCompletedBacklog}
                className="h-8 rounded-lg px-2.5 text-[11px] font-extrabold text-rose-500 hover:bg-rose-50"
              >
                נקה הושלמו
              </button>
            )}
          </div>
          <AnimatePresence initial={false}>
            {showDone && (
              <motion.div
                key="done-list"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="space-y-1.5 overflow-hidden pt-1"
              >
                {done.map((item) => (
                  <div
                    key={item.id}
                    className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200/70 bg-white/70 px-2"
                  >
                    <button
                      type="button"
                      onClick={() => toggleBacklogTask(item.id)}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-emerald-600 hover:bg-emerald-50"
                      aria-label={`החזרת ${item.text || "הפריט"} לרשימה`}
                      title="החזר לרשימה"
                    >
                      <RotateCcw size={15} aria-hidden="true" />
                    </button>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-400 line-through">
                      {item.text || "ללא כותרת"}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteBacklogTask(item.id)}
                      className="grid h-9 w-8 shrink-0 place-items-center text-rose-400"
                      aria-label={`מחיקת ${item.text || "הפריט"}`}
                      title="מחיקה"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      )}

      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            role="status"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className={`fixed inset-x-4 bottom-[max(6.5rem,calc(env(safe-area-inset-bottom)+5rem))] z-[70] mx-auto max-w-sm rounded-2xl px-4 py-3 text-center text-[13px] font-extrabold shadow-xl ${
              toast.tone === "warn"
                ? "border border-amber-300 bg-amber-50 text-amber-900"
                : "border border-emerald-300 bg-emerald-50 text-emerald-800"
            }`}
          >
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>

      <DailyTaskNoteModal
        mode="backlog"
        task={noteTask}
        slot={0}
        onSave={(id, details) => updateBacklogTask(id, { text: details.text, notes: details.notes })}
        onClose={() => setNoteId(null)}
      />
    </div>
  );
}

interface BacklogRowProps {
  item: BacklogTask;
  onDragStart: () => void;
  onDragEnd: () => void;
  onToggle: () => void;
  onText: (text: string) => void;
  onNote: () => void;
  onDelete: () => void;
  onPromote: (target: "today" | "tomorrow") => void;
}

/** One spacious, sortable card. Only the grip starts a drag, so the input stays typable. */
function BacklogRow({ item, onDragStart, onDragEnd, onToggle, onText, onNote, onDelete, onPromote }: BacklogRowProps) {
  const controls = useDragControls();
  const [dragging, setDragging] = useState(false);
  const notes = item.notes?.trim() ?? "";
  const titled = item.text.trim().length > 0;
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
      whileDrag={{ scale: 1.02, boxShadow: "0px 8px 20px rgba(0,0,0,0.12)" }}
      transition={{ type: "spring", stiffness: 520, damping: 40 }}
      className={`relative rounded-2xl border border-slate-200/90 bg-white px-2 pb-2 pt-1.5 shadow-sm ${dragging ? "z-10" : ""}`}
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
          aria-label={`גרירה לשינוי סדר ${item.text || "הפריט"}`}
          title="גרור לשינוי סדר"
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onToggle}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-sm font-extrabold text-slate-400 hover:bg-emerald-50 hover:text-emerald-600"
          aria-label="סמן כהושלם"
        >
          V
        </button>
        <input
          value={item.text}
          onChange={(e) => onText(e.target.value)}
          placeholder="מה לזכור לעשות…"
          className="h-11 min-w-0 flex-1 bg-transparent text-[15px] font-semibold text-slate-800 outline-none"
        />
        <button
          type="button"
          onClick={onNote}
          className={`relative grid h-9 w-8 shrink-0 place-items-center rounded-xl transition-opacity ${
            notes
              ? "bg-amber-50 text-amber-600 ring-1 ring-amber-200"
              : "text-slate-500 opacity-40 hover:bg-slate-100 hover:opacity-90 focus-visible:opacity-100"
          }`}
          aria-label={notes ? `פתק של ${item.text || "הפריט"} (יש פתק)` : `הוספת פתק ל${item.text || "פריט"}`}
          title={notes ? "פתיחת הפתק" : "הוספת פתק"}
        >
          <FileText size={15} aria-hidden="true" />
          {notes && <span aria-hidden="true" className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-500" />}
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="grid h-10 w-8 shrink-0 place-items-center text-rose-400"
          aria-label={`מחיקת ${item.text || "הפריט"}`}
          title="מחיקה"
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
      {notes && (
        <button
          type="button"
          onClick={onNote}
          className="mb-1 block w-full truncate rounded-lg px-2 py-1 text-start text-[12px] font-medium text-slate-500 hover:bg-slate-50"
        >
          {notes.split("\n")[0]}
        </button>
      )}
      {titled && (
        <div className="grid grid-cols-2 gap-1.5 px-0.5">
          <button
            type="button"
            onClick={() => onPromote("today")}
            className="inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-amber-50/80 text-[11px] font-extrabold text-amber-800 hover:bg-amber-100"
          >
            <Sun size={13} aria-hidden="true" />
            העבר להיום
          </button>
          <button
            type="button"
            onClick={() => onPromote("tomorrow")}
            className="inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-indigo-50/80 text-[11px] font-extrabold text-indigo-800 hover:bg-indigo-100"
          >
            <Moon size={13} aria-hidden="true" />
            העבר למחר
          </button>
        </div>
      )}
    </Reorder.Item>
  );
}
