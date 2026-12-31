-- Progressive profiling: one file, one paste
-- ==========================================
-- Signup collects identity only (name, nickname, email, phone, campus, password,
-- referral, marketing opt-in). Department, academic level and birthday are
-- collected afterwards, one saved step at a time, from the dashboard, the profile
-- page or the checkout.
--
-- This is the ONLY SQL needed for that feature. It is idempotent: running it
-- twice changes nothing. Paste the whole file into the Supabase SQL editor once.
--
-- It does six things:
--   1. makes the profiling columns optional, so a signup that no longer sends
--      them cannot fail on a NOT NULL,
--   2. adds `profiles.profile_completed`, kept correct by a trigger, so SQL
--      reports and admin filters can ask "who still needs to finish" cheaply,
--   3. backfills the flag for every existing row,
--   4. rebuilds reporting_profiles so admins can filter on the new column
--      (`select t.*` freezes the column list at creation time),
--   5. fills the readable department and faculty text for rows that carry only
--      `department_id`, because the birthday report and the department birthday
--      wish read the text,
--   6. clears the study references left behind on already-anonymised profiles.
--
-- `profile_completed` is written only by the trigger below. The API reads it and
-- never sends it, so no request can set its own flag.
--
-- The single definition of "complete" lives in public.hg_profile_row_complete.
-- It reads the row as JSON, so it works whether or not a given optional column
-- (academic_level_id, department_id) exists in this database. The API computes
-- the same three fields in app/services/profile_completion.py; change both
-- together.

begin;

-- 1. Optional at signup ------------------------------------------------------
-- Each column is checked before it is touched, so a missing or already nullable
-- column never aborts the file halfway through.

do $$
declare
  col text;
  optional_columns text[] := array[
    'date_of_birth', 'department', 'department_id',
    'faculty', 'academic_level', 'academic_level_id'
  ];
begin
  foreach col in array optional_columns loop
    if exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'profiles'
        and column_name = col
        and is_nullable = 'NO'
    ) then
      execute format('alter table public.profiles alter column %I drop not null', col);
      raise notice 'progressive profiling: % is now optional', col;
    end if;
  end loop;
end $$;

-- 2. The flag ----------------------------------------------------------------

alter table public.profiles
  add column if not exists profile_completed boolean not null default false;

comment on column public.profiles.profile_completed is
  'True once department, academic level and date of birth are present. Maintained by trg_hg_profile_completion; see public.hg_profile_row_complete.';

-- The one definition. JSON access means the function never depends on a column
-- that this database might not have.
create or replace function public.hg_profile_row_complete(p_row jsonb)
returns boolean
language sql
immutable
as $$
  select
    (nullif(btrim(coalesce(p_row ->> 'department', '')), '') is not null
      or nullif(btrim(coalesce(p_row ->> 'department_id', '')), '') is not null)
    and
    (nullif(btrim(coalesce(p_row ->> 'academic_level', '')), '') is not null
      or nullif(btrim(coalesce(p_row ->> 'academic_level_id', '')), '') is not null)
    and
    (nullif(btrim(coalesce(p_row ->> 'date_of_birth', '')), '') is not null);
$$;

create or replace function public.hg_profile_completion_flag()
returns trigger
language plpgsql
as $$
begin
  new.profile_completed := public.hg_profile_row_complete(to_jsonb(new));
  return new;
end;
$$;

drop trigger if exists trg_hg_profile_completion on public.profiles;
create trigger trg_hg_profile_completion
  before insert or update on public.profiles
  for each row execute function public.hg_profile_completion_flag();

-- Pending profiles are the ones admins chase; the partial index keeps that cheap.
create index if not exists profiles_profile_incomplete_idx
  on public.profiles (id)
  where profile_completed = false;

-- 3. Backfill ----------------------------------------------------------------

update public.profiles
set profile_completed = public.hg_profile_row_complete(to_jsonb(public.profiles))
where profile_completed is distinct from public.hg_profile_row_complete(to_jsonb(public.profiles));

-- 4. Reporting view: expose the flag -----------------------------------------
-- A view written as `select t.*` keeps the columns it had when it was created,
-- so the new flag is invisible to admins until the view is rebuilt. Only rebuild
-- when the column is actually missing, and never let this step abort the file.

do $pp_view$
begin
  if exists (select 1 from pg_views where schemaname = 'public' and viewname = 'reporting_profiles')
     and not exists (
       select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'reporting_profiles'
          and column_name = 'profile_completed'
     ) then
    begin
      execute 'drop view public.reporting_profiles';
      execute $view$create view public.reporting_profiles with (security_invoker = true) as
        select t.* from public.profiles t where t.role::text <> 'super_admin'$view$;
      execute 'revoke all on public.reporting_profiles from public, anon, authenticated, service_role';
      execute 'grant select on public.reporting_profiles to authenticated, service_role';
      raise notice 'progressive profiling: reporting_profiles now exposes profile_completed';
    exception when others then
      raise warning 'progressive profiling: reporting_profiles was not rebuilt (%). The flag is still on public.profiles; rebuild the view by hand if a report needs it.', sqlerrm;
    end;
  end if;
end $pp_view$;

-- 5. Department text beside the id ------------------------------------------
-- Some rows carry only `department_id`. The monthly birthday report and the
-- department birthday wish read `department` / `faculty` as text, so a row with
-- just an id shows a blank department. Fill the text where it is missing.
-- The API writes the name and the faculty on every save from now on; this only
-- repairs what is already stored.

do $pp_dept$
declare
  has_faculty boolean := exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'profiles' and column_name = 'faculty'
  );
  stmt text;
begin
  if to_regclass('public.departments') is null
     or not exists (
       select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'profiles' and column_name = 'department'
     ) then
    raise notice 'progressive profiling: no department column here, nothing to backfill';
    return;
  end if;

  stmt := 'update public.profiles p set department = d.name'
       || case when has_faculty
               then ', faculty = coalesce(nullif(btrim(p.faculty), ''''), d.faculty)'
               else '' end
       || ' from public.departments d'
       || ' where p.department_id = d.id'
       || ' and nullif(btrim(coalesce(p.department, '''')), '''') is null';
  execute stmt;
  raise notice 'progressive profiling: department text filled from department_id';
end $pp_dept$;

-- 6. Anonymised rows keep no study reference ---------------------------------
-- hg_anonymize_user scrubs names, email and phone but left `department_id`
-- behind, which still says which department a deleted person studied in. The
-- deletion route now clears these itself; this repairs the rows already
-- anonymised and keeps the file honest for databases of different ages.

do $pp_anon$
declare
  candidates text[] := array['department_id', 'academic_level_id', 'department', 'faculty', 'academic_level'];
  present text[] := array[]::text[];
  col text;
  sets text;
begin
  foreach col in array candidates loop
    if exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'profiles' and column_name = col
    ) then
      present := present || col;
    end if;
  end loop;

  if array_length(present, 1) is null then
    raise notice 'progressive profiling: no study columns to clear';
    return;
  end if;

  select string_agg(format('%s = null', quote_ident(c)), ', ') into sets from unnest(present) as c;
  execute format(
    'update public.profiles set %s where coalesce(email, '''') ilike ''%%@deleted.holygrills.com.ng''',
    sets
  );
  raise notice 'progressive profiling: study references cleared on anonymised profiles';
end $pp_anon$;

commit;

-- Verification (read only, safe to run):
-- select profile_completed, count(*)
-- from public.profiles
-- group by profile_completed;
--
-- select count(*) from public.profiles
--  where nullif(btrim(coalesce(department, '')), '') is null and department_id is not null;
--   -> should be 0 when the departments table has the row
--
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'reporting_profiles' and column_name = 'profile_completed';
--   -> one row when the view was rebuilt
