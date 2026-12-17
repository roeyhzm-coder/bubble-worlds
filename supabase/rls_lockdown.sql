-- ============================================================================
-- עולמות — נעילת הנתונים לבעלים יחיד (Row Level Security)
-- Bubble Worlds — single-owner RLS lockdown
-- ============================================================================
--
-- ⚠️  אזהרה: להריץ רק אחרי ש:
--     1. מסך ההתחברות כבר עלה לאתר החי.
--     2. יצרת את משתמש הבעלים (Supabase -> Authentication -> Users -> Add user).
--     3. התחברת איתו בהצלחה באתר החי, בכל המכשירים שלך.
--     הרצה מוקדמת מדי תחסום גם אותך עד שתתחבר.
--
-- ⚠️  WARNING: run this ONLY AFTER the login UI is deployed and you verified that
--     login works on the live app with the newly created owner user.
--
-- איפה ה-UID: Supabase -> Authentication -> Users -> המשתמש שלך -> User UID (העתקה).
-- בעורך ה-SQL: החלף (Find & Replace) את כל המופעים של  <OWNER_AUTH_UID>  ב-UID שלך.
-- Where to get it: Supabase -> Authentication -> Users -> your user -> "User UID".
-- Replace EVERY occurrence of  <OWNER_AUTH_UID>  below. If one is left, the cast to uuid
-- fails and the whole transaction rolls back, so nothing is half-applied.
--
-- הסקריפט לא מוחק ולא משנה אף שורת נתונים, ואפשר להריץ אותו שוב בבטחה.
-- No row is deleted or modified. Only bw_* tables are touched. Safe to re-run.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. הפעלת RLS על כל הטבלאות / Enable RLS on every app table
-- ----------------------------------------------------------------------------
alter table public.bw_categories   enable row level security;
alter table public.bw_bubbles      enable row level security;
alter table public.bw_app_settings enable row level security;
alter table public.bw_successes    enable row level security;

-- ----------------------------------------------------------------------------
-- 2. הסרת policies פתוחים / Drop the permissive policies
-- ----------------------------------------------------------------------------
-- אלה השמות מהסקריפט המקורי, ועוד שמות נפוצים של Supabase.
-- בדוק גם ידנית ב-Supabase Dashboard -> Authentication -> Policies אם נשארו policies בשם אחר
-- על טבלאות bw_*. (השאילתה בסוף הקובץ מציגה את כולם.)
-- Names created by the original init script, plus common Supabase template names.
-- Also check Dashboard -> Authentication -> Policies for differently named ones on bw_* tables.
drop policy if exists bw_categories_all   on public.bw_categories;
drop policy if exists bw_bubbles_all      on public.bw_bubbles;
drop policy if exists bw_app_settings_all on public.bw_app_settings;
drop policy if exists bw_successes_all    on public.bw_successes;

do $$
declare
  t text;
  p text;
begin
  foreach t in array array['bw_categories', 'bw_bubbles', 'bw_app_settings', 'bw_successes'] loop
    foreach p in array array[
      'Enable read access for all users',
      'Enable insert for all users',
      'Enable update for all users',
      'Enable delete for all users',
      'Enable all access for all users',
      'Enable insert for authenticated users only',
      'Public access',
      'Allow all',
      'Allow anon',
      'Allow public read access',
      'allow_all',
      'anon_all',
      'public_all'
    ] loop
      execute format('drop policy if exists %I on public.%I', p, t);
    end loop;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 3. policies לבעלים בלבד / Owner-only policies
-- ----------------------------------------------------------------------------

-- bw_categories (עולמות)
drop policy if exists bw_categories_owner_select on public.bw_categories;
drop policy if exists bw_categories_owner_insert on public.bw_categories;
drop policy if exists bw_categories_owner_update on public.bw_categories;
drop policy if exists bw_categories_owner_delete on public.bw_categories;
create policy bw_categories_owner_select on public.bw_categories
  for select to authenticated using (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_categories_owner_insert on public.bw_categories
  for insert to authenticated with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_categories_owner_update on public.bw_categories
  for update to authenticated
  using (auth.uid() = '<OWNER_AUTH_UID>'::uuid) with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_categories_owner_delete on public.bw_categories
  for delete to authenticated using (auth.uid() = '<OWNER_AUTH_UID>'::uuid);

-- bw_bubbles (בועות, פריטים והרגלים)
drop policy if exists bw_bubbles_owner_select on public.bw_bubbles;
drop policy if exists bw_bubbles_owner_insert on public.bw_bubbles;
drop policy if exists bw_bubbles_owner_update on public.bw_bubbles;
drop policy if exists bw_bubbles_owner_delete on public.bw_bubbles;
create policy bw_bubbles_owner_select on public.bw_bubbles
  for select to authenticated using (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_bubbles_owner_insert on public.bw_bubbles
  for insert to authenticated with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_bubbles_owner_update on public.bw_bubbles
  for update to authenticated
  using (auth.uid() = '<OWNER_AUTH_UID>'::uuid) with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_bubbles_owner_delete on public.bw_bubbles
  for delete to authenticated using (auth.uid() = '<OWNER_AUTH_UID>'::uuid);

-- bw_app_settings (משימות, הצלחות, "הדבר האחד", "לזכור לעשות" והגדרות)
drop policy if exists bw_app_settings_owner_select on public.bw_app_settings;
drop policy if exists bw_app_settings_owner_insert on public.bw_app_settings;
drop policy if exists bw_app_settings_owner_update on public.bw_app_settings;
drop policy if exists bw_app_settings_owner_delete on public.bw_app_settings;
create policy bw_app_settings_owner_select on public.bw_app_settings
  for select to authenticated using (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_app_settings_owner_insert on public.bw_app_settings
  for insert to authenticated with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_app_settings_owner_update on public.bw_app_settings
  for update to authenticated
  using (auth.uid() = '<OWNER_AUTH_UID>'::uuid) with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_app_settings_owner_delete on public.bw_app_settings
  for delete to authenticated using (auth.uid() = '<OWNER_AUTH_UID>'::uuid);

-- bw_successes (טבלה ישנה; ההצלחות נשמרות היום ב-bw_app_settings / legacy table)
drop policy if exists bw_successes_owner_select on public.bw_successes;
drop policy if exists bw_successes_owner_insert on public.bw_successes;
drop policy if exists bw_successes_owner_update on public.bw_successes;
drop policy if exists bw_successes_owner_delete on public.bw_successes;
create policy bw_successes_owner_select on public.bw_successes
  for select to authenticated using (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_successes_owner_insert on public.bw_successes
  for insert to authenticated with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_successes_owner_update on public.bw_successes
  for update to authenticated
  using (auth.uid() = '<OWNER_AUTH_UID>'::uuid) with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_successes_owner_delete on public.bw_successes
  for delete to authenticated using (auth.uid() = '<OWNER_AUTH_UID>'::uuid);

-- ----------------------------------------------------------------------------
-- 4. חגורת ביטחון / Safety net
-- ----------------------------------------------------------------------------
-- policy מסוג RESTRICTIVE חל בנוסף לכל policy אחר. כך גם policy פתוח בשם לא מוכר, שלא הוסר
-- בשלב 2, לא יכול לתת גישה לאף אחד חוץ מהבעלים.
-- A RESTRICTIVE policy is ANDed with every other policy, so an unknown permissive policy that
-- survived step 2 still cannot let anyone but the owner in.
drop policy if exists bw_categories_owner_guard   on public.bw_categories;
drop policy if exists bw_bubbles_owner_guard      on public.bw_bubbles;
drop policy if exists bw_app_settings_owner_guard on public.bw_app_settings;
drop policy if exists bw_successes_owner_guard    on public.bw_successes;
create policy bw_categories_owner_guard on public.bw_categories as restrictive for all to public
  using (auth.uid() = '<OWNER_AUTH_UID>'::uuid) with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_bubbles_owner_guard on public.bw_bubbles as restrictive for all to public
  using (auth.uid() = '<OWNER_AUTH_UID>'::uuid) with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_app_settings_owner_guard on public.bw_app_settings as restrictive for all to public
  using (auth.uid() = '<OWNER_AUTH_UID>'::uuid) with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);
create policy bw_successes_owner_guard on public.bw_successes as restrictive for all to public
  using (auth.uid() = '<OWNER_AUTH_UID>'::uuid) with check (auth.uid() = '<OWNER_AUTH_UID>'::uuid);

-- גולש לא מחובר (anon) לא צריך שום גישה לטבלאות האלה.
-- Signed-out visitors need no access at all; the signed-in owner does.
revoke all on public.bw_categories, public.bw_bubbles, public.bw_app_settings, public.bw_successes from anon;
grant select, insert, update, delete
  on public.bw_categories, public.bw_bubbles, public.bw_app_settings, public.bw_successes to authenticated;

-- ----------------------------------------------------------------------------
-- 5. bw_daily_tasks: קיימת ב-init-db.sql אבל לא בפרויקט החי, ולכן ננעלת רק אם היא קיימת.
--    Defined in init-db.sql but unused by the app and absent from the live project.
--    Locked completely (RLS, no policies) if it exists.
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.bw_daily_tasks') is not null then
    execute 'alter table public.bw_daily_tasks enable row level security';
    execute 'drop policy if exists bw_daily_tasks_all on public.bw_daily_tasks';
    execute 'revoke all on public.bw_daily_tasks from anon';
  end if;
end $$;

commit;

-- ----------------------------------------------------------------------------
-- 6. בדיקה / Check (read-only)
-- ----------------------------------------------------------------------------
-- צפוי: 5 שורות לכל טבלה (4 owner_* ואחת owner_guard). שורה אחרת = policy ישן שכדאי למחוק
-- ב-Dashboard -> Authentication -> Policies.
-- Expected: 5 rows per table. Anything else is an old policy worth removing.
select tablename, policyname, permissive, roles, cmd
from pg_policies
where schemaname = 'public' and tablename like 'bw\_%'
order by tablename, policyname;
