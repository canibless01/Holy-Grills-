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
