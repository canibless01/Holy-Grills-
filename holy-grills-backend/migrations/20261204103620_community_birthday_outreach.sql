-- Reuse birthday data, mail recipient resolution and the durable notification outbox.
DO $$ BEGIN
 IF md5(pg_get_functiondef('hg_operations_email_recipients(uuid,text)'::regprocedure))<>'ea96742340e7fb1f66d5a661d96abfeb'
 OR md5(pg_get_functiondef('hg_community_activity(uuid,uuid,date,integer,integer,integer)'::regprocedure))<>'a8b6383aa230688a5bc0878443ddac8b'
 OR md5(pg_get_functiondef('hg_queue_birthday_reports(uuid)'::regprocedure))<>'85df83d2268ad6af75520921dc1bb6ca'
 THEN RAISE EXCEPTION 'Outreach source changed; inspect before applying'; END IF;
END $$;
CREATE FUNCTION hg_internal.birthday_outreach_people(p_scope uuid,p_month date)
RETURNS TABLE(id uuid,name text,phone text,faculty text,department text,role text,campus_id uuid,birthday_day integer,birthday text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT p.id,coalesce(nullif(btrim(p.nickname),''),p.full_name,''),p.phone,p.faculty,p.department,p.role::text,p.campus_id,
 extract(day FROM p.date_of_birth)::int,to_char(p.date_of_birth,'DD Mon') FROM profiles p
 WHERE p.is_active AND p.date_of_birth IS NOT NULL AND (p_scope IS NULL OR p.campus_id=p_scope)
 AND extract(month FROM p.date_of_birth)=extract(month FROM p_month);
$$;
REVOKE ALL ON FUNCTION hg_internal.birthday_outreach_people(uuid,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hg_internal.birthday_outreach_people(uuid,date) TO service_role;
DO $patch$ DECLARE body text;BEGIN
 body:=pg_get_functiondef('hg_operations_email_recipients(uuid,text)'::regprocedure);
 IF strpos(body,'p_kind=''abandoned_cart''')=0 THEN RAISE EXCEPTION 'Recipient source changed';END IF;
 EXECUTE replace(body,'p_kind=''abandoned_cart''','p_kind IN (''abandoned_cart'',''birthday_report'')');
 body:=pg_get_functiondef('hg_community_activity(uuid,uuid,date,integer,integer,integer)'::regprocedure);
 body:=replace(body,$old$SELECT id,name,phone,faculty,department,role,campus_id,extract(day FROM date_of_birth)::int birthday_day,to_char(date_of_birth,'DD Mon') birthday
  FROM people WHERE date_of_birth IS NOT NULL AND extract(month FROM date_of_birth)=extract(month FROM month_start)$old$,
 $new$SELECT * FROM hg_internal.birthday_outreach_people(scope,month_start)$new$);
 IF strpos(body,'birthdays AS MATERIALIZED(SELECT * FROM hg_internal.birthday_outreach_people')=0 THEN RAISE EXCEPTION 'Birthday roster source changed';END IF;
 EXECUTE body;
END $patch$;
CREATE FUNCTION public.hg_birthday_outreach(p_actor uuid,p_scope uuid,p_month date DEFAULT NULL,p_day date DEFAULT NULL,
 p_offset integer DEFAULT 0,p_values jsonb DEFAULT NULL,p_expected timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal AS $$
DECLARE actor profiles%rowtype;scope uuid;cfg system_settings%rowtype;first_day date;cfg_key text;people jsonb;total integer;
BEGIN
 SELECT * INTO actor FROM profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND OR actor.role::text NOT IN ('admin','super_admin','community_manager') THEN RETURN '{"error":"forbidden"}';END IF;
 IF actor.role::text<>'super_admin' AND (actor.campus_id IS NULL OR (p_scope IS NOT NULL AND p_scope<>actor.campus_id)) THEN RETURN '{"error":"forbidden"}';END IF;
 scope:=CASE WHEN actor.role::text='super_admin' THEN p_scope ELSE actor.campus_id END;
 IF scope IS NULL THEN RETURN '{"error":"campus_required"}';END IF;
 IF NOT EXISTS(SELECT 1 FROM campuses WHERE id=scope AND is_active) THEN RETURN '{"error":"forbidden"}';END IF;
 IF p_offset IS NULL OR p_offset<0 THEN RETURN '{"error":"invalid"}';END IF;
 first_day:=date_trunc('month',coalesce(p_day,p_month,(now() AT TIME ZONE 'Africa/Lagos')::date))::date;
 IF p_values IS NOT NULL THEN
  IF jsonb_typeof(p_values)<>'object' OR (p_values-ARRAY['advance_template','birthday_template','birthday_reminders_enabled','birthday_reminder_time','promo_reminders_enabled','promo_reminder_time','promo_reminder_days'])<>'{}' THEN RETURN '{"error":"invalid"}';END IF;
  FOREACH cfg_key IN ARRAY ARRAY['advance_template','birthday_template'] LOOP
   IF jsonb_typeof(p_values->cfg_key) IS DISTINCT FROM 'string' OR length(btrim(p_values->>cfg_key)) NOT BETWEEN 1 AND 2000 THEN RETURN '{"error":"invalid"}';END IF;
  END LOOP;
  FOREACH cfg_key IN ARRAY ARRAY['birthday_reminders_enabled','promo_reminders_enabled'] LOOP
   IF jsonb_typeof(p_values->cfg_key) IS DISTINCT FROM 'boolean' THEN RETURN '{"error":"invalid"}';END IF;
  END LOOP;
  FOREACH cfg_key IN ARRAY ARRAY['birthday_reminder_time','promo_reminder_time'] LOOP
   IF jsonb_typeof(p_values->cfg_key) IS DISTINCT FROM 'string' OR (p_values->>cfg_key)!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RETURN '{"error":"invalid"}';END IF;
  END LOOP;
  IF jsonb_typeof(p_values->'promo_reminder_days') IS DISTINCT FROM 'array' THEN RETURN '{"error":"invalid"}';END IF;
  IF jsonb_array_length(p_values->'promo_reminder_days') NOT BETWEEN 1 AND 7 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_values->'promo_reminder_days') d WHERE d !~ '^[0-6]$') THEN RETURN '{"error":"invalid"}';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('community-outreach:'||scope,0));
 END IF;
 SELECT * INTO cfg FROM system_settings WHERE key='community_outreach' AND campus_id=scope AND NOT is_public;
 IF p_values IS NOT NULL AND cfg.value IS DISTINCT FROM p_values THEN
  IF p_expected IS DISTINCT FROM cfg.updated_at THEN RETURN '{"error":"changed"}';END IF;
  INSERT INTO system_settings(key,value,is_public,campus_id,description) VALUES('community_outreach',p_values,false,scope,'Birthday outreach templates and community-manager reminders')
  ON CONFLICT(key,campus_id) DO UPDATE SET value=EXCLUDED.value,is_public=false,updated_at=now() WHERE system_settings.updated_at IS NOT DISTINCT FROM p_expected RETURNING * INTO cfg;
  IF NOT FOUND THEN RETURN '{"error":"changed"}';END IF;
  INSERT INTO admin_audit_logs(actor_id,actor_role,action,entity_type,entity_id,campus_id,after_value)
  VALUES(actor.id,actor.role::text,'community_outreach_updated','system_settings','community_outreach:'||scope,scope,p_values);
 END IF;
 SELECT count(*) INTO total FROM hg_internal.birthday_outreach_people(scope,first_day) WHERE p_day IS NULL OR birthday_day=extract(day FROM p_day);
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO people FROM (SELECT * FROM hg_internal.birthday_outreach_people(scope,first_day)
 WHERE p_day IS NULL OR birthday_day=extract(day FROM p_day) ORDER BY birthday_day,name,id OFFSET p_offset LIMIT 50) x;
 RETURN jsonb_build_object('people',people,'total',total,'offset',p_offset,'month',to_char(first_day,'YYYY-MM'),'settings',coalesce(cfg.value,'{}'),
 'updated_at',cfg.updated_at,'campus_name',(SELECT name FROM campuses WHERE id=scope),'campus_id',scope);
END $$;
REVOKE ALL ON FUNCTION public.hg_birthday_outreach(uuid,uuid,date,date,integer,jsonb,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_birthday_outreach(uuid,uuid,date,date,integer,jsonb,timestamptz) TO service_role;

CREATE FUNCTION public.hg_community_outreach_due(p_defaults jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal,extensions AS $$
 WITH clock AS(SELECT now() AT TIME ZONE 'Africa/Lagos' local_now),
 cfg AS(SELECT c.id,c.name,p_defaults||coalesce(s.value,'{}') value FROM campuses c LEFT JOIN system_settings s ON s.key='community_outreach' AND s.campus_id=c.id AND NOT s.is_public WHERE c.is_active),
 slots AS(SELECT c.id campus_id,c.name,c.value,k.kind,local_now::date reminder_day FROM cfg c CROSS JOIN clock CROSS JOIN (VALUES('birthday_tomorrow'),('promo_distribution')) k(kind)
 WHERE CASE WHEN k.kind='birthday_tomorrow' THEN (value->>'birthday_reminders_enabled')::boolean AND local_now::time>=(value->>'birthday_reminder_time')::time
 ELSE (value->>'promo_reminders_enabled')::boolean AND local_now::time>=(value->>'promo_reminder_time')::time AND value->'promo_reminder_days' @> to_jsonb(ARRAY[extract(isodow FROM local_now)::int-1]) END),
 due AS(SELECT p.id staff_id,s.* FROM slots s JOIN profiles p ON p.campus_id=s.campus_id AND p.role='community_manager' AND p.is_active
 WHERE NOT EXISTS(SELECT 1 FROM notifications n WHERE n.id=extensions.uuid_generate_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8','holy-grills:community-staff:'||s.kind||':'||s.reminder_day||':'||s.campus_id||':'||p.id||':in_app'))),
 birthdays AS(SELECT d.*, (SELECT string_agg(b.name,', ' ORDER BY b.name) FROM hg_internal.birthday_outreach_people(d.campus_id,d.reminder_day+1) b WHERE b.birthday_day=extract(day FROM d.reminder_day+1)) names FROM due d)
 SELECT coalesce(jsonb_agg(jsonb_build_object('staff_id',staff_id,'campus_id',campus_id,'kind',kind,'names',left(coalesce(names,''),400))),'[]') FROM birthdays WHERE kind='promo_distribution' OR names IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.hg_community_outreach_due(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_community_outreach_due(jsonb) TO service_role;

CREATE FUNCTION public.hg_community_staff_notice_valid(p_staff uuid,p_campus uuid,p_day date,p_kind text) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT p_day=(now() AT TIME ZONE 'Africa/Lagos')::date AND p_kind IN ('birthday_tomorrow','promo_distribution')
 AND EXISTS(SELECT 1 FROM profiles p JOIN campuses c ON c.id=p.campus_id LEFT JOIN system_settings s ON s.key='community_outreach' AND s.campus_id=c.id AND NOT s.is_public
 WHERE p.id=p_staff AND p.role='community_manager' AND p.is_active AND c.is_active AND c.id=p_campus
 AND coalesce((s.value->>CASE WHEN p_kind='birthday_tomorrow' THEN 'birthday_reminders_enabled' ELSE 'promo_reminders_enabled' END)::boolean,true));
$$;
REVOKE ALL ON FUNCTION public.hg_community_staff_notice_valid(uuid,uuid,date,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_community_staff_notice_valid(uuid,uuid,date,text) TO service_role;

CREATE FUNCTION public.hg_capture_community_staff_notice(p_staff uuid,p_campus uuid,p_kind text,p_title text,p_body text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal,extensions AS $$
DECLARE today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;ch text;notice uuid;created integer:=0;counted integer;target text;
BEGIN
 IF NOT coalesce(public.hg_community_staff_notice_valid(p_staff,p_campus,today,p_kind),false) THEN RETURN '{"created":0}';END IF;
 target:=CASE WHEN p_kind='birthday_tomorrow' THEN '/community-manager?section=birthdayoutreach&day='||(today+1) ELSE '/community-manager?section=ambassadorpromo' END;
 FOREACH ch IN ARRAY ARRAY['in_app','push'] LOOP
  IF ch='push' AND (EXISTS(SELECT 1 FROM profiles WHERE id=p_staff AND push_enabled IS FALSE) OR EXISTS(SELECT 1 FROM notification_preferences WHERE user_id=p_staff AND push_enabled IS FALSE)) THEN CONTINUE;END IF;
  notice:=extensions.uuid_generate_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8','holy-grills:community-staff:'||p_kind||':'||today||':'||p_campus||':'||p_staff||':'||ch);
  INSERT INTO notifications(id,user_id,type,title,body,channel,action_url,campus_id,metadata)
   VALUES(notice,p_staff,'community_staff_reminder',p_title,p_body,ch,target,p_campus,jsonb_build_object('_dispatch_version',1,'community_kind',p_kind,'community_day',today,'community_campus',p_campus)) ON CONFLICT(id) DO NOTHING;
  GET DIAGNOSTICS counted=ROW_COUNT;created:=created+counted;
 END LOOP;
 RETURN jsonb_build_object('created',created);
END $$;
REVOKE ALL ON FUNCTION public.hg_capture_community_staff_notice(uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_capture_community_staff_notice(uuid,uuid,text,text,text) TO service_role;
