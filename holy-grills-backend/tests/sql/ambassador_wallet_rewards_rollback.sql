-- Run against a migrated disposable database, never retain fixture money.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL request.jwt.claims='{"role":"service_role"}';
INSERT INTO public.campuses(id,name,slug,is_active) VALUES
 ('ca770001-0000-4000-8000-000000000001','Wallet fixture A','wallet-fixture-a',true),
 ('ca770001-0000-4000-8000-000000000002','Wallet fixture B','wallet-fixture-b',true);
INSERT INTO public.profiles(id,email,role,campus_id,is_active,full_name) VALUES
 ('ca770002-0000-4000-8000-000000000001','wallet-actor@example.invalid','admin','ca770001-0000-4000-8000-000000000001',true,'Fixture admin'),
 ('ca770002-0000-4000-8000-000000000002','wallet-amb@example.invalid','student','ca770001-0000-4000-8000-000000000001',true,'Fixture ambassador'),
 ('ca770002-0000-4000-8000-000000000003','wallet-peer@example.invalid','student','ca770001-0000-4000-8000-000000000001',true,'Fixture peer'),
 ('ca770002-0000-4000-8000-000000000004','wallet-super@example.invalid','super_admin','ca770001-0000-4000-8000-000000000001',true,'Fixture super'),
 ('ca770002-0000-4000-8000-000000000005','wallet-foreign@example.invalid','student','ca770001-0000-4000-8000-000000000002',true,'Fixture foreign');
INSERT INTO public.ambassadors(profile_id,campus_id,status) VALUES
 ('ca770002-0000-4000-8000-000000000002','ca770001-0000-4000-8000-000000000001','active'),
 ('ca770002-0000-4000-8000-000000000004','ca770001-0000-4000-8000-000000000001','active'),
 ('ca770002-0000-4000-8000-000000000005','ca770001-0000-4000-8000-000000000002','active');
UPDATE public.profiles SET referral_code=CASE WHEN id='ca770002-0000-4000-8000-000000000002' THEN 'WALLETAMB' WHEN id='ca770002-0000-4000-8000-000000000003' THEN 'WALLETPEER' ELSE 'WALLETFOREIGN' END
 WHERE id IN ('ca770002-0000-4000-8000-000000000002','ca770002-0000-4000-8000-000000000003','ca770002-0000-4000-8000-000000000005');
INSERT INTO public.feature_flags(feature_name,is_active,campus_id) SELECT 'wallet_transfer',true,NULL
 WHERE NOT EXISTS(SELECT 1 FROM public.feature_flags WHERE feature_name='wallet_transfer' AND campus_id IS NULL);
DO $$
DECLARE actor uuid:='ca770002-0000-4000-8000-000000000001';u uuid:='ca770002-0000-4000-8000-000000000002';
 peer uuid:='ca770002-0000-4000-8000-000000000003';campus uuid:='ca770001-0000-4000-8000-000000000001';
 other uuid:='ca770001-0000-4000-8000-000000000002';super_actor uuid:='ca770002-0000-4000-8000-000000000004';
 grant_id uuid;r jsonb;replay jsonb;report jsonb;take uuid;purchase uuid:=gen_random_uuid();event_purchase uuid:=gen_random_uuid();transfer uuid:=gen_random_uuid();bad boolean;old_stamp timestamptz;
BEGIN
 r:=public.hg_issue_ambassador_grant_atomic(actor,u,'wallet_credit',100,'2099-01','Fixture reward',NULL,1,'manual',NULL,false,'wallet-fixture-1');
 grant_id:=(r->>'id')::uuid;
 IF (SELECT count(*) FROM public.notifications WHERE reference_id=(r->>'id')::uuid AND type='ambassador_grant_issued' AND action_url='/wallet')<>2 THEN RAISE EXCEPTION 'wallet notice destination or duplicate';END IF;
 IF r->>'wallet_transaction_id' IS NULL OR r->>'expires_at' IS NOT NULL THEN RAISE EXCEPTION 'grant receipt or expiry';END IF;
 replay:=public.hg_issue_ambassador_grant_atomic(actor,u,'wallet_credit',100,'2099-01','Fixture reward',NULL,1,'manual',NULL,false,'wallet-fixture-1');
 IF NOT (replay->>'idempotent')::boolean OR replay->>'id'<>r->>'id' THEN RAISE EXCEPTION 'replay';END IF;
 IF (SELECT balance FROM wallets WHERE user_id=u)<>100 OR (SELECT count(*) FROM wallet_transactions WHERE user_id=u)<>1 THEN RAISE EXCEPTION 'duplicate credit';END IF;
 IF EXISTS(SELECT 1 FROM hp_transactions WHERE user_id=u) THEN RAISE EXCEPTION 'topup HP minted';END IF;
 report:=hg_wallet_reward_report(campus,NULL);
 IF (report->>'in_circulation')::numeric<>100 OR (report->>'issued_all_time')::numeric<>100 THEN RAISE EXCEPTION 'initial report';END IF;
 IF (hg_wallet_reward_report(other,NULL)->>'issued_all_time')::numeric<>0 THEN RAISE EXCEPTION 'campus report leak';END IF;
 bad:=false;BEGIN
  PERFORM hg_issue_ambassador_grant_atomic(actor,'ca770002-0000-4000-8000-000000000005','wallet_credit',100,'2099-01','Forbidden',NULL,1,'manual',NULL,false,'wallet-foreign');
 EXCEPTION WHEN OTHERS THEN bad:=SQLERRM='ambassador_forbidden';END;
 IF NOT bad THEN RAISE EXCEPTION 'foreign grant allowed';END IF;
 bad:=false;BEGIN
  PERFORM hg_issue_ambassador_grant_atomic(peer,u,'wallet_credit',100,'2099-01','Forbidden',NULL,1,'manual',NULL,false,'wallet-student');
 EXCEPTION WHEN OTHERS THEN bad:=SQLERRM='ambassador_forbidden';END;
 IF NOT bad THEN RAISE EXCEPTION 'student grant allowed';END IF;
 bad:=false;BEGIN
  PERFORM hg_issue_ambassador_grant_atomic(actor,u,'wallet_credit',100.001,'2099-01','Invalid cents',NULL,1,'manual',NULL,true,'wallet-cents');
 EXCEPTION WHEN OTHERS THEN bad:=SQLERRM='ambassador_grant_invalid';END;
 IF NOT bad THEN RAISE EXCEPTION 'fractional kobo accepted';END IF;
 -- Paid funding is separate from the promotional lot.
 PERFORM credit_wallet_atomic(u,50,'Fixture topup','topup',gen_random_uuid(),'paystack','wallet-fixture-topup','{}',campus);
 PERFORM debit_wallet_atomic(u,40,'Fixture order','order_payment',purchase,'{}',campus);
 IF (hg_wallet_reward_report(campus,NULL)->>'in_circulation')::numeric<>60 THEN RAISE EXCEPTION 'reward first spend';END IF;
 PERFORM credit_wallet_atomic(u,10,'Fixture partial refund','refund',purchase,'internal','wallet-refund-1','{}',campus);
 IF (hg_wallet_reward_report(campus,NULL)->>'in_circulation')::numeric<>70 THEN RAISE EXCEPTION 'partial refund';END IF;
 PERFORM credit_wallet_atomic(u,30,'Fixture rest refund','refund',purchase,'internal','wallet-refund-2','{}',campus);
 IF (hg_wallet_reward_report(campus,NULL)->>'in_circulation')::numeric<>100 THEN RAISE EXCEPTION 'full refund';END IF;
 -- Cash/card portion of a refund must not manufacture extra reward value.
 PERFORM credit_wallet_atomic(u,20,'Fixture card refund','marketplace_refund_card',purchase,'internal','wallet-refund-card','{}',campus);
 IF (hg_wallet_reward_report(campus,NULL)->>'in_circulation')::numeric<>100 THEN RAISE EXCEPTION 'cash refund minted reward';END IF;
 -- Exercise the actual, unchanged same-campus transfer RPC, including replay.
 r:=hg_wallet_transfer('send',u,transfer,jsonb_build_object('amount_kobo',6000,'recipient_id',peer,'recipient_code','WALLETPEER','note','Fixture gift','anonymous',true,'share_contact',false));
 replay:=hg_wallet_transfer('send',u,transfer,jsonb_build_object('amount_kobo',6000,'recipient_id',peer,'recipient_code','WALLETPEER','note','Fixture gift','anonymous',true,'share_contact',false));
 IF NOT (replay->>'replayed')::boolean THEN RAISE EXCEPTION 'transfer replay';END IF;
 bad:=false;BEGIN
  PERFORM hg_wallet_transfer('send',u,gen_random_uuid(),jsonb_build_object('amount_kobo',100,'recipient_id','ca770002-0000-4000-8000-000000000005','recipient_code','WALLETFOREIGN','note','Forbidden'));
 EXCEPTION WHEN OTHERS THEN bad:=SQLERRM='recipient_unavailable';END;
 IF NOT bad THEN RAISE EXCEPTION 'cross-campus wallet gift';END IF;
 report:=hg_wallet_reward_report(campus,NULL);
 IF (report->>'issued_all_time')::numeric<>100 OR (report->>'in_circulation')::numeric<>100 OR (report->>'transferred')::numeric<>60 THEN RAISE EXCEPTION 'transfer conservation';END IF;
 IF (SELECT sum(remaining) FROM hg_internal.wallet_reward_positions WHERE holder_id=peer)<>60 THEN RAISE EXCEPTION 'recipient source';END IF;
 PERFORM debit_wallet_atomic(peer,25,'Fixture event','event_ticket',event_purchase,'{}',campus);
 PERFORM credit_wallet_atomic(peer,10,'Fixture ticket partial refund','event_ticket_refund',event_purchase,'internal','wallet-event-refund-1','{}',campus);
 PERFORM credit_wallet_atomic(peer,15,'Fixture ticket full refund','event_ticket_refund',event_purchase,'internal','wallet-event-refund-2','{}',campus);
 IF (SELECT sum(remaining) FROM hg_internal.wallet_reward_positions WHERE holder_id=peer)<>60 THEN RAISE EXCEPTION 'transferred ticket refund lost reward source';END IF;
 PERFORM debit_wallet_atomic(peer,25,'Fixture next event','event_ticket',gen_random_uuid(),'{}',campus);
 report:=hg_wallet_reward_report(campus,NULL);
 IF (report->>'net_spent')::numeric<>25 OR (report->>'in_circulation')::numeric<>75 THEN RAISE EXCEPTION 'transferred reward spend';END IF;
 IF (SELECT sum(amount_naira) FROM hg_reward_expenditure WHERE category='wallet_credit' AND basis='actual')<>25
  OR (SELECT sum(amount_naira) FROM hg_reward_expenditure WHERE category='wallet_credit' AND basis='commitment')<>75 THEN RAISE EXCEPTION 'cost ledger';END IF;
 -- Existing source snapshots cannot be erased by simply voiding a grant.
 bad:=false;BEGIN UPDATE ambassador_grants SET status='voided' WHERE id=grant_id;EXCEPTION WHEN check_violation THEN bad:=true;END;
 IF NOT bad THEN RAISE EXCEPTION 'unsafe void';END IF;
 -- Package scope, inheritance and optimistic concurrency.
 r:=hg_set_ambassador_level_package(actor,campus,'exceptional','{"hp_amount":0,"free_sides":0,"meal_discount":0,"wallet_credit":80,"validity_days":60,"is_active":true}',NULL);
 old_stamp:=(r->>'updated_at')::timestamptz;
 IF (hg_ambassador_level_package(u,'exceptional')->>'wallet_credit')::numeric<>80 THEN RAISE EXCEPTION 'package lookup';END IF;
 IF (hg_ambassador_level_package('ca770002-0000-4000-8000-000000000005','exceptional')->>'wallet_credit')::numeric<>(SELECT wallet_credit FROM public.ambassador_level_packages WHERE campus_id IS NULL AND level='exceptional') THEN RAISE EXCEPTION 'package inherited from other campus';END IF;
 bad:=false;BEGIN PERFORM hg_set_ambassador_level_package(actor,other,'exceptional','{}',NULL);EXCEPTION WHEN OTHERS THEN bad:=SQLSTATE='42501';END;
 IF NOT bad THEN RAISE EXCEPTION 'foreign package write';END IF;
 bad:=false;BEGIN PERFORM hg_set_ambassador_level_package(actor,NULL,'exceptional','{}',NULL);EXCEPTION WHEN OTHERS THEN bad:=SQLSTATE='42501';END;
 IF NOT bad THEN RAISE EXCEPTION 'global package write';END IF;
 bad:=false;BEGIN PERFORM hg_set_ambassador_level_package(actor,campus,'exceptional','{"hp_amount":0,"free_sides":0,"meal_discount":0,"wallet_credit":90,"validity_days":60,"is_active":true}',NULL);EXCEPTION WHEN OTHERS THEN bad:=SQLERRM='ambassador_package_changed';END;
 IF NOT bad THEN RAISE EXCEPTION 'stale edit';END IF;
 INSERT INTO ambassador_monthly_reviews(ambassador_id,month,level) VALUES(u,'2099-02','exceptional');
 r:=hg_issue_monthly_package(u,'2099-02',actor);replay:=hg_issue_monthly_package(u,'2099-02',actor);
 IF (SELECT count(*) FROM ambassador_grants WHERE ambassador_id=u AND month='2099-02' AND reward_category='wallet_credit')<>1 THEN RAISE EXCEPTION 'monthly duplicate';END IF;
 r:=hg_ambassador_my_perks(u,'2099-02');
 IF r->>'level'<>'exceptional' OR r ? 'cost' OR r ? 'hp_rate_naira' THEN RAISE EXCEPTION 'private perk data';END IF;
 -- Changing a package must not augment an old package already issued as food.
 INSERT INTO ambassador_monthly_reviews(ambassador_id,month,level) VALUES(u,'2099-03','exceptional');
 INSERT INTO ambassador_grants(ambassador_id,month,reward_category,amount,reason,source,idempotency_key,issued_by)
 VALUES(u,'2099-03','meal_discount',50,'Legacy fixture','monthly_review','wallet-fixture-legacy',actor);
 PERFORM hg_issue_monthly_package(u,'2099-03',actor);
 IF EXISTS(SELECT 1 FROM ambassador_grants WHERE ambassador_id=u AND month='2099-03' AND reward_category='wallet_credit') THEN RAISE EXCEPTION 'legacy package gained extra cash';END IF;
 -- Super-admin test grants stay usable but outside ecosystem finance totals.
 r:=hg_issue_ambassador_grant_atomic(super_actor,super_actor,'wallet_credit',99,'2099-01','Fixture test',NULL,1,'manual',NULL,false,'wallet-test-account');
 IF (hg_wallet_reward_report(campus,NULL)->>'issued_all_time')::numeric<>180 THEN RAISE EXCEPTION 'test funds included';END IF;
 IF has_function_privilege('anon','public.hg_wallet_reward_report(uuid,text,timestamptz,timestamptz)','EXECUTE') OR has_function_privilege('authenticated','public.hg_wallet_reward_report(uuid,text,timestamptz,timestamptz)','EXECUTE') THEN RAISE EXCEPTION 'public financial report';END IF;
 r:=hg_wallet_funding_analytics(actor,campus,current_date,current_date);
 IF (r->'activity'->>'funding_received')::numeric<>50 OR (r->'balances'->>'outstanding')::numeric<>225
  OR (r->'reward_credit'->>'in_circulation')::numeric<>155 THEN RAISE EXCEPTION 'paid funding or ecosystem accounting %',r;END IF;
 SET LOCAL ROLE service_role;
 IF (hg_wallet_reward_report(campus,NULL)->>'in_circulation')::numeric<>155 THEN RAISE EXCEPTION 'backend report access';END IF;
 RESET ROLE;
 SET CONSTRAINTS ALL IMMEDIATE;
END $$;
ROLLBACK;
