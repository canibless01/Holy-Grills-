-- Run only against an empty disposable local database as postgres.
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA hg_internal;
CREATE TABLE public.system_settings(key text,campus_id uuid,is_public boolean,value jsonb);
CREATE TABLE public.profiles(id uuid,role text,campus_id uuid,is_active boolean,email text);
CREATE TABLE public.campuses(id uuid,is_active boolean);
CREATE TABLE hg_internal.operations_emails(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),campus_id uuid,kind text,reference text,
 recipient text,payload jsonb,state text DEFAULT 'pending',token uuid,lease_until timestamptz,
 created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),
 available_at timestamptz DEFAULT now(),receipt jsonb,
 UNIQUE(campus_id,kind,reference,recipient));
CREATE FUNCTION public.hg_operations_cart_alert_due(uuid) RETURNS timestamptz LANGUAGE sql AS $$ SELECT now()-interval '1 hour' $$;
\ir ../../migrations/20261202225702_community_manager_cart_alert_recipients.sql
INSERT INTO campuses VALUES('10000000-0000-4000-8000-000000000001',true),('10000000-0000-4000-8000-000000000002',true);
INSERT INTO system_settings VALUES('campus_operations_email','10000000-0000-4000-8000-000000000001',false,'{"recipients":["admin@example.invalid","CM@example.invalid"],"abandoned_cart_alerts":true,"daily_report":true}');
INSERT INTO profiles VALUES
('20000000-0000-4000-8000-000000000001','community_manager','10000000-0000-4000-8000-000000000001',true,'cm@example.invalid'),
('20000000-0000-4000-8000-000000000002','community_manager','10000000-0000-4000-8000-000000000001',false,'inactive@example.invalid'),
('20000000-0000-4000-8000-000000000003','community_manager','10000000-0000-4000-8000-000000000002',true,'foreign@example.invalid'),
('20000000-0000-4000-8000-000000000004','student','10000000-0000-4000-8000-000000000001',true,'student@example.invalid'),
('20000000-0000-4000-8000-000000000005','community_manager','10000000-0000-4000-8000-000000000001',true,' second@example.invalid ');
DO $$
DECLARE a uuid:='10000000-0000-4000-8000-000000000001';v jsonb;r record;
BEGIN
 IF (SELECT array_agg(email ORDER BY email) FROM hg_operations_email_recipients(a,'abandoned_cart'))<>ARRAY['admin@example.invalid','cm@example.invalid','second@example.invalid'] THEN RAISE EXCEPTION 'recipient scope';END IF;
 IF EXISTS(SELECT 1 FROM hg_operations_email_recipients(a,'daily_report') WHERE email='second@example.invalid') THEN RAISE EXCEPTION 'financial report leak';END IF;
 PERFORM hg_queue_operations_email(a,'abandoned_cart','test','{"cart_id":"30000000-0000-4000-8000-000000000001"}');
 PERFORM hg_queue_operations_email(a,'abandoned_cart','test','{}');
 IF (SELECT count(*) FROM hg_internal.operations_emails)<>3 THEN RAISE EXCEPTION 'duplicate fanout';END IF;
 v:=hg_operations_email_outbox('claim');
 IF jsonb_array_length(v)<>3 OR jsonb_array_length(hg_operations_email_outbox('claim'))<>0 THEN RAISE EXCEPTION 'claim overlap';END IF;
 -- Revocation after queueing cancels before exposing customer content.
 UPDATE profiles SET is_active=false WHERE email LIKE '%second%';
 SELECT * INTO r FROM hg_internal.operations_emails WHERE recipient='second@example.invalid';
 IF hg_operations_email_outbox('begin',r.id,r.token) IS NOT NULL THEN RAISE EXCEPTION 'revoked recipient';END IF;
 IF (SELECT state FROM hg_internal.operations_emails WHERE id=r.id)<>'cancelled' THEN RAISE EXCEPTION 'not cancelled';END IF;
 SELECT * INTO r FROM hg_internal.operations_emails WHERE recipient='cm@example.invalid';
 IF hg_operations_email_outbox('begin',r.id,r.token) IS NULL THEN RAISE EXCEPTION 'valid begin';END IF;
 IF hg_operations_email_outbox('begin',r.id,r.token) IS NOT NULL THEN RAISE EXCEPTION 'duplicate begin';END IF;
 PERFORM hg_operations_email_outbox('finish',r.id,r.token,'{"state":"accepted"}');
 IF (SELECT state FROM hg_internal.operations_emails WHERE id=r.id)<>'accepted' THEN RAISE EXCEPTION 'finish';END IF;
 IF has_function_privilege('anon','hg_operations_email_recipients(uuid,text)','EXECUTE') OR has_function_privilege('authenticated','hg_operations_email_recipients(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'public recipient lookup';END IF;
 UPDATE system_settings SET value=jsonb_set(value,'{abandoned_cart_alerts}','false');
 PERFORM hg_queue_operations_email(a,'abandoned_cart','disabled','{}');
 IF EXISTS(SELECT 1 FROM hg_internal.operations_emails WHERE reference='disabled') THEN RAISE EXCEPTION 'disabled alert';END IF;
END $$;
ROLLBACK;
