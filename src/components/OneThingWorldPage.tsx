import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, CalendarClock, Check, ChevronDown, ExternalLink, Quote, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BUCKET_INTERVAL, focusingQuestion } from "../lib/oneThing";
import type { Bubble, Category, OneThingBucket, OneThingWorldEntry } from "../types";
import { dateInputValue, daysLabel, shortDate, StatusBadge, useDraft } from "./oneThingParts";
import type { WorldPatch } from "../lib/oneThing";

const INTERVAL_CHIPS = [30, 60, 90] as const;
const BUCKET_LABEL: Record<OneThingBucket, string> = { personal: "אישי", professional: "מקצועי" };

interface OneThingWorldPageProps {
  category: Category;
  entry: OneThingWorldEntry;
  bubbles: Bubble[];
  setupDone: boolean;
  now: number;
  onBack: () => void;
  onPatch: (patch: WorldPatch) => void;
  onReviewed: () => void;
  onPeekWorld: () => void;
  onOpenBubble: (bubble: Bubble) => void;
  /** Sends any pending edit to the cloud now. */
  onFlushSync: () => void;
}

function bubbleLabel(bubble: Bubble): string {
  return bubble.title.trim() || "(ללא כותרת)";
}

/** Long-form writing area that grows with its text (no inner scrollbar on mobile). */
function AutoGrowTextarea({
  value,
  onChange,
  onBlur,
  placeholder,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  placeholder: string;
  label: string;
  className: string;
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
      value={value}
      aria-label={label}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      className={`block w-full resize-none overflow-hidden outline-none placeholder:text-slate-400 ${className}`}
    />
  );
}

function SavedMark({ saving }: { saving: boolean }) {
  return (
    <span aria-live="polite" className={`text-[11px] font-bold ${saving ? "text-slate-400" : "text-emerald-600"}`}>
      {saving ? "שומר…" : "נשמר ✓"}
    </span>
  );
}

export function OneThingWorldPage({
  category,
  entry,
  bubbles,
  setupDone,
  now,
  onBack,
  onPatch,
  onReviewed,
  onPeekWorld,
  onOpenBubble,
  onFlushSync,
}: OneThingWorldPageProps) {
  const worldName = category.name.trim();
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;
  const big = useDraft(entry.bigPicture, (bigPicture) => onPatchRef.current({ bigPicture }));
  const domino = useDraft(entry.activeOneThing, (activeOneThing) => onPatchRef.current({ activeOneThing }));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [intervalText, setIntervalText] = useState(String(entry.intervalDays));
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => setIntervalText(String(entry.intervalDays)), [entry.intervalDays]);

  // Refs so the unmount / hide flush always reaches the latest drafts.
  const flushers = useRef({ big: big.flush, domino: domino.flush, sync: onFlushSync });
  flushers.current = { big: big.flush, domino: domino.flush, sync: onFlushSync };
  const flushAll = useCallback(() => {
    flushers.current.big();
    flushers.current.domino();
    flushers.current.sync();
  }, []);

  // Zero lost characters: commit on app hide and when the page goes away.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flushAll();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flushAll);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flushAll);
      flushAll();
    };
  }, [flushAll]);

  const back = useCallback(() => {
    flushAll();
    onBack();
  }, [flushAll, onBack]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector("[role='dialog'], [role='alertdialog']")) return;
      e.preventDefault();
      back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back]);

  useEffect(() => {
    scrollerRef.current?.scrollTo({ top: 0 });
  }, [category.id]);

  const tree = useMemo(() => {
    const live = bubbles.filter((b) => b.category_id === category.id && !b.archived);
    return live
      .filter((b) => !b.parent_bubble_id)
      .map((sub) => ({ sub, items: live.filter((b) => b.parent_bubble_id === sub.id) }));
  }, [bubbles, category.id]);
  const linked = entry.activeBubbleId ? bubbles.find((b) => b.id === entry.activeBubbleId) : undefined;

  const pick = (bubble: Bubble) => {
    const title = bubble.title.trim();
    domino.replace(title);
    onPatch({ activeBubbleId: bubble.id, activeOneThing: title });
    setPickerOpen(false);
  };

  const commitInterval = (raw: string) => {
    const n = Math.round(Number(raw));
    if (Number.isFinite(n) && n >= 1 && n <= 3650) {
      if (n !== entry.intervalDays) onPatch({ intervalDays: n });
    } else setIntervalText(String(entry.intervalDays));
  };

  const accent = category.color;

  return (
    <div ref={scrollerRef} className="h-full overflow-y-auto overflow-x-hidden bg-slate-50 scroll-clear no-scrollbar">
      {/* Sticky top bar (the keyboard controller keeps focused fields below it). */}
      <div className="sticky top-0 z-10 border-b border-slate-200/70 bg-slate-50/95 px-3 py-2 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center gap-2">
          <button
            type="button"
            onClick={back}
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-white px-3 text-[12px] font-extrabold text-slate-700 shadow-sm ring-1 ring-slate-200 active:scale-95"
          >
            <ArrowRight size={14} aria-hidden="true" />
            חזרה לכל העולמות
          </button>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: accent }} />
            <h2 className="min-w-0 truncate text-[14px] font-extrabold text-slate-800">{worldName}</h2>
            <StatusBadge entry={entry} setupDone={setupDone} now={now} />
          </div>
        </div>
        <div className="mx-auto mt-1 flex max-w-2xl justify-end">
          <button
            type="button"
            onClick={() => {
              flushAll();
              onPeekWorld();
            }}
            className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-extrabold text-slate-500 hover:bg-white"
          >
            הצץ בעולם
            <ExternalLink size={11} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-2xl space-y-4 px-3 pt-3">
        {/* Focusing question */}
        <blockquote
          className="flex gap-2 rounded-2xl border-s-4 bg-white/70 px-3 py-2.5 text-[13px] font-bold italic leading-relaxed text-slate-700"
          style={{ borderInlineStartColor: accent }}
        >
          <Quote size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-slate-400" />
          <span>״{focusingQuestion(worldName)}״</span>
        </blockquote>

        {/* Centerpiece: the big picture */}
        <section
          className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-soft"
          style={{ borderTopColor: accent, borderTopWidth: 3 }}
        >
          <div className="flex items-center justify-between gap-2 px-4 pt-3">
            <h3 className="text-[14px] font-extrabold text-slate-800">🧭 התמונה הגדולה</h3>
            <SavedMark saving={big.saving} />
          </div>
          <AutoGrowTextarea
            value={big.value}
            onChange={big.change}
            onBlur={big.flush}
            label={`התמונה הגדולה של ${worldName}`}
            placeholder={`כתוב כאן את הכיוון ארוך הטווח שלך ב${worldName}, מה באמת חשוב לך, ואיך נראה היעד הגדול...`}
            className="min-h-[220px] bg-transparent p-4 text-base leading-relaxed text-slate-800 sm:min-h-[280px]"
          />
        </section>

        {/* Active domino */}
        <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-extrabold text-slate-800">🎯 הדומינו הפעיל לתקופה</h3>
            <SavedMark saving={domino.saving} />
          </div>
          <p className="text-[12px] leading-relaxed text-slate-500">
            תת-נושא או יעד אחד בלבד שבפוקוס ב-{entry.intervalDays} הימים הקרובים (השאר נשארים בתחזוקה).
          </p>
          <input
            type="text"
            dir="auto"
            enterKeyHint="done"
            value={domino.value}
            onChange={(e) => domino.change(e.target.value)}
            onBlur={domino.flush}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            aria-label="הדומינו הפעיל לתקופה"
            placeholder="דומינו אחד בלבד לתקופה הזו"
            className="block h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-base text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              aria-expanded={pickerOpen}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 text-[12px] font-extrabold text-slate-600 active:scale-95"
            >
              בחר מתוך העולם
              <ChevronDown size={12} className={`transition-transform ${pickerOpen ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
            {linked && (
              <span className="inline-flex h-8 min-w-0 max-w-full items-center gap-1 rounded-full bg-indigo-50 ps-2.5 pe-1 text-[12px] font-extrabold text-indigo-700">
                <button
                  type="button"
                  onClick={() => {
                    flushAll();
                    onOpenBubble(linked);
                  }}
                  className="inline-flex min-w-0 items-center gap-1"
                >
                  <span className="truncate">פתח פריט</span>
                  <ExternalLink size={11} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onPatch({ activeBubbleId: null })}
                  aria-label="ניתוק הקישור לפריט"
                  className="grid h-6 w-6 place-items-center rounded-full text-indigo-400 hover:bg-indigo-100"
                >
                  <X size={12} />
                </button>
              </span>
            )}
          </div>
          <AnimatePresence initial={false}>
            {pickerOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="max-h-72 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-2">
                  {tree.length === 0 && <p className="px-1 py-2 text-[12px] text-slate-400">אין עדיין תתי-עולמות בעולם הזה.</p>}
                  {tree.map(({ sub, items }) => (
                    <div key={sub.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => pick(sub)}
                        className={`inline-flex min-h-8 max-w-full items-center rounded-full px-2.5 text-start text-[12px] font-extrabold ${
                          entry.activeBubbleId === sub.id ? "bg-slate-800 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"
                        }`}
                      >
                        <span className="truncate">🫧 {bubbleLabel(sub)}</span>
                      </button>
                      {items.length > 0 && (
                        <div className="flex flex-wrap gap-1 ps-3">
                          {items.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => pick(item)}
                              className={`inline-flex min-h-7 max-w-full items-center rounded-full px-2 text-start text-[11px] font-bold ${
                                entry.activeBubbleId === item.id
                                  ? "bg-indigo-600 text-white"
                                  : "bg-white text-slate-600 ring-1 ring-slate-200"
                              }`}
                            >
                              <span className="truncate">{bubbleLabel(item)}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Review cadence & completion */}
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-soft">
          <div className="grid grid-cols-2 gap-2 text-[12px]">
            <div className="rounded-xl bg-slate-50 px-3 py-2">
              <div className="font-bold text-slate-400">נבדק לאחרונה</div>
              <div className="font-extrabold text-slate-700">
                {entry.lastReviewedAt ? shortDate(entry.lastReviewedAt) : "טרם נבדק"}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2">
              <div className="font-bold text-slate-400">סקירה הבאה</div>
              <div className="font-extrabold text-slate-700">{entry.nextReviewAt ? shortDate(entry.nextReviewAt) : "לא נקבעה"}</div>
            </div>
          </div>

          <div className="space-y-2.5 text-[12px] font-bold text-slate-500">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-16 shrink-0">דלי</span>
              <div role="radiogroup" aria-label="דלי" className="inline-flex rounded-full bg-slate-50 p-0.5 ring-1 ring-slate-200">
                {(["personal", "professional"] as const).map((bucket) => (
                  <button
                    key={bucket}
                    type="button"
                    role="radio"
                    aria-checked={entry.bucket === bucket}
                    onClick={() => entry.bucket !== bucket && onPatch({ bucket })}
                    className={`h-8 rounded-full px-3 text-[12px] font-extrabold ${
                      entry.bucket === bucket ? "bg-slate-800 text-white" : "text-slate-500"
                    }`}
                  >
                    {BUCKET_LABEL[bucket]} · {BUCKET_INTERVAL[bucket]}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="w-16 shrink-0">כל כמה ימים</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={3650}
                value={intervalText}
                onChange={(e) => setIntervalText(e.target.value)}
                onBlur={(e) => commitInterval(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                aria-label="מרווח סקירה בימים"
                className="h-9 w-20 rounded-xl border border-slate-200 bg-slate-50 px-2 text-center text-base font-extrabold text-slate-700 outline-none focus:border-indigo-300 focus:bg-white"
              />
              <div className="flex gap-1">
                {INTERVAL_CHIPS.map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => {
                      setIntervalText(String(days));
                      if (days !== entry.intervalDays) onPatch({ intervalDays: days });
                    }}
                    className={`h-8 rounded-full px-2.5 text-[12px] font-extrabold ${
                      entry.intervalDays === days ? "bg-indigo-600 text-white" : "bg-slate-50 text-slate-600 ring-1 ring-slate-200"
                    }`}
                  >
                    {days}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex flex-wrap items-center gap-2">
              <span className="inline-flex w-16 shrink-0 items-center gap-1">
                <CalendarClock size={12} aria-hidden="true" />
                תאריך
              </span>
              <input
                type="date"
                value={dateInputValue(entry.nextReviewAt)}
                onChange={(e) => {
                  const [y, m, d] = e.target.value.split("-").map(Number);
                  onPatch({ nextReviewAt: y && m && d ? new Date(y, m - 1, d).getTime() : null });
                }}
                aria-label="תאריך הסקירה הבאה"
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-2 text-base font-extrabold text-slate-700 outline-none"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => {
              flushAll();
              onReviewed();
            }}
            className="inline-flex h-12 w-full items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 text-[14px] font-extrabold text-white shadow-sm active:scale-[0.98]"
          >
            <Check size={16} aria-hidden="true" />
            סיימתי סקירת עומק היום
          </button>
          <p className="text-center text-[11px] text-slate-400">
            הסקירה הבאה תיקבע לעוד {daysLabel(entry.intervalDays)} מהיום
          </p>
        </section>
      </div>
    </div>
  );
}
