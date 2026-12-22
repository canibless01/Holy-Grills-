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
