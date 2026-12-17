import { AlertTriangle, Cloud, CloudOff, CloudUpload, Download, Loader2, LogOut, Plus, Upload } from "lucide-react";
import { Suspense, lazy, useEffect, useRef, useState, type ReactElement } from "react";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { DailyTasks } from "./components/DailyTasks";
import { FocusHub } from "./components/FocusHub";
import { PageSwitcher, SwipePager } from "./components/SwipePager";
import { UndoToast } from "./components/UndoToast";
import { WorldMap } from "./components/WorldMap";
import { signOutOwner } from "./lib/auth";
import { countContent, type PushSafetyReport } from "./lib/pushSafety";
import { readBackup } from "./lib/storage";
import { useMobileKeyboardScroll } from "./lib/useMobileKeyboardScroll";
import { useApp } from "./state/AppProvider";
import type { AppSnapshot } from "./types";

// Secondary pages and the editor sheet load on first use to keep startup light on mobile.
const Successes = lazy(() => import("./components/Successes").then((m) => ({ default: m.Successes })));
const OneThingTab = lazy(() => import("./components/OneThingTab").then((m) => ({ default: m.OneThingTab })));
const EditDrawer = lazy(() => import("./components/EditDrawer").then((m) => ({ default: m.EditDrawer })));

const LAZY_PAGES = new Set([3, 4]);

const HEADER_ICON =
  "grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-slate-600 shadow-sm ring-1 ring-slate-200 active:scale-95 disabled:opacity-50";

/** Cloud vs. device counts; risky drops are highlighted. */
function PushDiffTable({ report }: { report: PushSafetyReport }) {
  const rows = report.rows.filter((row) => row.cloud > 0 || row.device > 0);
  return (
    <table className="mt-3 w-full overflow-hidden rounded-xl bg-slate-50 text-[12px]">
      <thead>
        <tr className="text-[11px] text-slate-400">
          <th className="px-2.5 py-1.5 text-start font-bold">סוג</th>
          <th className="px-2 py-1.5 text-center font-bold">בענן</th>
          <th className="px-2 py-1.5 text-center font-bold">במכשיר</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className={row.risky ? "bg-rose-50 font-extrabold text-rose-700" : "text-slate-600"}>
            <td className="px-2.5 py-1">{row.label}</td>
            <td className="px-2 py-1 text-center">{row.cloud}</td>
            <td className="px-2 py-1 text-center">{row.device}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PageSkeleton() {
  return (
    <div className="space-y-2 px-3 pt-1" aria-busy="true" aria-label="טוען…">
      <div className="h-6 w-32 animate-pulse rounded-lg bg-slate-200/70" />
      {[0, 1, 2].map((row) => (
        <div key={row} className="h-14 animate-pulse rounded-2xl bg-white/80" />
      ))}
    </div>
  );
}

export default function App() {
  // One global soft-keyboard controller: --kb-inset, extra scroll room, field auto-alignment.
  useMobileKeyboardScroll();
  const {
    page,
    setPage,
    cloud,
    requestCreate,
    addDailyTask,
    snapshot,
    syncing,
    lastPush,
    checkPush,
    pushToCloud,
    forcePushLocalToCloud,
    exportBackup,
    restoreBackup,
    flushOneThingSync,
    navLock,
    composer,
  } = useApp();
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [visited, setVisited] = useState<Set<number>>(() => new Set([page]));
  const [editorUsed, setEditorUsed] = useState(false);
  const [forceOpen, setForceOpen] = useState(false);
  const [forcing, setForcing] = useState(false);
  const [checking, setChecking] = useState(false);
  /** Set when a push would shrink cloud data: nothing is written until it is confirmed. */
  const [guard, setGuard] = useState<{ mode: "push" | "force"; report: PushSafetyReport } | null>(null);
  const [restoreCandidate, setRestoreCandidate] = useState<AppSnapshot | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const syncFailed = cloud && lastPush !== null && !lastPush.ok;

  useEffect(() => {
    setVisited((current) => (current.has(page) ? current : new Set(current).add(page)));
  }, [page]);

  // Once opened, the editor stays mounted so its exit animation can play.
  useEffect(() => {
    if (composer) setEditorUsed(true);
  }, [composer]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const runPush = async () => {
    setGuard(null);
    const result = await pushToCloud();
    setNotice(
      result.ok
        ? `סונכרן עם הענן: ${result.categories} עולמות, ${result.bubbles} בועות`
        : `הדחיפה נכשלה: ${result.errors[0] ?? "שגיאה לא ידועה"}`,
    );
  };

  const handlePush = async () => {
    if (syncing || checking) return;
    setChecking(true);
    try {
      const check = await checkPush();
      if (!check.ok) setNotice(check.error);
      else if (check.report.risky) setGuard({ mode: "push", report: check.report });
      else await runPush();
    } finally {
      setChecking(false);
    }
  };

  const handleForcePush = async (confirmed = false) => {
    if (forcing) return;
    setForcing(true);
    try {
      if (!confirmed) {
        const check = await checkPush();
        if (!check.ok) {
          setForceOpen(false);
          setNotice(check.error);
          return;
        }
        if (check.report.risky) {
          setForceOpen(false);
          setGuard({ mode: "force", report: check.report });
          return;
        }
      }
      const result = await forcePushLocalToCloud();
      setGuard(null);
      if (result.ok) {
        setForceOpen(false);
        setNotice("הענן עודכן בהצלחה לפי המכשיר הזה");
      } else {
        setNotice(`הסנכרון הכפוי נכשל: ${result.errors[0] ?? "שגיאה לא ידועה"}`);
      }
    } finally {
      setForcing(false);
    }
  };

  const handleBackup = () => {
    exportBackup();
    setNotice("קובץ גיבוי נשמר במכשיר");
  };

  const handleBackupFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const read = readBackup(await file.text());
      if (read.ok) setRestoreCandidate(read.snapshot);
      else setNotice(read.error);
    } catch {
      setNotice("לא ניתן לקרוא את הקובץ");
    }
  };

  const handleRestore = async () => {
    if (!restoreCandidate || restoring) return;
    setRestoring(true);
    try {
      const result = await restoreBackup(restoreCandidate);
      setRestoreCandidate(null);
      setNotice(result.ok ? "הגיבוי שוחזר וסונכרן לענן" : `השחזור לא הושלם: ${result.errors[0] ?? "שגיאה לא ידועה"}`);
    } finally {
      setRestoring(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    flushOneThingSync();
    try {
      await signOutOwner();
    } catch (error) {
      console.warn("sign out failed", error);
      setNotice("ההתנתקות נכשלה. נסו שוב.");
    } finally {
      setSigningOut(false);
    }
  };

  const restoreCounts = restoreCandidate ? countContent(restoreCandidate) : null;
  const deviceCounts = restoreCandidate ? countContent(snapshot) : null;

  const lazyPage = (index: number, node: ReactElement) =>
    LAZY_PAGES.has(index) && !visited.has(index) ? <PageSkeleton /> : <Suspense fallback={<PageSkeleton />}>{node}</Suspense>;

  return (
    <div className="flex h-[100dvh] max-h-[100dvh] w-full max-w-[100vw] flex-col overflow-hidden overflow-x-hidden bg-gradient-to-br from-slate-50 via-slate-100/70 to-indigo-50/40">
      <header className="shrink-0 px-3 pb-1 pt-[max(2.75rem,calc(env(safe-area-inset-top,0px)+1rem))] sm:pt-4">
        <div className="flex items-center justify-between px-1">
          <div className="text-lg font-extrabold tracking-tight text-slate-800">
            עולמות
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {syncFailed ? (
              <button
                type="button"
                onClick={() => setForceOpen(true)}
                className="flex h-8 items-center gap-1 rounded-full bg-amber-50 px-2.5 text-[11px] font-bold text-rose-600 ring-1 ring-amber-300 active:scale-95"
                aria-haspopup="dialog"
                title="פתרון שגיאת הסנכרון"
              >
                <AlertTriangle size={12} className="text-amber-500" />
                שגיאת סנכרון
              </button>
            ) : (
              <div
                className="flex items-center gap-1 text-[11px] text-slate-400"
                title={cloud ? "סנכרון בענן" : "שמירה מקומית"}
              >
                {cloud ? <Cloud size={12} /> : <CloudOff size={12} />}
                <span className="sr-only sm:not-sr-only">{cloud ? "סנכרון בענן" : "שמירה מקומית"}</span>
              </div>
            )}
            <button
              type="button"
              onClick={handleBackup}
              className={HEADER_ICON}
              aria-label="גיבוי לקובץ"
              title="גיבוי לקובץ"
            >
              <Download size={15} />
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={restoring}
              className={HEADER_ICON}
              aria-label="שחזור מקובץ גיבוי"
              title="שחזור מקובץ גיבוי"
            >
              <Upload size={15} />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                void handleBackupFile(file);
              }}
            />
            <button
              type="button"
              onClick={() => void handlePush()}
              disabled={!cloud || syncing || checking}
              aria-busy={syncing || checking}
              className="flex h-8 items-center gap-1 rounded-full bg-slate-900 px-3 text-[11px] font-bold text-white shadow-sm active:scale-95 disabled:opacity-50"
              aria-label="דחיפה ידנית לענן"
              title="דחיפה ידנית לענן"
            >
              {syncing || checking ? <Loader2 size={14} className="animate-spin" /> : <CloudUpload size={14} />}
              {checking && !syncing ? "בודק…" : syncing ? "מסנכרן…" : "דחוף לענן"}
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
              className="flex h-8 shrink-0 items-center gap-1 rounded-full px-1.5 text-[11px] font-bold text-slate-400 hover:text-slate-600 disabled:opacity-50"
              aria-label="התנתק"
              title="התנתק"
            >
              <LogOut size={14} aria-hidden="true" />
              <span className="hidden sm:inline">התנתק</span>
            </button>
          </div>
        </div>
        {notice && (
          <div
            role="status"
            className="mx-1 mt-1 rounded-lg bg-slate-800 px-3 py-1.5 text-center text-[11px] text-white"
          >
            {notice}
          </div>
        )}
        <PageSwitcher page={page} onPage={setPage} />
      </header>

      <SwipePager page={page} onPage={setPage} locked={dragging || navLock}>
        <WorldMap onDragChange={setDragging} />
        <DailyTasks />
        <FocusHub />
        {lazyPage(3, <Successes />)}
        {lazyPage(4, <OneThingTab />)}
      </SwipePager>

      {page !== 2 && page !== 3 && page !== 4 && (
        <button
          type="button"
          onClick={() => {
            if (page === 1) addDailyTask();
            else requestCreate();
          }}
          className="fab-bottom fixed end-4 z-50 sm:end-6 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-slate-800 to-slate-950 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_12px_26px_-10px_rgba(79,70,229,0.55)] active:scale-95"
          aria-label={page === 1 ? "הוספת משימה" : "הוספה"}
          title={page === 1 ? "הוספת משימה" : "הוספה"}
        >
          <Plus size={24} />
        </button>
      )}

      {editorUsed && (
        <Suspense fallback={null}>
          <EditDrawer />
        </Suspense>
      )}
      <UndoToast />
      <ConfirmDialog
        open={guard !== null}
        tone={guard?.mode === "force" ? "danger" : "warning"}
        busy={forcing}
        title="במכשיר הזה יש הרבה פחות נתונים מאשר בענן"
        body={
          guard?.mode === "force"
            ? "דריסה תחליף את המשימות, ההצלחות וההגדרות שבענן במה שיש במכשיר הזה. השורות המסומנות יקטנו. מומלץ לבטל ולהוריד קודם גיבוי."
            : "ייתכן שהמכשיר לא מעודכן. אם תמשיכו, הנתונים ימוזגו: מה שקיים רק בענן יישמר ויירד למכשיר."
        }
        confirmLabel={guard?.mode === "force" ? "דרוס בכל זאת" : "מזג ודחוף"}
        onCancel={() => setGuard(null)}
        onConfirm={() => void (guard?.mode === "force" ? handleForcePush(true) : runPush())}
      >
        {guard && <PushDiffTable report={guard.report} />}
      </ConfirmDialog>
      <ConfirmDialog
        open={restoreCandidate !== null}
        tone="warning"
        busy={restoring}
        title="לשחזר מהגיבוי?"
        body="כל מה שבקובץ יחזור לערכו בזמן הגיבוי, כולל פריטים שנמחקו מאז. פריטים וימי ביצוע שנוספו אחרי הגיבוי יישארו."
        confirmLabel="שחזר"
        onCancel={() => setRestoreCandidate(null)}
        onConfirm={() => void handleRestore()}
      >
        {restoreCounts && deviceCounts && (
          <p className="mt-3 rounded-xl bg-slate-50 p-2.5 text-[12px] leading-relaxed text-slate-600">
            בקובץ: {restoreCounts.worlds} עולמות, {restoreCounts.bubbles} פריטים, {restoreCounts.checkins} ימי ביצוע.
            <br />
            במכשיר: {deviceCounts.worlds} עולמות, {deviceCounts.bubbles} פריטים, {deviceCounts.checkins} ימי ביצוע.
          </p>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={forceOpen}
        tone="warning"
        busy={forcing}
        title="שגיאת סנכרון מתמשכת"
        body="האם תרצה לדרוס את נתוני הענן ולעדכן אותם בדיוק לפי מה שמופיע כעת במכשיר זה?"
        confirmLabel="דרוס ענן וסנכרן (Force Sync) ☁️"
        onCancel={() => setForceOpen(false)}
        onConfirm={() => void handleForcePush()}
      >
        {lastPush && lastPush.errors.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-xl bg-amber-50 p-2.5 text-[11px] text-amber-800 ring-1 ring-amber-200" dir="auto">
            {lastPush.errors.map((error) => (
              <li key={error} className="break-words">{error}</li>
            ))}
          </ul>
        )}
      </ConfirmDialog>
    </div>
  );
}
