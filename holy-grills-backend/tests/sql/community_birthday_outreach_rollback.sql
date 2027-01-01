BEGIN;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
INSERT INTO campuses(id,name,slug,is_active) VALUES('cf990001-0000-4000-8000-000000000001','Outreach A','outreach-a',true),('cf990001-0000-4000-8000-000000000002','Outreach B','outreach-b',true);
INSERT INTO profiles(id,email,full_name,role,campus_id,is_active,date_of_birth) VALUES
 ('cf990002-0000-4000-8000-000000000001','outreach-admin@example.invalid','Fixture admin','admin','cf990001-0000-4000-8000-000000000001',true,NULL),
 ('cf990002-0000-4000-8000-000000000002','outreach-cm@example.invalid','Fixture CM','community_manager','cf990001-0000-4000-8000-000000000001',true,NULL),
 ('cf990002-0000-4000-8000-000000000003','outreach-cm-b@example.invalid','Fixture foreign CM','community_manager','cf990001-0000-4000-8000-000000000002',true,NULL),
 ('cf990002-0000-4000-8000-000000000004','outreach-student@example.invalid','Fixture birthday','student','cf990001-0000-4000-8000-000000000001',true,make_date(2000,extract(month FROM (now() AT TIME ZONE 'Africa/Lagos')::date+1)::int,extract(day FROM (now() AT TIME ZONE 'Africa/Lagos')::date+1)::int)),
 ('cf990002-0000-4000-8000-000000000005','outreach-super@example.invalid','Fixture super','super_admin',NULL,true,NULL),
 ('cf990002-0000-4000-8000-000000000006','outreach-inactive@example.invalid','Fixture inactive CM','community_manager','cf990001-0000-4000-8000-000000000001',false,NULL);
INSERT INTO system_settings(key,value,is_public,campus_id) VALUES('campus_operations_email','{"recipients":["owner@example.invalid","outreach-cm@example.invalid"],"paid_order_alerts":true,"abandoned_cart_alerts":true,"daily_report":true,"weekly_report":true,"birthday_report":true,"abandoned_minutes":30,"daily_report_time":"21:00"}',false,'cf990001-0000-4000-8000-000000000001');
DO $$ DECLARE a uuid:='cf990001-0000-4000-8000-000000000001';b uuid:='cf990001-0000-4000-8000-000000000002';
 admin_id uuid:='cf990002-0000-4000-8000-000000000001';cm uuid:='cf990002-0000-4000-8000-000000000002';student uuid:='cf990002-0000-4000-8000-000000000004';
 r jsonb;stamp timestamptz;cfg jsonb:='{"advance_template":"Hey {name}, photo for {birthday}?","birthday_template":"Happy birthday {name}!","birthday_reminders_enabled":true,"birthday_reminder_time":"00:00","promo_reminders_enabled":true,"promo_reminder_time":"00:00","promo_reminder_days":[0,1,2,3,4,5,6]}';today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 IF (SELECT count(*) FROM hg_operations_email_recipients(a,'birthday_report'))<>2 THEN RAISE EXCEPTION 'CM monthly recipients not deduplicated';END IF;
 IF EXISTS(SELECT 1 FROM hg_operations_email_recipients(a,'paid_order') WHERE email='outreach-cm-b@example.invalid') THEN RAISE EXCEPTION 'foreign recipient leak';END IF;
 r:=hg_birthday_outreach(cm,a,NULL,today+1);
 IF (r->>'total')::int<>1 OR r->'people'->0->>'name'<>'Fixture birthday' OR r->'people'->0 ? 'date_of_birth' THEN RAISE EXCEPTION 'birthday roster shape %',r;END IF;
 IF hg_birthday_outreach(cm,b)->>'error'<>'forbidden' OR hg_birthday_outreach(student,a)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'staff role/campus access';END IF;
 IF hg_birthday_outreach('cf990002-0000-4000-8000-000000000005',NULL)->>'error'<>'campus_required' THEN RAISE EXCEPTION 'SA scope required';END IF;
 r:=hg_birthday_outreach(cm,a,NULL,NULL,0,cfg,NULL);IF r ? 'error' THEN RAISE EXCEPTION 'CM save %',r;END IF;stamp:=(r->>'updated_at')::timestamptz;
 IF hg_birthday_outreach(cm,a,NULL,NULL,0,cfg,NULL) ? 'error' THEN RAISE EXCEPTION 'lost-response retry';END IF;
 IF hg_birthday_outreach(cm,a,NULL,NULL,0,jsonb_set(cfg,'{advance_template}','"Changed"'),NULL)->>'error'<>'changed' THEN RAISE EXCEPTION 'stale settings overwrite';END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(hg_community_outreach_due(cfg)) x WHERE x->>'staff_id'=cm::text)<>2 THEN RAISE EXCEPTION 'due slots missing';END IF;
 r:=hg_capture_community_staff_notice(cm,a,'birthday_tomorrow','Fixture tomorrow','Fixture body');
 IF (r->>'created')::int<>2 THEN RAISE EXCEPTION 'birthday channels missing %',r;END IF;
 IF (hg_capture_community_staff_notice(cm,a,'birthday_tomorrow','Fixture tomorrow','Fixture body')->>'created')::int<>0 THEN RAISE EXCEPTION 'birthday duplicate';END IF;
 PERFORM hg_capture_community_staff_notice(cm,a,'promo_distribution','Fixture promo','Fixture body');
 IF (SELECT count(*) FROM notifications WHERE user_id=cm AND type='community_staff_reminder')<>4 THEN RAISE EXCEPTION 'staff duplicate or missing';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(hg_community_outreach_due(cfg)) x WHERE x->>'staff_id'=cm::text) THEN RAISE EXCEPTION 'already captured slots still due';END IF;
 IF (hg_capture_community_staff_notice(student,a,'promo_distribution','Forbidden','Forbidden')->>'created')::int<>0 THEN RAISE EXCEPTION 'student staff notice';END IF;
 IF hg_community_staff_notice_valid(cm,a,today-1,'birthday_tomorrow') THEN RAISE EXCEPTION 'stale reminder';END IF;
 UPDATE system_settings SET value=jsonb_set(value,'{promo_reminders_enabled}','false') WHERE key='community_outreach' AND campus_id=a;
 IF hg_community_staff_notice_valid(cm,a,today,'promo_distribution') THEN RAISE EXCEPTION 'disabled reminder still valid';END IF;
 UPDATE profiles SET role='student' WHERE id=cm;
 IF hg_community_staff_notice_valid(cm,a,today,'birthday_tomorrow') THEN RAISE EXCEPTION 'removed manager still eligible';END IF;
 IF has_function_privilege('anon','hg_birthday_outreach(uuid,uuid,date,date,integer,jsonb,timestamptz)','execute')
 OR has_function_privilege('authenticated','hg_capture_community_staff_notice(uuid,uuid,text,text,text)','execute') THEN RAISE EXCEPTION 'public staff API';END IF;
END $$;
ROLLBACK;
