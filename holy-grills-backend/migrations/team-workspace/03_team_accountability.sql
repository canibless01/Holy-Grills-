-- Team accountability: a weekly goal per person, a nudge, and a scoreboard.
--
-- WHAT THIS ADDS (all additive; nothing existing is dropped):
--
--  1. team_settings.escalation_minute / escalation_enabled — when the "your week
--     is still empty" notice goes out, and whether it goes out at all.
--  2. hg_team_due_candidates() — replaced (same output shape, same notice-key
--     rules) to also emit kind='escalation': one notice per member per day, on
--     the day before and the day of the deadline, only while their update still
--     has nothing in it. The copy states plainly that a week with no results
--     counts as a missed week for that responsibility — that is what affects the
--     team's standing and end-of-month rewards. It is a reminder that a
--     consequence exists, not a penalty: no HP, balance or membership is touched
--     anywhere in this file.
--  3. hg_team_nudge(actor, member, request, title, body) — a reviewer's manual
--     nudge. At most one per member per day, enforced by the same notice-key
--     receipt the scheduled notices use, so it is idempotent and cannot be used
--     to spam. Copy is passed in from app/messages.py (one home for text).
--  4. hg_team_scoreboard(actor, scope, week) — who has finished, who has not, how
--     many weeks they have delivered on time, and whether they were nudged today.
--     Read-only: it never writes a member's entry.
--
-- Safe to re-run: every statement is CREATE OR REPLACE / ADD COLUMN IF NOT EXISTS.

-- ── 1. Settings ──────────────────────────────────────────────────────────────
ALTER TABLE public.team_settings
  ADD COLUMN IF NOT EXISTS escalation_minute integer NOT NULL DEFAULT 1080
    CHECK (escalation_minute BETWEEN 0 AND 1439),
  ADD COLUMN IF NOT EXISTS escalation_enabled boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.team_settings.escalation_minute IS
  'Minute of day (WAT) for the pre-deadline "still empty" notice. Default 18:00.';

-- ── 2. Reminder engine, now with escalation ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.hg_team_due_candidates() RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE c record; day_wat date:=(now() AT TIME ZONE 'Africa/Lagos')::date; minutes integer; output jsonb;
BEGIN
 minutes:=extract(hour FROM now() AT TIME ZONE 'Africa/Lagos')::int*60+extract(minute FROM now() AT TIME ZONE 'Africa/Lagos')::int;
 FOR c IN SELECT DISTINCT m.campus_id FROM team_memberships m JOIN profiles p ON p.id=m.profile_id JOIN campuses cp ON cp.id=m.campus_id WHERE m.active AND p.is_active AND p.campus_id=m.campus_id AND cp.is_active LOOP
  PERFORM hg_team_ensure_week(c.campus_id,date_trunc('week',day_wat)::date);
  IF EXISTS(SELECT 1 FROM team_weeks WHERE campus_id=c.campus_id AND week_start=date_trunc('week',day_wat)::date AND due_at<=now()) THEN PERFORM hg_team_ensure_week(c.campus_id,date_trunc('week',day_wat)::date+7); END IF;
 END LOOP;
 WITH members AS (
 SELECT m.*,coalesce(nullif(p.nickname,''),split_part(p.full_name,' ',1),'friend') nickname,r.name responsibility,
  w.id week_id,w.due_at,w.reopened_until,w.version week_version,
  e.id entry_id,e.status,e.targets,e.results
 FROM team_memberships m JOIN profiles p ON p.id=m.profile_id JOIN campuses cp ON cp.id=m.campus_id
 JOIN team_responsibilities r ON r.id=m.responsibility_id JOIN team_weeks w ON w.campus_id=m.campus_id AND w.week_start=date_trunc('week',day_wat)::date
 JOIN team_entries e ON e.week_id=w.id AND e.member_id=m.id WHERE m.active AND p.is_active AND p.campus_id=m.campus_id AND cp.is_active
 ), candidates AS (
 SELECT m.id member_id,m.profile_id user_id,m.campus_id,m.nickname,m.responsibility,m.week_id,m.entry_id,m.week_version,m.due_at,
 'reminder'::text kind,rule.title,rule.body,rule.id rule_id,rule.version rule_version,
 'rule:'||rule.id||':'||rule.version||':'||m.week_version||':'||day_wat notice_key
 FROM members m JOIN team_reminder_rules rule ON rule.campus_id=m.campus_id AND (rule.responsibility_id IS NULL OR rule.responsibility_id=m.responsibility_id)
 WHERE rule.enabled AND extract(isodow FROM day_wat)::int=ANY(rule.weekdays) AND minutes>=rule.minute_of_day AND minutes<rule.minute_of_day+120
 AND (NOT rule.outstanding_only OR (m.status IN ('draft','changes_requested') AND now()<greatest(m.due_at,coalesce(m.reopened_until,m.due_at))))
 UNION ALL
 -- Escalation: the day before the deadline and the day of it, while the update
 -- still has nothing in it. One per day, so ignoring today's does not silence
 -- tomorrow's; a reopened week gets its own key because the key carries week_id.
 SELECT m.id,m.profile_id,m.campus_id,m.nickname,m.responsibility,m.week_id,m.entry_id,m.week_version,m.due_at,
 'escalation',NULL,NULL,NULL,NULL,'escalation:'||m.week_id||':'||day_wat
 FROM members m JOIN team_settings cfg ON cfg.campus_id=m.campus_id
 WHERE cfg.escalation_enabled
 AND (m.due_at AT TIME ZONE 'Africa/Lagos')::date-day_wat BETWEEN 0 AND 1
 AND now()<greatest(m.due_at,coalesce(m.reopened_until,m.due_at))
 AND minutes>=cfg.escalation_minute AND minutes<cfg.escalation_minute+120
 AND m.status IN ('draft','changes_requested')
 AND NOT EXISTS(
   SELECT 1 FROM jsonb_array_elements(m.targets) t
   WHERE coalesce(t->>'cadence','weekly')<>'daily'
     AND coalesce(m.results->(t->>'id')->>'actual','')<>'')
 UNION ALL
 SELECT m.id,m.profile_id,m.campus_id,m.nickname,m.responsibility,m.week_id,m.entry_id,m.week_version,m.due_at,
 'digest',NULL,NULL,NULL,NULL,'digest:'||day_wat FROM members m JOIN team_settings cfg ON cfg.campus_id=m.campus_id
 WHERE cfg.digest_enabled AND minutes>=cfg.digest_minute AND minutes<cfg.digest_minute+120
 ) SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') INTO output FROM (
 SELECT q.*,jsonb_build_object('members',(SELECT count(*) FROM team_memberships tm JOIN profiles tp ON tp.id=tm.profile_id WHERE tm.campus_id=q.campus_id AND tm.active AND tp.is_active AND tp.campus_id=tm.campus_id),
 'own_targets',(SELECT count(*) FROM jsonb_array_elements(coalesce(e.targets,'[]'::jsonb)) t WHERE coalesce(t->>'cadence','weekly')<>'daily'),
 'own_reported',(SELECT count(*) FROM jsonb_array_elements(coalesce(e.targets,'[]'::jsonb)) t WHERE coalesce(t->>'cadence','weekly')<>'daily' AND coalesce(e.results->(t->>'id')->>'actual','')<>''),
 'own_complete',(SELECT count(*) FROM jsonb_array_elements(coalesce(e.targets,'[]'::jsonb)) t
    WHERE coalesce(t->>'cadence','weekly')<>'daily' AND coalesce(e.results->(t->>'id')->>'actual','')<>''
      AND (NOT coalesce((t->>'evidence_required')::boolean,false) OR coalesce(e.results->(t->>'id')->>'evidence','')<>'')),
 'submitted',(SELECT count(*) FROM team_entries x JOIN team_memberships m ON m.id=x.member_id WHERE x.week_id=q.week_id AND m.active AND x.status IN ('submitted','approved')),
 'approved',(SELECT count(*) FROM team_entries x JOIN team_memberships m ON m.id=x.member_id WHERE x.week_id=q.week_id AND m.active AND x.status='approved'),
 'signups',(SELECT count(*) FROM profiles WHERE campus_id=q.campus_id AND role::text='student' AND created_at>=day_wat::timestamp AT TIME ZONE 'Africa/Lagos' AND created_at<(day_wat+1)::timestamp AT TIME ZONE 'Africa/Lagos')) counts
 FROM candidates q
 LEFT JOIN team_entries e ON e.id=q.entry_id
 WHERE NOT EXISTS(SELECT 1 FROM team_notice_receipts n WHERE n.member_id=q.member_id AND n.notice_key=q.notice_key)
 ORDER BY q.campus_id,q.member_id,q.notice_key LIMIT 100) t;
 RETURN output;
END $$;

-- ── 3. A nudge a reviewer can send by hand ───────────────────────────────────
-- Routed through hg_team_queue_notice, so it can never reach a paused member,
-- another campus, or a closed/already-submitted week, and never twice a day.
CREATE OR REPLACE FUNCTION public.hg_team_nudge(p_actor uuid,p_member uuid,p_request uuid,p_title text,p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE actor profiles%ROWTYPE; target team_memberships%ROWTYPE; w team_weeks%ROWTYPE; e team_entries%ROWTYPE;
 day_wat date:=(now() AT TIME ZONE 'Africa/Lagos')::date; adm boolean;
BEGIN
 IF p_request IS NULL OR length(p_title) NOT BETWEEN 1 AND 200 OR length(p_body) NOT BETWEEN 1 AND 12000 THEN RETURN '{"error":"invalid"}'; END IF;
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
 PERFORM hg_team_ensure_week(target.campus_id,date_trunc('week',day_wat)::date);
 SELECT * INTO w FROM team_weeks WHERE campus_id=target.campus_id AND week_start=date_trunc('week',day_wat)::date;
 IF NOT FOUND THEN RETURN '{"error":"campus_required"}'; END IF;
 SELECT * INTO e FROM team_entries WHERE week_id=w.id AND member_id=target.id;
 IF NOT FOUND OR e.status IN ('submitted','approved') THEN RETURN '{"error":"submitted"}'; END IF;
 IF now()>=greatest(w.due_at,coalesce(w.reopened_until,w.due_at)) THEN RETURN '{"error":"closed"}'; END IF;
 RETURN hg_team_queue_notice(target.profile_id,
   jsonb_build_object('member_id',target.id,'week_id',w.id,'week_version',w.version,'kind','nudge',
     'rule_id',NULL,'rule_version',NULL,'actor_id',p_actor,'request_id',p_request,
     'expires_at',(now()+interval '2 hours')),
   'nudge:'||w.id||':'||target.id||':'||day_wat,p_title,p_body);
END $$;

REVOKE ALL ON FUNCTION public.hg_team_nudge(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_nudge(uuid,uuid,uuid,text,text) TO service_role;

-- ── 4. Scoreboard: finished, missing, and weeks delivered on time ────────────
CREATE OR REPLACE FUNCTION public.hg_team_scoreboard(p_actor uuid,p_scope uuid,p_week date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE actor profiles%ROWTYPE; membership team_memberships%ROWTYPE; adm boolean; scope uuid;
 week_id uuid; week_due timestamptz; week_start date; day_wat date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 SELECT * INTO actor FROM profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 adm:=actor.role::text IN ('admin','super_admin');
 scope:=CASE WHEN adm THEN coalesce(p_scope,actor.campus_id) ELSE actor.campus_id END;
 IF scope IS NULL OR NOT EXISTS(SELECT 1 FROM campuses WHERE id=scope AND is_active) THEN RETURN '{"error":"campus_required"}'; END IF;
 SELECT * INTO membership FROM team_memberships WHERE profile_id=p_actor AND campus_id=scope AND active;
 IF NOT adm AND membership.id IS NULL THEN RETURN '{"error":"forbidden"}'; END IF;
 week_start:=coalesce(p_week,date_trunc('week',day_wat)::date);
 SELECT id,due_at INTO week_id,week_due FROM team_weeks WHERE campus_id=scope AND week_start=week_start;
 IF week_id IS NULL THEN RETURN '{"error":"campus_required"}'; END IF;
 RETURN jsonb_build_object('campus_id',scope,'week_id',week_id,'week_start',week_start,
  'due_at',week_due,'reviewer',adm OR coalesce(membership.can_review,false),'member_id',membership.id,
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

-- ── 5. When the "still empty" notice goes out ───────────────────────────────
-- Kept as its own function so the existing `settings` action (and every client
-- already in the field) keeps working unchanged. Admin-only, versioned like
-- every other team write, and stored on the same team_settings row.
CREATE OR REPLACE FUNCTION public.hg_team_escalation(p_actor uuid,p_minute integer,p_enabled boolean,p_version integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE actor profiles%ROWTYPE; current_version integer;
BEGIN
 SELECT * INTO actor FROM profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 IF actor.role::text NOT IN ('admin','super_admin') THEN RETURN '{"error":"forbidden"}'; END IF;
 IF p_minute IS NULL OR p_minute<0 OR p_minute>1439 OR p_enabled IS NULL THEN RETURN '{"error":"invalid"}'; END IF;
 SELECT version INTO current_version FROM team_settings WHERE campus_id=actor.campus_id FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"error":"campus_required"}'; END IF;
 IF current_version IS DISTINCT FROM p_version THEN RETURN '{"error":"stale"}'; END IF;
 UPDATE team_settings SET escalation_minute=p_minute,escalation_enabled=p_enabled,version=version+1
 WHERE campus_id=actor.campus_id;
 RETURN jsonb_build_object('saved',true);
END $$;

REVOKE ALL ON FUNCTION public.hg_team_escalation(uuid,integer,boolean,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_escalation(uuid,integer,boolean,integer) TO service_role;
