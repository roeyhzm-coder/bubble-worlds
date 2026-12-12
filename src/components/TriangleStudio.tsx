import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PALETTE } from "../lib/defaults";
import { deleteFallbackType, typeCadence } from "../lib/triangles";
import { useApp } from "../state/AppProvider";
import type { ToolTemplate, TrackingCadence, TriangleType } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { templateLabel } from "./ItemTools";

/** The four plain-Hebrew frequency kinds a tracking category can have. */
type FrequencyKind = "daily" | "multi" | "weekly" | "monthly";

const FREQUENCIES: { id: FrequencyKind; label: string; template: ToolTemplate; cadence: TrackingCadence }[] = [
  { id: "daily", label: "יומי", template: "tracking", cadence: "daily" },
  { id: "multi", label: "מרובה ביום", template: "multi_daily", cadence: "daily" },
  { id: "weekly", label: "שבועי", template: "tracking", cadence: "weekly" },
  { id: "monthly", label: "חודשי", template: "tracking", cadence: "monthly" },
];

/** The pill a type shows as selected; null for the older action / thought / counter templates. */
function frequencyOf(type: TriangleType): FrequencyKind | null {
  if (type.template === "multi_daily") return "multi";
  if (type.template !== "tracking") return null;
  const cadence = typeCadence(type);
  return cadence === "weekly" ? "weekly" : cadence === "monthly" ? "monthly" : "daily";
}

function frequencyLabel(type: TriangleType): string {
  const kind = frequencyOf(type);
  return kind ? (FREQUENCIES.find((f) => f.id === kind)?.label ?? "") : templateLabel(type.template);
}

function isNameTaken(types: readonly TriangleType[], selfId: string, value: string): boolean {
  const name = value.trim();
  return types.some((other) => other.id !== selfId && other.name.trim() === name);
}

/** `embedded`: rendered inside the FocusHub dialog (the dialog supplies the title and scrolling). */
export function TriangleStudio({ embedded = false }: { embedded?: boolean }) {
  const { snapshot, addTriangleType, updateTriangleType, deleteTriangleType, moveTriangleType } = useApp();
  const [openId, setOpenId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const types = snapshot.triangleTypes.slice().sort((a, b) => a.order_index - b.order_index);
  const countOf = (id: string) => snapshot.bubbles.filter((item) => item.triangle_id === id).length;

  const deleting = pendingDelete ? types.find((type) => type.id === pendingDelete) : undefined;
  const deletingCount = deleting ? countOf(deleting.id) : 0;
  const fallback = deleting ? deleteFallbackType(types.filter((type) => type.id !== deleting.id)) : undefined;

  return (
    <section className={embedded ? "min-w-0" : "flex h-full min-w-0 flex-col overflow-x-hidden"}>
      {!embedded && <div className="px-3 pb-2 text-[15px] font-extrabold text-slate-800">⚙️ סוגי מעקב</div>}
      <div
        className={
          embedded ? "space-y-2" : "min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden px-3 scroll-clear no-scrollbar"
        }
      >
        <button
          type="button"
          onClick={() => {
            const id = addTriangleType();
            setOpenId(id);
            setFocusId(id);
          }}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 text-sm font-extrabold text-white shadow-sm active:scale-[0.99]"
        >
          <Plus size={16} aria-hidden="true" />
          הוסף סוג מעקב חדש
        </button>
        <p className="px-1 text-[11px] leading-relaxed text-slate-400">
          שם, תדירות וצבע לכל סוג. שיוך הרגל לסוג שבועי או חודשי קובע לו יעד מתאים (אפשר לשנות בפרופיל ההרגל).
        </p>

        {types.map((type, index) => (
          <TypeRow
            key={type.id}
            type={type}
            types={types}
            count={countOf(type.id)}
            open={openId === type.id}
            autoFocus={focusId === type.id}
            isFirst={index === 0}
            isLast={index === types.length - 1}
            canDelete={types.length > 1}
            onToggle={() => setOpenId(openId === type.id ? null : type.id)}
            onFocused={() => setFocusId(null)}
            onPatch={(patch) => updateTriangleType(type.id, patch)}
            onMove={(direction) => moveTriangleType(type.id, direction)}
            onDelete={() => setPendingDelete(type.id)}
          />
        ))}
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        title={`למחוק את "${deleting?.name ?? ""}"?`}
        body={
          deletingCount > 0
            ? `${deletingCount === 1 ? "פריט אחד משתמש" : `${deletingCount} פריטים משתמשים`} בסוג הזה. הם יעברו ל"${fallback?.name ?? "הסוג הראשון"}" עם כל ההיסטוריה שלהם. הסוג יימחק בכל המכשירים.`
            : "אין פריטים בסוג הזה. הסוג יימחק בכל המכשירים."
        }
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) deleteTriangleType(pendingDelete);
          if (openId === pendingDelete) setOpenId(null);
          setPendingDelete(null);
        }}
      />
    </section>
  );
}

function TypeRow({
  type,
  types,
  count,
  open,
  autoFocus,
  isFirst,
  isLast,
  canDelete,
  onToggle,
  onFocused,
  onPatch,
  onMove,
  onDelete,
}: {
  type: TriangleType;
  types: TriangleType[];
  count: number;
  open: boolean;
  autoFocus: boolean;
  isFirst: boolean;
  isLast: boolean;
  canDelete: boolean;
  onToggle: () => void;
  onFocused: () => void;
  onPatch: (patch: Partial<TriangleType>) => void;
  onMove: (direction: -1 | 1) => void;
  onDelete: () => void;
}) {
  const kind = frequencyOf(type);
  return (
    <div className="rounded-2xl bg-white shadow-soft">
      <div className="flex min-h-12 items-center gap-0.5 pe-1 ps-2">
        <span className="grid h-10 w-7 shrink-0 place-items-center text-lg" style={{ color: type.color }} aria-hidden="true">
          ▼
        </span>
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-1 py-1 text-start">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-extrabold text-slate-800">{type.name}</div>
            <div className="truncate text-[11px] font-bold text-slate-400">
              {frequencyLabel(type)} · {count} פריטים
            </div>
          </div>
          <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={isFirst}
          onClick={() => onMove(-1)}
          className="grid h-9 w-8 shrink-0 place-items-center text-slate-400 disabled:opacity-30"
          aria-label={`העלאת ${type.name}`}
        >
          <ChevronUp size={16} />
        </button>
        <button
          type="button"
          disabled={isLast}
          onClick={() => onMove(1)}
          className="grid h-9 w-8 shrink-0 place-items-center text-slate-400 disabled:opacity-30"
          aria-label={`הורדת ${type.name}`}
        >
          <ChevronDown size={16} />
        </button>
        <button
          type="button"
          disabled={!canDelete}
          onClick={onDelete}
          className="grid h-9 w-8 shrink-0 place-items-center text-rose-400 disabled:opacity-30"
          aria-label={`מחיקת ${type.name}`}
        >
          <Trash2 size={15} />
        </button>
      </div>

      {open && (
        <div className="space-y-3 border-t border-slate-100 px-3 py-3">
          <NameField type={type} types={types} autoFocus={autoFocus} onFocused={onFocused} onCommit={(name) => onPatch({ name })} />

          <div className="space-y-1.5">
            <div className="text-[12px] font-extrabold text-slate-600">סוג תדירות</div>
            <div role="radiogroup" aria-label="סוג תדירות" className="grid grid-cols-4 gap-1">
              {FREQUENCIES.map((frequency) => (
                <button
                  key={frequency.id}
                  type="button"
                  role="radio"
                  aria-checked={kind === frequency.id}
                  onClick={() => {
                    if (kind !== frequency.id) onPatch({ template: frequency.template, cadence: frequency.cadence });
                  }}
                  className={`h-10 rounded-xl px-1 text-[12px] font-extrabold ${
                    kind === frequency.id ? "bg-slate-900 text-white" : "bg-slate-50 text-slate-600 ring-1 ring-slate-200"
                  }`}
                >
                  {frequency.label}
                </button>
              ))}
            </div>
            {!kind && (
              <p className="text-[11px] text-slate-400">
                כרגע: {templateLabel(type.template)} (נשמר כמו שהוא; בחירה באחת האפשרויות תשנה אותו).
              </p>
            )}
            {(kind === "weekly" || kind === "monthly") && (
              <p className="text-[11px] text-slate-400">
                הרגל שתשייך לכאן יקבל יעד {kind === "weekly" ? "שבועי" : "חודשי"} (ברירת מחדל: פעם אחת). הרגלים שכבר כאן לא משתנים.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[12px] font-extrabold text-slate-600">צבע</div>
            <div className="flex flex-wrap items-center gap-1.5">
              {PALETTE.map((color) => {
                const active = type.color.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={color}
                    type="button"
                    onClick={() => onPatch({ color })}
                    aria-label={`צבע ${color}`}
                    aria-pressed={active}
                    className="h-7 w-7 rounded-full border-2"
                    style={{ background: color, borderColor: active ? "#0f172a" : "transparent" }}
                  />
                );
              })}
              <input
                type="color"
                value={type.color}
                onChange={(e) => onPatch({ color: e.target.value })}
                className="h-7 w-10 rounded border-0 bg-transparent"
                aria-label="בחירת צבע מותאם"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Name input: typing stays local and is saved after a short pause, on blur, on Enter and when
 * the row closes. Empty names revert; a name another type already has is not saved.
 */
function NameField({
  type,
  types,
  autoFocus,
  onFocused,
  onCommit,
}: {
  type: TriangleType;
  types: TriangleType[];
  autoFocus: boolean;
  onFocused: () => void;
  onCommit: (name: string) => void;
}) {
  const [draft, setDraft] = useState(type.name);
  const ref = useRef<HTMLInputElement>(null);
  const timer = useRef<number | null>(null);
  const editing = useRef(false);
  const live = useRef({ draft, type, types, onCommit });
  live.current = { draft, type, types, onCommit };

  const commitName = useRef((value: string) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    const { type: current, types: all, onCommit: save } = live.current;
    const name = value.trim();
    if (!name || name === current.name || isNameTaken(all, current.id, name)) return;
    save(name);
  }).current;

  useEffect(() => {
    if (!editing.current) setDraft(type.name);
  }, [type.name]);

  useEffect(() => {
    if (!autoFocus) return;
    ref.current?.focus();
    ref.current?.select();
    onFocused();
  }, [autoFocus, onFocused]);

  // A pending edit is saved when the row closes or the dialog goes away.
  useEffect(
    () => () => {
      if (timer.current) commitName(live.current.draft);
    },
    [commitName],
  );

  const trimmed = draft.trim();
  const duplicate = Boolean(trimmed) && isNameTaken(types, type.id, draft);

  return (
    <label className="block space-y-1">
      <span className="text-[12px] font-extrabold text-slate-600">שם הקטגוריה</span>
      <input
        ref={ref}
        dir="auto"
        value={draft}
        enterKeyHint="done"
        onFocus={() => {
          editing.current = true;
        }}
        onChange={(e) => {
          const value = e.target.value;
          setDraft(value);
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => commitName(value), 600);
        }}
        onBlur={() => {
          editing.current = false;
          commitName(draft);
          if (!draft.trim() || isNameTaken(types, type.id, draft)) setDraft(type.name);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        aria-invalid={duplicate || undefined}
        className={`h-11 w-full rounded-xl bg-slate-50 px-3 text-base font-bold text-slate-800 outline-none ring-1 focus:bg-white ${
          duplicate ? "ring-amber-300" : "ring-slate-200 focus:ring-indigo-300"
        }`}
      />
      {duplicate && <span className="block text-[11px] font-bold text-amber-700">כבר יש סוג בשם הזה — בחר שם אחר</span>}
      {!trimmed && <span className="block text-[11px] font-bold text-slate-400">שם ריק לא יישמר</span>}
    </label>
  );
}
