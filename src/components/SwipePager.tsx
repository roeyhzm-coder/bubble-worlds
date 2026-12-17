import { Check, Pencil } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { hasOneThingAlert } from "../lib/oneThing";
import { useApp } from "../state/AppProvider";

interface SwipePagerProps {
  page: number;
  onPage: (page: number) => void;
  locked?: boolean;
  children: ReactNode[];
}

export function SwipePager({
  page,
  onPage,
  locked = false,
  children,
}: SwipePagerProps) {
  const last = Math.max(0, children.length - 1);
  const activeTab = Math.max(0, Math.min(last, page));
  const start = useRef<{ x: number; y: number } | null>(null);

  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (locked) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    start.current = { x: touch.clientX, y: touch.clientY };
  };

  const onTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const origin = start.current;
    start.current = null;
    if (!origin || locked) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const deltaX = origin.x - touch.clientX;
    const deltaY = origin.y - touch.clientY;
    if (Math.abs(deltaY) > Math.abs(deltaX)) return;
    if (Math.abs(deltaX) <= 45) return;
    if (deltaX > 45 && activeTab < last) onPage(activeTab + 1);
    if (deltaX < -45 && activeTab > 0) onPage(activeTab - 1);
  };

  return (
    <div
      dir="ltr"
      className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
      style={{ direction: "ltr" }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchCancel={() => {
        start.current = null;
      }}
    >
      <div
        className="flex h-full w-[500%]"
        style={{
          transform: `translateX(-${(activeTab * 100) / 5}%)`,
          transition: "transform 280ms cubic-bezier(0.4, 0, 0.2, 1)",
        }}
      >
        {children.map((child, index) => (
          <div
            key={index}
            dir="rtl"
            className="h-full w-1/5 min-w-[100vw] shrink-0 overflow-hidden"
          >
            {child}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PageSwitcher({
  page,
  onPage,
}: {
  page: number;
  onPage: (page: number) => void;
}) {
  const { snapshot, setPageLabels } = useApp();
  const [editing, setEditing] = useState(false);
  const labels = snapshot.pageLabels;
  const barRef = useRef<HTMLDivElement>(null);
  // Re-checked on every snapshot change and every 10 minutes (ladder age / review due dates).
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 600_000);
    return () => window.clearInterval(timer);
  }, []);
  const oneThingAlert = useMemo(
    () => hasOneThingAlert(snapshot.oneThing, snapshot.categories, Math.max(clock, Date.now())),
    [clock, snapshot.categories, snapshot.oneThing],
  );

  // Keep the active tab visible when the bar overflows on narrow screens.
  useEffect(() => {
    const active = barRef.current?.querySelector<HTMLElement>(`[data-tab="${page}"]`);
    active?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [page]);
  const tabs = [
    { id: 0, emoji: "🌐", key: "map" as const, value: labels.map },
    { id: 1, emoji: "✅", key: "daily" as const, value: labels.daily },
    { id: 2, emoji: "📈", key: "hub" as const, value: labels.hub },
    { id: 3, emoji: "🏆", key: "successes" as const, value: labels.successes },
    { id: 4, emoji: "🎯", key: "oneThing" as const, value: labels.oneThing },
  ];

  return (
    <div className="mx-auto mt-1.5 flex w-full max-w-lg items-center gap-1.5">
      <div
        dir="ltr"
        ref={barRef}
        className="card flex w-full min-w-0 flex-1 flex-wrap items-center justify-center gap-1 rounded-2xl p-1"
      >
        {tabs.map((tab) =>
          editing ? (
            <input
              key={tab.id}
              value={tab.value}
              onChange={(e) => setPageLabels({ [tab.key]: e.target.value })}
              className="h-8 w-[5.5rem] shrink-0 rounded-xl bg-slate-50 px-1 text-center text-xs font-extrabold text-slate-800 outline-none sm:h-9"
              aria-label={`שם לשונית ${tab.emoji}`}
            />
          ) : (
            <button
              key={tab.id}
              type="button"
              data-tab={tab.id}
              onClick={() => onPage(tab.id)}
              className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-xs font-extrabold sm:h-9 sm:flex-auto sm:text-sm ${
                page === tab.id
                  ? "bg-gradient-to-b from-slate-700 to-slate-900 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_6px_14px_-6px_rgba(15,23,42,0.55)]"
                  : "text-slate-500 hover:bg-slate-50"
              }`}
            >
              <span aria-hidden="true">{tab.emoji}</span>
              <span>{tab.value}</span>
              {tab.id === 4 && oneThingAlert && (
                <span className="relative -ms-0.5 -mt-3 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" aria-label="יש משהו בתור" />
              )}
            </button>
          ),
        )}
      </div>
      <button
        type="button"
        onClick={() => setEditing((v) => !v)}
        className="card grid h-8 w-8 shrink-0 place-items-center self-start text-slate-500 sm:h-11 sm:w-11 sm:self-auto"
        aria-label={editing ? "סיום עריכת שמות" : "עריכת שמות הלשוניות"}
        title={editing ? "סיום עריכת שמות" : "עריכת שמות הלשוניות"}
      >
        {editing ? <Check size={16} /> : <Pencil size={15} />}
      </button>
    </div>
  );
}
