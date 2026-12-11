import { AnimatePresence, motion } from "framer-motion";
import { CalendarClock, Check, ChevronDown, ExternalLink, Quote, Shuffle, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { tomorrowKey } from "../lib/daily";
import { todayKey } from "../lib/defaults";
import {
  BUCKET_INTERVAL,
  FOCUSING_QUESTION,
  getDueQueue,
  isWorldFilled,
  orderedWorldIds,
  reviewStatus,
  withCategories,
  type DueQueue,
  type WorldPatch,
} from "../lib/oneThing";
import { useApp } from "../state/AppProvider";
import type { Bubble, Category, OneThingBucket, OneThingState, OneThingWorldEntry } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

interface Toast {
  id: number;
  text: string;
  tone: "ok" | "warn";
}

const CADENCE_OPTIONS = [30, 45, 60, 90, 120, 180];

/** Re-renders every minute so countdowns stay right while the tab is open. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    const onShow = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);
  return now;
}

function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString("he-IL", { day: "numeric", month: "short", year: "2-digit" });
}

function dateInputValue(ms: number | null | undefined): string {
  if (typeof ms !== "number") return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function daysLabel(n: number): string {
  return n === 1 ? "יום אחד" : `${n} ימים`;
}

/** Textarea that grows with its content (no inner scrollbars on mobile). */
function GrowArea({
  value,
  onChange,
  placeholder,
  label,
  minRows = 2,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  minRows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      dir="auto"
      rows={minRows}
      value={value}
      aria-label={label}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="block w-full resize-none overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[14px] leading-relaxed text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
    />
  );
}

function StatusBadge({ entry, setupDone, now }: { entry: OneThingWorldEntry; setupDone: boolean; now: number }) {
  const status = reviewStatus(entry, now);
  if (status.kind === "pending")
    return (
      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-extrabold text-slate-500">
        {setupDone ? "ללא תאריך" : "ממתין להקמה"}
      </span>
    );
  if (status.kind === "due")
    return (
      <span className="relative shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-extrabold text-rose-700 ring-1 ring-rose-200">
        <span aria-hidden="true" className="absolute -left-0.5 -top-0.5 h-2 w-2 animate-ping rounded-full bg-rose-400/70" />
        בתור לסקירה!
      </span>
    );
  const warm = status.daysLeft <= 3;
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
        warm ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200" : "bg-sky-50 text-sky-700"
      }`}
    >
      עוד {daysLabel(status.daysLeft)}
    </span>
  );
}

export function OneThingTab() {
  const {
    snapshot,
    setPage,
    setDrill,
    updateOneThingWorld,
    updateWeeklyFocus,
    markOneThingWeeklyPlanned,
    markOneThingWorldReviewed,
    completeOneThingSetup,
    restaggerOneThing,
    setWeeklyFocusFromWorld,
    sendWeeklyFocusToDaily,
  } = useApp();
  const now = useNow();
  const [questionOpen, setQuestionOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [restaggerOpen, setRestaggerOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | null>(null);
  const sending = useRef(false);
  const cardRefs = useRef(new Map<string, HTMLElement>());

  const categories = snapshot.categories;
  const state: OneThingState = useMemo(() => withCategories(snapshot.oneThing, categories), [snapshot.oneThing, categories]);
  const queue = useMemo(() => getDueQueue(snapshot.oneThing, categories, now), [snapshot.oneThing, categories, now]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const order = useMemo(() => orderedWorldIds(categories), [categories]);
  const buckets = useMemo(() => {
    const personal = order.filter((id) => state.worlds[id]?.bucket !== "professional");
    const professional = order.filter((id) => state.worlds[id]?.bucket === "professional");
    return { personal, professional };
  }, [order, state.worlds]);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const showToast = (text: string, tone: Toast["tone"]) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  };

  const sendToDaily = (target: "today" | "tomorrow") => {
    if (sending.current) return;
    sending.current = true;
    window.setTimeout(() => {
      sending.current = false;
    }, 500);
    const outcome = sendWeeklyFocusToDaily(target === "today" ? todayKey() : tomorrowKey());
    if (outcome === "ok") showToast(target === "today" ? "נוסף למשימות היום ✓" : "נוסף לתכנון למחר ✓", "ok");
    else if (outcome === "full")
      showToast(
        target === "today" ? "כל 6 המשימות להיום מלאות — פנה מקום כדי להוסיף" : "כל 6 המשימות למחר מלאות — פנה מקום כדי להוסיף",
        "warn",
      );
    else if (outcome === "duplicate") showToast(target === "today" ? "כבר נמצא במשימות היום" : "כבר נמצא בתכנון למחר", "warn");
  };

  const openWorld = (id: string) => {
    setOpenId(id);
    window.setTimeout(() => cardRefs.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  const openInMap = (bubble: Bubble) => {
    setDrill({ kind: "bubble", id: bubble.parent_bubble_id ?? bubble.id });
    setPage(0);
  };

  const weekly = state.weeklyFocus;
  const weeklyWorld = weekly.sourceCategoryId ? catById.get(weekly.sourceCategoryId) : undefined;

  return (
    <section className="flex h-full min-w-0 flex-col overflow-x-hidden">
      <div className="px-3 pb-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[15px] font-extrabold text-slate-800">{snapshot.pageLabels.oneThing}</div>
            <div className="text-[11px] text-slate-400">בהירות ופוקוס · עולם אחד בכל פעם</div>
          </div>
          <button
            type="button"
            onClick={() => setQuestionOpen((v) => !v)}
            aria-expanded={questionOpen}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50/80 px-2.5 text-[11px] font-extrabold text-indigo-700"
          >
            <Quote size={12} aria-hidden="true" />
            שאלת המיקוד
            <ChevronDown size={12} className={`transition-transform ${questionOpen ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
        </div>
        <AnimatePresence initial={false}>
          {questionOpen && (
            <motion.p
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="mt-2 overflow-hidden rounded-xl border-s-4 border-indigo-400 bg-white/80 px-3 py-2 text-[13px] font-bold italic leading-relaxed text-slate-700"
            >
              ״{FOCUSING_QUESTION}״
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-3 scroll-clear no-scrollbar">
        {/* Card A — weekly focus */}
        <div className="rounded-2xl border border-indigo-200/70 bg-gradient-to-b from-white to-indigo-50/40 p-3 shadow-soft">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
            <div className="text-[13px] font-extrabold text-indigo-900">🎯 הדבר האחד של השבוע</div>
            <label className="inline-flex min-w-0 items-center gap-1 text-[11px] font-bold text-slate-500">
              <span className="shrink-0">משרת את:</span>
              <select
                value={weekly.sourceCategoryId ?? ""}
                onChange={(e) => updateWeeklyFocus({ sourceCategoryId: e.target.value || null })}
                className="h-7 max-w-[9.5rem] truncate rounded-full border border-slate-200 bg-white px-2 text-[11px] font-extrabold text-slate-700 outline-none"
                style={weeklyWorld ? { color: weeklyWorld.color } : undefined}
              >
                <option value="">ללא עולם</option>
                {order.map((id) => (
                  <option key={id} value={id}>
                    {catById.get(id)?.name.trim()}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <GrowArea
            value={weekly.text}
            onChange={(text) => updateWeeklyFocus({ text })}
            label="הדבר האחד של השבוע"
            placeholder="מה הדבר האחד שאם אעשה אותו השבוע — הכל יהיה קל יותר?"
          />
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!weekly.text.trim()}
              onClick={() => sendToDaily("today")}
              className="inline-flex h-9 items-center gap-1 rounded-full bg-slate-900 px-3 text-[12px] font-extrabold text-white shadow-sm active:scale-95 disabled:opacity-40"
            >
              ⬆️ שלח למשימות היום
            </button>
            <button
              type="button"
              disabled={!weekly.text.trim()}
              onClick={() => sendToDaily("tomorrow")}
              className="inline-flex h-9 items-center rounded-full border border-slate-200 bg-white px-3 text-[12px] font-extrabold text-slate-600 active:scale-95 disabled:opacity-40"
            >
              למחר
            </button>
          </div>
        </div>

        {/* Card B — what's next */}
        <QueueCard
          queue={queue}
          state={state}
          catById={catById}
          onCompleteSetup={completeOneThingSetup}
          onWeeklyDone={() => {
            markOneThingWeeklyPlanned();
            showToast("תכנון שבועי נרשם ✓", "ok");
          }}
          onOpenWorld={openWorld}
          onReviewed={(id) => {
            markOneThingWorldReviewed(id);
            showToast("נרשם כנבדק היום ✓", "ok");
          }}
        />

        <BucketSection
          title='🌿 דלי אישי · "הולכים קצר"'
          subtitle={`בדיקת עומק כל ${BUCKET_INTERVAL.personal} יום — לשמור על היסודות`}
        >
          {buckets.personal.map((id) => (
            <WorldCard
              key={id}
              category={catById.get(id)}
              entry={state.worlds[id]}
              bubbles={snapshot.bubbles}
              setupDone={queue.setupDone}
              now={now}
              open={openId === id}
              cardRef={(el) => (el ? cardRefs.current.set(id, el) : cardRefs.current.delete(id))}
              onToggle={() => setOpenId(openId === id ? null : id)}
              onPatch={(patch) => updateOneThingWorld(id, patch)}
              onReviewed={() => {
                markOneThingWorldReviewed(id);
                showToast("נרשם כנבדק היום ✓", "ok");
              }}
              onMakeWeekly={() => {
                setWeeklyFocusFromWorld(id);
                showToast("הוגדר כהדבר האחד של השבוע ✓", "ok");
              }}
              onOpenInMap={openInMap}
            />
          ))}
        </BucketSection>

        <BucketSection
          title='🚀 דלי מקצועי-כלכלי · "הולכים ארוך"'
          subtitle={`בדיקת עומק כל ${BUCKET_INTERVAL.professional} יום — לרוץ על יעד אחד בלי לזגזג`}
        >
          {buckets.professional.map((id) => (
            <WorldCard
              key={id}
              category={catById.get(id)}
              entry={state.worlds[id]}
              bubbles={snapshot.bubbles}
              setupDone={queue.setupDone}
              now={now}
              open={openId === id}
              cardRef={(el) => (el ? cardRefs.current.set(id, el) : cardRefs.current.delete(id))}
              onToggle={() => setOpenId(openId === id ? null : id)}
              onPatch={(patch) => updateOneThingWorld(id, patch)}
              onReviewed={() => {
                markOneThingWorldReviewed(id);
                showToast("נרשם כנבדק היום ✓", "ok");
              }}
              onMakeWeekly={() => {
                setWeeklyFocusFromWorld(id);
                showToast("הוגדר כהדבר האחד של השבוע ✓", "ok");
              }}
              onOpenInMap={openInMap}
            />
          ))}
        </BucketSection>

        {queue.setupDone && (
          <div className="flex justify-center pb-2 pt-1">
            <button
              type="button"
              onClick={() => setRestaggerOpen(true)}
              className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-extrabold text-slate-400 hover:bg-white/70 hover:text-slate-600"
            >
              <Shuffle size={12} aria-hidden="true" />
              פזר מחדש תאריכים (Stagger)
            </button>
          </div>
        )}
      </div>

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

      <ConfirmDialog
        open={restaggerOpen}
        tone="warning"
        title="לפזר מחדש את תאריכי הסקירה?"
        body="כל העולמות יקבלו תאריך סקירה חדש מהיום, בפיזור שווה, כך שרק עולם אחד יגיע לתור בכל פעם. התוכן לא משתנה."
        confirmLabel="פזר מחדש"
        onCancel={() => setRestaggerOpen(false)}
        onConfirm={() => {
          restaggerOneThing();
          setRestaggerOpen(false);
          showToast("התאריכים פוזרו מחדש ✓", "ok");
        }}
      />
    </section>
  );
}

function QueueCard({
  queue,
  state,
  catById,
  onCompleteSetup,
  onWeeklyDone,
  onOpenWorld,
  onReviewed,
}: {
  queue: DueQueue;
  state: OneThingState;
  catById: Map<string, Category>;
  onCompleteSetup: () => void;
  onWeeklyDone: () => void;
  onOpenWorld: (id: string) => void;
  onReviewed: (id: string) => void;
}) {
  const shell = "rounded-2xl border p-3 shadow-soft";
  if (!queue.setupDone) {
    const pct = queue.worldCount ? Math.round((queue.filledCount / queue.worldCount) * 100) : 0;
    return (
      <div className={`${shell} border-violet-200 bg-violet-50/60`}>
        <div className="text-[11px] font-extrabold text-violet-500">מה בתור עכשיו</div>
        <div className="mt-0.5 text-[14px] font-extrabold text-violet-950">
          הקמה ראשונית (שעה אחת ל-{queue.worldCount} העולמות)
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-white ring-1 ring-violet-100">
            <div className="h-full rounded-full bg-violet-500 transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <span className="shrink-0 text-[11px] font-extrabold text-violet-700">
            {queue.filledCount}/{queue.worldCount} עולמות מולאו
          </span>
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-violet-900/80">
          מלא לכל עולם תמונה גדולה, דבר אחד לתקופה וצעד קטן. בסוף — פיזור אוטומטי של תאריכי הסקירה כדי שהעולמות לא יתנגשו.
        </p>
        <button
          type="button"
          onClick={onCompleteSetup}
          className="mt-2 inline-flex h-9 items-center gap-1 rounded-full bg-violet-600 px-3 text-[12px] font-extrabold text-white shadow-sm active:scale-95"
        >
          <Sparkles size={14} aria-hidden="true" />
          סיימתי הקמה — פזר תאריכים אוטומטית
        </button>
      </div>
    );
  }
  if (queue.isWeeklyDue) {
    return (
      <div className={`${shell} border-amber-200 bg-amber-50/70`}>
        <div className="text-[11px] font-extrabold text-amber-600">מה בתור עכשיו</div>
        <div className="mt-0.5 text-[14px] font-extrabold text-amber-950">
          תכנון שבועי (20 דקות)
          {queue.weeklyOverdueDays > 0 && (
            <span className="ms-1.5 text-[11px] font-bold text-amber-700">· באיחור {daysLabel(queue.weeklyOverdueDays)}</span>
          )}
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-amber-900/80">
          אל תפתח מחדש את התמונה הגדולה — בחר רק את הדבר האחד לשבוע הקרוב.
        </p>
        <button
          type="button"
          onClick={onWeeklyDone}
          className="mt-2 inline-flex h-9 items-center gap-1 rounded-full bg-amber-500 px-3 text-[12px] font-extrabold text-white shadow-sm active:scale-95"
        >
          <Check size={14} aria-hidden="true" />
          בוצע תכנון שבועי
        </button>
      </div>
    );
  }
  const top = queue.dueWorlds[0];
  if (top) {
    const cat = catById.get(top.categoryId);
    return (
      <div className={`${shell} border-rose-200 bg-rose-50/60`}>
        <div className="text-[11px] font-extrabold text-rose-500">מה בתור עכשיו</div>
        <div className="mt-0.5 text-[14px] font-extrabold text-rose-950">
          סקירת עומק (30 דק׳): <span style={{ color: cat?.color }}>{cat?.name.trim() ?? "עולם"}</span>
        </div>
        <p className="mt-1 text-[12px] text-rose-900/75">
          {top.overdueDays > 0 ? `באיחור ${daysLabel(top.overdueDays)}` : "הגיע היום"}
          {queue.dueWorlds.length > 1 ? ` · עוד ${queue.dueWorlds.length - 1} ממתינים אחריו` : ""}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onReviewed(top.categoryId)}
            className="inline-flex h-9 items-center gap-1 rounded-full bg-rose-600 px-3 text-[12px] font-extrabold text-white shadow-sm active:scale-95"
          >
            <Check size={14} aria-hidden="true" />
            סמן כנבדק היום
          </button>
          <button
            type="button"
            onClick={() => onOpenWorld(top.categoryId)}
            className="inline-flex h-9 items-center rounded-full border border-rose-200 bg-white px-3 text-[12px] font-extrabold text-rose-700 active:scale-95"
          >
            פתח את העולם
          </button>
        </div>
      </div>
    );
  }
  const next = queue.nextUpcomingWorld;
  const nextCat = next ? catById.get(next.categoryId) : undefined;
  return (
    <div className={`${shell} border-emerald-200 bg-emerald-50/70`}>
      <div className="text-[14px] font-extrabold text-emerald-800">הכל מעודכן ✓</div>
      <div className="mt-1 space-y-0.5 text-[12px] font-bold text-emerald-900/75">
        <div>
          תכנון שבועי הבא בעוד {daysLabel(queue.weeklyDaysLeft)}
          {state.weeklyFocus.lastPlannedAt ? ` · אחרון ${shortDate(state.weeklyFocus.lastPlannedAt)}` : ""}
        </div>
        {next && nextCat && (
          <div>
            הבא בתור: <span style={{ color: nextCat.color }}>{nextCat.name.trim()}</span> בעוד {daysLabel(next.daysLeft)}
          </div>
        )}
      </div>
    </div>
  );
}

function BucketSection({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <section className="space-y-2 pt-1">
      <div className="px-1">
        <h3 className="text-[13px] font-extrabold text-slate-700">{title}</h3>
        <p className="text-[11px] text-slate-400">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}

function bubbleLabel(bubble: Bubble): string {
  return bubble.title.trim() || "(ללא כותרת)";
}

function WorldCard({
  category,
  entry,
  bubbles,
  setupDone,
  now,
  open,
  cardRef,
  onToggle,
  onPatch,
  onReviewed,
  onMakeWeekly,
  onOpenInMap,
}: {
  category: Category | undefined;
  entry: OneThingWorldEntry | undefined;
  bubbles: Bubble[];
  setupDone: boolean;
  now: number;
  open: boolean;
  cardRef: (el: HTMLElement | null) => void;
  onToggle: () => void;
  onPatch: (patch: WorldPatch) => void;
  onReviewed: () => void;
  onMakeWeekly: () => void;
  onOpenInMap: (bubble: Bubble) => void;
}) {
  const tree = useMemo(() => {
    if (!category) return [];
    const live = bubbles.filter((b) => b.category_id === category.id && !b.archived);
    return live
      .filter((b) => !b.parent_bubble_id)
      .map((sub) => ({ sub, items: live.filter((b) => b.parent_bubble_id === sub.id) }));
  }, [bubbles, category]);
  if (!category || !entry) return null;
  const linked = entry.activeBubbleId ? bubbles.find((b) => b.id === entry.activeBubbleId) : undefined;
  const filled = isWorldFilled(entry);
  const bucketLabel: Record<OneThingBucket, string> = { personal: "אישי", professional: "מקצועי" };
  const cadenceOptions = CADENCE_OPTIONS.includes(entry.intervalDays)
    ? CADENCE_OPTIONS
    : [...CADENCE_OPTIONS, entry.intervalDays].sort((a, b) => a - b);

  return (
    <article
      ref={cardRef}
      className="scroll-mt-2 overflow-hidden rounded-2xl border-s-4 bg-white shadow-soft"
      style={{ borderInlineStartColor: category.color }}
    >
      <button type="button" onClick={onToggle} aria-expanded={open} className="block w-full px-3 py-2.5 text-start">
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[14px] font-extrabold text-slate-800">{category.name.trim()}</span>
          <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
            {bucketLabel[entry.bucket]}
          </span>
          <StatusBadge entry={entry} setupDone={setupDone} now={now} />
          <ChevronDown size={15} className={`shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </div>
        {!open && (
          <div className="mt-1 space-y-0.5 text-[12px] leading-snug">
            {filled ? (
              <>
                <div className="truncate text-slate-700">
                  <span className="font-extrabold text-slate-400">🎯 </span>
                  {entry.activeOneThing.trim() || <span className="text-slate-400">טרם נבחר דבר אחד</span>}
                </div>
                <div className="truncate text-slate-600">
                  <span className="font-extrabold text-slate-400">⚡ </span>
                  {entry.smallFocus.trim() || <span className="text-slate-400">אין צעד קטן</span>}
                </div>
              </>
            ) : (
              <div className="text-slate-400">עוד לא מולא · הקש כדי להתחיל</div>
            )}
          </div>
        )}
      </button>

      {open && (
        <div className="space-y-3 border-t border-slate-100 px-3 pb-3 pt-2.5">
          <div className="space-y-1">
            <div className="text-[12px] font-extrabold text-slate-600">🧭 תמונה גדולה</div>
            <GrowArea
              value={entry.bigPicture}
              onChange={(bigPicture) => onPatch({ bigPicture })}
              label="תמונה גדולה"
              placeholder="לאן העולם הזה הולך בטווח הארוך?"
              minRows={3}
            />
          </div>

          <div className="space-y-1">
            <div className="text-[12px] font-extrabold text-slate-600">🎯 הדבר האחד של התקופה</div>
            <GrowArea
              value={entry.activeOneThing}
              onChange={(activeOneThing) => onPatch({ activeOneThing })}
              label="הדבר האחד של התקופה"
              placeholder="דומינו אחד בלבד לתקופה הזו"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value=""
                onChange={(e) => {
                  const picked = bubbles.find((b) => b.id === e.target.value);
                  if (picked) onPatch({ activeBubbleId: picked.id, activeOneThing: picked.title.trim() });
                }}
                aria-label="בחר מתוך העולם"
                className="h-8 max-w-full rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-extrabold text-slate-600 outline-none"
              >
                <option value="">בחר מתוך העולם…</option>
                {tree.map(({ sub, items }) => (
                  <optgroup key={sub.id} label={bubbleLabel(sub)}>
                    <option value={sub.id}>🫧 {bubbleLabel(sub)} (כל התת-עולם)</option>
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {bubbleLabel(item)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {linked && (
                <span className="inline-flex h-8 max-w-full items-center gap-1 rounded-full bg-indigo-50 ps-2.5 pe-1 text-[11px] font-extrabold text-indigo-700">
                  <button
                    type="button"
                    onClick={() => onOpenInMap(linked)}
                    className="inline-flex min-w-0 items-center gap-1"
                  >
                    <span className="truncate">פתח בעולם</span>
                    <ExternalLink size={11} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPatch({ activeBubbleId: null })}
                    aria-label="ניתוק הקישור"
                    className="grid h-6 w-6 place-items-center rounded-full text-indigo-400 hover:bg-indigo-100"
                  >
                    <X size={12} />
                  </button>
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[12px] font-extrabold text-slate-600">⚡ הצעד הקטן עכשיו</div>
            <GrowArea
              value={entry.smallFocus}
              onChange={(smallFocus) => onPatch({ smallFocus })}
              label="הצעד הקטן עכשיו"
              placeholder="הפעולה הקונקרטית הבאה לשבוע / לחודש"
            />
            <button
              type="button"
              disabled={!entry.smallFocus.trim()}
              onClick={onMakeWeekly}
              className="inline-flex h-8 items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-extrabold text-indigo-700 active:scale-95 disabled:opacity-40"
            >
              הגדר כהדבר האחד של השבוע
            </button>
          </div>

          <div className="space-y-2 rounded-xl bg-slate-50 p-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-bold text-slate-500">
              <span>נבדק לאחרונה: {entry.lastReviewedAt ? shortDate(entry.lastReviewedAt) : "טרם נבדק"}</span>
              <label className="inline-flex items-center gap-1">
                כל
                <select
                  value={entry.intervalDays}
                  onChange={(e) => onPatch({ intervalDays: Number(e.target.value) })}
                  className="h-7 rounded-lg border border-slate-200 bg-white px-1 text-[11px] font-extrabold text-slate-700 outline-none"
                >
                  {cadenceOptions.map((days) => (
                    <option key={days} value={days}>
                      {days}
                    </option>
                  ))}
                </select>
                יום
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <div role="radiogroup" aria-label="דלי" className="inline-flex rounded-full bg-white p-0.5 ring-1 ring-slate-200">
                {(["personal", "professional"] as const).map((bucket) => (
                  <button
                    key={bucket}
                    type="button"
                    role="radio"
                    aria-checked={entry.bucket === bucket}
                    onClick={() => onPatch({ bucket })}
                    className={`h-7 rounded-full px-2.5 text-[11px] font-extrabold ${
                      entry.bucket === bucket ? "bg-slate-800 text-white" : "text-slate-500"
                    }`}
                  >
                    {bucketLabel[bucket]}
                  </button>
                ))}
              </div>
              <label className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
                <CalendarClock size={12} aria-hidden="true" />
                סקירה הבאה
                <input
                  type="date"
                  value={dateInputValue(entry.nextReviewAt)}
                  onChange={(e) => {
                    const [y, m, d] = e.target.value.split("-").map(Number);
                    onPatch({ nextReviewAt: y && m && d ? new Date(y, m - 1, d).getTime() : null });
                  }}
                  className="h-7 rounded-lg border border-slate-200 bg-white px-1 text-[11px] font-extrabold text-slate-700 outline-none"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={onReviewed}
              className="inline-flex h-9 w-full items-center justify-center gap-1 rounded-full bg-emerald-600 text-[12px] font-extrabold text-white shadow-sm active:scale-[0.98]"
            >
              <Check size={14} aria-hidden="true" />
              סמן כנבדק היום
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
