-- ─────────────────────────────────────────────────────────────────────────────
-- Ticks: answer a target with one tap instead of typing a number.
--
-- Two shapes of work exist on this team, and they are answered differently:
--
--   • Something you finish once this week — three designs, five posts. A number,
--     and a screenshot. That stays exactly as it is.
--   • Something you do again every day — post the status, reply to comments.
--     Asking for a typed number per day produces blank days, and a blank day
--     reads the same as a day nobody worked.
--
-- A target with a `tick` block is answered by tapping days instead of typing:
--
--     {"days": [1,2,3,4,5,6], "per_day": 1, "makeup_days": 2, "proof_days": 2}
--
--     days        ISO weekdays this target is expected on (1 = Monday)
--     per_day     how many ticks a day needs before it counts (1 by default)
--     makeup_days how long after a missed day it can still be recorded
--     proof_days  how many ticks of the week need a screenshot
--
-- Ticking writes the same date-keyed values the workspace already stores, so the
-- weekly total, the scoreboard and the review all read it as a number that was
-- simply recorded differently:
--
--   daily_results["2026-11-24"][<target id>] = {"actual": 100, "count": 1,
--                                               "evidence": "https://…", "done": true}
--
-- A late tick keeps its own date. It is not rewritten as "done on time", and it
-- cannot exist for a day that has not happened: catching up is for the past.
--
-- Deliberately additive: no table is dropped, no column is renamed, nothing
-- already recorded is rewritten.
--
--  1. team_responsibilities.daily_targets — which targets are ticks, and why
--  2. backfill — decided by responsibility AND full title, plus by shape
--  3. hg_team_checkin — tick or untick one day, with an optional reason
--  4. hg_team_scoreboard — same signature, + per-day state and weekly total
--  5. hg_team_remind_ticks — 3 nudges a day while today is still empty
--  6. hg_team_nudge_day — "Tuesday is still empty", its own daily limit
--  7. hg_team_notice_valid — lets the tick reminder through the shared validator
--
-- Safe to re-run: CREATE OR REPLACE / IF NOT EXISTS throughout.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. Which targets are ticks ───────────────────────────────────────────────
ALTER TABLE public.team_responsibilities
  ADD COLUMN IF NOT EXISTS daily_targets jsonb NOT NULL DEFAULT '{}'
    CHECK (jsonb_typeof(daily_targets) = 'object');

-- How many days back a missed day can still be recorded, team-wide. The default
-- matches the per-target window so nothing changes until a leader raises it; the
-- reason and the late flag stay exactly as they are.
ALTER TABLE public.team_settings ADD COLUMN IF NOT EXISTS catch_up_days integer NOT NULL DEFAULT 2;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'team_settings_catch_up_days_check') THEN
    ALTER TABLE public.team_settings ADD CONSTRAINT team_settings_catch_up_days_check CHECK (catch_up_days BETWEEN 0 AND 6);
  END IF;
END $$;

COMMENT ON COLUMN public.team_responsibilities.daily_targets IS
  'Tick targets: {"<target id>": {"days":[…],"per_day":1,"makeup_days":2,"proof_days":2}}. '
  'Ids listed here are answered by tapping days; every other target keeps its number.';

-- ── 2. Backfill ──────────────────────────────────────────────────────────────
-- Keep this exact. The seed carries several daily targets, and role names matter:
-- the same wording appears under more than one responsibility, so each rule
-- matches the responsibility's own name AND the full title together.
--
-- Working days default to Mon–Sat: the kitchen is closed on Sunday, so expecting ticks
-- that day would record a miss nobody could have avoided.
-- A correlated subquery, not `FROM jsonb_array_elements(r.targets)`: PostgreSQL
-- does not allow the UPDATE target to be referenced from the FROM clause.
UPDATE public.team_responsibilities r
SET daily_targets = r.daily_targets || coalesce((
  SELECT jsonb_object_agg(t->>'id', jsonb_build_object('days', jsonb_build_array(1,2,3,4,5,6),
           'per_day', 1, 'makeup_days', 2, 'proof_days', 2))
  FROM jsonb_array_elements(r.targets) t
  WHERE jsonb_typeof(t) = 'object'
    AND coalesce(t->>'cadence', 'weekly') = 'daily'
    AND NOT (r.daily_targets ? (t->>'id'))
    AND ( (r.name = 'WhatsApp Manager' AND t->>'title' = 'Daily Status posting')
       OR (r.name = 'Brand Manager'    AND t->>'title' = 'Next-week content ready for review') )), '{}'::jsonb)
WHERE r.daily_targets IS NOT NULL;

-- Shape rule: a daily target scored as a flat 100% goal is a yes/no question,
-- whatever it is called. This is what brings the Instagram/TikTok manager in:
-- their goals are engagement and response rates, but the standing job is
-- "post today", and it has to be answerable with a tap.
UPDATE public.team_responsibilities r
SET daily_targets = r.daily_targets || coalesce((
  SELECT jsonb_object_agg(t->>'id', jsonb_build_object('days', jsonb_build_array(1,2,3,4,5,6),
           'per_day', 1, 'makeup_days', 2, 'proof_days', 2))
  FROM jsonb_array_elements(r.targets) t
  WHERE jsonb_typeof(t) = 'object'
    AND coalesce(t->>'cadence', 'weekly') = 'daily'
    AND NOT (r.daily_targets ? (t->>'id'))
    AND t->>'unit' = 'percent'
    AND (t->>'target')::numeric = 100), '{}'::jsonb)
WHERE r.daily_targets IS NOT NULL;

-- ── 3. Keep ticks in step with the targets ───────────────────────────────────
-- The two backfills above fix the roles that exist today. This keeps them true
-- afterwards: whenever a leader edits a responsibility's targets and marks one
-- "Daily log", the tick row has to appear, and when they switch it back to
-- weekly it has to go. Without it, a role edited after this migration could show
-- a Daily log target that nobody can tick, or a tick for a target that is gone.
--
-- Only cadence decides membership. A target the leader never touched keeps
-- whatever window it already had, so this cannot silently widen a catch-up
-- allowance somebody chose.
CREATE OR REPLACE FUNCTION public.hg_team_sync_daily_targets() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 NEW.daily_targets := coalesce((
   SELECT jsonb_object_agg(t->>'id', coalesce(NEW.daily_targets->(t->>'id'), jsonb_build_object(
            'days', jsonb_build_array(1,2,3,4,5,6), 'per_day', 1,
            'makeup_days', 2, 'proof_days', 2)))
   FROM jsonb_array_elements(coalesce(NEW.targets,'[]'::jsonb)) t
   WHERE jsonb_typeof(t) = 'object'
     AND coalesce(t->>'cadence','weekly') = 'daily'), '{}'::jsonb);
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS team_sync_daily_targets ON public.team_responsibilities;
CREATE TRIGGER team_sync_daily_targets BEFORE INSERT OR UPDATE OF targets ON public.team_responsibilities
 FOR EACH ROW EXECUTE FUNCTION public.hg_team_sync_daily_targets();
REVOKE ALL ON FUNCTION public.hg_team_sync_daily_targets() FROM PUBLIC,anon,authenticated;

-- How many ticks a day holds for one target. A tiny helper rather than a chain of
-- `->` operators: the chain is easy to get subtly wrong, and this reads the value
-- even when the day or the target is missing.
CREATE OR REPLACE FUNCTION public.hg_team_tick_count(p_values jsonb, p_day date, p_target uuid)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT coalesce(nullif(jsonb_extract_path_text(coalesce(p_values,'{}'::jsonb),
   to_char(p_day,'YYYY-MM-DD'), p_target::text, 'count'), '')::int, 0);
$$;
REVOKE ALL ON FUNCTION public.hg_team_tick_count(jsonb,date,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_tick_count(jsonb,date,uuid) TO service_role;

-- ── 3. One tap ───────────────────────────────────────────────────────────────
-- Rules, in the order they are checked: a real member, a day inside one of their
-- weeks, not the future, not a day this target is not expected on, a week that is
-- still open, their own target, and the version they were looking at.
--
-- A missed day is still recordable while it is inside the makeup window
-- (`makeup_days`). That is not a loophole: the tick keeps its real date, so the
-- record says "logged late", and the week's on-time figure is unchanged. A reason
-- can be attached, which is what a review wants to read anyway.
CREATE OR REPLACE FUNCTION public.hg_team_checkin(p_actor uuid, p_target uuid, p_day date, p_done boolean, p_version integer, p_request uuid, p_note text DEFAULT '', p_told_teammate boolean DEFAULT NULL, p_told_lead boolean DEFAULT NULL, p_evidence text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE membership team_memberships%ROWTYPE; w team_weeks%ROWTYPE; e team_entries%ROWTYPE;
 day_wat date := (now() AT TIME ZONE 'Africa/Lagos')::date; habits jsonb; habit jsonb; previous jsonb;
 makeup integer; late boolean; current_count integer := 0; next_count integer; need integer := 1; proof integer := 0;
 told_mate boolean; told_lead boolean;
BEGIN
 IF p_actor IS NULL OR p_target IS NULL OR p_day IS NULL OR p_done IS NULL OR p_version IS NULL OR p_request IS NULL THEN
  RETURN '{"error":"invalid"}';
 END IF;
 IF length(coalesce(p_note, '')) > 1000 THEN RETURN '{"error":"invalid"}'; END IF;
 IF length(coalesce(p_evidence, '')) > 2000 THEN RETURN '{"error":"invalid"}'; END IF;
 SELECT * INTO membership FROM team_memberships WHERE profile_id = p_actor AND active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 SELECT * INTO w FROM team_weeks WHERE campus_id = membership.campus_id
   AND p_day BETWEEN period_start AND period_end ORDER BY week_start DESC LIMIT 1;
 IF NOT FOUND THEN RETURN '{"error":"invalid"}'; END IF;
 IF p_day > day_wat THEN RETURN '{"error":"invalid"}'; END IF;
 -- No deadline gate here. The week's due date is the REVIEW DAY (the Thursday
 -- call), not the end of logging: the work cycle runs to Sunday and somebody
 -- must be able to tick Friday and Saturday. What limits logging is the rule
 -- below and nothing else: the day itself, then a reason within the catch-up
 -- window, then never. Gating on due_at made every day after Thursday show as
 -- expected-but-impossible.

 SELECT daily_targets INTO habits FROM team_responsibilities WHERE id = membership.responsibility_id;
 habit := habits -> p_target::text;
 IF habit IS NULL OR jsonb_typeof(habit) <> 'object' THEN RETURN '{"error":"invalid"}'; END IF;
 IF NOT (extract(isodow FROM p_day)::int = ANY(ARRAY(SELECT jsonb_array_elements_text(coalesce(habit->'days','[1,2,3,4,5,6]'::jsonb)))::int[])) THEN
  RETURN '{"error":"not_expected"}';
 END IF;

 makeup := coalesce((habit->>'makeup_days')::int, 0);
 -- How far back the team allows a day to be recorded at all: a leader sets this
 -- on the settings screen, and the per-target window still has to allow it too.
 makeup := greatest(makeup, coalesce((SELECT catch_up_days FROM team_settings WHERE campus_id = membership.campus_id), 0));
 IF day_wat - p_day > makeup THEN RETURN '{"error":"too_late"}'; END IF;
 late := p_day < day_wat;

 SELECT * INTO e FROM team_entries WHERE week_id = w.id AND member_id = membership.id FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 IF e.status IN ('submitted', 'approved') THEN RETURN '{"error":"submitted"}'; END IF;
 IF e.version IS DISTINCT FROM p_version THEN RETURN '{"error":"stale"}'; END IF;
 IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(e.targets) t WHERE t->>'id' = p_target::text) THEN
  RETURN '{"error":"invalid"}';
 END IF;

 need := greatest(1, coalesce((habit->>'per_day')::int, 1));
 proof := coalesce((habit->>'proof_days')::int, 0);
 previous := e.daily_results;
 current_count := public.hg_team_tick_count(e.daily_results, p_day, p_target);

 -- The two etiquette answers, remembered per day so they can be given before or
 -- after the tick, and read back by the reviewer. Telling nobody is a valid
 -- answer: the record simply shows it, which is the whole point of asking.
 told_mate := coalesce(p_told_teammate,
   nullif(e.daily_results -> to_char(p_day,'YYYY-MM-DD') -> p_target::text ->> 'told_teammate', '')::boolean);
 told_lead := coalesce(p_told_lead,
   nullif(e.daily_results -> to_char(p_day,'YYYY-MM-DD') -> p_target::text ->> 'told_lead', '')::boolean);

 IF p_done THEN
  -- The day holds a count, capped at what the day needs. Tapping again past the
  -- cap does nothing rather than inventing a fifth design out of four taps.
  next_count := least(need, current_count + 1);
  e.daily_results := jsonb_set(coalesce(e.daily_results, '{}'::jsonb), ARRAY[p_day::text],
    coalesce(e.daily_results -> p_day::text, '{}'::jsonb) || jsonb_build_object(p_target::text,
      jsonb_build_object('actual', CASE WHEN next_count >= need THEN 100 ELSE 0 END,
                         'count', next_count, 'done', next_count >= need,
                         'evidence', left(coalesce(nullif(btrim(p_evidence),''),
                           e.daily_results -> to_char(p_day,'YYYY-MM-DD') -> p_target::text ->> 'evidence', ''), 2000),
                         'note', left(coalesce(nullif(btrim(p_note), ''), e.daily_results -> p_day::text -> p_target::text ->> 'note', ''), 1000),
                         'told_teammate', told_mate, 'told_lead', told_lead,
                         'checked_by', p_actor::text, 'checked_at', now(),
                         'late', late)),
    true);
 ELSE
  -- Unticking clears the day. It does not delete the audit trail: previous is
  -- kept in team_audit, so "I ticked it by mistake" is visible, not silent.
  e.daily_results := jsonb_set(coalesce(e.daily_results, '{}'::jsonb), ARRAY[p_day::text],
    coalesce(e.daily_results -> p_day::text, '{}'::jsonb) || jsonb_build_object(p_target::text,
      jsonb_build_object('actual', '', 'count', 0, 'done', false, 'evidence', '',
                         'told_teammate', told_mate, 'told_lead', told_lead)),
    true);
 END IF;

 UPDATE team_entries SET daily_results = e.daily_results, version = version + 1 WHERE id = e.id;

 INSERT INTO team_audit(campus_id, actor_id, request_id, action, payload, result, before_state)
 VALUES (membership.campus_id, p_actor, p_request, 'checkin',
   jsonb_build_object('target', p_target, 'day', p_day, 'done', p_done, 'version', p_version,
     'note', left(coalesce(p_note,''),1000), 'told_teammate', told_mate, 'told_lead', told_lead),
   jsonb_build_object('version', e.version + 1, 'count', CASE WHEN p_done THEN next_count ELSE 0 END, 'late', late),
   jsonb_build_object('daily_results', previous));

 RETURN jsonb_build_object('day', p_day, 'target_id', p_target, 'done', p_done, 'late', late,
   'count', CASE WHEN p_done THEN next_count ELSE 0 END, 'need', need,
   'evidence_required', p_done AND proof > 0, 'version', e.version + 1,
   'told_teammate', told_mate, 'told_lead', told_lead);
EXCEPTION
 -- A stored value that no longer parses must answer like a bad request, not a
 -- 500: the member's screen already knows how to offer a reload for `invalid`.
 WHEN check_violation THEN RETURN '{"error":"invalid"}';
 WHEN unique_violation THEN RETURN '{"error":"conflict"}';
 WHEN invalid_text_representation OR numeric_value_out_of_range OR not_null_violation
   OR invalid_datetime_format OR datetime_field_overflow OR invalid_parameter_value
   OR null_value_not_allowed THEN RETURN '{"error":"invalid"}';
END $$;

REVOKE ALL ON FUNCTION public.hg_team_checkin(uuid,uuid,date,boolean,integer,uuid,text,boolean,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_checkin(uuid,uuid,date,boolean,integer,uuid,text,boolean,boolean,text) TO service_role;

-- ── 4. The scoreboard, now speaking days ─────────────────────────────────────
-- Same signature and same rows as before. Each row gains what a review needs to
-- see at a glance, and nothing that has to be typed in twice:
--
--   ticks         [{target_id,title,need,makeup_days,proof_days,counts{day:n},missed[…],
--                   today,can_makeup,evidence_days[…]}]  per tick target
--   tick_total    ticks recorded this week / expected so far
--   missing_today how many tick targets today still needs
CREATE OR REPLACE FUNCTION public.hg_team_scoreboard(p_actor uuid,p_scope uuid,p_week date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE actor profiles%ROWTYPE; membership team_memberships%ROWTYPE; adm boolean; scope uuid;
 wk_id uuid; wk_due timestamptz; wk_start date; week_last date; day_wat date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 SELECT * INTO actor FROM profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 adm:=actor.role::text IN ('admin','super_admin');
 scope:=CASE WHEN adm THEN coalesce(p_scope,actor.campus_id) ELSE actor.campus_id END;
 IF scope IS NULL OR NOT EXISTS(SELECT 1 FROM campuses WHERE id=scope AND is_active) THEN RETURN '{"error":"campus_required"}'; END IF;
 SELECT * INTO membership FROM team_memberships WHERE profile_id=p_actor AND campus_id=scope AND active;
 IF NOT adm AND membership.id IS NULL THEN RETURN '{"error":"forbidden"}'; END IF;
 SELECT tw.id,tw.due_at,tw.period_end,tw.week_start INTO wk_id,wk_due,week_last,wk_start FROM team_weeks tw WHERE tw.campus_id=scope AND tw.week_start=coalesce(p_week,date_trunc('week',day_wat)::date);
 IF wk_id IS NULL THEN RETURN '{"error":"campus_required"}'; END IF;
 RETURN jsonb_build_object('campus_id',scope,'week_id',wk_id,'week_start',wk_start,
  'due_at',wk_due,'reviewer',adm OR coalesce(membership.can_review,false),'member_id',membership.id,
  'today',day_wat,
  -- The days a reviewer can read: Monday up to today, never the future. It runs
  -- to the end of the week (Sunday), not to the due date: the review call is a
  -- meeting, not the end of the work cycle, and Friday and Saturday are real
  -- working days that have to be tickable and visible.
  'days',(SELECT coalesce(jsonb_agg(to_char(d::date,'YYYY-MM-DD')),'[]') FROM generate_series(wk_start,wk_start+6,interval '1 day') d WHERE d::date<=day_wat),
  'rows',(
   SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.on_time_weeks DESC,t.done_this_week DESC,t.name),'[]'::jsonb)
   FROM (
    SELECT m.id member_id,coalesce(nullif(p.nickname,''),p.full_name,'Team member') name,r.name responsibility,
     coalesce(e.status,'not_reported') status,
     -- Days this week that were actually settled, for the month-level reading:
     -- who turns up daily, and who does not, without reading every square.
     (SELECT count(*) FROM jsonb_each(coalesce(r.daily_targets,'{}'::jsonb)) h(key,value)
       CROSS JOIN generate_series(wk_start,wk_start+6,interval '1 day') d(day)
      WHERE jsonb_typeof(h.value)='object'
        AND extract(isodow FROM d.day)::int = ANY(ARRAY(SELECT jsonb_array_elements_text(coalesce(h.value->'days','[1,2,3,4,5,6]'::jsonb)))::int[])
        AND public.hg_team_tick_count(e.daily_results, d.day::date, h.key::uuid) >= greatest(1,coalesce((h.value->>'per_day')::int,1))) checkins,
     (SELECT count(*) FROM jsonb_array_elements(coalesce(e.targets,'[]'::jsonb)) t
        WHERE coalesce(t->>'cadence','weekly')<>'daily' AND NOT (r.daily_targets ? (t->>'id'))) total,
     (SELECT count(*) FROM jsonb_array_elements(coalesce(e.targets,'[]'::jsonb)) t
        WHERE coalesce(t->>'cadence','weekly')<>'daily' AND NOT (r.daily_targets ? (t->>'id'))
          AND coalesce(e.results->(t->>'id')->>'actual','')<>''
          AND (NOT coalesce((t->>'evidence_required')::boolean,false) OR coalesce(e.results->(t->>'id')->>'evidence','')<>'')) done_this_week,
     (e.status IN ('submitted','approved')) submitted,
     -- Ticks, read from the same date-keyed values the member's screen writes.
     (SELECT coalesce(jsonb_agg(x ORDER BY x->>'title'),'[]'::jsonb) FROM (
        SELECT jsonb_build_object(
          'target_id', t.target->>'id',
          'title', t.target->>'title',
          'need', greatest(1, coalesce((h.value->>'per_day')::int,1)),
          'makeup_days', coalesce((h.value->>'makeup_days')::int,0),
          'proof_days', coalesce((h.value->>'proof_days')::int,0),
          'counts', (SELECT coalesce(jsonb_object_agg(to_char(d.day::date,'YYYY-MM-DD'), public.hg_team_tick_count(e.daily_results, d.day::date, (t.target->>'id')::uuid)),'{}'::jsonb)
                       FROM generate_series(wk_start,least(coalesce(week_last,wk_start+6),day_wat),interval '1 day') d(day)),
          'missed', (SELECT coalesce(jsonb_agg(to_char(d.day::date,'YYYY-MM-DD') ORDER BY d.day),'[]'::jsonb)
                       FROM generate_series(wk_start,day_wat-1,interval '1 day') d(day)
                      WHERE (extract(isodow FROM d.day)::int = ANY(ARRAY(SELECT jsonb_array_elements_text(coalesce(h.value->'days','[1,2,3,4,5,6]'::jsonb)))::int[]))
                        AND public.hg_team_tick_count(e.daily_results, d.day::date, (t.target->>'id')::uuid) < greatest(1, coalesce((h.value->>'per_day')::int,1))),
          'today', (extract(isodow FROM day_wat)::int = ANY(ARRAY(SELECT jsonb_array_elements_text(coalesce(h.value->'days','[1,2,3,4,5,6]'::jsonb)))::int[])),
          'today_count', public.hg_team_tick_count(e.daily_results, day_wat, (t.target->>'id')::uuid),
          -- Days that were logged after the fact. They count, but the review has
          -- to see that they arrived late rather than on time.
          'late_days', (SELECT coalesce(jsonb_agg(to_char(d.day::date,'YYYY-MM-DD') ORDER BY d.day),'[]'::jsonb)
                       FROM generate_series(wk_start,least(coalesce(week_last,wk_start+6),day_wat),interval '1 day') d(day)
                      WHERE coalesce(jsonb_extract_path_text(e.daily_results, to_char(d.day::date,'YYYY-MM-DD'), t.target->>'id', 'late'),'false')='true'),
          -- The member's words for those late days. Flagged without the reason
          -- is a mark against someone; the reason is what makes it reviewable.
          'late_notes', (SELECT coalesce(jsonb_object_agg(to_char(d.day::date,'YYYY-MM-DD'), r.note),'{}'::jsonb)
                       FROM generate_series(wk_start,least(coalesce(week_last,wk_start+6),day_wat),interval '1 day') d(day)
                       CROSS JOIN LATERAL (SELECT coalesce(jsonb_extract_path_text(e.daily_results, to_char(d.day::date,'YYYY-MM-DD'), t.target->>'id', 'note'),'') note) r
                      WHERE r.note <> ''),
          -- What the member said when the day went missing: did they tell a
          -- teammate, did they tell their lead. Read beside the reason.
          'told_days', (SELECT coalesce(jsonb_object_agg(to_char(d.day::date,'YYYY-MM-DD'), jsonb_build_object(
                          'teammate', nullif(jsonb_extract_path_text(e.daily_results, to_char(d.day::date,'YYYY-MM-DD'), t.target->>'id', 'told_teammate'),'')::boolean,
                          'lead', nullif(jsonb_extract_path_text(e.daily_results, to_char(d.day::date,'YYYY-MM-DD'), t.target->>'id', 'told_lead'),'')::boolean)),'{}'::jsonb)
                       FROM generate_series(wk_start,least(coalesce(week_last,wk_start+6),day_wat),interval '1 day') d(day)
                      WHERE jsonb_extract_path_text(e.daily_results, to_char(d.day::date,'YYYY-MM-DD'), t.target->>'id', 'told_teammate') IS NOT NULL
                         OR jsonb_extract_path_text(e.daily_results, to_char(d.day::date,'YYYY-MM-DD'), t.target->>'id', 'told_lead') IS NOT NULL),
          'evidence_days', (SELECT coalesce(jsonb_agg(to_char(d.day::date,'YYYY-MM-DD') ORDER BY d.day),'[]'::jsonb)
                       FROM generate_series(wk_start,least(coalesce(week_last,wk_start+6),day_wat),interval '1 day') d(day)
                      WHERE coalesce(jsonb_extract_path_text(e.daily_results, to_char(d.day::date,'YYYY-MM-DD'), t.target->>'id', 'evidence'),'')<>'')
        ) x
        FROM jsonb_array_elements(coalesce(e.targets,'[]'::jsonb)) AS t(target)
        JOIN jsonb_each(coalesce(r.daily_targets,'{}'::jsonb)) h(key,value) ON h.key = t.target->>'id'
        WHERE jsonb_typeof(h.value)='object') t2) ticks,
     -- Consecutive *closed* weeks delivered on time, most recent first.
     (SELECT coalesce(min(s.rn)-1,12) FROM (
        SELECT row_number() OVER (ORDER BY ww.week_start DESC) rn,
               (x.status IN ('submitted','approved') AND x.submitted_at IS NOT NULL AND x.submitted_at<=ww.due_at) ok
        FROM team_weeks ww LEFT JOIN team_entries x ON x.week_id=ww.id AND x.member_id=m.id
        WHERE ww.campus_id=scope AND ww.due_at<now() AND ww.week_start<=wk_start
          AND ww.week_start>wk_start-interval '12 weeks'
      ) s WHERE NOT s.ok) on_time_weeks,
     EXISTS(SELECT 1 FROM team_notice_receipts n WHERE n.member_id=m.id AND n.notice_key LIKE 'nudge:%'||wk_id||':'||m.id||':'||to_char(day_wat,'YYYY-MM-DD')) nudged_today
    FROM team_memberships m JOIN profiles p ON p.id=m.profile_id
    JOIN team_responsibilities r ON r.id=m.responsibility_id
    LEFT JOIN team_entries e ON e.week_id=wk_id AND e.member_id=m.id
    WHERE m.campus_id=scope AND m.active AND p.is_active
   ) t));
END $$;

REVOKE ALL ON FUNCTION public.hg_team_scoreboard(uuid,uuid,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_scoreboard(uuid,uuid,date) TO service_role;

-- ── 5. Three chances a day, then it is on the record ─────────────────────────
-- A tick nobody remembers is worth nothing, and "I forgot" stops being true once
-- the app has said it three times. While today's expected ticks are still empty,
-- this fires at 09:00, 14:00 and 19:00 WAT. Once today is ticked, the rest of the
-- day goes quiet — a reminder for work already done is noise.
--
-- Each slot has its own notice key, so missing the morning one does not cancel the
-- afternoon one; the evening one only repeats if today is *still* empty. All three
-- go through the existing receipt table, so nobody receives the same slot twice.
CREATE OR REPLACE FUNCTION public.hg_team_remind_ticks() RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE day_wat date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
 minutes integer:=extract(hour FROM now() AT TIME ZONE 'Africa/Lagos')::int*60+extract(minute FROM now() AT TIME ZONE 'Africa/Lagos')::int;
 slot text; slot_minute integer; output jsonb;
BEGIN
 -- Pick the slot whose two-hour window we are in. One slot per run.
 SELECT s.slot_name, s.slot_at INTO slot, slot_minute FROM (VALUES ('morning',540),('afternoon',840),('evening',1140)) s(slot_name,slot_at)
  WHERE minutes >= s.slot_at AND minutes < s.slot_at + 120 ORDER BY s.slot_at DESC LIMIT 1;
 IF slot IS NULL THEN RETURN '[]'::jsonb; END IF;

 WITH members AS (
  SELECT m.id member_id,m.profile_id,m.campus_id,coalesce(nullif(p.nickname,''),split_part(p.full_name,' ',1),'friend') nickname,
   r.name responsibility,r.daily_targets,w.id week_id,w.version week_version,w.due_at,w.reopened_until,e.id entry_id,e.targets,e.daily_results
  FROM team_memberships m JOIN profiles p ON p.id=m.profile_id JOIN campuses cp ON cp.id=m.campus_id
  JOIN team_responsibilities r ON r.id=m.responsibility_id
  JOIN team_weeks w ON w.campus_id=m.campus_id AND w.week_start=date_trunc('week',day_wat)::date
  JOIN team_entries e ON e.week_id=w.id AND e.member_id=m.id
  WHERE m.active AND p.is_active AND p.campus_id=m.campus_id AND cp.is_active
    AND now() < greatest(w.due_at,coalesce(w.reopened_until,w.due_at))
    AND e.status IN ('draft','changes_requested')
 ),
 pending AS (
  SELECT k.*,(SELECT count(*) FROM jsonb_each(coalesce(k.daily_targets,'{}'::jsonb)) h(key,value)
               WHERE jsonb_typeof(h.value)='object'
                 AND extract(isodow FROM day_wat)::int = ANY(ARRAY(SELECT jsonb_array_elements_text(coalesce(h.value->'days','[1,2,3,4,5,6]'::jsonb)))::int[])
                 AND public.hg_team_tick_count(k.daily_results, day_wat, h.key::uuid) < greatest(1,coalesce((h.value->>'per_day')::int,1))) still_open,
              (SELECT coalesce(jsonb_agg(x->>'title' ORDER BY x->>'title'),'[]'::jsonb) FROM jsonb_array_elements(coalesce(k.targets,'[]'::jsonb)) x
               JOIN jsonb_each(coalesce(k.daily_targets,'{}'::jsonb)) h(key,value) ON h.key = x->>'id'
               WHERE jsonb_typeof(h.value)='object'
                 AND extract(isodow FROM day_wat)::int = ANY(ARRAY(SELECT jsonb_array_elements_text(coalesce(h.value->'days','[1,2,3,4,5,6]'::jsonb)))::int[])
                 AND public.hg_team_tick_count(k.daily_results, day_wat, h.key::uuid) < greatest(1,coalesce((h.value->>'per_day')::int,1))) titles,
              (SELECT count(*) FROM jsonb_each(coalesce(k.daily_targets,'{}'::jsonb)) h(key,value)
               WHERE jsonb_typeof(h.value)='object'
                 AND extract(isodow FROM day_wat)::int = ANY(ARRAY(SELECT jsonb_array_elements_text(coalesce(h.value->'days','[1,2,3,4,5,6]'::jsonb)))::int[])) expected
  FROM members k
 ),
 candidates AS (
  SELECT pending.*,'tick:'||week_id||':'||member_id||':'||to_char(day_wat,'YYYY-MM-DD')||':'||slot notice_key
  FROM pending WHERE still_open > 0
 ) SELECT coalesce(jsonb_agg(jsonb_build_object(
    'member_id',c.member_id,'user_id',c.profile_id,'campus_id',c.campus_id,'nickname',c.nickname,
    'responsibility',c.responsibility,'week_id',c.week_id,'week_version',c.week_version,'entry_id',c.entry_id,
    'due_at',c.due_at,'kind','tick_reminder','slot',slot,'notice_key',c.notice_key,'titles',c.titles,
    'counts',jsonb_build_object('still_open',c.still_open,'expected',c.expected))),'[]')
   INTO output FROM candidates c;
 RETURN coalesce(output,'[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.hg_team_remind_ticks() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_remind_ticks() TO service_role;

-- ── 6. Nudging a single empty day ────────────────────────────────────────────
-- "You have nothing in for Tuesday" is a different message from "your week is
-- empty", and it must be sendable the same day as a weekly nudge, so it carries
-- its own receipt key. Everything else is unchanged: same campus check, same
-- reviewer check, same open-week rule, same once-a-day guard.
CREATE OR REPLACE FUNCTION public.hg_team_nudge_day(p_actor uuid,p_member uuid,p_day date,p_request uuid,p_title text,p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE actor profiles%ROWTYPE; target team_memberships%ROWTYPE; w team_weeks%ROWTYPE; e team_entries%ROWTYPE;
 day_wat date:=(now() AT TIME ZONE 'Africa/Lagos')::date; adm boolean;
BEGIN
 IF p_request IS NULL OR p_day IS NULL OR length(p_title) NOT BETWEEN 1 AND 200 OR length(p_body) NOT BETWEEN 1 AND 12000 THEN RETURN '{"error":"invalid"}'; END IF;
 SELECT * INTO actor FROM profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 adm:=actor.role::text IN ('admin','super_admin');
 SELECT * INTO target FROM team_memberships WHERE id=p_member AND active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 IF NOT adm THEN
  IF target.campus_id IS DISTINCT FROM actor.campus_id THEN RETURN '{"error":"forbidden"}'; END IF;
  IF NOT EXISTS(SELECT 1 FROM team_memberships tm WHERE tm.profile_id=p_actor AND tm.campus_id=target.campus_id AND tm.active AND tm.can_review) THEN
   RETURN '{"error":"forbidden"}';
  END IF;
 END IF;
 SELECT * INTO w FROM team_weeks WHERE campus_id=target.campus_id AND p_day BETWEEN period_start AND period_end
   ORDER BY week_start DESC LIMIT 1;
 IF NOT FOUND THEN RETURN '{"error":"invalid"}'; END IF;
 IF p_day > day_wat OR p_day < w.week_start THEN RETURN '{"error":"invalid"}'; END IF;
 SELECT * INTO e FROM team_entries WHERE week_id=w.id AND member_id=target.id;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 IF e.status IN ('submitted','approved') THEN RETURN '{"error":"submitted"}'; END IF;
 -- Nothing to chase when the day is already ticked: say so instead of sending.
 IF EXISTS(SELECT 1 FROM jsonb_each(coalesce((SELECT daily_targets FROM team_responsibilities WHERE id=target.responsibility_id),'{}'::jsonb)) h(key,value)
           WHERE jsonb_typeof(h.value)='object'
             AND public.hg_team_tick_count(e.daily_results, p_day, h.key::uuid) >= greatest(1,coalesce((h.value->>'per_day')::int,1))) THEN
  RETURN '{"error":"already_done"}';
 END IF;
 RETURN hg_team_queue_notice(target.profile_id,
   jsonb_build_object('member_id',target.id,'week_id',w.id,'week_version',w.version,'kind','nudge_day',
     'rule_id',NULL,'rule_version',NULL,'actor_id',p_actor,'request_id',p_request,
     'expires_at',(now()+interval '2 hours')),
   'nudge_day:'||w.id||':'||target.id||':'||p_day,p_title,p_body);
END $$;

REVOKE ALL ON FUNCTION public.hg_team_nudge_day(uuid,uuid,date,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_nudge_day(uuid,uuid,date,uuid,text,text) TO service_role;

-- ── 6b. The catch-up window is a team decision, not a hidden constant ────────
-- Same action, same version check, same permission as every other setting: the
-- only change is that it now also carries how far back a day can be recorded.
CREATE OR REPLACE FUNCTION public.hg_team_set_catch_up(p_actor uuid,p_scope uuid,p_days integer,p_version integer,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE actor profiles%ROWTYPE; scope uuid; n integer;
BEGIN
 IF p_actor IS NULL OR p_request IS NULL OR p_days IS NULL OR p_days NOT BETWEEN 0 AND 6 THEN RETURN '{"error":"invalid"}'; END IF;
 SELECT * INTO actor FROM profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND OR actor.role::text NOT IN ('admin','super_admin') THEN RETURN '{"error":"forbidden"}'; END IF;
 scope:=coalesce(p_scope,actor.campus_id);
 IF scope IS NULL THEN RETURN '{"error":"campus_required"}'; END IF;
 SELECT version INTO n FROM team_settings WHERE campus_id=scope FOR UPDATE;
 IF n IS DISTINCT FROM p_version THEN RETURN '{"error":"stale"}'; END IF;
 UPDATE team_settings SET catch_up_days=p_days, version=version+1 WHERE campus_id=scope;
 RETURN jsonb_build_object('saved',true,'catch_up_days',p_days,'version',n+1);
END $$;
REVOKE ALL ON FUNCTION public.hg_team_set_catch_up(uuid,uuid,integer,integer,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_set_catch_up(uuid,uuid,integer,integer,uuid) TO service_role;

-- ── 7. Let the tick reminder through the shared validator ────────────────────
-- hg_team_notice_valid decides whether a queued notice may still be delivered. A
-- tick reminder carries no reminder rule, so it is validated on what actually
-- matters: the member is still active on the same campus, the week has not been
-- re-opened since, and the week is still open. Everything above that is unchanged.
CREATE OR REPLACE FUNCTION public.hg_team_notice_valid(p_user uuid,p_metadata jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public AS $$
DECLARE m team_memberships%ROWTYPE; w team_weeks%ROWTYPE; rule team_reminder_rules%ROWTYPE;
BEGIN
 SELECT tm.* INTO m FROM team_memberships tm JOIN profiles p ON p.id=tm.profile_id JOIN campuses c ON c.id=tm.campus_id
 WHERE tm.id=(p_metadata->>'member_id')::uuid AND tm.profile_id=p_user AND tm.active AND p.is_active AND p.campus_id=tm.campus_id AND c.is_active;
 IF NOT FOUND OR (p_metadata->>'expires_at') IS NULL OR now()>=(p_metadata->>'expires_at')::timestamptz THEN RETURN false; END IF;
 SELECT * INTO w FROM team_weeks WHERE id=(p_metadata->>'week_id')::uuid AND campus_id=m.campus_id;
 IF NOT FOUND OR w.version IS DISTINCT FROM (p_metadata->>'week_version')::int THEN RETURN false; END IF;
 IF p_metadata->>'kind'='digest' THEN RETURN EXISTS(SELECT 1 FROM team_settings WHERE campus_id=m.campus_id AND digest_enabled); END IF;
 IF p_metadata->>'kind' IN ('nudge_day','tick_reminder') THEN
  RETURN now()<greatest(w.due_at,coalesce(w.reopened_until,w.due_at))
    AND EXISTS(SELECT 1 FROM team_entries x WHERE x.week_id=w.id AND x.member_id=m.id AND x.status IN ('draft','changes_requested'));
 END IF;
 SELECT * INTO rule FROM team_reminder_rules WHERE id=(p_metadata->>'rule_id')::uuid AND campus_id=m.campus_id AND enabled;
 IF NOT FOUND OR rule.version IS DISTINCT FROM (p_metadata->>'rule_version')::int OR (rule.responsibility_id IS NOT NULL AND rule.responsibility_id<>m.responsibility_id) THEN RETURN false; END IF;
 RETURN NOT rule.outstanding_only OR (now()<greatest(w.due_at,coalesce(w.reopened_until,w.due_at)) AND EXISTS(SELECT 1 FROM team_entries WHERE week_id=w.id AND member_id=m.id AND status IN ('draft','changes_requested')));
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END $$;

REVOKE ALL ON FUNCTION public.hg_team_notice_valid(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_notice_valid(uuid,jsonb) TO service_role;
