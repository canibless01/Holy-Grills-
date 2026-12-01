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
