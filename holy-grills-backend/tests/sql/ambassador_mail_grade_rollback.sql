BEGIN;
DO $$
DECLARE c uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); amb uuid:=gen_random_uuid(); r jsonb;
BEGIN
 INSERT INTO campuses(id,name,slug,is_active) VALUES(c,'Mail grade audit','mail-grade-'||c,true);
 INSERT INTO auth.users(id,email) VALUES(actor,actor||'@example.invalid'),(amb,amb||'@example.invalid');
 UPDATE profiles SET campus_id=c,is_active=true,role='admin' WHERE id=actor;
 UPDATE profiles SET campus_id=c,is_active=true,role='student' WHERE id=amb;
 INSERT INTO ambassadors(profile_id,campus_id,status) VALUES(amb,c,'active');
 INSERT INTO ambassador_monthly_reviews(ambassador_id,month,level,score) VALUES(amb,'2026-11','strong_impact',74);
 r:=hg_ambassador_mail_data(c,'monthly','2026-11-01');
 IF r ? 'error' OR jsonb_array_length(r->'people')<>1 OR r->'people'->0->>'current_tier'<>'Strong Impact' OR (r->'people'->0->>'level_score')::numeric<>74 THEN RAISE EXCEPTION 'month grade mismatch %',r; END IF;
 r:=hg_ambassador_mail_data(c,'monthly','2026-10-01');
 IF (r->'people'->0->>'current_tier') IS NOT NULL OR (r->'people'->0->>'level_score') IS NOT NULL THEN RAISE EXCEPTION 'missing grade invented %',r; END IF;
END $$;
ROLLBACK;
