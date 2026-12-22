BEGIN;
INSERT INTO campuses(id,name,slug,is_active) VALUES
 ('cd880001-0000-4000-8000-000000000001','Community fixture A','community-fixture-a',true),
 ('cd880001-0000-4000-8000-000000000002','Community fixture B','community-fixture-b',true);
INSERT INTO profiles(id,email,full_name,role,campus_id,is_active,date_of_birth) VALUES
 ('cd880002-0000-4000-8000-000000000001','cd880002-0000-4000-8000-000000000001@example.invalid','Fixture admin','admin','cd880001-0000-4000-8000-000000000001',true,NULL),
 ('cd880002-0000-4000-8000-000000000002','cd880002-0000-4000-8000-000000000002@example.invalid','Fixture student','student','cd880001-0000-4000-8000-000000000001',true,'2000-12-05'),
 ('cd880002-0000-4000-8000-000000000003','cd880002-0000-4000-8000-000000000003@example.invalid','Fixture stale','student','cd880001-0000-4000-8000-000000000001',true,'2000-12-10'),
 ('cd880002-0000-4000-8000-000000000004','cd880002-0000-4000-8000-000000000004@example.invalid','Fixture foreign','student','cd880001-0000-4000-8000-000000000002',true,'2000-12-15'),
 ('cd880002-0000-4000-8000-000000000005','cd880002-0000-4000-8000-000000000005@example.invalid','Fixture super','super_admin',NULL,true,NULL),
 ('cd880002-0000-4000-8000-000000000006','cd880002-0000-4000-8000-000000000006@example.invalid','Fixture CM','community_manager','cd880001-0000-4000-8000-000000000001',true,NULL),
 ('cd880002-0000-4000-8000-000000000007','cd880002-0000-4000-8000-000000000007@example.invalid','Fixture inactive','student','cd880001-0000-4000-8000-000000000001',false,'2000-12-06');
INSERT INTO login_streaks(user_id,current_week_start,week_state,last_login_date,cycle_week_number,campus_id) SELECT id,
 date_trunc('week',(now() AT TIME ZONE 'Africa/Lagos')::date)::date - CASE WHEN full_name='Fixture stale' THEN 7 ELSE 0 END,
 jsonb_build_object('0','checked','1','reclaimed','2','excused',((now() AT TIME ZONE 'Africa/Lagos')::date-date_trunc('week',(now() AT TIME ZONE 'Africa/Lagos')::date)::date)::text,'checked'),
 (now() AT TIME ZONE 'Africa/Lagos')::date,2,campus_id FROM profiles WHERE id IN
 ('cd880002-0000-4000-8000-000000000002','cd880002-0000-4000-8000-000000000003','cd880002-0000-4000-8000-000000000004','cd880002-0000-4000-8000-000000000007');
DO $$ DECLARE r jsonb;other jsonb;actor uuid:='cd880002-0000-4000-8000-000000000001';a uuid:='cd880001-0000-4000-8000-000000000001';b uuid:='cd880001-0000-4000-8000-000000000002';BEGIN
 r:=hg_community_activity(actor,NULL,'2099-12-01',0,0,1);
 IF (r->>'birthday_total')::int<>2 OR jsonb_array_length(r->'birthdays')<>1 OR (r->'birthdays'->0->>'name')<>'Fixture student' THEN RAISE EXCEPTION 'birthday scope or paging %',r;END IF;
 IF (r->'birthdays'->0) ? 'date_of_birth' THEN RAISE EXCEPTION 'birth year disclosed';END IF;
 IF (r->>'streak_total')::int<>1 OR (r->>'checked_today')::int<>1 OR jsonb_array_length(r->'streaks')<>1 THEN RAISE EXCEPTION 'active/stale/foreign streaks %',r;END IF;
 other:=hg_community_activity(actor,a,'2099-12-01',1,0,1);
 IF other->'birthdays'->0->>'name'<>'Fixture stale' THEN RAISE EXCEPTION 'second birthday page';END IF;
 IF hg_community_activity(actor,b)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'foreign admin scope';END IF;
 IF hg_community_activity('cd880002-0000-4000-8000-000000000006',a)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'CM personal roster access';END IF;
 IF hg_community_activity('cd880002-0000-4000-8000-000000000002',a)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'student roster access';END IF;
 r:=hg_community_activity('cd880002-0000-4000-8000-000000000005',b,'2099-12-01');
 IF (r->>'birthday_total')::int<>1 OR (r->>'streak_total')::int<>1 THEN RAISE EXCEPTION 'SA selected campus';END IF;
 IF hg_community_activity(actor,a,NULL,-1)->>'error'<>'range' THEN RAISE EXCEPTION 'negative page';END IF;
 IF has_function_privilege('anon','hg_community_activity(uuid,uuid,date,integer,integer,integer)','execute')
 OR has_function_privilege('authenticated','hg_community_activity(uuid,uuid,date,integer,integer,integer)','execute') THEN RAISE EXCEPTION 'public roster access';END IF;
END $$;
ROLLBACK;
