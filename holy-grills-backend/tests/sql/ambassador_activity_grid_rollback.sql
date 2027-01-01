BEGIN;
DO $$
DECLARE c uuid:=gen_random_uuid(); other_c uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); student uuid:=gen_random_uuid(); amb uuid:=gen_random_uuid(); foreign_amb uuid:=gen_random_uuid(); mid uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); foreign_a uuid:=gen_random_uuid(); key uuid:=gen_random_uuid(); body jsonb; r jsonb;
BEGIN
 INSERT INTO campuses(id,name,slug) VALUES(c,'Grid audit','grid-'||c),(other_c,'Grid foreign','grid-'||other_c);
 INSERT INTO auth.users(id,email) SELECT id,id||'@example.invalid' FROM unnest(ARRAY[manager,student,amb,foreign_amb]) id;
 UPDATE profiles SET campus_id=c,is_active=true,role='student',full_name='Grid fixture',nickname='WhatsApp nickname',phone='08012345678' WHERE id=ANY(ARRAY[manager,student,amb]);
 UPDATE profiles SET role='community_manager' WHERE id=manager;
 UPDATE profiles SET campus_id=other_c,is_active=true,role='student' WHERE id=foreign_amb;
 INSERT INTO ambassadors(profile_id,campus_id,status) VALUES(amb,c,'active'),(foreign_amb,other_c,'active');
 INSERT INTO ambassador_promo_messages(id,created_by,campus_id,caption,month) VALUES(mid,manager,NULL,'Grid fixture {{link}}','2026-12');
 INSERT INTO ambassador_promo_assignments(id,message_id,ambassador_id,month,status,created_at,updated_at)
 VALUES(a,mid,amb,'2026-12','pending','2026-12-01 08:00+01','2026-12-01 08:00+01'),(foreign_a,mid,foreign_amb,'2026-12','pending','2026-12-01 08:00+01','2026-12-01 08:00+01');
 -- A second post on the same day is separately counted and updated.
 mid:=gen_random_uuid();
 INSERT INTO ambassador_promo_messages(id,created_by,campus_id,caption,month) VALUES(mid,manager,c,'Second post {{link}}','2026-12');
 INSERT INTO ambassador_promo_assignments(id,message_id,ambassador_id,month,status,created_at,updated_at) VALUES(b,mid,amb,'2026-12','pending','2026-12-01 09:00+01','2026-12-01 09:00+01');
 r:=hg_ambassador_activity_grid(manager,c,'2026-11-30');
 IF jsonb_array_length(r->'people')<>1 OR jsonb_array_length(r->'people'->0->'posts')<>2 OR r->'people'->0->>'nickname'<>'WhatsApp nickname' THEN RAISE EXCEPTION 'scoped read %',r; END IF;
 IF hg_ambassador_activity_grid(student,c,'2026-11-30')->>'error'<>'forbidden' THEN RAISE EXCEPTION 'student access'; END IF;
 IF hg_ambassador_activity_grid(manager,other_c,'2026-11-30')->>'error'<>'forbidden' THEN RAISE EXCEPTION 'foreign scope'; END IF;
 body:=jsonb_build_array(jsonb_build_object('id',a,'status','seen','expected_status','pending','expected_updated_at','2026-12-01T07:00:00Z'),jsonb_build_object('id',b,'status','seen','expected_status','shared','expected_updated_at','2026-12-01T08:00:00Z'));
 r:=hg_ambassador_activity_grid(manager,c,'2026-11-30','save',key,body);
 IF r->>'error'<>'stale' OR EXISTS(SELECT 1 FROM ambassador_promo_assignments WHERE id=ANY(ARRAY[a,b]) AND status<>'pending') THEN RAISE EXCEPTION 'partial batch applied %',r; END IF;
 body:=jsonb_set(body,'{1,expected_status}','"pending"');
 r:=hg_ambassador_activity_grid(manager,c,'2026-11-30','save',key,body);
 IF (r->>'saved')::int<>2 OR EXISTS(SELECT 1 FROM ambassador_promo_assignments WHERE id=ANY(ARRAY[a,b]) AND status<>'seen') THEN RAISE EXCEPTION 'batch save %',r; END IF;
 IF NOT (hg_ambassador_activity_grid(manager,c,'2026-11-30','save',key,body)->>'replayed')::boolean THEN RAISE EXCEPTION 'lost response retry'; END IF;
 IF hg_ambassador_activity_grid(manager,c,'2026-11-30','save',key,jsonb_set(body,'{0,status}','"shared"'))->>'error'<>'conflict' THEN RAISE EXCEPTION 'request reused'; END IF;
 IF hg_ambassador_activity_grid(manager,c,'2026-11-30','save',gen_random_uuid(),body)->>'error'<>'stale' THEN RAISE EXCEPTION 'stale overwrite'; END IF;
 body:=jsonb_build_array(jsonb_build_object('id',foreign_a,'status','shared','expected_status','pending','expected_updated_at','2026-12-01T07:00:00Z'));
 IF hg_ambassador_activity_grid(manager,c,'2026-11-30','save',gen_random_uuid(),body)->>'error'<>'stale' THEN RAISE EXCEPTION 'foreign assignment mutation'; END IF;
 IF (SELECT status FROM ambassador_promo_assignments WHERE id=foreign_a)<>'pending' THEN RAISE EXCEPTION 'foreign row changed'; END IF;
 IF (SELECT count(*) FROM hg_internal.ambassador_activity_batches WHERE actor_id=manager)<>1 OR (SELECT count(*) FROM admin_audit_logs WHERE actor_id=manager AND action='ambassador_activity_batch')<>1 THEN RAISE EXCEPTION 'duplicate audit/receipt'; END IF;
 IF has_function_privilege('anon','hg_ambassador_activity_grid(uuid,uuid,date,text,uuid,jsonb)','EXECUTE') OR has_table_privilege('authenticated','hg_internal.ambassador_activity_batches','SELECT') THEN RAISE EXCEPTION 'private receipt leaked'; END IF;
END $$;
ROLLBACK;
