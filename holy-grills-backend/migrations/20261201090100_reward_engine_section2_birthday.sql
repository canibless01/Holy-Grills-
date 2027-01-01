-- Holy Grills Reward & Performance Engine — Section 2
--
-- The birthday job skipped a celebrant on 30 Nov 2026. One fault, now fixed.
--
-- THE MISS. The Python job raised out of the per-user loop, so whichever
--   celebrant sorted last in a batch was never reached, and the batch reported
--   a single generic failure — so nothing named the person who was lost. That
--   is fixed in app/services/birthdays.py: retry once in the same run, record
--   the person by id, carry on, and fail the run at the END so Celery still
--   sees it. A second run the same day is a replay, not a second award,
--   because hg_process_birthday already builds its receipt from
--   uuid5('…:birthday:<user>:<year>') and already refuses a second award within
--   the year via hg_internal.birthday_celebrations.
--
-- THE AMOUNT WAS NOT A FAULT. An earlier version of this migration resolved
--   birthday HP in the database, with the flat `birthday_hp` setting winning
--   over the tier perk. That was wrong and has been removed: the tier ladder
--   (Ember 100 / Flame 150 / Blaze 200 / Holy 250) is the intended shape, and a
--   system setting applies to every tier at once, which would flatten it. The
--   job keeps reading resolve_perk() first and the setting only as the fallback
--   for a tier that defines no perk. Confirmed with the owner on 2026-12-01.
--
--   So hg_due_birthdays is NOT redefined here either. It already returns who is
--   due; the job asks for each amount itself. Rewriting a live PL/pgSQL body to
--   add a number nobody reads would be risk without benefit.
--
-- WHAT IS ADDED: one read-only function so a miss is visible the same day
--   rather than at month end. It reads only public tables and hg_internal,
--   writes nothing, and awards nothing.
--
-- Re-runnable. Nothing is dropped, nothing is redefined.

-- ---------------------------------------------------------------------------
-- Today's celebrants and whether each was actually paid.
--
-- `paid` looks for a birthday earn in the current calendar year, which is the
-- same window hg_process_birthday uses to decide it has already celebrated
-- somebody. `missing` is the inverse, so a celebrant who was due and has no
-- award appears with missing = true.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_birthday_miss_check(p_day date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
 WITH d AS (SELECT coalesce(p_day, (now() AT TIME ZONE 'Africa/Lagos')::date) AS day)
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.missing DESC, x.id),'[]') FROM (
   SELECT p.id, p.campus_id, d.day,
          extract(year FROM d.day)::integer AS birthday_year,
          EXISTS (SELECT 1 FROM public.hp_transactions t
                   WHERE t.user_id = p.id AND t.reference_type = 'birthday' AND t.type = 'earn'
                     AND t.created_at >= date_trunc('year', d.day)::timestamp AT TIME ZONE 'Africa/Lagos') AS paid,
          NOT EXISTS (SELECT 1 FROM public.hp_transactions t
                       WHERE t.user_id = p.id AND t.reference_type = 'birthday' AND t.type = 'earn'
                         AND t.created_at >= date_trunc('year', d.day)::timestamp AT TIME ZONE 'Africa/Lagos') AS missing
     FROM public.profiles p
     JOIN public.campuses c ON c.id = p.campus_id AND c.is_active
     CROSS JOIN d
    WHERE p.is_active AND p.role='student'::public.user_role
      AND extract(month FROM p.date_of_birth) = extract(month FROM d.day)
      AND extract(day FROM p.date_of_birth) = extract(day FROM d.day)
 ) x
$$;

REVOKE ALL ON FUNCTION public.hg_birthday_miss_check(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_birthday_miss_check(date) TO service_role;
