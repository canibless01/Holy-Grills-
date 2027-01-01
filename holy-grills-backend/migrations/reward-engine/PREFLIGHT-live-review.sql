-- ═══════════════════════════════════════════════════════════════════════════
--  PRE-FLIGHT FOR reward-engine-complete.sql — READ ONLY
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Run this against the live database BEFORE the combined file.
--
--  It writes nothing and creates nothing: every statement is a SELECT, and the
--  DO blocks below contain only SELECTs into local variables. Nothing persists
--  when it finishes.
--
--  Why DO blocks instead of plain SELECTs: this has to work on the database as
--  it is NOW, which is a database that has not yet had part 8. Several columns
--  this file cares about — `level`, `cash_amount`, `source_kind` — do not exist
--  until the migration adds them. A SELECT naming such a column fails at parse
--  time even inside a CASE, so a plain query would error on exactly the
--  database it is supposed to check. Dynamic SQL only touches what is there.
--
--  (No query_to_xml either: that needs a server built with libxml, and this has
--  to run on whatever the live server is.)
--
--  Four ways a migration this size goes wrong on live data:
--
--    A. An object it expects to replace is missing, so the old behaviour keeps
--       running under a signature nobody updated.
--    B. A table it expects to alter is missing, so a part fails or — worse —
--       CREATE TABLE IF NOT EXISTS quietly builds an empty one.
--    C. Existing rows would violate the new constraints, so the migration
--       aborts halfway with a constraint name instead of a person's name.
--    D. Data sits in the two tables that get dropped, and nobody notices.
--
--  Read the verdict at the end. Anything but "ok" is a decision to make, not a
--  bug to work around.
-- ═══════════════════════════════════════════════════════════════════════════

\echo ''
\echo '═══ A. the functions this file replaces ═══'
WITH expected(name) AS (
  VALUES
    ('hg_ambassador_level'), ('hg_ambassador_levels'),
    ('hg_apply_monthly_scores'), ('hg_ambassador_reward_summary'),
    ('hg_set_monthly_level'), ('hg_prepare_level_package'),
    ('hg_issue_level_package'), ('hg_ambassador_spend_summary'),
    ('hg_reward_ledger'), ('hg_reward_ledger_totals'),
    ('hg_prepare_team_reward'), ('hg_approve_team_reward'),
    ('hg_issue_team_reward'), ('hg_approve_team_cash'),
    ('hg_team_reward_queue'), ('hg_ambassador_insights'),
    ('hg_ambassador_mail_data'), ('hg_level_label')
)
SELECT e.name AS function,
       coalesce(string_agg(p.oid::regprocedure::text, ', '), '—') AS existing_signature,
       CASE WHEN count(p.oid) = 0 THEN 'created fresh'
            WHEN count(p.oid) > 1    THEN 'AMBIGUOUS: several overloads'
            ELSE 'replaced in place' END AS action
  FROM expected e
  LEFT JOIN pg_proc p ON p.proname = e.name
  LEFT JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
 GROUP BY e.name
 ORDER BY action DESC, function;


\echo ''
\echo '═══ B–D. tables, existing rows, and the two drops ═══'
DO $pf$
DECLARE
  t text; n bigint; v_verdict text := 'ok';
  tables text[] := ARRAY[
    'ambassador_grants','ambassador_meal_discounts','ambassador_milestone_claims',
    'ambassador_milestones','ambassador_monthly_reviews','ambassador_recognition_awards',
    'ambassador_recognition_types','free_side_credits','free_side_items',
    'profiles','system_settings','campuses'];
  bad_grades text; frozen bigint; tier_state_rows bigint; tier_history_rows bigint; v_cat_def text;
  has_level boolean; has_tier_col boolean;
BEGIN
  RAISE NOTICE '--- tables this migration alters ---';
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass('public.'||t) IS NULL THEN
      RAISE NOTICE '  %  MISSING', rpad(t, 32);
      IF t IN ('ambassador_grants','ambassador_monthly_reviews') THEN
        v_verdict := 'STOP: '||t||' is missing — apply the ambassador programme migrations first';
      END IF;
    ELSE
      EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
      RAISE NOTICE '  %  % row(s)', rpad(t, 32), n;
    END IF;
  END LOOP;

  -- C. grades already recorded that the new constraint would reject.
  SELECT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema='public' AND table_name='ambassador_monthly_reviews'
                    AND column_name='level') INTO has_level;
  IF has_level THEN
    EXECUTE $q$SELECT string_agg(level||' × '||n, ', ')
                 FROM (SELECT level, count(*) AS n FROM public.ambassador_monthly_reviews
                        WHERE level IS NOT NULL
                          AND level NOT IN ('none','starter','active','strong_impact','exceptional')
                        GROUP BY level) x$q$ INTO bad_grades;
    IF bad_grades IS NOT NULL THEN
      RAISE NOTICE '--- grades the new constraint would REJECT: %', bad_grades;
      v_verdict := 'STOP: an existing review carries a grade the new constraint rejects — decide what it becomes first';
    ELSE
      RAISE NOTICE '--- grades on record: all five bands or none, ok';
    END IF;
  ELSE
    RAISE NOTICE '--- level column not present yet, so no grade can conflict (first run)';
  END IF;

  -- C3. grant sources the new discriminator must accept.
  IF to_regclass('public.ambassador_grants') IS NOT NULL THEN
    RAISE NOTICE '--- grant sources on record ---';
    FOR t, n IN EXECUTE 'SELECT source, count(*) FROM public.ambassador_grants GROUP BY source ORDER BY 2 DESC'
    LOOP
      RAISE NOTICE '  %  % row(s)', rpad(coalesce(t,'(null)'), 32), n;
    END LOOP;
    IF NOT FOUND THEN RAISE NOTICE '  (no grants yet)'; END IF;
  END IF;

  -- D. the two tables this file drops.
  IF to_regclass('public.ambassador_tier_state') IS NULL THEN
    RAISE NOTICE '--- ambassador_tier_state: already absent';
  ELSE
    EXECUTE 'SELECT count(*) FROM public.ambassador_tier_state' INTO tier_state_rows;
    RAISE NOTICE '--- ambassador_tier_state: % row(s) WOULD BE DROPPED', tier_state_rows;
    IF tier_state_rows > 0 AND v_verdict = 'ok' THEN
      v_verdict := 'REVIEW: ambassador_tier_state holds rows and will be dropped — confirm nothing reads them';
    END IF;
  END IF;
  IF to_regclass('public.ambassador_tier_history') IS NULL THEN
    RAISE NOTICE '--- ambassador_tier_history: already absent';
  ELSE
    EXECUTE 'SELECT count(*) FROM public.ambassador_tier_history' INTO tier_history_rows;
    RAISE NOTICE '--- ambassador_tier_history: % row(s) WOULD BE DROPPED', tier_history_rows;
  END IF;

  -- D2. the withdrawn permanent tier, still attached to people.
  SELECT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema='public' AND table_name='profiles'
                    AND column_name='current_tier_id') INTO has_tier_col;
  IF has_tier_col THEN
    EXECUTE 'SELECT count(*) FROM public.profiles WHERE current_tier_id IS NOT NULL' INTO frozen;
    RAISE NOTICE '--- profiles carrying a frozen tier: % (left in place; nothing reads them any more)', frozen;
  ELSE
    RAISE NOTICE '--- profiles.current_tier_id not present, nothing frozen';
  END IF;

  -- Does the ledger accept a cash row? Part 16 widens this; on a database that
  -- ran part 14 but not part 16 it is still missing, and cash approval fails.
  SELECT pg_get_constraintdef(cons.oid) INTO v_cat_def
    FROM pg_constraint cons
   WHERE cons.conrelid = 'public.hg_reward_expenditure'::regclass
     AND cons.conname = 'hg_reward_expenditure_category_check';
  IF v_cat_def IS NULL THEN
    RAISE NOTICE '--- ledger category constraint not found (table may not exist yet)';
  ELSIF position('''cash''' IN v_cat_def) > 0 THEN
    RAISE NOTICE '--- ledger accepts cash; cash approval can record';
  ELSE
    RAISE NOTICE '--- ledger does NOT accept cash yet (part 16 widens it): %', v_cat_def;
  END IF;

  RAISE NOTICE '';
  RAISE NOTICE '═══ VERDICT: % ═══', v_verdict;
END
$pf$;
