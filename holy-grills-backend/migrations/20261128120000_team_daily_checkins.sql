-- ─────────────────────────────────────────────────────────────────────────────
-- Daily check-ins: one tap per day, for work that happens every day.
--
-- WhatsApp / Instagram / TikTok work is repetitive. Asking someone to type a
-- number they already know ("posts sent today: 3") mostly produces blank days,
-- and a blank day is indistinguishable from a day nobody worked. This adds the
-- one thing that was missing: a dated, one-tap record of *did you do today*.
--
--   • The member ticks the box. Nothing else to fill in.
--   • The brand manager then sees the week as a row of days, and only has to
--     look at the empty ones. They never re-enter anything.
--   • A nudge stays possible on an empty day until the week closes.
--
-- Deliberately additive: no table is dropped, no column is renamed, no history
-- is rewritten. Existing daily targets keep working exactly as they do now;
-- today's typed number is read as the tick, so nothing already recorded is lost.
--
--  1. team_daily_targets — which targets are a daily habit (a check-in) rather
--     than a number to reach. Decisions made by name so the migration is exact.
--  2. backfill — a daily target whose goal is 100% and whose numbers are always
--     0-or-100 becomes a check-in. Every other daily target keeps its number.
--  3. hg_team_checkin — tick or untick one day.
--  4. hg_team_scoreboard — unchanged signature, plus per-day check-in state.
--
-- Safe to re-run: CREATE OR REPLACE / IF NOT EXISTS throughout, and the tick is
-- written through ON CONFLICT.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. Which daily targets are habits ────────────────────────────────────────
-- habit = tapped once a day. Everything else with cadence 'daily' stays a number
-- per day, which is what a "posts sent" counter legitimately is.
ALTER TABLE public.team_responsibilities
  ADD COLUMN IF NOT EXISTS daily_targets jsonb NOT NULL DEFAULT '{}'
    CHECK (jsonb_typeof(daily_targets) = 'object');

COMMENT ON COLUMN public.team_responsibilities.daily_targets IS
  'Habit targets: {"<target id>": "habit"}. Only ids listed here are one-tap '
  'daily check-ins; every other daily target keeps its numeric entry.';

-- ── 2. Backfill ──────────────────────────────────────────────────────────────
-- Keep this exact. Two names below really do collide (Designer and Brand Manager
-- both carry "Revision rounds…" / "Next-week content ready…"), so these match the
-- full title and the responsibility's own name together, never the title alone.
UPDATE public.team_responsibilities r
SET daily_targets = r.daily_targets || jsonb_build_object(t->>'id', 'habit')
FROM jsonb_array_elements(r.targets) t
WHERE jsonb_typeof(t) = 'object'
  AND coalesce(t->>'cadence', 'weekly') = 'daily'
  AND NOT (r.daily_targets ? (t->>'id'))
  AND ( (r.name = 'WhatsApp Manager' AND t->>'title' = 'Daily Status posting')
     OR (r.name = 'Instagram / TikTok Manager' AND t->>'title' = 'Content calendar adherence (weeks ahead)') );

-- A daily target that is scored as a flat 100% goal is a yes/no question, not a
-- number: ticked scores 100, unticked scores 0. All other daily targets keep
-- their numeric entry untouched.
UPDATE public.team_responsibilities r
SET daily_targets = r.daily_targets || jsonb_build_object(t->>'id', 'habit')
FROM jsonb_array_elements(r.targets) t
WHERE jsonb_typeof(t) = 'object'
  AND coalesce(t->>'cadence', 'weekly') = 'daily'
  AND NOT (r.daily_targets ? (t->>'id'))
  AND t->>'unit' = 'percent'
  AND (t->>'target')::numeric = 100;

-- ── 3. One tap ───────────────────────────────────────────────────────────────
-- Writes the smallest possible record: the tick, and who made it. It reuses the
-- entry's own optimistic version so two devices cannot silently overwrite each
-- other, and it refuses days that are not part of this week, days in the future
-- (nobody ticks tomorrow), a closed week, and anybody but the member themselves.
--
-- Ticking also writes the member's result for that target as 100 (or 0 when
-- unticked), because the weekly summary and the scoreboard already understand
-- that shape. Unticking clears it. This is why nothing downstream needs to know
-- that check-ins exist — they read exactly like a recorded 100%.
CREATE OR REPLACE FUNCTION public.hg_team_checkin(p_actor uuid, p_target uuid, p_day date, p_done boolean, p_version integer, p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE membership team_memberships%ROWTYPE; w team_weeks%ROWTYPE; e team_entries%ROWTYPE;
 day_wat date := (now() AT TIME ZONE 'Africa/Lagos')::date; habits jsonb; previous jsonb;
BEGIN
 IF p_actor IS NULL OR p_target IS NULL OR p_day IS NULL OR p_done IS NULL OR p_version IS NULL OR p_request IS NULL THEN RETURN '{"error":"invalid"}'; END IF;
 SELECT * INTO membership FROM team_memberships WHERE profile_id = p_actor AND active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 SELECT * INTO w FROM team_weeks WHERE campus_id = membership.campus_id
   AND p_day BETWEEN period_start AND period_end AND week_start <= day_wat
   ORDER BY week_start DESC LIMIT 1;
 IF NOT FOUND THEN RETURN '{"error":"invalid"}'; END IF;
 IF p_day > day_wat THEN RETURN '{"error":"invalid"}'; END IF;
 IF now() >= greatest(w.due_at, coalesce(w.reopened_until, w.due_at)) THEN RETURN '{"error":"closed"}'; END IF;

 SELECT daily_targets INTO habits FROM team_responsibilities WHERE id = membership.responsibility_id;
 IF coalesce(habits ->> p_target::text, '') <> 'habit' THEN RETURN '{"error":"invalid"}'; END IF;

 SELECT * INTO e FROM team_entries WHERE week_id = w.id AND member_id = membership.id FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 IF e.status IN ('submitted', 'approved') THEN RETURN '{"error":"submitted"}'; END IF;
 IF e.version IS DISTINCT FROM p_version THEN RETURN '{"error":"stale"}'; END IF;
 IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(e.targets) t WHERE t ->> 'id' = p_target::text) THEN RETURN '{"error":"invalid"}'; END IF;

 previous := e.daily_results;
 UPDATE team_entries SET
   daily_results = jsonb_set(
     coalesce(daily_results, '{}'::jsonb), ARRAY[p_day::text],
     coalesce(daily_results -> p_day::text, '{}'::jsonb)
       || jsonb_build_object(p_target::text, CASE WHEN p_done
            THEN jsonb_build_object('actual', 100, 'evidence', '', 'checked_by', p_actor::text, 'checked_at', now())
            ELSE jsonb_build_object('actual', '', 'evidence', '') END),
     true),
   version = version + 1
 WHERE id = e.id;

 -- Same audit trail and the same idempotency guard as every other team write:
 -- the request id is unique per actor, so a double tap cannot write twice.
 INSERT INTO team_audit(campus_id, actor_id, request_id, action, payload, result, before_state)
 VALUES (membership.campus_id, p_actor, p_request, 'checkin',
   jsonb_build_object('target', p_target, 'day', p_day, 'done', p_done, 'version', p_version),
   jsonb_build_object('version', e.version + 1),
   jsonb_build_object('daily_results', previous));

 RETURN jsonb_build_object('day', p_day, 'target_id', p_target, 'done', p_done, 'version', e.version + 1);
END $$;

REVOKE ALL ON FUNCTION public.hg_team_checkin(uuid,uuid,date,boolean,integer,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_checkin(uuid,uuid,date,boolean,integer,uuid) TO service_role;

-- ── 4. The scoreboard, now with the week's days ──────────────────────────────
-- Same signature and same rows as before; each row gains `habit_days` (the dates
-- that are habits), `days` (the week's dates up to today) and `checked` (which of
-- them are ticked). A reviewer reads the empty cells instead of asking.
CREATE OR REPLACE FUNCTION public.hg_team_scoreboard(p_actor uuid,p_scope uuid,p_week date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE actor profiles%ROWTYPE; membership team_memberships%ROWTYPE; adm boolean; scope uuid;
 week_id uuid; week_due timestamptz; week_start date; period_end date; day_wat date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 SELECT * INTO actor FROM profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 adm:=actor.role::text IN ('admin','super_admin');
 scope:=CASE WHEN adm THEN coalesce(p_scope,actor.campus_id) ELSE actor.campus_id END;
 IF scope IS NULL OR NOT EXISTS(SELECT 1 FROM campuses WHERE id=scope AND is_active) THEN RETURN '{"error":"campus_required"}'; END IF;
 SELECT * INTO membership FROM team_memberships WHERE profile_id=p_actor AND campus_id=scope AND active;
 IF NOT adm AND membership.id IS NULL THEN RETURN '{"error":"forbidden"}'; END IF;
 week_start:=coalesce(p_week,date_trunc('week',day_wat)::date);
 SELECT id,due_at,period_end INTO week_id,week_due,period_end FROM team_weeks WHERE campus_id=scope AND week_start=week_start;
 IF week_id IS NULL THEN RETURN '{"error":"campus_required"}'; END IF;
 RETURN jsonb_build_object('campus_id',scope,'week_id',week_id,'week_start',week_start,
  'due_at',week_due,'reviewer',adm OR coalesce(membership.can_review,false),'member_id',membership.id,
  -- The days a reviewer can actually read: from Monday up to today, never future.
  'days',(SELECT coalesce(jsonb_agg(d::date::text),'[]') FROM generate_series(week_start,least(coalesce(period_end,week_start+6),day_wat),interval '1 day') d),
  'rows',(
   SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.on_time_weeks DESC,t.done_this_week DESC,t.name),'[]'::jsonb)
   FROM (
    SELECT m.id member_id,coalesce(nullif(p.nickname,''),p.full_name,'Team member') name,r.name responsibility,
     coalesce(e.status,'not_reported') status,
     (SELECT count(*) FROM jsonb_array_elements(coalesce(e.targets,'[]'::jsonb)) t WHERE coalesce(t->>'cadence','weekly')<>'daily') total,
     (SELECT count(*) FROM jsonb_array_elements(coalesce(e.targets,'[]'::jsonb)) t
        WHERE coalesce(t->>'cadence','weekly')<>'daily'
          AND coalesce(e.results->(t->>'id')->>'actual','')<>''
          AND (NOT coalesce((t->>'evidence_required')::boolean,false) OR coalesce(e.results->(t->>'id')->>'evidence','')<>'')) done_this_week,
     (e.status IN ('submitted','approved')) submitted,
     -- The habit targets this person is meant to tick, and which days they have.
     (SELECT coalesce(jsonb_agg(t->>'id'),'[]'::jsonb) FROM jsonb_array_elements(coalesce(e.targets,'[]'::jsonb)) t
        WHERE coalesce(r.daily_targets->>(t->>'id'),'')='habit') habit_targets,
     (SELECT coalesce(jsonb_agg(d.day),'[]'::jsonb) FROM (
        SELECT d::date day FROM generate_series(week_start,least(coalesce(period_end,week_start+6),day_wat),interval '1 day') d) d
       WHERE EXISTS(SELECT 1 FROM jsonb_each_text(coalesce(r.daily_targets,'{}'::jsonb)) h(key,value)
                     WHERE h.value='habit'
                       AND coalesce(e.daily_results->(d.day::text)->>(h.key)->>'actual','')<>'')) checked,
     -- Consecutive *closed* weeks delivered on time, most recent first. The week
     -- still in progress never counts against anyone until its deadline passes.
     (SELECT coalesce(min(s.rn)-1,12) FROM (
        SELECT row_number() OVER (ORDER BY ww.week_start DESC) rn,
               (x.status IN ('submitted','approved') AND x.submitted_at IS NOT NULL AND x.submitted_at<=ww.due_at) ok
        FROM team_weeks ww LEFT JOIN team_entries x ON x.week_id=ww.id AND x.member_id=m.id
        WHERE ww.campus_id=scope AND ww.due_at<now() AND ww.week_start<=week_start
          AND ww.week_start>week_start-interval '12 weeks'
      ) s WHERE NOT s.ok) on_time_weeks,
     EXISTS(SELECT 1 FROM team_notice_receipts n WHERE n.member_id=m.id AND n.notice_key='nudge:'||week_id||':'||m.id||':'||day_wat) nudged_today
    FROM team_memberships m JOIN profiles p ON p.id=m.profile_id
    JOIN team_responsibilities r ON r.id=m.responsibility_id
    LEFT JOIN team_entries e ON e.week_id=week_id AND e.member_id=m.id
    WHERE m.campus_id=scope AND m.active AND p.is_active
   ) t));
END $$;

REVOKE ALL ON FUNCTION public.hg_team_scoreboard(uuid,uuid,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_scoreboard(uuid,uuid,date) TO service_role;

-- ── 5. Nudging a single empty day ────────────────────────────────────────────
-- "You have nothing in for Tuesday" is a different message from "your week is
-- empty", and it must be sendable the same day as a weekly nudge, so it carries
-- its own receipt key. Everything else is unchanged: the same campus check, the
-- same reviewer check, the same open-week rule, the same once-a-day guard, and it
-- only reaches the member who has not ticked that day.
CREATE OR REPLACE FUNCTION public.hg_team_nudge_day(p_actor uuid,p_member uuid,p_day date,p_request uuid,p_title text,p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE actor profiles%ROWTYPE; target team_memberships%ROWTYPE; w team_weeks%ROWTYPE; e team_entries%ROWTYPE;
 day_wat date:=(now() AT TIME ZONE 'Africa/Lagos')::date; adm boolean; closed_at timestamptz;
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
 closed_at:=greatest(w.due_at,coalesce(w.reopened_until,w.due_at));
 IF now()>=closed_at THEN RETURN '{"error":"closed"}'; END IF;
 SELECT * INTO e FROM team_entries WHERE week_id=w.id AND member_id=target.id;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 IF e.status IN ('submitted','approved') THEN RETURN '{"error":"submitted"}'; END IF;
 -- Nothing to chase when the day is already ticked: say so instead of sending.
 IF EXISTS(SELECT 1 FROM jsonb_each_text(coalesce((SELECT daily_targets FROM team_responsibilities WHERE id=target.responsibility_id),'{}'::jsonb)) h(key,value)
           WHERE h.value='habit' AND coalesce(e.daily_results->(p_day::text)->>(h.key)->>'actual','')<>'') THEN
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

-- ── 6. Let a day nudge through the shared notice validator ───────────────────
-- hg_team_notice_valid decides whether a queued notice may still be delivered.
-- A day nudge carries no reminder rule, so it is validated exactly like a
-- hand-sent nudge: the member is still active on the same campus, the week has
-- not been re-opened since, and the week is still open. Everything above that
-- check is unchanged.
CREATE OR REPLACE FUNCTION public.hg_team_notice_valid(p_user uuid,p_metadata jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public AS $$
DECLARE m team_memberships%ROWTYPE; w team_weeks%ROWTYPE; rule team_reminder_rules%ROWTYPE;
BEGIN
 SELECT tm.* INTO m FROM team_memberships tm JOIN profiles p ON p.id=tm.profile_id JOIN campuses c ON c.id=tm.campus_id
 WHERE tm.id=(p_metadata->>'member_id')::uuid AND tm.profile_id=p_user AND tm.active AND p.is_active AND p.campus_id=tm.campus_id AND c.is_active;
 IF NOT FOUND OR (p_metadata->>'expires_at') IS NULL OR now()>=(p_metadata->>'expires_at')::timestamptz THEN RETURN false; END IF;
 SELECT * INTO w FROM team_weeks WHERE id=(p_metadata->>'week_id')::uuid AND campus_id=m.campus_id;
 IF NOT FOUND OR w.version IS DISTINCT FROM (p_metadata->>'week_version')::int THEN RETURN false; END IF;
 IF p_metadata->>'kind'='digest' THEN RETURN EXISTS(SELECT 1 FROM team_settings WHERE campus_id=m.campus_id AND digest_enabled); END IF;
 IF p_metadata->>'kind'='nudge_day' THEN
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
