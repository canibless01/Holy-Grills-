-- Holy Grills Reward & Performance Engine — Section 2
--
-- The birthday job skipped a celebrant on 30 Nov 2026 and paid another the
-- wrong amount. Two independent faults, and one design decision.
--
-- FAULT 1 — the wrong amount. `resolve_perk()` falls through to
--   DEFAULT_TIER_PERKS[slug]['birthday_hp'], and Ember is hardcoded to 100.
--   Because that default is never 0, the job's `if perk > 0 else setting`
--   could never reach system_settings.birthday_hp = 150. The admin screen said
--   150; Ember celebrants were paid 100. Setting the number in the admin UI is
--   the whole reason that screen exists, so the setting must win.
--
--   Precedence, in one place, from now on:
--     1. tier_perk_<slug>_birthday_hp set for this campus, then globally
--        (an explicit per-tier override still works, and is now the only way a
--        tier can change the amount)
--     2. birthday_hp set for this campus, then globally
--     3. DEFAULT_TIER_PERKS[slug].birthday_hp  (the historical fallback)
--     4. the backend config default
--
-- FAULT 2 — the missing celebrant. The Python job raised out of the per-user
--   loop, so whichever celebrant sorted last was never paid and the batch
--   reported only one generic failure. The scan and the retry live in Python;
--   this file adds the amount resolution and a read-only miss check so a gap is
--   visible the same day.
--
-- NOT DONE HERE, deliberately: hg_process_birthday is NOT rewritten. Its
--   current body (20261114) already builds a deterministic uuid5 reference and
--   already refuses a second award within the same year via
--   hg_internal.birthday_celebrations. Rewriting a 66-line live function to
--   produce a differently-shaped reference would add risk without adding
--   safety, so the existing guarantee is relied on instead of re-made.
--
-- Re-runnable. Nothing is dropped.

-- ---------------------------------------------------------------------------
-- 1. Resolve the amount for one person, using the precedence above.
--    SECURITY INVOKER + no bound parameters, so it is safe to read in a report.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_birthday_hp_amount(
    p_user uuid,
    p_campus uuid DEFAULT NULL,
    p_config_default integer DEFAULT 150
) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_slug text := 'ember';
    v_value jsonb;
    v_setting integer;
BEGIN
    SELECT lower(t.slug) INTO v_slug
      FROM public.profiles p
      JOIN public.hp_tiers t ON t.id = p.current_tier_id
     WHERE p.id = p_user;

    IF v_slug IS NULL THEN
        SELECT lower(t.slug) INTO v_slug
          FROM public.profiles p
          JOIN public.hp_tiers t ON t.id = p.current_tier_id
         WHERE p.id = p_user;
        v_slug := coalesce(v_slug, 'ember');
    END IF;

    -- 1. An explicit per-tier override, this campus first.
    SELECT s.value INTO v_value
      FROM public.system_settings s
     WHERE s.key = 'tier_perk_' || v_slug || '_birthday_hp'
       AND s.campus_id IS NOT DISTINCT FROM p_campus
     LIMIT 1;
    IF v_value IS NULL THEN
        SELECT s.value INTO v_value
          FROM public.system_settings s
         WHERE s.key = 'tier_perk_' || v_slug || '_birthday_hp'
           AND s.campus_id IS NULL
         LIMIT 1;
    END IF;
    IF v_value IS NOT NULL THEN
        RETURN greatest(coalesce((v_value #>> '{}')::numeric, 0), 0)::integer;
    END IF;

    -- 2. The birthday_hp setting the admin screen edits.
    SELECT (s.value #>> '{}')::numeric INTO v_setting
      FROM public.system_settings s
     WHERE s.key = 'birthday_hp'
       AND s.campus_id IS NOT DISTINCT FROM p_campus
     LIMIT 1;
    IF v_setting IS NULL THEN
        SELECT (s.value #>> '{}')::numeric INTO v_setting
          FROM public.system_settings s
         WHERE s.key = 'birthday_hp'
           AND s.campus_id IS NULL
         LIMIT 1;
    END IF;
    IF v_setting IS NOT NULL THEN
        RETURN greatest(v_setting, 0)::integer;
    END IF;

    -- 3. Historical tier default, then 4. the configured fallback.
    RETURN coalesce(CASE v_slug
        WHEN 'ember' THEN 100
        WHEN 'flame' THEN 150
        WHEN 'blaze' THEN 200
        WHEN 'holy'  THEN 250
    END, p_config_default, 150);
END
$function$;

COMMENT ON FUNCTION public.hg_birthday_hp_amount(uuid, uuid, integer) IS
    'Birthday HP for one user: explicit tier override, then the birthday_hp setting, then the tier default.';

-- ---------------------------------------------------------------------------
-- 2. The scan, so the job never has to guess the amount again.
--    Same predicate as 20261115 so the partial index still applies, plus the
--    amount and the campus, so one round trip answers "who, and for how much".
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_due_birthdays(p_limit integer DEFAULT 100) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') FROM (
 SELECT p.id, p.campus_id,
        public.hg_birthday_hp_amount(p.id, p.campus_id, 150) AS hp
 FROM public.profiles p JOIN public.campuses c ON c.id=p.campus_id AND c.is_active
 WHERE p.is_active AND p.role='student'::public.user_role AND extract(month FROM p.date_of_birth)=extract(month FROM now() AT TIME ZONE 'Africa/Lagos') AND extract(day FROM p.date_of_birth)=extract(day FROM now() AT TIME ZONE 'Africa/Lagos')
 AND NOT EXISTS(SELECT 1 FROM hg_internal.birthday_celebrations b WHERE b.user_id=p.id AND b.year=extract(year FROM now() AT TIME ZONE 'Africa/Lagos')::integer)
 ORDER BY p.id LIMIT least(greatest(coalesce(p_limit,100),1),200))x
$$;

-- ---------------------------------------------------------------------------
-- 3. The same-day miss check.
--    Lists every celebrant for a given day with whether they actually got a
--    birthday transaction. Read-only and cheap: run it after the job, and a
--    missed celebrant shows up the same day instead of at month end.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_birthday_miss_check(p_day date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public AS $$
 WITH d AS (SELECT coalesce(p_day, (now() AT TIME ZONE 'Africa/Lagos')::date) AS day)
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.missing DESC, x.id),'[]') FROM (
   SELECT p.id, p.campus_id, d.day,
          extract(year FROM d.day)::integer AS birthday_year,
          public.hg_birthday_hp_amount(p.id, p.campus_id, 150) AS hp,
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

REVOKE ALL ON FUNCTION public.hg_birthday_hp_amount(uuid, uuid, integer),
              public.hg_due_birthdays(integer),
              public.hg_birthday_miss_check(date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_birthday_hp_amount(uuid, uuid, integer),
              public.hg_due_birthdays(integer),
              public.hg_birthday_miss_check(date)
  TO service_role;
