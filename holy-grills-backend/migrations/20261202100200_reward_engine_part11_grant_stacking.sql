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
