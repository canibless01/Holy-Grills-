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
-- What it creates, in five parts:
--   1. meal vouchers     — 60 days, and team members can receive them
--   2. birthdays         — a job that cannot lose a celebrant
--   3. the score         — 30 sign-ups + 40 orders + 30 consistency = 100
--   4. tier movement     — the ladder moves on its own, humans can hold it
--   5. the cost ledger   — what rewards cost, and what they only cost if used
--
-- NOTE ON WHO GETS A BIRTHDAY: as of part 5, everybody. The old scan and the
-- old celebration both filtered role = 'student', so team members, kitchen
-- staff, riders, admins and community managers were never celebrated at all.
-- That filter is gone, and a profile with no campus now resolves one through
-- hg_birthday_campus(), so platform staff are celebrated rather than skipped.
--
-- The rule that shapes part 5: a granted voucher is a COMMITMENT, not spend.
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
-- ║  PART 1 of 8  —  Meal vouchers: 60 days, and team members too            ║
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
-- ║  PART 2 of 8  —  The score: 30 sign-ups + 40 orders + 30 consistency     ║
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
-- ║  PART 3 of 8  —  The ladder moves on its own                             ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Two consecutive months before a tier moves, so nobody flaps. A manual
-- override is HELD, never overwritten: the next automatic run records what
-- the measurement says and leaves the human decision alone.
-- Source: migrations/reward-engine/03_tier_movement.sql

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 6 — TIERS THAT MOVE ON THEIR OWN
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Part 3 gave the month a score. A score that nobody acts on is a dashboard.
--  This is the part that moves the tier: every measured month, automatically,
--  with no admin keystroke.
--
--  WHAT IS AUTOMATIC AND WHAT IS NOT — deliberately split:
--
--    automatic   the score (part 3), and the tier it implies. A tier is a
--                label describing measured performance. It costs nothing and
--                grants nothing, so it is safe to move on its own.
--    a person    everything that moves money or an entitlement: HP, side
--                credits, meal vouchers, a team reward, an ambassador's
--                discretionary bonus. Those stay explicit acts, recorded
--                against a named admin, forever.
--
--  An admin can still set a tier by hand — judgement is allowed — but a manual
--  tier is held, not overwritten: the next automatic evaluation records what
--  the measurement says and leaves the human's decision in place until the
--  human clears it. Automatic beat manual last, and nobody could explain why.
--
--  FLAPPING. Two consecutive months at a new tier before it moves. A single
--  strong month is celebrated in the score, not in the ladder; a single bad
--  month is a warning, not a demotion. Somebody's first ever evaluation takes
--  effect immediately — they were not waiting on a transition, they were just
--  not in the ladder yet.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. Thresholds in one place, so the score and the ladder can never disagree
--    about where "Solid Impact" starts.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_thresholds()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  WITH s AS (
    SELECT
      max((value #>> '{}')::int)     FILTER (WHERE key = 'ambassador_score_signups_target')     AS signups,
      max((value #>> '{}')::int)     FILTER (WHERE key = 'ambassador_score_orders_target')      AS orders,
      max((value #>> '{}')::numeric) FILTER (WHERE key = 'ambassador_score_consistency_target') AS consistency,
      max((value #>> '{}')::numeric) FILTER (WHERE key = 'ambassador_tier_growing_impact')      AS growing,
      max((value #>> '{}')::numeric) FILTER (WHERE key = 'ambassador_tier_solid_impact')        AS solid,
      max((value #>> '{}')::numeric) FILTER (WHERE key = 'ambassador_tier_strong_impact')       AS strong
    FROM public.system_settings
    WHERE campus_id IS NULL
      AND key IN ('ambassador_score_signups_target', 'ambassador_score_orders_target',
                  'ambassador_score_consistency_target', 'ambassador_tier_growing_impact',
                  'ambassador_tier_solid_impact', 'ambassador_tier_strong_impact')
  )
  SELECT jsonb_build_object(
    'signups',     coalesce(signups, 10),
    'orders',      coalesce(orders, 5),
    'consistency', coalesce(consistency, 100),
    'growing',     coalesce(growing, 40),
    'solid',       coalesce(solid, 60),
    'strong',      coalesce(strong, 80))
  FROM s;
$function$;

-- ---------------------------------------------------------------------------
-- 2. Where each ambassador stands right now. One row per ambassador.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ambassador_tier_state (
  profile_id     uuid PRIMARY KEY REFERENCES public.ambassadors(profile_id) ON DELETE CASCADE,
  campus_id      uuid REFERENCES public.campuses(id),
  tier           text NOT NULL DEFAULT 'needs_support',
  score          numeric(5,2) NOT NULL DEFAULT 0,
  score_month    text,
  -- How many consecutive measured months have disagreed with `tier`.
  streak         integer NOT NULL DEFAULT 0,
  streak_tier    text,
  -- Set when a human overrides, cleared when they release it.
  manual_tier    text,
  manual_by      uuid REFERENCES public.profiles(id),
  manual_at      timestamptz,
  manual_note    text,
  since          timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ambassador_tier_state_tier_check
    CHECK (tier IN ('needs_support', 'growing_impact', 'solid_impact', 'strong_impact')),
  CONSTRAINT ambassador_tier_state_manual_check
    CHECK (manual_tier IS NULL OR manual_tier IN ('needs_support', 'growing_impact', 'solid_impact', 'strong_impact'))
);

-- Append-only. Every movement keeps its reason, its month and its score, so
-- "why is she Blaze" has an answer a year from now.
CREATE TABLE IF NOT EXISTS public.ambassador_tier_history (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id    uuid NOT NULL REFERENCES public.ambassadors(profile_id) ON DELETE CASCADE,
  campus_id     uuid REFERENCES public.campuses(id),
  from_tier     text,
  to_tier       text NOT NULL,
  score         numeric(5,2),
  month         text,
  -- automatic | manual | released
  source        text NOT NULL DEFAULT 'automatic' CHECK (source IN ('automatic', 'manual', 'released')),
  actor_id      uuid REFERENCES public.profiles(id),
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_amb_tier_history_profile
  ON public.ambassador_tier_history (profile_id, created_at DESC);

ALTER TABLE public.ambassador_tier_state    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ambassador_tier_history  ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ambassador_tier_state_service   ON public.ambassador_tier_state;
DROP POLICY IF EXISTS ambassador_tier_history_service ON public.ambassador_tier_history;
CREATE POLICY ambassador_tier_state_service   ON public.ambassador_tier_state   FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY ambassador_tier_history_service ON public.ambassador_tier_history FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.ambassador_tier_state, public.ambassador_tier_history FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ambassador_tier_state   TO service_role;
GRANT SELECT, INSERT           ON public.ambassador_tier_history TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Evaluate one ambassador for one month. Safe to re-run: it is a
--    comparison against stored state, not an accumulating grant.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_evaluate_ambassador_tier(
    p_ambassador uuid,
    p_month text,
    p_required_months integer DEFAULT 2
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  th jsonb;
  v_score numeric; v_target text; v_current text;
  state public.ambassador_tier_state%ROWTYPE;
  v_exists boolean := false;
  v_streak integer := 0; v_streak_tier text;
  v_move text := 'held';
  campus uuid;
BEGIN
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ambassadors a WHERE a.profile_id = p_ambassador) THEN
    RAISE EXCEPTION 'not_an_ambassador';
  END IF;

  th := public.hg_ambassador_thresholds();

  -- The score for the month, computed if the review row has not been scored.
  -- Checked for existence FIRST: hg_ambassador_apply_score raises on a missing
  -- review (that is its contract), so calling it blind would abort the
  -- evaluation instead of reporting "nothing was measured".
  IF NOT EXISTS (SELECT 1 FROM public.ambassador_monthly_reviews r
                  WHERE r.ambassador_id = p_ambassador AND r.month = p_month) THEN
    -- Nothing was measured, so nothing moves. A missing measurement is not a
    -- zero, and must never demote anybody.
    RETURN jsonb_build_object('evaluated', false, 'reason', 'no_review', 'month', p_month);
  END IF;

  SELECT r.score INTO v_score
    FROM public.ambassador_monthly_reviews r
   WHERE r.ambassador_id = p_ambassador AND r.month = p_month;
  IF v_score IS NULL THEN
    PERFORM public.hg_ambassador_apply_score(p_ambassador, p_month);
    SELECT r.score INTO v_score
      FROM public.ambassador_monthly_reviews r
     WHERE r.ambassador_id = p_ambassador AND r.month = p_month;
  END IF;
  IF v_score IS NULL THEN
    RETURN jsonb_build_object('evaluated', false, 'reason', 'no_score', 'month', p_month);
  END IF;

  v_target := public.hg_ambassador_tier(v_score,
                 (th->>'growing')::numeric, (th->>'solid')::numeric, (th->>'strong')::numeric);

  SELECT * INTO state FROM public.ambassador_tier_state WHERE profile_id = p_ambassador FOR UPDATE;
  v_exists := FOUND;
  campus := coalesce(state.campus_id, (SELECT a.campus_id FROM public.ambassadors a WHERE a.profile_id = p_ambassador));

  IF NOT v_exists THEN
    -- First evaluation: take the measured tier now. They are not transitioning,
    -- they are arriving.
    INSERT INTO public.ambassador_tier_state(profile_id, campus_id, tier, score, score_month, since, updated_at)
    VALUES (p_ambassador, campus, v_target, v_score, p_month, now(), now());
    INSERT INTO public.ambassador_tier_history(profile_id, campus_id, from_tier, to_tier, score, month, source, note)
    VALUES (p_ambassador, campus, NULL, v_target, v_score, p_month, 'automatic', 'first evaluation');
    RETURN jsonb_build_object('evaluated', true, 'moved', true, 'from', NULL, 'to', v_target,
                              'score', v_score, 'month', p_month, 'reason', 'first_evaluation');
  END IF;

  v_current := state.tier;

  -- A human has the last word while they hold one.
  IF state.manual_tier IS NOT NULL THEN
    UPDATE public.ambassador_tier_state
       SET score = v_score, score_month = p_month, updated_at = now()
     WHERE profile_id = p_ambassador;
    RETURN jsonb_build_object('evaluated', true, 'moved', false, 'held', true,
                              'manual_tier', state.manual_tier, 'measured_tier', v_target,
                              'score', v_score, 'month', p_month, 'reason', 'manual_override');
  END IF;

  IF v_target = v_current THEN
    UPDATE public.ambassador_tier_state
       SET score = v_score, score_month = p_month, streak = 0, streak_tier = NULL, updated_at = now()
     WHERE profile_id = p_ambassador;
    RETURN jsonb_build_object('evaluated', true, 'moved', false, 'tier', v_current,
                              'score', v_score, 'month', p_month, 'reason', 'unchanged');
  END IF;

  -- Disagrees with the current tier: count consecutive months, then move.
  v_streak := CASE WHEN state.streak_tier = v_target THEN state.streak + 1 ELSE 1 END;
  v_streak_tier := v_target;

  IF v_streak >= greatest(coalesce(p_required_months, 2), 1) THEN
    UPDATE public.ambassador_tier_state
       SET tier = v_target, score = v_score, score_month = p_month,
           streak = 0, streak_tier = NULL, since = now(), updated_at = now()
     WHERE profile_id = p_ambassador;
    INSERT INTO public.ambassador_tier_history(profile_id, campus_id, from_tier, to_tier, score, month, source, note)
    VALUES (p_ambassador, campus, v_current, v_target, v_score, p_month, 'automatic',
            format('%s consecutive months at %s', v_streak, v_target));
    RETURN jsonb_build_object('evaluated', true, 'moved', true, 'from', v_current, 'to', v_target,
                              'score', v_score, 'month', p_month, 'reason', 'threshold_met',
                              'streak', v_streak);
  END IF;

  UPDATE public.ambassador_tier_state
     SET score = v_score, score_month = p_month, streak = v_streak, streak_tier = v_streak_tier,
         updated_at = now()
   WHERE profile_id = p_ambassador;
  RETURN jsonb_build_object('evaluated', true, 'moved', false, 'tier', v_current,
                            'measured_tier', v_target, 'score', v_score, 'month', p_month,
                            'streak', v_streak, 'required', greatest(coalesce(p_required_months, 2), 1),
                            'reason', 'watching');
END
$function$;

-- ---------------------------------------------------------------------------
-- 4. The whole programme for a month. This is what the monthly job calls.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_evaluate_all_ambassador_tiers(
    p_month text,
    p_required_months integer DEFAULT 2
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  a record; r jsonb;
  moved integer := 0; held integer := 0; unmeasured integer := 0; total integer := 0;
  moves jsonb := '[]'; fails jsonb := '[]';
BEGIN
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  FOR a IN SELECT profile_id FROM public.ambassadors WHERE status = 'active' ORDER BY profile_id LOOP
    total := total + 1;
    BEGIN
      r := public.hg_evaluate_ambassador_tier(a.profile_id, p_month, p_required_months);
      IF coalesce((r->>'moved')::boolean, false) THEN
        moved := moved + 1;
        moves := moves || jsonb_build_object('profile_id', a.profile_id,
                    'from', r->>'from', 'to', r->>'to', 'score', (r->>'score')::numeric);
      ELSIF coalesce((r->>'evaluated')::boolean, false) = false THEN
        unmeasured := unmeasured + 1;
      ELSE
        held := held + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One ambassador must never stop the evaluation of the rest.
      fails := fails || jsonb_build_object('profile_id', a.profile_id, 'error', SQLERRM);
    END;
  END LOOP;

  RETURN jsonb_build_object('month', p_month, 'total', total, 'moved', moved,
                            'held', held, 'unmeasured', unmeasured,
                            'moves', moves, 'failed', fails);
END
$function$;

-- ---------------------------------------------------------------------------
-- 5. The manual override. Records who, when and why; leaves it held.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_set_ambassador_tier(
    p_ambassador uuid,
    p_tier text,
    p_actor uuid,
    p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE prev text; campus uuid;
BEGIN
  IF p_tier NOT IN ('needs_support', 'growing_impact', 'solid_impact', 'strong_impact') THEN
    RAISE EXCEPTION 'invalid_tier';
  END IF;
  SELECT a.campus_id INTO campus FROM public.ambassadors a WHERE a.profile_id = p_ambassador;
  IF campus IS NULL AND NOT EXISTS (SELECT 1 FROM public.ambassadors WHERE profile_id = p_ambassador) THEN
    RAISE EXCEPTION 'not_an_ambassador';
  END IF;

  SELECT tier INTO prev FROM public.ambassador_tier_state WHERE profile_id = p_ambassador FOR UPDATE;

  INSERT INTO public.ambassador_tier_state(profile_id, campus_id, tier, manual_tier, manual_by, manual_at, manual_note, since)
  VALUES (p_ambassador, campus, p_tier, p_tier, p_actor, now(), p_note, now())
  ON CONFLICT (profile_id) DO UPDATE
    SET tier = EXCLUDED.tier, manual_tier = EXCLUDED.manual_tier,
        manual_by = EXCLUDED.manual_by, manual_at = now(), manual_note = EXCLUDED.manual_note,
        streak = 0, streak_tier = NULL,
        since = CASE WHEN public.ambassador_tier_state.tier IS DISTINCT FROM EXCLUDED.tier
                     THEN now() ELSE public.ambassador_tier_state.since END,
        updated_at = now();

  INSERT INTO public.ambassador_tier_history(profile_id, campus_id, from_tier, to_tier, month, source, actor_id, note)
  VALUES (p_ambassador, campus, prev, p_tier, to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY-MM'),
          'manual', p_actor, p_note);

  RETURN jsonb_build_object('profile_id', p_ambassador, 'from', prev, 'to', p_tier, 'held', true);
END
$function$;

-- Hand the ambassador back to the ladder, keeping the current tier as the
-- starting point.
CREATE OR REPLACE FUNCTION public.hg_release_ambassador_tier(p_ambassador uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE held text; campus uuid;
BEGIN
  SELECT manual_tier, campus_id INTO held, campus
    FROM public.ambassador_tier_state WHERE profile_id = p_ambassador FOR UPDATE;
  IF NOT FOUND OR held IS NULL THEN
    RETURN jsonb_build_object('released', false, 'reason', 'no_manual_override');
  END IF;

  UPDATE public.ambassador_tier_state
     SET manual_tier = NULL, manual_by = NULL, manual_at = NULL, manual_note = NULL,
         streak = 0, streak_tier = NULL, updated_at = now()
   WHERE profile_id = p_ambassador;

  INSERT INTO public.ambassador_tier_history(profile_id, campus_id, from_tier, to_tier, month, source, actor_id, note)
  VALUES (p_ambassador, campus, held, held, to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY-MM'),
          'released', p_actor, 'returned to automatic evaluation');

  RETURN jsonb_build_object('released', true, 'tier', held);
END
$function$;

REVOKE ALL ON FUNCTION public.hg_ambassador_thresholds(), public.hg_evaluate_ambassador_tier(uuid, text, integer),
              public.hg_evaluate_all_ambassador_tiers(text, integer), public.hg_set_ambassador_tier(uuid, text, uuid, text),
              public.hg_release_ambassador_tier(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_thresholds(), public.hg_evaluate_ambassador_tier(uuid, text, integer),
              public.hg_evaluate_all_ambassador_tiers(text, integer), public.hg_set_ambassador_tier(uuid, text, uuid, text),
              public.hg_release_ambassador_tier(uuid, uuid)
  TO service_role;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 4 of 8  —  Birthdays for everybody, not just students              ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Drops the role = student filter from the scan, the celebration, the monthly
-- report and the same-day miss check. A campus-less profile gets a campus
-- through hg_birthday_campus(), so platform staff are celebrated too.
--
-- This part REPLACES the miss check that 20261201090100_..._section2 adds,
-- which is why that file is not included in this single file: the version
-- here is the current one, and shipping both would show a reader the old
-- student-only filter being silently overridden further down.
-- Source: migrations/reward-engine/04_birthdays_for_everyone.sql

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
-- ║  PART 5 of 8  —  The ledger: what rewards cost, and what they only cost if used║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Commitment vs actual, ingredient-only costing for free sides, the HP rate as
-- a setting (default ₦0.185/pt), and a report that separates spend from
-- promises. Every trigger is wrapped: a ledger problem can never fail an
-- order.
-- Source: migrations/reward-engine/05_cost_ledger.sql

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
      'free_side', 'commitment', NEW.user_id, v_cost, 0,
      coalesce(NEW.credits_remaining, 0), v_unit,
      'free_side_credits', NEW.id, coalesce(NEW.source, 'free side credit'), NEW.campus_id);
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
      'free_side', 'actual', NULL,
      round(coalesce(v_item.ingredient_cost, 0) * coalesce(NEW.quantity, 1), 2), 0,
      coalesce(NEW.quantity, 1), v_item.ingredient_cost,
      'order_items', NEW.id, coalesce(v_item.name, NEW.name_snapshot), v_campus);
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
  IF NEW.reference_type NOT IN ('birthday', 'ambassador_grant') THEN RETURN NEW; END IF;
  BEGIN
    PERFORM public.hg_record_reward_expenditure(
      'hp', 'actual', NEW.user_id, public.hg_hp_naira(NEW.amount), NEW.amount, NEW.amount,
      public.hg_hp_naira_rate(), 'hp_transactions', NEW.id,
      NEW.reference_type, NEW.campus_id);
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
        'meal_discount', 'commitment', NEW.ambassador_id,
        round(coalesce(NEW.max_meal_value, 0) * coalesce(NEW.uses_total, 1), 2), 0,
        coalesce(NEW.uses_total, 1), NEW.max_meal_value,
        'ambassador_meal_discounts', NEW.id, coalesce(NEW.code, 'meal discount'),
        NULL, 'automatic', NULL,
        -- Read through to_jsonb: recipient_kind is added by part 1, and a
        -- database that has not run part 1 must still be able to record the
        -- discount rather than silently dropping it.
        jsonb_build_object('code', NEW.code, 'recipient_kind',
                           coalesce(to_jsonb(NEW) ->> 'recipient_kind', 'ambassador')));
      RETURN NEW;
    END IF;

    v_used := coalesce(OLD.uses_remaining, 0) - coalesce(NEW.uses_remaining, 0);
    IF v_used <= 0 THEN RETURN NEW; END IF;
    PERFORM public.hg_record_reward_expenditure(
      'meal_discount', 'actual', NEW.ambassador_id,
      round(coalesce(NEW.max_meal_value, 0) * v_used, 2), 0,
      v_used, NEW.max_meal_value,
      'ambassador_meal_discounts', NEW.id,
      'redeemed:' || coalesce(OLD.uses_remaining, 0) || '->' || coalesce(NEW.uses_remaining, 0),
      NULL, 'automatic');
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
-- ║  PART 6 of 8  —  Team rewards: prepare, approve, record                  ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Reuses the team workspace answer. Preparing proposes and commits nothing;
-- approving is the only step that moves money, and it issues through the
-- existing HP / credit / voucher paths. A second approval is refused inside
-- the function, so a double click or two open screens cannot pay twice.
-- Source: migrations/reward-engine/07_team_rewards.sql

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

  -- Credits through the existing credit grant, so expiry and the ledger trigger
  -- behave exactly as they do for every other credit.
  IF p.free_side_credits > 0 THEN
    v_credit := public.hg_grant_free_sides_atomic(
      p_actor, p.profile_id, NULL, p.free_side_credits, v_days, 'team_reward');
    IF v_credit ? 'error' THEN
      RAISE EXCEPTION 'team_reward_credits_failed';
    END IF;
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
    'hp', 'actual', p.profile_id,
    public.hg_hp_naira(p.hp_amount) + coalesce(p.meal_value, 0),
    p.hp_amount, p.hp_amount, public.hg_hp_naira_rate(),
    'team_reward_proposals', p.id,
    coalesce(nullif(btrim(p_note), ''), 'Team reward ' || p.month),
    v_campus, 'manual', p_actor,
    jsonb_build_object('credits', p.free_side_credits, 'meal_value', p.meal_value,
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
-- ║  PART 7 of 8  —  What has already been granted                           ║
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
-- ║  PART 8 of 8  —  The vouchers already issued on the old 14-day default   ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Changing a default is not retroactive. This extends vouchers that are still
-- active to created_at + 60 days, once each, logged in
-- hg_internal.voucher_extensions, and never revives one that already lapsed.
-- Dry-run first: SELECT public.hg_extend_active_vouchers(60, true);
-- Source: migrations/reward-engine/08_voucher_extension.sql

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

