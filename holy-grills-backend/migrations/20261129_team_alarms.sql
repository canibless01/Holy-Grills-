-- ════════════════════════════════════════════════════════════════════════════
-- PART 5 — THE DAILY ALARM
--
-- Two different things, and they must not be confused:
--
--   The alarm     one a day, at a time the member chooses. It is theirs: it
--                 fires before they start, or before they sleep, so that when
--                 it sounds they know to go and do the day's work. Only the
--                 time changes; the system does the rest.
--
--   Notifications three a day, at fixed hours the workspace sets (morning,
--                 afternoon, evening), asking whether the work actually got
--                 done. Those belong to the team rhythm, not to the member.
--
-- This part stores the member's own alarm choice. The phone does the firing:
-- a closed app can only be woken by the operating system's own scheduler, so
-- the app registers this time with Android and re-registers it when the
-- member changes it. Nothing here sends anything by itself.
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.team_alarms (
  profile_id   uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  campus_id    uuid NOT NULL,
  enabled      boolean NOT NULL DEFAULT true,
  -- Minutes after midnight, Lagos time. The whole of a day is allowed: this is
  -- the member's own reminder, not a deadline anybody else chose for them.
  minute_of_day integer NOT NULL DEFAULT 1200 CHECK (minute_of_day BETWEEN 0 AND 1439),
  -- Which days it should sound. Monday to Saturday by default, matching the
  -- working week; a member who works Sunday can say so.
  days         jsonb NOT NULL DEFAULT '[1,2,3,4,5,6]'::jsonb
                 CHECK (jsonb_typeof(days) = 'array'),
  label        text NOT NULL DEFAULT '',
  version      integer NOT NULL DEFAULT 1,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.team_alarms IS
  'One reminder a day, at a time the member picks. Fired by the phone, not by a server job.';

ALTER TABLE public.team_alarms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_alarms FROM PUBLIC, anon, authenticated;

-- ── The member's alarm, and its one write ───────────────────────────────────
-- Read and write live together so the member's own screen can save in one tap
-- and read back exactly what the phone should schedule.
CREATE OR REPLACE FUNCTION public.hg_team_alarm(p_actor uuid, p_data jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE me profiles%ROWTYPE; a team_alarms%ROWTYPE; found_alarm boolean := false;
 in_days jsonb; out_days jsonb; d text;
BEGIN
 IF p_actor IS NULL THEN RETURN '{"error":"invalid"}'; END IF;
 SELECT * INTO me FROM profiles WHERE id = p_actor AND is_active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;

 SELECT * INTO a FROM team_alarms WHERE profile_id = p_actor;
 found_alarm := FOUND;

 -- No payload: read. A member who has never chosen gets the default, not an
 -- error, so the screen always has something to show.
 IF p_data IS NULL THEN
  RETURN jsonb_build_object('enabled', coalesce(a.enabled, true),
   'minute_of_day', coalesce(a.minute_of_day, 1200),
   'days', coalesce(a.days, '[1,2,3,4,5,6]'::jsonb),
   'label', coalesce(a.label, ''),
   'version', coalesce(a.version, 0),
   'saved', found_alarm);
 END IF;

 -- Write. This is the member's own row, so no review and no admin is needed.
 -- Read the incoming days into their own variable: rebuilding in place emptied
 -- the list before it had been read, so a bad day was silently accepted and
 -- every saved alarm came back with no days at all.
 in_days := coalesce(nullif(p_data->'days', 'null'::jsonb), coalesce(a.days, '[1,2,3,4,5,6]'::jsonb));
 IF jsonb_typeof(in_days) <> 'array' THEN
  RETURN '{"error":"invalid"}';
 END IF;
 IF jsonb_array_length(in_days) > 7 THEN
  RETURN '{"error":"invalid"}';
 END IF;
 -- Rebuild from the numbers themselves: anything that is not 1..7 is refused
 -- rather than quietly stored, because a bad day would silently never fire.
 out_days := '[]'::jsonb;
 FOR d IN SELECT DISTINCT jsonb_array_elements_text(in_days) LOOP
  IF d !~ '^[1-7]$' THEN RETURN '{"error":"invalid"}'; END IF;
  out_days := out_days || to_jsonb(d::int);
 END LOOP;
 SELECT coalesce(jsonb_agg(x::int ORDER BY x::int), '[]'::jsonb) INTO out_days FROM jsonb_array_elements_text(out_days) v(x);

 -- Optimistic version, same as every other write in this workspace: two phones
 -- editing at once must not silently overwrite each other.
 IF found_alarm AND (p_data->>'version') IS NOT NULL
    AND a.version IS DISTINCT FROM (p_data->>'version')::int THEN
  RETURN '{"error":"stale"}';
 END IF;

 INSERT INTO team_alarms(profile_id, campus_id, enabled, minute_of_day, days, label, updated_at)
 VALUES(p_actor, me.campus_id,
   coalesce((p_data->>'enabled')::boolean, true),
   coalesce((p_data->>'minute_of_day')::int, 1200),
   out_days,
   left(coalesce(p_data->>'label',''), 120),
   now())
 ON CONFLICT(profile_id) DO UPDATE SET
   enabled = excluded.enabled, minute_of_day = excluded.minute_of_day,
   days = excluded.days, label = excluded.label,
   updated_at = now(), version = team_alarms.version + 1;

 SELECT * INTO a FROM team_alarms WHERE profile_id = p_actor;
 RETURN jsonb_build_object('enabled', a.enabled, 'minute_of_day', a.minute_of_day,
   'days', a.days, 'label', a.label, 'version', a.version, 'saved', true);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR check_violation THEN
 RETURN '{"error":"invalid"}';
END $$;

REVOKE ALL ON FUNCTION public.hg_team_alarm(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_alarm(uuid, jsonb) TO service_role;

-- ── The alarm for a whole campus, for the nightly reminder job ──────────────
-- Only for members who are still active and still on the team. An alarm for
-- somebody who left is a buzz at midnight for no reason.
CREATE OR REPLACE FUNCTION public.hg_team_alarms_due(p_minute integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE today_isodow integer := extract(isodow FROM (now() AT TIME ZONE 'Africa/Lagos'))::int;
BEGIN
 IF p_minute IS NULL OR p_minute < 0 OR p_minute > 1439 THEN RETURN '[]'::jsonb; END IF;
 RETURN coalesce((
  SELECT jsonb_agg(jsonb_build_object('profile_id', a.profile_id, 'campus_id', a.campus_id))
  FROM team_alarms a
  JOIN profiles p ON p.id = a.profile_id AND p.is_active
  JOIN team_memberships m ON m.profile_id = a.profile_id AND m.campus_id = a.campus_id AND m.active
  WHERE a.enabled
    AND a.minute_of_day = p_minute
    -- A day list of numbers, not text, so this reads the same either way.
    AND today_isodow IN (SELECT (jsonb_array_elements_text(a.days))::int)), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.hg_team_alarms_due(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_alarms_due(integer) TO service_role;
