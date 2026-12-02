-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 5 — EVERYBODY GETS A BIRTHDAY
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Until now the birthday job only celebrated students:
--
--      WHERE p.is_active AND p.role='student'::public.user_role
--
--  in hg_due_birthdays, again in hg_process_birthday, again in the monthly
--  staff report. So a member of the team, a kitchen lead, a rider, a campus
--  admin or a community manager never got a birthday notice, never got the
--  tier-perk HP, and never appeared on the report that exists to stop people
--  being forgotten. They can order, they can earn HP, they hand out other
--  people's rewards — they just were not on the list.
--
--  The owner's instruction: everyone should be celebrated. Every active
--  profile, whatever their role.
--
--  Three things had to change with the filter, or "everyone" would still have
--  meant "everyone with a campus":
--
--    1. the scan inner-joined campuses, so a campus-less profile (super_admin,
--       platform staff) could never be found. It is a LEFT JOIN now.
--    2. hg_process_birthday stores campus_id on the celebration receipt and on
--       every notification, and both columns are NOT NULL. A profile with no
--       campus would have raised. hg_birthday_campus() resolves one: the
--       profile's own campus, else the campus of their most recent order, else
--       the earliest active campus, so the row is valid and the receipt is
--       still uniquely annual.
--    3. the department wish stayed department-scoped. Staff often have no
--       department, so for them the wish goes to the campus team instead of
--       nowhere — the people they actually work with.
--
--  Nothing here changes an amount. The tier ladder (Ember 100 / Flame 150 /
--  Blaze 200 / Holy 250, setting as fallback only) is untouched and still
--  resolved in Python by resolve_perk().
--
--  Re-runnable: every function is CREATE OR REPLACE, every index IF NOT EXISTS.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. Which campus owns a campus-less person's celebration.
--    Deterministic, read-only, and never returns null when any campus is
--    active — a null here would fail the NOT NULL receipt column and take the
--    celebrant's whole celebration with it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_birthday_campus(p_user uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(
    (SELECT p.campus_id FROM public.profiles p
      JOIN public.campuses c ON c.id = p.campus_id AND c.is_active
     WHERE p.id = p_user),
    (SELECT o.campus_id FROM public.orders o
      JOIN public.campuses c ON c.id = o.campus_id AND c.is_active
     WHERE o.user_id = p_user AND o.campus_id IS NOT NULL
     ORDER BY o.created_at DESC LIMIT 1),
    (SELECT c.id FROM public.campuses c WHERE c.is_active ORDER BY c.created_at, c.id LIMIT 1)
  );
$function$;

-- ---------------------------------------------------------------------------
-- 2. The scan: every active person whose birthday is today, any role.
--    Replaces the student-only version from 20261115144501.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_due_birthdays(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM (
    SELECT p.id, public.hg_birthday_campus(p.id) AS campus_id, p.role::text AS role
      FROM public.profiles p
     WHERE p.is_active
       AND p.date_of_birth IS NOT NULL
       AND extract(month FROM p.date_of_birth) = extract(month FROM now() AT TIME ZONE 'Africa/Lagos')
       AND extract(day   FROM p.date_of_birth) = extract(day   FROM now() AT TIME ZONE 'Africa/Lagos')
       AND NOT EXISTS (
             SELECT 1 FROM hg_internal.birthday_celebrations b
              WHERE b.user_id = p.id
                AND b.year = extract(year FROM now() AT TIME ZONE 'Africa/Lagos')::integer)
     ORDER BY p.id
     LIMIT least(greatest(coalesce(p_limit, 100), 1), 200)
  ) x;
$function$;

-- ---------------------------------------------------------------------------
-- 3. The celebration itself, now for any role.
--    Behaviour that must survive unchanged:
--      * the uuid5 receipt makes a second run a replay, never a second award
--      * an existing birthday earn this year is adopted, not duplicated
--      * p_hp = 0 still celebrates (the flag turns the award off, not the day)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_process_birthday(p_user uuid, p_hp integer)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  person public.profiles%ROWTYPE; peer public.profiles%ROWTYPE;
  prefs public.notification_preferences%ROWTYPE;
  today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
  ref uuid; ch text; notice uuid; meta jsonb; body text; label text; result jsonb;
  awarded integer := 0; legacy_count integer; enabled boolean; link text; title text;
  home uuid; blast_scope text;
BEGIN
  IF p_hp IS NULL OR p_hp < 0 THEN RAISE EXCEPTION 'Invalid birthday HP plan'; END IF;

  -- role is deliberately not filtered. Any active profile can be celebrated.
  SELECT p.* INTO person FROM public.profiles p
   WHERE p.id = p_user AND p.is_active
   FOR UPDATE OF p;
  IF NOT FOUND THEN RETURN jsonb_build_object('skipped', true); END IF;
  IF person.date_of_birth IS NULL
     OR to_char(person.date_of_birth, 'MM-DD') IS DISTINCT FROM to_char(today, 'MM-DD') THEN
    RETURN jsonb_build_object('skipped', true);
  END IF;

  home := public.hg_birthday_campus(person.id);
  IF home IS NULL THEN
    -- No active campus exists at all: there is nowhere to record it, and a
    -- NOT NULL violation here would kill the whole celebration.
    RAISE EXCEPTION 'birthday_campus_unavailable';
  END IF;

  ref := extensions.uuid_generate_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8',
          'holy-grills:birthday:' || p_user || ':' || extract(year FROM today));
  IF EXISTS (SELECT 1 FROM hg_internal.birthday_celebrations WHERE id = ref) THEN
    RETURN jsonb_build_object('replayed', true);
  END IF;

  SELECT count(*), coalesce(sum(amount) FILTER (WHERE status = 'active'), 0)
    INTO legacy_count, awarded
    FROM public.hp_transactions
   WHERE user_id = p_user AND reference_type = 'birthday' AND type = 'earn'
     AND created_at >= date_trunc('year', today)::timestamp AT TIME ZONE 'Africa/Lagos';

  IF legacy_count = 0 AND p_hp > 0 THEN
    result := public.record_hp_transaction_atomic(
      p_user, p_hp, 'earn', 'active', 'birthday', 'birthday', ref, NULL,
      'Birthday gift', home);
    IF result ? 'error' THEN RAISE EXCEPTION 'Birthday reward unavailable'; END IF;
    awarded := p_hp;
    PERFORM public.increment_monthly_hp_tracker(p_user, to_char(today, 'YYYY-MM'), awarded);
  END IF;

  INSERT INTO hg_internal.birthday_celebrations(id, user_id, campus_id, year, hp_awarded)
  VALUES (ref, p_user, home, extract(year FROM today)::integer, awarded);

  label := coalesce(nullif(btrim(person.nickname), ''), nullif(btrim(person.full_name), ''), 'Your campus friend');
  title := 'Happy birthday, ' || label || '!';
  body  := CASE WHEN awarded > 0
    THEN 'A little birthday fire: ' || awarded || ' HP is in your active balance. Here''s to good food and good people.'
    ELSE 'Your day, your people. Happy birthday from all of us at Holy Grills!' END;

  SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = person.id;
  IF prefs.hp_updates IS DISTINCT FROM false THEN
    FOREACH ch IN ARRAY ARRAY['in_app', 'push', 'email'] LOOP
      IF ch = 'push'  AND (person.push_enabled IS FALSE  OR prefs.push_enabled IS FALSE)  THEN CONTINUE; END IF;
      IF ch = 'email' AND (person.email_notifications IS FALSE OR prefs.email_enabled IS FALSE) THEN CONTINUE; END IF;
      notice := extensions.uuid_generate_v5(ref, 'birthday_bonus:' || ch);
      meta := jsonb_build_object('_dispatch_version', 1, 'reference_type', 'birthday_celebration',
                                 'reference_id', ref, 'celebrant_id', person.id,
                                 'birthday_date', today, 'hp_awarded', awarded);
      INSERT INTO public.notifications(id, user_id, type, title, body, channel, action_url, campus_id, reference_id, metadata)
      VALUES (notice, person.id, 'birthday_bonus', title, body, ch, '/wallet', home, ref, meta)
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  SELECT is_active INTO enabled FROM public.feature_flags
   WHERE feature_name = 'birthday_celebrations' AND (campus_id = home OR campus_id IS NULL)
   ORDER BY campus_id IS NOT NULL DESC LIMIT 1;

  -- Who gets the "it's their birthday" wish:
  --   a department, when they have one (students, most staff);
  --   the campus team, when they do not (platform staff with no department).
  -- Resolved outside the feature-flag test so the result always says which
  -- audience this person's day would reach, even when wishes are switched off.
  IF person.department_id IS NOT NULL
     OR nullif(btrim(person.department), '') IS NOT NULL THEN
    blast_scope := 'department';
  ELSE
    blast_scope := 'campus_team';
  END IF;

  IF enabled AND person.referral_code ~ '^[A-Za-z0-9_-]{3,80}$' THEN
    link := '/wallet?gift_to=' || person.referral_code || '&birthday=' || today;

    FOR peer IN
      SELECT p.* FROM public.profiles p
       WHERE p.is_active
         AND p.id <> person.id
         -- Match on the resolved campus, not the raw one: a campus-less
         -- celebrant whose day is recorded at `home` should be wished by the
         -- team at `home`, not by nobody.
         AND p.campus_id = coalesce(person.campus_id, home)
         AND CASE blast_scope
               WHEN 'department' THEN
                 (person.department_id IS NOT NULL AND p.department_id = person.department_id)
                 OR (person.department_id IS NULL
                     AND p.department_id IS NULL
                     AND lower(btrim(p.department)) = lower(btrim(person.department)))
               ELSE
                 -- No department: the people this person actually works with.
                 p.role::text IN ('admin', 'super_admin', 'community_manager')
                 OR EXISTS (SELECT 1 FROM public.team_memberships m
                             WHERE m.profile_id = p.id AND m.active)
             END
    LOOP
      SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = peer.id;
      IF prefs.hp_updates IS FALSE THEN CONTINUE; END IF;
      FOREACH ch IN ARRAY ARRAY['in_app', 'push'] LOOP
        IF ch = 'push' AND (peer.push_enabled IS FALSE OR prefs.push_enabled IS FALSE) THEN CONTINUE; END IF;
        notice := extensions.uuid_generate_v5(ref, 'birthday_blast:' || peer.id || ':' || ch);
        meta := jsonb_build_object('_dispatch_version', 1, 'reference_type', 'birthday_celebration',
                                   'reference_id', ref, 'celebrant_id', person.id, 'birthday_date', today);
        INSERT INTO public.notifications(id, user_id, type, title, body, channel, action_url, campus_id, reference_id, metadata)
        VALUES (notice, peer.id, 'birthday_blast', 'It''s ' || label || '''s birthday!',
                'Someone on your team has a birthday. Wish ' || label || ' well, or send a little wallet money or HP love.',
                ch, link, home, ref, meta)
        ON CONFLICT DO NOTHING;
        UPDATE public.notification_deliveries
           SET dispatch = jsonb_set(dispatch, '{expires_at}', to_jsonb((today + 1)::timestamp AT TIME ZONE 'Africa/Lagos'))
         WHERE id = notice;
      END LOOP;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('processed', true, 'reference_id', ref, 'hp_awarded', awarded,
                            'legacy_adopted', legacy_count > 0, 'blast_scope', blast_scope);
END
$function$;

-- ---------------------------------------------------------------------------
-- 4. The monthly staff report names everybody too, and says who they are —
--    a team member on the list needs to read as a team member, not as a
--    student the office does not recognise.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_queue_birthday_reports(p_campus uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Lagos')::date;
  campus uuid; people jsonb; n integer := 0;
BEGIN
  FOR campus IN
    SELECT c.id FROM public.campuses c
      JOIN public.system_settings s ON s.campus_id = c.id AND s.key = 'campus_operations_email' AND NOT s.is_public
     WHERE c.is_active AND (p_campus IS NULL OR c.id = p_campus)
       AND coalesce((s.value ->> 'birthday_report')::boolean, true)
  LOOP
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'name', coalesce(nullif(btrim(p.nickname), ''), p.full_name),
             'date', to_char(p.date_of_birth, 'DD Mon'),
             'role', p.role::text,
             'phone', p.phone, 'faculty', p.faculty, 'department', p.department)
           ORDER BY extract(day FROM p.date_of_birth), p.id), '[]')
      INTO people
      FROM public.profiles p
     WHERE p.campus_id = campus AND p.is_active AND p.date_of_birth IS NOT NULL
       AND extract(month FROM p.date_of_birth) = extract(month FROM today);
    PERFORM public.hg_queue_operations_email(
      campus, 'birthday_report', to_char(today, 'YYYY-MM'),
      jsonb_build_object('month', to_char(today, 'FMMonth YYYY'), 'people', people,
                         'count', jsonb_array_length(people)));
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('campuses', n, 'month', to_char(today, 'YYYY-MM'));
END
$function$;

-- ---------------------------------------------------------------------------
-- 5. The same-day miss check, now against the full list.
--    A function that says "nobody is missing" while a whole role is excluded
--    is worse than no check, so it moves with the scan.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_birthday_miss_check(p_day date DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
 WITH d AS (SELECT coalesce(p_day, (now() AT TIME ZONE 'Africa/Lagos')::date) AS day)
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.missing DESC, x.id), '[]') FROM (
   SELECT p.id, p.role::text AS role, public.hg_birthday_campus(p.id) AS campus_id, d.day,
          extract(year FROM d.day)::integer AS birthday_year,
          EXISTS (SELECT 1 FROM public.hp_transactions t
                   WHERE t.user_id = p.id AND t.reference_type = 'birthday' AND t.type = 'earn'
                     AND t.created_at >= date_trunc('year', d.day)::timestamp AT TIME ZONE 'Africa/Lagos') AS paid,
          NOT EXISTS (SELECT 1 FROM public.hp_transactions t
                       WHERE t.user_id = p.id AND t.reference_type = 'birthday' AND t.type = 'earn'
                         AND t.created_at >= date_trunc('year', d.day)::timestamp AT TIME ZONE 'Africa/Lagos') AS missing
     FROM public.profiles p CROSS JOIN d
    WHERE p.is_active AND p.date_of_birth IS NOT NULL
      AND extract(month FROM p.date_of_birth) = extract(month FROM d.day)
      AND extract(day   FROM p.date_of_birth) = extract(day   FROM d.day)
 ) x
$function$;

-- ---------------------------------------------------------------------------
-- 6. The index the old scan relied on excluded everyone but students. Keep it
--    (harmless, and other queries may use it) and add the one the new scan
--    needs, so "everybody" does not mean a sequential scan of every profile
--    on every run.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS profiles_active_birthday_any_role
  ON public.profiles ((extract(month FROM date_of_birth)), (extract(day FROM date_of_birth)), id)
  WHERE is_active AND date_of_birth IS NOT NULL;

REVOKE ALL ON FUNCTION public.hg_birthday_campus(uuid), public.hg_due_birthdays(integer),
              public.hg_process_birthday(uuid, integer), public.hg_queue_birthday_reports(uuid),
              public.hg_birthday_miss_check(date)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_birthday_campus(uuid), public.hg_due_birthdays(integer),
              public.hg_process_birthday(uuid, integer), public.hg_queue_birthday_reports(uuid),
              public.hg_birthday_miss_check(date)
  TO service_role;
