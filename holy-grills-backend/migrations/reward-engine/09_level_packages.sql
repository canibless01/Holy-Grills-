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
