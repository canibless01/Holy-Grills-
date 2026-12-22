\set ON_ERROR_STOP on
BEGIN;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
INSERT INTO public.campuses(id,name,slug,is_active) VALUES
 ('cb770001-0000-4000-8000-000000000001','Grant fixture A','grant-fixture-a',true),
 ('cb770001-0000-4000-8000-000000000002','Grant fixture B','grant-fixture-b',true);
INSERT INTO public.profiles(id,email,role,campus_id,is_active,full_name,referral_code) VALUES
 ('cb770002-0000-4000-8000-000000000001','grant-admin@example.invalid','admin','cb770001-0000-4000-8000-000000000001',true,'Fixture admin','GRANTADMIN'),
 ('cb770002-0000-4000-8000-000000000002','grant-user@example.invalid','student','cb770001-0000-4000-8000-000000000001',true,'Fixture customer','GRANTUSER'),
 ('cb770002-0000-4000-8000-000000000003','grant-team@example.invalid','student','cb770001-0000-4000-8000-000000000001',true,'Fixture member','GRANTTEAM'),
 ('cb770002-0000-4000-8000-000000000004','grant-super@example.invalid','super_admin','cb770001-0000-4000-8000-000000000001',true,'Fixture super','GRANTSUPER'),
 ('cb770002-0000-4000-8000-000000000005','grant-foreign@example.invalid','student','cb770001-0000-4000-8000-000000000002',true,'Fixture foreign','GRANTFOREIGN'),
 ('cb770002-0000-4000-8000-000000000006','grant-amb@example.invalid','student','cb770001-0000-4000-8000-000000000001',true,'Fixture ambassador','GRANTAMB');
INSERT INTO public.ambassadors(profile_id,campus_id,status) VALUES('cb770002-0000-4000-8000-000000000006','cb770001-0000-4000-8000-000000000001','active');
INSERT INTO public.team_memberships(campus_id,profile_id,active) VALUES('cb770001-0000-4000-8000-000000000001','cb770002-0000-4000-8000-000000000003',true);
INSERT INTO public.feature_flags(feature_name,is_active,campus_id) SELECT 'wallet_transfer',true,NULL WHERE NOT EXISTS(SELECT 1 FROM public.feature_flags WHERE feature_name='wallet_transfer' AND campus_id IS NULL);
DO $$
DECLARE actor uuid:='cb770002-0000-4000-8000-000000000001';u uuid:='cb770002-0000-4000-8000-000000000002';
 member uuid:='cb770002-0000-4000-8000-000000000003';super_actor uuid:='cb770002-0000-4000-8000-000000000004';
 foreign_user uuid:='cb770002-0000-4000-8000-000000000005';amb uuid:='cb770002-0000-4000-8000-000000000006';
 campus uuid:='cb770001-0000-4000-8000-000000000001';other uuid:='cb770001-0000-4000-8000-000000000002';
 request_id uuid:=gen_random_uuid();proposal uuid;ticket uuid:=gen_random_uuid();r jsonb;again jsonb;bad boolean;stamp timestamptz;
BEGIN
 r:=hg_issue_wallet_credit(actor,u,100,'Fixture appreciation',request_id);
 again:=hg_issue_wallet_credit(actor,u,100,'Fixture appreciation',request_id);
 IF NOT (again->>'replayed')::boolean OR (SELECT balance FROM wallets WHERE user_id=u)<>100 THEN RAISE EXCEPTION 'manual duplicate';END IF;
 IF r->>'recipient_kind'<>'customer' THEN RAISE EXCEPTION 'customer classification';END IF;
 bad:=false;BEGIN PERFORM hg_issue_wallet_credit(actor,u,101,'Fixture appreciation',request_id);EXCEPTION WHEN OTHERS THEN bad:=SQLERRM='wallet_reward_intent_conflict';END;
 IF NOT bad THEN RAISE EXCEPTION 'changed manual intent';END IF;
 bad:=false;BEGIN PERFORM hg_issue_wallet_credit(actor,foreign_user,10,'Forbidden',gen_random_uuid());EXCEPTION WHEN insufficient_privilege THEN bad:=true;END;
 IF NOT bad THEN RAISE EXCEPTION 'foreign recipient';END IF;
 bad:=false;BEGIN PERFORM hg_issue_wallet_credit(member,u,10,'Forbidden',gen_random_uuid());EXCEPTION WHEN insufficient_privilege THEN bad:=true;END;
 IF NOT bad THEN RAISE EXCEPTION 'student issuer';END IF;

 INSERT INTO hg_team_reward_proposals(profile_id,campus_id,month,category,cash_amount) VALUES(member,campus,'2099-01','cash',50) RETURNING id INTO proposal;
 r:=hg_approve_team_wallet(proposal,actor,'Fixture team payment',50);
 again:=hg_approve_team_wallet(proposal,actor,'Fixture retry',50);
 IF NOT (again->>'replayed')::boolean OR (SELECT balance FROM wallets WHERE user_id=member)<>50 THEN RAISE EXCEPTION 'team duplicate';END IF;
 -- Re-preparing the same cash identity cannot recreate or alter a settled claim.
 INSERT INTO hg_team_reward_proposals(profile_id,campus_id,month,category,cash_amount)
 VALUES(member,campus,'2099-01','cash',999)
 ON CONFLICT(profile_id,month,category) DO UPDATE SET cash_amount=EXCLUDED.cash_amount
 WHERE hg_team_reward_proposals.status='proposed';
 IF (SELECT count(*) FROM hg_team_reward_proposals WHERE profile_id=member AND month='2099-01' AND category='cash')<>1
 OR (SELECT cash_amount FROM hg_team_reward_proposals WHERE id=proposal)<>50 THEN RAISE EXCEPTION 'settled claim recreated';END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(hg_team_reward_queue('2099-01',campus)) x WHERE x->>'id'=proposal::text AND x->>'wallet_grant_id' IS NOT NULL)
 THEN RAISE EXCEPTION 'wallet receipt missing from queue';END IF;
 bad:=false;BEGIN PERFORM hg_mark_team_cash_paid(proposal,actor,'Must not pay twice');EXCEPTION WHEN OTHERS THEN bad:=SQLERRM='team_wallet_already_credited';END;
 IF NOT bad THEN RAISE EXCEPTION 'wallet then cash allowed';END IF;
 INSERT INTO hg_team_reward_proposals(profile_id,campus_id,month,category,cash_amount) VALUES(member,campus,'2099-02','cash',70) RETURNING id INTO proposal;
 PERFORM hg_approve_team_cash(proposal,actor,'Approved but unpaid',false);
 PERFORM hg_approve_team_wallet(proposal,actor,'Convert unpaid promise',70);
 IF (SELECT sum(amount_naira) FROM hg_reward_expenditure WHERE reference_id=proposal AND category='cash')<>0
 OR (SELECT balance FROM wallets WHERE user_id=member)<>120 THEN RAISE EXCEPTION 'cash promise double counted';END IF;
 INSERT INTO hg_team_reward_proposals(profile_id,campus_id,month,category,cash_amount) VALUES(member,campus,'2099-03','cash',20) RETURNING id INTO proposal;
 PERFORM hg_approve_team_cash(proposal,actor,'Cash already handed over',true);
 bad:=false;BEGIN PERFORM hg_approve_team_wallet(proposal,actor,'Must not pay twice',20);EXCEPTION WHEN OTHERS THEN bad:=SQLERRM='cash_already_paid';END;
 IF NOT bad OR (SELECT balance FROM wallets WHERE user_id=member)<>120 THEN RAISE EXCEPTION 'cash then wallet allowed';END IF;
 INSERT INTO hg_team_reward_proposals(profile_id,campus_id,month,category,cash_amount) VALUES(member,campus,'2099-04','cash',90) RETURNING id INTO proposal;
 bad:=false;BEGIN PERFORM hg_approve_team_wallet(proposal,actor,'Stale amount',100);EXCEPTION WHEN OTHERS THEN bad:=SQLERRM='wallet_reward_terms_changed';END;
 IF NOT bad OR (SELECT status FROM hg_team_reward_proposals WHERE id=proposal)<>'proposed' THEN RAISE EXCEPTION 'stale team amount';END IF;

 SELECT updated_at INTO stamp FROM ambassador_recognition_types WHERE code='best_creative_1';
 bad:=false;BEGIN PERFORM hg_set_recognition_wallet_default(actor,'best_creative_1',10,stamp);EXCEPTION WHEN insufficient_privilege THEN bad:=true;END;
 IF NOT bad THEN RAISE EXCEPTION 'campus admin changed global recognition';END IF;
 PERFORM hg_set_recognition_wallet_default(super_actor,'best_creative_1',10,stamp);
 r:=hg_award_recognition_wallet(actor,amb,'best_creative_1','2099-01',500,10,'Fixture reduced HP','Fixture recognition');
 again:=hg_award_recognition_wallet(actor,amb,'best_creative_1','2099-01',500,10,'Fixture reduced HP','Fixture recognition');
 IF (SELECT hp_balance FROM profiles WHERE id=amb)<>500 OR (SELECT balance FROM wallets WHERE user_id=amb)<>10 THEN RAISE EXCEPTION 'recognition duplicate or missing component';END IF;
 PERFORM hg_award_recognition_wallet(actor,amb,'outstanding','2099-01',500,20,'Fixture wallet addition','Fixture contribution');
 IF (SELECT hp_balance FROM profiles WHERE id=amb)<>1000 OR (SELECT balance FROM wallets WHERE user_id=amb)<>30 THEN RAISE EXCEPTION 'different recognition was blocked or duplicated';END IF;
 bad:=false;BEGIN PERFORM hg_award_recognition_wallet(actor,amb,'best_creative_1','2099-01',500,15,'Changed reward','');EXCEPTION WHEN OTHERS THEN bad:=SQLERRM='recognition_already_issued';END;
 IF NOT bad THEN RAISE EXCEPTION 'changed issued recognition';END IF;

 PERFORM hg_issue_wallet_credit(super_actor,super_actor,999,'Fixture test funds',gen_random_uuid());
 r:=hg_wallet_reward_report(campus,NULL);
 IF (r->>'issued_all_time')::numeric<>250 OR (r->>'in_circulation')::numeric<>250 OR jsonb_array_length(r->'by_source')<>3 THEN RAISE EXCEPTION 'source totals or test money %',r;END IF;
 PERFORM debit_wallet_atomic(u,40,'Fixture order','order_payment',ticket,'{}',campus);
 PERFORM credit_wallet_atomic(u,10,'Fixture partial refund','refund',ticket,'internal','grant-refund-fixture','{}',campus);
 PERFORM hg_wallet_transfer('send',u,gen_random_uuid(),jsonb_build_object('amount_kobo',2500,'recipient_id',member,'recipient_code','GRANTTEAM','note','Fixture gift'));
 r:=hg_wallet_reward_report(campus,NULL);
 IF (r->>'in_circulation')::numeric<>220 OR (r->>'net_spent')::numeric<>30 OR (r->>'issued_all_time')::numeric<>250 THEN RAISE EXCEPTION 'generic source conservation';END IF;
 IF (SELECT sum(amount_naira) FROM hg_reward_expenditure WHERE category='wallet_credit' AND basis='commitment')<>220
 OR (SELECT sum(amount_naira) FROM hg_reward_expenditure WHERE category='wallet_credit' AND basis='actual')<>30 THEN RAISE EXCEPTION 'general ledger mismatch';END IF;
 IF (SELECT hp_balance FROM profiles WHERE id=u)<>0 OR (SELECT hp_balance FROM profiles WHERE id=member)<>0 THEN RAISE EXCEPTION 'funding HP minted';END IF;
 IF has_function_privilege('anon','hg_issue_wallet_credit(uuid,uuid,numeric,text,uuid,text,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','hg_approve_team_wallet(uuid,uuid,text,numeric)','EXECUTE') THEN RAISE EXCEPTION 'public financial grant';END IF;
 SET CONSTRAINTS ALL IMMEDIATE;
END $$;
ROLLBACK;
