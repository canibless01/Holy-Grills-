-- Progressive profiling
-- ====================
-- Signup collects identity only: name, email, phone, password, campus. The
-- faculty, department, academic level and birthday are collected later, from the
-- completion card at checkout or from the Profile page.
--
-- This migration does three things:
--   1. makes those columns optional at the database level (they were only
--      required by the register route, but a NOT NULL here would still break a
--      signup that no longer sends them),
--   2. adds `profiles.profile_completed`, kept correct by a trigger so SQL
--      reports can filter on it without re-deriving the rule,
--   3. backfills the flag for every existing row.
--
-- The authoritative definition of "complete" is the same three fields the API
-- uses in app/services/profile_completion.py. Change both together.

-- 1. Optional at signup ------------------------------------------------------

alter table public.profiles alter column date_of_birth    drop not null;
alter table public.profiles alter column department       drop not null;
alter table public.profiles alter column department_id    drop not null;
alter table public.profiles alter column faculty          drop not null;
alter table public.profiles alter column academic_level   drop not null;
alter table public.profiles alter column academic_level_id drop not null;

-- 2. The flag ----------------------------------------------------------------

alter table public.profiles
  add column if not exists profile_completed boolean not null default false;

comment on column public.profiles.profile_completed is
  'True once department, academic level and date of birth are all present. Maintained by trg_hg_profile_completion.';

create or replace function public.hg_profile_completion_flag()
returns trigger
language plpgsql
as $$
begin
  new.profile_completed := (
    (nullif(btrim(coalesce(new.department, '')), '') is not null or new.department_id is not null)
    and (nullif(btrim(coalesce(new.academic_level, '')), '') is not null or new.academic_level_id is not null)
    and new.date_of_birth is not null
  );
  return new;
end;
$$;

drop trigger if exists trg_hg_profile_completion on public.profiles;
create trigger trg_hg_profile_completion
  before insert or update on public.profiles
  for each row execute function public.hg_profile_completion_flag();

-- A partial index keeps "who still needs to finish" cheap for admin and reports.
create index if not exists profiles_profile_incomplete_idx
  on public.profiles (id)
  where profile_completed = false;

-- 3. Backfill ----------------------------------------------------------------

update public.profiles
set profile_completed = (
  (nullif(btrim(coalesce(department, '')), '') is not null or department_id is not null)
  and (nullif(btrim(coalesce(academic_level, '')), '') is not null or academic_level_id is not null)
  and date_of_birth is not null
)
where profile_completed is distinct from (
  (nullif(btrim(coalesce(department, '')), '') is not null or department_id is not null)
  and (nullif(btrim(coalesce(academic_level, '')), '') is not null or academic_level_id is not null)
  and date_of_birth is not null
);
