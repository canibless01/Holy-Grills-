-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 12 bonus — THE MONTH IN THE WEEKLY REPORT
-- ═══════════════════════════════════════════════════════════════════════════
--
--  The weekly report already calls hg_ambassador_insights(), which has always
--  returned a `month` block - signups, orders, assignments, completion rate.
--  The report then printed only the `week` block and threw the month away.
--
--  So the fix is not a second query. It is one added field, and the reason it
--  matters is arithmetic:
--
--      Week 1: 4 assigned, 4 shared.   Weeks 2-4: nothing assigned.
--      Adding the weeks      -> 4/4   = 100% participation.
--      The month as a whole  -> 4/12  =  33% participation.
--
--  The second number is the true one, because a week with no assignments is
--  part of the month. Adding weeks together systematically flatters anybody
--  who worked in one burst and coasted. That is precisely why the monthly grade
--  is computed from the month and never from the sum of weeks.
--
--  This patch adds the stored score and grade to that block so the report can
--  print the same number the review screen shows. It reads; it computes nothing
--  new. A month not yet graded reports null, which the report renders as "not
--  yet graded" rather than as zero.
-- ═══════════════════════════════════════════════════════════════════════════

DO $migration$
DECLARE
  definition text;
  tail_anchor text := $s$'share_target_progress',least(100,round(100.0*coalesce(c.shared,0)/a.monthly_target,2))),$s$;
  replacement text;
BEGIN
  definition := pg_get_functiondef(
    'public.hg_ambassador_insights(uuid,uuid,text,date,uuid)'::regprocedure);

  -- Idempotent: already patched, nothing to do.
  IF position($s$'score',r.score$s$ IN definition) > 0 THEN
    RAISE NOTICE 'the month block already carries the score';
    RETURN;
  END IF;

  IF position(tail_anchor IN definition) = 0 THEN
    RAISE EXCEPTION 'insights month-block anchor not found - refusing to guess';
  END IF;

  -- Insert the score and grade fields just before the month object closes,
  -- keeping the trailing `),` that belongs to the week object's separator.
  replacement := $s$'share_target_progress',least(100,round(100.0*coalesce(c.shared,0)/a.monthly_target,2)),
    'score',r.score,'level',r.level,'level_source',r.level_source,
    'level_label',CASE r.level WHEN 'exceptional' THEN 'Exceptional'
                               WHEN 'strong_impact' THEN 'Strong Impact'
                               WHEN 'active' THEN 'Active'
                               WHEN 'starter' THEN 'Starter'
                               ELSE 'No standard reward' END),$s$;
  definition := replace(definition, tail_anchor, replacement);

  -- The score lives on the month's review row, so join it in.
  IF position('ambassador_monthly_reviews r' IN definition) = 0 THEN
    definition := replace(definition,
      $s$FROM active a LEFT JOIN signup_counts s ON s.ambassador_id=a.profile_id$s$,
      $s$FROM active a LEFT JOIN public.ambassador_monthly_reviews r ON r.ambassador_id=a.profile_id AND r.month=p_month LEFT JOIN signup_counts s ON s.ambassador_id=a.profile_id$s$);
  END IF;

  EXECUTE definition;
  RAISE NOTICE 'the month block now carries the score and the grade';
END $migration$;

REVOKE ALL ON FUNCTION public.hg_ambassador_insights(uuid, uuid, text, date, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_insights(uuid, uuid, text, date, uuid) TO service_role;
