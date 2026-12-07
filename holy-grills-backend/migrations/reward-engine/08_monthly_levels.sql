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
