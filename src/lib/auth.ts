import type { Session } from "@supabase/supabase-js";
import { getAuthClient } from "./supabase";

/** Optional UX check only: the real protection is the RLS policy on the owner's user id. */
const ALLOWED_EMAIL = (import.meta.env.VITE_ALLOWED_OWNER_EMAIL ?? "").trim().toLowerCase();

export function isAllowedOwner(session: Session): boolean {
  return !ALLOWED_EMAIL || (session.user.email ?? "").trim().toLowerCase() === ALLOWED_EMAIL;
}

/** Signs out this device only; the owner's other devices stay connected. Local data is kept. */
export async function signOutOwner(): Promise<void> {
  const client = await getAuthClient();
  await client?.auth.signOut({ scope: "local" });
}

interface AuthFailure {
  name?: string;
  code?: string;
  status?: number;
}

/** No answer from the server (offline, timeout), as opposed to a rejected login or session. */
export function isNetworkFailure(error: unknown): boolean {
  const failure = (error ?? {}) as AuthFailure;
  return failure.name === "AuthRetryableFetchError" || failure.name === "TypeError" || failure.status === 0;
}

export function loginErrorText(error: unknown): string {
  const failure = (error ?? {}) as AuthFailure;
  if (isNetworkFailure(error)) return "אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.";
  if (failure.code === "invalid_credentials") return "האימייל או הסיסמה שגויים.";
  if (failure.code === "email_not_confirmed") return "המשתמש עדיין לא אושר. יש לאשר אותו ב-Supabase ← Authentication ← Users.";
  if (failure.status === 429) return "יותר מדי ניסיונות. המתינו דקה ונסו שוב.";
  return "ההתחברות נכשלה. נסו שוב.";
}
