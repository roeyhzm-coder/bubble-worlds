import type { Session } from "@supabase/supabase-js";
import { CloudOff, Loader2, Lock } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { isAllowedOwner, isNetworkFailure, loginErrorText, signOutOwner } from "../lib/auth";
import { getAuthClient, isCloudEnabled, setCloudAccess } from "../lib/supabase";

type GateStatus = "checking" | "offline" | "signedOut" | "ready";

const UNAUTHORIZED_TEXT = "המשתמש הזה אינו מורשה להיכנס לאפליקציה.";

function Shell({ children }: { children: ReactNode }) {
  return (
    <main
      dir="rtl"
      className="grid min-h-[100dvh] w-full place-items-center overflow-y-auto bg-gradient-to-br from-slate-50 via-slate-100/70 to-indigo-50/40 px-4 py-[max(2.75rem,env(safe-area-inset-top))]"
    >
      {children}
    </main>
  );
}

/**
 * Single-owner gate. The app (and with it every data request) mounts only after getSession()
 * returned a valid session; there is no sign-up flow on purpose.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GateStatus>("checking");
  const [notice, setNotice] = useState<string | null>(null);

  const apply = useCallback((session: Session | null) => {
    if (session && isAllowedOwner(session)) {
      setCloudAccess(true);
      setNotice(null);
      setStatus("ready");
      return;
    }
    setCloudAccess(false);
    setStatus("signedOut");
    if (session) {
      setNotice(UNAUTHORIZED_TEXT);
      void signOutOwner().catch((error: unknown) => console.warn("sign out failed", error));
    }
  }, []);

  const check = useCallback(async () => {
    setStatus("checking");
    try {
      const client = await getAuthClient();
      if (!client) return;
      const { data, error } = await client.auth.getSession();
      if (!data.session && error && isNetworkFailure(error)) setStatus("offline");
      else apply(data.session);
    } catch (error) {
      console.warn("session check failed", error);
      setStatus("offline");
    }
  }, [apply]);

  useEffect(() => {
    if (!isCloudEnabled) return;
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    void check();
    void getAuthClient()
      .then((client) => {
        if (!client || cancelled) return;
        const { data } = client.auth.onAuthStateChange((event, session) => {
          // check() owns the first answer: INITIAL_SESSION can't tell "offline" from "signed out".
          if (event === "INITIAL_SESSION") return;
          // Deferred: calling back into supabase.auth inside this callback can deadlock.
          window.setTimeout(() => {
            if (!cancelled) apply(session);
          }, 0);
        });
        unsubscribe = () => data.subscription.unsubscribe();
      })
      .catch((error: unknown) => console.warn("auth listener failed", error));
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [apply, check]);

  useEffect(() => {
    if (status !== "offline") return;
    const retry = () => void check();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [check, status]);

  if (!isCloudEnabled)
    return (
      <Shell>
        <p role="alert" className="max-w-sm rounded-2xl bg-white p-5 text-center text-sm font-bold text-slate-600 shadow-soft">
          החיבור לענן לא מוגדר, ולכן אי אפשר לאמת את הבעלים. יש להגדיר VITE_SUPABASE_URL ו-VITE_SUPABASE_ANON_KEY.
        </p>
      </Shell>
    );
  if (status === "ready") return <>{children}</>;
  if (status === "checking")
    return (
      <Shell>
        <div role="status" className="flex flex-col items-center gap-3 text-sm font-bold text-slate-500">
          <Loader2 size={28} className="animate-spin text-indigo-500" aria-hidden="true" />
          בודק התחברות…
        </div>
      </Shell>
    );
  if (status === "offline")
    return (
      <Shell>
        <div role="alert" className="w-full max-w-sm rounded-2xl bg-white p-5 text-center shadow-soft">
          <CloudOff size={26} className="mx-auto text-slate-400" aria-hidden="true" />
          <p className="mt-2 text-[15px] font-extrabold text-slate-800">אין חיבור לשרת</p>
          <p className="mt-1 text-[13px] text-slate-500">צריך אינטרנט כדי לאמת את ההתחברות. הנתונים שבמכשיר שמורים.</p>
          <button
            type="button"
            onClick={() => void check()}
            className="mt-4 h-11 w-full rounded-xl bg-slate-900 text-sm font-extrabold text-white active:scale-[0.99]"
          >
            נסה שוב
          </button>
        </div>
      </Shell>
    );
  return <LoginForm notice={notice} onAttempt={() => setNotice(null)} onSession={apply} />;
}

function LoginForm({
  notice,
  onAttempt,
  onSession,
}: {
  notice: string | null;
  onAttempt: () => void;
  onSession: (session: Session | null) => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inflight = useRef(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setError(null);
    onAttempt();
    try {
      const client = await getAuthClient();
      if (!client) return;
      const { data, error: failure } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (failure) setError(loginErrorText(failure));
      else onSession(data.session);
    } catch (failure) {
      setError(loginErrorText(failure));
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  };

  const message = error ?? notice;
  const field =
    "mt-1 h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-base text-slate-800 outline-none focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100";
  return (
    <Shell>
      <form onSubmit={(e) => void submit(e)} className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-soft">
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-indigo-50 text-indigo-600">
          <Lock size={20} aria-hidden="true" />
        </span>
        <h1 className="mt-3 text-xl font-extrabold text-slate-800">עולמות</h1>
        <p className="mt-0.5 text-[13px] text-slate-500">כניסה לבעל האפליקציה בלבד</p>
        <label className="mt-5 block text-[12px] font-extrabold text-slate-600">
          אימייל
          <input
            type="email"
            name="email"
            dir="ltr"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={field}
          />
        </label>
        <label className="mt-3 block text-[12px] font-extrabold text-slate-600">
          סיסמה
          <input
            type="password"
            name="password"
            dir="ltr"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={field}
          />
        </label>
        {message && (
          <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-[13px] font-bold text-rose-700 ring-1 ring-rose-200">
            {message}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-[15px] font-extrabold text-white shadow-sm active:scale-[0.99] disabled:opacity-60"
        >
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {busy ? "מתחבר…" : "כניסה"}
        </button>
      </form>
    </Shell>
  );
}
