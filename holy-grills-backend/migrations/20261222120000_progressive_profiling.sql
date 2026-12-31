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
-- It does three things:
--   1. makes the profiling columns optional, so a signup that no longer sends
--      them cannot fail on a NOT NULL,
--   2. adds `profiles.profile_completed`, kept correct by a trigger, so SQL
--      reports and admin filters can ask "who still needs to finish" cheaply,
--   3. backfills the flag for every existing row.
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

commit;

-- Verification (read only, safe to run):
-- select profile_completed, count(*)
-- from public.profiles
-- group by profile_completed;
