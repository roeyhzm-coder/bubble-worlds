import { motion } from "framer-motion";
import { ChevronDown, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { accentFill } from "../lib/accent";
import { todayKey } from "../lib/defaults";
import { collectHabits, supportsWeeklyTarget } from "../lib/habitReport";
import { groupByTopic } from "../lib/habitTopics";
import { getHabitCadenceSection, monthlyScorecard, weeklyScorecard, type HabitSection } from "../lib/weeklyTracking";
import { sortByOrder, stepOrder } from "../lib/order";
import { ROUTINE_SLOTS, currentRoutine, routineOf, routineSlot, supportsRoutine } from "../lib/routine";
import { useEscape } from "../lib/useEscape";
import { dueText, isDefaultTriangleId } from "../lib/triangles";
import { isItemCompleted, sessionProgress, trackingProgress } from "../lib/tracking";
import { useApp } from "../state/AppProvider";
import type { Bubble, RoutineTime, TriangleType } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { HabitAIExportModal } from "./HabitAIExportModal";
import { HabitInfoButton } from "./HabitInfoButton";
import { CategoryFrequencyBar } from "./FrequencyControl";
import { IntervalPill, MonthlyPills, WeeklyPills } from "./HabitProfile";
import { HabitTopicsModal } from "./HabitTopicsModal";
import { TriangleStudio } from "./TriangleStudio";
import { ViewportModal } from "./ViewportModal";
import { ReorderButtons } from "./ReorderButtons";
import {
  CompletionBar,
  DoneEditingButton,
  Drawer,
  MultiDailyBadge,
  NoteIndicator,
  QuickCheck,
  TitleField,
  TypeTools,
  accentRing,
} from "./ItemTools";

/** Retired per-device fold preference; groups now always start collapsed. UI pref only, not user data. */
const LEGACY_COLLAPSE_KEY = "bubble-worlds-hub-collapsed";

type RoutineFilter = "all" | "now" | Exclude<RoutineTime, "general">;

/** "לפי סוג" groups by triangle type; "לפי תחומים" groups habits by their topic. */
type HubView = "type" | "topic";

const TOPIC_KEY_PREFIX = "topic:";

/** Re-evaluates the current part of the day once a minute so "עכשיו" stays accurate. */
function useCurrentRoutine() {
  const [slot, setSlot] = useState(() => currentRoutine());
  useEffect(() => {
    const timer = window.setInterval(() => setSlot(currentRoutine()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return slot;
}

/**
 * Types listed in the daily area of "לפי סוג" even with no items: any tracking category the user
 * created. Untouched legacy defaults (counter, multi-daily…) still hide when empty.
 */
function alwaysShownType(type: TriangleType): boolean {
  return !isDefaultTriangleId(type.id) && (type.template === "tracking" || type.template === "multi_daily");
}

interface HubRow {
  item: Bubble;
  type: TriangleType;
}

type PeriodicSection = Exclude<HabitSection, "daily">;

/** The areas below the daily groups, each behind its own divider (frequency, not category). */
const PERIODIC_SECTIONS: readonly {
  id: PeriodicSection;
  emoji: string;
  title: string;
  subtitle: string;
  pill: string;
  empty: string;
  /** Hidden entirely while empty (zero clutter for an unused mode). */
  hideWhenEmpty: boolean;
}[] = [
  {
    id: "weekly",
    emoji: "📅",
    title: "שבועי",
    subtitle: "פעם בשבוע",
    pill: "border-violet-200 bg-violet-50 text-violet-700",
    empty: "הגדר תדירות 'פעם בשבוע' בכל הרגל כדי שיופיע כאן",
    hideWhenEmpty: false,
  },
  {
    id: "monthly",
    emoji: "🗓️",
    title: "חודשי",
    subtitle: "",
    pill: "border-amber-200 bg-amber-50 text-amber-800",
    empty: "הגדר תדירות 'חודשי' בכל הרגל כדי שיופיע כאן",
    hideWhenEmpty: false,
  },
  {
    id: "interval",
    emoji: "⏱️",
    title: "תקופתי",
    subtitle: "כל X ימים",
    pill: "border-teal-200 bg-teal-50 text-teal-700",
    empty: "",
    hideWhenEmpty: true,
  },
];

/** Section of an item: only date-based habits (tracking / multi-daily) leave the daily area. */
function hubSection(item: Bubble, type: TriangleType): HabitSection {
  return supportsWeeklyTarget(type.template) ? getHabitCadenceSection(item) : "daily";
}

export function FocusHub() {
  const { snapshot, setPage, setDrill, reorderItems, habitTopics } = useApp();
  // Session-only, like the routine filter: the hub always opens on the type view.
  const [view, setView] = useState<HubView>("type");
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  // Every group and time-of-day sub-group starts collapsed; only explicitly opened keys live here.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [reordering, setReordering] = useState(false);
  // Session-only: the hub always opens on "הכל" so nothing is hidden unexpectedly.
  const [routineFilter, setRoutineFilter] = useState<RoutineFilter>("all");
  const [includeGeneral, setIncludeGeneral] = useState(true);
  const nowSlot = useCurrentRoutine();

  useEscape(reordering, () => setReordering(false));

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_COLLAPSE_KEY);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const toggleSection = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Daily / frequent items stay grouped by category; weekly, monthly and every-7+-days habits
  // move to their own flat areas below (same item, its category shown on the row).
  const { groups, periodic } = useMemo(() => {
    const types = snapshot.triangleTypes.slice().sort((a, b) => a.order_index - b.order_index);
    const byType = new Map(types.map((type) => [type.id, [] as Bubble[]]));
    const typeById = new Map(types.map((type) => [type.id, type]));
    const periodicRows: Record<PeriodicSection, HubRow[]> = { weekly: [], monthly: [], interval: [] };
    for (const item of sortByOrder(snapshot.bubbles.filter((bubble) => !bubble.archived))) {
      const type = item.triangle_id ? typeById.get(item.triangle_id) : undefined;
      if (!type) continue;
      const section = hubSection(item, type);
      if (section === "daily") byType.get(type.id)?.push(item);
      else periodicRows[section].push({ item, type });
    }
    return {
      groups: types
        .map((type) => ({ type, items: byType.get(type.id) ?? [] }))
        .filter((group) => group.items.length > 0 || alwaysShownType(group.type)),
      periodic: periodicRows,
    };
  }, [snapshot.bubbles, snapshot.triangleTypes]);
  const hasItems =
    groups.some((group) => group.items.length > 0) || Object.values(periodic).some((rows) => rows.length > 0);

  const topicGroups = useMemo(() => {
    if (view !== "topic") return [];
    const rows = collectHabits(snapshot, todayKey());
    return groupByTopic(
      rows.map((row) => ({ ...row, habit_topic: row.item.habit_topic })),
      habitTopics,
    ).map((group) => ({ ...group, key: `${TOPIC_KEY_PREFIX}${group.label}` }));
  }, [habitTopics, snapshot, view]);

  const activeSlot = routineFilter === "all" ? null : routineFilter === "now" ? nowSlot : routineFilter;

  const goToSource = (item: Bubble) => {
    setDrill(
      item.parent_bubble_id ? { kind: "bubble", id: item.parent_bubble_id } : { kind: "category", id: item.category_id },
    );
    setPage(0);
  };

  /** `showCategory`: flat frequency areas mix categories, so each row names its own. */
  const renderCards = (rows: HubRow[], showCategory = false) => {
    if (reordering) {
      const ids = rows.map(({ item }) => item.id);
      return (
        <div className="space-y-1.5">
          {rows.map(({ item, type }, index) => (
            <motion.div
              key={item.id}
              layout
              transition={{ type: "spring", stiffness: 520, damping: 38 }}
              className="flex min-h-12 items-center gap-2 rounded-2xl border border-slate-100 bg-white py-1 pe-1.5 ps-3"
            >
              <span className="w-5 shrink-0 text-center text-[11px] font-extrabold text-slate-400">{index + 1}</span>
              {showCategory && (
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: type.color }} aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1 truncate text-[14px] font-bold text-slate-800">
                {item.title || "ללא שם"}
              </span>
              <ReorderButtons
                title={item.title}
                isFirst={index === 0}
                isLast={index === rows.length - 1}
                onMove={(direction) => {
                  const next = stepOrder(ids, item.id, direction);
                  if (next) reorderItems(next);
                }}
              />
            </motion.div>
          ))}
        </div>
      );
    }
    return (
      <div className="space-y-2">
        {rows.map(({ item, type }) => (
          <HubCard
            key={item.id}
            item={item}
            type={type}
            showCategory={showCategory}
            open={openId === item.id}
            onToggle={() => setOpenId((current) => (current === item.id ? null : item.id))}
            onDelete={() => setPendingDelete(item.id)}
            onSource={() => goToSource(item)}
          />
        ))}
      </div>
    );
  };

  const filterChips: { id: RoutineFilter; label: string }[] = [
    { id: "all", label: "הכל" },
    { id: "now", label: `🕒 עכשיו (${routineSlot(nowSlot).label})` },
    ...ROUTINE_SLOTS.filter((slot) => slot.id !== "general").map((slot) => ({
      id: slot.id as RoutineFilter,
      label: `${slot.emoji} ${slot.label}`,
    })),
  ];

  return (
    <section className="flex h-full min-w-0 flex-col overflow-x-hidden">
      <div className="flex items-center justify-between gap-2 px-3 pb-1.5">
        <div className="min-w-0">
          <div className="truncate text-[15px] font-extrabold text-slate-800">{snapshot.pageLabels.hub}</div>
          <div className="truncate text-[11px] text-slate-400">
            {view === "topic" ? "ההרגלים לפי תחומים" : "כל הפריטים לפי סוג מעקב"}
          </div>
        </div>
        <div role="radiogroup" aria-label="תצוגה" className="inline-flex shrink-0 rounded-full bg-slate-100 p-0.5">
          {(
            [
              { id: "type", label: "לפי סוג" },
              { id: "topic", label: "לפי תחומים" },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={view === option.id}
              onClick={() => {
                setView(option.id);
                setReordering(false);
                setOpenId(null);
              }}
              className={`h-8 rounded-full px-3 text-[11px] font-extrabold ${
                view === option.id ? "bg-white text-slate-800 shadow-sm" : "text-slate-500"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* One compact action row: no wrapping at 360px (scrolls sideways if a label ever grows). */}
      <div className="flex items-center gap-1.5 overflow-x-auto px-3 pb-2 no-scrollbar">
        {view === "type" && hasItems && (
          <button
            type="button"
            onClick={() => {
              setReordering((v) => !v);
              setOpenId(null);
            }}
            aria-pressed={reordering}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-extrabold ${
              reordering
                ? "bg-slate-900 text-white shadow-sm"
                : "border border-slate-200 bg-white/80 text-slate-600 hover:bg-white"
            }`}
          >
            <span aria-hidden="true">⇅</span>
            {reordering ? "סיום" : "סידור"}
          </button>
        )}
        <button
          type="button"
          onClick={() => setTopicsOpen(true)}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white/80 px-2.5 text-[11px] font-extrabold text-slate-600 hover:bg-white"
        >
          <span aria-hidden="true">🏷️</span>
          תחומים
        </button>
        <button
          type="button"
          onClick={() => setStudioOpen(true)}
          aria-haspopup="dialog"
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white/80 px-2.5 text-[11px] font-extrabold text-slate-600 hover:bg-white"
        >
          <span aria-hidden="true">⚙️</span>
          סוגי מעקב
        </button>
        <button
          type="button"
          onClick={() => setExportOpen(true)}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2.5 text-[11px] font-extrabold text-violet-700 hover:bg-violet-100"
        >
          <span aria-hidden="true">🤖</span>
          ייצוא ל-AI
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-3 scroll-clear no-scrollbar">
        {view === "topic" &&
          topicGroups.map((group) => {
            const groupOpen = expanded.has(group.key);
            return (
              <section key={group.key} className="card p-2.5">
                <button
                  type="button"
                  onClick={() => toggleSection(group.key)}
                  aria-expanded={groupOpen}
                  className="flex h-9 w-full items-center gap-2 rounded-xl px-1 text-start hover:bg-slate-50/80"
                >
                  <span className={`text-xs font-extrabold ${group.topic ? "text-indigo-700" : "text-slate-500"}`}>
                    {group.label}
                  </span>
                  <span
                    className="rounded-full bg-indigo-50 px-1.5 text-[10px] font-extrabold text-indigo-600"
                    aria-label={`${group.items.length} הרגלים`}
                  >
                    {group.items.length}
                  </span>
                  <span className="flex-1" />
                  <ChevronDown
                    size={16}
                    className={`shrink-0 text-slate-400 transition-transform ${groupOpen ? "rotate-180" : ""}`}
                  />
                </button>
                <Drawer open={groupOpen}>
                  <div className="space-y-2 pt-1">
                    {group.items.map(({ item, type }) => (
                      <HubCard
                        key={item.id}
                        item={item}
                        type={type}
                        open={openId === item.id}
                        onToggle={() => setOpenId((current) => (current === item.id ? null : item.id))}
                        onDelete={() => setPendingDelete(item.id)}
                        onSource={() => goToSource(item)}
                      />
                    ))}
                  </div>
                </Drawer>
              </section>
            );
          })}

        {view === "topic" && topicGroups.length === 0 && (
          <div className="grid h-40 place-items-center px-4 text-center text-sm text-slate-400">
            אין עדיין הרגלים. פריטי מעקב, מספר פעמים ביום ומונה מופיעים כאן לפי התחום שלהם.
          </div>
        )}

        {view === "type" && groups.map(({ type, items }) => {
          const groupOpen = expanded.has(type.id);
          const tracking = supportsRoutine(type) && items.length > 0;
          const routineGroups = tracking
            ? ROUTINE_SLOTS.map((slot) => ({
                slot,
                items: items.filter((item) => routineOf(item) === slot.id),
              }))
                .filter((group) => group.items.length > 0)
                .filter(
                  (group) =>
                    !activeSlot || group.slot.id === activeSlot || (includeGeneral && group.slot.id === "general"),
                )
            : null;
          return (
            <section key={type.id} className="card p-2.5">
              <button
                type="button"
                onClick={() => toggleSection(type.id)}
                aria-expanded={groupOpen}
                className="flex h-9 w-full items-center gap-2 rounded-xl px-1 text-start hover:bg-slate-50/80"
              >
                <span className="text-base leading-none" style={{ color: type.color }} aria-hidden="true">
                  ▼
                </span>
                <span className="min-w-0 truncate text-xs font-extrabold text-slate-700">{type.name}</span>
                <span
                  className="shrink-0 rounded-full px-1.5 text-[10px] font-extrabold text-slate-600"
                  style={{ background: `color-mix(in srgb, ${type.color} 16%, white)` }}
                  aria-label={`${items.length} פריטים`}
                >
                  {items.length}
                </span>
                <span className="flex-1" />
                <ChevronDown
                  size={16}
                  className={`shrink-0 text-slate-400 transition-transform ${groupOpen ? "rotate-180" : ""}`}
                />
              </button>
              <Drawer open={groupOpen}>
                <div className="pt-1">
                  {tracking && (
                    <div
                      role="radiogroup"
                      aria-label="סינון לפי זמן ביום"
                      className="-mx-1 mb-2 flex items-center gap-1 overflow-x-auto px-1 pb-0.5 no-scrollbar"
                    >
                      {filterChips.map((chip) => {
                        const active = routineFilter === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setRoutineFilter(chip.id)}
                            className={`h-8 shrink-0 rounded-full px-2.5 text-[11px] font-extrabold ${
                              active ? "text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                            }`}
                            style={active ? accentFill(type.color) : undefined}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                      {activeSlot && (
                        <button
                          type="button"
                          onClick={() => setIncludeGeneral((v) => !v)}
                          aria-pressed={includeGeneral}
                          className={`h-8 shrink-0 rounded-full px-2.5 text-[11px] font-extrabold ${
                            includeGeneral
                              ? "border border-slate-300 bg-slate-100 text-slate-700"
                              : "border border-dashed border-slate-300 bg-white text-slate-400"
                          }`}
                        >
                          {includeGeneral ? "✓ כולל כללי" : "+ כללי"}
                        </button>
                      )}
                    </div>
                  )}
                  {items.length === 0 ? (
                    <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-[12px] leading-relaxed text-slate-400">
                      אין עדיין הרגלים כאן — פתח הרגל קיים ובחר בסוג הזה כדי להעביר אותו לכאן
                    </p>
                  ) : routineGroups ? (
                    <div className="space-y-2">
                      {routineGroups.length === 0 && (
                        <div className="rounded-xl bg-slate-50 px-3 py-4 text-center text-[12px] font-bold text-slate-400">
                          אין פריטים ל{activeSlot ? routineSlot(activeSlot).heading : "זמן הזה"} עדיין
                        </div>
                      )}
                      {routineGroups.map(({ slot, items: slotItems }) => {
                        const key = `${type.id}:${slot.id}`;
                        const subOpen = expanded.has(key);
                        return (
                          <div
                            key={slot.id}
                            className="rounded-xl border border-slate-100 bg-slate-50/50 p-1.5"
                          >
                            <button
                              type="button"
                              onClick={() => toggleSection(key)}
                              aria-expanded={subOpen}
                              className="flex h-8 w-full items-center gap-1.5 rounded-lg px-1.5 text-start hover:bg-white/80"
                            >
                              <span className="text-sm leading-none" aria-hidden="true">{slot.emoji}</span>
                              <span className="text-[12px] font-extrabold text-slate-700">
                                {slot.id === "general" ? "כללי" : slot.heading}
                              </span>
                              <span className="text-[11px] font-bold text-slate-400">· {slotItems.length}</span>
                              <span className="flex-1" />
                              <ChevronDown
                                size={14}
                                className={`shrink-0 text-slate-400 transition-transform ${subOpen ? "rotate-180" : ""}`}
                              />
                            </button>
                            <Drawer open={subOpen}>{renderCards(slotItems.map((item) => ({ item, type })))}</Drawer>
                          </div>
                        );
                      })}
                      {!activeSlot && routineGroups.length === 1 && routineGroups[0].slot.id === "general" && (
                        <div className="px-1 text-[10px] font-bold text-slate-400">
                          טיפ: תייגו פריט כ☀️ בוקר / 🌤️ צהריים / 🌙 ערב דרך הצ'יפ שלו כדי לפצל לשגרות
                        </div>
                      )}
                    </div>
                  ) : (
                    renderCards(items.map((item) => ({ item, type })))
                  )}
                </div>
              </Drawer>
            </section>
          );
        })}

        {view === "type" && groups.length === 0 && !hasItems && (
          <div className="grid h-32 place-items-center text-sm text-slate-400">
            אין עדיין פריטים עם משולש. פריטים כלליים נשארים ברשימת המקור עד שמשייכים להם סוג.
          </div>
        )}

        {view === "type" &&
          PERIODIC_SECTIONS.map((section) => {
            const rows = periodic[section.id];
            if (section.hideWhenEmpty && rows.length === 0) return null;
            const key = `section:${section.id}`;
            const sectionOpen = expanded.has(key);
            return (
              <section key={key} aria-label={section.title} className="space-y-2">
                <div className="flex items-center gap-2 pt-1">
                  <span className="h-px min-w-3 flex-1 bg-slate-200" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => toggleSection(key)}
                    aria-expanded={sectionOpen}
                    className={`inline-flex h-9 max-w-[85%] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-extrabold shadow-sm ${section.pill}`}
                  >
                    <span aria-hidden="true">{section.emoji}</span>
                    <span className="truncate">
                      {section.title}
                      {section.subtitle && <span className="font-bold opacity-70"> · {section.subtitle}</span>}
                    </span>
                    <span
                      className="shrink-0 rounded-full bg-white/80 px-1.5 text-[10px] font-extrabold"
                      aria-label={`${rows.length} הרגלים`}
                    >
                      {rows.length}
                    </span>
                    <ChevronDown
                      size={15}
                      className={`shrink-0 opacity-60 transition-transform ${sectionOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  <span className="h-px min-w-3 flex-1 bg-slate-200" aria-hidden="true" />
                </div>
                <Drawer open={sectionOpen}>
                  {rows.length === 0 ? (
                    <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-[12px] leading-relaxed text-slate-400">{section.empty}</p>
                  ) : (
                    renderCards(rows, true)
                  )}
                </Drawer>
              </section>
            );
          })}
      </div>
      <HubDeleteDialog id={pendingDelete} onClose={() => setPendingDelete(null)} />
      <HabitTopicsModal open={topicsOpen} onClose={() => setTopicsOpen(false)} />
      <HabitAIExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
      <ViewportModal
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        titleId="triangle-studio-title"
        title={<>⚙️ סוגי מעקב</>}
      >
        <TriangleStudio embedded />
      </ViewportModal>
    </section>
  );
}


function HubDeleteDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { deleteBubble } = useApp();
  return (
    <ConfirmDialog
      open={Boolean(id)}
      title="למחוק את הפריט?"
      body="הפריט יימחק מהעולם ומהמעקב."
      onCancel={onClose}
      onConfirm={() => {
        if (id) deleteBubble(id);
        onClose();
      }}
    />
  );
}

function HubCard({
  item,
  type,
  showCategory = false,
  open,
  onToggle,
  onDelete,
  onSource,
}: {
  item: Bubble;
  type: TriangleType;
  /** Name the item's category on the row (flat weekly / monthly / periodic areas). */
  showCategory?: boolean;
  open: boolean;
  onToggle: () => void;
  onDelete: () => void;
  onSource: () => void;
}) {
  const { setTriangleType } = useApp();
  const progress = trackingProgress(item);
  const completed = isItemCompleted(item, type.template);
  const scorecard = supportsWeeklyTarget(type.template) ? weeklyScorecard(item, todayKey()) : null;
  const monthCard = supportsWeeklyTarget(type.template) ? monthlyScorecard(item, todayKey()) : null;
  return (
    <div
      className={`rounded-2xl border bg-white transition-shadow ${
        completed ? "border-amber-300 ring-2 ring-amber-200" : "border-slate-100"
      } ${open ? "shadow-md" : ""}`}
      style={open && !completed ? accentRing(type.color) : undefined}
    >
      <div className="flex min-h-12 w-full items-center gap-1 px-2">
      <QuickCheck item={item} type={type} size={36} />
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-12 min-w-0 flex-1 items-center gap-2 text-start"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className="truncate text-[14px] font-bold text-slate-800">{item.title || "ללא שם"}</span>
            <NoteIndicator notes={item.notes} />
          </div>
          {showCategory && (
            <div className="mt-0.5 flex min-w-0">
              <span
                className="inline-flex h-5 min-w-0 max-w-full items-center gap-1 rounded-md px-1.5 text-[10px] font-extrabold"
                style={{ background: `color-mix(in srgb, ${type.color} 13%, white)`, color: `color-mix(in srgb, ${type.color} 70%, #0f172a)` }}
              >
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: type.color }} aria-hidden="true" />
                <span className="truncate">{type.name}</span>
              </span>
            </div>
          )}
          {/* Collapsed only: once open, the tools' summary row shows this week's pill. */}
          {scorecard && !open && (
            <div className="mt-0.5 flex">
              <WeeklyPills card={scorecard} />
            </div>
          )}
          {monthCard && !open && (
            <div className="mt-0.5 flex">
              <MonthlyPills card={monthCard} />
            </div>
          )}
          {supportsWeeklyTarget(type.template) && !open && (
            <div className="mt-0.5 flex min-w-0 empty:hidden">
              <IntervalPill item={item} />
            </div>
          )}
          {type.template === "counter" && (
            <div className="truncate text-[11px] font-bold text-violet-700">
              {sessionProgress(item).done} / {sessionProgress(item).target} פעמים
            </div>
          )}
          {type.template === "tracking" && (
            <div className="truncate text-[11px] font-bold text-slate-400">
              {progress.done}/{progress.target} ימים
            </div>
          )}
          {type.template === "multi_daily" && (
            <div className="mt-0.5 flex min-w-0">
              <MultiDailyBadge item={item} color={type.color} />
            </div>
          )}
          {type.template === "action" && dueText(item) && (
            <div className="truncate text-[11px] font-bold text-emerald-600">{dueText(item)}</div>
          )}
        </div>
        <ChevronDown
          size={16}
          className={`shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
        {!open && <HabitInfoButton item={item} type={type} />}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="grid h-10 w-8 shrink-0 place-items-center text-rose-400"
          aria-label={`מחיקת ${item.title || "הפריט"}`}
          title="מחיקה"
        >
          <Trash2 size={15} />
        </button>
      </div>
      <CompletionBar item={item} onDelete={onDelete} />
      {open && (
        <div className="border-t border-slate-100">
          <div className="space-y-2 px-3 pb-1 pt-2">
            <TitleField item={item} />
            <CategoryFrequencyBar
              item={item}
              onTypeChange={(id) => setTriangleType(item.id, id)}
              trailing={
                <button
                  type="button"
                  onClick={onSource}
                  className="h-8 shrink-0 rounded-full px-2 text-[11px] font-bold text-slate-400 hover:bg-slate-50"
                >
                  לעולם המקור ‹
                </button>
              }
            />
          </div>
          <TypeTools item={item} spacious={type.template === "thought"} />
          <div className="flex px-3 pb-3">
            <DoneEditingButton onDone={onToggle} />
          </div>
        </div>
      )}
    </div>
  );
}
