import { useCallback, useEffect, useRef, useState } from "react";
import { reviewStatus } from "../lib/oneThing";
import type { OneThingWorldEntry } from "../types";

/** Re-renders every minute (and on return to the app) so countdowns stay right. */
export function useNow(): number {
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

export function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString("he-IL", { day: "numeric", month: "short", year: "2-digit" });
}

export function dateInputValue(ms: number | null | undefined): string {
  if (typeof ms !== "number") return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function daysLabel(n: number): string {
  return n === 1 ? "יום אחד" : `${n} ימים`;
}

export function StatusBadge({ entry, setupDone, now }: { entry: OneThingWorldEntry; setupDone: boolean; now: number }) {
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

export interface Draft {
  value: string;
  /** True from the first keystroke until the debounced commit lands. */
  saving: boolean;
  change: (value: string) => void;
  /** Commits a pending edit now (blur, back, unmount, app hidden). */
  flush: () => void;
  /** Replaces the text without a commit of its own (the caller commits it, e.g. a picker). */
  replace: (value: string) => void;
}

/**
 * Instant local text + debounced commit. While the user is not typing, the draft follows the
 * stored value, so a merge from another device shows up; while typing, the draft wins.
 */
export function useDraft(stored: string, commit: (value: string) => void, delayMs = 350): Draft {
  const [value, setValue] = useState(stored);
  const [saving, setSaving] = useState(false);
  const latest = useRef(stored);
  const dirty = useRef(false);
  const timer = useRef<number | null>(null);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  useEffect(() => {
    if (dirty.current) return;
    latest.current = stored;
    setValue(stored);
  }, [stored]);

  const flush = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    if (dirty.current) {
      dirty.current = false;
      commitRef.current(latest.current);
    }
    setSaving(false);
  }, []);

  const change = useCallback(
    (next: string) => {
      latest.current = next;
      dirty.current = true;
      setValue(next);
      setSaving(true);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, delayMs);
    },
    [delayMs, flush],
  );

  const replace = useCallback((next: string) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    dirty.current = false;
    latest.current = next;
    setValue(next);
    setSaving(false);
  }, []);

  return { value, saving, change, flush, replace };
}
