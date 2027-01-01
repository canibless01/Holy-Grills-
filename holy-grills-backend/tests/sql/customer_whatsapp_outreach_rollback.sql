BEGIN;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
DO $$ DECLARE c uuid:=gen_random_uuid();foreign_c uuid:=gen_random_uuid();manager uuid:=gen_random_uuid();manager2 uuid:=gen_random_uuid();foreign_manager uuid:=gen_random_uuid();admin_id uuid:=gen_random_uuid();sa uuid:=gen_random_uuid();u uuid:=gen_random_uuid();no_phone uuid:=gen_random_uuid();request_id uuid:=gen_random_uuid();restored uuid:=gen_random_uuid();new_share uuid:=gen_random_uuid();r jsonb;page2 jsonb;stamp timestamptz;cursor_data jsonb;draft text:='Hello {{first_name}}';i integer;unchanged numeric;
BEGIN
 INSERT INTO campuses(id,name,slug,is_active) VALUES(c,'Welcome A','welcome-'||c,true),(foreign_c,'Welcome B','welcome-'||foreign_c,true);
 INSERT INTO profiles(id,email,full_name,role,campus_id,is_active) VALUES
 (manager,'welcome-cm-'||manager||'@example.invalid','Manager','community_manager',c,true),
 (manager2,'welcome-cm2-'||manager2||'@example.invalid','Other manager','community_manager',c,true),
 (foreign_manager,'welcome-foreign-'||foreign_manager||'@example.invalid','Foreign manager','community_manager',foreign_c,true),
 (admin_id,'welcome-admin-'||admin_id||'@example.invalid','Admin','admin',c,true),
 (sa,'welcome-sa-'||sa||'@example.invalid','Super admin','super_admin',NULL,true);
 INSERT INTO profiles(id,email,full_name,nickname,phone,role,campus_id,is_active,created_at) VALUES
 (u,'welcome-student-'||u||'@example.invalid','Ada Lovelace','AdaL','08012345678','student',c,true,'2000-01-01'),
 (no_phone,'welcome-no-phone-'||no_phone||'@example.invalid','No phone',NULL,NULL,'student',c,true,'2000-01-02');
 FOR i IN 1..55 LOOP
  INSERT INTO profiles(id,email,full_name,phone,role,campus_id,is_active,created_at)
   VALUES(gen_random_uuid(),'welcome-'||gen_random_uuid()||'@example.invalid','Student '||i,'08012345678','student',c,true,'2001-01-01'::timestamptz+i*interval '1 second');
 END LOOP;
 IF hg_customer_outreach(u,c,'list','{}',draft)->>'error'<>'forbidden' OR hg_customer_outreach(manager,foreign_c,'list','{}',draft)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'role/campus leak';END IF;
 IF hg_customer_outreach(sa,NULL,'list','{}',draft)->>'error'<>'campus_required' THEN RAISE EXCEPTION 'explicit SA campus required';END IF;
 r:=hg_customer_outreach(manager,c,'list','{}',draft);
 IF (r->>'pending')::int<>57 OR jsonb_array_length(r->'people')<>50 OR NOT (r->>'has_more')::boolean THEN RAISE EXCEPTION 'bounded queue %',r;END IF;
 IF r->'people'->0->>'whatsapp_phone'<>'2348012345678' OR r->'people'->0 ? 'email' OR r->'people'->0 ? 'date_of_birth' THEN RAISE EXCEPTION 'contact projection';END IF;
 cursor_data:=jsonb_build_object('after',jsonb_build_object('at',r->'people'->49->>'created_at','id',r->'people'->49->>'id'));
 page2:=hg_customer_outreach(manager,c,'list',cursor_data,draft);
 IF jsonb_array_length(page2->'people')<>7 OR (page2->>'has_more')::boolean THEN RAISE EXCEPTION 'keyset paging';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(page2->'people') x JOIN jsonb_array_elements(r->'people') y ON x->>'id'=y->>'id') THEN RAISE EXCEPTION 'duplicate page';END IF;
 IF hg_customer_outreach(manager,c,'list','{"q":"%"}',draft)->>'total'<>'0' THEN RAISE EXCEPTION 'search wildcard interpreted';END IF;
 r:=hg_customer_outreach(manager,c,'settings',jsonb_build_object('template','Hey {{nickname}}','expected_updated_at',NULL),draft);stamp:=(r->>'updated_at')::timestamptz;
 IF r ? 'error' OR hg_customer_outreach(manager,c,'settings',jsonb_build_object('template','Hey {{nickname}}','expected_updated_at',NULL),draft) ? 'error' THEN RAISE EXCEPTION 'template save/replay';END IF;
 IF hg_customer_outreach(manager,c,'settings',jsonb_build_object('template','Changed','expected_updated_at',NULL),draft)->>'error'<>'changed' THEN RAISE EXCEPTION 'stale template overwritten';END IF;
 r:=hg_customer_outreach(manager,c,'share',jsonb_build_object('user_id',u,'request_id',request_id),draft);
 IF r ? 'error' OR r->>'template'<>'Hey {{nickname}}' OR r->>'phone'<>'2348012345678' THEN RAISE EXCEPTION 'share snapshot %',r;END IF;
 IF hg_customer_outreach(manager2,c,'share',jsonb_build_object('user_id',u,'request_id',gen_random_uuid()),draft)->>'error'<>'already_shared' THEN RAISE EXCEPTION 'another manager opened shared contact';END IF;
 UPDATE profiles SET full_name='Changed name',phone='08099999999' WHERE id=u;
 r:=hg_customer_outreach(manager,c,'share',jsonb_build_object('user_id',u,'request_id',request_id),draft);
 IF NOT (r->>'replayed')::boolean OR r->>'full_name'<>'Ada Lovelace' OR r->>'phone'<>'2348012345678' THEN RAISE EXCEPTION 'lost-response snapshot changed';END IF;
 IF hg_customer_outreach(manager,c,'share',jsonb_build_object('user_id',no_phone,'request_id',request_id),draft)->>'error'<>'invalid' THEN RAISE EXCEPTION 'request identity reused';END IF;
 IF hg_customer_outreach(manager,c,'share',jsonb_build_object('user_id',no_phone,'request_id',gen_random_uuid()),draft)->>'error'<>'phone' THEN RAISE EXCEPTION 'invalid phone accepted';END IF;
 IF hg_customer_outreach(manager,c,'restore',jsonb_build_object('user_id',u,'request_id',gen_random_uuid(),'expected_version',gen_random_uuid()),draft)->>'error'<>'changed' THEN RAISE EXCEPTION 'stale restore accepted';END IF;
 r:=hg_customer_outreach(manager2,c,'restore',jsonb_build_object('user_id',u,'request_id',restored,'expected_version',request_id),draft);
 IF r ? 'error' OR r->>'shared_at' IS NOT NULL THEN RAISE EXCEPTION 'restore failed';END IF;
 IF hg_customer_outreach(manager,c,'share',jsonb_build_object('user_id',u,'request_id',request_id),draft)->>'error'<>'changed' THEN RAISE EXCEPTION 'old share replayed after restore';END IF;
 PERFORM hg_customer_outreach(manager,c,'share',jsonb_build_object('user_id',u,'request_id',new_share),draft);
 IF hg_customer_outreach(manager2,c,'restore',jsonb_build_object('user_id',u,'request_id',restored,'expected_version',request_id),draft)->>'error'<>'changed' THEN RAISE EXCEPTION 'old restore reverted later share';END IF;
 UPDATE profiles SET campus_id=foreign_c WHERE id=u;
 IF hg_customer_outreach(manager,c,'share',jsonb_build_object('user_id',u,'request_id',new_share),draft)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'moved student replay leak';END IF;
 IF (hg_customer_outreach(foreign_manager,foreign_c,'list','{}',draft)->>'pending')::int<>1 THEN RAISE EXCEPTION 'new campus queue missing';END IF;
 UPDATE profiles SET is_active=false WHERE id=manager;
 IF hg_customer_outreach(manager,c,'list','{}',draft)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'inactive staff access';END IF;
 IF has_function_privilege('authenticated','hg_customer_outreach(uuid,uuid,text,jsonb,text)','execute') OR has_table_privilege('authenticated','hg_internal.customer_outreach','select') THEN RAISE EXCEPTION 'public contact ledger';END IF;
 IF (SELECT count(*) FROM hg_internal.customer_outreach_actions WHERE campus_id=c)<>3 THEN RAISE EXCEPTION 'audit actions duplicated';END IF;
 DELETE FROM profiles WHERE id=u;
 IF EXISTS(SELECT 1 FROM hg_internal.customer_outreach_actions WHERE user_id=u) OR EXISTS(SELECT 1 FROM hg_internal.customer_outreach WHERE user_id=u) THEN RAISE EXCEPTION 'Account deletion retained private contact snapshot';END IF;
END $$;
ROLLBACK;
SELECT 'PASS scoped welcome queue, keyset pages, phone validation, durable replay, restore, stale writes and private grants; rolled back' evidence;
