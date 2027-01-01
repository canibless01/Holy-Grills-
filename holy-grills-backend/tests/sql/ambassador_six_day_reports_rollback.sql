BEGIN;
DO $$
DECLARE c uuid:=gen_random_uuid(); c2 uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); amb uuid:=gen_random_uuid(); foreign_amb uuid:=gen_random_uuid(); student uuid:=gen_random_uuid(); mid uuid; r jsonb; grants_before bigint;
BEGIN
 INSERT INTO campuses(id,name,slug) VALUES(c,'Report audit','report-audit-'||c),(c2,'Report foreign','report-audit-'||c2);
 INSERT INTO auth.users(id,email) SELECT id,id||'@example.invalid' FROM unnest(ARRAY[manager,amb,foreign_amb,student]) id;
 UPDATE profiles SET campus_id=c,role='student',is_active=true WHERE id=ANY(ARRAY[manager,amb,student]);
 UPDATE profiles SET role='community_manager' WHERE id=manager;
 UPDATE profiles SET campus_id=c2,role='student',is_active=true WHERE id=foreign_amb;
 INSERT INTO ambassadors(profile_id,campus_id,status) VALUES(amb,c,'active'),(foreign_amb,c2,'active');
 FOR i IN 1..5 LOOP
  mid:=gen_random_uuid();
  INSERT INTO ambassador_promo_messages(id,created_by,campus_id,caption,month) VALUES(mid,manager,c,'Report audit {{link}}','2026-12');
  INSERT INTO ambassador_promo_assignments(message_id,ambassador_id,month,status) VALUES(mid,amb,'2026-12',CASE WHEN i=1 THEN 'shared' ELSE 'pending' END);
 END LOOP;
 SELECT count(*) INTO grants_before FROM ambassador_grants;
 r:=hg_ambassador_monthly_report_data(manager,c,amb,'2026-12');
 IF r ? 'error' OR (r->'metrics'->>'weekly_share_target')::int<>6 OR (r->'metrics'->>'monthly_share_target')::int<>27 THEN RAISE EXCEPTION 'six-day December target %',r; END IF;
 IF (r->'metrics'->>'shared_count')::int<>1 OR (r->'metrics'->>'assigned_count')::int<>5 OR (r->'metrics'->>'completion_rate')::numeric<>20 THEN RAISE EXCEPTION 'assignment denominator %',r; END IF;
 IF (r->'review')<>'{}'::jsonb OR (r->'metrics'->>'score') IS NOT NULL THEN RAISE EXCEPTION 'invented grade'; END IF;
 IF (SELECT count(*) FROM ambassador_grants)<>grants_before OR EXISTS(SELECT 1 FROM ambassador_milestone_claims WHERE ambassador_id=amb) THEN RAISE EXCEPTION 'read issued reward'; END IF;
 INSERT INTO system_settings(key,value,campus_id) VALUES('ambassador_expected_weekly_shares','3',c);
 r:=hg_ambassador_monthly_report_data(manager,c,amb,'2026-12');
 IF (r->'metrics'->>'weekly_share_target')::int<>3 OR (r->'metrics'->>'monthly_share_target')::int<>14 THEN RAISE EXCEPTION 'campus target ignored %',r; END IF;
 r:=hg_ambassador_monthly_report_data(manager,c2,foreign_amb,'2026-12');
 IF r->>'error'<>'forbidden' THEN RAISE EXCEPTION 'cross-campus scope leak'; END IF;
 r:=hg_ambassador_monthly_report_data(manager,c,foreign_amb,'2026-12');
 IF r->>'error'<>'not_found' THEN RAISE EXCEPTION 'cross-campus target leak'; END IF;
 r:=hg_ambassador_monthly_report_data(student,c,amb,'2026-12');
 IF r->>'error'<>'forbidden' THEN RAISE EXCEPTION 'student report access'; END IF;
 IF has_function_privilege('anon','public.hg_ambassador_monthly_report_data(uuid,uuid,uuid,text)','EXECUTE') OR has_function_privilege('authenticated','public.hg_ambassador_monthly_report_data(uuid,uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'public execution'; END IF;
END $$;
ROLLBACK;
