-- Independent staff workflow: no profile/Auth/order triggers or existing data changes.
CREATE TABLE hg_internal.customer_outreach (
 campus_id uuid NOT NULL REFERENCES public.campuses(id),
 user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 shared_at timestamptz,
 shared_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 version uuid NOT NULL,
 snapshot jsonb NOT NULL DEFAULT '{}',
 PRIMARY KEY(campus_id,user_id)
);
CREATE TABLE hg_internal.customer_outreach_actions (
 request_id uuid PRIMARY KEY,
 actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 campus_id uuid NOT NULL REFERENCES public.campuses(id),
 user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 action text NOT NULL CHECK(action IN ('share','restore')),
 result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hg_internal.customer_outreach ENABLE ROW LEVEL SECURITY;
ALTER TABLE hg_internal.customer_outreach_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hg_internal.customer_outreach,hg_internal.customer_outreach_actions FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON hg_internal.customer_outreach,hg_internal.customer_outreach_actions TO service_role;
CREATE INDEX profiles_customer_outreach_queue ON public.profiles(campus_id,created_at,id) WHERE is_active AND role='student';

CREATE FUNCTION hg_internal.customer_whatsapp_phone(raw text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 WITH digits AS(SELECT regexp_replace(coalesce(raw,''),'[^0-9]','','g') value)
 SELECT CASE WHEN value~'^2340[0-9]{10}$' THEN '234'||right(value,10)
 WHEN value~'^0[0-9]{10}$' THEN '234'||right(value,10)
 WHEN value~'^[0-9]{10}$' THEN '234'||value ELSE value END FROM digits;
$$;
REVOKE ALL ON FUNCTION hg_internal.customer_whatsapp_phone(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hg_internal.customer_whatsapp_phone(text) TO service_role;

CREATE FUNCTION public.hg_customer_outreach(p_actor uuid,p_scope uuid,p_action text,p_data jsonb,p_default_template text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal AS $$
DECLARE actor profiles%rowtype;person profiles%rowtype;scope uuid;cfg system_settings%rowtype;
 rec hg_internal.customer_outreach%rowtype;prior hg_internal.customer_outreach_actions%rowtype;
 req uuid;target uuid;result jsonb;new_template text;contact_phone text;view_name text;q text;
 after_at timestamptz;after_id uuid;
BEGIN
 SELECT * INTO actor FROM profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND OR actor.role::text NOT IN ('super_admin','admin','community_manager') THEN RETURN '{"error":"forbidden"}';END IF;
 IF actor.role::text<>'super_admin' AND (actor.campus_id IS NULL OR (p_scope IS NOT NULL AND p_scope<>actor.campus_id)) THEN RETURN '{"error":"forbidden"}';END IF;
 scope:=CASE WHEN actor.role::text='super_admin' THEN p_scope ELSE actor.campus_id END;
 IF scope IS NULL THEN RETURN '{"error":"campus_required"}';END IF;
 IF NOT EXISTS(SELECT 1 FROM campuses WHERE id=scope AND is_active) THEN RETURN '{"error":"forbidden"}';END IF;
 SELECT * INTO cfg FROM system_settings WHERE key='customer_welcome_template' AND campus_id=scope AND NOT is_public;
 IF p_action='settings' THEN
  new_template:=p_data->>'template';
  IF jsonb_typeof(p_data->'template') IS DISTINCT FROM 'string' OR length(btrim(new_template)) NOT BETWEEN 1 AND 2000 THEN RETURN '{"error":"invalid"}';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('customer-outreach-settings:'||scope,0));
  SELECT * INTO cfg FROM system_settings WHERE key='customer_welcome_template' AND campus_id=scope AND NOT is_public;
  IF cfg.value IS DISTINCT FROM to_jsonb(new_template) THEN
   IF cfg.updated_at IS DISTINCT FROM (p_data->>'expected_updated_at')::timestamptz THEN RETURN '{"error":"changed"}';END IF;
   INSERT INTO system_settings(key,value,campus_id,is_public,description) VALUES('customer_welcome_template',to_jsonb(new_template),scope,false,'Welcome message for manual customer WhatsApp outreach')
   ON CONFLICT(key,campus_id) DO UPDATE SET value=EXCLUDED.value,updated_at=now(),is_public=false
   WHERE system_settings.updated_at IS NOT DISTINCT FROM (p_data->>'expected_updated_at')::timestamptz RETURNING * INTO cfg;
   IF NOT FOUND THEN RETURN '{"error":"changed"}';END IF;
   INSERT INTO admin_audit_logs(actor_id,actor_role,action,entity_type,entity_id,campus_id,after_value)
   VALUES(actor.id,actor.role::text,'customer_outreach_template_updated','system_settings','customer_welcome_template:'||scope,scope,jsonb_build_object('template',new_template));
  END IF;
  RETURN jsonb_build_object('template',cfg.value,'updated_at',cfg.updated_at);
 ELSIF p_action='list' THEN
  view_name:=coalesce(p_data->>'view','pending');q:=lower(btrim(coalesce(p_data->>'q','')));
  IF view_name NOT IN ('pending','shared') OR length(q)>100 THEN RETURN '{"error":"invalid"}';END IF;
  after_at:=(p_data->'after'->>'at')::timestamptz;after_id:=(p_data->'after'->>'id')::uuid;
  IF (after_at IS NULL)<>(after_id IS NULL) THEN RETURN '{"error":"invalid"}';END IF;
  WITH people AS MATERIALIZED(
   SELECT p.id,p.full_name,p.nickname,p.phone,p.created_at,r.shared_at,r.version,
    hg_internal.customer_whatsapp_phone(p.phone) whatsapp_phone
   FROM profiles p LEFT JOIN hg_internal.customer_outreach r ON r.user_id=p.id AND r.campus_id=scope
   WHERE p.campus_id=scope AND p.is_active AND p.role='student'
  ),matched AS MATERIALIZED(SELECT * FROM people WHERE (view_name='pending')=(shared_at IS NULL)
   AND (q='' OR strpos(lower(coalesce(full_name,'')||' '||coalesce(nickname,'')||' '||coalesce(phone,'')),q)>0)),
  page AS(SELECT * FROM matched WHERE after_at IS NULL OR (created_at,id)>(after_at,after_id) ORDER BY created_at,id LIMIT 51)
  SELECT jsonb_build_object('people',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY created_at,id),'[]') FROM(SELECT * FROM page ORDER BY created_at,id LIMIT 50)x),
   'has_more',(SELECT count(*)>50 FROM page),'total',(SELECT count(*) FROM matched),
   'pending',(SELECT count(*) FROM people WHERE shared_at IS NULL),'shared',(SELECT count(*) FROM people WHERE shared_at IS NOT NULL),
   'template',coalesce(cfg.value,to_jsonb(p_default_template)),'updated_at',cfg.updated_at,
   'campus_id',scope,'campus_name',(SELECT name FROM campuses WHERE id=scope)) INTO result;
  RETURN result;
 ELSIF p_action NOT IN ('share','restore') THEN RETURN '{"error":"invalid"}';END IF;

 target:=(p_data->>'user_id')::uuid;req:=(p_data->>'request_id')::uuid;
 IF target IS NULL OR req IS NULL THEN RETURN '{"error":"invalid"}';END IF;
 SELECT * INTO person FROM profiles WHERE id=target AND campus_id=scope AND is_active AND role='student' FOR SHARE;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('customer-outreach:'||scope||':'||target,0));
 SELECT * INTO rec FROM hg_internal.customer_outreach WHERE campus_id=scope AND user_id=target;
 SELECT * INTO prior FROM hg_internal.customer_outreach_actions WHERE request_id=req;
 IF FOUND THEN
  IF prior.actor_id IS DISTINCT FROM p_actor OR prior.campus_id<>scope OR prior.user_id<>target OR prior.action<>p_action THEN RETURN '{"error":"invalid"}';END IF;
  IF rec.version IS DISTINCT FROM req THEN RETURN '{"error":"changed"}';END IF;
  RETURN prior.result||'{"replayed":true}';
 END IF;
 IF p_action='share' THEN
  IF rec.shared_at IS NOT NULL THEN RETURN '{"error":"already_shared"}';END IF;
  contact_phone:=hg_internal.customer_whatsapp_phone(person.phone);
  IF contact_phone!~'^[1-9][0-9]{7,14}$' THEN RETURN '{"error":"phone"}';END IF;
  result:=jsonb_build_object('id',target,'full_name',person.full_name,'nickname',person.nickname,'phone',contact_phone,
    'template',coalesce(cfg.value,to_jsonb(p_default_template)),'version',req,'shared_at',now());
  INSERT INTO hg_internal.customer_outreach(campus_id,user_id,shared_at,shared_by,version,snapshot)
   VALUES(scope,target,now(),p_actor,req,result) ON CONFLICT(campus_id,user_id) DO UPDATE SET shared_at=EXCLUDED.shared_at,shared_by=EXCLUDED.shared_by,version=req,snapshot=result;
 ELSE
  IF rec.shared_at IS NULL OR rec.version IS DISTINCT FROM (p_data->>'expected_version')::uuid THEN RETURN '{"error":"changed"}';END IF;
  result:=jsonb_build_object('id',target,'version',req,'shared_at',NULL);
  UPDATE hg_internal.customer_outreach SET shared_at=NULL,shared_by=NULL,version=req WHERE campus_id=scope AND user_id=target;
 END IF;
 INSERT INTO hg_internal.customer_outreach_actions(request_id,actor_id,campus_id,user_id,action,result)
 VALUES(req,p_actor,scope,target,p_action,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.hg_customer_outreach(uuid,uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_customer_outreach(uuid,uuid,text,jsonb,text) TO service_role;
