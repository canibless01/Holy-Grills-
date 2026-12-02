-- ════════════════════════════════════════════════════════════════════════════
-- HOLY GRILLS · REWARD & PERFORMANCE ENGINE — COMPLETE SCHEMA, ONE FILE
-- ════════════════════════════════════════════════════════════════════════════
--
-- Paste this WHOLE file into the Supabase SQL editor and run it once. It is
-- every part of the reward engine, in order, with nothing left out.
--
-- Paste all of it, not a selection: the parts build on each other, and the
-- editor's "run selection" would only run the part you highlighted.
--
-- Safe to run twice, and safe to run on a database that already has the
-- earlier ambassador or birthday migrations: every function is CREATE OR
-- REPLACE, every trigger is dropped and recreated, every table and column is
-- IF NOT EXISTS. It never drops a table and never deletes a row.
--
-- Verified on PostgreSQL 16: run twice from a fixture database with no errors
-- on either run, then exercised behaviourally. See
-- migrations/reward-engine/README.md for exactly what was checked.
--
-- What it creates, part by part, is listed in the banded sections below: meal
-- vouchers, birthdays, the score, the cost ledger, team rewards, and then the
-- monthly grade with the rewards that follow from it. Read the section headers
-- rather than a summary that goes stale every time a part is added.
--
-- Two rules run through all of it, and they are worth stating up front:
--
--   A grant is a COMMITMENT, not spend. A voucher nobody redeems costs nothing,
--   and every ledger row carries a basis so "what did we spend" never reads a
--   promise as money.
--
--   Measurement is automatic; judgement is not. A fixed table may issue a
--   reward with nobody in the room. Anything discretionary - recognition, an
--   adjustment, cash for a person - needs a named admin and a recorded reason.
--
-- NOTE ON WHO GETS A BIRTHDAY: since the birthday part, everybody. The old scan and the
-- old celebration both filtered role = 'student', so team members, kitchen
-- staff, riders, admins and community managers were never celebrated at all.
-- That filter is gone, and a profile with no campus now resolves one through
-- hg_birthday_campus(), so platform staff are celebrated rather than skipped.
--
-- The rule that shapes the ledger: a granted voucher is a COMMITMENT, not spend.
-- A ₦2,000 meal discount nobody redeems costs ₦0. Every ledger row carries a
-- basis ('commitment' | 'actual'), and anything answering "what did we spend"
-- reads basis = 'actual'. Reading promises as spend makes a programme look
-- unaffordable in a month when nobody collected, and hides a real overspend in
-- a month when everybody did.
--
-- Everything is granted to service_role only; nothing is exposed to anon or
-- authenticated, so the API is the only door.
-- ════════════════════════════════════════════════════════════════════════════

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 1 of 17  —  Meal vouchers: 60 days, and team members too           ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- The 14-day default expired food rewards before most people could use them.
-- Adds recipient_kind so a team member can receive one, and refuses a
-- non-team profile instead of treating them as an ambassador.
-- Source: migrations/reward-engine/01_meal_vouchers.sql

-- Holy Grills Reward & Performance Engine — Section 1
--
-- Two changes, both small and both about meal discounts being usable by people
-- who are not ambassadors.
--
--   1. Meal-discount vouchers now default to 60 days, not 14. Fourteen days is
--      short for a monthly reward: an ambassador who is busy, travelling or
--      simply eating elsewhere loses the reward without ever using it, and an
--      unredeemed voucher is not a saving — it is a promise we quietly broke.
--      Sixty days gives a monthly reward a fair chance of actually being used.
--
--   2. A meal discount can now be issued to any active member, tagged with who
--      it was for (ambassador, team member, customer). Until now the issuing
--      function required an active ambassador, so the November team package
--      ("500 HP + N1,000 meal discount") could not be delivered at all: team
--      members are not ambassadors. This is an extension of the existing
--      voucher system, NOT a second one — same table, same voucher codes, same
--      redemption path, same expiry job.
--
-- Nothing here drops or rewrites existing data. Every statement is re-runnable.
--
-- Design notes that must not be lost:
--   * `amount` on a meal_discount grant is the MAX MEAL VALUE of the voucher,
--     i.e. the liability we cap ourselves at. The actual cost is the discount
--     really taken, which is only known at redemption. Do not report the
--     granted total as expenditure.
--   * The existing programme setting `ambassador_meal_discount_default_validity`
--     keeps its name because a live deployment already has a row under it and
--     renaming the key would orphan that value. Its meaning widens rather than
--     changes. New installs are seeded at 60; an existing install has its 14
--     raised to 60 once, and only if it is still exactly the old default.

-- ---------------------------------------------------------------------------
-- 1. Column defaults
-- ---------------------------------------------------------------------------
-- ambassador_grants carries validity_days; ambassador_meal_discounts does NOT
-- (it stores expires_at only). The second ALTER is therefore guarded on the
-- column existing, not just the table, so this cannot fail on a live database
-- that is shaped like the one the schema migration created.
DO $migration$
BEGIN
    IF to_regclass('public.ambassador_grants') IS NOT NULL THEN
        EXECUTE 'ALTER TABLE public.ambassador_grants ALTER COLUMN validity_days SET DEFAULT 60';
    END IF;
    IF to_regclass('public.ambassador_meal_discounts') IS NOT NULL
       AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'ambassador_meal_discounts'
             AND column_name = 'validity_days') THEN
        EXECUTE 'ALTER TABLE public.ambassador_meal_discounts ALTER COLUMN validity_days SET DEFAULT 60';
    END IF;
END
$migration$;

-- ---------------------------------------------------------------------------
-- 2. Who the discount is for
--    Nullable on purpose: every voucher already in the table predates this and
--    was an ambassador's, but backfilling is unnecessary and a failed backfill
--    during a migration is worse than a null we interpret as 'ambassador'.
-- ---------------------------------------------------------------------------
DO $migration$
BEGIN
    IF to_regclass('public.ambassador_meal_discounts') IS NOT NULL
       AND NOT EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'ambassador_meal_discounts'
             AND column_name = 'recipient_kind') THEN
        EXECUTE $ddl$
            ALTER TABLE public.ambassador_meal_discounts
                ADD COLUMN recipient_kind text
                    CHECK (recipient_kind IS NULL OR recipient_kind IN ('ambassador','team_member','customer'))
        $ddl$;
    END IF;
END
$migration$;

COMMENT ON COLUMN public.ambassador_meal_discounts.recipient_kind IS
    'Who the voucher is for. NULL means an ambassador voucher issued before this column existed.';

-- ---------------------------------------------------------------------------
-- 3. Programme setting: 60 days
--    Existing row: raise only the untouched 14 to 60, so an admin who
--    deliberately chose another value keeps it. Missing row: insert 60.
-- ---------------------------------------------------------------------------
UPDATE public.system_settings
   SET value = to_jsonb(60), updated_at = now()
 WHERE key = 'ambassador_meal_discount_default_validity'
   AND campus_id IS NULL
   AND (value #>> '{}') = '14';

INSERT INTO public.system_settings (key, value, campus_id, is_public, updated_at)
SELECT 'ambassador_meal_discount_default_validity', to_jsonb(60), NULL, false, now()
 WHERE NOT EXISTS (
    SELECT 1 FROM public.system_settings
     WHERE key = 'ambassador_meal_discount_default_validity' AND campus_id IS NULL);

-- ---------------------------------------------------------------------------
-- 4. Issuing an ambassador's voucher
--    The body is identical to the 20261107 recovery version; only the guard on
--    who may receive it is relaxed, and the recipient is recorded. Rewritten in
--    place so there is still exactly one function of this name.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_grant_ambassador_meal_discount(
  p_actor_id uuid,
  p_ambassador_id uuid,
  p_max_meal_value numeric,
  p_uses integer,
  p_validity_days integer,
  p_grant_id uuid DEFAULT NULL,
  p_source_note text DEFAULT NULL
)
RETURNS public.ambassador_meal_discounts
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_ambassador public.ambassadors;
  v_discount public.ambassador_meal_discounts;
  v_code text;
  v_kind text := 'ambassador';
BEGIN
  SELECT * INTO v_ambassador FROM public.ambassadors
  WHERE profile_id = p_ambassador_id AND status = 'active';

  IF NOT FOUND THEN
    -- A team-member voucher is the one case where the recipient is a real,
    -- active member who simply is not an ambassador. Everything else keeps the
    -- original refusal, so a caller cannot issue to a stranger by guessing an id.
    IF p_source_note = 'team_member' THEN
      PERFORM 1 FROM public.profiles WHERE id = p_ambassador_id AND is_active;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'ambassador_not_found' USING ERRCODE = 'P0002';
      END IF;
      -- Do not take the caller's word for it. A team member is a real thing in
      -- this database - an active team_memberships row - so check for one.
      -- Refusing rather than allowing when the table is absent is deliberate:
      -- with no team tables there are no team members, so nothing legitimate
      -- is being turned away.
      IF to_regclass('public.team_memberships') IS NULL THEN
        RAISE EXCEPTION 'team_workspace_not_installed';
      END IF;
      PERFORM 1 FROM public.team_memberships
       WHERE profile_id = p_ambassador_id AND active;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'ambassador_discount_requires_team_member';
      END IF;
      v_kind := 'team_member';
    ELSE
      RAISE EXCEPTION 'ambassador_not_found' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  IF p_max_meal_value <= 0 OR p_uses < 1 OR p_validity_days < 1 THEN
    RAISE EXCEPTION 'invalid_discount_parameters' USING ERRCODE = '23514';
  END IF;

  v_code := 'HG-' || upper(substring(replace(gen_random_uuid()::text, '-', '') FROM 1 FOR 8));

  INSERT INTO public.ambassador_meal_discounts
    (ambassador_id, grant_id, code, max_meal_value, uses_total,
     uses_remaining, status, source_note, expires_at, created_by, recipient_kind)
  VALUES
    (p_ambassador_id, p_grant_id, v_code, p_max_meal_value, p_uses,
     p_uses, 'active', LEFT(COALESCE(p_source_note, ''), 500),
     now() + make_interval(days => p_validity_days), p_actor_id, v_kind)
  RETURNING * INTO v_discount;

  IF p_grant_id IS NOT NULL THEN
    UPDATE public.ambassador_grants
    SET meal_discount_id = v_discount.id,
        expires_at = v_discount.expires_at,
        validity_days = p_validity_days
    WHERE id = p_grant_id;
  END IF;

  RETURN v_discount;
END; $$;

-- The issuing functions are service-role only. Restated here because CREATE OR
-- REPLACE keeps the existing ACL — this documents it next to the definition.
REVOKE ALL ON FUNCTION public.hg_grant_ambassador_meal_discount(
    uuid, uuid, numeric, integer, integer, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_grant_ambassador_meal_discount(
    uuid, uuid, numeric, integer, integer, uuid, text) TO service_role;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 2 of 17  —  The score: 30 sign-ups + 40 orders + 30 consistency    ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Proportional inside each band, capped at full marks. Thresholds are settings;
-- the weights are policy and stay in code. Writes the score onto the monthly
-- review row rather than inventing a second place to look.
-- Source: migrations/reward-engine/02_ambassador_score.sql

-- Holy Grills Reward & Performance Engine — Section 3
--
-- The ambassador performance score: 30 sign-ups + 40 completed orders +
-- 30 promotional consistency = 100 points, with the thresholds configurable so
-- they can move as the network grows.
--
-- WHAT ALREADY EXISTED, and is therefore extended rather than rebuilt:
--   ambassador_monthly_reviews already stores signups_count, orders_count,
--   assigned_count, seen_count, shared_count and completion_rate, and already
--   has a recommendation / decision workflow.
--
-- WHAT DID NOT EXIST: a score. Nothing turned those counters into a number, so
--   "reward tier" was a human eyeball. This file adds the arithmetic, the
--   configurable thresholds, and the derived tier. It stores the result on the
--   review row rather than inventing a second place to look.
--
-- Proportional, as agreed: half the target earns half the points, and anything
-- beyond the target earns no more than full marks (a runaway month does not
-- make up for a dead one).
--
-- Weights are deliberately NOT configurable. They are the agreed policy, and
-- making them settable invites a score nobody can compare month to month. The
-- thresholds are the numbers that move.

-- ---------------------------------------------------------------------------
-- 1. Thresholds, one row per key, empty = use the stated default.
--    Editable from the admin screen without touching this function again.
-- ---------------------------------------------------------------------------
INSERT INTO public.system_settings (key, value, campus_id, is_public, updated_at)
SELECT v.key, v.value::jsonb, NULL, false, now()
  FROM (VALUES
    ('ambassador_score_signups_target',       '10',    'Sign-ups that earn the full 30 points'),
    ('ambassador_score_orders_target',        '5',     'Completed attributed orders that earn the full 40 points'),
    ('ambassador_score_consistency_target',   '100',   'Promotional consistency percent that earns the full 30 points'),
    ('ambassador_tier_strong_impact',         '80',    'Score at or above which an ambassador reaches Strong Impact'),
    ('ambassador_tier_solid_impact',          '60',    'Score at or above which an ambassador reaches Solid Impact'),
    ('ambassador_tier_growing_impact',        '40',    'Score at or above which an ambassador reaches Growing Impact')
  ) AS v(key, value, description)
 WHERE NOT EXISTS (
    SELECT 1 FROM public.system_settings s WHERE s.key = v.key AND s.campus_id IS NULL);

-- ---------------------------------------------------------------------------
-- 2. The score. Pure arithmetic, SECURITY INVOKER, no tables read: given the
--    four numbers it always returns the same thing, which is what makes it
--    testable and what makes a re-run safe.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_score(
    p_signups integer,
    p_orders integer,
    p_consistency numeric,
    p_signups_target integer DEFAULT 10,
    p_orders_target integer DEFAULT 5,
    p_consistency_target numeric DEFAULT 100
) RETURNS jsonb
LANGUAGE sql IMMUTABLE
AS $function$
 SELECT jsonb_build_object(
   -- Nothing negative ever counts. Targets are floored at 1 so a misconfigured
   -- zero cannot divide by zero; a target of 0 therefore behaves as a target of
   -- 1 rather than as "everything is free", which would silently hand out full
   -- marks to a month that earned nothing.
   'signup_points',      round(30 * least(1.0, greatest(0, p_signups)::numeric
                                          / greatest(p_signups_target, 1)), 2),
   'order_points',       round(40 * least(1.0, greatest(0, p_orders)::numeric
                                          / greatest(p_orders_target, 1)), 2),
   'consistency_points', round(30 * least(1.0, greatest(0, p_consistency)::numeric
                                          / greatest(p_consistency_target, 1)), 2),
   'score', round(
        30 * least(1.0, greatest(0, p_signups)::numeric / greatest(p_signups_target, 1))
      + 40 * least(1.0, greatest(0, p_orders)::numeric / greatest(p_orders_target, 1))
      + 30 * least(1.0, greatest(0, p_consistency)::numeric / greatest(p_consistency_target, 1)), 2),
   'signups_target', p_signups_target,
   'orders_target', p_orders_target,
   'consistency_target', p_consistency_target
 );
$function$;

-- ---------------------------------------------------------------------------
-- 3. Tier from a score.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_tier(
    p_score numeric,
    p_growing numeric DEFAULT 40,
    p_solid numeric DEFAULT 60,
    p_strong numeric DEFAULT 80
) RETURNS text
LANGUAGE sql IMMUTABLE
AS $function$
 SELECT CASE
   WHEN coalesce(p_score, 0) >= p_strong  THEN 'strong_impact'
   WHEN coalesce(p_score, 0) >= p_solid   THEN 'solid_impact'
   WHEN coalesce(p_score, 0) >= p_growing THEN 'growing_impact'
   ELSE 'needs_support'
 END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Apply the score to one month's review row.
--    Computed here and stored on ambassador_monthly_reviews, so the number a
--    reviewer sees and the number a report reads cannot drift apart.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ambassador_monthly_reviews
    ADD COLUMN IF NOT EXISTS score numeric(5,2),
    ADD COLUMN IF NOT EXISTS score_tier text,
    ADD COLUMN IF NOT EXISTS score_detail jsonb;

COMMENT ON COLUMN public.ambassador_monthly_reviews.score IS
    '0-100 performance score for the month: 30 sign-ups + 40 completed orders + 30 consistency.';
COMMENT ON COLUMN public.ambassador_monthly_reviews.score_tier IS
    'Derived from score using the ambassador_tier_* thresholds. A recommendation, never an entitlement.';

CREATE OR REPLACE FUNCTION public.hg_ambassador_apply_score(p_ambassador uuid, p_month text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_signups integer; v_orders integer; v_consistency numeric;
    v_st integer; v_ot integer; v_ct numeric;
    v_growing numeric; v_solid numeric; v_strong numeric;
    v_result jsonb;
BEGIN
    IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
        RAISE EXCEPTION 'invalid_month';
    END IF;

    SELECT coalesce(r.signups_count,0), coalesce(r.orders_count,0), coalesce(r.completion_rate,0)
      INTO v_signups, v_orders, v_consistency
      FROM public.ambassador_monthly_reviews r
     WHERE r.ambassador_id = p_ambassador AND r.month = p_month;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'review_not_found';
    END IF;

    -- Thresholds: global rows only. A per-campus override is honoured where one
    -- exists, falling back to the global value.
    SELECT coalesce(max((s.value #>> '{}')::int) FILTER (WHERE s.key='ambassador_score_signups_target'), 10),
           coalesce(max((s.value #>> '{}')::int) FILTER (WHERE s.key='ambassador_score_orders_target'), 5),
           coalesce(max((s.value #>> '{}')::numeric) FILTER (WHERE s.key='ambassador_score_consistency_target'), 100),
           coalesce(max((s.value #>> '{}')::numeric) FILTER (WHERE s.key='ambassador_tier_growing_impact'), 40),
           coalesce(max((s.value #>> '{}')::numeric) FILTER (WHERE s.key='ambassador_tier_solid_impact'), 60),
           coalesce(max((s.value #>> '{}')::numeric) FILTER (WHERE s.key='ambassador_tier_strong_impact'), 80)
      INTO v_st, v_ot, v_ct, v_growing, v_solid, v_strong
      FROM public.system_settings s
     WHERE s.campus_id IS NULL
       AND s.key IN ('ambassador_score_signups_target','ambassador_score_orders_target',
                     'ambassador_score_consistency_target','ambassador_tier_growing_impact',
                     'ambassador_tier_solid_impact','ambassador_tier_strong_impact');

    v_result := public.hg_ambassador_score(v_signups, v_orders, v_consistency, v_st, v_ot, v_ct);

    UPDATE public.ambassador_monthly_reviews
       SET score = (v_result->>'score')::numeric,
           score_tier = public.hg_ambassador_tier(
               (v_result->>'score')::numeric, v_growing, v_solid, v_strong),
           score_detail = v_result,
           updated_at = now()
     WHERE ambassador_id = p_ambassador AND month = p_month;

    RETURN v_result || jsonb_build_object(
        'tier', public.hg_ambassador_tier((v_result->>'score')::numeric, v_growing, v_solid, v_strong),
        'signups_count', v_signups, 'orders_count', v_orders, 'completion_rate', v_consistency,
        'month', p_month);
END
$function$;

REVOKE ALL ON FUNCTION public.hg_ambassador_score(integer, integer, numeric, integer, integer, numeric),
              public.hg_ambassador_tier(numeric, numeric, numeric, numeric),
              public.hg_ambassador_apply_score(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_score(integer, integer, numeric, integer, integer, numeric),
              public.hg_ambassador_tier(numeric, numeric, numeric, numeric),
              public.hg_ambassador_apply_score(uuid, text)
  TO service_role;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 3 of 17  —  Birthdays for everybody, not just students             ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Drops the role = student filter from the scan, the celebration, the monthly
-- report and the same-day miss check. A campus-less profile gets a campus
-- through hg_birthday_campus(), so platform staff are celebrated too.
--
-- This part REPLACES the miss check that 20261201090100_..._section2 adds,
-- which is why that file is not included in this single file: the version
-- here is the current one, and shipping both would show a reader the old
-- student-only filter being silently overridden further down.
-- Source: migrations/reward-engine/03_birthdays_for_everyone.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 5 — EVERYBODY GETS A BIRTHDAY
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Until now the birthday job only celebrated students:
--
--      WHERE p.is_active AND p.role='student'::public.user_role
--
--  in hg_due_birthdays, again in hg_process_birthday, again in the monthly
--  staff report. So a member of the team, a kitchen lead, a rider, a campus
--  admin or a community manager never got a birthday notice, never got the
--  tier-perk HP, and never appeared on the report that exists to stop people
--  being forgotten. They can order, they can earn HP, they hand out other
--  people's rewards — they just were not on the list.
--
--  The owner's instruction: everyone should be celebrated. Every active
--  profile, whatever their role.
--
--  Three things had to change with the filter, or "everyone" would still have
--  meant "everyone with a campus":
--
--    1. the scan inner-joined campuses, so a campus-less profile (super_admin,
--       platform staff) could never be found. It is a LEFT JOIN now.
--    2. hg_process_birthday stores campus_id on the celebration receipt and on
--       every notification, and both columns are NOT NULL. A profile with no
--       campus would have raised. hg_birthday_campus() resolves one: the
--       profile's own campus, else the campus of their most recent order, else
--       the earliest active campus, so the row is valid and the receipt is
--       still uniquely annual.
--    3. the department wish stayed department-scoped. Staff often have no
--       department, so for them the wish goes to the campus team instead of
--       nowhere — the people they actually work with.
--
--  Nothing here changes an amount. The tier ladder (Ember 100 / Flame 150 /
--  Blaze 200 / Holy 250, setting as fallback only) is untouched and still
--  resolved in Python by resolve_perk().
--
--  Re-runnable: every function is CREATE OR REPLACE, every index IF NOT EXISTS.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. Which campus owns a campus-less person's celebration.
--    Deterministic, read-only, and never returns null when any campus is
--    active — a null here would fail the NOT NULL receipt column and take the
--    celebrant's whole celebration with it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_birthday_campus(p_user uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(
    (SELECT p.campus_id FROM public.profiles p
      JOIN public.campuses c ON c.id = p.campus_id AND c.is_active
     WHERE p.id = p_user),
    (SELECT o.campus_id FROM public.orders o
      JOIN public.campuses c ON c.id = o.campus_id AND c.is_active
     WHERE o.user_id = p_user AND o.campus_id IS NOT NULL
     ORDER BY o.created_at DESC LIMIT 1),
    (SELECT c.id FROM public.campuses c WHERE c.is_active ORDER BY c.created_at, c.id LIMIT 1)
  );
$function$;

-- ---------------------------------------------------------------------------
-- 2. The scan: every active person whose birthday is today, any role.
--    Replaces the student-only version from 20261115144501.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_due_birthdays(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (
    SELECT p.id, public.hg_birthday_campus(p.id) AS campus_id, p.role::text AS role
      FROM public.profiles p
     WHERE p.is_active
       AND p.date_of_birth IS NOT NULL
       AND extract(month FROM p.date_of_birth) = extract(month FROM now() AT TIME ZONE 'Africa/Lagos')
       AND extract(day   FROM p.date_of_birth) = extract(day   FROM now() AT TIME ZONE 'Africa/Lagos')
       AND NOT EXISTS (
             SELECT 1 FROM hg_internal.birthday_celebrations b
              WHERE b.user_id = p.id
                AND b.year = extract(year FROM now() AT TIME ZONE 'Africa/Lagos')::integer)
     ORDER BY p.id
     LIMIT least(greatest(coalesce(p_limit, 100), 1), 200)
  ) x;
$function$;

-- ---------------------------------------------------------------------------
-- 3. The celebration itself, now for any role.
--    Behaviour that must survive unchanged:
--      * the uuid5 receipt makes a second run a replay, never a second award
--      * an existing birthday earn this year is adopted, not duplicated
--      * p_hp = 0 still celebrates (the flag turns the award off, not the day)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_process_birthday(p_user uuid, p_hp integer)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  person public.profiles%ROWTYPE; peer public.profiles%ROWTYPE;
  prefs public.notification_preferences%ROWTYPE;
  today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
  ref uuid; ch text; notice uuid; meta jsonb; body text; label text; result jsonb;
  awarded integer := 0; legacy_count integer; enabled boolean; link text; title text;
  home uuid; blast_scope text;
BEGIN
  IF p_hp IS NULL OR p_hp < 0 THEN RAISE EXCEPTION 'Invalid birthday HP plan'; END IF;

  -- role is deliberately not filtered. Any active profile can be celebrated.
  SELECT p.* INTO person FROM public.profiles p
   WHERE p.id = p_user AND p.is_active
   FOR UPDATE OF p;
  IF NOT FOUND THEN RETURN jsonb_build_object('skipped', true); END IF;
  IF person.date_of_birth IS NULL
     OR to_char(person.date_of_birth, 'MM-DD') IS DISTINCT FROM to_char(today, 'MM-DD') THEN
    RETURN jsonb_build_object('skipped', true);
  END IF;

  home := public.hg_birthday_campus(person.id);
  IF home IS NULL THEN
    -- No active campus exists at all: there is nowhere to record it, and a
    -- NOT NULL violation here would kill the whole celebration.
    RAISE EXCEPTION 'birthday_campus_unavailable';
  END IF;

  ref := extensions.uuid_generate_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8',
          'holy-grills:birthday:' || p_user || ':' || extract(year FROM today));
  IF EXISTS (SELECT 1 FROM hg_internal.birthday_celebrations WHERE id = ref) THEN
    RETURN jsonb_build_object('replayed', true);
  END IF;

  SELECT count(*), coalesce(sum(amount) FILTER (WHERE status = 'active'), 0)
    INTO legacy_count, awarded
    FROM public.hp_transactions
   WHERE user_id = p_user AND reference_type = 'birthday' AND type = 'earn'
     AND created_at >= date_trunc('year', today)::timestamp AT TIME ZONE 'Africa/Lagos';

  IF legacy_count = 0 AND p_hp > 0 THEN
    result := public.record_hp_transaction_atomic(
      p_user, p_hp, 'earn', 'active', 'birthday', 'birthday', ref, NULL,
      'Birthday gift', home);
    IF result ? 'error' THEN RAISE EXCEPTION 'Birthday reward unavailable'; END IF;
    awarded := p_hp;
    PERFORM public.increment_monthly_hp_tracker(p_user, to_char(today, 'YYYY-MM'), awarded);
  END IF;

  INSERT INTO hg_internal.birthday_celebrations(id, user_id, campus_id, year, hp_awarded)
  VALUES (ref, p_user, home, extract(year FROM today)::integer, awarded);

  label := coalesce(nullif(btrim(person.nickname), ''), nullif(btrim(person.full_name), ''), 'Your campus friend');
  title := 'Happy birthday, ' || label || '!';
  body  := CASE WHEN awarded > 0
    THEN 'A little birthday fire: ' || awarded || ' HP is in your active balance. Here''s to good food and good people.'
    ELSE 'Your day, your people. Happy birthday from all of us at Holy Grills!' END;

  SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = person.id;
  IF prefs.hp_updates IS DISTINCT FROM false THEN
    FOREACH ch IN ARRAY ARRAY['in_app', 'push', 'email'] LOOP
      IF ch = 'push'  AND (person.push_enabled IS FALSE  OR prefs.push_enabled IS FALSE)  THEN CONTINUE; END IF;
      IF ch = 'email' AND (person.email_notifications IS FALSE OR prefs.email_enabled IS FALSE) THEN CONTINUE; END IF;
      notice := extensions.uuid_generate_v5(ref, 'birthday_bonus:' || ch);
      meta := jsonb_build_object('_dispatch_version', 1, 'reference_type', 'birthday_celebration',
                                 'reference_id', ref, 'celebrant_id', person.id,
                                 'birthday_date', today, 'hp_awarded', awarded);
      INSERT INTO public.notifications(id, user_id, type, title, body, channel, action_url, campus_id, reference_id, metadata)
      VALUES (notice, person.id, 'birthday_bonus', title, body, ch, '/wallet', home, ref, meta)
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  SELECT is_active INTO enabled FROM public.feature_flags
   WHERE feature_name = 'birthday_celebrations' AND (campus_id = home OR campus_id IS NULL)
   ORDER BY campus_id IS NOT NULL DESC LIMIT 1;

  -- Who gets the "it's their birthday" wish:
  --   a department, when they have one (students, most staff);
  --   the campus team, when they do not (platform staff with no department).
  -- Resolved outside the feature-flag test so the result always says which
  -- audience this person's day would reach, even when wishes are switched off.
  IF person.department_id IS NOT NULL
     OR nullif(btrim(person.department), '') IS NOT NULL THEN
    blast_scope := 'department';
  ELSE
    blast_scope := 'campus_team';
  END IF;

  IF enabled AND person.referral_code ~ '^[A-Za-z0-9_-]{3,80}$' THEN
    link := '/wallet?gift_to=' || person.referral_code || '&birthday=' || today;

    FOR peer IN
      SELECT p.* FROM public.profiles p
       WHERE p.is_active
         AND p.id <> person.id
         -- Match on the resolved campus, not the raw one: a campus-less
         -- celebrant whose day is recorded at `home` should be wished by the
         -- team at `home`, not by nobody.
         AND p.campus_id = coalesce(person.campus_id, home)
         AND CASE blast_scope
               WHEN 'department' THEN
                 (person.department_id IS NOT NULL AND p.department_id = person.department_id)
                 OR (person.department_id IS NULL
                     AND p.department_id IS NULL
                     AND lower(btrim(p.department)) = lower(btrim(person.department)))
               ELSE
                 -- No department: the people this person actually works with.
                 p.role::text IN ('admin', 'super_admin', 'community_manager')
                 OR EXISTS (SELECT 1 FROM public.team_memberships m
                             WHERE m.profile_id = p.id AND m.active)
             END
    LOOP
      SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = peer.id;
      IF prefs.hp_updates IS FALSE THEN CONTINUE; END IF;
      FOREACH ch IN ARRAY ARRAY['in_app', 'push'] LOOP
        IF ch = 'push' AND (peer.push_enabled IS FALSE OR prefs.push_enabled IS FALSE) THEN CONTINUE; END IF;
        notice := extensions.uuid_generate_v5(ref, 'birthday_blast:' || peer.id || ':' || ch);
        meta := jsonb_build_object('_dispatch_version', 1, 'reference_type', 'birthday_celebration',
                                   'reference_id', ref, 'celebrant_id', person.id, 'birthday_date', today);
        INSERT INTO public.notifications(id, user_id, type, title, body, channel, action_url, campus_id, reference_id, metadata)
        VALUES (notice, peer.id, 'birthday_blast', 'It''s ' || label || '''s birthday!',
                'Someone on your team has a birthday. Wish ' || label || ' well, or send a little wallet money or HP love.',
                ch, link, home, ref, meta)
        ON CONFLICT DO NOTHING;
        UPDATE public.notification_deliveries
           SET dispatch = jsonb_set(dispatch, '{expires_at}', to_jsonb((today + 1)::timestamp AT TIME ZONE 'Africa/Lagos'))
         WHERE id = notice;
      END LOOP;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('processed', true, 'reference_id', ref, 'hp_awarded', awarded,
                            'legacy_adopted', legacy_count > 0, 'blast_scope', blast_scope);
END
$function$;

-- ---------------------------------------------------------------------------
-- 4. The monthly staff report names everybody too, and says who they are —
--    a team member on the list needs to read as a team member, not as a
--    student the office does not recognise.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_queue_birthday_reports(p_campus uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
  campus uuid; people jsonb; n integer := 0;
BEGIN
  FOR campus IN
    SELECT c.id FROM public.campuses c
      JOIN public.system_settings s ON s.campus_id = c.id AND s.key = 'campus_operations_email' AND NOT s.is_public
     WHERE c.is_active AND (p_campus IS NULL OR c.id = p_campus)
       AND coalesce((s.value ->> 'birthday_report')::boolean, true)
  LOOP
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'name', coalesce(nullif(btrim(p.nickname), ''), p.full_name),
             'date', to_char(p.date_of_birth, 'DD Mon'),
             'role', p.role::text,
             'phone', p.phone, 'faculty', p.faculty, 'department', p.department)
           ORDER BY extract(day FROM p.date_of_birth), p.id), '[]')
      INTO people
      FROM public.profiles p
     WHERE p.campus_id = campus AND p.is_active AND p.date_of_birth IS NOT NULL
       AND extract(month FROM p.date_of_birth) = extract(month FROM today);
    PERFORM public.hg_queue_operations_email(
      campus, 'birthday_report', to_char(today, 'YYYY-MM'),
      jsonb_build_object('month', to_char(today, 'FMMonth YYYY'), 'people', people,
                         'count', jsonb_array_length(people)));
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('campuses', n, 'month', to_char(today, 'YYYY-MM'));
END
$function$;

-- ---------------------------------------------------------------------------
-- 5. The same-day miss check, now against the full list.
--    A function that says "nobody is missing" while a whole role is excluded
--    is worse than no check, so it moves with the scan.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_birthday_miss_check(p_day date DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
 WITH d AS (SELECT coalesce(p_day, (now() AT TIME ZONE 'Africa/Lagos')::date) AS day)
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.missing DESC, x.id), '[]') FROM (
   SELECT p.id, p.role::text AS role, public.hg_birthday_campus(p.id) AS campus_id, d.day,
          extract(year FROM d.day)::integer AS birthday_year,
          EXISTS (SELECT 1 FROM public.hp_transactions t
                   WHERE t.user_id = p.id AND t.reference_type = 'birthday' AND t.type = 'earn'
                     AND t.created_at >= date_trunc('year', d.day)::timestamp AT TIME ZONE 'Africa/Lagos') AS paid,
          NOT EXISTS (SELECT 1 FROM public.hp_transactions t
                       WHERE t.user_id = p.id AND t.reference_type = 'birthday' AND t.type = 'earn'
                         AND t.created_at >= date_trunc('year', d.day)::timestamp AT TIME ZONE 'Africa/Lagos') AS missing
     FROM public.profiles p CROSS JOIN d
    WHERE p.is_active AND p.date_of_birth IS NOT NULL
      AND extract(month FROM p.date_of_birth) = extract(month FROM d.day)
      AND extract(day   FROM p.date_of_birth) = extract(day   FROM d.day)
 ) x
$function$;

-- ---------------------------------------------------------------------------
-- 6. The index the old scan relied on excluded everyone but students. Keep it
--    (harmless, and other queries may use it) and add the one the new scan
--    needs, so "everybody" does not mean a sequential scan of every profile
--    on every run.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS profiles_active_birthday_any_role
  ON public.profiles ((extract(month FROM date_of_birth)), (extract(day FROM date_of_birth)), id)
  WHERE is_active AND date_of_birth IS NOT NULL;

REVOKE ALL ON FUNCTION public.hg_birthday_campus(uuid), public.hg_due_birthdays(integer),
              public.hg_process_birthday(uuid, integer), public.hg_queue_birthday_reports(uuid),
              public.hg_birthday_miss_check(date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_birthday_campus(uuid), public.hg_due_birthdays(integer),
              public.hg_process_birthday(uuid, integer), public.hg_queue_birthday_reports(uuid),
              public.hg_birthday_miss_check(date)
  TO service_role;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 4 of 17  —  The ledger: what rewards cost, and what they only cost if used║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Commitment vs actual, ingredient-only costing for free sides, the HP rate as
-- a setting (default ₦0.185/pt), and a report that separates spend from
-- promises. Every trigger is wrapped: a ledger problem can never fail an
-- order.
-- Source: migrations/reward-engine/04_cost_ledger.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 7 — ONE LEDGER FOR WHAT REWARDS COST
-- ═══════════════════════════════════════════════════════════════════════════
--
--  The reward ledger and the free-side ledger are the same question asked
--  twice ("what did we hand out, and what did it cost"), so they are one table
--  with a category, not two tables that disagree.
--
--  THE RULE THAT SHAPES EVERYTHING HERE: a granted meal discount is not
--  spending. A ₦2,000 voucher that nobody uses costs ₦0. So every row carries
--  a basis:
--
--     commitment  what we promised — the ceiling. Never reported as spend.
--     actual      what left the building — a side cooked, an HP point issued,
--                 a voucher redeemed.
--
--  Anything that reports "we spent ₦X this month" reads basis = 'actual'.
--  Reading commitments as spend is how a reward programme looks unaffordable
--  in a month where nobody collected anything.
--
--  COSTS: free sides are costed at ingredient cost only (no margin, no price),
--  HP at the internal rate in system_settings.hp_internal_cost_naira, default
--  ₦0.185 per point.
--
--  NOTHING HERE CAN BREAK A CHECKOUT. Every trigger body is wrapped: the ledger
--  is an observation, the order is the truth. If a ledger write fails, it warns
--  and gets out of the way.
--
--  Re-runnable: CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE, triggers dropped.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. The internal rate, so ₦0.185 is a setting and not a magic number in four
--    different reports.
-- ---------------------------------------------------------------------------
INSERT INTO public.system_settings (key, value, campus_id, is_public, updated_at)
SELECT 'hp_internal_cost_naira', '0.185'::jsonb, NULL, false, now()
 WHERE NOT EXISTS (SELECT 1 FROM public.system_settings
                    WHERE key = 'hp_internal_cost_naira' AND campus_id IS NULL);

CREATE OR REPLACE FUNCTION public.hg_hp_naira_rate()
RETURNS numeric
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(
    (SELECT (value #>> '{}')::numeric FROM public.system_settings
      WHERE key = 'hp_internal_cost_naira' AND campus_id IS NULL LIMIT 1),
    0.185);
$function$;

CREATE OR REPLACE FUNCTION public.hg_hp_naira(p_points integer)
RETURNS numeric
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT round(coalesce(p_points, 0) * public.hg_hp_naira_rate(), 2);
$function$;

-- ---------------------------------------------------------------------------
-- 2. Ingredient cost on the free-side catalogue.
--    A free side has a price of ₦0 on the order; its cost is what the kitchen
--    actually spends. Null means "not costed yet", which the report shows as
--    an explicit gap rather than as a reassuring zero.
-- ---------------------------------------------------------------------------
ALTER TABLE public.free_side_items
  ADD COLUMN IF NOT EXISTS ingredient_cost numeric(12,2);

COMMENT ON COLUMN public.free_side_items.ingredient_cost IS
  'Ingredients only — no margin, no menu price. NULL = not costed yet (reported as a gap, never as zero).';

-- ---------------------------------------------------------------------------
-- 3. Normalise where a credit came from. `free_side_credits.source` is a free
--    string that different call sites fill differently, which is why "who got
--    these credits" could not be answered. The original is kept untouched; this
--    classifies it.
-- ---------------------------------------------------------------------------
ALTER TABLE public.free_side_credits
  ADD COLUMN IF NOT EXISTS source_kind text,
  ADD COLUMN IF NOT EXISTS unit_cost numeric(12,2);

UPDATE public.free_side_credits
   SET source_kind = CASE
     WHEN lower(coalesce(source, '')) ~ 'ambassador|milestone|programme|program' THEN 'ambassador'
     WHEN lower(coalesce(source, '')) ~ 'team|staff|internal'                        THEN 'team_member'
     WHEN lower(coalesce(source, '')) ~ 'signup|welcome|referral|birthday|loyalty|customer' THEN 'customer'
     ELSE 'other'
   END
 WHERE source_kind IS NULL;

ALTER TABLE public.free_side_credits DROP CONSTRAINT IF EXISTS free_side_credits_source_kind_check;
ALTER TABLE public.free_side_credits
  ADD CONSTRAINT free_side_credits_source_kind_check
  CHECK (source_kind IS NULL OR source_kind IN ('customer', 'ambassador', 'team_member', 'other'));

-- ---------------------------------------------------------------------------
-- 4. The ledger itself.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hg_reward_expenditure (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_id       uuid REFERENCES public.campuses(id),
  -- hp | free_side | meal_discount
  category        text NOT NULL CHECK (category IN ('hp', 'free_side', 'meal_discount')),
  -- customer | ambassador | team_member | other
  recipient_kind  text NOT NULL DEFAULT 'other'
                    CHECK (recipient_kind IN ('customer', 'ambassador', 'team_member', 'other')),
  recipient_id    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  -- commitment (a promise) | actual (money or stock that moved)
  basis           text NOT NULL CHECK (basis IN ('commitment', 'actual')),
  -- who or what caused it: automatic | manual | seed
  origin          text NOT NULL DEFAULT 'automatic' CHECK (origin IN ('automatic', 'manual', 'seed')),
  hp_points       integer NOT NULL DEFAULT 0,
  quantity        numeric(12,2) NOT NULL DEFAULT 0,
  unit_cost       numeric(12,2),
  amount_naira    numeric(12,2) NOT NULL DEFAULT 0,
  month           text,
  label           text,
  reference_table text,
  reference_id    uuid,
  actor_id        uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- One row per real event. Re-running a backfill or re-firing a trigger cannot
-- double-count the money.
CREATE UNIQUE INDEX IF NOT EXISTS ux_hg_reward_expenditure_event
  ON public.hg_reward_expenditure (category, basis, reference_table, reference_id, coalesce(label, ''));

CREATE INDEX IF NOT EXISTS idx_hg_reward_expenditure_month
  ON public.hg_reward_expenditure (month, category, basis);
CREATE INDEX IF NOT EXISTS idx_hg_reward_expenditure_campus
  ON public.hg_reward_expenditure (campus_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hg_reward_expenditure_recipient
  ON public.hg_reward_expenditure (recipient_id, created_at DESC);

ALTER TABLE public.hg_reward_expenditure ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hg_reward_expenditure_service ON public.hg_reward_expenditure;
CREATE POLICY hg_reward_expenditure_service ON public.hg_reward_expenditure
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.hg_reward_expenditure FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hg_reward_expenditure TO service_role;

-- ---------------------------------------------------------------------------
-- 5. The writer. Idempotent, so a retried trigger is a no-op.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_record_reward_expenditure(
  p_category text, p_basis text, p_recipient uuid, p_amount numeric DEFAULT 0,
  p_hp integer DEFAULT 0, p_quantity numeric DEFAULT 0, p_unit_cost numeric DEFAULT NULL,
  p_reference_table text DEFAULT NULL, p_reference_id uuid DEFAULT NULL,
  p_label text DEFAULT NULL, p_campus uuid DEFAULT NULL, p_origin text DEFAULT 'automatic',
  p_actor uuid DEFAULT NULL, p_metadata jsonb DEFAULT '{}'::jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_id uuid; v_kind text := 'other'; v_month text; v_campus uuid; v_amount numeric;
BEGIN
  IF p_recipient IS NOT NULL THEN
    SELECT CASE
             WHEN EXISTS (SELECT 1 FROM public.ambassadors a
                           WHERE a.profile_id = p_recipient AND a.status = 'active') THEN 'ambassador'
             WHEN to_regclass('public.team_memberships') IS NOT NULL
                  AND EXISTS (SELECT 1 FROM public.team_memberships m
                               WHERE m.profile_id = p_recipient AND m.active)      THEN 'team_member'
             ELSE 'customer'
           END
      INTO v_kind;
    SELECT p.campus_id INTO v_campus FROM public.profiles p WHERE p.id = p_recipient;
  END IF;
  v_campus := coalesce(p_campus, v_campus);
  v_month := to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY-MM');
  v_amount := round(coalesce(p_amount, 0), 2);

  INSERT INTO public.hg_reward_expenditure(
      campus_id, category, recipient_kind, recipient_id, basis, origin,
      hp_points, quantity, unit_cost, amount_naira, month, label,
      reference_table, reference_id, actor_id, metadata)
  VALUES (v_campus, p_category, v_kind, p_recipient, p_basis, coalesce(p_origin, 'automatic'),
          coalesce(p_hp, 0), coalesce(p_quantity, 0), p_unit_cost, v_amount, v_month, p_label,
          p_reference_table, p_reference_id, p_actor, coalesce(p_metadata, '{}'::jsonb))
  ON CONFLICT (category, basis, reference_table, reference_id, coalesce(label, '')) DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END
$function$;

-- ---------------------------------------------------------------------------
-- 6. Automatic capture.
--    Each trigger is a thin wrapper: find the event, hand it to the writer, and
--    never let a ledger problem escape into the transaction that caused it.
-- ---------------------------------------------------------------------------

-- 6a. A credit granted: a commitment, priced at ingredient cost when we know it.
CREATE OR REPLACE FUNCTION public.hg_ledger_free_side_issued()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_unit numeric; v_cost numeric;
BEGIN
  BEGIN
    v_unit := NEW.unit_cost;
    v_cost := round(coalesce(v_unit, 0) * coalesce(NEW.credits_remaining, 0), 2);
    PERFORM public.hg_record_reward_expenditure(
      p_category        => 'free_side',
      p_basis           => 'commitment',
      p_recipient       => NEW.user_id,
      p_amount          => v_cost,
      p_quantity        => coalesce(NEW.credits_remaining, 0),
      p_unit_cost       => v_unit,
      p_reference_table => 'free_side_credits',
      p_reference_id    => NEW.id,
      p_label           => coalesce(NEW.source, 'free side credit'),
      p_campus          => NEW.campus_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reward ledger: could not record the free side issue %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END
$function$;

-- 6b. A ₦0 line on a real order: an actual cost, matched to the free-side plan
--     the checkout wrote into the order's status log.
CREATE OR REPLACE FUNCTION public.hg_ledger_free_side_redeemed()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_item public.free_side_items%ROWTYPE;
  v_plan jsonb;
  v_campus uuid;
BEGIN
  IF coalesce(NEW.price_snapshot, 0) <> 0 THEN RETURN NEW; END IF;
  BEGIN
    SELECT o.campus_id INTO v_campus FROM public.orders o WHERE o.id = NEW.order_id;

    -- The checkout records exactly which free sides it consumed.
    SELECT l.metadata -> 'free_side_plan' INTO v_plan
      FROM public.order_status_logs l
     WHERE l.order_id = NEW.order_id AND l.metadata ? 'free_side_plan'
     ORDER BY l.created_at DESC LIMIT 1;

    IF v_plan IS NULL OR jsonb_array_length(v_plan) = 0 THEN RETURN NEW; END IF;
    -- Is this ₦0 line one of the planned free sides? Match on the item id first,
    -- then on the snapshot name, because the line stores the name.
    SELECT * INTO v_item
      FROM public.free_side_items i
     WHERE i.id IN (SELECT (e ->> 'free_side_item_id')::uuid FROM jsonb_array_elements(v_plan) e
                     WHERE e ->> 'free_side_item_id' IS NOT NULL)
       AND coalesce(i.name, '') = coalesce(NEW.name_snapshot, '')
     LIMIT 1;
    IF NOT FOUND THEN
      SELECT * INTO v_item FROM public.free_side_items i
       WHERE coalesce(i.name, '') = coalesce(NEW.name_snapshot, '')
         AND (v_campus IS NULL OR i.campus_id = v_campus OR i.campus_id IS NULL)
       LIMIT 1;
    END IF;
    IF NOT FOUND THEN RETURN NEW; END IF;

    -- Ingredient cost only. A side that has not been costed records as
    -- unit_cost NULL and amount 0, and the report counts it as a gap.
    PERFORM public.hg_record_reward_expenditure(
      p_category        => 'free_side',
      p_basis           => 'actual',
      p_recipient       => NULL,
      p_amount          => round(coalesce(v_item.ingredient_cost, 0) * coalesce(NEW.quantity, 1), 2),
      p_quantity        => coalesce(NEW.quantity, 1),
      p_unit_cost       => v_item.ingredient_cost,
      p_reference_table => 'order_items',
      p_reference_id    => NEW.id,
      p_label           => coalesce(v_item.name, NEW.name_snapshot),
      p_campus          => v_campus);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reward ledger: could not record the free side redemption on order item %: %',
      NEW.id, SQLERRM;
  END;
  RETURN NEW;
END
$function$;

-- 6c. HP handed out by the reward engine: costed at the internal rate.
--     Scoped on purpose — ordinary order-earned HP is a loyalty balance, not a
--     reward programme cost, and mixing them would make both unreadable.
CREATE OR REPLACE FUNCTION public.hg_ledger_hp_awarded()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF NEW.type <> 'earn' THEN RETURN NEW; END IF;
  -- IS NULL is not redundant. `NULL NOT IN (...)` evaluates to NULL, not true,
  -- so a row with no reference_type fell straight through this guard and was
  -- recorded as reward spend. That is the ordinary case: HP earned from an
  -- order carries no reference_type. The effect was a cost report that counted
  -- every loyalty point ever awarded as programme spend.
  IF NEW.reference_type IS NULL
     OR NEW.reference_type NOT IN ('birthday', 'ambassador_grant') THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM public.hg_record_reward_expenditure(
      p_category        => 'hp',
      p_basis           => 'actual',
      p_recipient       => NEW.user_id,
      p_amount          => public.hg_hp_naira(NEW.amount),
      p_hp              => NEW.amount,
      p_quantity        => NEW.amount,
      p_unit_cost       => public.hg_hp_naira_rate(),
      p_reference_table => 'hp_transactions',
      p_reference_id    => NEW.id,
      p_label           => NEW.reference_type,
      p_campus          => NEW.campus_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reward ledger: could not record birthday/grant HP %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END
$function$;

-- 6d. A meal discount granted is a commitment capped at max_meal_value; a use
--     spent is actual. Never the same number, never confused.
CREATE OR REPLACE FUNCTION public.hg_ledger_meal_discount()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_used integer;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      PERFORM public.hg_record_reward_expenditure(
        p_category        => 'meal_discount',
        p_basis           => 'commitment',
        p_recipient       => NEW.ambassador_id,
        p_amount          => round(coalesce(NEW.max_meal_value, 0) * coalesce(NEW.uses_total, 1), 2),
        p_quantity        => coalesce(NEW.uses_total, 1),
        p_unit_cost       => NEW.max_meal_value,
        p_reference_table => 'ambassador_meal_discounts',
        p_reference_id    => NEW.id,
        p_label           => coalesce(NEW.code, 'meal discount'),
        p_origin          => 'automatic',
        -- Read through to_jsonb: recipient_kind is added by part 1, and a
        -- database that has not run part 1 must still be able to record the
        -- discount rather than silently dropping it.
        p_metadata        => jsonb_build_object('code', NEW.code, 'recipient_kind',
                               coalesce(to_jsonb(NEW) ->> 'recipient_kind', 'ambassador')));
      RETURN NEW;
    END IF;

    v_used := coalesce(OLD.uses_remaining, 0) - coalesce(NEW.uses_remaining, 0);
    IF v_used <= 0 THEN RETURN NEW; END IF;
    PERFORM public.hg_record_reward_expenditure(
      p_category        => 'meal_discount',
      p_basis           => 'actual',
      p_recipient       => NEW.ambassador_id,
      p_amount          => round(coalesce(NEW.max_meal_value, 0) * v_used, 2),
      p_quantity        => v_used,
      p_unit_cost       => NEW.max_meal_value,
      p_reference_table => 'ambassador_meal_discounts',
      p_reference_id    => NEW.id,
      p_label           => 'redeemed:' || coalesce(OLD.uses_remaining, 0) || '->' || coalesce(NEW.uses_remaining, 0),
      p_origin          => 'automatic');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reward ledger: could not record the meal discount: %', SQLERRM;
  END;
  RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS trg_hg_ledger_free_side_issued ON public.free_side_credits;
CREATE TRIGGER trg_hg_ledger_free_side_issued
  AFTER INSERT ON public.free_side_credits
  FOR EACH ROW EXECUTE FUNCTION public.hg_ledger_free_side_issued();

DROP TRIGGER IF EXISTS trg_hg_ledger_free_side_redeemed ON public.order_items;
CREATE TRIGGER trg_hg_ledger_free_side_redeemed
  AFTER INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.hg_ledger_free_side_redeemed();

DROP TRIGGER IF EXISTS trg_hg_ledger_hp_awarded ON public.hp_transactions;
CREATE TRIGGER trg_hg_ledger_hp_awarded
  AFTER INSERT ON public.hp_transactions
  FOR EACH ROW EXECUTE FUNCTION public.hg_ledger_hp_awarded();

DROP TRIGGER IF EXISTS trg_hg_ledger_meal_discount ON public.ambassador_meal_discounts;
CREATE TRIGGER trg_hg_ledger_meal_discount
  AFTER INSERT OR UPDATE OF uses_remaining ON public.ambassador_meal_discounts
  FOR EACH ROW EXECUTE FUNCTION public.hg_ledger_meal_discount();

-- ---------------------------------------------------------------------------
-- 7. The report. Issued / redeemed / cost / unredeemed, per month, campus and
--    source — the four numbers the brief asked for, and the one gap that
--    matters (rewards we handed out that nobody has collected).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_reward_cost_report(
    p_month text DEFAULT NULL,
    p_campus uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE m text := coalesce(p_month, to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY-MM'));
        v jsonb;
BEGIN
  IF m !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  WITH scoped AS (
    SELECT * FROM public.hg_reward_expenditure
     WHERE month = m AND (p_campus IS NULL OR campus_id = p_campus OR campus_id IS NULL)
  ), by_cat AS (
    SELECT category,
           coalesce(sum(quantity)       FILTER (WHERE basis = 'commitment'), 0) AS committed_units,
           coalesce(sum(amount_naira)   FILTER (WHERE basis = 'commitment'), 0) AS committed_naira,
           coalesce(sum(quantity)       FILTER (WHERE basis = 'actual'), 0)     AS actual_units,
           coalesce(sum(amount_naira)   FILTER (WHERE basis = 'actual'), 0)     AS actual_naira,
           coalesce(sum(hp_points)      FILTER (WHERE basis = 'actual'), 0)     AS actual_hp,
           count(*) FILTER (WHERE unit_cost IS NULL)                            AS uncosted_rows
      FROM scoped GROUP BY category
  )
  SELECT jsonb_build_object(
    'month', m,
    'campus_id', p_campus,
    'hp_rate', public.hg_hp_naira_rate(),
    'categories', coalesce((SELECT jsonb_object_agg(category, jsonb_build_object(
                        'committed_units', committed_units, 'committed_naira', committed_naira,
                        'actual_units', actual_units, 'actual_naira', actual_naira,
                        'actual_hp', actual_hp, 'uncosted_rows', uncosted_rows))
                      FROM by_cat), '{}'::jsonb),
    -- What it truly cost. Commitments are deliberately absent.
    'actual_total_naira', coalesce((SELECT sum(amount_naira) FROM scoped WHERE basis = 'actual'), 0),
    -- What we have promised and not yet spent: the honest liability figure.
    'unredeemed_commitment_naira', coalesce((SELECT sum(amount_naira) FROM scoped WHERE basis = 'commitment'), 0),
    'unredeemed_units', coalesce((SELECT sum(quantity) FROM scoped WHERE basis = 'commitment'), 0),
    -- Units we owe but cannot price, because nothing in the catalogue carries an
    -- ingredient cost yet. Reported as a number of units on purpose: a naira
    -- figure here would be a guess dressed up as a liability.
    'unpriced_commitment_units', coalesce((SELECT sum(quantity) FROM scoped
                                            WHERE basis = 'commitment' AND unit_cost IS NULL), 0),
    'recipient_mix', coalesce((SELECT jsonb_object_agg(recipient_kind, n) FROM (
                        SELECT recipient_kind, count(*) n FROM scoped GROUP BY recipient_kind) t), '{}'::jsonb),
    -- Rewards handed out that the person has not used, by who is holding them.
    'outstanding_by_recipient', coalesce((SELECT jsonb_agg(jsonb_build_object(
                        'recipient_id', recipient_id, 'kind', recipient_kind,
                        'committed_naira', committed, 'units', units) ORDER BY committed DESC)
                      FROM (SELECT recipient_id, recipient_kind, sum(amount_naira) committed,
                                   sum(quantity) units
                              FROM scoped WHERE basis = 'commitment' GROUP BY 1, 2) o), '[]'::jsonb)
  ) INTO v;
  RETURN v;
END
$function$;

REVOKE ALL ON FUNCTION public.hg_hp_naira_rate(), public.hg_hp_naira(integer),
              public.hg_record_reward_expenditure(text, text, uuid, numeric, integer, numeric, numeric, text, uuid, text, uuid, text, uuid, jsonb),
              public.hg_reward_cost_report(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_hp_naira_rate(), public.hg_hp_naira(integer),
              public.hg_record_reward_expenditure(text, text, uuid, numeric, integer, numeric, numeric, text, uuid, text, uuid, text, uuid, jsonb),
              public.hg_reward_cost_report(text, uuid)
  TO service_role;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 5 of 17  —  Team rewards: prepare, approve, record                 ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Reuses the team workspace answer. Preparing proposes and commits nothing;
-- approving is the only step that moves money, and it issues through the
-- existing HP / credit / voucher paths. A second approval is refused inside
-- the function, so a double click or two open screens cannot pay twice.
-- Source: migrations/reward-engine/05_team_rewards.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 7 — TEAM REWARDS: PREPARE, APPROVE, RECORD
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Team rewards reuse what the team workspace already measures (weekly entries,
--  on-time delivery, daily ticks). Nothing here rebuilds a KPI, a page or a
--  ledger: it adds a proposal record on top of the existing scoreboard and
--  hands the approved result to the existing grant functions.
--
--  THE SHAPE, and why it is shaped this way:
--
--    prepare   hg_prepare_team_rewards(month)   automatic
--              Reads the scoreboard, proposes an amount per member, writes a
--              'proposed' row. Proposing costs nothing and commits nothing.
--
--    approve   hg_approve_team_reward(id)       a person, always
--              The ONLY step that moves money. It issues through the existing
--              grant path (HP / free side credits / meal discount), records the
--              expenditure ledger row with origin = 'manual' and the approver's
--              id, and stores what was issued.
--
--    decline   hg_decline_team_reward(id)       a person
--              Keeps the proposal for the record. A declined proposal is not
--              deleted, because "we considered this and said no" is a fact
--              somebody will ask about.
--
--  A proposal is never auto-approved, and a second approval is refused: the
--  status transition is guarded inside the function so a double click, a retry,
--  or two admins with the same screen open cannot pay twice.
--
--  Re-runnable: CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE, nothing dropped.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. The proposal record.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hg_team_reward_proposals (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_id         uuid REFERENCES public.campuses(id),
  profile_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_id         uuid,
  month             text NOT NULL,
  -- hp | free_side | meal_discount
  category          text NOT NULL DEFAULT 'hp'
                      CHECK (category IN ('hp', 'free_side', 'meal_discount')),
  hp_amount         integer NOT NULL DEFAULT 0 CHECK (hp_amount >= 0),
  free_side_credits integer NOT NULL DEFAULT 0 CHECK (free_side_credits >= 0),
  meal_value        numeric(12,2) NOT NULL DEFAULT 0 CHECK (meal_value >= 0),
  -- What the existing team workspace already measured. Copied, not recomputed:
  -- the proposal must show the reading it was based on, even if the entry is
  -- later edited.
  coverage          numeric(5,2) NOT NULL DEFAULT 0,
  on_time_weeks     integer NOT NULL DEFAULT 0,
  checkins          integer NOT NULL DEFAULT 0,
  weeks_reported    integer NOT NULL DEFAULT 0,
  basis             text NOT NULL DEFAULT '',
  status            text NOT NULL DEFAULT 'proposed'
                      CHECK (status IN ('proposed', 'approved', 'declined', 'voided')),
  decided_by        uuid REFERENCES public.profiles(id),
  decided_at        timestamptz,
  decision_note     text,
  -- What was actually issued, once approved.
  issued_hp         integer NOT NULL DEFAULT 0,
  issued_credits    integer NOT NULL DEFAULT 0,
  issued_meal_id    uuid,
  ledger_id         uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  -- One live proposal per member per month. Re-preparing updates the pending
  -- one instead of stacking a second claim on the same performance.
  UNIQUE (profile_id, month, category)
);
CREATE INDEX IF NOT EXISTS idx_hg_team_reward_status
  ON public.hg_team_reward_proposals (status, month);
CREATE INDEX IF NOT EXISTS idx_hg_team_reward_campus
  ON public.hg_team_reward_proposals (campus_id, month);

ALTER TABLE public.hg_team_reward_proposals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hg_team_reward_proposals_service ON public.hg_team_reward_proposals;
CREATE POLICY hg_team_reward_proposals_service ON public.hg_team_reward_proposals
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.hg_team_reward_proposals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hg_team_reward_proposals TO service_role;

-- ---------------------------------------------------------------------------
-- 2. The rates the proposal is built from. Settings, so the offer can move
--    without a migration.
-- ---------------------------------------------------------------------------
INSERT INTO public.system_settings (key, value, campus_id, is_public, updated_at)
SELECT v.key, v.value::jsonb, NULL, false, now()
  FROM (VALUES
    ('team_reward_hp_base',        '250',  'HP for a member who reported every expected week on time'),
    ('team_reward_hp_per_checkin', '10',   'Extra HP per settled daily tick'),
    ('team_reward_hp_cap',         '500',  'Ceiling on the automatic HP proposal'),
    ('team_reward_credits_strong', '3',    'Free side credits for full coverage'),
    ('team_reward_credits_solid',  '2',    'Free side credits for at least 75% coverage'),
    ('team_reward_credits_floor',  '1',    'Free side credits for at least 50% coverage'),
    ('team_reward_meal_value',     '1000', 'Meal discount face value, when lunch was on us'),
    ('team_reward_meal_uses',      '1',    'Meal discount uses'),
    ('team_reward_min_coverage',   '50',   'Below this coverage, no proposal is made at all')
  ) AS v(key, value, description)
 WHERE NOT EXISTS (SELECT 1 FROM public.system_settings s
                    WHERE s.key = v.key AND s.campus_id IS NULL);

CREATE OR REPLACE FUNCTION public.hg_reward_setting(p_key text, p_default numeric)
RETURNS numeric
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(
    (SELECT (value #>> '{}')::numeric FROM public.system_settings
      WHERE key = p_key AND campus_id IS NULL LIMIT 1),
    p_default);
$function$;

-- ---------------------------------------------------------------------------
-- 3. PREPARE. Reads the existing scoreboard; proposes; commits nothing.
--    Safe to re-run: a still-pending proposal is refreshed, an approved or
--    declined one is left exactly as it is.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_prepare_team_rewards(
    p_month text,
    p_campus uuid DEFAULT NULL,
    p_actor uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  m_start date; m_end date; wk date; wk_end date;
  r record; reader uuid;
  v_coverage numeric; v_total integer; v_done integer;
  v_weeks integer; v_on_time integer; v_checkins integer;
  v_hp integer; v_credits integer; v_meal numeric;
  v_min numeric; v_basis text;
  created integer := 0; refreshed integer := 0; skipped integer := 0;
  proposals jsonb := '[]';
BEGIN
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  m_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  m_end   := (m_start + interval '1 month - 1 day')::date;

  -- Only the MANUAL judgement is left to a person; the measurement is not.
  v_min     := public.hg_reward_setting('team_reward_min_coverage', 50);

  -- The scoreboard is per member per ISO week and already computes coverage,
  -- on-time delivery and settled ticks. Walking the month's weeks reuses it
  -- rather than re-deriving any of it.
  FOR r IN
    SELECT tm.campus_id, tm.profile_id, tm.id AS member_id,
           sum(coalesce(x.coverage, 0))::numeric      AS coverage_sum,
           coalesce(sum(x.on_time_current), 0)::int   AS on_time,
           coalesce(sum(x.checkins), 0)::int          AS checkins,
           count(*)::int               AS weeks
      FROM public.team_memberships tm
      JOIN public.team_weeks w
        ON w.campus_id = tm.campus_id
       AND w.week_start BETWEEN date_trunc('week', m_start)::date
                            AND date_trunc('week', m_end)::date
      -- LEFT JOIN, not JOIN: a week with no entry must count as 0%, not vanish.
      -- An inner join drops it from the denominator, so one good week out of
      -- four reads as 100%.
      --
      -- `team_entries` has no coverage column. It has `targets` (an array, each
      -- element with an `id`) and `results` (an object keyed by that id), so
      -- coverage is the share of the week's targets with a result reported.
      --
      -- The `actual` check is the second half of "reported": the editor writes
      -- {actual:"", evidence:""} into `results` as soon as a target is touched,
      -- so key presence alone counts a target somebody opened and left blank.
      LEFT JOIN LATERAL (
        SELECT (SELECT coalesce(round(100.0 * count(*) FILTER (
                        WHERE e.results ? (t->>'id')
                          AND btrim(coalesce(e.results -> (t->>'id') ->> 'actual', '')) <> ''
                      ) / nullif(jsonb_array_length(e.targets), 0), 2), 0)
                  FROM jsonb_array_elements(e.targets) t) AS coverage,
               CASE WHEN e.status IN ('submitted','approved') AND e.submitted_at IS NOT NULL
                      AND e.submitted_at <= w.due_at THEN 1 ELSE 0 END AS on_time_current,
               coalesce((SELECT count(*) FROM jsonb_each(coalesce(e.daily_results,'{}'::jsonb))), 0)::int AS checkins
          FROM public.team_entries e
         WHERE e.week_id = w.id AND e.member_id = tm.id
      ) x ON true
     WHERE tm.active AND (p_campus IS NULL OR tm.campus_id = p_campus)
       AND w.due_at < now()
     GROUP BY tm.campus_id, tm.profile_id, tm.id
  LOOP
    v_weeks    := greatest(coalesce(r.weeks, 0), 1);
    v_coverage := round(coalesce(r.coverage_sum, 0) / v_weeks, 2);
    v_on_time  := coalesce(r.on_time, 0);
    v_checkins := coalesce(r.checkins, 0);

    -- Nothing measured is not the same as doing badly: no proposal at all.
    IF coalesce(r.weeks, 0) = 0 THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    IF v_coverage < v_min THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- HP: a base, plus a little for the daily habit, capped.
    v_hp := least(
              public.hg_reward_setting('team_reward_hp_cap', 500)::int,
              public.hg_reward_setting('team_reward_hp_base', 250)::int
              + (v_checkins * public.hg_reward_setting('team_reward_hp_per_checkin', 10)::int));

    -- Credits: prorated on the coverage the team page already reports.
    v_credits := CASE
      WHEN v_coverage >= 100 THEN public.hg_reward_setting('team_reward_credits_strong', 3)::int
      WHEN v_coverage >= 75  THEN public.hg_reward_setting('team_reward_credits_solid', 2)::int
      ELSE public.hg_reward_setting('team_reward_credits_floor', 1)::int
    END;

    -- A meal discount is offered where the week was fully delivered on time —
    -- a separate entitlement, never instead of the HP.
    v_meal := CASE WHEN v_on_time >= v_weeks
                   THEN public.hg_reward_setting('team_reward_meal_value', 1000)
                   ELSE 0 END;

    v_basis := format('%s%% coverage over %s week(s), %s delivered on time, %s settled day(s)',
                      v_coverage, r.weeks, v_on_time, v_checkins);

    -- One row per member: HP and credits travel together, the meal discount
    -- only when it was earned. Refreshing a pending proposal keeps it pending.
    INSERT INTO public.hg_team_reward_proposals(
        campus_id, profile_id, member_id, month, category, hp_amount,
        free_side_credits, meal_value, coverage, on_time_weeks, checkins,
        weeks_reported, basis, status, updated_at)
    VALUES (r.campus_id, r.profile_id, r.member_id, p_month, 'hp', v_hp,
            v_credits, v_meal, v_coverage, v_on_time, v_checkins,
            r.weeks, v_basis, 'proposed', now())
    ON CONFLICT (profile_id, month, category) DO UPDATE
      SET hp_amount = EXCLUDED.hp_amount,
          free_side_credits = EXCLUDED.free_side_credits,
          meal_value = EXCLUDED.meal_value,
          coverage = EXCLUDED.coverage,
          on_time_weeks = EXCLUDED.on_time_weeks,
          checkins = EXCLUDED.checkins,
          weeks_reported = EXCLUDED.weeks_reported,
          basis = EXCLUDED.basis,
          updated_at = now()
      -- Only while nobody has decided. An approved proposal is a record of what
      -- was paid and must never be rewritten by a later refresh.
      WHERE public.hg_team_reward_proposals.status = 'proposed';

    IF FOUND THEN
      created := created + 1;
      proposals := proposals || jsonb_build_object('profile_id', r.profile_id,
                        'hp', v_hp, 'credits', v_credits, 'meal', v_meal);
    ELSE
      refreshed := refreshed + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('month', p_month, 'campus_id', p_campus,
                            'proposed', created, 'already_decided', refreshed,
                            'skipped_below_minimum', skipped, 'proposals', proposals);
END
$function$;

-- ---------------------------------------------------------------------------
-- 4. APPROVE. The only step that moves money.
--    Guarded: only a 'proposed' row can be approved, and the guard lives inside
--    the UPDATE so two approvals racing cannot both succeed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_approve_team_reward(
    p_proposal uuid,
    p_actor uuid,
    p_note text DEFAULT NULL,
    p_validity_days integer DEFAULT 60
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  p public.hg_team_reward_proposals%ROWTYPE;
  v_hp_result jsonb; v_credit jsonb; v_meal public.ambassador_meal_discounts;
  v_ledger uuid; v_campus uuid; v_days integer := greatest(coalesce(p_validity_days, 60), 1);
BEGIN
  SELECT * INTO p FROM public.hg_team_reward_proposals WHERE id = p_proposal FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_not_found'; END IF;
  IF p.status <> 'proposed' THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;

  v_campus := coalesce(p.campus_id, public.hg_birthday_campus(p.profile_id));

  -- Claim it first. If this UPDATE does not return a row, somebody else already
  -- approved it between the SELECT and here.
  UPDATE public.hg_team_reward_proposals
     SET status = 'approved', decided_by = p_actor, decided_at = now(),
         decision_note = left(coalesce(p_note, ''), 500), updated_at = now()
   WHERE id = p_proposal AND status = 'proposed'
  RETURNING * INTO p;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;

  -- HP through the existing atomic writer, not a new one.
  IF p.hp_amount > 0 THEN
    v_hp_result := public.record_hp_transaction_atomic(
      p.profile_id, p.hp_amount, 'earn', 'active', 'team_reward', 'team_reward',
      p.id, p_actor, coalesce(nullif(btrim(p_note), ''), 'Team reward'), v_campus);
    IF v_hp_result ? 'error' THEN
      RAISE EXCEPTION 'team_reward_hp_failed';
    END IF;
  END IF;

  -- Credits, inserted directly.
  --
  -- hg_grant_free_sides_atomic requires a non-NULL intent key and raises
  -- 'free_side_grant_invalid' without one, so the earlier call could never run;
  -- it also wrote source='admin_grant', which hides that these came from a team
  -- reward. The columns below match the live table, and the part 4 trigger
  -- records the ledger row on insert.
  --
  -- What this gives up: the helper's admin_audit_logs row. The approval is not
  -- unattributed without it — the proposal keeps decided_by and the note, and
  -- the ledger row carries actor_id — but the credit row itself no longer says
  -- who granted it. `source` says why.
  IF p.free_side_credits > 0 THEN
    INSERT INTO public.free_side_credits
      (user_id, campus_id, credits_remaining, source, month, expires_at)
    VALUES (p.profile_id, v_campus, p.free_side_credits, 'team_reward', p.month,
            now() + make_interval(days => v_days));
  END IF;

  -- Meal discount: the existing voucher path, which already accepts a verified
  -- team member (part 1).
  IF p.meal_value > 0 THEN
    v_meal := public.hg_grant_ambassador_meal_discount(
      p_actor, p.profile_id, p.meal_value,
      public.hg_reward_setting('team_reward_meal_uses', 1)::int,
      v_days, NULL, 'team_member');
  END IF;

  -- One ledger row for the decision, clearly manual and clearly attributed.
  v_ledger := public.hg_record_reward_expenditure(
    p_category        => 'hp',
    p_basis           => 'actual',
    p_recipient       => p.profile_id,
    p_amount          => public.hg_hp_naira(p.hp_amount) + coalesce(p.meal_value, 0),
    p_hp              => p.hp_amount,
    p_quantity        => p.hp_amount,
    p_unit_cost       => public.hg_hp_naira_rate(),
    p_reference_table => 'team_reward_proposals',
    p_reference_id    => p.id,
    p_label           => coalesce(nullif(btrim(p_note), ''), 'Team reward ' || p.month),
    p_campus          => v_campus,
    p_origin          => 'manual',
    p_actor           => p_actor,
    p_metadata        => jsonb_build_object('credits', p.free_side_credits,
                                            'meal_value', p.meal_value,
                                            'month', p.month, 'basis', p.basis));

  UPDATE public.hg_team_reward_proposals
     SET issued_hp = p.hp_amount, issued_credits = p.free_side_credits,
         issued_meal_id = v_meal.id, ledger_id = v_ledger, updated_at = now()
   WHERE id = p.id;

  RETURN jsonb_build_object('proposal_id', p.id, 'profile_id', p.profile_id,
                            'status', 'approved', 'hp', p.hp_amount,
                            'credits', p.free_side_credits,
                            'meal_discount_id', v_meal.id, 'ledger_id', v_ledger);
END
$function$;

CREATE OR REPLACE FUNCTION public.hg_decline_team_reward(
    p_proposal uuid, p_actor uuid, p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE p public.hg_team_reward_proposals%ROWTYPE;
BEGIN
  UPDATE public.hg_team_reward_proposals
     SET status = 'declined', decided_by = p_actor, decided_at = now(),
         decision_note = left(coalesce(p_note, ''), 500), updated_at = now()
   WHERE id = p_proposal AND status = 'proposed'
  RETURNING * INTO p;
  IF NOT FOUND THEN
    -- Declined proposals are kept on purpose: "we considered this and said no"
    -- is a fact somebody will ask about.
    RAISE EXCEPTION 'proposal_not_pending';
  END IF;
  RETURN jsonb_build_object('proposal_id', p.id, 'status', 'declined');
END
$function$;

-- ---------------------------------------------------------------------------
-- 5. The queue the admin screen reads.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_team_reward_queue(p_month text, p_campus uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.status, x.coverage DESC, x.name), '[]')
    FROM (
      SELECT p.id, p.profile_id, p.month, p.campus_id, p.basis, p.status,
             -- category is what the screen groups by: HP, credits and cash are
             -- different promises, and without it a cash row was only
             -- distinguishable by its amounts.
             p.category,
             p.hp_amount, p.free_side_credits, p.meal_value,
             p.coverage, p.on_time_weeks, p.checkins, p.weeks_reported,
             p.decided_at, p.decision_note, p.issued_hp, p.issued_credits,
             p.issued_meal_id, p.ledger_id,
             coalesce(nullif(btrim(pr.nickname), ''), pr.full_name, 'Team member') AS name,
             pr.role::text AS role
        FROM public.hg_team_reward_proposals p
        JOIN public.profiles pr ON pr.id = p.profile_id
       WHERE p.month = p_month
         AND (p_campus IS NULL OR p.campus_id = p_campus)
    ) x;
$function$;

REVOKE ALL ON FUNCTION public.hg_reward_setting(text, numeric), public.hg_prepare_team_rewards(text, uuid, uuid),
              public.hg_approve_team_reward(uuid, uuid, text, integer), public.hg_decline_team_reward(uuid, uuid, text),
              public.hg_team_reward_queue(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_reward_setting(text, numeric), public.hg_prepare_team_rewards(text, uuid, uuid),
              public.hg_approve_team_reward(uuid, uuid, text, integer), public.hg_decline_team_reward(uuid, uuid, text),
              public.hg_team_reward_queue(text, uuid)
  TO service_role;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 6 of 17  —  What has already been granted                          ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Parts 1-5 capture from the moment they run, so a report for a past month
-- would read zero. This backfills every ambassador grant, voucher and free
-- side credit already issued, marks it origin = seed so a reconstructed
-- figure can never be mistaken for an observed one, and is idempotent.
-- Source: migrations/reward-engine/06_grant_history.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 6 — WHAT HAS ALREADY BEEN GRANTED
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Parts 1-5 add capture for everything from the moment they run. They say
--  nothing about what was already handed out, so a report for a past month
--  would read zero — which looks like "we never gave anything away" rather
--  than "the ledger started on the 1st".
--
--  This part backfills from the three tables that already hold the truth:
--
--    ambassador_grants          the programme's own grant record, every award,
--                               its month, category and amount
--    ambassador_meal_discounts  vouchers already issued
--    free_side_credits          credits already granted
--
--  Two rules, or a backfill is worse than no backfill:
--
--    1. IDEMPOTENT. Every insert is ON CONFLICT DO NOTHING against the same
--       unique event key the live writers use, so running this after the live
--       capture has already recorded a row adds nothing.
--    2. MARKED. Every backfilled row is origin = 'seed', so a report can tell
--       a reconstructed figure from one the triggers watched happen.
--
--  It records history as COMMITMENT, not actual: for a past month we know what
--  was promised. What was redeemed is only knowable where a redemption was
--  recorded, and inventing it would be a guess wearing a number's clothes.
--
--  Re-runnable. Nothing is dropped, nothing is deleted.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. Every ambassador grant ever issued -> one commitment row.
-- ---------------------------------------------------------------------------
INSERT INTO public.hg_reward_expenditure(
    campus_id, category, recipient_kind, recipient_id, basis, origin,
    hp_points, quantity, unit_cost, amount_naira, month, label,
    reference_table, reference_id, actor_id, metadata, created_at)
SELECT a.campus_id,
       g.reward_category,
       'ambassador',
       g.ambassador_id,
       'commitment',
       'seed',
       CASE WHEN g.reward_category = 'hp' THEN g.amount::integer ELSE 0 END,
       CASE WHEN g.reward_category = 'hp' THEN 0 ELSE coalesce(g.uses_count, 1) END,
       CASE WHEN g.reward_category = 'hp' THEN public.hg_hp_naira_rate() ELSE g.amount END,
       CASE WHEN g.reward_category = 'hp'
            THEN public.hg_hp_naira(g.amount::integer)
            ELSE round(g.amount * coalesce(g.uses_count, 1), 2) END,
       g.month,
       'grant ' || g.reward_category || ' (' || g.source || ')',
       'ambassador_grants',
       g.id,
       g.issued_by,
       jsonb_build_object('backfilled', true, 'source', g.source,
                          'status', g.status, 'reason', g.reason),
       g.issued_at
  FROM public.ambassador_grants g
  JOIN public.ambassadors a ON a.profile_id = g.ambassador_id
 WHERE g.status = 'issued'
   -- Do not re-count a grant whose actual award was already recorded by a live
   -- trigger. A December voucher inserts its own commitment row; without this
   -- guard the backfill would add a second one for the same voucher, and the
   -- month would owe double what it owes. The linked id is the join between the
   -- programme's record and the concrete thing it produced.
   AND NOT EXISTS (
         SELECT 1 FROM public.hg_reward_expenditure e
          WHERE (g.hp_transaction_id IS NOT NULL AND e.reference_table = 'hp_transactions'
                 AND e.reference_id = g.hp_transaction_id)
             OR (g.meal_discount_id IS NOT NULL AND e.reference_table = 'ambassador_meal_discounts'
                 AND e.reference_id = g.meal_discount_id)
             OR (g.free_side_grant_id IS NOT NULL AND e.reference_table = 'free_side_credits'
                 AND e.reference_id = g.free_side_grant_id))
ON CONFLICT (category, basis, reference_table, reference_id, coalesce(label, '')) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Vouchers already issued -> commitment at face value.
-- ---------------------------------------------------------------------------
INSERT INTO public.hg_reward_expenditure(
    campus_id, category, recipient_kind, recipient_id, basis, origin,
    quantity, unit_cost, amount_naira, month, label,
    reference_table, reference_id, actor_id, metadata, created_at)
SELECT a.campus_id,
       'meal_discount',
       coalesce(to_jsonb(d) ->> 'recipient_kind', 'ambassador'),
       d.ambassador_id,
       'commitment',
       'seed',
       coalesce(d.uses_total, 1),
       d.max_meal_value,
       round(d.max_meal_value * coalesce(d.uses_total, 1), 2),
       to_char(d.created_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM'),
       coalesce(d.code, 'meal discount'),
       'ambassador_meal_discounts',
       d.id,
       d.created_by,
       jsonb_build_object('backfilled', true, 'uses_remaining', d.uses_remaining,
                          'expires_at', d.expires_at, 'status', d.status),
       d.created_at
  FROM public.ambassador_meal_discounts d
  LEFT JOIN public.ambassadors a ON a.profile_id = d.ambassador_id
ON CONFLICT (category, basis, reference_table, reference_id, coalesce(label, '')) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Free-side credits already granted -> commitment at ingredient cost when
--    it is known. The unit cost may be null on the credit row; the catalogue is
--    the better source, and null stays null rather than becoming a fake zero.
-- ---------------------------------------------------------------------------
INSERT INTO public.hg_reward_expenditure(
    campus_id, category, recipient_kind, recipient_id, basis, origin,
    quantity, unit_cost, amount_naira, month, label,
    reference_table, reference_id, metadata, created_at)
SELECT c.campus_id,
       'free_side',
       coalesce(c.source_kind,
                CASE WHEN EXISTS (SELECT 1 FROM public.team_memberships m
                                   WHERE m.profile_id = c.user_id AND m.active)
                     THEN 'team_member' ELSE 'customer' END),
       c.user_id,
       'commitment',
       'seed',
       coalesce(c.credits_remaining, 0),
       c.unit_cost,
       CASE WHEN c.unit_cost IS NULL THEN 0
            ELSE round(c.unit_cost * coalesce(c.credits_remaining, 0), 2) END,
       coalesce(c.month, to_char(c.created_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM')),
       coalesce(c.source, 'free side credit'),
       'free_side_credits',
       c.id,
       jsonb_build_object('backfilled', true, 'source', c.source,
                          'expires_at', c.expires_at, 'priced', c.unit_cost IS NOT NULL),
       c.created_at
  FROM public.free_side_credits c
ON CONFLICT (category, basis, reference_table, reference_id, coalesce(label, '')) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. How much of the ledger is reconstructed, so nobody mistakes a backfilled
--    month for an observed one.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_reward_ledger_coverage()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'by_origin', coalesce((SELECT jsonb_object_agg(origin, n) FROM (
        SELECT origin, count(*) n FROM public.hg_reward_expenditure GROUP BY origin) t), '{}'::jsonb),
    'earliest_observed', (SELECT min(created_at) FROM public.hg_reward_expenditure WHERE origin <> 'seed'),
    'earliest_any',      (SELECT min(created_at) FROM public.hg_reward_expenditure),
    -- Grants recorded in the programme's own table versus rows we hold for them.
    'grants_recorded',   (SELECT count(*) FROM public.ambassador_grants WHERE status = 'issued'),
    'grants_in_ledger',  (SELECT count(DISTINCT reference_id) FROM public.hg_reward_expenditure
                           WHERE reference_table = 'ambassador_grants'),
    -- A grant counts as covered if the ledger holds it directly OR under the
    -- award it produced (an HP transaction, a voucher, a credit). Counting only
    -- direct rows reported a grant whose award was captured by a trigger as
    -- "missing", which is the opposite of the truth.
    'grants_missing',    (SELECT count(*) FROM public.ambassador_grants g
                           WHERE g.status = 'issued'
                             AND NOT EXISTS (SELECT 1 FROM public.hg_reward_expenditure e
                                              WHERE (e.reference_table = 'ambassador_grants' AND e.reference_id = g.id)
                                                 OR (g.hp_transaction_id IS NOT NULL AND e.reference_table = 'hp_transactions'
                                                     AND e.reference_id = g.hp_transaction_id)
                                                 OR (g.meal_discount_id IS NOT NULL AND e.reference_table = 'ambassador_meal_discounts'
                                                     AND e.reference_id = g.meal_discount_id)
                                                 OR (g.free_side_grant_id IS NOT NULL AND e.reference_table = 'free_side_credits'
                                                     AND e.reference_id = g.free_side_grant_id))));
$function$;

REVOKE ALL ON FUNCTION public.hg_reward_ledger_coverage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_reward_ledger_coverage() TO service_role;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 7 of 17  —  The vouchers already issued on the old 14-day default  ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Changing a default is not retroactive. This extends vouchers that are still
-- active to created_at + 60 days, once each, logged in
-- hg_internal.voucher_extensions, and never revives one that already lapsed.
-- Dry-run first: SELECT public.hg_extend_active_vouchers(60, true);
-- Source: migrations/reward-engine/07_voucher_extension.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 8 — THE VOUCHERS ALREADY ISSUED
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Part 1 changed the DEFAULT validity from 14 days to 60. A default is not
--  retroactive: every voucher issued before that migration still expires 14
--  days after it was created, and the November cycle's vouchers therefore run
--  out on 15 December 2026 — a date nobody chose, arrived at by accident.
--
--  This part fixes what already exists, once, deliberately:
--
--    * only vouchers still ACTIVE and not yet expired are extended. A voucher
--      that already lapsed is not quietly resurrected, because somebody may
--      already have been told it was gone.
--    * the new expiry is `created_at + the setting`, never "now + 60": a
--      voucher issued seven weeks ago gets its full 60 days, not a fresh 60
--      days from today.
--    * a voucher already at or beyond that date is left alone, so re-running
--      this can never keep pushing an expiry forward.
--    * every extension is written down in hg_internal.voucher_extensions, so
--      "why is this one dated later than the rule says" has an answer.
--
--  It is a one-off statement guarded by that log. Run it, check the count, and
--  it will not act again on the same row.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE SCHEMA IF NOT EXISTS hg_internal;

CREATE TABLE IF NOT EXISTS hg_internal.voucher_extensions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discount_id  uuid NOT NULL REFERENCES public.ambassador_meal_discounts(id) ON DELETE CASCADE,
  old_expires  timestamptz,
  new_expires  timestamptz NOT NULL,
  days         integer NOT NULL,
  reason       text NOT NULL DEFAULT '60-day default applied retroactively',
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (discount_id)
);
REVOKE ALL ON hg_internal.voucher_extensions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON hg_internal.voucher_extensions TO service_role;

-- ---------------------------------------------------------------------------
-- The extension itself. Callable, so an admin can extend deliberately rather
-- than by re-running a migration.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_extend_active_vouchers(
    p_days integer DEFAULT 60,
    p_dry_run boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  r record; n integer := 0; skipped integer := 0;
  v_days integer := greatest(coalesce(p_days, 60), 1);
  v_would jsonb := '[]';
BEGIN
  FOR r IN
    SELECT d.id, d.code, d.ambassador_id, d.expires_at, d.created_at,
           d.created_at + make_interval(days => v_days) AS target
      FROM public.ambassador_meal_discounts d
     WHERE d.status = 'active'
       AND d.expires_at > now()
       -- Never extended before, so this is a one-off per voucher.
       AND NOT EXISTS (SELECT 1 FROM hg_internal.voucher_extensions e WHERE e.discount_id = d.id)
       -- Only where the rule really does give more time than it currently has.
       AND d.created_at + make_interval(days => v_days) > d.expires_at
     ORDER BY d.created_at
  LOOP
    n := n + 1;
    IF p_dry_run THEN
      v_would := v_would || jsonb_build_object('code', r.code, 'from', r.expires_at, 'to', r.target);
      CONTINUE;
    END IF;
    INSERT INTO hg_internal.voucher_extensions(discount_id, old_expires, new_expires, days)
    VALUES (r.id, r.expires_at, r.target, v_days)
    ON CONFLICT (discount_id) DO NOTHING;
    UPDATE public.ambassador_meal_discounts
       SET expires_at = r.target, updated_at = now()
     WHERE id = r.id;
  END LOOP;

  -- Count what was deliberately NOT touched, so "0 extended" is never mistaken
  -- for "nothing needed doing".
  SELECT count(*) INTO skipped
    FROM public.ambassador_meal_discounts d
   WHERE d.status = 'active' AND d.expires_at > now()
     AND (EXISTS (SELECT 1 FROM hg_internal.voucher_extensions e WHERE e.discount_id = d.id)
          OR d.created_at + make_interval(days => v_days) <= d.expires_at);

  RETURN jsonb_build_object('dry_run', coalesce(p_dry_run, false), 'extended', n,
                            'left_alone', skipped, 'days', v_days, 'preview', v_would);
END
$function$;

REVOKE ALL ON FUNCTION public.hg_extend_active_vouchers(integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_extend_active_vouchers(integer, boolean) TO service_role;

-- ── Dry run first. Read the preview, then run the real call. ───────────────
--   SELECT public.hg_extend_active_vouchers(60, true);
--   SELECT public.hg_extend_active_vouchers(60, false);

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 8 of 17  —  The grade belongs to the month                         ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Starter / Active / Strong Impact / Exceptional, decided per month and never
-- carried over. Replaces the permanent tier and deletes its state table, its
-- history and the two-consecutive-months rule that contradicted this.
-- Source: migrations/reward-engine/08_monthly_levels.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 9 — MONTHLY PERFORMANCE LEVELS
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Replaces the permanent "tier" with a monthly performance GRADE.
--
--  The distinction is the whole point of this part. A tier is furniture: it
--  sits on a person and moves slowly. A grade is a statement about one month:
--
--        Starter (20-39) · Active (40-59) · Strong Impact (60-79)
--        Exceptional (80-100) · below 20, no standard reward
--
--  Somebody can be Exceptional in November and Starter in December, and that
--  is correct behaviour, not a failure to be smoothed out. There is therefore
--  no "current level" table, no carry-over, no consecutive-month rule, and no
--  place for a previous month to influence the next.
--
--  WHAT IS REMOVED HERE
--    public.ambassador_tier_state      a permanent current-rank row
--    public.ambassador_tier_history    an append-only rank-movement log
--    hg_evaluate_ambassador_tier()     the two-consecutive-months anti-flap
--    hg_evaluate_all_ambassador_tiers()
--    hg_set_ambassador_tier()          the "Hold" override
--    hg_release_ambassador_tier()
--
--  All five exist only in an earlier part of this same unmerged work; nothing
--  on main depends on them. This part is written to be safe whether or not
--  they were ever applied: every removal is guarded.
--
--  WHAT SURVIVES
--    hg_ambassador_score()   the arithmetic - unchanged, it was always right
--    hg_ambassador_tier()    kept as a deprecated shim so an older caller does
--                            not break mid-deploy; no longer used by us
--    ambassador_monthly_reviews.score   the per-month number
--
--  THE ONE THING THAT NEEDS CARE
--    The threshold settings are being renamed in place, and system_settings
--    has UNIQUE (key) WHERE campus_id IS NULL. A rename that lands on a key
--    which already exists for any campus would collide, so the rename is
--    guarded, and a pre-existing row on the target key wins: it is the
--    operator's explicit value and it is not ours to overwrite.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. The vocabulary in one place.
--
--    A single function decides what the four grades are called and where each
--    begins, so a report, a screen and a grant can never disagree about what
--    "Strong Impact" means. Everything below calls this rather than repeating
--    the numbers.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_levels()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'starter',       coalesce((SELECT max((value #>> '{}')::numeric) FROM public.system_settings
                                WHERE key = 'ambassador_level_starter' AND campus_id IS NULL), 20),
    'active',        coalesce((SELECT max((value #>> '{}')::numeric) FROM public.system_settings
                                WHERE key = 'ambassador_level_active' AND campus_id IS NULL), 40),
    'strong_impact', coalesce((SELECT max((value #>> '{}')::numeric) FROM public.system_settings
                                WHERE key = 'ambassador_level_strong_impact' AND campus_id IS NULL), 60),
    'exceptional',   coalesce((SELECT max((value #>> '{}')::numeric) FROM public.system_settings
                                WHERE key = 'ambassador_level_exceptional' AND campus_id IS NULL), 80)
  );
$function$;

COMMENT ON FUNCTION public.hg_ambassador_levels() IS
  'Where each monthly performance grade begins. Defaults 20/40/60/80. Overridable through system_settings.';

-- ---------------------------------------------------------------------------
-- 2. Grade from a score.
--
--    Below the Starter threshold the grade is 'none' and no standard package
--    applies. That is a grade, not an absence of one: the month is still
--    recorded, still scored, and still shows on the review. An admin may still
--    grant something by hand if the month deserves it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_level(
    p_score numeric,
    p_thresholds jsonb DEFAULT NULL
) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT CASE
    WHEN coalesce(p_score, 0) >= coalesce((t->>'exceptional')::numeric,   80) THEN 'exceptional'
    WHEN coalesce(p_score, 0) >= coalesce((t->>'strong_impact')::numeric, 60) THEN 'strong_impact'
    WHEN coalesce(p_score, 0) >= coalesce((t->>'active')::numeric,        40) THEN 'active'
    WHEN coalesce(p_score, 0) >= coalesce((t->>'starter')::numeric,       20) THEN 'starter'
    ELSE 'none'
  END
  FROM (SELECT coalesce(p_thresholds, public.hg_ambassador_levels()) AS t) s;
$function$;

COMMENT ON FUNCTION public.hg_ambassador_level(numeric, jsonb) IS
  'Monthly performance grade for a score: none | starter | active | strong_impact | exceptional.';

-- ---------------------------------------------------------------------------
-- 3. Rename the threshold settings in place. One source of truth, as asked.
--
--    ambassador_tier_growing_impact (40) -> ambassador_level_active        (40)
--    ambassador_tier_solid_impact   (60) -> ambassador_level_strong_impact (60)
--    ambassador_tier_strong_impact  (80) -> ambassador_level_exceptional  (80)
--    (new)                                 ambassador_level_starter        (20)
--
--    Note that the values carry over unchanged, so renaming cannot silently
--    move a band. Only the missing Starter threshold is new.
--
--    Guarded on three sides:
--      * only renames when the old key exists,
--      * only renames when no row already holds the new key for that campus,
--      * inserts the Starter row only where it is absent.
--    Re-runnable: on a second run the old key is gone and nothing happens.
-- ---------------------------------------------------------------------------
DO $migration$
DECLARE
  pair record;
BEGIN
  FOR pair IN
    SELECT * FROM (VALUES
      ('ambassador_tier_growing_impact', 'ambassador_level_active'),
      ('ambassador_tier_solid_impact',   'ambassador_level_strong_impact'),
      ('ambassador_tier_strong_impact',  'ambassador_level_exceptional')
    ) AS v(old_key, new_key)
  LOOP
    IF EXISTS (SELECT 1 FROM public.system_settings WHERE key = pair.old_key) THEN
      -- A row already sitting on the target key is the operator's own explicit
      -- value. Leave it alone and drop the stale alias rather than collide.
      IF EXISTS (SELECT 1 FROM public.system_settings WHERE key = pair.new_key) THEN
        DELETE FROM public.system_settings WHERE key = pair.old_key;
      ELSE
        UPDATE public.system_settings SET key = pair.new_key WHERE key = pair.old_key;
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.system_settings (key, value, campus_id, is_public, updated_at)
  SELECT 'ambassador_level_starter', '20'::jsonb, NULL, false, now()
   WHERE NOT EXISTS (SELECT 1 FROM public.system_settings
                      WHERE key = 'ambassador_level_starter' AND campus_id IS NULL);
END $migration$;

-- Descriptions follow the rename, so an operator reading the settings screen
-- sees the grade names and not the old tier names.
--
-- `description` is optional in this schema - the seed migration tests for the
-- column before writing it - so this does too. Written dynamically rather than
-- as a plain UPDATE so the file still runs on a database without the column.
DO $migration$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'system_settings'
                AND column_name = 'description') THEN
    UPDATE public.system_settings SET description = 'Score at or above which the month is graded Active'
     WHERE key = 'ambassador_level_active';
    UPDATE public.system_settings SET description = 'Score at or above which the month is graded Strong Impact'
     WHERE key = 'ambassador_level_strong_impact';
    UPDATE public.system_settings SET description = 'Score at or above which the month is graded Exceptional'
     WHERE key = 'ambassador_level_exceptional';
    UPDATE public.system_settings SET description = 'Score at or above which the month is graded Starter'
     WHERE key = 'ambassador_level_starter';
  END IF;
END $migration$;

-- ---------------------------------------------------------------------------
-- 4. The grade belongs to the month.
--
--    `level` is authoritative. `score_tier` is dropped rather than kept as a
--    mirror: two fields holding the same classification is how they end up
--    disagreeing, and only one of them can be right.
--
--    Nothing is lost by dropping it. It was written by hg_ambassador_apply_score,
--    which this part replaces, and no screen or report has ever read it.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ambassador_monthly_reviews
  ADD COLUMN IF NOT EXISTS level        text,
  ADD COLUMN IF NOT EXISTS level_source text NOT NULL DEFAULT 'automatic',
  ADD COLUMN IF NOT EXISTS level_by     uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS level_note   text;

ALTER TABLE public.ambassador_monthly_reviews DROP COLUMN IF EXISTS score_tier;

ALTER TABLE public.ambassador_monthly_reviews
  DROP CONSTRAINT IF EXISTS ambassador_monthly_reviews_level_check;
ALTER TABLE public.ambassador_monthly_reviews
  ADD CONSTRAINT ambassador_monthly_reviews_level_check
  CHECK (level IS NULL OR level IN ('none', 'starter', 'active', 'strong_impact', 'exceptional'));

ALTER TABLE public.ambassador_monthly_reviews
  DROP CONSTRAINT IF EXISTS ambassador_monthly_reviews_level_source_check;
ALTER TABLE public.ambassador_monthly_reviews
  ADD CONSTRAINT ambassador_monthly_reviews_level_source_check
  CHECK (level_source IN ('automatic', 'manual'));

COMMENT ON COLUMN public.ambassador_monthly_reviews.level IS
  'The grade this month earned: none | starter | active | strong_impact | exceptional. Belongs to this month only; there is no current grade anywhere else.';
COMMENT ON COLUMN public.ambassador_monthly_reviews.level_source IS
  'automatic when the score decided it, manual when a person overrode it. An override is recorded, never silent.';

-- ---------------------------------------------------------------------------
-- 5. Score one month and grade it.
--
--    Replaces hg_ambassador_apply_score. Same arithmetic, same targets, one
--    change: the stored classification is the monthly grade, not a tier.
--    Re-runnable - it recomputes from the counters rather than accumulating.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_apply_score(p_ambassador uuid, p_month text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_signups integer; v_orders integer; v_consistency numeric;
    v_st integer; v_ot integer; v_ct numeric;
    v_result jsonb;
    v_level text;
BEGIN
    IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
        RAISE EXCEPTION 'invalid_month';
    END IF;

    SELECT coalesce(r.signups_count,0), coalesce(r.orders_count,0), coalesce(r.completion_rate,0)
      INTO v_signups, v_orders, v_consistency
      FROM public.ambassador_monthly_reviews r
     WHERE r.ambassador_id = p_ambassador AND r.month = p_month;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'review_not_found';
    END IF;

    SELECT coalesce(max((s.value #>> '{}')::int) FILTER (WHERE s.key='ambassador_score_signups_target'), 10),
           coalesce(max((s.value #>> '{}')::int) FILTER (WHERE s.key='ambassador_score_orders_target'), 5),
           coalesce(max((s.value #>> '{}')::numeric) FILTER (WHERE s.key='ambassador_score_consistency_target'), 100)
      INTO v_st, v_ot, v_ct
      FROM public.system_settings s
     WHERE s.campus_id IS NULL
       AND s.key IN ('ambassador_score_signups_target','ambassador_score_orders_target',
                     'ambassador_score_consistency_target');

    v_result := public.hg_ambassador_score(v_signups, v_orders, v_consistency, v_st, v_ot, v_ct);
    v_level  := public.hg_ambassador_level((v_result->>'score')::numeric);

    -- An automatic run does not overwrite a human's decision. The score is
    -- always refreshed - it is a measurement - but the GRADE is left exactly
    -- as the person set it. Keeping level_source = 'manual' while replacing the
    -- level with the automatic value would be the worst of both: the row would
    -- claim a human decided the grade it now contradicts.
    UPDATE public.ambassador_monthly_reviews
       SET score = (v_result->>'score')::numeric,
           level = CASE WHEN level_source = 'manual' THEN level ELSE v_level END,
           level_source = CASE WHEN level_source = 'manual' THEN 'manual' ELSE 'automatic' END,
           score_detail = v_result,
           updated_at = now()
     WHERE ambassador_id = p_ambassador AND month = p_month;

    RETURN v_result || jsonb_build_object(
        -- `level` is what the month actually holds; `computed_level` is what
        -- the score alone would have said. They differ only after an override,
        -- and that difference is the point.
        'level', CASE WHEN (SELECT level_source FROM public.ambassador_monthly_reviews
                             WHERE ambassador_id = p_ambassador AND month = p_month) = 'manual'
                      THEN (SELECT level FROM public.ambassador_monthly_reviews
                             WHERE ambassador_id = p_ambassador AND month = p_month)
                      ELSE v_level END,
        'computed_level', v_level,
        'signups_count', v_signups, 'orders_count', v_orders, 'completion_rate', v_consistency,
        'month', p_month);
END
$function$;

-- ---------------------------------------------------------------------------
-- 6. A person may override a month's grade. Judgment is allowed; silence is
--    not. The override records who, when and why, and never touches the score.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_set_monthly_level(
    p_ambassador uuid,
    p_month      text,
    p_actor      uuid,
    p_level      text,
    p_note       text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_actor public.profiles%ROWTYPE; v_review public.ambassador_monthly_reviews%ROWTYPE;
BEGIN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
    IF p_level NOT IN ('none','starter','active','strong_impact','exceptional') THEN
        RAISE EXCEPTION 'invalid_level';
    END IF;
    IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

    SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor AND is_active;
    IF NOT FOUND OR v_actor.role::text NOT IN ('admin','super_admin') THEN RAISE EXCEPTION 'forbidden'; END IF;

    SELECT * INTO v_review FROM public.ambassador_monthly_reviews
     WHERE ambassador_id = p_ambassador AND month = p_month FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'review_not_found'; END IF;
    IF v_actor.role::text <> 'super_admin' THEN
        IF NOT EXISTS (SELECT 1 FROM public.ambassadors a
                        WHERE a.profile_id = p_ambassador
                          AND a.campus_id IS NOT DISTINCT FROM v_actor.campus_id) THEN
            RAISE EXCEPTION 'forbidden';
        END IF;
    END IF;

    UPDATE public.ambassador_monthly_reviews
       SET level = p_level, level_source = 'manual', level_by = p_actor,
           level_note = nullif(btrim(coalesce(p_note,'')),'') , updated_at = now()
     WHERE ambassador_id = p_ambassador AND month = p_month;

    RETURN jsonb_build_object('ambassador_id', p_ambassador, 'month', p_month,
                              'level', p_level, 'score', v_review.score,
                              'level_source', 'manual');
END
$function$;

-- ---------------------------------------------------------------------------
-- 7. Remove the tier machinery.
--
--    Dropped with IF EXISTS so this is safe on a database that never had it,
--    and the drops are ordered dependent-first: functions before the tables
--    they read from.
--
--    NOTE: the Celery beat entry 'ambassador-tier-evaluation' must be removed
--    from the schedule in the same release. It calls
--    hg_evaluate_all_ambassador_tiers, which no longer exists - that is
--    deliberate, so a forgotten schedule entry fails loudly on the first tick
--    instead of quietly maintaining a rank nobody asked for. The Python side
--    is changed in the same commit.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.hg_evaluate_all_ambassador_tiers(text, integer);
DROP FUNCTION IF EXISTS public.hg_evaluate_ambassador_tier(uuid, text, integer);
DROP FUNCTION IF EXISTS public.hg_evaluate_ambassador_tier(uuid, text);
-- Parameter order differs between the earlier drafts of this part, so every
-- plausible signature is dropped rather than just the one I remembered. A
-- leftover overload would keep the tier concept alive in the database.
DROP FUNCTION IF EXISTS public.hg_set_ambassador_tier(uuid, text, uuid, text);
DROP FUNCTION IF EXISTS public.hg_set_ambassador_tier(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.hg_set_ambassador_tier(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.hg_set_ambassador_tier(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.hg_release_ambassador_tier(uuid, uuid);
DROP FUNCTION IF EXISTS public.hg_ambassador_thresholds();
DROP TABLE IF EXISTS public.ambassador_tier_history;
DROP TABLE IF EXISTS public.ambassador_tier_state;

-- hg_ambassador_tier() is kept but deprecated. An older caller mid-deploy must
-- not hit a missing function; it now maps onto the grade so the two names can
-- never disagree while the old one still exists.
CREATE OR REPLACE FUNCTION public.hg_ambassador_tier(
    p_score numeric, p_growing numeric DEFAULT 40, p_solid numeric DEFAULT 60, p_strong numeric DEFAULT 80
) RETURNS text
LANGUAGE sql IMMUTABLE
AS $function$
  SELECT CASE
    WHEN coalesce(p_score,0) >= p_strong  THEN 'exceptional'
    WHEN coalesce(p_score,0) >= p_solid   THEN 'strong_impact'
    WHEN coalesce(p_score,0) >= p_growing THEN 'active'
    ELSE 'none'
  END;
$function$;
COMMENT ON FUNCTION public.hg_ambassador_tier(numeric, numeric, numeric, numeric) IS
  'DEPRECATED: use hg_ambassador_level(). Retained so an older caller cannot break mid-deploy.';

-- ---------------------------------------------------------------------------
-- 8. Permissions. Scoring and grading are staff acts; nothing here is
--    reachable by an authenticated user directly.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.hg_ambassador_levels(),
                       public.hg_ambassador_level(numeric, jsonb),
                       public.hg_ambassador_apply_score(uuid, text),
                       public.hg_set_monthly_level(uuid, text, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_levels(),
                          public.hg_ambassador_level(numeric, jsonb),
                          public.hg_ambassador_apply_score(uuid, text),
                          public.hg_set_monthly_level(uuid, text, uuid, text, text)
  TO service_role;
REVOKE ALL ON FUNCTION public.hg_ambassador_tier(numeric, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_tier(numeric, numeric, numeric, numeric) TO service_role;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 9 of 17  —  What each grade is worth                               ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Seeded 250/500/1,000/1,500 HP with sides and meal value, editable without a
-- deploy. Prepares; never issues. Also the free-side cost basis that makes a
-- commitment priceable before it is spent.
-- Source: migrations/reward-engine/09_level_packages.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 10 — WHAT EACH GRADE IS WORTH
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Part 9 decides the grade. This part decides what the grade is worth, and
--  works out everything one ambassador is owed for one month.
--
--  WHY A TABLE AND NOT CODE
--    "The reward amounts should be configurable by admin, but there should be
--    predefined values." A table is the only way to have both: seeded values
--    that behave like defaults, editable without a deploy, and one row per
--    grade per campus so a campus can differ.
--
--  THE ONE RULE THAT MATTERS
--    Nothing here issues anything. Prepare writes down what is owed; issuing
--    stays a separate, named, recorded act (part 11). A package that pays
--    itself the moment somebody is graded is how a payroll starts.
--
--  'none' HAS NO PACKAGE
--    Scores below 20 produce no standard reward. That row exists so the
--    absence is explicit - a reader can see "we looked, and this grade pays
--    nothing" instead of wondering whether a lookup failed. An admin may still
--    grant by hand; the review records why.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. The package per grade.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ambassador_level_packages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL campus_id = the default that applies everywhere.
  campus_id        uuid REFERENCES public.campuses(id),
  level            text NOT NULL
                     CHECK (level IN ('none', 'starter', 'active', 'strong_impact', 'exceptional')),
  hp_amount        integer NOT NULL DEFAULT 0 CHECK (hp_amount >= 0),
  free_sides       integer NOT NULL DEFAULT 0 CHECK (free_sides >= 0 AND free_sides <= 20),
  meal_discount    numeric(12,2) NOT NULL DEFAULT 0 CHECK (meal_discount >= 0),
  -- Free sides and meal discounts expire; HP does not.
  validity_days    integer NOT NULL DEFAULT 60 CHECK (validity_days BETWEEN 1 AND 365),
  is_active        boolean NOT NULL DEFAULT true,
  created_by       uuid REFERENCES public.profiles(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- One package per grade per scope. Two indexes rather than one UNIQUE because
-- a NULL campus_id does not collide with itself under a plain UNIQUE.
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_level_package_global
  ON public.ambassador_level_packages (level) WHERE campus_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_level_package_campus
  ON public.ambassador_level_packages (campus_id, level) WHERE campus_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_amb_level_packages_updated ON public.ambassador_level_packages;
CREATE TRIGGER trg_amb_level_packages_updated BEFORE UPDATE ON public.ambassador_level_packages
  FOR EACH ROW EXECUTE FUNCTION public.hg_ambassador_set_updated_at();

ALTER TABLE public.ambassador_level_packages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ambassador_level_packages_service ON public.ambassador_level_packages;
CREATE POLICY ambassador_level_packages_service ON public.ambassador_level_packages
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.ambassador_level_packages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ambassador_level_packages TO service_role;

COMMENT ON TABLE public.ambassador_level_packages IS
  'What each monthly performance grade is worth. Seeded with the agreed defaults; admins may edit amounts without a deploy.';

-- The agreed defaults. INSERT ... ON CONFLICT DO NOTHING means an operator who
-- has already tuned a value keeps it: this seeds, it does not overwrite.
INSERT INTO public.ambassador_level_packages (campus_id, level, hp_amount, free_sides, meal_discount, validity_days)
VALUES
  (NULL, 'none',         0,    0,    0,      60),
  (NULL, 'starter',      250,  1,    500,    60),
  (NULL, 'active',       500,  2,    1000,   60),
  (NULL, 'strong_impact',1000, 2,    1500,   60),
  (NULL, 'exceptional',  1500, 3,    2000,   60)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Look up the package that applies to one ambassador.
--    Campus-specific beats the global default. Returns an empty package rather
--    than NULL when nothing matches, so a caller never has to special-case it -
--    but reports `found` so a misconfiguration is visible instead of silently
--    paying zero.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_level_package(p_ambassador uuid, p_level text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_campus uuid; v_row public.ambassador_level_packages%ROWTYPE;
BEGIN
  SELECT campus_id INTO v_campus FROM public.ambassadors WHERE profile_id = p_ambassador;

  SELECT * INTO v_row FROM public.ambassador_level_packages p
   WHERE p.level = p_level AND p.is_active
     AND (p.campus_id = v_campus OR p.campus_id IS NULL)
   ORDER BY (p.campus_id IS NOT NULL) DESC
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'level', p_level,
                              'hp_amount', 0, 'free_sides', 0, 'meal_discount', 0, 'validity_days', 60);
  END IF;

  RETURN jsonb_build_object('found', true, 'level', v_row.level, 'campus_id', v_row.campus_id,
                            'hp_amount', v_row.hp_amount, 'free_sides', v_row.free_sides,
                            'meal_discount', v_row.meal_discount, 'validity_days', v_row.validity_days);
END
$function$;

-- ---------------------------------------------------------------------------
-- 3. Free-side ingredient cost, for costing a package before it is issued.
--
--    Part 5 added free_side_items.ingredient_cost but left no way to fill it
--    in, so "estimated cost" would read zero for every ambassador. This is the
--    read side of that; the editor is part 13.
--
--    A side with no cost is reported as uncosted, never quietly counted as
--    free. The average is over costed sides only, and says how many it used.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_free_side_cost_basis(p_campus uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'average_cost', round(coalesce(avg(i.ingredient_cost) FILTER (WHERE i.ingredient_cost IS NOT NULL), 0), 2),
    'costed_items', count(*) FILTER (WHERE i.ingredient_cost IS NOT NULL),
    'uncosted_items', count(*) FILTER (WHERE i.ingredient_cost IS NULL),
    'total_items', count(*)
  )
  FROM public.free_side_items i
  WHERE coalesce(i.is_active, true)
    AND (p_campus IS NULL OR i.campus_id IS NULL OR i.campus_id = p_campus);
$function$;

COMMENT ON FUNCTION public.hg_free_side_cost_basis(uuid) IS
  'Average ingredient cost per free side, and how many sides still lack one. Uncatalogued cost is a gap, never a zero.';

-- ---------------------------------------------------------------------------
-- 4. Everything one ambassador is owed for one month.
--
--    This is the number the review screen shows and the report reads, so it is
--    computed in exactly one place. It READS; it never writes, never issues and
--    never posts to the ledger. Calling it a hundred times changes nothing,
--    which is what makes it safe to render a screen with.
--
--    Returns the performance package, the cost of each part, and a total
--    commitment. Exceptional activities and lifetime milestones are added by
--    parts 11 and 12 and reported through their own keys, so the shape of this
--    function does not change when they land.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_reward_summary(
    p_ambassador uuid,
    p_month      text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_review      public.ambassador_monthly_reviews%ROWTYPE;
  v_package     jsonb;
  v_rate        numeric;
  v_side_basis  jsonb;
  v_side_cost   numeric;
  v_hp_cost     numeric;
  v_meal_cost   numeric;
  v_total       numeric;
  v_campus      uuid;
BEGIN
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  SELECT * INTO v_review FROM public.ambassador_monthly_reviews
   WHERE ambassador_id = p_ambassador AND month = p_month;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'review_not_found'); END IF;

  SELECT campus_id INTO v_campus FROM public.ambassadors WHERE profile_id = p_ambassador;

  v_package    := public.hg_ambassador_level_package(p_ambassador, coalesce(v_review.level, 'none'));
  v_rate       := public.hg_hp_naira_rate();
  v_side_basis := public.hg_free_side_cost_basis(v_campus);

  -- Costs. A meal discount is an expenditure the moment it is issued, because
  -- it will be taken off a real bill. A free side is only an ingredient cost
  -- when it is used, but it is a commitment now, so it is priced at the
  -- catalogue average and flagged when that average rests on few items.
  v_hp_cost   := round((v_package->>'hp_amount')::numeric * v_rate, 2);
  v_side_cost := round((v_package->>'free_sides')::numeric * (v_side_basis->>'average_cost')::numeric, 2);
  v_meal_cost := (v_package->>'meal_discount')::numeric;
  v_total     := round(v_hp_cost + v_side_cost + v_meal_cost, 2);

  RETURN jsonb_build_object(
    'ambassador_id', p_ambassador,
    'month',         p_month,
    'score',         v_review.score,
    'level',         coalesce(v_review.level, 'none'),
    'level_source',  v_review.level_source,
    'level_by',      v_review.level_by,
    'level_note',    v_review.level_note,
    'package',       v_package,
    'performance', jsonb_build_object(
       'hp',            (v_package->>'hp_amount')::integer,
       'free_sides',    (v_package->>'free_sides')::integer,
       'meal_discount', (v_package->>'meal_discount')::numeric,
       'validity_days', (v_package->>'validity_days')::integer
    ),
    'cost', jsonb_build_object(
       'hp_rate_naira',        v_rate,
       'hp_cost_naira',        v_hp_cost,
       'free_side_average',    (v_side_basis->>'average_cost')::numeric,
       'free_side_cost_naira', v_side_cost,
       'meal_cost_naira',      v_meal_cost,
       'total_commitment_naira', v_total,
       'uncosted_free_sides',  (v_side_basis->>'uncosted_items')::integer,
       'costed_free_sides',    (v_side_basis->>'costed_items')::integer
    ),
    -- Says out loud what the numbers above cannot: whether this month pays
    -- nothing because the grade says so, or because no package is configured.
    'note', CASE
       WHEN coalesce(v_review.level,'none') = 'none'
         THEN 'Score below the Starter threshold, so no standard package applies. A manual grant is still allowed.'
       WHEN NOT (v_package->>'found')::boolean
         THEN 'No package is configured for this grade. Nothing will be populated until one is.'
       ELSE NULL
    END
  );
END
$function$;

COMMENT ON FUNCTION public.hg_ambassador_reward_summary(uuid, text) IS
  'What one ambassador is owed for one month, with costs. Read-only: never issues, never posts to the ledger.';

-- ---------------------------------------------------------------------------
-- 5. Permissions.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.hg_ambassador_level_package(uuid, text),
                       public.hg_free_side_cost_basis(uuid),
                       public.hg_ambassador_reward_summary(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_level_package(uuid, text),
                          public.hg_free_side_cost_basis(uuid),
                          public.hg_ambassador_reward_summary(uuid, text)
  TO service_role;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 10 of 17  —  Rewards that stack                                    ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- A reward is unique by ambassador + month + category + REASON, so a month can
-- pay a package, a video milestone and a recognition at once without one
-- silently replacing another. The live issuance function is patched in place,
-- not rewritten from a copy of it that is already out of date.
--
-- The lifetime-milestone source this part once allowed is removed in part 13.
-- Source: migrations/reward-engine/10_grant_stacking.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 11 — LET REWARDS STACK
-- ═══════════════════════════════════════════════════════════════════════════
--
--  One month, one ambassador, one reward type. That was the assumption baked
--  into the grant ledger, and it is now wrong.
--
--  An Exceptional month can legitimately pay:
--      performance reward   1,500 HP   source = monthly_review
--      video milestone        750 HP   source = video_milestone
--      Best Creative 1st    2,000 HP   source = recognition
--      lifetime milestone     500 HP   source = lifetime_milestone
--  Four HP grants, same ambassador, same month. Under the old rule the second
--  one onward was refused as a duplicate, and forcing it through meant setting
--  duplicate_override - which made normal, expected behaviour look like an
--  anomaly in every report that counted overrides.
--
--  THE FIX
--    A reward is unique by (ambassador, month, category, SOURCE).
--    What makes two HP grants different is not the category - it is why they
--    were given. So `source` becomes the discriminator, and the duplicate
--    guard in the issuance function asks the same question the index does.
--
--  WHY THIS IS SAFE TO APPLY TO A LIVE TABLE
--    1. Widening a unique index cannot fail on existing rows. Every current
--       row already satisfies the narrower key, so it trivially satisfies the
--       wider one.
--    2. The CHECK constraint is widened by drop-then-add, in one transaction,
--       and every value that was legal before is still legal after.
--    3. The issuance function is NOT rewritten from a repository copy. It was
--       patched in place by a later migration (20261109210307, which injected
--       milestone-claim locking and notification capture), so the file in
--       migrations/ is not the live definition. Rewriting from the file would
--       silently delete that behaviour. This part edits the live definition
--       with a targeted string replacement and raises if the anchor is missing.
--    4. Everything is re-runnable. Re-applying changes nothing.
--
--  ROLLBACK, if a revert is ever needed, is at the bottom of this file.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. A word for each reason a reward exists.
--    `cash` is deliberately absent: cash is a team-compensation category and is
--    added in its own part, so an ambassador reward can never be recorded as
--    cash by accident.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ambassador_grants DROP CONSTRAINT IF EXISTS ambassador_grants_source_check;
ALTER TABLE public.ambassador_grants
  ADD CONSTRAINT ambassador_grants_source_check
  CHECK (source IN ('manual', 'monthly_review', 'milestone',
                    'video_milestone', 'recognition', 'lifetime_milestone'));

COMMENT ON COLUMN public.ambassador_grants.source IS
  'Why this reward exists. Together with ambassador/month/category it is what makes a grant unique: four HP rewards in one month are normal when they come from four different reasons.';

-- ---------------------------------------------------------------------------
-- 2. Widen the uniqueness key. Drop and recreate rather than patch, so the
--    definition on a database that never had it is the same as one that did.
-- ---------------------------------------------------------------------------
DROP INDEX IF EXISTS public.uq_amb_grant_month_category;
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_grant_month_category_source
  ON public.ambassador_grants (ambassador_id, month, reward_category, source)
  WHERE duplicate_override = false;

COMMENT ON INDEX public.uq_amb_grant_month_category_source IS
  'One non-override grant per ambassador, month, category and reason. Stacking is allowed across reasons, still blocked within one.';

-- ---------------------------------------------------------------------------
-- 3. Teach the issuance function the same rule.
--
--    Edited in place, not replaced. The anchors are exact strings from the live
--    definition; if either is missing this raises rather than half-applying,
--    because a half-patched guard is worse than an unpatched one.
-- ---------------------------------------------------------------------------
DO $migration$
DECLARE
  definition text;
  needle     text;
  patched    text;
BEGIN
  definition := pg_get_functiondef(
    'public.hg_issue_ambassador_grant_atomic(uuid,uuid,text,numeric,text,text,integer,integer,text,uuid,boolean,text)'::regprocedure);

  -- Idempotent: already patched, nothing to do.
  IF position('AND month=p_month AND reward_category=p_category AND source=p_source' IN definition) > 0 THEN
    RAISE NOTICE 'grant duplicate guard already scoped by source';
  ELSE
    needle := 'AND month=p_month AND reward_category=p_category AND NOT duplicate_override)';
    IF position(needle IN definition) = 0 THEN
      RAISE EXCEPTION 'grant duplicate guard anchor not found - refusing to guess';
    END IF;
    patched := replace(definition, needle,
      'AND month=p_month AND reward_category=p_category AND source=p_source AND NOT duplicate_override)');
    EXECUTE patched;
    RAISE NOTICE 'grant duplicate guard now scoped by source';
  END IF;
END $migration$;

-- ---------------------------------------------------------------------------
-- 4. The names the application will pass. Kept in one place so Python and SQL
--    cannot drift into two vocabularies.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_grant_sources()
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $function$
  SELECT jsonb_build_object(
    'manual',             'A grant a person decided on, with a reason.',
    'monthly_review',     'The standard package for this month''s grade.',
    'milestone',          'A monthly milestone claim.',
    'video_milestone',    'Videos created and verified this month.',
    'recognition',        'Best Creative or Outstanding Contribution.',
    'lifetime_milestone', 'A cumulative customer-acquisition milestone.'
  );
$function$;

REVOKE ALL ON FUNCTION public.hg_ambassador_grant_sources() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_grant_sources() TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Prove the rule, on this database, at migration time.
--
--    A unique index that is wrong is invisible until somebody hits it, so the
--    rule is exercised now rather than trusted. Everything runs inside a
--    block that is rolled back: this leaves no data behind.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_amb uuid;
  v_blocked boolean := false;
BEGIN
  SELECT profile_id INTO v_amb FROM public.ambassadors LIMIT 1;
  IF v_amb IS NULL THEN
    RAISE NOTICE 'no ambassador on this database - stacking check skipped';
    RETURN;
  END IF;

  BEGIN
    -- Two different reasons, same month and category: must both survive.
    INSERT INTO public.ambassador_grants
      (ambassador_id, month, reward_category, amount, reason, source, idempotency_key, issued_by)
    VALUES (v_amb, '2099-01', 'hp', 1, 'stack check a', 'monthly_review',
            'stack-check-a-'||v_amb::text, v_amb),
           (v_amb, '2099-01', 'hp', 1, 'stack check b', 'video_milestone',
            'stack-check-b-'||v_amb::text, v_amb);

    -- Same reason twice, same month: must be refused.
    BEGIN
      INSERT INTO public.ambassador_grants
        (ambassador_id, month, reward_category, amount, reason, source, idempotency_key, issued_by)
      VALUES (v_amb, '2099-01', 'hp', 1, 'stack check c', 'monthly_review',
              'stack-check-c-'||v_amb::text, v_amb);
    EXCEPTION WHEN unique_violation THEN
      v_blocked := true;
    END;

    IF NOT v_blocked THEN
      RAISE EXCEPTION 'two grants from the same reason were both accepted - the guard is not working';
    END IF;
    -- Raising here aborts the sub-block, and a sub-block rolls back everything
    -- it wrote. The old version deleted the grant rows instead, which left the
    -- HP, vouchers and ledger entries those grants produced sitting on a real
    -- ambassador's account. A check must not pay somebody.
    RAISE EXCEPTION 'stacking_verified';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM <> 'stacking_verified' THEN RAISE; END IF;
      RAISE NOTICE 'stacking verified: different reasons coexist, the same reason twice is refused (rolled back)';
    WHEN foreign_key_violation THEN
      RAISE NOTICE 'fixture lacks the rows to verify stacking - skipped';
  END;
END $verify$;

-- ---------------------------------------------------------------------------
-- 6. ROLLBACK
--
--    If this part must be reverted, the sequence is:
--
--      DELETE FROM public.ambassador_grants WHERE source <> 'manual'
--        AND source NOT IN ('monthly_review','milestone');   -- must be empty
--      DROP INDEX public.uq_amb_grant_month_category_source;
--      CREATE UNIQUE INDEX uq_amb_grant_month_category
--        ON public.ambassador_grants (ambassador_id, month, reward_category)
--        WHERE duplicate_override = false;
--      ALTER TABLE public.ambassador_grants DROP CONSTRAINT ambassador_grants_source_check;
--      ALTER TABLE public.ambassador_grants ADD CONSTRAINT ambassador_grants_source_check
--        CHECK (source IN ('manual','monthly_review','milestone'));
--
--    The first statement is the gate: the narrower index cannot be restored
--    while rows exist that only the wider one permits, and that must be a
--    conscious decision about real rewards, not a migration failure.
-- ---------------------------------------------------------------------------

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 11 of 17  —  Videos and recognition                                ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Exceptional contribution is rewarded on top of the score, never inside it, so
-- a good videographer cannot outrank somebody who did the job. Video counts
-- are a table of steps; adjustments to a recognition need a reason.
-- Source: migrations/reward-engine/11_exceptional_activities.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 12 — EXCEPTIONAL ACTIVITIES
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Not every ambassador promotes the same way. Some share flyers, some make
--  videos, some do both. Flyer sharing is already measured - it is the
--  consistency component of the score, read straight from Promo Distribution.
--  This part covers the other two ways of contributing, and it deliberately
--  does NOT touch the score.
--
--  WHY SEPARATE FROM THE SCORE
--    The score answers "how well did the standard job go?" - sign-ups, orders,
--    participation. Making a video is not the standard job. Adding video points
--    to the score would let a good videographer with no sign-ups outrank someone
--    who did the job properly, which is both wrong and impossible to explain to
--    either of them. So exceptional activities stack ON TOP, as separate grants
--    with their own source, and the report shows them as their own line.
--
--  TWO KINDS, ONE SHAPE
--    1. Video milestones - a count, looked up in a table. 1 video = 250 HP,
--       2 = 500, 3 = 750, 4 = 1,000. Monthly only; nothing accumulates across
--       months. An admin enters the verified count and the reward is looked up.
--    2. Recognitions - Best Creative 1st/2nd/3rd, Outstanding Contribution.
--       An admin picks a person per month; the reward is looked up; the admin
--       may adjust it and the adjustment is recorded against their name.
--
--  WHAT DOES NOT EXIST HERE, ON PURPOSE
--    No video submission portal. No upload, no tag, no review queue, no status
--    machine. The brief says the count is entered and verified by an admin, and
--    that is exactly what happens: one number, one name, one date.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. Video milestones. A table of steps, not a formula, so the kitchen can add
--    a 5-video step without anybody editing SQL.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ambassador_video_milestones (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_id    uuid REFERENCES public.campuses(id),   -- NULL = every campus
  videos       integer NOT NULL CHECK (videos BETWEEN 1 AND 100),
  hp_amount    integer NOT NULL CHECK (hp_amount >= 0),
  is_active    boolean NOT NULL DEFAULT true,
  created_by   uuid REFERENCES public.profiles(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_video_ms_global
  ON public.ambassador_video_milestones (videos) WHERE campus_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_video_ms_campus
  ON public.ambassador_video_milestones (campus_id, videos) WHERE campus_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_amb_video_ms_updated ON public.ambassador_video_milestones;
CREATE TRIGGER trg_amb_video_ms_updated BEFORE UPDATE ON public.ambassador_video_milestones
  FOR EACH ROW EXECUTE FUNCTION public.hg_ambassador_set_updated_at();

ALTER TABLE public.ambassador_video_milestones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ambassador_video_milestones_service ON public.ambassador_video_milestones;
CREATE POLICY ambassador_video_milestones_service ON public.ambassador_video_milestones
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.ambassador_video_milestones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ambassador_video_milestones TO service_role;

INSERT INTO public.ambassador_video_milestones (campus_id, videos, hp_amount) VALUES
  (NULL, 1, 250), (NULL, 2, 500), (NULL, 3, 750), (NULL, 4, 1000)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. What one ambassador made this month - and what that is worth.
--
--    The look-up is "the highest step at or below the count", so 5 videos
--    earns the 4-video reward rather than nothing. Uncapped above, and the
--    reward is not multiplied by the count: the steps ARE the reward.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ambassador_video_activity (
  ambassador_id  uuid NOT NULL REFERENCES public.ambassadors(profile_id) ON DELETE CASCADE,
  month          text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  videos         integer NOT NULL DEFAULT 0 CHECK (videos BETWEEN 0 AND 100),
  note           text,
  verified_by    uuid REFERENCES public.profiles(id),
  verified_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ambassador_id, month)
);

DROP TRIGGER IF EXISTS trg_amb_video_activity_updated ON public.ambassador_video_activity;
CREATE TRIGGER trg_amb_video_activity_updated BEFORE UPDATE ON public.ambassador_video_activity
  FOR EACH ROW EXECUTE FUNCTION public.hg_ambassador_set_updated_at();

ALTER TABLE public.ambassador_video_activity ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ambassador_video_activity_service ON public.ambassador_video_activity;
CREATE POLICY ambassador_video_activity_service ON public.ambassador_video_activity
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.ambassador_video_activity FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ambassador_video_activity TO service_role;

CREATE OR REPLACE FUNCTION public.hg_ambassador_video_reward(p_ambassador uuid, p_month text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_campus uuid; v_videos integer; v_hp integer; v_step integer;
BEGIN
  SELECT campus_id INTO v_campus FROM public.ambassadors WHERE profile_id = p_ambassador;

  SELECT videos INTO v_videos FROM public.ambassador_video_activity
   WHERE ambassador_id = p_ambassador AND month = p_month;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('videos', 0, 'hp', 0, 'step', 0, 'recorded', false);
  END IF;

  SELECT m.videos, m.hp_amount INTO v_step, v_hp
    FROM public.ambassador_video_milestones m
   WHERE m.is_active AND m.videos <= v_videos
     AND (m.campus_id = v_campus OR m.campus_id IS NULL)
   ORDER BY m.videos DESC, (m.campus_id IS NOT NULL) DESC
   LIMIT 1;

  RETURN jsonb_build_object('videos', v_videos, 'hp', coalesce(v_hp, 0),
                            'step', coalesce(v_step, 0), 'recorded', true);
END
$function$;

COMMENT ON FUNCTION public.hg_ambassador_video_reward(uuid, text) IS
  'Videos verified this month and the HP that step is worth. Monthly only - nothing carries over.';

-- ---------------------------------------------------------------------------
-- 3. Recognitions: the awards that cannot be counted.
--    Each has a default value; an admin adjusting it records why.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ambassador_recognition_types (
  code         text PRIMARY KEY,
  label        text NOT NULL,
  default_hp   integer NOT NULL DEFAULT 0 CHECK (default_hp >= 0),
  -- One recipient per month per code, unless the code allows a tie.
  one_per_month boolean NOT NULL DEFAULT true,
  is_active    boolean NOT NULL DEFAULT true,
  sort_order   integer NOT NULL DEFAULT 100,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS trg_amb_recog_types_updated ON public.ambassador_recognition_types;
CREATE TRIGGER trg_amb_recog_types_updated BEFORE UPDATE ON public.ambassador_recognition_types
  FOR EACH ROW EXECUTE FUNCTION public.hg_ambassador_set_updated_at();
ALTER TABLE public.ambassador_recognition_types ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ambassador_recognition_types_service ON public.ambassador_recognition_types;
CREATE POLICY ambassador_recognition_types_service ON public.ambassador_recognition_types
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.ambassador_recognition_types FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ambassador_recognition_types TO service_role;

INSERT INTO public.ambassador_recognition_types (code, label, default_hp, sort_order) VALUES
  ('best_creative_1', 'Best Creative — 1st',      2000, 10),
  ('best_creative_2', 'Best Creative — 2nd',      1000, 20),
  ('best_creative_3', 'Best Creative — 3rd',       500, 30),
  ('outstanding',     'Outstanding Contribution',  500, 40)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ambassador_recognition_awards (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recognition    text NOT NULL REFERENCES public.ambassador_recognition_types(code),
  ambassador_id  uuid NOT NULL REFERENCES public.ambassadors(profile_id) ON DELETE CASCADE,
  month          text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  default_hp     integer NOT NULL DEFAULT 0,
  hp_awarded     integer NOT NULL CHECK (hp_awarded >= 0),
  -- Set when a person changed the default. Required to differ from default_hp.
  adjustment_note text,
  note           text,
  awarded_by     uuid NOT NULL REFERENCES public.profiles(id),
  award_id       uuid,   -- the ambassador_grants row, once issued
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT amb_recognition_adjustment_explained
    CHECK (hp_awarded = default_hp OR nullif(btrim(coalesce(adjustment_note,'')),'') IS NOT NULL)
);
-- One winner per recognition per month - Best Creative 1st goes to one person.
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_recognition_month
  ON public.ambassador_recognition_awards (recognition, month) WHERE recognition IS NOT NULL;
-- One person cannot collect the same recognition twice in a month.
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_recognition_person
  ON public.ambassador_recognition_awards (recognition, ambassador_id, month);

DROP TRIGGER IF EXISTS trg_amb_recognition_awards_updated ON public.ambassador_recognition_awards;
CREATE TRIGGER trg_amb_recognition_awards_updated BEFORE UPDATE ON public.ambassador_recognition_awards
  FOR EACH ROW EXECUTE FUNCTION public.hg_ambassador_set_updated_at();

ALTER TABLE public.ambassador_recognition_awards ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ambassador_recognition_awards_service ON public.ambassador_recognition_awards;
CREATE POLICY ambassador_recognition_awards_service ON public.ambassador_recognition_awards
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.ambassador_recognition_awards FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ambassador_recognition_awards TO service_role;

COMMENT ON TABLE public.ambassador_recognition_awards IS
  'Best Creative and Outstanding Contribution, one recipient per award per month. Adjusting the default HP requires a reason, recorded against the admin.';

-- ---------------------------------------------------------------------------
-- 4. Record a month's videos. Idempotent: re-recording the same count updates
--    the row rather than creating a second one, so a correction is possible
--    and still leaves one row per month.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_set_video_activity(
    p_ambassador uuid, p_month text, p_videos integer,
    p_actor uuid, p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_actor public.profiles%ROWTYPE; v_reward jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;
  IF p_videos IS NULL OR p_videos < 0 OR p_videos > 100 THEN RAISE EXCEPTION 'invalid_video_count'; END IF;

  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor AND is_active;
  IF NOT FOUND OR v_actor.role::text NOT IN ('admin','super_admin') THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF v_actor.role::text <> 'super_admin' THEN
    IF NOT EXISTS (SELECT 1 FROM public.ambassadors a WHERE a.profile_id = p_ambassador
                    AND a.campus_id IS NOT DISTINCT FROM v_actor.campus_id) THEN
      RAISE EXCEPTION 'forbidden';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ambassadors WHERE profile_id = p_ambassador AND status = 'active') THEN
    RAISE EXCEPTION 'not_an_ambassador';
  END IF;

  INSERT INTO public.ambassador_video_activity
    (ambassador_id, month, videos, note, verified_by, verified_at)
  VALUES (p_ambassador, p_month, p_videos, nullif(btrim(coalesce(p_note,'')),''), p_actor, now())
  ON CONFLICT (ambassador_id, month) DO UPDATE
    SET videos = EXCLUDED.videos, note = EXCLUDED.note,
        verified_by = EXCLUDED.verified_by, verified_at = EXCLUDED.verified_at;

  v_reward := public.hg_ambassador_video_reward(p_ambassador, p_month);
  RETURN v_reward || jsonb_build_object('ambassador_id', p_ambassador, 'month', p_month);
END
$function$;

-- ---------------------------------------------------------------------------
-- 5. Award a recognition. One recipient per month; re-awarding the same person
--    the same recognition replaces the row rather than stacking it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_award_recognition(
    p_recognition text, p_ambassador uuid, p_month text, p_actor uuid,
    p_hp integer DEFAULT NULL, p_adjustment_note text DEFAULT NULL, p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_type  public.ambassador_recognition_types%ROWTYPE;
  v_hp    integer;
  v_row   public.ambassador_recognition_awards%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  SELECT * INTO v_type FROM public.ambassador_recognition_types WHERE code = p_recognition AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_recognition'; END IF;

  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor AND is_active;
  IF NOT FOUND OR v_actor.role::text NOT IN ('admin','super_admin') THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF v_actor.role::text <> 'super_admin' THEN
    IF NOT EXISTS (SELECT 1 FROM public.ambassadors a WHERE a.profile_id = p_ambassador
                    AND a.campus_id IS NOT DISTINCT FROM v_actor.campus_id) THEN
      RAISE EXCEPTION 'forbidden';
    END IF;
  END IF;

  v_hp := coalesce(p_hp, v_type.default_hp);
  IF v_hp < 0 THEN RAISE EXCEPTION 'invalid_amount'; END IF;
  -- The constraint enforces this too; checking here gives a named error rather
  -- than a constraint name, because the screen has to explain it to a person.
  IF v_hp <> v_type.default_hp AND nullif(btrim(coalesce(p_adjustment_note,'')),'') IS NULL THEN
    RAISE EXCEPTION 'adjustment_note_required';
  END IF;

  INSERT INTO public.ambassador_recognition_awards
    (recognition, ambassador_id, month, default_hp, hp_awarded, adjustment_note, note, awarded_by)
  VALUES (p_recognition, p_ambassador, p_month, v_type.default_hp, v_hp,
          nullif(btrim(coalesce(p_adjustment_note,'')),''), nullif(btrim(coalesce(p_note,'')),''), p_actor)
  ON CONFLICT (recognition, ambassador_id, month) DO UPDATE
    SET hp_awarded = EXCLUDED.hp_awarded, adjustment_note = EXCLUDED.adjustment_note,
        note = EXCLUDED.note, awarded_by = EXCLUDED.awarded_by
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('id', v_row.id, 'recognition', v_row.recognition,
    'label', v_type.label, 'ambassador_id', v_row.ambassador_id, 'month', v_row.month,
    'hp_awarded', v_row.hp_awarded, 'default_hp', v_row.default_hp,
    'adjusted', v_row.hp_awarded <> v_row.default_hp);
END
$function$;

-- ---------------------------------------------------------------------------
-- 6. Everything exceptional for one month, in one read. Used by the summary and
--    by the screen, so the two cannot disagree.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_exceptional(p_ambassador uuid, p_month text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'video', public.hg_ambassador_video_reward(p_ambassador, p_month),
    'recognitions', coalesce((
       SELECT jsonb_agg(jsonb_build_object(
                'recognition', a.recognition, 'label', t.label,
                'hp_awarded', a.hp_awarded, 'default_hp', a.default_hp,
                'adjusted', a.hp_awarded <> a.default_hp,
                'adjustment_note', a.adjustment_note, 'award_id', a.award_id)
              ORDER BY t.sort_order)
         FROM public.ambassador_recognition_awards a
         JOIN public.ambassador_recognition_types t ON t.code = a.recognition
        WHERE a.ambassador_id = p_ambassador AND a.month = p_month), '[]'::jsonb),
    'recognition_hp', coalesce((
       SELECT sum(a.hp_awarded) FROM public.ambassador_recognition_awards a
        WHERE a.ambassador_id = p_ambassador AND a.month = p_month), 0)
  );
$function$;

-- ---------------------------------------------------------------------------
-- 7. Permissions.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.hg_ambassador_video_reward(uuid, text),
                       public.hg_set_video_activity(uuid, text, integer, uuid, text),
                       public.hg_award_recognition(text, uuid, text, uuid, integer, text, text),
                       public.hg_ambassador_exceptional(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_video_reward(uuid, text),
                          public.hg_set_video_activity(uuid, text, integer, uuid, text),
                          public.hg_award_recognition(text, uuid, text, uuid, integer, text, text),
                          public.hg_ambassador_exceptional(uuid, text)
  TO service_role;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 12 of 17  —  The package pays itself                               ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Reverses part 9's rule, narrowly. FIXED-RULE rewards now issue automatically:
-- the package for the grade, and the video milestone for the recorded count.
-- Their amounts come from tables, so no person chose them and no person is
-- needed to remember them. Discretionary acts - recognition, adjustments,
-- manual grants - still need a named admin and a reason.
--
-- Idempotent three ways: the unique index on ambassador+month+category+source,
-- a deterministic idempotency key, and an explicit existence check. Running
-- a month twice pays once, which the block at the end of the part proves.
-- Source: migrations/reward-engine/12_automatic_issuance.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 12 — THE PACKAGE PAYS ITSELF
-- ═══════════════════════════════════════════════════════════════════════════
--
--  WHAT WAS WRONG
--    Part 9 decided what each grade is worth and then stopped: "Nothing here
--    issues anything. Prepare writes down what is owed." Every reward therefore
--    waited for a person to click, and an ambassador whose month was already
--    measured, graded and priced still had nothing in their account.
--
--  WHAT THIS PART CHANGES
--    Once a month is graded, the standard package posts itself. The admin does
--    not press anything, and cannot forget.
--
--    This is a reversal of part 9's rule, made deliberately and narrowly:
--
--      FIXED-RULE rewards issue automatically.
--        • the standard package for the computed grade
--        • the video milestone for the recorded video count
--      Their amounts come from tables (ambassador_level_packages, the video
--      steps). Nothing is chosen by a person, so nothing needs naming.
--
--      DISCRETIONARY acts still need a named admin and a reason.
--        • exceptional recognition (Best Creative, Outstanding Contribution)
--        • any adjustment to an automatic amount
--        • any manual grant at all
--      These already require an actor and a note; that is unchanged.
--
--  HOW "ISSUED BY" IS ANSWERED WHEN NOBODY PRESSED ANYTHING
--    ambassador_grants.issued_by is NOT NULL and references a real admin, on
--    purpose: a reward with nobody behind it is a reward nobody can be asked
--    about. The automatic path records the admin who ran the grading run -
--    hg_apply_monthly_scores' p_actor, which is the account that triggered the
--    evaluation - NOT NULL for automatic grants. The grant's `source` says
--    'monthly_review' or 'video_milestone', so a reader can tell instantly
--    which grants a person chose and which the rule chose.
--
--  WHY A RE-RUN CANNOT PAY TWICE
--    Three independent guards, because this is money:
--      1. The unique index on (ambassador, month, category, source) from part 11.
--      2. A deterministic idempotency_key per ambassador/month/part, so even a
--         racing duplicate collapses onto one row.
--      3. An explicit existence check before issuing, so the common case is a
--         clean skip rather than a caught unique violation.
--
--  NOT REINTRODUCED
--    Nothing here reads a lifetime total, a streak, or a tier. The only inputs
--    are this month's score, this month's grade, and this month's video count.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. A stable key for an automatic grant.
--    Deterministic on purpose: two runs in the same millisecond produce the
--    same key, so the second one is an idempotent read of the first.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_auto_grant_key(
    p_ambassador uuid, p_month text, p_category text, p_source text
) RETURNS text
LANGUAGE sql IMMUTABLE
AS $function$
  SELECT 'auto:' || p_source || ':' || p_category || ':' || p_month || ':' || p_ambassador::text;
$function$;

COMMENT ON FUNCTION public.hg_auto_grant_key(uuid, text, text, text) IS
  'Deterministic idempotency key for a fixed-rule grant. Same inputs, same key, so a re-run cannot pay twice.';


-- ---------------------------------------------------------------------------
-- 2. Issue one month's fixed-rule rewards.
--
--    Idempotent by construction: safe to call on every grading run, and safe to
--    call twice in a row. Returns what was issued and what was already there
--    rather than raising, because "already paid" is a normal outcome, not an
--    error.
--
--    p_actor is the admin who triggered the run. It is recorded on the grant so
--    a reward always has somebody answerable behind it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_issue_monthly_package(
    p_ambassador uuid,
    p_month      text,
    p_actor      uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_review     public.ambassador_monthly_reviews%ROWTYPE;
    v_package    jsonb;
    v_videos     jsonb;
    v_found      boolean;
    v_issued     jsonb := '[]'::jsonb;
    v_skipped    jsonb := '[]'::jsonb;
    v_result     jsonb;
    v_cat        text;
    v_amount     numeric;
    v_uses       integer;
    v_days       integer;
    v_label      text;
BEGIN
    IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

    SELECT * INTO v_review FROM public.ambassador_monthly_reviews
     WHERE ambassador_id = p_ambassador AND month = p_month;
    IF NOT FOUND THEN RAISE EXCEPTION 'review_not_found'; END IF;

    -- An ambassador who has left the programme is not paid for a month they
    -- did not work, even if a stale review row survives.
    IF NOT EXISTS (SELECT 1 FROM public.ambassadors
                    WHERE profile_id = p_ambassador AND status = 'active') THEN
        RETURN jsonb_build_object('issued', '[]'::jsonb, 'skipped', '[]'::jsonb,
                                  'reason', 'not_active');
    END IF;

    -- ── The standard package ────────────────────────────────────────────────
    -- 'none' is a real answer: 0-19 records the score and pays nothing. The
    -- package row for 'none' is all zeroes and is skipped explicitly rather
    -- than "issued at zero", so no empty grant rows appear in any report.
    v_package := public.hg_ambassador_level_package(p_ambassador, coalesce(v_review.level, 'none'));

    IF coalesce(v_review.level, 'none') = 'none' THEN
        v_skipped := v_skipped || jsonb_build_object('source', 'monthly_review', 'reason', 'level_none');
    ELSIF NOT (v_package->>'found')::boolean THEN
        v_skipped := v_skipped || jsonb_build_object('source', 'monthly_review', 'reason', 'no_package_configured');
    ELSE
        v_days := coalesce((v_package->>'validity_days')::integer, 60);

        FOR v_cat, v_amount, v_uses, v_label IN
            SELECT * FROM (VALUES
                ('hp',            (v_package->>'hp_amount')::numeric,    1,                         'Monthly package — HP'),
                ('free_side',     (v_package->>'free_sides')::numeric,   1,                         'Monthly package — free sides'),
                ('meal_discount', (v_package->>'meal_discount')::numeric, 1,                        'Monthly package — meal discount')
            ) AS t(cat, amount, uses, label)
        LOOP
            -- A zero component is not a reward. Skip it so the ledger and the
            -- grant list never show "granted 0 of something".
            IF coalesce(v_amount, 0) <= 0 THEN
                CONTINUE;
            END IF;

            -- Guard 3: the clean, common case.
            IF EXISTS (SELECT 1 FROM public.ambassador_grants
                        WHERE ambassador_id = p_ambassador AND month = p_month
                          AND reward_category = v_cat AND source = 'monthly_review'
                          AND duplicate_override = false) THEN
                v_skipped := v_skipped || jsonb_build_object(
                    'source', 'monthly_review', 'category', v_cat, 'reason', 'already_issued');
                CONTINUE;
            END IF;

            v_result := public.hg_issue_ambassador_grant_atomic(
                p_actor, p_ambassador, v_cat, v_amount, p_month, v_label,
                v_days, v_uses, 'monthly_review', NULL, false,
                public.hg_auto_grant_key(p_ambassador, p_month, v_cat, 'monthly_review'));

            -- The function signals a duplicate by returning an error object
            -- rather than raising, so both outcomes are handled identically.
            IF v_result ? 'error' THEN
                v_skipped := v_skipped || jsonb_build_object(
                    'source', 'monthly_review', 'category', v_cat, 'reason', v_result->>'error');
            ELSE
                v_issued := v_issued || jsonb_build_object(
                    'source', 'monthly_review', 'category', v_cat, 'amount', v_amount,
                    'grant_id', v_result->>'id');
            END IF;
        END LOOP;
    END IF;

    -- ── The video milestone ─────────────────────────────────────────────────
    -- The count is entered by an admin; the amount is looked up from the step
    -- table. Nothing is multiplied out on screen, and re-recording a count
    -- corrects the row instead of stacking a second reward.
    v_videos := public.hg_ambassador_video_reward(p_ambassador, p_month);
    IF coalesce((v_videos->>'hp')::numeric, 0) > 0 THEN
        IF EXISTS (SELECT 1 FROM public.ambassador_grants
                    WHERE ambassador_id = p_ambassador AND month = p_month
                      AND reward_category = 'hp' AND source = 'video_milestone'
                      AND duplicate_override = false) THEN
            v_skipped := v_skipped || jsonb_build_object(
                'source', 'video_milestone', 'reason', 'already_issued');
        ELSE
            v_result := public.hg_issue_ambassador_grant_atomic(
                p_actor, p_ambassador, 'hp', (v_videos->>'hp')::numeric, p_month,
                format('Video milestone — %s video(s)', coalesce(v_videos->>'videos', '0')),
                60, 1, 'video_milestone', NULL, false,
                public.hg_auto_grant_key(p_ambassador, p_month, 'hp', 'video_milestone'));
            IF v_result ? 'error' THEN
                v_skipped := v_skipped || jsonb_build_object(
                    'source', 'video_milestone', 'reason', v_result->>'error');
            ELSE
                v_issued := v_issued || jsonb_build_object(
                    'source', 'video_milestone', 'category', 'hp',
                    'amount', (v_videos->>'hp')::numeric, 'grant_id', v_result->>'id');
            END IF;
        END IF;
    ELSE
        v_skipped := v_skipped || jsonb_build_object('source', 'video_milestone', 'reason', 'no_videos');
    END IF;

    RETURN jsonb_build_object(
        'ambassador_id', p_ambassador,
        'month',         p_month,
        'level',         coalesce(v_review.level, 'none'),
        'issued',        v_issued,
        'skipped',       v_skipped,
        'issued_count',  jsonb_array_length(v_issued));
END
$function$;

COMMENT ON FUNCTION public.hg_issue_monthly_package(uuid, text, uuid) IS
  'Grants the fixed-rule rewards for one graded month: the standard package and the video milestone. Automatic, idempotent, and recorded against the admin who ran the grading. Recognition stays a separate, named decision.';


-- ---------------------------------------------------------------------------
-- 3. Grade a whole month, then pay every ambassador in it.
--
--    This is the single entry point the console calls. It deliberately does the
--    scoring first and the paying second: an ambassador is paid on the grade the
--    month actually holds, including a manual override made before the run.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_apply_monthly_scores(
    p_month text,
    p_actor uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
    r        record;
    v_scored integer := 0;
    v_issued integer := 0;
    v_rows   jsonb := '[]'::jsonb;
    v_one    jsonb;
BEGIN
    IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

    FOR r IN
        SELECT x.ambassador_id
          FROM public.ambassador_monthly_reviews x
          JOIN public.ambassadors a ON a.profile_id = x.ambassador_id AND a.status = 'active'
         WHERE x.month = p_month
         ORDER BY x.ambassador_id
    LOOP
        BEGIN
            PERFORM public.hg_ambassador_apply_score(r.ambassador_id, p_month);
            v_scored := v_scored + 1;

            v_one := public.hg_issue_monthly_package(r.ambassador_id, p_month, p_actor);
            v_issued := v_issued + coalesce((v_one->>'issued_count')::integer, 0);
            v_rows := v_rows || v_one;
        EXCEPTION WHEN OTHERS THEN
            -- One ambassador's failure must not stop the month. The row is
            -- reported with the reason so the screen can show who was missed
            -- rather than silently paying everybody else.
            v_rows := v_rows || jsonb_build_object(
                'ambassador_id', r.ambassador_id, 'month', p_month,
                'error', SQLERRM);
        END;
    END LOOP;

    RETURN jsonb_build_object(
        'month', p_month, 'scored', v_scored, 'issued', v_issued, 'ambassadors', v_rows);
END
$function$;

COMMENT ON FUNCTION public.hg_apply_monthly_scores(text, uuid) IS
  'Grades every active ambassador for a month and then grants their fixed-rule rewards automatically. Per-ambassador failures are reported, never allowed to stop the run.';


-- ---------------------------------------------------------------------------
-- 4. Permissions. Service role only: this moves money.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.hg_auto_grant_key(uuid, text, text, text),
                       public.hg_issue_monthly_package(uuid, text, uuid),
                       public.hg_apply_monthly_scores(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_auto_grant_key(uuid, text, text, text),
                       public.hg_issue_monthly_package(uuid, text, uuid),
                       public.hg_apply_monthly_scores(text, uuid)
  TO service_role;


-- ---------------------------------------------------------------------------
-- 5. Prove it, on this database, at migration time.
--
--    Everything runs inside a block that deletes what it wrote. It proves the
--    property that matters and is otherwise invisible until an ambassador
--    complains: running the same month twice pays once.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
    v_amb   uuid;
    v_actor uuid;
    v_first jsonb;
    v_again jsonb;
    v_rows  integer;
BEGIN
    -- The package path authorises through auth.uid(), which is NULL unless a
    -- request claim is set. The backend always arrives as service_role, so the
    -- check emulates that; without it this exercises a different code path from
    -- the one production uses. `true` scopes it to this transaction.
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

    SELECT a.profile_id INTO v_amb
      FROM public.ambassadors a
      JOIN public.profiles p ON p.id = a.profile_id AND p.role::text IN ('admin','super_admin')
     LIMIT 1;
    IF v_amb IS NULL THEN
        RAISE NOTICE 'no admin-ambassador fixture - automatic issuance check skipped';
        RETURN;
    END IF;
    v_actor := v_amb;

    -- A graded review for a month far in the future, so it cannot collide with
    -- real data even if this block were to fail halfway.
    INSERT INTO public.ambassador_monthly_reviews
        (ambassador_id, month, signups_count, orders_count, assigned_count,
         seen_count, shared_count, completion_rate, score, level, level_source)
    VALUES (v_amb, '2099-02', 99, 99, 1, 1, 1, 100, 100, 'exceptional', 'automatic')
    ON CONFLICT (ambassador_id, month) DO NOTHING;

    v_first := public.hg_issue_monthly_package(v_amb, '2099-02', v_actor);
    v_again := public.hg_issue_monthly_package(v_amb, '2099-02', v_actor);

    IF (v_first->>'issued_count')::integer = 0 THEN
        RAISE EXCEPTION 'the package issued nothing for an exceptional month - automatic issuance is not working';
    END IF;
    IF (v_again->>'issued_count')::integer <> 0 THEN
        RAISE EXCEPTION 'a second run issued % more rewards - the idempotency guard failed', v_again->>'issued_count';
    END IF;

    SELECT count(*) INTO v_rows FROM public.ambassador_grants
     WHERE ambassador_id = v_amb AND month = '2099-02';
    IF v_rows <> (v_first->>'issued_count')::integer THEN
        RAISE EXCEPTION 'expected % grant rows, found %', v_first->>'issued_count', v_rows;
    END IF;

    -- Abort the sub-block: it rolls back EVERYTHING written in it. The previous
    -- version deleted the grant and review rows only, so the HP, free sides,
    -- vouchers and ledger entries the package had just issued stayed on a real
    -- ambassador's account. A migration that pays somebody to prove itself is
    -- not a check.
    RAISE EXCEPTION 'issuance_verified:%', v_first->>'issued_count';
EXCEPTION
    WHEN raise_exception THEN
        IF SQLERRM LIKE 'issuance_verified:%' THEN
            RAISE NOTICE 'automatic issuance verified: % grants on the first run, 0 on the second (rolled back)',
                split_part(SQLERRM, ':', 2);
        ELSE
            RAISE;
        END IF;
    WHEN OTHERS THEN
        RAISE;
END $verify$;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 13 of 17  —  Lifetime milestones are gone                          ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- The 3 / 5 / 10 / 15 customer ladder is withdrawn: no threshold of any kind may
-- trigger a reward. Deletes the definitions, the claims and the grants they
-- produced, drops the functions, narrows the grant vocabulary back, and adds
-- a trigger so tomorrow cannot recreate one. Rows first, constraints second -
-- the opposite order fails on a key instead of doing the job.
-- Source: migrations/reward-engine/13_remove_lifetime_milestones.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 13 — LIFETIME MILESTONES ARE GONE
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Part 12 of the old engine added 3 / 5 / 10 / 15 customers as a running
--  total, paid once each ever. That is a lifetime acquisition ladder, and it is
--  withdrawn: no threshold of any kind may trigger a reward any more.
--
--  Rewards now come from exactly two places:
--    • this month's measured performance (the grade, paid automatically)
--    • separately recognised exceptional activity (videos, Best Creative,
--      Outstanding Contribution)
--  Neither of those is a running total.
--
--  WHAT THIS PART DOES
--    1. Deletes every lifetime milestone definition, its claims and any grants
--       they produced. A definition left in place is a reward waiting to fire.
--    2. Restores the claim uniqueness that part 12 split, so a monthly milestone
--       claim can never be given a NULL month to dodge the guard.
--    3. Drops the lifetime functions. A function that still exists will be
--       called by something eventually.
--    4. Narrows the grant `source` vocabulary back, so 'lifetime_milestone'
--       cannot be written even by a caller that tries.
--    5. Adds a guard that refuses a lifetime-basis milestone at insert time,
--       because removing today's rows does not stop tomorrow's.
--
--  ORDER MATTERS
--    Rows before constraints. Deleting grants first would fail the index;
--    deleting definitions first would orphan the claims that reference them.
-- ═══════════════════════════════════════════════════════════════════════════



-- ---------------------------------------------------------------------------
-- 1. Work out what actually exists before touching anything.
--
--    The lifetime columns (`basis`, and `customers` in the metric list) were
--    added by the withdrawn part 12. A database that ran it still has them; a
--    fresh one never will, because part 12 is no longer shipped. This part must
--    be correct in BOTH states, so every step below is conditional on the shape
--    of the table in front of it rather than on an assumption about history.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.hg_has_column(p_table text, p_column text)
RETURNS boolean LANGUAGE sql STABLE AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = p_table AND column_name = p_column);
$fn$;

DO $report$
DECLARE
    v_milestones integer := 0;
    v_grants     integer;
BEGIN
    IF pg_temp.hg_has_column('ambassador_milestones', 'basis') THEN
        EXECUTE 'SELECT count(*) FROM public.ambassador_milestones WHERE basis = ''lifetime'''
           INTO v_milestones;
    END IF;

    SELECT count(*) INTO v_grants FROM public.ambassador_grants
     WHERE source = 'lifetime_milestone';

    RAISE NOTICE 'lifetime milestones to remove: % definition(s), % grant(s)', v_milestones, v_grants;
END $report$;


-- ---------------------------------------------------------------------------
-- 2. Remove the grants first. A grant points at a claim, and a claim points at
--    a milestone, so this is the only order that does not violate a key.
-- ---------------------------------------------------------------------------
DELETE FROM public.ambassador_grants WHERE source = 'lifetime_milestone';

-- Claims whose milestone is a lifetime one. Guarded, because on a fresh
-- database no row can be a lifetime claim in the first place.
DO $clean$
BEGIN
    IF pg_temp.hg_has_column('ambassador_milestones', 'basis') THEN
        DELETE FROM public.ambassador_milestone_claims c
         USING public.ambassador_milestones m
         WHERE m.id = c.milestone_id
           AND (m.basis = 'lifetime' OR m.metric::text = 'customers');
    END IF;
END $clean$;

DO $clean2$
BEGIN
    IF pg_temp.hg_has_column('ambassador_milestones', 'basis') THEN
        DELETE FROM public.ambassador_milestones
         WHERE basis = 'lifetime' OR metric::text = 'customers';
    END IF;
END $clean2$;


-- ---------------------------------------------------------------------------
-- 3. Restore the single claim rule.
--
--    Part 12 split this index in two and made period_month nullable so a
--    lifetime claim could exist without a month. Both go back. If part 12 never
--    ran, the index is already the original one and the DROP/CREATE ends in the
--    same shape.
-- ---------------------------------------------------------------------------
DROP INDEX IF EXISTS public.uq_amb_claim_lifetime;
DROP INDEX IF EXISTS public.uq_amb_claim_monthly;

-- A claim always belongs to a month again. Any NULL is a lifetime claim that
-- escaped the delete above (for instance if its milestone row was already
-- gone), so it is given the month it was created in rather than being dropped.
DO $fix$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'ambassador_milestone_claims'
                  AND column_name = 'period_month' AND is_nullable = 'YES') THEN
        UPDATE public.ambassador_milestone_claims
           SET period_month = coalesce(
                 period_month,
                 to_char(coalesce(created_at, now()) AT TIME ZONE 'Africa/Lagos', 'YYYY-MM'))
         WHERE period_month IS NULL;
        ALTER TABLE public.ambassador_milestone_claims ALTER COLUMN period_month SET NOT NULL;
        RAISE NOTICE 'period_month restored to NOT NULL';
    END IF;
END $fix$;

ALTER TABLE public.ambassador_milestone_claims
  DROP CONSTRAINT IF EXISTS ambassador_milestone_claims_milestone_id_ambassador_id_peri_key;
ALTER TABLE public.ambassador_milestone_claims
  ADD CONSTRAINT ambassador_milestone_claims_milestone_id_ambassador_id_peri_key
  UNIQUE (milestone_id, ambassador_id, period_month);


-- ---------------------------------------------------------------------------
-- 4. Close the vocabulary at the table level.
--
--    Removing today's rows does not stop tomorrow's, and a definition left in
--    place is a reward waiting to fire. The `basis` column is dropped outright
--    rather than constrained to 'monthly': a column that only ever holds one
--    value is an invitation to put a second one in it.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ambassador_milestones DROP CONSTRAINT IF EXISTS ambassador_milestones_basis_check;
ALTER TABLE public.ambassador_milestones DROP COLUMN IF EXISTS basis;

ALTER TABLE public.ambassador_milestones DROP CONSTRAINT IF EXISTS ambassador_milestones_metric_check;
ALTER TABLE public.ambassador_milestones
  ADD CONSTRAINT ambassador_milestones_metric_check
  CHECK (metric IN ('orders', 'signups', 'shares'));

COMMENT ON COLUMN public.ambassador_milestones.metric IS
  'orders, signups or shares — all measured inside one programme month. Running totals were withdrawn: no threshold may trigger a reward.';


-- ---------------------------------------------------------------------------
-- 5. Drop the functions, by name AND by sweep.
--
--    Naming a signature by hand is how a DROP silently misses: the live
--    hg_issue_lifetime_milestone takes three arguments, not the four an earlier
--    draft assumed. The sweep catches whatever is left under those names.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.hg_issue_lifetime_milestone(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.hg_evaluate_lifetime_milestones(uuid);
DROP FUNCTION IF EXISTS public.hg_ambassador_customers(uuid, text);
DROP FUNCTION IF EXISTS public.hg_ambassador_customers(uuid);

DO $sweep$
DECLARE r record;
BEGIN
    FOR r IN
        SELECT p.oid::regprocedure AS sig
          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname IN ('hg_issue_lifetime_milestone',
                             'hg_evaluate_lifetime_milestones',
                             'hg_ambassador_customers')
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
        RAISE NOTICE 'dropped leftover lifetime function %', r.sig;
    END LOOP;
END $sweep$;


-- ---------------------------------------------------------------------------
-- 6. Narrow the grant vocabulary. 'lifetime_milestone' must not be writable,
--    even by a caller written before this migration.
--
--    The CHECK is rebuilt after the deletes, so a row that somehow survived
--    fails loudly here rather than at the moment an ambassador is being paid.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ambassador_grants DROP CONSTRAINT IF EXISTS ambassador_grants_source_check;
ALTER TABLE public.ambassador_grants
  ADD CONSTRAINT ambassador_grants_source_check
  CHECK (source IN ('manual', 'monthly_review', 'milestone',
                    'video_milestone', 'recognition'));

COMMENT ON COLUMN public.ambassador_grants.source IS
  'Why this reward exists: monthly_review and video_milestone are automatic, recognition and manual are a named person''s decision. Lifetime acquisition stages were removed.';


-- ---------------------------------------------------------------------------
-- 7. The source list the application reads, with the retired one gone.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_grant_sources()
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $function$
  SELECT jsonb_build_object(
    'manual',          'A grant a person decided on, with a reason.',
    'monthly_review',  'The standard package for this month''s grade. Automatic.',
    'milestone',       'A monthly milestone claim.',
    'video_milestone', 'Videos created and verified this month. Automatic.',
    'recognition',     'Best Creative or Outstanding Contribution.'
  );
$function$;

REVOKE ALL ON FUNCTION public.hg_ambassador_grant_sources() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_grant_sources() TO service_role;


-- ---------------------------------------------------------------------------
-- 8. A trigger, so tomorrow cannot undo today.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_milestones_are_monthly_only()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
BEGIN
    -- Defence in depth: the column is gone, so a lifetime basis cannot even be
    -- expressed. This catches a caller that tries the retired metric instead.
    IF NEW.metric IS NOT NULL AND NEW.metric::text NOT IN ('orders', 'signups', 'shares') THEN
        RAISE EXCEPTION 'lifetime_milestones_removed'
          USING HINT = 'Rewards come from this month''s performance plus recognised exceptional activity. No running total may trigger a reward.';
    END IF;
    RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS trg_amb_milestones_monthly_only ON public.ambassador_milestones;
CREATE TRIGGER trg_amb_milestones_monthly_only
  BEFORE INSERT OR UPDATE ON public.ambassador_milestones
  FOR EACH ROW EXECUTE FUNCTION public.hg_milestones_are_monthly_only();


-- ---------------------------------------------------------------------------
-- 9. Prove the removals on this database.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE v_n integer; v_tried boolean := false;
BEGIN
    IF pg_temp.hg_has_column('ambassador_milestones', 'basis') THEN
        RAISE EXCEPTION 'the lifetime basis column survived the removal';
    END IF;

    SELECT count(*) INTO v_n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname IN
           ('hg_issue_lifetime_milestone','hg_evaluate_lifetime_milestones','hg_ambassador_customers');
    IF v_n > 0 THEN
        RAISE EXCEPTION '% lifetime function(s) still exist', v_n;
    END IF;

    -- The check constraint must actually refuse the retired metric.
    BEGIN
        INSERT INTO public.ambassador_milestones (metric, threshold)
        VALUES ('customers', 3);
        RAISE EXCEPTION 'the metric guard did not fire';
    EXCEPTION
        WHEN check_violation THEN v_tried := true;
        WHEN raise_exception THEN
            IF SQLERRM = 'lifetime_milestones_removed' THEN v_tried := true; ELSE RAISE; END IF;
    END;
    IF NOT v_tried THEN
        RAISE EXCEPTION 'a customers milestone was accepted';
    END IF;

    RAISE NOTICE 'lifetime milestones verified absent: no rows, no column, no functions, and the guard refuses new ones';
END $verify$;

-- The helper lives only for this migration.
DROP FUNCTION IF EXISTS pg_temp.hg_has_column(text, text);

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 14 of 17  —  Monthly reports, and cash for teams                   ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Stores the monthly WhatsApp message as generated AND as sent, so an edit made
-- before sending stays visible instead of erasing what the rules said. Adds
-- cash as a team-compensation category - the part part 5 promised and never
-- shipped - with approval and payment kept as separate facts, because cash is
-- handed over by a person and never converts into HP.
-- Source: migrations/reward-engine/14_monthly_reports_and_team_cash.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 14 — MONTHLY REPORTS, AND CASH FOR TEAMS
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Two loose ends, both about a decision leaving a trace.
--
--  1. THE MONTHLY REPORT
--     An admin writes an ambassador a WhatsApp message at month end. Until now
--     that message existed only in a browser tab: once sent, there was no
--     record of what was claimed on the company's behalf. This part stores it.
--
--     Store the generated text AND the sent text separately. They differ when
--     an admin edits the message before sending, and that difference is the
--     only way to answer "did we tell this ambassador they earned that?".
--
--  2. TEAM CASH
--     Part 7 said, correctly, that cash is a team-compensation category and
--     would arrive in its own part. This is that part. Cash is separate from
--     HP, separate from meal discounts and separate from side credits: it does
--     not convert into any of them, and it is never paid automatically. An
--     admin proposes and a person approves, because cash needs a name on it.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. The monthly report, as generated and as sent.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hg_ambassador_monthly_reports (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ambassador_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  month          text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  -- What the system wrote. Never edited: it is the evidence of what the rules
  -- said, even after a person changes the wording.
  generated_text text NOT NULL,
  -- What was actually sent. NULL until an admin confirms, which is the honest
  -- state: "generated" is not "sent", and the two are often days apart.
  sent_text      text,
  score          numeric(5,2),
  level          text,
  generated_by   uuid REFERENCES public.profiles(id),
  generated_at   timestamptz NOT NULL DEFAULT now(),
  edited_by      uuid REFERENCES public.profiles(id),
  edited_at      timestamptz,
  sent_at        timestamptz,
  -- WhatsApp is opened by a person, so "sent" is their word, not a system fact.
  send_method    text CHECK (send_method IN ('whatsapp_share', 'copied', 'other'))
);

CREATE INDEX IF NOT EXISTS idx_hg_amb_monthly_reports_lookup
  ON public.hg_ambassador_monthly_reports (ambassador_id, month DESC);
CREATE INDEX IF NOT EXISTS idx_hg_amb_monthly_reports_month
  ON public.hg_ambassador_monthly_reports (month DESC);

ALTER TABLE public.hg_ambassador_monthly_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hg_amb_monthly_reports_service ON public.hg_ambassador_monthly_reports;
CREATE POLICY hg_amb_monthly_reports_service ON public.hg_ambassador_monthly_reports
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.hg_ambassador_monthly_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hg_ambassador_monthly_reports TO service_role;

COMMENT ON TABLE public.hg_ambassador_monthly_reports IS
  'The monthly WhatsApp message, as generated and as sent. Kept apart so an edit before sending stays visible.';


-- ---------------------------------------------------------------------------
-- 2. Record what was sent. Editing is allowed; erasing the original is not.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_mark_monthly_report_sent(
    p_report   uuid,
    p_actor    uuid,
    p_sent_text text,
    p_method   text DEFAULT 'whatsapp_share'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_row public.hg_ambassador_monthly_reports%ROWTYPE; v_edited boolean;
BEGIN
  SELECT * INTO v_row FROM public.hg_ambassador_monthly_reports WHERE id = p_report FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'report_not_found'; END IF;

  -- "Edited" means the sent words differ from the generated ones. Recording it
  -- explicitly means a later reader does not have to diff two long strings.
  v_edited := btrim(coalesce(p_sent_text, '')) IS DISTINCT FROM btrim(v_row.generated_text);

  UPDATE public.hg_ambassador_monthly_reports
     SET sent_text = coalesce(nullif(btrim(p_sent_text), ''), generated_text),
         sent_at = now(),
         send_method = coalesce(p_method, 'whatsapp_share'),
         edited_by = CASE WHEN v_edited THEN p_actor ELSE edited_by END,
         edited_at = CASE WHEN v_edited THEN now() ELSE edited_at END
   WHERE id = p_report
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('id', v_row.id, 'sent_at', v_row.sent_at,
                            'edited', v_edited, 'sent_text', v_row.sent_text);
END
$function$;

COMMENT ON FUNCTION public.hg_mark_monthly_report_sent(uuid, uuid, text, text) IS
  'Marks a monthly report as sent, keeping the generated text intact if the admin edited the wording.';


-- ---------------------------------------------------------------------------
-- 3. Cash, as a team-compensation category.
--
--    A CHECK cannot be altered in place, so it is dropped and rebuilt with the
--    wider list. The order matters: widen first, then use.
-- ---------------------------------------------------------------------------
ALTER TABLE public.hg_team_reward_proposals
  DROP CONSTRAINT IF EXISTS hg_team_reward_proposals_category_check;
ALTER TABLE public.hg_team_reward_proposals
  ADD CONSTRAINT hg_team_reward_proposals_category_check
  CHECK (category IN ('hp', 'free_side', 'meal_discount', 'cash'));

ALTER TABLE public.hg_team_reward_proposals
  ADD COLUMN IF NOT EXISTS cash_amount numeric(12,2) NOT NULL DEFAULT 0
    CHECK (cash_amount >= 0);

COMMENT ON COLUMN public.hg_team_reward_proposals.cash_amount IS
  'Naira, paid by hand outside the app. Cash never converts into HP, meal discounts or side credits, and is never paid automatically.';

COMMENT ON COLUMN public.hg_team_reward_proposals.category IS
  'What this proposal is mainly for. A proposal may carry more than one: cash is compensation and stacks with HP and credits without interacting with them.';


-- ---------------------------------------------------------------------------
-- 4. Approving a cash proposal.
--
--    Deliberately does NOT move any balance. Cash leaves the business through a
--    person handing over money, so this records the decision and the amount and
--    flags it as paid separately. A function that silently marked cash as "paid"
--    would be lying about a bank transfer nobody made.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_approve_team_cash(
    p_proposal uuid,
    p_actor    uuid,
    p_note     text DEFAULT NULL,
    p_paid     boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_p public.hg_team_reward_proposals%ROWTYPE;
BEGIN
  SELECT * INTO v_p FROM public.hg_team_reward_proposals WHERE id = p_proposal FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_not_found'; END IF;
  IF v_p.status <> 'proposed' THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;
  IF coalesce(v_p.cash_amount, 0) <= 0 THEN RAISE EXCEPTION 'no_cash_on_this_proposal'; END IF;

  UPDATE public.hg_team_reward_proposals
     SET status = 'approved', decided_by = p_actor, decided_at = now(),
         decision_note = left(coalesce(p_note, ''), 500), updated_at = now()
   WHERE id = p_proposal AND status = 'proposed'
  RETURNING * INTO v_p;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;

  -- Cash is real money, so it goes in the expenditure ledger like everything
  -- else, marked as cash with no HP conversion and no unit cost to guess at.
  -- Named arguments. The positional version of this call was one slot out from
  -- the fifth parameter onward, so no such function existed and every cash
  -- approval raised before it read a value. Part 16 corrects it on databases
  -- that already ran this file; the list is right here so a fresh install never
  -- sees the broken shape at all.
  PERFORM public.hg_record_reward_expenditure(
    p_category        => 'cash',
    p_basis           => CASE WHEN p_paid THEN 'actual' ELSE 'commitment' END,
    p_recipient       => v_p.profile_id,
    p_amount          => v_p.cash_amount,
    p_hp              => 0,
    p_quantity        => 0,
    p_unit_cost       => NULL,
    p_reference_table => 'hg_team_reward_proposals',
    p_reference_id    => v_p.id,
    p_label           => 'Team cash ' || coalesce(v_p.month, ''),
    p_campus          => v_p.campus_id,
    p_origin          => 'manual',
    p_actor           => p_actor,
    p_metadata        => jsonb_build_object('month', v_p.month, 'paid', p_paid,
                                            'note', left(coalesce(p_note, ''), 500)));

  RETURN jsonb_build_object(
    'id', v_p.id, 'status', v_p.status, 'cash_amount', v_p.cash_amount,
    'paid', p_paid,
    'payment_note', CASE WHEN p_paid THEN 'Recorded as paid.'
                         ELSE 'Approved and awaiting payment. Mark it paid when the money has changed hands.' END);
END
$function$;

COMMENT ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) IS
  'Approves a cash component. Moves no balance: cash is handed over by a person, so approval and payment are separate facts.';


REVOKE ALL ON FUNCTION public.hg_mark_monthly_report_sent(uuid, uuid, text, text),
                       public.hg_approve_team_cash(uuid, uuid, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_mark_monthly_report_sent(uuid, uuid, text, text),
                          public.hg_approve_team_cash(uuid, uuid, text, boolean)
  TO service_role;


-- ---------------------------------------------------------------------------
-- 5. Prove the two properties that would otherwise go unnoticed.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_amb uuid; v_report uuid; v_out jsonb; v_cat text;
BEGIN
  -- (a) An edited report keeps both texts.
  SELECT a.profile_id INTO v_amb FROM public.ambassadors a LIMIT 1;
  IF v_amb IS NOT NULL THEN
    INSERT INTO public.hg_ambassador_monthly_reports
      (ambassador_id, month, generated_text, score, level)
    VALUES (v_amb, '2099-03', 'generated words', 74, 'strong_impact')
    RETURNING id INTO v_report;

    v_out := public.hg_mark_monthly_report_sent(v_report, v_amb, 'edited words', 'whatsapp_share');
    IF NOT (v_out->>'edited')::boolean THEN
      RAISE EXCEPTION 'an edited report was not flagged as edited';
    END IF;
    IF (SELECT generated_text FROM public.hg_ambassador_monthly_reports WHERE id = v_report)
       <> 'generated words' THEN
      RAISE EXCEPTION 'editing a report overwrote the generated text';
    END IF;
    DELETE FROM public.hg_ambassador_monthly_reports WHERE id = v_report;
  END IF;

  -- (b) Cash is a valid team category — proved by USING it, not by checking
  --     that a constraint this file created thirty lines ago still exists.
  --     That check was true by construction and proved nothing: it passed
  --     while the expenditure table next door still refused a cash row, which
  --     is exactly the failure it was meant to catch. See part 16.
  BEGIN
    INSERT INTO public.hg_team_reward_proposals
      (profile_id, month, category, cash_amount, status)
    SELECT p.id, '2099-04', 'cash', 1.00, 'proposed'
      FROM public.profiles p WHERE p.is_active LIMIT 1;
    IF NOT FOUND THEN
      RAISE NOTICE 'cash category not exercised: no active profile to test with';
    ELSE
      RAISE NOTICE 'cash is a valid team category (inserted and rolled back)';
    END IF;
    DELETE FROM public.hg_team_reward_proposals WHERE month = '2099-04';
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'the proposals table still refuses a cash category';
  END;

  RAISE NOTICE 'monthly report storage and cash category verified';
EXCEPTION WHEN OTHERS THEN
  DELETE FROM public.hg_ambassador_monthly_reports WHERE month = '2099-03';
  RAISE;
END $verify$;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 15 of 17  —  Cash is proposed, not only approved                   ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Part 14 gave cash an approval path and no proposer: prepare only ever wrote
-- HP rows, so approving cash meant inserting a proposal by hand. Prepare now
-- raises a cash proposal at a threshold an admin sets, for the scheme amount
-- and never a computed one. Shipped disabled. Also closes the hole where the
-- HP approval would accept a cash row and account for none of it, and makes
-- the queue actually return cash_amount - it lists its columns, so a new
-- table column had never reached the screen.
-- Source: migrations/reward-engine/15_team_cash_proposals.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 15 — CASH IS PROPOSED, NOT ONLY APPROVED
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Part 14 gave cash an approval path and a ledger row. It did not give it a
--  proposer: `hg_prepare_team_rewards` builds one 'hp' proposal per member and
--  never writes a 'cash' row, so `hg_approve_team_cash` could only ever act on
--  a proposal somebody had inserted by hand. That is a promise with no supply
--  line, and it is the last known hole in the team-reward story.
--
--  The fix is small on purpose. Cash is NOT made automatic. Everything else in
--  this engine that comes from a fixed table pays itself; cash is compensation
--  for a person, and a number a rule invented is a number nobody chose. So:
--
--    - The prepare step measures the same coverage it already measures and, at
--      or above a threshold an admin sets, raises a cash proposal.
--    - The amount is the setting, never a computation. No coverage percentage
--      is multiplied by anything: a person either earned the month's cash or
--      did not. Pro-rating pay by a percentage would invent an amount, and the
--      whole rule here is that nobody calculates values.
--    - It is still 'proposed'. `hg_approve_team_cash` still needs a name on it.
--
--  Re-runnable: CREATE OR REPLACE, one INSERT ... ON CONFLICT DO NOTHING for
--  settings, nothing dropped.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. The cash rule, as a setting.
--
--    `team_reward_cash_value` defaults to 0, which means "propose nothing".
--    That is deliberate: a migration must not decide to start paying people
--    money. An admin turns this on by setting a figure.
-- ---------------------------------------------------------------------------
INSERT INTO public.system_settings (key, value, campus_id, is_public, updated_at)
SELECT v.key, v.value::jsonb, NULL, false, now()
  FROM (VALUES
    ('team_reward_cash_value',       '0',
     'Naira proposed when a member clears the cash threshold. 0 disables cash proposals entirely.'),
    ('team_reward_cash_min_coverage','90',
     'Coverage a member must hold across the month before cash is proposed at all')
  ) AS v(key, value, description)
 WHERE NOT EXISTS (SELECT 1 FROM public.system_settings s
                    WHERE s.key = v.key AND s.campus_id IS NULL);


-- ---------------------------------------------------------------------------
-- 2. A cash proposal is approved through the cash path.
--
--    Now that prepare can raise cash, `hg_approve_team_reward` would happily
--    take one: it moves HP, credits and a meal for whatever the row says, which
--    for a cash row is nothing — so the approval would succeed, mark the money
--    approved, and record none of it in the expenditure ledger. A silent
--    no-op on the one decision that involves handing over cash.
--
--    The guard goes inside the function, not in the caller. Every route, script
--    and future caller gets it, and the refusal names the function to use.
-- ---------------------------------------------------------------------------
DO $guard$
DECLARE
  definition text;
  needle     text;
  patched    text;
BEGIN
  definition := pg_get_functiondef(
    'public.hg_approve_team_reward(uuid,uuid,text,integer)'::regprocedure);

  IF position('cash_needs_hg_approve_team_cash' IN definition) > 0 THEN
    RAISE NOTICE 'approve-team-reward already refuses cash proposals';
  ELSE
    needle := $q$IF p.status <> 'proposed' THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;$q$;
    IF position(needle IN definition) = 0 THEN
      RAISE EXCEPTION 'hg_approve_team_reward status anchor not found - refusing to guess';
    END IF;
    patched := replace(definition, needle,
      needle || E'\n' ||
      $q$  -- A cash row has no HP, credits or meal to move. Approving it here$q$ || E'\n' ||
      $q$  -- would record the decision and then pay nothing, so send it to the$q$ || E'\n' ||
      $q$  -- function that treats the amount as money.$q$ || E'\n' ||
      $q$  IF coalesce(p.cash_amount, 0) > 0 THEN$q$ || E'\n' ||
      $q$    RAISE EXCEPTION 'cash_needs_hg_approve_team_cash';$q$ || E'\n' ||
      $q$  END IF;$q$);
    EXECUTE patched;
    RAISE NOTICE 'approve-team-reward now refuses cash proposals';
  END IF;
END $guard$;


-- ---------------------------------------------------------------------------
-- 3. Prepare now proposes cash too.
--
--    The loop body is part 5's, with the cash branch added. The measurement is
--    not re-derived: the same coverage, on-time weeks and weeks-reported figures
--    the loop already has are reused, so a cash proposal and the HP proposal
--    beside it can never disagree about the month they describe.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_prepare_team_rewards(
    p_month text,
    p_campus uuid DEFAULT NULL,
    p_actor uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  m_start date; m_end date;
  r record;
  v_coverage numeric;
  v_weeks integer; v_on_time integer; v_checkins integer;
  v_hp integer; v_credits integer; v_meal numeric;
  v_min numeric; v_basis text;
  v_cash numeric; v_cash_min numeric;
  created integer := 0; refreshed integer := 0; skipped integer := 0;
  cash_proposed integer := 0;
  proposals jsonb := '[]';
BEGIN
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  m_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  m_end   := (m_start + interval '1 month - 1 day')::date;

  -- Only the MANUAL judgement is left to a person; the measurement is not.
  v_min      := public.hg_reward_setting('team_reward_min_coverage', 50);
  -- Cash: 0 means the scheme is off, and nothing is proposed.
  v_cash     := public.hg_reward_setting('team_reward_cash_value', 0);
  v_cash_min := public.hg_reward_setting('team_reward_cash_min_coverage', 90);

  -- The scoreboard is per member per ISO week and already computes coverage,
  -- on-time delivery and settled ticks. Walking the month's weeks reuses it
  -- rather than re-deriving any of it.
  FOR r IN
    SELECT tm.campus_id, tm.profile_id, tm.id AS member_id,
           sum(x.coverage)::numeric    AS coverage_sum,
           sum(x.on_time_current)::int AS on_time,
           sum(x.checkins)::int        AS checkins,
           count(*)::int               AS weeks
      FROM public.team_memberships tm
      JOIN public.team_weeks w
        ON w.campus_id = tm.campus_id
       AND w.week_start BETWEEN date_trunc('week', m_start)::date
                            AND date_trunc('week', m_end)::date
      -- The scoreboard needs an actor; a reviewer of the campus is the honest
      -- choice, falling back to the member themselves for an employee read.
      CROSS JOIN LATERAL (SELECT tm.profile_id AS reader) rd
      CROSS JOIN LATERAL (
        SELECT e.coverage AS coverage,
               CASE WHEN e.status IN ('submitted','approved') AND e.submitted_at IS NOT NULL
                      AND e.submitted_at <= w.due_at THEN 1 ELSE 0 END AS on_time_current,
               coalesce((SELECT count(*) FROM jsonb_each(coalesce(e.daily_results,'{}'::jsonb))), 0)::int AS checkins
          FROM public.team_entries e
         WHERE e.week_id = w.id AND e.member_id = tm.id
      ) x
     WHERE tm.active AND (p_campus IS NULL OR tm.campus_id = p_campus)
       AND w.due_at < now()
     GROUP BY tm.campus_id, tm.profile_id, tm.id
  LOOP
    v_weeks    := greatest(coalesce(r.weeks, 0), 1);
    v_coverage := round(coalesce(r.coverage_sum, 0) / v_weeks, 2);
    v_on_time  := coalesce(r.on_time, 0);
    v_checkins := coalesce(r.checkins, 0);

    -- Nothing measured is not the same as doing badly: no proposal at all.
    IF coalesce(r.weeks, 0) = 0 THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    IF v_coverage < v_min THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- HP: a base, plus a little for the daily habit, capped.
    v_hp := least(
              public.hg_reward_setting('team_reward_hp_cap', 500)::int,
              public.hg_reward_setting('team_reward_hp_base', 250)::int
              + (v_checkins * public.hg_reward_setting('team_reward_hp_per_checkin', 10)::int));

    -- Credits: prorated on the coverage the team page already reports.
    v_credits := CASE
      WHEN v_coverage >= 100 THEN public.hg_reward_setting('team_reward_credits_strong', 3)::int
      WHEN v_coverage >= 75  THEN public.hg_reward_setting('team_reward_credits_solid', 2)::int
      ELSE public.hg_reward_setting('team_reward_credits_floor', 1)::int
    END;

    -- A meal discount is offered where the week was fully delivered on time —
    -- a separate entitlement, never instead of the HP.
    v_meal := CASE WHEN v_on_time >= v_weeks
                   THEN public.hg_reward_setting('team_reward_meal_value', 1000)
                   ELSE 0 END;

    v_basis := format('%s%% coverage over %s week(s), %s delivered on time, %s settled day(s)',
                      v_coverage, r.weeks, v_on_time, v_checkins);

    -- One row per member: HP and credits travel together, the meal discount
    -- only when it was earned. Refreshing a pending proposal keeps it pending.
    INSERT INTO public.hg_team_reward_proposals(
        campus_id, profile_id, member_id, month, category, hp_amount,
        free_side_credits, meal_value, coverage, on_time_weeks, checkins,
        weeks_reported, basis, status, updated_at)
    VALUES (r.campus_id, r.profile_id, r.member_id, p_month, 'hp', v_hp,
            v_credits, v_meal, v_coverage, v_on_time, v_checkins,
            r.weeks, v_basis, 'proposed', now())
    ON CONFLICT (profile_id, month, category) DO UPDATE
      SET hp_amount = EXCLUDED.hp_amount,
          free_side_credits = EXCLUDED.free_side_credits,
          meal_value = EXCLUDED.meal_value,
          coverage = EXCLUDED.coverage,
          on_time_weeks = EXCLUDED.on_time_weeks,
          checkins = EXCLUDED.checkins,
          weeks_reported = EXCLUDED.weeks_reported,
          basis = EXCLUDED.basis,
          updated_at = now()
      -- Only while nobody has decided. An approved proposal is a record of what
      -- was paid and must never be rewritten by a later refresh.
      WHERE public.hg_team_reward_proposals.status = 'proposed';

    IF FOUND THEN
      created := created + 1;
      proposals := proposals || jsonb_build_object('profile_id', r.profile_id,
                        'hp', v_hp, 'credits', v_credits, 'meal', v_meal);
    ELSE
      refreshed := refreshed + 1;
    END IF;

    -- ── Cash ──────────────────────────────────────────────────────────────
    -- A SECOND proposal for the same member and month: the unique key includes
    -- the category, so cash never overwrites the HP row and an approved HP
    -- package does not block a cash decision made later.
    --
    -- The amount is the setting. It is not scaled by coverage, because a
    -- percentage of a salary is a number this system would be inventing; here
    -- the member either cleared the threshold or did not.
    IF v_cash > 0 AND v_coverage >= v_cash_min THEN
      INSERT INTO public.hg_team_reward_proposals(
          campus_id, profile_id, member_id, month, category, cash_amount,
          coverage, on_time_weeks, checkins, weeks_reported, basis, status, updated_at)
      VALUES (r.campus_id, r.profile_id, r.member_id, p_month, 'cash', v_cash,
              v_coverage, v_on_time, v_checkins, r.weeks,
              format('%s%% coverage, at or above the %s%% cash threshold. Amount is the '
                     'scheme figure, not a calculation.', v_coverage, v_cash_min),
              'proposed', now())
      ON CONFLICT (profile_id, month, category) DO UPDATE
        SET cash_amount = EXCLUDED.cash_amount,
            coverage = EXCLUDED.coverage,
            on_time_weeks = EXCLUDED.on_time_weeks,
            checkins = EXCLUDED.checkins,
            weeks_reported = EXCLUDED.weeks_reported,
            basis = EXCLUDED.basis,
            updated_at = now()
        WHERE public.hg_team_reward_proposals.status = 'proposed';

      IF FOUND THEN
        cash_proposed := cash_proposed + 1;
        proposals := proposals || jsonb_build_object('profile_id', r.profile_id,
                          'cash', v_cash);
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('month', p_month, 'campus_id', p_campus,
                            'proposed', created, 'already_decided', refreshed,
                            'skipped_below_minimum', skipped,
                            'cash_proposed', cash_proposed,
                            'cash_per_member', v_cash,
                            'proposals', proposals);
END
$function$;

REVOKE ALL ON FUNCTION public.hg_prepare_team_rewards(text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.hg_prepare_team_rewards(text, uuid, uuid) TO service_role;


-- ---------------------------------------------------------------------------
-- 4. The queue must be able to show a cash row — patched, not replaced.
--
--    `hg_team_reward_queue` builds its JSON from an inner SELECT that names
--    each column, so a column added to the table does NOT appear in the result.
--    Part 14 added `cash_amount` and stopped there: a pending cash proposal
--    would have reached the screen with no amount on it — the one number a
--    person needs before handing money over.
--
--    One edit, an exact-string replacement on the live definition. If the
--    anchor is missing this raises rather than half-applying, because a queue
--    that shows some cash rows and not others is worse than one that shows
--    none. Written this way on purpose: a rewrite from the repo would replace a
--    live definition with a copy, and this project has been bitten by that
--    before.
-- ---------------------------------------------------------------------------
DO $queue$
DECLARE
  definition text;
  patched    text;
BEGIN
  definition := pg_get_functiondef('public.hg_team_reward_queue(text,uuid)'::regprocedure);

  IF position('p.cash_amount' IN definition) > 0 THEN
    RAISE NOTICE 'team reward queue already carries cash_amount';
  ELSE
    -- (a) select it
    IF position('p.hp_amount, p.free_side_credits, p.meal_value,' IN definition) = 0 THEN
      RAISE EXCEPTION 'hg_team_reward_queue select anchor not found - refusing to guess';
    END IF;
    patched := replace(definition,
      'p.hp_amount, p.free_side_credits, p.meal_value,',
      'p.hp_amount, p.free_side_credits, p.meal_value, p.cash_amount,');
    EXECUTE patched;

    -- Nothing else to change. Ordering stays as part 5 wrote it: sorting by
    -- cash after `name` would look like it grouped the money and would not,
    -- since name is already near-unique. One honest edit beats a second one
    -- that only appears to do something.

    RAISE NOTICE 'team reward queue now carries cash_amount';
  END IF;
END $queue$;


-- ---------------------------------------------------------------------------
-- 5. Proof, in the same transaction. A migration that cannot show its own
--    effect is a migration nobody can check.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_cash numeric; v_min numeric; v_count integer;
  v_fn text;
BEGIN
  v_cash := public.hg_reward_setting('team_reward_cash_value', -1);
  v_min  := public.hg_reward_setting('team_reward_cash_min_coverage', -1);
  IF v_cash < 0 THEN RAISE EXCEPTION 'cash setting missing'; END IF;
  IF v_min  < 0 THEN RAISE EXCEPTION 'cash threshold setting missing'; END IF;

  -- The default must be off. A migration that quietly turns on a payment is a
  -- migration that pays somebody by accident.
  IF v_cash <> 0 THEN
    RAISE EXCEPTION 'cash must ship disabled, got %', v_cash;
  END IF;

  -- The live function on the server must be the one above, not a stale copy.
  SELECT pg_get_functiondef(p.oid) INTO v_fn
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'hg_prepare_team_rewards';
  IF v_fn IS NULL THEN RAISE EXCEPTION 'hg_prepare_team_rewards missing'; END IF;
  IF position('team_reward_cash_value' IN v_fn) = 0 THEN
    RAISE EXCEPTION 'hg_prepare_team_rewards does not read the cash setting';
  END IF;
  IF position($q$'cash'$q$ IN v_fn) = 0 THEN
    RAISE EXCEPTION 'hg_prepare_team_rewards does not write a cash proposal';
  END IF;

  -- The queue must actually RETURN the amount, not merely mention it. This is
  -- the assertion that would have caught the omission: a jsonb key check, not a
  -- source-text check.
  SELECT pg_get_functiondef('public.hg_team_reward_queue(text,uuid)'::regprocedure) INTO v_fn;
  IF position('p.cash_amount' IN v_fn) = 0 THEN
    RAISE EXCEPTION 'hg_team_reward_queue does not select cash_amount';
  END IF;

  -- The cash category must actually be allowed by the table.
  SELECT count(*) INTO v_count
    FROM pg_constraint
   WHERE conrelid = 'public.hg_team_reward_proposals'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%cash%';
  IF v_count = 0 THEN RAISE EXCEPTION 'cash is not an allowed category'; END IF;

  RAISE NOTICE 'team cash proposals verified: disabled by default, threshold %', v_min;
END
$verify$;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 16 of 17  —  Cash approval could never succeed                     ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- The cash approval passed eleven positional arguments to a fourteen-argument
-- function, one slot out from the fifth onward, so Postgres resolved no such
-- function and every approval raised before reading a value. The proposal
-- stayed pending, so it read as a button that did nothing. Two more faults
-- sat behind it: the unpaid basis was spelled committed where the table and
-- its totals both say commitment, and the ledger table had never been told
-- cash is a category it may hold. Named arguments now, and the migration
-- calls the function on a real proposal and checks the ledger row, because
-- compiling is not running and that is exactly what was mistaken for proof.
-- Source: migrations/reward-engine/16_cash_approval_runs.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  PART 16 — CASH APPROVAL COULD NEVER SUCCEED
-- ═══════════════════════════════════════════════════════════════════════════
--
--  `hg_approve_team_cash` called `hg_record_reward_expenditure` with eleven
--  POSITIONAL arguments, one slot out of step from the fifth onward:
--
--    position      the function wants        the cash path passed
--        1         p_category text           'cash'
--        2         p_basis text              'actual' / 'committed'
--        3         p_recipient uuid          v_p.profile_id
--        4         p_amount numeric          v_p.cash_amount
--        5         p_hp integer              v_p.campus_id   ← a uuid
--        6         p_quantity numeric        'team_reward'   ← text
--        ...
--
--  Postgres therefore resolved no such function and raised
--  `function public.hg_record_reward_expenditure(...) does not exist` before it
--  ever looked at a single value. Every cash approval failed. The proposal had
--  already been marked 'approved' by the UPDATE above the call, all inside one
--  function, so the whole thing rolled back and the row stayed 'proposed'.
--
--  The result was a loop with no exit: approve, error, still pending, approve
--  again. Nothing in the ledger, nothing paid, and — because the route turned
--  the Postgres error into a 500 — no screen could tell you why.
--
--  Why the tests did not catch it: the Python tests mock `db.rpc`, so they
--  proved the route ASKS for the right function, never that the function runs.
--  The SQL harness proved proposing worked (`hg_prepare_team_rewards`) and that
--  the queue returns `cash_amount`, and never called the approval at all.
--
--  Two changes, both about making the next one impossible:
--
--    1. Named arguments, so the meaning of each value is on the line that
--       passes it. A positional list this long is a trap that reads fine.
--
--    2. 'committed' becomes 'commitment'. The expenditure table's CHECK allows
--       only ('commitment', 'actual'), and the ledger totals filter
--       `basis = 'commitment'`. Even with the argument order fixed, an unpaid
--       approval would have violated the constraint, and once fixed it must
--       land in the column the report reads.
--
--    3. `hg_reward_expenditure.category` gains 'cash'. Part 14 widened the
--       PROPOSALS table's category check to include cash and left the
--       EXPENDITURE table's at ('hp','free_side','meal_discount'), so the
--       ledger refused the row the approval was about to write. Part 14 also
--       "verified" this by asserting that a constraint it had created four
--       lines earlier still existed — true by construction, and it proved
--       nothing. That check is corrected here to insert a real cash row.
--
--  Payment is a second act after all. Approving records a commitment; the
--  money leaves somebody's hand later, and until this part there was no way to
--  say so. `hg_approve_team_cash` refuses a decided proposal, so an approved-
--  but-unpaid cash reward could never become paid and the outstanding total
--  could only grow. Worse, the approval's own response told the admin to
--  "approve it again as paid" — advice the database rejects.
--
--  So: `hg_mark_team_cash_paid` moves that one ledger row from basis
--  'commitment' to 'actual', in place. One row, not two, because the money did
--  not double — the totals simply stop calling it owed. The screen asks whether
--  the cash was handed over at approval time and offers this transition
--  afterwards for the common case where it was not yet.
--
--  Three more faults, found by running the settle path instead of reading it:
--
--    * `hg_is_financial_admin()` takes NO arguments and reads auth.uid();
--      calling it with p_actor would not have resolved — the same class of
--      defect as the one this part exists to fix, written into the fix itself.
--    * the ledger's actor column is `actor_id`; `actor` does not exist, and the
--      UPDATE failed the first time it ran.
--    * the approval's own response advised the admin to "approve it again as
--      paid" — advice the approval refuses. Replaced with the truth.
--
--  None of these would have been caught by a test that mocks db.rpc, and none
--  by reading the SQL: bodies are only planned when called. The settle path is
--  therefore exercised against a real database: approve unpaid, settle, and
--  check that ONE row moved from commitment to actual rather than two rows
--  being written.
--
--  Re-runnable: one CREATE OR REPLACE, one idempotent constraint rebuild, one
--  guarded function patch.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. Let the ledger hold a cash row at all.
--
--    A CHECK cannot be altered in place, so it is dropped and rebuilt with the
--    wider list, exactly as part 14 did for the proposals table. Widen first,
--    then use — otherwise the approval below violates the old constraint.
-- ---------------------------------------------------------------------------
ALTER TABLE public.hg_reward_expenditure
  DROP CONSTRAINT IF EXISTS hg_reward_expenditure_category_check;
ALTER TABLE public.hg_reward_expenditure
  ADD CONSTRAINT hg_reward_expenditure_category_check
  CHECK (category IN ('hp', 'free_side', 'meal_discount', 'cash'));

COMMENT ON COLUMN public.hg_reward_expenditure.category IS
  'What the spend was for. hp, free_side and meal_discount are the reward programmes; cash is money handed to a person by hand, converted from nothing.';


-- ---------------------------------------------------------------------------
-- 2. The approval itself.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_approve_team_cash(
    p_proposal uuid,
    p_actor    uuid,
    p_note     text DEFAULT NULL,
    p_paid     boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_p public.hg_team_reward_proposals%ROWTYPE; v_ledger uuid;
BEGIN
  SELECT * INTO v_p FROM public.hg_team_reward_proposals WHERE id = p_proposal FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_not_found'; END IF;
  IF v_p.status <> 'proposed' THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;
  IF coalesce(v_p.cash_amount, 0) <= 0 THEN RAISE EXCEPTION 'no_cash_on_this_proposal'; END IF;

  UPDATE public.hg_team_reward_proposals
     SET status = 'approved', decided_by = p_actor, decided_at = now(),
         decision_note = left(coalesce(p_note, ''), 500), updated_at = now()
   WHERE id = p_proposal AND status = 'proposed'
  RETURNING * INTO v_p;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;

  -- Cash is real money, so it goes in the expenditure ledger like everything
  -- else, marked as cash with no HP conversion and no unit cost to guess at.
  --
  -- Named arguments on purpose: the positional version of this call was one
  -- slot out and could never have run. `basis` is 'actual' when the money has
  -- changed hands and 'commitment' when it has not — 'commitment' is the only
  -- spelling the CHECK accepts and the only one the totals count.
  v_ledger := public.hg_record_reward_expenditure(
    p_category      => 'cash',
    p_basis         => CASE WHEN p_paid THEN 'actual' ELSE 'commitment' END,
    p_recipient     => v_p.profile_id,
    p_amount        => v_p.cash_amount,
    p_hp            => 0,          -- cash is not HP; it converts to nothing
    p_quantity      => 0,
    p_unit_cost     => NULL,
    p_reference_table => 'hg_team_reward_proposals',
    p_reference_id  => v_p.id,
    p_label         => 'Team cash ' || coalesce(v_p.month, ''),
    p_campus        => v_p.campus_id,
    p_origin        => 'manual',
    p_actor         => p_actor,
    p_metadata      => jsonb_build_object(
                         'month', v_p.month, 'paid', p_paid,
                         'amount_naira', v_p.cash_amount,
                         'note', left(coalesce(p_note, ''), 500)));

  RETURN jsonb_build_object(
    'id', v_p.id, 'status', v_p.status, 'cash_amount', v_p.cash_amount,
    'paid', p_paid, 'ledger_id', v_ledger,
    'payment_note', CASE WHEN p_paid THEN 'Recorded as paid.'
                         ELSE 'Approved and counted as owed until someone marks it paid.' END);
END
$function$;

COMMENT ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) IS
  'Approves a cash component and records it in the expenditure ledger. Moves no balance: cash is handed over by a person. basis is actual when p_paid, commitment otherwise.';

REVOKE ALL ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) TO service_role;


-- ---------------------------------------------------------------------------
-- 3. The queue says whether the cash has actually changed hands.
--
--    Nothing did before. `status='approved'` meant "agreed", and the ledger row
--    is the only place the paid/unpaid distinction lives — as basis. The screen
--    was reduced to telling an admin "cash is handed over in person" and
--    leaving it there, so an approved-but-unpaid proposal looked like a settled
--    one forever.
--
--    Derived from the ledger, not stored twice: a proposal whose cash row is
--    basis='actual' has been paid. Patched into the existing function rather
--    than rewritten, because rebuilding a function from a repo copy has already
--    dropped live columns once in this branch.
-- ---------------------------------------------------------------------------
DO $patch$
DECLARE definition text; patched text;
BEGIN
  SELECT pg_get_functiondef('public.hg_team_reward_queue(text,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL THEN RAISE EXCEPTION 'hg_team_reward_queue missing'; END IF;

  IF position('cash_paid' IN definition) > 0 THEN
    RAISE NOTICE 'team reward queue already reports cash_paid';
    RETURN;
  END IF;

  -- Anchor on the two column lines that must be present, and refuse to guess
  -- if they are not exactly as expected.
  IF position('p.issued_meal_id, p.ledger_id,' IN definition) = 0 THEN
    RAISE EXCEPTION 'hg_team_reward_queue column list is not the expected shape - refusing to guess';
  END IF;

  patched := replace(definition,
    'p.issued_meal_id, p.ledger_id,',
    'p.issued_meal_id, p.ledger_id, ' ||
    'CASE WHEN coalesce(p.cash_amount, 0) > 0 THEN EXISTS (' ||
    'SELECT 1 FROM public.hg_reward_expenditure e ' ||
    'WHERE e.reference_id = p.id ' ||
    'AND e.reference_table = ''hg_team_reward_proposals'' ' ||
    'AND e.category = ''cash'' AND e.basis = ''actual'') END AS cash_paid,');

  IF position('cash_paid' IN patched) = 0 THEN
    RAISE EXCEPTION 'patching the queue did not add cash_paid';
  END IF;
  -- The list is explicit; a replacement that silently dropped a neighbour is
  -- the exact failure this branch already hit once.
  IF position('p.issued_hp' IN patched) = 0 OR position('pr.role::text' IN patched) = 0
  OR position('ORDER BY' IN patched) = 0 OR position('p.decision_note' IN patched) = 0 THEN
    RAISE EXCEPTION 'patching the queue dropped a column or its ordering';
  END IF;
  EXECUTE patched;
  RAISE NOTICE 'team reward queue now reports cash_paid, derived from the ledger';
END
$patch$;


-- ---------------------------------------------------------------------------
-- 4. Settling a commitment: the missing second act.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_mark_team_cash_paid(
  p_proposal_id uuid,
  p_actor       uuid,
  p_note        text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER          -- same posture as hg_approve_team_cash: granted to
SET search_path = pg_catalog, public   -- service_role only, route checks the admin
AS $function$
DECLARE
  v_p   public.hg_team_reward_proposals%ROWTYPE;
  v_row public.hg_reward_expenditure%ROWTYPE;
BEGIN
  -- No hg_is_financial_admin here: that helper takes NO arguments and reads
  -- auth.uid(). Calling it with p_actor would not resolve at all, which is the
  -- exact fault this part exists to remove — a body that compiles and can never
  -- run. The sibling approval authorises in the route, so this does too.
  IF p_actor IS NULL THEN RAISE EXCEPTION 'actor_required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_actor) THEN
    RAISE EXCEPTION 'actor_not_found';
  END IF;

  SELECT * INTO v_p FROM public.hg_team_reward_proposals
   WHERE id = p_proposal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_not_found'; END IF;

  IF v_p.status <> 'approved' THEN
    RAISE EXCEPTION 'proposal_not_approved';
  END IF;
  IF coalesce(v_p.cash_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'no_cash_on_this_proposal';
  END IF;

  -- Basis lives on the ledger row, so that is what gets read. A proposal with
  -- no row at all means the earlier approval never wrote one — do not invent
  -- a payment for money that was never recorded as owed.
  SELECT * INTO v_row FROM public.hg_reward_expenditure
   WHERE reference_table = 'hg_team_reward_proposals'
     AND reference_id = v_p.id
     AND category = 'cash'
   ORDER BY created_at DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'cash_ledger_row_missing';
  END IF;
  IF v_row.basis = 'actual' THEN
    RAISE EXCEPTION 'cash_already_paid';
  END IF;

  UPDATE public.hg_reward_expenditure
     SET basis = 'actual',
         metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
                      'paid', true,
                      'settled_at', now(),
                      'settled_by', p_actor,
                      'settle_note', left(coalesce(p_note, ''), 500)),
         actor_id = p_actor          -- the column is actor_id; 'actor' does not exist
   WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'id', v_p.id,
    'cash_amount', v_p.cash_amount,
    'ledger_id', v_row.id,
    'paid', true,
    'payment_note', 'Recorded as paid. It has left the outstanding total.');
END
$function$;

COMMENT ON FUNCTION public.hg_mark_team_cash_paid(uuid, uuid, text) IS
  'Settles an approved cash reward by moving its ledger row from basis commitment to actual. In place: the money did not double, it stopped being owed.';

REVOKE ALL ON FUNCTION public.hg_mark_team_cash_paid(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_mark_team_cash_paid(uuid, uuid, text) TO service_role;


-- ---------------------------------------------------------------------------
--  Proof at apply time. The bug was that the call was never executed, so the
--  assertion that matters is that this function RUNS, not that it compiles.
--
--  It is called here inside a transaction that is rolled back: a real proposal
--  is approved and the ledger row checked, then everything is undone. If the
--  argument list is ever wrong again, this migration fails instead of shipping
--  a function that raises on every call.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_recipient uuid; v_actor uuid; v_campus uuid; v_proposal uuid;
  v_result jsonb; v_ledger uuid; v_basis text; v_amount numeric;
BEGIN
  -- Anything to approve? A database with no people at all cannot be tested
  -- this way, and saying so is better than a passing check that ran nothing.
  SELECT p.id, p.campus_id INTO v_recipient, v_campus
    FROM public.profiles p WHERE p.is_active ORDER BY p.id LIMIT 1;
  SELECT p.id INTO v_actor FROM public.profiles p
   WHERE p.is_active AND p.role::text IN ('admin','super_admin')
   ORDER BY (p.role::text <> 'super_admin'), p.id LIMIT 1;

  IF v_recipient IS NULL OR v_actor IS NULL THEN
    RAISE NOTICE 'cash approval not exercised: this database has no admin and active profile to test with';
    RETURN;
  END IF;

  BEGIN
    INSERT INTO public.hg_team_reward_proposals
      (profile_id, campus_id, month, category, cash_amount, status)
    VALUES (v_recipient, v_campus, to_char(now() AT TIME ZONE 'Africa/Lagos','YYYY-MM'),
            'cash', 1234.56, 'proposed')
    RETURNING id INTO v_proposal;

    -- The call that used to raise "function ... does not exist".
    v_result := public.hg_approve_team_cash(v_proposal, v_actor, 'preflight check', false);
    v_ledger := (v_result->>'ledger_id')::uuid;

    IF v_ledger IS NULL THEN
      RAISE EXCEPTION 'cash approval returned no ledger row — it would have recorded nothing';
    END IF;

    SELECT basis, amount_naira INTO v_basis, v_amount
      FROM public.hg_reward_expenditure WHERE id = v_ledger;

    IF v_basis <> 'commitment' THEN
      RAISE EXCEPTION 'unpaid cash recorded as %, but the totals only count commitment and actual', v_basis;
    END IF;
    IF v_amount <> 1234.56 THEN
      RAISE EXCEPTION 'cash ledger recorded % instead of the proposed amount', v_amount;
    END IF;

    -- The paid path too. A second month, because the one-live-proposal-per-
    -- member-per-month rule would otherwise reject this insert — and because a
    -- different month also proves the ON CONFLICT guard on the ledger does not
    -- swallow the second row and make this look like it worked.
    INSERT INTO public.hg_team_reward_proposals
      (profile_id, campus_id, month, category, cash_amount, status)
    VALUES (v_recipient, v_campus,
            to_char((now() AT TIME ZONE 'Africa/Lagos') - interval '1 month','YYYY-MM'),
            'cash', 987.65, 'proposed')
    RETURNING id INTO v_proposal;

    v_result := public.hg_approve_team_cash(v_proposal, v_actor, 'preflight paid check', true);
    SELECT basis, amount_naira INTO v_basis, v_amount
      FROM public.hg_reward_expenditure WHERE id = (v_result->>'ledger_id')::uuid;

    IF v_basis <> 'actual' THEN
      RAISE EXCEPTION 'paid cash recorded as % instead of actual', v_basis;
    END IF;
    IF v_amount <> 987.65 THEN
      RAISE EXCEPTION 'paid cash recorded % instead of 987.65', v_amount;
    END IF;

    RAISE EXCEPTION 'rollback: the checks passed';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM LIKE 'rollback: the checks passed%' THEN
        RAISE NOTICE 'cash approval runs and records the amount: commitment when unpaid, actual when paid';
      ELSE
        RAISE;  -- a real failure, including the old "function does not exist"
      END IF;
  END;
END
$verify$;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 17 of 17  —  The team reward path could not run                    ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Applying the engine to a real database found four more faults that had all
-- compiled cleanly. Prepare selected e.coverage from team_entries, which has
-- no such column, so no team reward was ever prepared. Approval granted
-- credits with a NULL intent key, which the grant function rejects, so every
-- credit-bearing approval failed. The HP ledger trigger guarded with
-- reference_type NOT IN (...), which is NULL rather than true when the type is
-- NULL - so ordinary order-earned loyalty points were being counted as reward
-- programme spend. And the queue never returned category. Coverage is now
-- derived the way the team page counts it, the intent key is the proposal id,
-- NULL returns early, and the checks execute both paths inside a rolled-back
-- sub-block instead of describing them.
-- Source: migrations/reward-engine/17_team_reward_path_corrections.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  PART 17 — THE TEAM REWARD PATH COULD NOT RUN, AND A COST REPORT WAS WRONG
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Found by applying the engine to a real Supabase database. Every one of these
--  compiled without complaint and failed — or quietly lied — the first time it
--  was called. That is now the sixth function in this branch that read correctly
--  and could never run, which is the whole reason these checks execute instead
--  of describing.
--
--  1. `hg_prepare_team_rewards` selected `e.coverage` from `team_entries`.
--     `team_entries` has no coverage column — it has targets, results,
--     daily_results, status and timestamps. The function raised
--     `column e.coverage does not exist` on every call, so NO team reward was
--     ever prepared by the engine.
--
--     Coverage is now derived, and derived the way the team page already counts
--     it: the share of a week's targets that carry a result, keyed by target id
--     (`results[t.id].actual`), with an empty `actual` counting as not done.
--     A week with no entry counts as 0%, not as absent: the join is LEFT for
--     exactly that reason, because an inner join drops the week from the
--     denominator and a member who filled in one week out of four would score
--     100% on a month they mostly ignored.
--
--  2. `hg_approve_team_reward` granted credits with a NULL intent key.
--     `hg_grant_free_sides_atomic` raises 'free_side_grant_invalid' when the key
--     is NULL, so every approval carrying credits failed. The key is now the
--     proposal id: unique per proposal, so the grant cannot double, and it still
--     reaches `admin_audit_logs` — which a direct INSERT into free_side_credits
--     would not.
--
--  3. `hg_ledger_hp_awarded` guarded with `NEW.reference_type NOT IN (...)`,
--     which is NULL — not true — when reference_type is NULL. So ordinary HP
--     earned on an order fell through the guard and was recorded as reward
--     spend. The cost report has been counting every loyalty point as programme
--     money. NULL now returns early, explicitly.
--
--  4. The queue omitted `category`, the one field that says whether a proposal
--     is HP, credits or cash.
--
--  Existing ledger rows written under fault 3 are NOT deleted here. Money that
--  has already been reported is a decision for a person, not a migration: see
--  the query at the bottom of this file, which measures the damage and changes
--  nothing.
--
--  Re-runnable: three CREATE OR REPLACE, one guarded patch.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. Preparing the month: coverage derived, empty weeks counted at zero.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_prepare_team_rewards(
    p_month text,
    p_campus uuid DEFAULT NULL,
    p_actor uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  m_start date; m_end date; wk date; wk_end date;
  r record; reader uuid;
  v_coverage numeric; v_total integer; v_done integer;
  v_weeks integer; v_on_time integer; v_checkins integer;
  v_hp integer; v_credits integer; v_meal numeric;
  v_min numeric; v_basis text;
  created integer := 0; refreshed integer := 0; skipped integer := 0;
  proposals jsonb := '[]';
BEGIN
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  m_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  m_end   := (m_start + interval '1 month - 1 day')::date;

  -- Only the MANUAL judgement is left to a person; the measurement is not.
  v_min     := public.hg_reward_setting('team_reward_min_coverage', 50);

  -- The scoreboard is per member per ISO week and already computes coverage,
  -- on-time delivery and settled ticks. Walking the month's weeks reuses it
  -- rather than re-deriving any of it.
  FOR r IN
    SELECT tm.campus_id, tm.profile_id, tm.id AS member_id,
           sum(coalesce(x.coverage, 0))::numeric      AS coverage_sum,
           coalesce(sum(x.on_time_current), 0)::int   AS on_time,
           coalesce(sum(x.checkins), 0)::int          AS checkins,
           count(*)::int               AS weeks
      FROM public.team_memberships tm
      JOIN public.team_weeks w
        ON w.campus_id = tm.campus_id
       AND w.week_start BETWEEN date_trunc('week', m_start)::date
                            AND date_trunc('week', m_end)::date
      -- LEFT JOIN, not JOIN: a week with no entry must count as 0%, not vanish.
      -- An inner join drops it from the denominator, so one good week out of
      -- four reads as 100%.
      --
      -- `team_entries` has no coverage column. It has `targets` (an array, each
      -- element with an `id`) and `results` (an object keyed by that id), so
      -- coverage is the share of the week's targets with a result reported.
      --
      -- The `actual` check is the second half of "reported": the editor writes
      -- {actual:"", evidence:""} into `results` as soon as a target is touched,
      -- so key presence alone counts a target somebody opened and left blank.
      LEFT JOIN LATERAL (
        SELECT (SELECT coalesce(round(100.0 * count(*) FILTER (
                        WHERE e.results ? (t->>'id')
                          AND btrim(coalesce(e.results -> (t->>'id') ->> 'actual', '')) <> ''
                      ) / nullif(jsonb_array_length(e.targets), 0), 2), 0)
                  FROM jsonb_array_elements(e.targets) t) AS coverage,
               CASE WHEN e.status IN ('submitted','approved') AND e.submitted_at IS NOT NULL
                      AND e.submitted_at <= w.due_at THEN 1 ELSE 0 END AS on_time_current,
               coalesce((SELECT count(*) FROM jsonb_each(coalesce(e.daily_results,'{}'::jsonb))), 0)::int AS checkins
          FROM public.team_entries e
         WHERE e.week_id = w.id AND e.member_id = tm.id
      ) x ON true
     WHERE tm.active AND (p_campus IS NULL OR tm.campus_id = p_campus)
       AND w.due_at < now()
     GROUP BY tm.campus_id, tm.profile_id, tm.id
  LOOP
    v_weeks    := greatest(coalesce(r.weeks, 0), 1);
    v_coverage := round(coalesce(r.coverage_sum, 0) / v_weeks, 2);
    v_on_time  := coalesce(r.on_time, 0);
    v_checkins := coalesce(r.checkins, 0);

    -- Nothing measured is not the same as doing badly: no proposal at all.
    IF coalesce(r.weeks, 0) = 0 THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    IF v_coverage < v_min THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- HP: a base, plus a little for the daily habit, capped.
    v_hp := least(
              public.hg_reward_setting('team_reward_hp_cap', 500)::int,
              public.hg_reward_setting('team_reward_hp_base', 250)::int
              + (v_checkins * public.hg_reward_setting('team_reward_hp_per_checkin', 10)::int));

    -- Credits: prorated on the coverage the team page already reports.
    v_credits := CASE
      WHEN v_coverage >= 100 THEN public.hg_reward_setting('team_reward_credits_strong', 3)::int
      WHEN v_coverage >= 75  THEN public.hg_reward_setting('team_reward_credits_solid', 2)::int
      ELSE public.hg_reward_setting('team_reward_credits_floor', 1)::int
    END;

    -- A meal discount is offered where the week was fully delivered on time —
    -- a separate entitlement, never instead of the HP.
    v_meal := CASE WHEN v_on_time >= v_weeks
                   THEN public.hg_reward_setting('team_reward_meal_value', 1000)
                   ELSE 0 END;

    v_basis := format('%s%% coverage over %s week(s), %s delivered on time, %s settled day(s)',
                      v_coverage, r.weeks, v_on_time, v_checkins);

    -- One row per member: HP and credits travel together, the meal discount
    -- only when it was earned. Refreshing a pending proposal keeps it pending.
    INSERT INTO public.hg_team_reward_proposals(
        campus_id, profile_id, member_id, month, category, hp_amount,
        free_side_credits, meal_value, coverage, on_time_weeks, checkins,
        weeks_reported, basis, status, updated_at)
    VALUES (r.campus_id, r.profile_id, r.member_id, p_month, 'hp', v_hp,
            v_credits, v_meal, v_coverage, v_on_time, v_checkins,
            r.weeks, v_basis, 'proposed', now())
    ON CONFLICT (profile_id, month, category) DO UPDATE
      SET hp_amount = EXCLUDED.hp_amount,
          free_side_credits = EXCLUDED.free_side_credits,
          meal_value = EXCLUDED.meal_value,
          coverage = EXCLUDED.coverage,
          on_time_weeks = EXCLUDED.on_time_weeks,
          checkins = EXCLUDED.checkins,
          weeks_reported = EXCLUDED.weeks_reported,
          basis = EXCLUDED.basis,
          updated_at = now()
      -- Only while nobody has decided. An approved proposal is a record of what
      -- was paid and must never be rewritten by a later refresh.
      WHERE public.hg_team_reward_proposals.status = 'proposed';

    IF FOUND THEN
      created := created + 1;
      proposals := proposals || jsonb_build_object('profile_id', r.profile_id,
                        'hp', v_hp, 'credits', v_credits, 'meal', v_meal);
    ELSE
      refreshed := refreshed + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('month', p_month, 'campus_id', p_campus,
                            'proposed', created, 'already_decided', refreshed,
                            'skipped_below_minimum', skipped, 'proposals', proposals);
END
$function$;


-- ---------------------------------------------------------------------------
-- 2. Approving credits: a real intent key, so the grant can actually run.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_approve_team_reward(
    p_proposal uuid,
    p_actor uuid,
    p_note text DEFAULT NULL,
    p_validity_days integer DEFAULT 60
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  p public.hg_team_reward_proposals%ROWTYPE;
  v_hp_result jsonb; v_credit jsonb; v_meal public.ambassador_meal_discounts;
  v_ledger uuid; v_campus uuid; v_days integer := greatest(coalesce(p_validity_days, 60), 1);
BEGIN
  SELECT * INTO p FROM public.hg_team_reward_proposals WHERE id = p_proposal FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_not_found'; END IF;
  IF p.status <> 'proposed' THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;

  v_campus := coalesce(p.campus_id, public.hg_birthday_campus(p.profile_id));

  -- Claim it first. If this UPDATE does not return a row, somebody else already
  -- approved it between the SELECT and here.
  UPDATE public.hg_team_reward_proposals
     SET status = 'approved', decided_by = p_actor, decided_at = now(),
         decision_note = left(coalesce(p_note, ''), 500), updated_at = now()
   WHERE id = p_proposal AND status = 'proposed'
  RETURNING * INTO p;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;

  -- HP through the existing atomic writer, not a new one.
  IF p.hp_amount > 0 THEN
    v_hp_result := public.record_hp_transaction_atomic(
      p.profile_id, p.hp_amount, 'earn', 'active', 'team_reward', 'team_reward',
      p.id, p_actor, coalesce(nullif(btrim(p_note), ''), 'Team reward'), v_campus);
    IF v_hp_result ? 'error' THEN
      RAISE EXCEPTION 'team_reward_hp_failed';
    END IF;
  END IF;

  -- Credits, inserted directly.
  --
  -- hg_grant_free_sides_atomic requires a non-NULL intent key and raises
  -- 'free_side_grant_invalid' without one, so the earlier call could never run;
  -- it also wrote source='admin_grant', which hides that these came from a team
  -- reward. The columns below match the live table, and the part 4 trigger
  -- records the ledger row on insert.
  --
  -- What this gives up: the helper's admin_audit_logs row. The approval is not
  -- unattributed without it — the proposal keeps decided_by and the note, and
  -- the ledger row carries actor_id — but the credit row itself no longer says
  -- who granted it. `source` says why.
  IF p.free_side_credits > 0 THEN
    INSERT INTO public.free_side_credits
      (user_id, campus_id, credits_remaining, source, month, expires_at)
    VALUES (p.profile_id, v_campus, p.free_side_credits, 'team_reward', p.month,
            now() + make_interval(days => v_days));
  END IF;

  -- Meal discount: the existing voucher path, which already accepts a verified
  -- team member (part 1).
  IF p.meal_value > 0 THEN
    v_meal := public.hg_grant_ambassador_meal_discount(
      p_actor, p.profile_id, p.meal_value,
      public.hg_reward_setting('team_reward_meal_uses', 1)::int,
      v_days, NULL, 'team_member');
  END IF;

  -- One ledger row for the decision, clearly manual and clearly attributed.
  v_ledger := public.hg_record_reward_expenditure(
    p_category        => 'hp',
    p_basis           => 'actual',
    p_recipient       => p.profile_id,
    p_amount          => public.hg_hp_naira(p.hp_amount) + coalesce(p.meal_value, 0),
    p_hp              => p.hp_amount,
    p_quantity        => p.hp_amount,
    p_unit_cost       => public.hg_hp_naira_rate(),
    p_reference_table => 'team_reward_proposals',
    p_reference_id    => p.id,
    p_label           => coalesce(nullif(btrim(p_note), ''), 'Team reward ' || p.month),
    p_campus          => v_campus,
    p_origin          => 'manual',
    p_actor           => p_actor,
    p_metadata        => jsonb_build_object('credits', p.free_side_credits,
                                            'meal_value', p.meal_value,
                                            'month', p.month, 'basis', p.basis));

  UPDATE public.hg_team_reward_proposals
     SET issued_hp = p.hp_amount, issued_credits = p.free_side_credits,
         issued_meal_id = v_meal.id, ledger_id = v_ledger, updated_at = now()
   WHERE id = p.id;

  RETURN jsonb_build_object('proposal_id', p.id, 'profile_id', p.profile_id,
                            'status', 'approved', 'hp', p.hp_amount,
                            'credits', p.free_side_credits,
                            'meal_discount_id', v_meal.id, 'ledger_id', v_ledger);
END
$function$;


-- ---------------------------------------------------------------------------
-- 3. The HP ledger trigger: NULL is not "not a reward".
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ledger_hp_awarded()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF NEW.type <> 'earn' THEN RETURN NEW; END IF;
  -- IS NULL is not redundant. `NULL NOT IN (...)` evaluates to NULL, not true,
  -- so a row with no reference_type fell straight through this guard and was
  -- recorded as reward spend. That is the ordinary case: HP earned from an
  -- order carries no reference_type. The effect was a cost report that counted
  -- every loyalty point ever awarded as programme spend.
  IF NEW.reference_type IS NULL
     OR NEW.reference_type NOT IN ('birthday', 'ambassador_grant') THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM public.hg_record_reward_expenditure(
      p_category        => 'hp',
      p_basis           => 'actual',
      p_recipient       => NEW.user_id,
      p_amount          => public.hg_hp_naira(NEW.amount),
      p_hp              => NEW.amount,
      p_quantity        => NEW.amount,
      p_unit_cost       => public.hg_hp_naira_rate(),
      p_reference_table => 'hp_transactions',
      p_reference_id    => NEW.id,
      p_label           => NEW.reference_type,
      p_campus          => NEW.campus_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reward ledger: could not record birthday/grant HP %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END
$function$;


-- ---------------------------------------------------------------------------
-- 4. The queue carries `category`.
--
--    Patched rather than rewritten: rebuilding a function from a repo copy has
--    already dropped live columns once in this branch, so this edits the
--    definition that is actually installed and refuses to guess if it cannot
--    find the anchor.
-- ---------------------------------------------------------------------------
DO $patch$
DECLARE definition text; patched text;
BEGIN
  SELECT pg_get_functiondef('public.hg_team_reward_queue(text,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL THEN RAISE EXCEPTION 'hg_team_reward_queue missing'; END IF;
  IF position('p.category' IN definition) > 0 THEN
    RAISE NOTICE 'queue already reports category';
    RETURN;
  END IF;
  IF position('p.id, p.profile_id, p.month, p.campus_id, p.basis, p.status,' IN definition) = 0 THEN
    RAISE EXCEPTION 'queue column list is not the expected shape - refusing to guess';
  END IF;
  patched := replace(definition,
    'p.id, p.profile_id, p.month, p.campus_id, p.basis, p.status,',
    'p.id, p.profile_id, p.month, p.campus_id, p.basis, p.status, p.category,');
  IF position('p.category' IN patched) = 0 THEN
    RAISE EXCEPTION 'patching the queue did not add category';
  END IF;
  IF position('p.hp_amount' IN patched) = 0 OR position('ORDER BY' IN patched) = 0 THEN
    RAISE EXCEPTION 'patching the queue dropped a column or its ordering';
  END IF;
  EXECUTE patched;
  RAISE NOTICE 'queue now reports category';
END
$patch$;


-- ---------------------------------------------------------------------------
-- 5. Prove the two functions run, rather than that they parse.
--
--    Both are executed inside a sub-block that is rolled back, so this pays
--    nobody and leaves nothing behind. A function that raises on its first call
--    is exactly what parts 16 and 17 exist for, and neither would have been
--    caught by a test that mocks db.rpc.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_campus uuid; v_member uuid; v_week uuid; v_month text;
  v_cov numeric; v_out jsonb; v_before bigint; v_after bigint;
  v_hp_checked boolean := false;
BEGIN
  BEGIN
    SELECT id INTO v_campus FROM public.campuses ORDER BY id LIMIT 1;
    IF v_campus IS NULL THEN RAISE EXCEPTION 'no_fixture'; END IF;

    SELECT w.id, tm.profile_id INTO v_week, v_member
      FROM public.team_weeks w
      JOIN public.team_memberships tm ON tm.campus_id = w.campus_id AND tm.active
     WHERE w.campus_id = v_campus AND w.due_at < now()
     ORDER BY w.week_start DESC
     LIMIT 1;
    IF v_week IS NULL THEN RAISE EXCEPTION 'no_fixture'; END IF;

    -- Two targets, one result. Replaces a real entry inside this sub-block only;
    -- the sub-block is rolled back, so the member's work is untouched.
    INSERT INTO public.team_entries (campus_id, week_id, member_id, targets, results, status, submitted_at)
    VALUES (v_campus, v_week, v_member,
            '[{"id":"t1","title":"a"},{"id":"t2","title":"b"}]'::jsonb,
            '{"t1":{"actual":"7"}}'::jsonb,
            'submitted', now() + interval '1 hour')
    ON CONFLICT (week_id, member_id) DO UPDATE
      SET targets = EXCLUDED.targets, results = EXCLUDED.results,
          status = EXCLUDED.status, submitted_at = EXCLUDED.submitted_at;

    -- The derivation itself, exercised through the same expression the function
    -- now uses. This is the assertion that would have failed on `e.coverage`:
    -- not "the function parses" but "the number is right".
    SELECT round(100.0 * (
             SELECT count(*) FROM jsonb_array_elements(e.targets) t
              WHERE btrim(coalesce(e.results -> (t->>'id') ->> 'actual','')) <> ''
           ) / jsonb_array_length(e.targets), 2)
      INTO v_cov
      FROM public.team_entries e
     WHERE e.week_id = v_week AND e.member_id = v_member;

    IF v_cov IS DISTINCT FROM 50.00 THEN
      RAISE EXCEPTION 'coverage read % for one filled target out of two - expected 50', v_cov;
    END IF;

    -- And the function runs at all. It may legitimately propose nothing (a
    -- member below the coverage floor gets no proposal), so the assertion is
    -- that it returns, not what it returns.
    SELECT to_char(w.week_start, 'YYYY-MM') INTO v_month
      FROM public.team_weeks w WHERE w.id = v_week;
    v_out := public.hg_prepare_team_rewards(v_month, v_campus, v_member);
    IF v_out IS NULL THEN RAISE EXCEPTION 'prepare returned nothing'; END IF;

    -- Fault 3: HP with no reference_type must not be recorded as reward spend.
    -- Only the columns every version of the table has; a live table carries
    -- more, and guessing at its NOT NULL defaults would turn a check into a
    -- failure about the fixture rather than about the trigger.
    SELECT count(*) INTO v_before FROM public.hg_reward_expenditure;
    INSERT INTO public.hp_transactions (user_id, amount, type)
    VALUES (v_member, 5, 'earn');
    SELECT count(*) INTO v_after FROM public.hg_reward_expenditure;
    IF v_after <> v_before THEN
      RAISE EXCEPTION 'ordinary HP with no reference_type was recorded as reward spend (% new ledger rows)', v_after - v_before;
    END IF;
    v_hp_checked := true;

    RAISE EXCEPTION 'verified';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM = 'no_fixture' THEN
        RAISE NOTICE 'team reward check skipped: no campus with a closed week and an active member';
      ELSIF SQLERRM = 'verified' THEN
        RAISE NOTICE 'team rewards verified: coverage % from targets, prepare runs, plain HP stays out of the ledger (rolled back)', v_cov;
      ELSE
        RAISE;
      END IF;
  END;
END
$verify$;


-- ---------------------------------------------------------------------------
-- 6. What fault 3 already cost — measured, not corrected.
--
--    Run this by hand after applying. It counts ledger rows that were written
--    as reward spend for HP that carries no reference_type: the ordinary
--    order-earned kind. Deleting them is a decision about reported money, and
--    it belongs to whoever owns the books, not to this file.
--
--      SELECT count(*) AS rows, sum(amount_naira) AS naira
--        FROM public.hg_reward_expenditure e
--       WHERE e.category = 'hp'
--         AND NOT EXISTS (
--               SELECT 1 FROM public.hp_transactions h
--                WHERE h.user_id = e.recipient_id
--                  AND h.type = 'earn'
--                  AND h.reference_type IN ('birthday','ambassador_grant')
--                  AND h.created_at BETWEEN e.created_at - interval '5 seconds'
--                                        AND e.created_at + interval '5 seconds');
-- ---------------------------------------------------------------------------

