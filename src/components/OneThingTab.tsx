import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronLeft, Shuffle } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BUCKET_INTERVAL,
  getDueQueue,
  isWorldFilled,
  ladderOf,
  orderedWorldIds,
  purposeOf,
  withCategories,
  type DueQueue,
} from "../lib/oneThing";
import { useApp } from "../state/AppProvider";
import type { Bubble, Category, OneThingState, OneThingWorldEntry } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { OneThingWorldPage } from "./OneThingWorldPage";
import { daysLabel, StatusBadge, useNow } from "./oneThingParts";
import { LadderSection, PurposeSection } from "./PurposePriorityCards";

interface Toast {
  id: number;
  text: string;
}

export function OneThingTab() {
  const {
    snapshot,
    setPage,
    setDrill,
    updateOneThingWorld,
    markOneThingWorldReviewed,
    completeOneThingSetup,
    restaggerOneThing,
    updatePurposeCard,
    markPurposeCardReviewed,
    updatePriorityLadder,
    confirmPriorityLadder,
    flushOneThingSync,
  } = useApp();
  const now = useNow();
  const [openId, setOpenId] = useState<string | null>(null);
  const [restaggerOpen, setRestaggerOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | null>(null);

  const categories = snapshot.categories;
  const state: OneThingState = useMemo(() => withCategories(snapshot.oneThing, categories), [snapshot.oneThing, categories]);
  const queue = useMemo(() => getDueQueue(snapshot.oneThing, categories, now), [snapshot.oneThing, categories, now]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const order = useMemo(() => orderedWorldIds(categories), [categories]);
  const buckets = useMemo(
    () => ({
      personal: order.filter((id) => state.worlds[id]?.bucket !== "professional"),
      professional: order.filter((id) => state.worlds[id]?.bucket === "professional"),
    }),
    [order, state.worlds],
  );

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  // A world removed from the map (or by another device) closes its page.
  useEffect(() => {
    if (openId && !catById.has(openId)) setOpenId(null);
  }, [catById, openId]);

  const showToast = (text: string) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text });
    toastTimer.current = window.setTimeout(() => setToast(null), 3000);
  };

  const markReviewed = (id: string) => {
    const entry = state.worlds[id];
    markOneThingWorldReviewed(id);
    const name = catById.get(id)?.name.trim() ?? "העולם";
    showToast(`נשמר! הסקירה הבאה של ${name} בעוד ${daysLabel(entry?.intervalDays ?? BUCKET_INTERVAL.personal)}`);
  };

  const goToMap = (drill: Parameters<typeof setDrill>[0]) => {
    setDrill(drill);
    setPage(0);
  };

  const openCategory = openId ? catById.get(openId) : undefined;
  const openEntry = openId ? state.worlds[openId] : undefined;

  const renderCard = (id: string) => {
    const category = catById.get(id);
    const entry = state.worlds[id];
    if (!category || !entry) return null;
    return (
      <WorldSummaryCard
        key={id}
        category={category}
        entry={entry}
        setupDone={queue.setupDone}
        now={now}
        onOpen={() => setOpenId(id)}
      />
    );
  };

  return (
    <section className="relative h-full min-w-0 overflow-hidden">
      {/* Overview stays mounted (invisible) under an open world, so its scroll position survives. */}
      <div className={`flex h-full min-w-0 flex-col overflow-x-hidden ${openId ? "invisible" : ""}`} aria-hidden={openId ? true : undefined}>
        <div className="mx-auto w-full max-w-2xl px-3 pb-2">
          <div className="truncate text-[15px] font-extrabold text-slate-800">{snapshot.pageLabels.oneThing}</div>
          <div className="text-[11px] text-slate-400">מטרה ← עדיפות ← פרודוקטיביות</div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 scroll-clear no-scrollbar">
          <div className="mx-auto max-w-2xl space-y-3">
            <PurposeSection
              card={purposeOf(state)}
              now={now}
              onPatch={updatePurposeCard}
              onReviewed={() => {
                markPurposeCardReviewed();
                showToast("נשמר! הסקירה הבאה בעוד 90 ימים");
              }}
            />
            <LadderSection
              ladder={ladderOf(state)}
              now={now}
              onPatch={updatePriorityLadder}
              onConfirm={() => {
                confirmPriorityLadder();
                showToast("הסולם אושר לשבוע ✓");
              }}
            />

            <QueueCard
              queue={queue}
              catById={catById}
              onCompleteSetup={() => {
                completeOneThingSetup();
                showToast("ההקמה הושלמה — תאריכי הסקירה פוזרו ✓");
              }}
              onOpenWorld={setOpenId}
              onReviewed={markReviewed}
            />

            <BucketSection title='🌿 דלי אישי · "הולכים קצר"' subtitle={`כל ${BUCKET_INTERVAL.personal} יום — לשמור על היסודות`}>
              {buckets.personal.map(renderCard)}
            </BucketSection>

            <BucketSection
              title='🚀 דלי מקצועי-כלכלי · "הולכים ארוך"'
              subtitle={`כל ${BUCKET_INTERVAL.professional} יום — לרוץ על יעד אחד בלי לזגזג`}
            >
              {buckets.professional.map(renderCard)}
            </BucketSection>

            {queue.setupDone && (
              <div className="flex justify-center pb-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRestaggerOpen(true)}
                  className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-extrabold text-slate-400 hover:bg-white/70 hover:text-slate-600"
                >
                  <Shuffle size={12} aria-hidden="true" />
                  פזר מחדש תאריכים
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <AnimatePresence>
        {openId && openCategory && openEntry && (
          <motion.div
            key="world-page"
            className="absolute inset-0 z-20"
            initial={{ x: "-12%", opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "-12%", opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            <OneThingWorldPage
              category={openCategory}
              entry={openEntry}
              bubbles={snapshot.bubbles}
              setupDone={queue.setupDone}
              now={now}
              onBack={() => setOpenId(null)}
              onPatch={(patch) => updateOneThingWorld(openCategory.id, patch)}
              onReviewed={() => markReviewed(openCategory.id)}
              onPeekWorld={() => goToMap({ kind: "category", id: openCategory.id })}
              onOpenBubble={(bubble: Bubble) => goToMap({ kind: "bubble", id: bubble.parent_bubble_id ?? bubble.id })}
              onFlushSync={flushOneThingSync}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            role="status"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed inset-x-4 bottom-[max(6.5rem,calc(env(safe-area-inset-bottom)+5rem))] z-[70] mx-auto max-w-sm rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-center text-[13px] font-extrabold text-emerald-800 shadow-xl"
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
          showToast("התאריכים פוזרו מחדש ✓");
        }}
      />
    </section>
  );
}

function QueueCard({
  queue,
  catById,
  onCompleteSetup,
  onOpenWorld,
  onReviewed,
}: {
  queue: DueQueue;
  catById: Map<string, Category>;
  onCompleteSetup: () => void;
  onOpenWorld: (id: string) => void;
  onReviewed: (id: string) => void;
}) {
  const shell = "rounded-2xl border p-3 shadow-soft";
  if (!queue.setupDone) {
    const pct = queue.worldCount ? Math.round((queue.filledCount / queue.worldCount) * 100) : 0;
    return (
      <div className={`${shell} border-violet-200 bg-violet-50/60`}>
        <div className="text-[11px] font-extrabold text-violet-500">מה בתור עכשיו</div>
        <div className="mt-0.5 text-[14px] font-extrabold text-violet-950">הקמה ראשונית</div>
        <div className="mt-2 flex items-center gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-white ring-1 ring-violet-100">
            <div className="h-full rounded-full bg-violet-500 transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <span className="shrink-0 text-[11px] font-extrabold text-violet-700">
            {queue.filledCount}/{queue.worldCount} עולמות מולאו
          </span>
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-violet-900/80">
          פתח כל עולם וכתוב לו תמונה גדולה ודומינו אחד לתקופה. בסוף — פיזור אוטומטי של תאריכי הסקירה, כך שרק עולם אחד יגיע לתור בכל פעם.
        </p>
        <button
          type="button"
          onClick={onCompleteSetup}
          className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-full bg-violet-600 px-3 py-1.5 text-start text-[12px] font-extrabold text-white shadow-sm active:scale-95"
        >
          ✨ סיימתי הקמה — פזר תאריכים אוטומטית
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
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onOpenWorld(top.categoryId)}
            className="inline-flex h-9 items-center gap-1 rounded-full bg-rose-600 px-3 text-[12px] font-extrabold text-white shadow-sm active:scale-95"
          >
            פתח לסקירת עומק
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onReviewed(top.categoryId)}
            className="inline-flex h-9 items-center gap-1 rounded-full border border-rose-200 bg-white px-3 text-[12px] font-extrabold text-rose-700 active:scale-95"
          >
            <Check size={14} aria-hidden="true" />
            סמן כנבדק היום
          </button>
        </div>
      </div>
    );
  }
  const missing = queue.requiredCount - queue.filledCount;
  if (missing > 0)
    return (
      <div className={`${shell} border-violet-200 bg-violet-50/60`}>
        <div className="text-[14px] font-extrabold text-violet-950">
          מולאו {queue.filledCount}/{queue.requiredCount} עולמות
        </div>
        <p className="mt-1 text-[12px] text-violet-900/80">כתבו תמונה גדולה או דומינו בעולמות שעוד ריקים כדי להשלים את ההקמה.</p>
      </div>
    );
  const next = queue.nextUpcomingWorld;
  const nextCat = next ? catById.get(next.categoryId) : undefined;
  return (
    <div className={`${shell} border-emerald-200 bg-emerald-50/70`}>
      <div className="text-[14px] font-extrabold text-emerald-800">סקירות העולמות מעודכנות ✓</div>
      {next && nextCat && (
        <div className="mt-1 text-[12px] font-bold text-emerald-900/75">
          הבא בתור: <span style={{ color: nextCat.color }}>{nextCat.name.trim()}</span> · בעוד {daysLabel(next.daysLeft)}
        </div>
      )}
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

function WorldSummaryCard({
  category,
  entry,
  setupDone,
  now,
  onOpen,
}: {
  category: Category;
  entry: OneThingWorldEntry;
  setupDone: boolean;
  now: number;
  onOpen: () => void;
}) {
  const domino = entry.activeOneThing.trim();
  const big = entry.bigPicture.trim().replace(/\s+/g, " ");
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2 rounded-2xl border-s-4 bg-white px-3 py-2.5 text-start shadow-soft active:scale-[0.99]"
      style={{ borderInlineStartColor: category.color }}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[14px] font-extrabold text-slate-800">{category.name.trim()}</span>
          <StatusBadge entry={entry} setupDone={setupDone} now={now} />
        </div>
        {isWorldFilled(entry) ? (
          <div className="mt-1 space-y-0.5 text-[12px] leading-snug">
            <div className="truncate text-slate-700">
              {domino ? `🎯 ${domino}` : <span className="text-slate-400">🎯 טרם נבחר דומינו</span>}
            </div>
            {big && <div className="truncate text-slate-400">{big}</div>}
          </div>
        ) : (
          <div className="mt-1 text-[12px] text-slate-400">עוד לא מולא · הקש כדי להתחיל</div>
        )}
      </div>
      <ChevronLeft size={16} aria-hidden="true" className="shrink-0 text-slate-300" />
    </button>
  );
}
