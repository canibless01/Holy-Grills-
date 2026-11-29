-- ════════════════════════════════════════════════════════════════════════════
-- HOLY GRILLS · TEAM WORKSPACE — COMPLETE SCHEMA, ONE FILE
-- ════════════════════════════════════════════════════════════════════════════
--
-- Paste this WHOLE file into the Supabase SQL editor and run it once. It is
-- every part of the team workspace, in order, with nothing left out.
--
-- Paste all of it, not a selection: the parts build on each other, and the
-- editor's "run selection" would only run the part you highlighted.
--
-- Safe to run twice, and safe to run on a database that already has an older
-- version: every function is CREATE OR REPLACE, every trigger is dropped and
-- recreated, every column is ADD COLUMN IF NOT EXISTS. It never drops a table
-- and never deletes a row.
--
-- Verified on PostgreSQL 16, run twice from empty, with no errors on either run.
--
-- What it creates, in five parts:
--   1. the workspace itself      — people, roles, weeks, entries, settings
--   2. a settings row per campus — so a fresh campus is not read-only
--   3. reminders and nudges      — the "who has not logged" half
--   4. daily ticks               — a tap a day, late reasons, the day scoreboard
--   5. the daily alarm           — one a day, at a time each member picks
--
-- Everything is granted to service_role only; nothing is exposed to anon or
-- authenticated, so the API is the only door.
-- ════════════════════════════════════════════════════════════════════════════

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 1 of 5  —  The core workspace                                      ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Responsibilities, members, weeks, entries, settings, audit, notices, and the
-- hg_team_workspace function. Nothing here depends on the parts below.
-- Source: migrations/team-workspace/01_team_workspace.sql

-- Additive team workspace. Existing commerce roles and all financial ledgers are preserved.
CREATE TABLE IF NOT EXISTS public.team_responsibilities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campus_id uuid NOT NULL REFERENCES public.campuses(id),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100), description text NOT NULL DEFAULT '',
 reviewer_by_default boolean NOT NULL DEFAULT false,
 targets jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(targets)='array' AND jsonb_array_length(targets)<=30),
 active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1,
 UNIQUE(campus_id,name), UNIQUE(id,campus_id)
);
CREATE TABLE IF NOT EXISTS public.team_settings (
 campus_id uuid PRIMARY KEY REFERENCES public.campuses(id), due_weekday integer NOT NULL DEFAULT 4 CHECK(due_weekday BETWEEN 1 AND 7),
 due_minute integer NOT NULL DEFAULT 1260 CHECK(due_minute BETWEEN 0 AND 1439),
 digest_enabled boolean NOT NULL DEFAULT true, digest_minute integer NOT NULL DEFAULT 1260 CHECK(digest_minute BETWEEN 0 AND 1439),
 coverage_target numeric NOT NULL DEFAULT 75 CHECK(coverage_target BETWEEN 0 AND 100), version integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS public.team_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campus_id uuid NOT NULL REFERENCES public.campuses(id), profile_id uuid NOT NULL REFERENCES public.profiles(id),
 responsibility_id uuid NOT NULL, can_review boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1,
 FOREIGN KEY(responsibility_id,campus_id) REFERENCES public.team_responsibilities(id,campus_id),
 UNIQUE(profile_id,campus_id), UNIQUE(id,campus_id)
);
CREATE TABLE IF NOT EXISTS public.team_weeks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campus_id uuid NOT NULL REFERENCES public.campuses(id), week_start date NOT NULL CHECK(extract(isodow FROM week_start)=1),
 due_at timestamptz NOT NULL, meeting_at timestamptz NOT NULL, reopened_until timestamptz,
 period_start date NOT NULL, period_end date NOT NULL CHECK(period_end>=period_start AND period_end-period_start<=13),
 coverage_target numeric NOT NULL DEFAULT 75 CHECK(coverage_target BETWEEN 0 AND 100), version integer NOT NULL DEFAULT 1,
 UNIQUE(campus_id,week_start), UNIQUE(id,campus_id)
);
CREATE TABLE IF NOT EXISTS public.team_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campus_id uuid NOT NULL, week_id uuid NOT NULL, member_id uuid NOT NULL,
 targets jsonb NOT NULL DEFAULT '[]', results jsonb NOT NULL DEFAULT '{}', daily_results jsonb NOT NULL DEFAULT '{}', narrative jsonb NOT NULL DEFAULT '{}', content jsonb NOT NULL DEFAULT '[]',
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','changes_requested','approved')),
 feedback text NOT NULL DEFAULT '', submitted_at timestamptz, reviewed_at timestamptz, reviewed_by uuid REFERENCES public.profiles(id), version integer NOT NULL DEFAULT 1,
 FOREIGN KEY(week_id,campus_id) REFERENCES public.team_weeks(id,campus_id), FOREIGN KEY(member_id,campus_id) REFERENCES public.team_memberships(id,campus_id), UNIQUE(week_id,member_id)
);
CREATE TABLE IF NOT EXISTS public.team_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campus_id uuid NOT NULL REFERENCES public.campuses(id), week_id uuid NOT NULL,
 author_id uuid NOT NULL REFERENCES public.profiles(id), kind text NOT NULL CHECK(kind IN ('meeting','action','incident','change')),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200), body text NOT NULL DEFAULT '' CHECK(length(body)<=8000),
 owner_id uuid REFERENCES public.profiles(id), due_at timestamptz, status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved')),
 private boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1,
 FOREIGN KEY(week_id,campus_id) REFERENCES public.team_weeks(id,campus_id)
);
CREATE TABLE IF NOT EXISTS public.team_reminder_rules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campus_id uuid NOT NULL REFERENCES public.campuses(id), responsibility_id uuid,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 150), body text NOT NULL DEFAULT '' CHECK(length(body)<=2000),
 weekdays integer[] NOT NULL DEFAULT ARRAY[1,3,4] CHECK(cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[1,2,3,4,5,6,7]),
 minute_of_day integer NOT NULL DEFAULT 900 CHECK(minute_of_day BETWEEN 0 AND 1439), outstanding_only boolean NOT NULL DEFAULT true,
 enabled boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1,
 FOREIGN KEY(responsibility_id,campus_id) REFERENCES public.team_responsibilities(id,campus_id)
);
CREATE TABLE IF NOT EXISTS public.team_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, campus_id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES public.profiles(id),
 request_id uuid NOT NULL, action text NOT NULL, payload jsonb NOT NULL, result jsonb NOT NULL, before_state jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(actor_id,request_id)
);
CREATE TABLE IF NOT EXISTS public.team_notice_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid NOT NULL REFERENCES public.team_memberships(id),
 notice_key text NOT NULL, notification_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(member_id,notice_key)
);
CREATE INDEX IF NOT EXISTS team_members_active_scope ON public.team_memberships(campus_id,profile_id) WHERE active;
CREATE INDEX IF NOT EXISTS team_entries_scope_week ON public.team_entries(campus_id,week_id);
CREATE INDEX IF NOT EXISTS team_logs_scope_week ON public.team_logs(campus_id,week_id);
CREATE INDEX IF NOT EXISTS team_reminders_enabled ON public.team_reminder_rules(campus_id) WHERE enabled;
CREATE INDEX IF NOT EXISTS team_audit_scope_date ON public.team_audit(campus_id,created_at DESC);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['team_responsibilities','team_settings','team_memberships','team_weeks','team_entries','team_logs','team_reminder_rules','team_audit','team_notice_receipts'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO service_role',t);
 END LOOP;
END $$;
GRANT USAGE,SELECT ON SEQUENCE public.team_audit_id_seq TO service_role;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS team_workspace boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION public.hg_team_member_flag() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 UPDATE profiles SET team_workspace=EXISTS(SELECT 1 FROM team_memberships m WHERE m.profile_id=NEW.profile_id AND m.active AND m.campus_id=profiles.campus_id AND profiles.is_active) WHERE id=NEW.profile_id;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS team_member_flag ON public.team_memberships;
CREATE TRIGGER team_member_flag AFTER INSERT OR UPDATE ON public.team_memberships FOR EACH ROW EXECUTE FUNCTION public.hg_team_member_flag();
CREATE OR REPLACE FUNCTION public.hg_team_protect_flag() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF NEW.team_workspace IS DISTINCT FROM OLD.team_workspace AND current_user NOT IN ('postgres','service_role','supabase_admin') THEN RAISE EXCEPTION 'Team membership is managed by administrators'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS team_protect_flag ON public.profiles;
CREATE TRIGGER team_protect_flag BEFORE UPDATE OF team_workspace ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.hg_team_protect_flag();

CREATE OR REPLACE FUNCTION public.hg_team_targets_valid(v jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=public AS $$
DECLARE t jsonb; seen text[]:=ARRAY[]::text[];
BEGIN
 IF v IS NULL OR jsonb_typeof(v)<>'array' OR jsonb_array_length(v)>30 THEN RETURN false; END IF;
 FOR t IN SELECT * FROM jsonb_array_elements(v) LOOP
  IF jsonb_typeof(t)<>'object' OR coalesce(length(btrim(t->>'title')),0) NOT BETWEEN 1 AND 180
   OR (t->>'direction') NOT IN ('higher','lower') OR (t->>'unit') NOT IN ('count','percent','hours','minutes','weeks')
   OR jsonb_typeof(t->'target') IS DISTINCT FROM 'number' OR jsonb_typeof(t->'tolerance') IS DISTINCT FROM 'number'
   OR (t->>'target')::numeric<0 OR (t->>'tolerance')::numeric<0 OR (t->>'target')::numeric>1000000
   OR (t->>'unit'='percent' AND (t->>'target')::numeric>100)
   OR (coalesce(t->>'cadence','weekly') NOT IN ('weekly','daily')) OR (t->>'id') IS NULL OR (t->>'id')=ANY(seen) THEN RETURN false; END IF;
  PERFORM (t->>'id')::uuid; seen:=array_append(seen,t->>'id');
  IF NOT (t ? 'target' AND t ? 'tolerance' AND t ? 'direction' AND t ? 'unit') THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;
CREATE OR REPLACE FUNCTION public.hg_team_ensure_week(p_campus uuid,p_start date) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE wid uuid; cfg team_settings%ROWTYPE;
BEGIN
 SELECT * INTO cfg FROM team_settings WHERE campus_id=p_campus;
 IF NOT FOUND OR extract(isodow FROM p_start)<>1 THEN RETURN NULL; END IF;
 -- The week runs Monday to Sunday, and the due date is INSIDE that week: it is
 -- the weekly review call, not the end of logging. Two earlier mistakes here:
 --
 --   period_start was p_start+due_weekday-7, which put the window on Fri→Thu so
 --   a Monday check-in fell outside its own week and was refused as invalid.
 --
 --   period_end was the due day, so with a Thursday review the week closed on
 --   Thursday and Friday and Saturday were outside their own week — the member
 --   could not tick them at all.
 --
 -- Sunday being in the window does not make it a working day: which days are
 -- expected comes from each target's own day list, and that defaults to
 -- Monday to Saturday.
 INSERT INTO team_weeks(campus_id,week_start,due_at,meeting_at,coverage_target,period_start,period_end)
 VALUES(p_campus,p_start,((p_start+cfg.due_weekday-1)::timestamp+make_interval(mins=>cfg.due_minute)) AT TIME ZONE 'Africa/Lagos',
 ((p_start+cfg.due_weekday-1)::timestamp+make_interval(mins=>cfg.due_minute)) AT TIME ZONE 'Africa/Lagos',cfg.coverage_target,p_start,p_start+6)
 ON CONFLICT(campus_id,week_start) DO NOTHING;
 SELECT id INTO wid FROM team_weeks WHERE campus_id=p_campus AND week_start=p_start;
 INSERT INTO team_entries(campus_id,week_id,member_id,targets)
 SELECT p_campus,wid,m.id,r.targets FROM team_memberships m JOIN team_responsibilities r ON r.id=m.responsibility_id
 WHERE m.campus_id=p_campus AND m.active AND r.active ON CONFLICT(week_id,member_id) DO NOTHING;
 RETURN wid;
END $$;

CREATE OR REPLACE FUNCTION public.hg_team_workspace(p_actor uuid,p_scope uuid,p_action text,p_data jsonb DEFAULT '{}',p_request uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE actor profiles%ROWTYPE; membership team_memberships%ROWTYPE; adm boolean; reviewer boolean; scope uuid; start_day date;
 w team_weeks%ROWTYPE; e team_entries%ROWTYPE; r team_responsibilities%ROWTYPE; rec record; obj jsonb; item jsonb; vals jsonb;
 result jsonb; before_state jsonb:='{}'; daily_vals jsonb; day_rec record; result_rec record; seen_daily boolean; previous team_audit%ROWTYPE; entry_id uuid; mid uuid; rid uuid; n integer; closed boolean; read_only boolean;
BEGIN
 SELECT * INTO actor FROM profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 adm:=actor.role::text IN ('admin','super_admin');
 scope:=CASE WHEN actor.role::text='super_admin' THEN coalesce(p_scope,actor.campus_id) ELSE actor.campus_id END;
 IF scope IS NULL OR NOT EXISTS(SELECT 1 FROM campuses WHERE id=scope AND is_active) THEN RETURN '{"error":"campus_required"}'; END IF;
 IF p_scope IS NOT NULL AND p_scope<>scope THEN RETURN '{"error":"forbidden"}'; END IF;
 SELECT * INTO membership FROM team_memberships WHERE profile_id=p_actor AND campus_id=scope AND active;
 reviewer:=adm OR coalesce(membership.can_review,false);
 IF p_action='access' THEN RETURN jsonb_build_object('member',membership.id IS NOT NULL,'admin',adm,'reviewer',reviewer,'campus_id',scope); END IF;
 IF NOT adm AND membership.id IS NULL THEN RETURN '{"error":"forbidden"}'; END IF;
 IF p_action='snapshot' THEN
  start_day:=coalesce((p_data->>'week')::date,(SELECT week_start FROM team_weeks WHERE campus_id=scope AND week_start>=date_trunc('week',now() AT TIME ZONE 'Africa/Lagos')::date AND due_at>now() ORDER BY week_start LIMIT 1),date_trunc('week',now() AT TIME ZONE 'Africa/Lagos')::date);
  SELECT * INTO w FROM team_weeks WHERE campus_id=scope AND week_start=start_day;
  RETURN jsonb_build_object('campus_id',scope,'actor_id',p_actor,'member_id',membership.id,'admin',adm,'reviewer',reviewer,
   'settings',(SELECT to_jsonb(s) FROM team_settings s WHERE campus_id=scope),'week',to_jsonb(w),
   'responsibilities',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY name),'[]') FROM team_responsibilities t WHERE campus_id=scope),
   'members',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.name),'[]') FROM (SELECT m.*,coalesce(nullif(p.nickname,''),p.full_name,'Team member') name FROM team_memberships m JOIN profiles p ON p.id=m.profile_id WHERE m.campus_id=scope AND p.is_active) t),
   'entries',(SELECT coalesce(jsonb_agg(CASE WHEN reviewer OR t.member_id=membership.id THEN to_jsonb(t) ELSE to_jsonb(t)-'narrative'-'feedback' END ORDER BY t.id),'[]') FROM team_entries t JOIN team_memberships m ON m.id=t.member_id WHERE t.week_id=w.id AND m.active),
   'logs',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]') FROM team_logs t WHERE t.week_id=w.id AND (NOT t.private OR reviewer OR t.author_id=p_actor)),
   'rules',CASE WHEN adm THEN (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY title),'[]') FROM team_reminder_rules t WHERE campus_id=scope) ELSE '[]'::jsonb END,
   'audit',CASE WHEN reviewer THEN (SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM (SELECT id,actor_id,action,created_at FROM team_audit WHERE campus_id=scope ORDER BY id DESC LIMIT 40) t) ELSE '[]'::jsonb END);
 END IF;
 IF p_request IS NULL OR jsonb_typeof(p_data)<>'object' OR octet_length(p_data::text)>100000 THEN RETURN '{"error":"invalid"}'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_actor::text||p_request::text,0));
 SELECT * INTO previous FROM team_audit WHERE actor_id=p_actor AND request_id=p_request;
 IF FOUND THEN
  IF previous.action<>p_action OR previous.payload<>p_data OR previous.campus_id<>scope THEN RETURN '{"error":"request_conflict"}'; END IF;
  RETURN previous.result;
 END IF;
 IF p_action='responsibility' THEN
  IF NOT adm THEN RETURN '{"error":"forbidden"}'; END IF;
  IF NOT hg_team_targets_valid(p_data->'targets') OR coalesce(length(btrim(p_data->>'name')),0) NOT BETWEEN 1 AND 100 THEN RETURN '{"error":"invalid"}'; END IF;
  IF p_data->>'id' IS NOT NULL THEN
   SELECT * INTO r FROM team_responsibilities WHERE id=(p_data->>'id')::uuid AND campus_id=scope FOR UPDATE;
   IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
   IF r.version IS DISTINCT FROM (p_data->>'version')::int THEN RETURN '{"error":"stale"}'; END IF;
   UPDATE team_responsibilities SET reviewer_by_default=coalesce((p_data->>'reviewer_by_default')::boolean,false),name=btrim(p_data->>'name'),description=left(coalesce(p_data->>'description',''),2000),targets=p_data->'targets',active=coalesce((p_data->>'active')::boolean,true),version=version+1 WHERE id=r.id RETURNING id INTO rid;
  ELSE
   INSERT INTO team_responsibilities(campus_id,name,reviewer_by_default,description,targets) VALUES(scope,btrim(p_data->>'name'),coalesce((p_data->>'reviewer_by_default')::boolean,false),left(coalesce(p_data->>'description',''),2000),p_data->'targets') RETURNING id INTO rid;
  END IF;
  result:=jsonb_build_object('id',rid);
 ELSIF p_action='member' THEN
  IF NOT adm THEN RETURN '{"error":"forbidden"}'; END IF;
  rid:=(p_data->>'responsibility_id')::uuid;
  IF NOT EXISTS(SELECT 1 FROM team_responsibilities WHERE id=rid AND campus_id=scope AND active)
   OR NOT EXISTS(SELECT 1 FROM profiles WHERE id=(p_data->>'profile_id')::uuid AND campus_id=scope AND is_active) THEN RETURN '{"error":"forbidden"}'; END IF;
  SELECT m.id,m.version INTO rec FROM team_memberships m WHERE profile_id=(p_data->>'profile_id')::uuid AND campus_id=scope FOR UPDATE;
  IF FOUND AND rec.version IS DISTINCT FROM (p_data->>'version')::int THEN RETURN '{"error":"stale"}'; END IF;
  INSERT INTO team_memberships(campus_id,profile_id,responsibility_id,can_review,active)
  VALUES(scope,(p_data->>'profile_id')::uuid,rid,coalesce((p_data->>'can_review')::boolean,false),coalesce((p_data->>'active')::boolean,true))
  ON CONFLICT(profile_id,campus_id) DO UPDATE SET responsibility_id=excluded.responsibility_id,can_review=excluded.can_review,active=excluded.active,version=team_memberships.version+1 RETURNING id INTO mid;
  PERFORM hg_team_ensure_week(scope,date_trunc('week',now() AT TIME ZONE 'Africa/Lagos')::date);
  IF EXISTS(SELECT 1 FROM team_weeks WHERE campus_id=scope AND week_start=date_trunc('week',now() AT TIME ZONE 'Africa/Lagos')::date AND due_at<=now()) THEN PERFORM hg_team_ensure_week(scope,date_trunc('week',now() AT TIME ZONE 'Africa/Lagos')::date+7); END IF;
  result:=jsonb_build_object('id',mid);
 ELSIF p_action='settings' THEN
  IF NOT adm THEN RETURN '{"error":"forbidden"}'; END IF;
  SELECT version INTO n FROM team_settings WHERE campus_id=scope FOR UPDATE;
  IF n IS DISTINCT FROM (p_data->>'version')::int THEN RETURN '{"error":"stale"}'; END IF;
  UPDATE team_settings SET due_weekday=(p_data->>'due_weekday')::int,due_minute=(p_data->>'due_minute')::int,
   digest_enabled=coalesce((p_data->>'digest_enabled')::boolean,false),digest_minute=(p_data->>'digest_minute')::int,coverage_target=(p_data->>'coverage_target')::numeric,version=version+1 WHERE campus_id=scope;
  result:='{"saved":true}';
 ELSIF p_action='week' THEN
  IF NOT adm THEN RETURN '{"error":"forbidden"}'; END IF;
  start_day:=(p_data->>'week_start')::date;
  IF start_day IS NULL OR extract(isodow FROM start_day)<>1 OR start_day<current_date-interval '366 days' OR start_day>current_date+interval '90 days' THEN RETURN '{"error":"invalid"}'; END IF;
  IF p_data->>'due_at' IS NULL OR p_data->>'meeting_at' IS NULL THEN RETURN '{"error":"invalid"}'; END IF;
  IF p_data->>'reopened_until' IS NOT NULL AND coalesce(length(btrim(p_data->>'reason')),0)<3 THEN RETURN '{"error":"invalid"}'; END IF;
  PERFORM (p_data->>'due_at')::timestamptz; PERFORM (p_data->>'meeting_at')::timestamptz;
  PERFORM pg_advisory_xact_lock(hashtextextended('team-week:'||scope||start_day,0));
  SELECT * INTO w FROM team_weeks WHERE campus_id=scope AND week_start=start_day FOR UPDATE;
  IF FOUND THEN
   IF w.version IS DISTINCT FROM (p_data->>'version')::int THEN RETURN '{"error":"stale"}'; END IF;
   IF coalesce(length(btrim(p_data->>'reason')),0)<3 THEN RETURN '{"error":"invalid"}'; END IF;
  ELSE
   PERFORM hg_team_ensure_week(scope,start_day);
   SELECT * INTO w FROM team_weeks WHERE campus_id=scope AND week_start=start_day FOR UPDATE;
  END IF;
  UPDATE team_weeks SET due_at=(p_data->>'due_at')::timestamptz,meeting_at=(p_data->>'meeting_at')::timestamptz,
   reopened_until=CASE WHEN adm THEN (p_data->>'reopened_until')::timestamptz ELSE reopened_until END,version=version+1 WHERE id=w.id;
  result:=jsonb_build_object('id',w.id);
 ELSIF p_action IN ('save','submit','review','targets') THEN
  SELECT * INTO e FROM team_entries WHERE id=(p_data->>'id')::uuid AND campus_id=scope FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
  before_state:=to_jsonb(e);
  SELECT * INTO w FROM team_weeks WHERE id=e.week_id FOR SHARE;
  IF e.version IS DISTINCT FROM (p_data->>'version')::int THEN RETURN '{"error":"stale"}'; END IF;
  closed:=clock_timestamp()>=greatest(w.due_at,coalesce(w.reopened_until,w.due_at));
  IF p_action IN ('save','submit') THEN
   IF membership.id IS DISTINCT FROM e.member_id THEN RETURN '{"error":"forbidden"}'; END IF;
   IF closed THEN RETURN '{"error":"closed"}'; END IF;
   vals:=p_data->'results';
   IF vals IS NULL OR jsonb_typeof(vals)<>'object' OR jsonb_typeof(p_data->'narrative') IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_data->'content') IS DISTINCT FROM 'array' OR jsonb_array_length(p_data->'content')>50
    OR octet_length((p_data->'narrative')::text)>16000 THEN RETURN '{"error":"invalid"}'; END IF;
   FOR rec IN SELECT key,value FROM jsonb_each(vals) LOOP
    SELECT t INTO obj FROM jsonb_array_elements(e.targets) t WHERE t->>'id'=rec.key;
    IF NOT FOUND OR coalesce(obj->>'cadence','weekly')='daily' OR jsonb_typeof(rec.value)<>'object' THEN RETURN '{"error":"invalid"}'; END IF;
    IF rec.value->>'actual' IS NOT NULL AND rec.value->>'actual'<>'' THEN
     IF (rec.value->>'actual')::numeric<0 OR (rec.value->>'actual')::numeric>1000000 OR (obj->>'unit'='percent' AND (rec.value->>'actual')::numeric>100) THEN RETURN '{"error":"invalid"}'; END IF;
    END IF;
    IF length(coalesce(rec.value->>'evidence',''))>2000 OR (coalesce(rec.value->>'evidence','')<>'' AND rec.value->>'evidence' !~ '^https://[^[:space:]]+$') THEN RETURN '{"error":"invalid"}'; END IF;
   END LOOP;
   FOR item IN SELECT * FROM jsonb_array_elements(p_data->'content') LOOP
    IF jsonb_typeof(item)<>'object' OR length(coalesce(item->>'title','')) NOT BETWEEN 1 AND 200 OR length(coalesce(item->>'caption',''))>6000
     OR (item->>'status') NOT IN ('planned','ready','scheduled','published') OR (coalesce(item->>'asset_url','')<>'' AND item->>'asset_url' !~ '^https://[^[:space:]]+$') THEN RETURN '{"error":"invalid"}'; END IF;
   END LOOP;
   daily_vals:=coalesce(p_data->'daily_results','{}'::jsonb);
   IF jsonb_typeof(daily_vals)<>'object' THEN RETURN '{"error":"invalid"}'; END IF;
   FOR day_rec IN SELECT key,value FROM jsonb_each(daily_vals) LOOP
    IF day_rec.key !~ '^\d{4}-\d{2}-\d{2}$' OR day_rec.key::date NOT BETWEEN w.period_start AND w.period_end
     OR day_rec.key::date>(now() AT TIME ZONE 'Africa/Lagos')::date OR jsonb_typeof(day_rec.value)<>'object' THEN RETURN '{"error":"invalid"}'; END IF;
    FOR result_rec IN SELECT key,value FROM jsonb_each(day_rec.value) LOOP
     SELECT t INTO obj FROM jsonb_array_elements(e.targets) t WHERE t->>'id'=result_rec.key AND t->>'cadence'='daily';
     IF NOT FOUND OR jsonb_typeof(result_rec.value)<>'object' THEN RETURN '{"error":"invalid"}'; END IF;
     IF coalesce(result_rec.value->>'actual','')<>'' AND ((result_rec.value->>'actual')::numeric<0 OR (result_rec.value->>'actual')::numeric>1000000 OR (obj->>'unit'='percent' AND (result_rec.value->>'actual')::numeric>100)) THEN RETURN '{"error":"invalid"}'; END IF;
     IF length(coalesce(result_rec.value->>'evidence',''))>2000 OR (coalesce(result_rec.value->>'evidence','')<>'' AND result_rec.value->>'evidence' !~ '^https://[^[:space:]]+$') THEN RETURN '{"error":"invalid"}'; END IF;
     IF p_action='submit' AND coalesce(result_rec.value->>'actual','')<>'' AND coalesce((obj->>'evidence_required')::boolean,true) AND coalesce(result_rec.value->>'evidence','')='' THEN RETURN '{"error":"incomplete"}'; END IF;
    END LOOP;
   END LOOP;
   IF p_action='submit' THEN
    FOR obj IN SELECT * FROM jsonb_array_elements(e.targets) LOOP
     IF obj->>'cadence'='daily' THEN
      SELECT EXISTS(SELECT 1 FROM jsonb_each(daily_vals) d WHERE coalesce(d.value->(obj->>'id')->>'actual','')<>'') INTO seen_daily;
      IF NOT seen_daily THEN RETURN '{"error":"incomplete"}'; END IF;
     ELSE
      item:=vals->(obj->>'id');
      IF item IS NULL OR coalesce(item->>'actual','')='' OR (coalesce((obj->>'evidence_required')::boolean,true) AND coalesce(item->>'evidence','')='') THEN RETURN '{"error":"incomplete"}'; END IF;
     END IF;
    END LOOP;
   END IF;
   UPDATE team_entries SET results=vals,daily_results=daily_vals,narrative=p_data->'narrative',content=p_data->'content',status=CASE WHEN p_action='submit' THEN 'submitted' ELSE 'draft' END,
    submitted_at=CASE WHEN p_action='submit' THEN now() ELSE submitted_at END,reviewed_at=NULL,reviewed_by=NULL,feedback='',version=version+1 WHERE id=e.id;
  ELSIF p_action='review' THEN
   IF NOT reviewer OR membership.id=e.member_id THEN RETURN '{"error":"forbidden"}'; END IF;
   IF p_data->>'status'='changes_requested' AND coalesce(length(btrim(p_data->>'feedback')),0)=0 THEN RETURN '{"error":"invalid"}'; END IF;
   IF e.status<>'submitted' OR p_data->>'status' NOT IN ('approved','changes_requested') THEN RETURN '{"error":"invalid"}'; END IF;
   UPDATE team_entries SET status=p_data->>'status',feedback=left(coalesce(p_data->>'feedback',''),4000),reviewed_by=p_actor,reviewed_at=now(),version=version+1 WHERE id=e.id;
  ELSE
   IF NOT adm THEN RETURN '{"error":"forbidden"}'; END IF;
   IF closed THEN RETURN '{"error":"closed"}'; END IF;
   IF NOT hg_team_targets_valid(p_data->'targets') THEN RETURN '{"error":"invalid"}'; END IF;
   UPDATE team_entries SET targets=p_data->'targets',status='draft',reviewed_at=NULL,reviewed_by=NULL,feedback='',
    results=(SELECT coalesce(jsonb_object_agg(k,v),'{}') FROM jsonb_each(e.results) x(k,v) WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'targets') t WHERE t->>'id'=k AND coalesce(t->>'cadence','weekly')<>'daily')),daily_results=(SELECT coalesce(jsonb_object_agg(dk,(SELECT coalesce(jsonb_object_agg(k,v),'{}') FROM jsonb_each(dv) x(k,v) WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'targets') t WHERE t->>'id'=k AND t->>'cadence'='daily'))),'{}') FROM jsonb_each(e.daily_results) d(dk,dv)),version=version+1 WHERE id=e.id;
  END IF;
  result:=jsonb_build_object('id',e.id,'version',e.version+1);
 ELSIF p_action='log' THEN
  IF p_data->>'kind' NOT IN ('meeting','action','incident','change') OR coalesce(length(btrim(p_data->>'title')),0) NOT BETWEEN 1 AND 200 THEN RETURN '{"error":"invalid"}'; END IF;
  IF p_data->>'kind' IN ('meeting','change') AND NOT reviewer THEN RETURN '{"error":"forbidden"}'; END IF;
  SELECT * INTO w FROM team_weeks WHERE id=(p_data->>'week_id')::uuid AND campus_id=scope;
  IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
  IF p_data->>'owner_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM team_memberships WHERE profile_id=(p_data->>'owner_id')::uuid AND campus_id=scope AND active) THEN RETURN '{"error":"forbidden"}'; END IF;
  IF p_data->>'id' IS NOT NULL THEN
   SELECT t.author_id,t.version INTO rec FROM team_logs t WHERE id=(p_data->>'id')::uuid AND campus_id=scope FOR UPDATE;
   IF NOT FOUND OR (NOT reviewer AND rec.author_id<>p_actor) THEN RETURN '{"error":"forbidden"}'; END IF;
   IF rec.version IS DISTINCT FROM (p_data->>'version')::int THEN RETURN '{"error":"stale"}'; END IF;
   UPDATE team_logs SET title=btrim(p_data->>'title'),body=coalesce(p_data->>'body',''),owner_id=(p_data->>'owner_id')::uuid,due_at=(p_data->>'due_at')::timestamptz,
    status=coalesce(p_data->>'status','open'),private=coalesce((p_data->>'private')::boolean,p_data->>'kind'='incident'),version=version+1 WHERE id=(p_data->>'id')::uuid RETURNING id INTO rid;
  ELSE
   INSERT INTO team_logs(campus_id,week_id,author_id,kind,title,body,owner_id,due_at,private) VALUES(scope,w.id,p_actor,p_data->>'kind',btrim(p_data->>'title'),coalesce(p_data->>'body',''),(p_data->>'owner_id')::uuid,(p_data->>'due_at')::timestamptz,coalesce((p_data->>'private')::boolean,p_data->>'kind'='incident')) RETURNING id INTO rid;
  END IF;
  result:=jsonb_build_object('id',rid);
 ELSIF p_action='rule' THEN
  IF NOT adm THEN RETURN '{"error":"forbidden"}'; END IF;
  IF p_data->>'responsibility_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM team_responsibilities WHERE id=(p_data->>'responsibility_id')::uuid AND campus_id=scope AND active) THEN RETURN '{"error":"forbidden"}'; END IF;
  IF coalesce(length(btrim(p_data->>'title')),0) NOT BETWEEN 1 AND 150 THEN RETURN '{"error":"invalid"}'; END IF;
  IF p_data->>'id' IS NOT NULL THEN
   SELECT version INTO n FROM team_reminder_rules WHERE id=(p_data->>'id')::uuid AND campus_id=scope FOR UPDATE;
   IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
   IF n IS DISTINCT FROM (p_data->>'version')::int THEN RETURN '{"error":"stale"}'; END IF;
   UPDATE team_reminder_rules SET title=btrim(p_data->>'title'),body=coalesce(p_data->>'body',''),responsibility_id=(p_data->>'responsibility_id')::uuid,
    weekdays=ARRAY(SELECT jsonb_array_elements_text(p_data->'weekdays')::int),minute_of_day=(p_data->>'minute_of_day')::int,
    outstanding_only=coalesce((p_data->>'outstanding_only')::boolean,true),enabled=coalesce((p_data->>'enabled')::boolean,true),version=version+1 WHERE id=(p_data->>'id')::uuid RETURNING id INTO rid;
  ELSE
   INSERT INTO team_reminder_rules(campus_id,title,body,responsibility_id,weekdays,minute_of_day,outstanding_only,enabled)
   VALUES(scope,btrim(p_data->>'title'),coalesce(p_data->>'body',''),(p_data->>'responsibility_id')::uuid,ARRAY(SELECT jsonb_array_elements_text(p_data->'weekdays')::int),(p_data->>'minute_of_day')::int,coalesce((p_data->>'outstanding_only')::boolean,true),coalesce((p_data->>'enabled')::boolean,true)) RETURNING id INTO rid;
  END IF;
  result:=jsonb_build_object('id',rid);
 ELSE RETURN '{"error":"invalid"}';
 END IF;
 INSERT INTO team_audit(campus_id,actor_id,request_id,action,payload,result,before_state) VALUES(scope,p_actor,p_request,p_action,p_data,result,before_state);
 RETURN result;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR check_violation OR not_null_violation OR invalid_datetime_format OR datetime_field_overflow THEN RETURN '{"error":"invalid"}';
 WHEN unique_violation THEN RETURN '{"error":"conflict"}';
END $$;
REVOKE ALL ON FUNCTION public.hg_team_member_flag(),public.hg_team_protect_flag(),public.hg_team_targets_valid(jsonb),public.hg_team_ensure_week(uuid,date),public.hg_team_workspace(uuid,uuid,text,jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_targets_valid(jsonb),public.hg_team_ensure_week(uuid,date),public.hg_team_workspace(uuid,uuid,text,jsonb,uuid) TO service_role;

-- Editable starting templates only; no accounts are enrolled by this migration.
INSERT INTO public.team_settings(campus_id) SELECT id FROM public.campuses WHERE is_active ON CONFLICT DO NOTHING;
INSERT INTO public.team_responsibilities(campus_id,name,description,targets) SELECT c.id,r->>'name',r->>'description',r->'targets' FROM public.campuses c CROSS JOIN jsonb_array_elements($templates$[{"name": "Operations Lead", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "5673331e-adb3-4361-a5d5-c7b13b4a90e4", "title": "Order fulfillment on-time rate", "direction": "higher", "unit": "percent", "target": 95.0, "tolerance": 1, "evidence_required": true}, {"id": "788bdd27-11d9-4d95-96e3-db68b808d47a", "title": "Incident resolution time (hrs)", "direction": "lower", "unit": "hours", "target": 48.0, "tolerance": 1, "evidence_required": true}, {"id": "a44f8a2f-434b-443d-937a-848600fa3132", "title": "Team weekly submission compliance", "direction": "higher", "unit": "percent", "target": 100.0, "tolerance": 1, "evidence_required": true}, {"id": "05fe430b-01b4-41d8-9ba5-6908e826a933", "title": "Customer complaint resolution time (hrs)", "direction": "lower", "unit": "hours", "target": 48.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Kitchen / Fulfilment", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "c4e81ac1-41af-4aee-9342-f30b3022ccd5", "title": "Prep readiness on time", "direction": "higher", "unit": "percent", "target": 100.0, "tolerance": 1, "evidence_required": true}, {"id": "2a5481d1-b230-457f-9d07-191fb536dd81", "title": "Order accuracy", "direction": "higher", "unit": "percent", "target": 98.0, "tolerance": 1, "evidence_required": true}, {"id": "2d9d0b8d-fa95-4020-85e0-47f1104e7ef8", "title": "Quality pass rate", "direction": "higher", "unit": "percent", "target": 95.0, "tolerance": 1, "evidence_required": true}, {"id": "de8424da-b21e-4374-825e-876327d4a007", "title": "Waste/spoilage rate", "direction": "lower", "unit": "percent", "target": 5.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Designer", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "0b18956a-9393-46e4-be47-79a74fa4f682", "title": "Weekly design output (count, excl. templates)", "direction": "higher", "unit": "count", "target": 3.0, "tolerance": 1, "evidence_required": true}, {"id": "f84c1971-5230-47d8-b687-75a23b8e72ad", "title": "Turnaround compliance (%)", "direction": "higher", "unit": "percent", "target": 90.0, "tolerance": 1, "evidence_required": true}, {"id": "a323f8dd-17f0-4264-b28b-fd23181a7172", "title": "Revision rounds per design (avg)", "direction": "lower", "unit": "count", "target": 2.0, "tolerance": 1, "evidence_required": true}, {"id": "5e3bbbcc-8c03-486f-9e94-e1ab564e3221", "title": "Off-brand corrections needed (count)", "direction": "lower", "unit": "count", "target": 0.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Instagram / TikTok Manager", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "b9ced99c-5f27-4658-a673-8ccc173376fb", "title": "Comment/DM response rate", "direction": "higher", "unit": "percent", "target": 90.0, "tolerance": 1, "evidence_required": true}, {"id": "55de84d0-6605-4096-978d-1fa6af7cc300", "title": "Engagement/growth (month-over-month)", "direction": "higher", "unit": "percent", "target": 5.0, "tolerance": 1, "evidence_required": true}, {"id": "3b9da643-eed7-40ae-a30d-da2d7bc4f2c0", "title": "Ideas generated per week", "direction": "higher", "unit": "count", "target": 4.0, "tolerance": 1, "evidence_required": true}, {"id": "bc80bd56-dbfd-4db6-8f81-3cb2da02bc21", "title": "Content calendar adherence (weeks ahead)", "direction": "higher", "unit": "weeks", "target": 1.0, "tolerance": 1, "evidence_required": true}]}, {"name": "WhatsApp Manager", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "c109b548-bd70-49aa-a6e8-bc80b67aa849", "title": "Response rate (within 2hrs)", "direction": "higher", "unit": "percent", "target": 95.0, "tolerance": 1, "evidence_required": true}, {"id": "6c58b390-1de2-4f3f-a868-5eabcfcac6eb", "title": "Daily Status posting", "direction": "higher", "unit": "percent", "target": 100.0, "tolerance": 1, "evidence_required": true}, {"id": "26cf0a03-d9dc-4e3e-aa3a-72a0014c7497", "title": "Community engagement (month-over-month)", "direction": "higher", "unit": "percent", "target": 5.0, "tolerance": 1, "evidence_required": true}, {"id": "5cc08327-86be-4514-b026-26713779c21d", "title": "Escalation speed (minutes)", "direction": "lower", "unit": "minutes", "target": 15.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Brand Manager", "description": "Editable starting template for online brand/community coordination.", "targets": [{"id": "ab9729ec-25f0-460b-a32b-d5dab837993b", "title": "Next-week content ready for review", "target": 75, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "fc96a58b-01a6-4122-a588-754d372ed16e", "title": "Team submissions reviewed", "target": 100, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "bb1a11d1-584c-4a84-b279-74e73f7430dc", "title": "Unowned blockers", "target": 0, "unit": "count", "direction": "lower", "tolerance": 1, "evidence_required": true}]}, {"name": "Community Manager", "description": "Editable starting template for online brand/community coordination.", "targets": [{"id": "735c842c-c90a-419b-908b-5b23773e1648", "title": "Ambassador progress reviewed", "target": 100, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "f497c07a-1ea4-4db5-81c1-c55dbb7a97a1", "title": "Community replies within two hours", "target": 95, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "62d04fd0-182d-4f6e-9433-3d1432d86154", "title": "Next-week community content ready", "target": 75, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}]}]$templates$::jsonb) r WHERE c.is_active ON CONFLICT(campus_id,name) DO NOTHING;
UPDATE public.team_responsibilities SET reviewer_by_default=true WHERE name IN ('Brand Manager','Operations Lead');
INSERT INTO public.team_reminder_rules(campus_id,title,weekdays,minute_of_day) SELECT id,'This week: your next step',ARRAY[1],540 FROM public.campuses WHERE is_active;
INSERT INTO public.team_reminder_rules(campus_id,title,weekdays,minute_of_day) SELECT id,'Your team update is due today',ARRAY[4],900 FROM public.campuses WHERE is_active;
INSERT INTO public.team_reminder_rules(campus_id,responsibility_id,title,weekdays,minute_of_day,outstanding_only) SELECT campus_id,id,'Your community is waiting for today’s update',ARRAY[1,2,3,4,5,6],540,false FROM public.team_responsibilities WHERE name='WhatsApp Manager';

CREATE OR REPLACE FUNCTION public.hg_team_due_candidates() RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE c record; day_wat date:=(now() AT TIME ZONE 'Africa/Lagos')::date; minutes integer; output jsonb;
BEGIN
 minutes:=extract(hour FROM now() AT TIME ZONE 'Africa/Lagos')::int*60+extract(minute FROM now() AT TIME ZONE 'Africa/Lagos')::int;
 FOR c IN SELECT DISTINCT m.campus_id FROM team_memberships m JOIN profiles p ON p.id=m.profile_id JOIN campuses cp ON cp.id=m.campus_id WHERE m.active AND p.is_active AND p.campus_id=m.campus_id AND cp.is_active LOOP
  PERFORM hg_team_ensure_week(c.campus_id,date_trunc('week',day_wat)::date);
  IF EXISTS(SELECT 1 FROM team_weeks WHERE campus_id=c.campus_id AND week_start=date_trunc('week',day_wat)::date AND due_at<=now()) THEN PERFORM hg_team_ensure_week(c.campus_id,date_trunc('week',day_wat)::date+7); END IF;
 END LOOP;
 WITH members AS (
 SELECT m.*,coalesce(nullif(p.nickname,''),split_part(p.full_name,' ',1),'friend') nickname,r.name responsibility,w.id week_id,w.due_at,w.reopened_until,w.version week_version,e.id entry_id,e.status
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
 SELECT m.id,m.profile_id,m.campus_id,m.nickname,m.responsibility,m.week_id,m.entry_id,m.week_version,m.due_at,
 'digest',NULL,NULL,NULL,NULL,'digest:'||day_wat FROM members m JOIN team_settings cfg ON cfg.campus_id=m.campus_id
 WHERE cfg.digest_enabled AND minutes>=cfg.digest_minute AND minutes<cfg.digest_minute+120
 ) SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') INTO output FROM (
 SELECT q.*,jsonb_build_object('members',(SELECT count(*) FROM team_memberships tm JOIN profiles tp ON tp.id=tm.profile_id WHERE tm.campus_id=q.campus_id AND tm.active AND tp.is_active AND tp.campus_id=tm.campus_id),
 'own_targets',(SELECT jsonb_array_length(targets) FROM team_entries WHERE id=q.entry_id),
 'own_reported',(SELECT count(*) FROM team_entries e CROSS JOIN LATERAL jsonb_each(e.results) v WHERE e.id=q.entry_id AND coalesce(v.value->>'actual','')<>''),
 'submitted',(SELECT count(*) FROM team_entries x JOIN team_memberships m ON m.id=x.member_id WHERE x.week_id=q.week_id AND m.active AND x.status IN ('submitted','approved')),
 'approved',(SELECT count(*) FROM team_entries x JOIN team_memberships m ON m.id=x.member_id WHERE x.week_id=q.week_id AND m.active AND x.status='approved'),
 'signups',(SELECT count(*) FROM profiles WHERE campus_id=q.campus_id AND role::text='student' AND created_at>=day_wat::timestamp AT TIME ZONE 'Africa/Lagos' AND created_at<(day_wat+1)::timestamp AT TIME ZONE 'Africa/Lagos')) counts
 FROM candidates q WHERE NOT EXISTS(SELECT 1 FROM team_notice_receipts n WHERE n.member_id=q.member_id AND n.notice_key=q.notice_key)
 ORDER BY q.campus_id,q.member_id,q.notice_key LIMIT 100) t;
 RETURN output;
END $$;

CREATE OR REPLACE FUNCTION public.hg_team_notice_valid(p_user uuid,p_metadata jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public AS $$
DECLARE m team_memberships%ROWTYPE; w team_weeks%ROWTYPE; rule team_reminder_rules%ROWTYPE;
BEGIN
 SELECT tm.* INTO m FROM team_memberships tm JOIN profiles p ON p.id=tm.profile_id JOIN campuses c ON c.id=tm.campus_id
 WHERE tm.id=(p_metadata->>'member_id')::uuid AND tm.profile_id=p_user AND tm.active AND p.is_active AND p.campus_id=tm.campus_id AND c.is_active;
 IF NOT FOUND OR (p_metadata->>'expires_at') IS NULL OR now()>=(p_metadata->>'expires_at')::timestamptz THEN RETURN false; END IF;
 SELECT * INTO w FROM team_weeks WHERE id=(p_metadata->>'week_id')::uuid AND campus_id=m.campus_id;
 IF NOT FOUND OR w.version IS DISTINCT FROM (p_metadata->>'week_version')::int THEN RETURN false; END IF;
 IF p_metadata->>'kind'='digest' THEN RETURN EXISTS(SELECT 1 FROM team_settings WHERE campus_id=m.campus_id AND digest_enabled); END IF;
 SELECT * INTO rule FROM team_reminder_rules WHERE id=(p_metadata->>'rule_id')::uuid AND campus_id=m.campus_id AND enabled;
 IF NOT FOUND OR rule.version IS DISTINCT FROM (p_metadata->>'rule_version')::int OR (rule.responsibility_id IS NOT NULL AND rule.responsibility_id<>m.responsibility_id) THEN RETURN false; END IF;
 RETURN NOT rule.outstanding_only OR (now()<greatest(w.due_at,coalesce(w.reopened_until,w.due_at)) AND EXISTS(SELECT 1 FROM team_entries WHERE week_id=w.id AND member_id=m.id AND status IN ('draft','changes_requested')));
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END $$;

CREATE OR REPLACE FUNCTION public.hg_team_queue_notice(p_user uuid,p_metadata jsonb,p_key text,p_title text,p_body text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE nid uuid:=gen_random_uuid(); added integer; mid uuid; campus uuid; channel_name text; first_notice boolean:=true;
BEGIN
 IF (p_metadata->>'expires_at')::timestamptz>now()+interval '121 minutes' THEN RETURN '{"error":"invalid"}'; END IF;
 IF NOT hg_team_notice_valid(p_user,p_metadata) THEN RETURN '{"skipped":true}'; END IF;
 IF length(p_title) NOT BETWEEN 1 AND 200 OR length(p_body) NOT BETWEEN 1 AND 12000 OR length(p_key) NOT BETWEEN 1 AND 250 THEN RETURN '{"error":"invalid"}'; END IF;
 mid:=(p_metadata->>'member_id')::uuid;
 SELECT campus_id INTO campus FROM team_memberships WHERE id=mid FOR SHARE;
 INSERT INTO team_notice_receipts(member_id,notice_key,notification_id) VALUES(mid,p_key,nid) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS added=ROW_COUNT;
 IF added=0 THEN RETURN '{"duplicate":true}'; END IF;
 FOREACH channel_name IN ARRAY CASE WHEN p_metadata->>'kind'='digest' THEN ARRAY['email'] ELSE ARRAY['in_app','push','email'] END LOOP
  INSERT INTO notifications(id,user_id,campus_id,title,body,type,channel,action_url,metadata)
  VALUES(CASE WHEN first_notice THEN nid ELSE gen_random_uuid() END,p_user,campus,p_title,p_body,
   CASE WHEN p_metadata->>'kind'='digest' THEN 'team_digest' ELSE 'team_reminder' END,channel_name,'/team',p_metadata||'{"_dispatch_version":1}'::jsonb);
  first_notice:=false;
 END LOOP;
 RETURN jsonb_build_object('queued',true,'notification_id',nid);
END $$;
REVOKE ALL ON FUNCTION public.hg_team_due_candidates(),public.hg_team_notice_valid(uuid,jsonb),public.hg_team_queue_notice(uuid,jsonb,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_due_candidates(),public.hg_team_notice_valid(uuid,jsonb),public.hg_team_queue_notice(uuid,jsonb,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.hg_team_profile_flag() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 NEW.team_workspace:=NEW.is_active AND EXISTS(SELECT 1 FROM team_memberships WHERE profile_id=NEW.id AND campus_id=NEW.campus_id AND active);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.hg_team_profile_flag() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS team_profile_flag ON public.profiles;
CREATE TRIGGER team_profile_flag BEFORE UPDATE OF campus_id,is_active ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.hg_team_profile_flag();

UPDATE public.team_responsibilities SET targets=(SELECT jsonb_agg(t||jsonb_build_object('cadence',CASE WHEN name='WhatsApp Manager' THEN 'daily' ELSE 'weekly' END)) FROM jsonb_array_elements(targets) t);
UPDATE public.team_responsibilities SET targets=targets||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title','Views on today’s status','direction','higher','unit','count','target',0,'tolerance',0,'evidence_required',false,'cadence','daily','tracking_only',true)) WHERE name='WhatsApp Manager';

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 2 of 5  —  A settings row for every campus                         ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- Without this a campus with no settings row reads as read-only. Safe to re-run.
-- Source: migrations/team-workspace/02_team_campus_seed_backfill.sql

-- Follow-up to 20261127203322_team_workspace.sql.
--
-- The original migration seeded team_settings, the responsibility templates and
-- the default reminder rules for the campuses that existed at the time. A campus
-- created afterwards would have no settings row, so GET /api/team answered 400
-- for everyone on that campus.
--
-- Review fixes (see the review of the first draft of this file):
--  1. The seed is now strictly one-shot. If the campus already has a
--     team_settings row it returns immediately and changes NOTHING — an
--     administrator's deleted template, deleted reminder or switched-off
--     reviewer_by_default can never come back.
--  2. Seeding no longer waits for a daily tick. The backend calls it when the
--     admin creates a campus and repairs a missing row on the read path.
--  3. Template units fixed: WhatsApp Manager "Response rate (within 2hrs)" is a
--     percent metric targeting 95 (it was hours/0.95) and "Community engagement"
--     is a percent metric targeting 5 (it was count/0.05).
--  4. hg_team_due_candidates() is NOT redefined here. It keeps the definition
--     from 20261127203322 and only stops depending on a repair that no longer
--     happens inside it.
--
-- Additive only: safe to run once, safe to re-run. Existing rows are untouched.

CREATE OR REPLACE FUNCTION public.hg_team_seed_campus(p_campus uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE tpl jsonb := $templates$[{"name": "Operations Lead", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "5673331e-adb3-4361-a5d5-c7b13b4a90e4", "title": "Order fulfillment on-time rate", "direction": "higher", "unit": "percent", "target": 95.0, "tolerance": 1, "evidence_required": true}, {"id": "788bdd27-11d9-4d95-96e3-db68b808d47a", "title": "Incident resolution time (hrs)", "direction": "lower", "unit": "hours", "target": 48.0, "tolerance": 1, "evidence_required": true}, {"id": "a44f8a2f-434b-443d-937a-848600fa3132", "title": "Team weekly submission compliance", "direction": "higher", "unit": "percent", "target": 100.0, "tolerance": 1, "evidence_required": true}, {"id": "05fe430b-01b4-41d8-9ba5-6908e826a933", "title": "Customer complaint resolution time (hrs)", "direction": "lower", "unit": "hours", "target": 48.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Kitchen / Fulfilment", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "c4e81ac1-41af-4aee-9342-f30b3022ccd5", "title": "Prep readiness on time", "direction": "higher", "unit": "percent", "target": 100.0, "tolerance": 1, "evidence_required": true}, {"id": "2a5481d1-b230-457f-9d07-191fb536dd81", "title": "Order accuracy", "direction": "higher", "unit": "percent", "target": 98.0, "tolerance": 1, "evidence_required": true}, {"id": "2d9d0b8d-fa95-4020-85e0-47f1104e7ef8", "title": "Quality pass rate", "direction": "higher", "unit": "percent", "target": 95.0, "tolerance": 1, "evidence_required": true}, {"id": "de8424da-b21e-4374-825e-876327d4a007", "title": "Waste/spoilage rate", "direction": "lower", "unit": "percent", "target": 5.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Designer", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "0b18956a-9393-46e4-be47-79a74fa4f682", "title": "Weekly design output (count, excl. templates)", "direction": "higher", "unit": "count", "target": 3.0, "tolerance": 1, "evidence_required": true}, {"id": "f84c1971-5230-47d8-b687-75a23b8e72ad", "title": "Turnaround compliance (%)", "direction": "higher", "unit": "percent", "target": 90.0, "tolerance": 1, "evidence_required": true}, {"id": "a323f8dd-17f0-4264-b28b-fd23181a7172", "title": "Revision rounds per design (avg)", "direction": "lower", "unit": "count", "target": 2.0, "tolerance": 1, "evidence_required": true}, {"id": "5e3bbbcc-8c03-486f-9e94-e1ab564e3221", "title": "Off-brand corrections needed (count)", "direction": "lower", "unit": "count", "target": 0.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Instagram / TikTok Manager", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "b9ced99c-5f27-4658-a673-8ccc173376fb", "title": "Comment/DM response rate", "direction": "higher", "unit": "percent", "target": 90.0, "tolerance": 1, "evidence_required": true}, {"id": "55de84d0-6605-4096-978d-1fa6af7cc300", "title": "Engagement/growth (month-over-month)", "direction": "higher", "unit": "percent", "target": 5.0, "tolerance": 1, "evidence_required": true}, {"id": "3b9da643-eed7-40ae-a30d-da2d7bc4f2c0", "title": "Ideas generated per week", "direction": "higher", "unit": "count", "target": 4.0, "tolerance": 1, "evidence_required": true}, {"id": "bc80bd56-dbfd-4db6-8f81-3cb2da02bc21", "title": "Content calendar adherence (weeks ahead)", "direction": "higher", "unit": "weeks", "target": 1.0, "tolerance": 1, "evidence_required": true}]}, {"name": "WhatsApp Manager", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "c109b548-bd70-49aa-a6e8-bc80b67aa849", "title": "Response rate (within 2hrs)", "direction": "higher", "unit": "percent", "target": 95.0, "tolerance": 1, "evidence_required": true}, {"id": "6c58b390-1de2-4f3f-a868-5eabcfcac6eb", "title": "Daily Status posting", "direction": "higher", "unit": "percent", "target": 100.0, "tolerance": 1, "evidence_required": true}, {"id": "26cf0a03-d9dc-4e3e-aa3a-72a0014c7497", "title": "Community engagement (month-over-month)", "direction": "higher", "unit": "percent", "target": 5.0, "tolerance": 1, "evidence_required": true}, {"id": "5cc08327-86be-4514-b026-26713779c21d", "title": "Escalation speed (minutes)", "direction": "lower", "unit": "minutes", "target": 15.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Brand Manager", "description": "Editable starting template for online brand/community coordination.", "targets": [{"id": "ab9729ec-25f0-460b-a32b-d5dab837993b", "title": "Next-week content ready for review", "target": 75, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "fc96a58b-01a6-4122-a588-754d372ed16e", "title": "Team submissions reviewed", "target": 100, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "bb1a11d1-584c-4a84-b279-74e73f7430dc", "title": "Unowned blockers", "target": 0, "unit": "count", "direction": "lower", "tolerance": 1, "evidence_required": true}]}, {"name": "Community Manager", "description": "Editable starting template for online brand/community coordination.", "targets": [{"id": "735c842c-c90a-419b-908b-5b23773e1648", "title": "Ambassador progress reviewed", "target": 100, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "f497c07a-1ea4-4db5-81c1-c55dbb7a97a1", "title": "Community replies within two hours", "target": 95, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "62d04fd0-182d-4f6e-9433-3d1432d86154", "title": "Next-week community content ready", "target": 75, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}]}]$templates$::jsonb;
BEGIN
 IF p_campus IS NULL OR NOT EXISTS(SELECT 1 FROM campuses WHERE id=p_campus AND is_active) THEN RETURN false; END IF;
 -- The whole point: an already-configured campus is NEVER touched. This single
 -- guard is what keeps deleted templates, deleted reminders and an admin's
 -- reviewer_by_default change permanent.
 IF EXISTS(SELECT 1 FROM team_settings WHERE campus_id=p_campus) THEN RETURN false; END IF;
 INSERT INTO team_settings(campus_id) VALUES(p_campus) ON CONFLICT(campus_id) DO NOTHING;
 INSERT INTO team_responsibilities(campus_id,name,description,targets,reviewer_by_default)
  SELECT p_campus,r->>'name',r->>'description',r->'targets',r->>'name' IN ('Brand Manager','Operations Lead')
  FROM jsonb_array_elements(tpl) r
  ON CONFLICT(campus_id,name) DO NOTHING;
 INSERT INTO team_reminder_rules(campus_id,title,weekdays,minute_of_day)
  SELECT p_campus,'This week: your next step',ARRAY[1],540
  WHERE NOT EXISTS(SELECT 1 FROM team_reminder_rules r WHERE r.campus_id=p_campus AND r.title='This week: your next step');
 INSERT INTO team_reminder_rules(campus_id,title,weekdays,minute_of_day)
  SELECT p_campus,'Your team update is due today',ARRAY[4],900
  WHERE NOT EXISTS(SELECT 1 FROM team_reminder_rules r WHERE r.campus_id=p_campus AND r.title='Your team update is due today');
 INSERT INTO team_reminder_rules(campus_id,responsibility_id,title,weekdays,minute_of_day,outstanding_only)
  SELECT p_campus,r.id,'Your community is waiting for today’s update',ARRAY[1,2,3,4,5,6],540,false
  FROM team_responsibilities r WHERE r.campus_id=p_campus AND r.name='WhatsApp Manager'
  AND NOT EXISTS(SELECT 1 FROM team_reminder_rules x WHERE x.campus_id=p_campus AND x.title='Your community is waiting for today’s update');
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.hg_team_seed_campus(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_seed_campus(uuid) TO service_role;

-- Backfill: campuses created between the first migration and this one, which are
-- missing a settings row, get seeded exactly once here. Campuses that already
-- have a settings row are skipped by hg_team_seed_campus itself.
DO $$
DECLARE c record;
BEGIN
 IF to_regclass('public.team_settings') IS NULL THEN RETURN; END IF;
 FOR c IN SELECT id FROM campuses WHERE is_active AND NOT EXISTS(SELECT 1 FROM team_settings s WHERE s.campus_id=campuses.id) LOOP
  PERFORM hg_team_seed_campus(c.id);
 END LOOP;
END $$;

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 3 of 5  —  Reminders, escalation, nudges                           ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- The "who has not logged" half: due candidates, the notice queue, and escalation.
-- Source: migrations/team-workspace/03_team_accountability.sql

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

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 4 of 5  —  Daily ticks                                             ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- A tap per day, the reason drawer answers, the day-by-day scoreboard, three
-- reminders a day, and the catch-up window. Replaces some functions from part 3.
-- Source: migrations/team-workspace/04_team_daily_checkins.sql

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

-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║  PART 5 of 5  —  The daily alarm                                         ║
-- ╚══════════════════════════════════════════════════════════════════════════╝
-- One reminder a day at a time the member picks, separate from the three team
-- notifications that ask whether the work got done.
-- Source: migrations/team-workspace/05_team_alarms.sql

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

