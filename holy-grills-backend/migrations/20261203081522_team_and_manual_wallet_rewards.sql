-- Refuse to overwrite another deployment's changes to shared functions.
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('hg_internal.track_wallet_reward_value()'::regprocedure)) <> '60b59a8d2036182138f793124f62dad5'
 OR md5(pg_get_functiondef('hg_internal.wallet_reward_cost_change(uuid,uuid,numeric)'::regprocedure)) <> 'b2baafe4ac19f0498264f98c5bd393ec'
 OR md5(pg_get_functiondef('public.hg_mark_team_cash_paid(uuid,uuid,text)'::regprocedure)) <> '8e293882f7cea8a7cd10bbd59bc5a002'
 OR md5(pg_get_functiondef('public.hg_wallet_reward_report(uuid,text,timestamptz,timestamptz)'::regprocedure)) <> 'f1da2b22c5522525bd415075df6a7f0b'
 THEN RAISE EXCEPTION 'Wallet reward source changed; inspect before migration'; END IF;
END $guard$;

-- Reuse the same spendable wallet and private source ledger for all rewards.
ALTER TABLE hg_internal.wallet_reward_origins
 ADD COLUMN source_type text NOT NULL DEFAULT 'ambassador' CHECK(source_type IN ('ambassador','manual','team_reward','recognition')),
 ADD COLUMN recipient_kind text NOT NULL DEFAULT 'ambassador' CHECK(recipient_kind IN ('ambassador','team_member','customer')),
 ADD COLUMN actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 ADD COLUMN request_id uuid,
 ADD COLUMN source_ref uuid,
 ADD COLUMN reason text,
 ADD COLUMN wallet_transaction_id uuid REFERENCES public.wallet_transactions(id);
CREATE UNIQUE INDEX wallet_reward_request_once ON hg_internal.wallet_reward_origins(source_type,request_id) WHERE request_id IS NOT NULL;
CREATE UNIQUE INDEX wallet_reward_context_once ON hg_internal.wallet_reward_origins(source_type,source_ref) WHERE source_ref IS NOT NULL;
ALTER TABLE public.hg_team_reward_proposals DROP CONSTRAINT hg_team_reward_proposals_category_check;
ALTER TABLE public.hg_team_reward_proposals ADD CONSTRAINT hg_team_reward_proposals_category_check
 CHECK(category IN ('hp','free_side','meal_discount','cash','wallet_credit'));
ALTER TABLE public.hg_team_reward_proposals ADD COLUMN wallet_grant_id uuid;
ALTER TABLE public.ambassador_recognition_types ADD COLUMN default_wallet_credit numeric(12,2) NOT NULL DEFAULT 0 CHECK(default_wallet_credit BETWEEN 0 AND 1000000);
ALTER TABLE public.ambassador_recognition_awards ADD COLUMN wallet_credit_amount numeric(12,2), ADD COLUMN wallet_grant_id uuid;

CREATE FUNCTION public.hg_issue_wallet_credit(p_actor uuid,p_user uuid,p_amount numeric,p_reason text,p_request uuid,
 p_source text DEFAULT 'manual',p_source_ref uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal,extensions AS $$
DECLARE actor public.profiles%rowtype;target public.profiles%rowtype;
 origin hg_internal.wallet_reward_origins%rowtype;receipt jsonb;origin_id uuid;kind text;
BEGIN
 IF p_request IS NULL OR p_user IS NULL OR p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity')
  OR p_amount<=0 OR p_amount>1000000 OR p_amount<>round(p_amount,2) OR nullif(btrim(p_reason),'') IS NULL OR length(p_reason)>500
  OR p_source IS NULL OR p_source NOT IN ('manual','team_reward','recognition')
  OR (p_source='manual' AND p_source_ref IS NOT NULL) OR (p_source<>'manual' AND p_source_ref IS NULL)
  THEN RAISE EXCEPTION 'wallet_reward_invalid'; END IF;
 SELECT * INTO actor FROM public.profiles WHERE id=p_actor AND is_active;
 SELECT * INTO target FROM public.profiles WHERE id=p_user AND is_active;
 IF actor.id IS NULL OR target.id IS NULL OR actor.role::text NOT IN ('admin','super_admin')
  OR (actor.role::text<>'super_admin' AND (actor.campus_id IS NULL OR actor.campus_id IS DISTINCT FROM target.campus_id))
  THEN RAISE EXCEPTION 'wallet_reward_forbidden' USING ERRCODE='42501'; END IF;
 origin_id:=extensions.uuid_generate_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8','holy-grills:wallet-grant:'||p_source||':'||p_request);
 PERFORM pg_advisory_xact_lock(hashtextextended('hg-wallet-grant-intent:'||origin_id,0));
 SELECT * INTO origin FROM hg_internal.wallet_reward_origins WHERE grant_id=origin_id;
 IF FOUND THEN
  IF origin.actor_id IS DISTINCT FROM p_actor OR origin.recipient_id IS DISTINCT FROM p_user OR origin.amount<>p_amount
   OR origin.source_ref IS DISTINCT FROM p_source_ref OR origin.reason IS DISTINCT FROM btrim(p_reason)
   THEN RAISE EXCEPTION 'wallet_reward_intent_conflict'; END IF;
  RETURN to_jsonb(origin)||jsonb_build_object('id',origin.grant_id,'transaction_id',origin.wallet_transaction_id,'replayed',true);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('hg-wallet-credit:'||p_user,0));
 INSERT INTO public.wallets(user_id,balance,currency,campus_id) VALUES(p_user,0,'NGN',target.campus_id) ON CONFLICT(user_id) DO NOTHING;
 PERFORM 1 FROM public.wallets WHERE user_id=p_user AND currency='NGN' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'wallet_reward_invalid_currency';END IF;
 SELECT * INTO target FROM public.profiles WHERE id=p_user AND is_active FOR UPDATE;
 SELECT * INTO actor FROM public.profiles WHERE id=p_actor AND is_active;
 IF actor.id IS NULL OR target.id IS NULL OR actor.role::text NOT IN ('admin','super_admin')
  OR (actor.role::text<>'super_admin' AND (actor.campus_id IS NULL OR actor.campus_id IS DISTINCT FROM target.campus_id))
  THEN RAISE EXCEPTION 'wallet_reward_forbidden' USING ERRCODE='42501'; END IF;
 kind:=CASE WHEN p_source='recognition' THEN 'ambassador' WHEN p_source='team_reward' OR EXISTS(SELECT 1 FROM public.team_memberships WHERE profile_id=p_user AND active) THEN 'team_member'
  WHEN EXISTS(SELECT 1 FROM public.ambassadors WHERE profile_id=p_user AND status='active') THEN 'ambassador' ELSE 'customer' END;
 INSERT INTO hg_internal.wallet_reward_origins(grant_id,campus_id,recipient_id,amount,is_test,source_type,recipient_kind,actor_id,request_id,source_ref,reason)
 VALUES(origin_id,target.campus_id,target.id,p_amount,target.role::text='super_admin',p_source,kind,actor.id,p_request,p_source_ref,btrim(p_reason));
 IF target.role::text<>'super_admin' THEN
  INSERT INTO public.hg_reward_expenditure(campus_id,category,recipient_kind,recipient_id,basis,origin,quantity,unit_cost,amount_naira,month,label,reference_table,reference_id,actor_id,metadata)
  VALUES(target.campus_id,'wallet_credit',kind,target.id,'commitment','manual',1,p_amount,p_amount,to_char(now() AT TIME ZONE 'Africa/Lagos','YYYY-MM'),
   'Wallet credit outstanding','hg_internal.wallet_reward_origins',origin_id,actor.id,jsonb_build_object('source',p_source,'source_ref',p_source_ref));
 END IF;
 receipt:=public.credit_wallet_atomic(target.id,p_amount,btrim(p_reason),'wallet_reward_grant',origin_id,'internal','wallet-reward:'||origin_id,
  jsonb_build_object('reward_source',p_source,'grant_id',origin_id,'source_ref',p_source_ref),target.campus_id);
 IF receipt ? 'error' OR receipt->>'transaction_id' IS NULL THEN RAISE EXCEPTION 'wallet_reward_credit_failed';END IF;
 UPDATE public.wallet_transactions SET issued_by_admin_id=actor.id WHERE id=(receipt->>'transaction_id')::uuid;
 UPDATE hg_internal.wallet_reward_origins SET wallet_transaction_id=(receipt->>'transaction_id')::uuid WHERE grant_id=origin_id RETURNING * INTO origin;
 INSERT INTO public.admin_audit_logs(actor_id,actor_role,action,entity_type,entity_id,campus_id,after_value)
 VALUES(actor.id,actor.role::text,'wallet_credit_granted','wallet_reward',origin_id::text,target.campus_id,to_jsonb(origin));
 -- The ordinary wallet update trigger durably captures the balance notification.
 RETURN to_jsonb(origin)||jsonb_build_object('id',origin_id,'transaction_id',origin.wallet_transaction_id,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.hg_issue_wallet_credit(uuid,uuid,numeric,text,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_issue_wallet_credit(uuid,uuid,numeric,text,uuid,text,uuid) TO service_role;

DO $patch$ DECLARE body text;BEGIN
 body:=pg_get_functiondef('hg_internal.track_wallet_reward_value()'::regprocedure);
 IF strpos(body,'IF NEW.reference_type=''ambassador_wallet_grant'' THEN')=0 THEN RAISE EXCEPTION 'Source changed: track_wallet_reward_value';END IF;
 body:=replace(body,'IF NEW.reference_type=''ambassador_wallet_grant'' THEN','IF NEW.reference_type IN (''ambassador_wallet_grant'',''wallet_reward_grant'') THEN');
 EXECUTE body;
 body:=pg_get_functiondef('hg_internal.wallet_reward_cost_change(uuid,uuid,numeric)'::regprocedure);
 IF strpos(body,'''wallet_credit'',''ambassador'',origin.recipient_id')=0 THEN RAISE EXCEPTION 'Source changed: wallet_reward_cost_change';END IF;
 body:=replace(body,'''wallet_credit'',''ambassador'',origin.recipient_id','''wallet_credit'',origin.recipient_kind,origin.recipient_id');
 EXECUTE replace(body,'reference_table=''ambassador_grants''','reference_table IN (''ambassador_grants'',''hg_internal.wallet_reward_origins'')');
END $patch$;

CREATE FUNCTION public.hg_approve_team_wallet(p_proposal uuid,p_actor uuid,p_note text,p_expected_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal AS $$
DECLARE proposal public.hg_team_reward_proposals%rowtype;actor public.profiles%rowtype;receipt jsonb;old_cash public.hg_reward_expenditure%rowtype;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND OR actor.role::text NOT IN ('admin','super_admin') THEN RAISE EXCEPTION 'wallet_reward_forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO proposal FROM public.hg_team_reward_proposals WHERE id=p_proposal FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'proposal_not_found';END IF;
 IF actor.role::text<>'super_admin' AND (actor.campus_id IS NULL OR actor.campus_id IS DISTINCT FROM proposal.campus_id)
  THEN RAISE EXCEPTION 'wallet_reward_forbidden' USING ERRCODE='42501';END IF;
 IF p_expected_amount IS NULL OR proposal.cash_amount IS DISTINCT FROM p_expected_amount THEN RAISE EXCEPTION 'wallet_reward_terms_changed';END IF;
 IF proposal.status='approved' AND proposal.category='wallet_credit' AND proposal.wallet_grant_id IS NOT NULL THEN
  RETURN to_jsonb(proposal)||jsonb_build_object('replayed',true);END IF;
 IF proposal.status NOT IN ('proposed','approved') OR proposal.category<>'cash' OR coalesce(proposal.cash_amount,0)<=0
  THEN RAISE EXCEPTION 'proposal_already_decided';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=proposal.profile_id AND is_active AND campus_id IS NOT DISTINCT FROM proposal.campus_id)
  THEN RAISE EXCEPTION 'wallet_reward_forbidden' USING ERRCODE='42501';END IF;
 IF proposal.status='approved' THEN
  SELECT * INTO old_cash FROM public.hg_reward_expenditure WHERE reference_table='hg_team_reward_proposals' AND reference_id=proposal.id AND category='cash' ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'cash_ledger_row_missing';END IF;
  IF old_cash.basis='actual' THEN RAISE EXCEPTION 'cash_already_paid';END IF;
  UPDATE public.hg_reward_expenditure SET amount_naira=0,quantity=0,metadata=metadata||'{"converted_to_wallet":true}'::jsonb WHERE id=old_cash.id;
 END IF;
 receipt:=public.hg_issue_wallet_credit(p_actor,proposal.profile_id,proposal.cash_amount,p_note,proposal.id,'team_reward',proposal.id);
 UPDATE public.hg_team_reward_proposals SET category='wallet_credit',status='approved',decided_by=p_actor,decided_at=now(),decision_note=p_note,
  wallet_grant_id=(receipt->>'id')::uuid,ledger_id=(SELECT id FROM public.hg_reward_expenditure WHERE reference_id=(receipt->>'id')::uuid AND basis='commitment' AND category='wallet_credit' LIMIT 1),updated_at=now()
 WHERE id=proposal.id RETURNING * INTO proposal;
 RETURN to_jsonb(proposal)||jsonb_build_object('receipt',receipt,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.hg_approve_team_wallet(uuid,uuid,text,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_approve_team_wallet(uuid,uuid,text,numeric) TO service_role;

-- A wallet-settled proposal must never also be marked as cash handed over.
DO $patch$ DECLARE body text;BEGIN
 body:=pg_get_functiondef('public.hg_mark_team_cash_paid(uuid,uuid,text)'::regprocedure);
 IF strpos(body,'IF v_p.status <> ''approved'' THEN')=0 THEN RAISE EXCEPTION 'Source changed: hg_mark_team_cash_paid';END IF;
 EXECUTE replace(body,'IF v_p.status <> ''approved'' THEN','IF v_p.category = ''wallet_credit'' THEN RAISE EXCEPTION ''team_wallet_already_credited'';END IF; IF v_p.status <> ''approved'' THEN');
END $patch$;

CREATE FUNCTION public.hg_award_recognition_wallet(p_actor uuid,p_user uuid,p_recognition text,p_month text,p_hp integer,
 p_wallet numeric,p_adjustment_note text,p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal,extensions AS $$
DECLARE kind public.ambassador_recognition_types%rowtype;award public.ambassador_recognition_awards%rowtype;
 existing_hp public.ambassador_grants%rowtype;wallet_amount numeric;result jsonb;hp_receipt jsonb;wallet_receipt jsonb;intent text;
BEGIN
 SELECT * INTO kind FROM public.ambassador_recognition_types WHERE code=p_recognition AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown_recognition';END IF;
 wallet_amount:=coalesce(p_wallet,kind.default_wallet_credit);
 IF wallet_amount<0 OR wallet_amount>1000000 OR wallet_amount::text IN ('NaN','Infinity','-Infinity') OR wallet_amount<>round(wallet_amount,2)
  THEN RAISE EXCEPTION 'wallet_reward_invalid';END IF;
 IF (wallet_amount<>kind.default_wallet_credit OR (p_hp IS NOT NULL AND p_hp<>kind.default_hp)) AND nullif(btrim(p_adjustment_note),'') IS NULL
  THEN RAISE EXCEPTION 'adjustment_note_required';END IF;
 -- Reuse the existing authorization and award identity, under a shared lock.
 PERFORM pg_advisory_xact_lock(hashtextextended('hg-recognition:'||p_recognition||':'||p_month||':'||p_user,0));
 SELECT * INTO award FROM public.ambassador_recognition_awards WHERE recognition=p_recognition AND ambassador_id=p_user AND month=p_month FOR UPDATE;
 IF FOUND THEN
  IF (award.wallet_credit_amount IS NULL AND wallet_amount>0) OR (award.wallet_credit_amount IS NOT NULL AND award.wallet_credit_amount<>wallet_amount)
   OR award.hp_awarded<>coalesce(p_hp,kind.default_hp) THEN RAISE EXCEPTION 'recognition_already_issued';END IF;
 END IF;
 result:=public.hg_award_recognition(p_recognition,p_user,p_month,p_actor,p_hp,p_adjustment_note,p_note);
 SELECT * INTO award FROM public.ambassador_recognition_awards WHERE id=(result->>'id')::uuid FOR UPDATE;
 IF wallet_amount>0 THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('hg-wallet-grant-intent:'||extensions.uuid_generate_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8','holy-grills:wallet-grant:recognition:'||award.id),0));
  PERFORM pg_advisory_xact_lock(hashtextextended('hg-wallet-credit:'||p_user,0));
 END IF;
 -- Adopt historical HP receipts. Separate recognition types can each pay once.
 SELECT * INTO existing_hp FROM public.ambassador_grants WHERE idempotency_key='recognition:'||p_recognition||':'||p_month||':'||p_user;
 IF FOUND THEN
  IF existing_hp.amount<>award.hp_awarded THEN RAISE EXCEPTION 'recognition_already_issued';END IF;
  hp_receipt:=to_jsonb(existing_hp);
 ELSIF award.hp_awarded>0 THEN
  intent:='recognition:'||award.id||':hp';
  hp_receipt:=public.hg_issue_ambassador_grant_atomic(p_actor,p_user,'hp',award.hp_awarded,p_month,kind.label,60,1,'recognition',NULL,true,intent);
  IF hp_receipt ? 'error' THEN RAISE EXCEPTION 'recognition_award_failed';END IF;
 END IF;
 IF wallet_amount>0 THEN
  wallet_receipt:=public.hg_issue_wallet_credit(p_actor,p_user,wallet_amount,kind.label,award.id,'recognition',award.id);
 END IF;
 UPDATE public.ambassador_recognition_awards SET wallet_credit_amount=wallet_amount,wallet_grant_id=(wallet_receipt->>'id')::uuid,
  award_id=coalesce((hp_receipt->>'id')::uuid,award_id),updated_at=now() WHERE id=award.id;
 RETURN result||jsonb_build_object('wallet_credit',wallet_amount,'wallet_grant',wallet_receipt,'grant',hp_receipt);
END $$;
REVOKE ALL ON FUNCTION public.hg_award_recognition_wallet(uuid,uuid,text,text,integer,numeric,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_award_recognition_wallet(uuid,uuid,text,text,integer,numeric,text,text) TO service_role;

CREATE FUNCTION public.hg_set_recognition_wallet_default(p_actor uuid,p_recognition text,p_wallet numeric,p_expected timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE actor public.profiles%rowtype;result public.ambassador_recognition_types%rowtype;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND OR actor.role::text<>'super_admin' THEN RAISE EXCEPTION 'wallet_reward_forbidden' USING ERRCODE='42501';END IF;
 IF p_wallet IS NULL OR p_wallet<0 OR p_wallet>1000000 OR p_wallet::text IN ('NaN','Infinity','-Infinity') OR p_wallet<>round(p_wallet,2)
  THEN RAISE EXCEPTION 'wallet_reward_invalid';END IF;
 SELECT * INTO result FROM public.ambassador_recognition_types WHERE code=p_recognition FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown_recognition';END IF;
 IF result.default_wallet_credit=p_wallet THEN RETURN to_jsonb(result);END IF;
 IF p_expected IS DISTINCT FROM result.updated_at THEN RAISE EXCEPTION 'wallet_reward_terms_changed';END IF;
 UPDATE public.ambassador_recognition_types SET default_wallet_credit=p_wallet,updated_at=now() WHERE code=p_recognition RETURNING * INTO result;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown_recognition';END IF;
 INSERT INTO public.admin_audit_logs(actor_id,actor_role,action,entity_type,entity_id,after_value)
 VALUES(actor.id,actor.role::text,'recognition_wallet_default','ambassador_recognition_types',p_recognition,to_jsonb(result));
 RETURN to_jsonb(result);
END $$;
REVOKE ALL ON FUNCTION public.hg_set_recognition_wallet_default(uuid,text,numeric,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_set_recognition_wallet_default(uuid,text,numeric,timestamptz) TO service_role;

DO $patch$ DECLARE body text;BEGIN
 body:=pg_get_functiondef('public.hg_wallet_reward_report(uuid,text,timestamptz,timestamptz)'::regprocedure);
 IF strpos(body,'''allocation'',''reward_first_fifo''')=0 THEN RAISE EXCEPTION 'Source changed: hg_wallet_reward_report';END IF;
 EXECUTE replace(body,'''allocation'',''reward_first_fifo''', $replacement$'allocation','reward_first_fifo',
  'by_source',coalesce((SELECT jsonb_agg(jsonb_build_object('source',s.source_type,'issued',s.issued,
   'in_circulation',coalesce((SELECT sum(p.remaining) FROM positions p JOIN origins o USING(grant_id) WHERE o.source_type=s.source_type),0)))
   FROM (SELECT source_type,sum(amount) issued FROM origins GROUP BY source_type) s),'[]'::jsonb)$replacement$);
END $patch$;
