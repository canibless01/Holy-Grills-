-- Refuse to overwrite concurrent changes in shared financial functions.
DO $preflight$ BEGIN
 IF md5(pg_get_functiondef('public.hg_issue_ambassador_grant_atomic(uuid,uuid,text,numeric,text,text,integer,integer,text,uuid,boolean,text)'::regprocedure))<>'8654cb0e91f8602de8cb2ef9d8f56863' THEN RAISE EXCEPTION 'Source changed: hg_issue_ambassador_grant_atomic';END IF;
 IF md5(pg_get_functiondef('public.hg_ambassador_level_package(uuid,text)'::regprocedure))<>'c45c7ad6c42c7b36e43b2224a9987c0a' THEN RAISE EXCEPTION 'Source changed: hg_ambassador_level_package';END IF;
 IF md5(pg_get_functiondef('public.hg_issue_monthly_package(uuid,text,uuid)'::regprocedure))<>'863aaf0e9951cea46d1667d217efe2b8' THEN RAISE EXCEPTION 'Source changed: hg_issue_monthly_package';END IF;
 IF md5(pg_get_functiondef('public.hg_ambassador_reward_summary(uuid,text)'::regprocedure))<>'4d972588504a739e982e5f01ecd1106b' THEN RAISE EXCEPTION 'Source changed: hg_ambassador_reward_summary';END IF;
 IF md5(pg_get_functiondef('hg_internal.capture_ambassador_grant_notice(uuid)'::regprocedure))<>'9d1231626c511e833a63442be11e60d7' THEN RAISE EXCEPTION 'Source changed: capture_ambassador_grant_notice';END IF;
 IF md5(pg_get_functiondef('public.hg_wallet_funding_analytics(uuid,uuid,date,date)'::regprocedure))<>'f28c338be20b727c5765d4703d4ba783' THEN RAISE EXCEPTION 'Source changed: hg_wallet_funding_analytics';END IF;
END $preflight$;
-- Additive: no historical balances, prices or issued rewards are rewritten.
ALTER TABLE public.ambassador_level_packages ADD COLUMN wallet_credit numeric(12,2) NOT NULL DEFAULT 0
 CHECK (wallet_credit >= 0 AND wallet_credit <= 1000000);
ALTER TABLE public.ambassador_grants DROP CONSTRAINT ambassador_grants_reward_category_check;
ALTER TABLE public.ambassador_grants ADD CONSTRAINT ambassador_grants_reward_category_check
 CHECK (reward_category IN ('hp','free_side','meal_discount','wallet_credit'));
ALTER TABLE public.hg_reward_expenditure DROP CONSTRAINT hg_reward_expenditure_category_check;
ALTER TABLE public.hg_reward_expenditure ADD CONSTRAINT hg_reward_expenditure_category_check
 CHECK (category IN ('hp','free_side','meal_discount','cash','wallet_credit'));
ALTER TABLE public.ambassador_grants ADD COLUMN wallet_transaction_id uuid REFERENCES public.wallet_transactions(id);

-- Origins survive deletion of a user/grant; no personal details are copied.
CREATE TABLE hg_internal.wallet_reward_origins (
 grant_id uuid PRIMARY KEY, campus_id uuid REFERENCES public.campuses(id) ON DELETE SET NULL,
 recipient_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 amount numeric(14,2) NOT NULL CHECK(amount > 0), is_test boolean NOT NULL,
 issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hg_internal.wallet_reward_positions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 grant_id uuid NOT NULL REFERENCES hg_internal.wallet_reward_origins(grant_id),
 holder_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 remaining numeric(14,2) NOT NULL CHECK(remaining >= 0),
 UNIQUE(grant_id,holder_id)
);
CREATE INDEX wallet_reward_positions_holder ON hg_internal.wallet_reward_positions(holder_id,grant_id) WHERE remaining > 0;
CREATE TABLE hg_internal.wallet_reward_movements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), transaction_id uuid NOT NULL,
 grant_id uuid NOT NULL REFERENCES hg_internal.wallet_reward_origins(grant_id),
 holder_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 amount numeric(14,2) NOT NULL CHECK(amount <> 0),
 kind text NOT NULL CHECK(kind IN ('issue','spend','transfer_out','transfer_in','refund')),
 source_transaction_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE NULLS NOT DISTINCT(transaction_id,grant_id,source_transaction_id)
);
CREATE INDEX wallet_reward_movement_source ON hg_internal.wallet_reward_movements(source_transaction_id,grant_id) WHERE kind='refund';
CREATE UNIQUE INDEX wallet_reward_transfer_in_once ON hg_internal.wallet_reward_movements(source_transaction_id,grant_id) WHERE kind='transfer_in';
CREATE INDEX wallet_reward_movement_transaction ON hg_internal.wallet_reward_movements(transaction_id);
ALTER TABLE hg_internal.wallet_reward_origins ENABLE ROW LEVEL SECURITY;
ALTER TABLE hg_internal.wallet_reward_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hg_internal.wallet_reward_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hg_internal.wallet_reward_origins,hg_internal.wallet_reward_positions,hg_internal.wallet_reward_movements FROM PUBLIC,anon,authenticated;
GRANT ALL ON hg_internal.wallet_reward_origins,hg_internal.wallet_reward_positions,hg_internal.wallet_reward_movements TO service_role;


CREATE FUNCTION hg_internal.wallet_reward_cost_change(p_grant uuid,p_movement uuid,p_change numeric)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal AS $$
DECLARE origin hg_internal.wallet_reward_origins%rowtype;
BEGIN
 SELECT * INTO origin FROM hg_internal.wallet_reward_origins WHERE grant_id=p_grant;
 IF origin.is_test THEN RETURN; END IF;
 UPDATE public.hg_reward_expenditure SET amount_naira=amount_naira-p_change
  WHERE category='wallet_credit' AND basis='commitment' AND reference_table='ambassador_grants' AND reference_id=p_grant;
 INSERT INTO public.hg_reward_expenditure(campus_id,category,recipient_kind,recipient_id,basis,origin,quantity,unit_cost,amount_naira,month,label,reference_table,reference_id,metadata)
 VALUES(origin.campus_id,'wallet_credit','ambassador',origin.recipient_id,'actual','automatic',sign(p_change),abs(p_change),p_change,
  to_char(now() AT TIME ZONE 'Africa/Lagos','YYYY-MM'),CASE WHEN p_change>0 THEN 'Wallet credit redeemed' ELSE 'Wallet credit restored' END,
  'wallet_reward_movements',p_movement,jsonb_build_object('grant_id',p_grant));
END $$;
REVOKE ALL ON FUNCTION hg_internal.wallet_reward_cost_change(uuid,uuid,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hg_internal.wallet_reward_cost_change(uuid,uuid,numeric) TO service_role;

-- Reward credit is spent first, FIFO. Transfers carry the original source;
-- refunds restore at most the original reward-funded portion, never mint it.
CREATE FUNCTION hg_internal.track_wallet_reward_value() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal AS $$
DECLARE part record; take numeric; left_to_allocate numeric:=NEW.amount;
 debit_id uuid; movement_id uuid; restored numeric; origin hg_internal.wallet_reward_origins%rowtype;
BEGIN
 IF NEW.type='debit' THEN
  FOR part IN SELECT p.* FROM hg_internal.wallet_reward_positions p
   JOIN hg_internal.wallet_reward_origins o USING(grant_id)
   WHERE p.holder_id=NEW.user_id AND p.remaining>0 ORDER BY o.issued_at,p.grant_id FOR UPDATE OF p LOOP
   EXIT WHEN left_to_allocate<=0;
   take:=least(left_to_allocate,part.remaining);
   UPDATE hg_internal.wallet_reward_positions SET remaining=remaining-take WHERE id=part.id;
   INSERT INTO hg_internal.wallet_reward_movements(transaction_id,grant_id,holder_id,amount,kind)
    VALUES(NEW.id,part.grant_id,NEW.user_id,-take,CASE WHEN NEW.reference_type='wallet_transfer' THEN 'transfer_out' ELSE 'spend' END) RETURNING id INTO movement_id;
   IF NEW.reference_type IS DISTINCT FROM 'wallet_transfer' THEN
    PERFORM hg_internal.wallet_reward_cost_change(part.grant_id,movement_id,take);
   END IF;
   left_to_allocate:=left_to_allocate-take;
  END LOOP;
 ELSIF NEW.type IN ('credit','refund') THEN
  IF NEW.reference_type='ambassador_wallet_grant' THEN
   SELECT * INTO origin FROM hg_internal.wallet_reward_origins WHERE grant_id=NEW.reference_id;
   IF NOT FOUND OR origin.recipient_id IS DISTINCT FROM NEW.user_id OR origin.amount<>NEW.amount
     OR EXISTS(SELECT 1 FROM hg_internal.wallet_reward_movements WHERE grant_id=origin.grant_id AND kind='issue')
    THEN RAISE EXCEPTION 'wallet_reward_origin_invalid'; END IF;
   INSERT INTO hg_internal.wallet_reward_positions(grant_id,holder_id,remaining) VALUES(origin.grant_id,NEW.user_id,NEW.amount);
   INSERT INTO hg_internal.wallet_reward_movements(transaction_id,grant_id,holder_id,amount,kind)
    VALUES(NEW.id,origin.grant_id,NEW.user_id,NEW.amount,'issue');
  ELSIF NEW.reference_type='wallet_transfer' THEN
   SELECT t.id INTO debit_id FROM public.wallet_transactions t
    WHERE t.reference_type='wallet_transfer' AND t.reference_id=NEW.reference_id AND t.type='debit'
      AND t.metadata->>'counterparty_id'=NEW.user_id::text;
   IF debit_id IS NULL THEN RAISE EXCEPTION 'wallet_reward_transfer_source_missing'; END IF;
   FOR part IN SELECT * FROM hg_internal.wallet_reward_movements WHERE transaction_id=debit_id AND kind='transfer_out' LOOP
    take:=-part.amount;
    IF take>left_to_allocate THEN RAISE EXCEPTION 'wallet_reward_transfer_amount_invalid';END IF;
    INSERT INTO hg_internal.wallet_reward_positions(grant_id,holder_id,remaining) VALUES(part.grant_id,NEW.user_id,take)
     ON CONFLICT(grant_id,holder_id) DO UPDATE SET remaining=wallet_reward_positions.remaining+excluded.remaining;
    INSERT INTO hg_internal.wallet_reward_movements(transaction_id,grant_id,holder_id,amount,kind,source_transaction_id)
     VALUES(NEW.id,part.grant_id,NEW.user_id,take,'transfer_in',debit_id);
    left_to_allocate:=left_to_allocate-take;
   END LOOP;
  ELSIF (NEW.type='refund' OR NEW.reference_type LIKE '%refund%') AND NEW.reference_type NOT LIKE '%_card' THEN
   FOR part IN SELECT m.* FROM hg_internal.wallet_reward_movements m JOIN public.wallet_transactions t ON t.id=m.transaction_id
    WHERE m.kind='spend' AND t.user_id=NEW.user_id AND t.reference_id=NEW.reference_id
     AND NEW.reference_id IS NOT NULL ORDER BY t.created_at,m.id LOOP
    EXIT WHEN left_to_allocate<=0;
    SELECT coalesce(sum(amount),0) INTO restored FROM hg_internal.wallet_reward_movements
     WHERE source_transaction_id=part.transaction_id AND grant_id=part.grant_id AND kind='refund';
    take:=least(left_to_allocate,greatest(0,-part.amount-restored));
    IF take<=0 THEN CONTINUE; END IF;
    INSERT INTO hg_internal.wallet_reward_positions(grant_id,holder_id,remaining) VALUES(part.grant_id,NEW.user_id,take)
     ON CONFLICT(grant_id,holder_id) DO UPDATE SET remaining=wallet_reward_positions.remaining+excluded.remaining;
    INSERT INTO hg_internal.wallet_reward_movements(transaction_id,grant_id,holder_id,amount,kind,source_transaction_id)
     VALUES(NEW.id,part.grant_id,NEW.user_id,take,'refund',part.transaction_id) RETURNING id INTO movement_id;
    PERFORM hg_internal.wallet_reward_cost_change(part.grant_id,movement_id,-take);
    left_to_allocate:=left_to_allocate-take;
   END LOOP;
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hg_internal.track_wallet_reward_value() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER track_wallet_reward_value AFTER INSERT ON public.wallet_transactions
 FOR EACH ROW EXECUTE FUNCTION hg_internal.track_wallet_reward_value();

-- Checked at commit, after the transaction row allocates a debit. This also
-- catches unsupported direct balance edits without affecting cash-only users.
CREATE FUNCTION hg_internal.check_wallet_reward_balance() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal AS $$
BEGIN
 IF (SELECT coalesce(sum(remaining),0) FROM hg_internal.wallet_reward_positions WHERE holder_id=NEW.user_id AND remaining>0)
    >coalesce((SELECT balance FROM public.wallets WHERE user_id=NEW.user_id),0)
 THEN RAISE EXCEPTION 'wallet_reward_balance_mismatch'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION hg_internal.check_wallet_reward_balance() FROM PUBLIC,anon,authenticated;
CREATE CONSTRAINT TRIGGER check_wallet_reward_balance AFTER INSERT OR UPDATE ON public.wallets
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION hg_internal.check_wallet_reward_balance();

CREATE FUNCTION public.hg_wallet_reward_report(p_campus uuid DEFAULT NULL,p_month text DEFAULT NULL,p_start timestamptz DEFAULT NULL,p_end timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal AS $$
DECLARE result jsonb;
BEGIN
 IF p_month IS NOT NULL AND p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;
 WITH origins AS (SELECT * FROM hg_internal.wallet_reward_origins WHERE NOT is_test AND (p_campus IS NULL OR campus_id=p_campus)),
 moves AS (SELECT m.* FROM hg_internal.wallet_reward_movements m JOIN origins o USING(grant_id)),
 positions AS (SELECT p.* FROM hg_internal.wallet_reward_positions p JOIN origins o USING(grant_id)
  JOIN public.profiles u ON u.id=p.holder_id AND u.role::text<>'super_admin')
 SELECT jsonb_build_object(
  'issued_all_time',coalesce((SELECT sum(amount) FROM origins),0),
  'issued_period',coalesce((SELECT sum(amount) FROM origins WHERE (p_month IS NULL OR to_char(issued_at AT TIME ZONE 'Africa/Lagos','YYYY-MM')=p_month) AND (p_start IS NULL OR issued_at>=p_start) AND (p_end IS NULL OR issued_at<p_end)),0),
  'in_circulation',coalesce((SELECT sum(remaining) FROM positions),0),
  'net_spent',coalesce((SELECT -sum(amount) FROM moves WHERE kind IN ('spend','refund')),0),
  'net_spent_period',coalesce((SELECT -sum(amount) FROM moves WHERE kind IN ('spend','refund') AND (p_start IS NULL OR created_at>=p_start) AND (p_end IS NULL OR created_at<p_end) AND (p_month IS NULL OR to_char(created_at AT TIME ZONE 'Africa/Lagos','YYYY-MM')=p_month)),0),
  'transferred',coalesce((SELECT -sum(amount) FROM moves WHERE kind='transfer_out'),0),
  'holders',(SELECT count(DISTINCT holder_id) FROM positions WHERE remaining>0),
  'as_of',now(),'allocation','reward_first_fifo') INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.hg_wallet_reward_report(uuid,text,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_wallet_reward_report(uuid,text,timestamptz,timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.hg_issue_ambassador_grant_atomic(p_actor_id uuid, p_ambassador_id uuid, p_category text, p_amount numeric, p_month text, p_reason text, p_validity_days integer, p_uses integer, p_source text, p_claim_id uuid, p_override boolean, p_intent text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE actor public.profiles%ROWTYPE; target public.profiles%ROWTYPE;
 grant_row public.ambassador_grants%ROWTYPE; discount public.ambassador_meal_discounts%ROWTYPE;
 hp jsonb; credit jsonb;
 claim_row public.ambassador_milestone_claims%rowtype;
BEGIN
 IF p_category='wallet_credit' THEN p_validity_days:=NULL; END IF;
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'ambassador_forbidden'; END IF;
 SELECT * INTO actor FROM public.profiles WHERE id=p_actor_id AND is_active;
 IF NOT FOUND OR actor.role::text NOT IN ('admin','super_admin') THEN RAISE EXCEPTION 'ambassador_forbidden'; END IF;
 IF p_category='wallet_credit' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('hg-wallet-credit:'||p_ambassador_id::text,0));
 END IF;
 PERFORM 1 FROM public.wallets WHERE user_id=p_ambassador_id FOR UPDATE;
 SELECT * INTO target FROM public.profiles WHERE id=p_ambassador_id AND is_active FOR UPDATE;
 IF NOT FOUND OR (actor.role::text<>'super_admin' AND actor.campus_id IS DISTINCT FROM target.campus_id)
 OR NOT EXISTS(SELECT 1 FROM public.ambassadors WHERE profile_id=p_ambassador_id AND status='active')
 THEN RAISE EXCEPTION 'ambassador_forbidden'; END IF;
 IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount<=0 OR p_amount>1000000
 OR p_category NOT IN ('hp','free_side','meal_discount','wallet_credit') OR p_month !~ '^\d{4}-(0[1-9]|1[0-2])$'
 OR nullif(btrim(p_reason),'') IS NULL OR length(p_reason)>500 OR nullif(p_intent,'') IS NULL
 OR (p_category<>'wallet_credit' AND (p_validity_days IS NULL OR p_validity_days NOT BETWEEN 1 AND 365))
 OR (p_category='wallet_credit' AND (p_uses<>1 OR p_amount<>round(p_amount,2))) OR p_uses IS NULL OR p_uses NOT BETWEEN 1 AND 100
 OR (p_category IN ('hp','free_side') AND p_amount<>trunc(p_amount))
 OR (p_category='free_side' AND p_amount>20) THEN RAISE EXCEPTION 'ambassador_grant_invalid'; END IF;
 SELECT * INTO grant_row FROM public.ambassador_grants WHERE idempotency_key=p_intent;
 IF FOUND THEN
   IF grant_row.ambassador_id<>p_ambassador_id OR grant_row.reward_category<>p_category OR grant_row.amount<>p_amount
   OR grant_row.reason<>p_reason OR grant_row.issued_by<>p_actor_id OR grant_row.month<>p_month
   OR grant_row.validity_days IS DISTINCT FROM p_validity_days OR grant_row.uses_count<>p_uses
   OR grant_row.source IS DISTINCT FROM p_source OR grant_row.milestone_claim_id IS DISTINCT FROM p_claim_id
   OR grant_row.duplicate_override IS DISTINCT FROM p_override THEN RAISE EXCEPTION 'ambassador_intent_conflict'; END IF;
   PERFORM hg_internal.capture_ambassador_grant_notice(grant_row.id); RETURN to_jsonb(grant_row)||jsonb_build_object('idempotent',true);
 END IF;
 IF p_claim_id IS NOT NULL THEN
  SELECT * INTO claim_row FROM public.ambassador_milestone_claims WHERE id=p_claim_id FOR UPDATE;
  IF NOT FOUND OR claim_row.ambassador_id IS DISTINCT FROM p_ambassador_id OR claim_row.period_month IS DISTINCT FROM p_month THEN RAISE EXCEPTION 'ambassador_claim_invalid'; END IF;
  IF claim_row.grant_id IS NOT NULL OR claim_row.status='issued' THEN RAISE EXCEPTION 'ambassador_claim_already_issued'; END IF;
  IF claim_row.status='rejected' THEN RAISE EXCEPTION 'ambassador_claim_rejected'; END IF;
 END IF;
 IF NOT p_override AND EXISTS(SELECT 1 FROM public.ambassador_grants WHERE ambassador_id=p_ambassador_id
   AND month=p_month AND reward_category=p_category AND source=p_source AND NOT duplicate_override) THEN
   RETURN jsonb_build_object('error','duplicate_monthly_grant'); END IF;
 INSERT INTO public.ambassador_grants(ambassador_id,month,reward_category,amount,uses_count,validity_days,
   reason,source,milestone_claim_id,duplicate_override,idempotency_key,issued_by)
 VALUES(p_ambassador_id,p_month,p_category,p_amount,p_uses,p_validity_days,p_reason,p_source,p_claim_id,p_override,p_intent,p_actor_id)
 RETURNING * INTO grant_row;
 IF p_category='hp' THEN
   hp:=public.record_hp_transaction_atomic(p_ambassador_id,p_amount::integer,'earn','active',
      'ambassador_grant','ambassador_grant',grant_row.id,p_actor_id,p_reason,target.campus_id);
   IF hp ? 'error' THEN RAISE EXCEPTION 'ambassador_award_failed'; END IF;
   UPDATE public.ambassador_grants SET hp_transaction_id=(SELECT id FROM public.hp_transactions
     WHERE user_id=p_ambassador_id AND reference_id=grant_row.id AND reference_type='ambassador_grant' LIMIT 1)
     WHERE id=grant_row.id RETURNING * INTO grant_row;
 ELSIF p_category='free_side' THEN
   credit:=public.hg_grant_free_sides_atomic(p_actor_id,p_ambassador_id,grant_row.id,p_amount::integer,p_validity_days,p_reason);
   IF credit ? 'error' OR credit->>'credit_id' IS NULL THEN RAISE EXCEPTION 'ambassador_award_failed'; END IF;
   UPDATE public.ambassador_grants SET free_side_grant_id=(credit->>'credit_id')::uuid,
     expires_at=(credit->>'expires_at')::timestamptz WHERE id=grant_row.id RETURNING * INTO grant_row;
 ELSIF p_category='wallet_credit' THEN
   INSERT INTO hg_internal.wallet_reward_origins(grant_id,campus_id,recipient_id,amount,is_test)
    VALUES(grant_row.id,target.campus_id,target.id,p_amount,target.role::text='super_admin');
   IF target.role::text<>'super_admin' THEN
    INSERT INTO public.hg_reward_expenditure(campus_id,category,recipient_kind,recipient_id,basis,origin,quantity,unit_cost,amount_naira,month,label,reference_table,reference_id,actor_id)
     VALUES(target.campus_id,'wallet_credit','ambassador',target.id,'commitment',CASE WHEN p_source IN ('manual','recognition') THEN 'manual' ELSE 'automatic' END,1,p_amount,p_amount,p_month,'Wallet credit outstanding','ambassador_grants',grant_row.id,p_actor_id);
   END IF;
   credit:=public.credit_wallet_atomic(p_user_id=>target.id,p_amount=>p_amount,p_reason=>p_reason,
    p_reference_type=>'ambassador_wallet_grant',p_reference_id=>grant_row.id,p_provider=>'internal',
    p_provider_reference=>'ambassador-wallet:'||grant_row.id,p_metadata=>jsonb_build_object('grant_id',grant_row.id,'reward_source',p_source),p_campus_id=>target.campus_id);
   IF credit ? 'error' OR credit->>'transaction_id' IS NULL THEN RAISE EXCEPTION 'ambassador_award_failed'; END IF;
   UPDATE public.wallet_transactions SET issued_by_admin_id=p_actor_id WHERE id=(credit->>'transaction_id')::uuid;
   UPDATE public.ambassador_grants SET wallet_transaction_id=(credit->>'transaction_id')::uuid,expires_at=NULL
    WHERE id=grant_row.id RETURNING * INTO grant_row;
 ELSE
   discount:=public.hg_grant_ambassador_meal_discount(p_actor_id,p_ambassador_id,p_amount,p_uses,p_validity_days,grant_row.id,p_reason);
   SELECT * INTO grant_row FROM public.ambassador_grants WHERE id=grant_row.id;
 END IF;
 IF p_claim_id IS NOT NULL THEN
   UPDATE public.ambassador_milestone_claims SET status='issued',grant_id=grant_row.id,
     decided_by=p_actor_id,decided_at=now() WHERE id=p_claim_id AND ambassador_id=p_ambassador_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'ambassador_claim_invalid'; END IF;
 END IF;
 PERFORM hg_internal.capture_ambassador_grant_notice(grant_row.id); RETURN to_jsonb(grant_row)||jsonb_build_object('idempotent',false);
END; $function$
;

CREATE OR REPLACE FUNCTION public.hg_ambassador_level_package(p_ambassador uuid, p_level text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_campus uuid; v_row public.ambassador_level_packages%ROWTYPE;
BEGIN
  SELECT campus_id INTO v_campus FROM public.ambassadors WHERE profile_id = p_ambassador;
  SELECT * INTO v_row FROM public.ambassador_level_packages p
   WHERE p.level = p_level AND p.is_active AND (p.campus_id = v_campus OR p.campus_id IS NULL)
   ORDER BY (p.campus_id IS NOT NULL) DESC LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'level', p_level, 'wallet_credit',0,'hp_amount', 0, 'free_sides', 0, 'meal_discount', 0, 'validity_days', 60);
  END IF;
  RETURN jsonb_build_object('found', true, 'level', v_row.level, 'campus_id', v_row.campus_id,
                            'wallet_credit',v_row.wallet_credit,'hp_amount', v_row.hp_amount, 'free_sides', v_row.free_sides,
                            'meal_discount', v_row.meal_discount, 'validity_days', v_row.validity_days);
END
$function$
;

CREATE OR REPLACE FUNCTION public.hg_issue_monthly_package(p_ambassador uuid, p_month text, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_review public.ambassador_monthly_reviews%ROWTYPE; v_package jsonb; v_videos jsonb;
    v_issued jsonb := '[]'::jsonb; v_skipped jsonb := '[]'::jsonb; v_result jsonb;
    v_cat text; v_amount numeric; v_uses integer; v_days integer; v_label text;
BEGIN
    IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;
    SELECT * INTO v_review FROM public.ambassador_monthly_reviews WHERE ambassador_id = p_ambassador AND month = p_month;
    IF NOT FOUND THEN RAISE EXCEPTION 'review_not_found'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.ambassadors WHERE profile_id = p_ambassador AND status = 'active') THEN
        RETURN jsonb_build_object('issued', '[]'::jsonb, 'skipped', '[]'::jsonb, 'reason', 'not_active');
    END IF;

    v_package := public.hg_ambassador_level_package(p_ambassador, coalesce(v_review.level, 'none'));
    IF coalesce(v_review.level, 'none') = 'none' THEN
        v_skipped := v_skipped || jsonb_build_object('source', 'monthly_review', 'reason', 'level_none');
    ELSIF NOT (v_package->>'found')::boolean THEN
        v_skipped := v_skipped || jsonb_build_object('source', 'monthly_review', 'reason', 'no_package_configured');
    ELSE
        v_days := coalesce((v_package->>'validity_days')::integer, 60);
        FOR v_cat, v_amount, v_uses, v_label IN
            SELECT * FROM (VALUES
                ('wallet_credit',coalesce((v_package->>'wallet_credit')::numeric,0),1,'Monthly package — wallet credit'),
                ('hp',            (v_package->>'hp_amount')::numeric,     1, 'Monthly package — HP'),
                ('free_side',     (v_package->>'free_sides')::numeric,    1, 'Monthly package — free sides'),
                ('meal_discount', (v_package->>'meal_discount')::numeric, 1, 'Monthly package — meal discount')
            ) AS t(cat, amount, uses, label)
        LOOP
            IF v_cat='wallet_credit' AND EXISTS(SELECT 1 FROM public.ambassador_grants
                WHERE ambassador_id=p_ambassador AND month=p_month AND source='monthly_review') THEN
                v_skipped:=v_skipped||jsonb_build_object('category',v_cat,'reason','package_already_started');
                CONTINUE;
            END IF;
            IF coalesce(v_amount, 0) <= 0 THEN CONTINUE; END IF;
            IF EXISTS (SELECT 1 FROM public.ambassador_grants
                        WHERE ambassador_id = p_ambassador AND month = p_month AND reward_category = v_cat
                          AND source = 'monthly_review' AND duplicate_override = false) THEN
                v_skipped := v_skipped || jsonb_build_object('source', 'monthly_review', 'category', v_cat, 'reason', 'already_issued');
                CONTINUE;
            END IF;
            v_result := public.hg_issue_ambassador_grant_atomic(
                p_actor, p_ambassador, v_cat, v_amount, p_month, v_label, v_days, v_uses, 'monthly_review', NULL, false,
                public.hg_auto_grant_key(p_ambassador, p_month, v_cat, 'monthly_review'));
            IF v_result ? 'error' THEN
                v_skipped := v_skipped || jsonb_build_object('source', 'monthly_review', 'category', v_cat, 'reason', v_result->>'error');
            ELSE
                v_issued := v_issued || jsonb_build_object('source', 'monthly_review', 'category', v_cat, 'amount', v_amount, 'grant_id', v_result->>'id');
            END IF;
        END LOOP;
    END IF;

    v_videos := public.hg_ambassador_video_reward(p_ambassador, p_month);
    IF coalesce((v_videos->>'hp')::numeric, 0) > 0 THEN
        IF EXISTS (SELECT 1 FROM public.ambassador_grants
                    WHERE ambassador_id = p_ambassador AND month = p_month AND reward_category = 'hp'
                      AND source = 'video_milestone' AND duplicate_override = false) THEN
            v_skipped := v_skipped || jsonb_build_object('source', 'video_milestone', 'reason', 'already_issued');
        ELSE
            v_result := public.hg_issue_ambassador_grant_atomic(
                p_actor, p_ambassador, 'hp', (v_videos->>'hp')::numeric, p_month,
                format('Video milestone — %s video(s)', coalesce(v_videos->>'videos', '0')),
                60, 1, 'video_milestone', NULL, false,
                public.hg_auto_grant_key(p_ambassador, p_month, 'hp', 'video_milestone'));
            IF v_result ? 'error' THEN
                v_skipped := v_skipped || jsonb_build_object('source', 'video_milestone', 'reason', v_result->>'error');
            ELSE
                v_issued := v_issued || jsonb_build_object('source', 'video_milestone', 'category', 'hp',
                    'amount', (v_videos->>'hp')::numeric, 'grant_id', v_result->>'id');
            END IF;
        END IF;
    ELSE
        v_skipped := v_skipped || jsonb_build_object('source', 'video_milestone', 'reason', 'no_videos');
    END IF;

    RETURN jsonb_build_object('ambassador_id', p_ambassador, 'month', p_month, 'level', coalesce(v_review.level, 'none'),
        'issued', v_issued, 'skipped', v_skipped, 'issued_count', jsonb_array_length(v_issued));
END
$function$
;

CREATE OR REPLACE FUNCTION public.hg_ambassador_reward_summary(p_ambassador uuid, p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_review public.ambassador_monthly_reviews%ROWTYPE; v_package jsonb; v_rate numeric; v_side_basis jsonb;
  v_side_cost numeric; v_hp_cost numeric; v_meal_cost numeric; v_total numeric; v_campus uuid;
BEGIN
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;
  SELECT * INTO v_review FROM public.ambassador_monthly_reviews WHERE ambassador_id = p_ambassador AND month = p_month;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'review_not_found'); END IF;
  SELECT campus_id INTO v_campus FROM public.ambassadors WHERE profile_id = p_ambassador;

  v_package    := public.hg_ambassador_level_package(p_ambassador, coalesce(v_review.level, 'none'));
  v_rate       := public.hg_hp_naira_rate();
  v_side_basis := public.hg_free_side_cost_basis(v_campus);
  v_hp_cost    := round((v_package->>'hp_amount')::numeric * v_rate, 2);
  v_side_cost  := round((v_package->>'free_sides')::numeric * (v_side_basis->>'average_cost')::numeric, 2);
  v_meal_cost  := (v_package->>'meal_discount')::numeric;
  v_total      := round(v_hp_cost + v_side_cost + v_meal_cost + coalesce((v_package->>'wallet_credit')::numeric,0), 2);

  RETURN jsonb_build_object(
    'ambassador_id', p_ambassador, 'month', p_month, 'score', v_review.score,
    'level', coalesce(v_review.level, 'none'), 'level_source', v_review.level_source,
    'level_by', v_review.level_by, 'level_note', v_review.level_note, 'package', v_package,
    'performance', jsonb_build_object('hp', (v_package->>'hp_amount')::integer, 'free_sides', (v_package->>'free_sides')::integer,
       'wallet_credit',coalesce((v_package->>'wallet_credit')::numeric,0), 'meal_discount', (v_package->>'meal_discount')::numeric, 'validity_days', (v_package->>'validity_days')::integer),
    'cost', jsonb_build_object('hp_rate_naira', v_rate, 'hp_cost_naira', v_hp_cost,
       'free_side_average', (v_side_basis->>'average_cost')::numeric, 'free_side_cost_naira', v_side_cost,
       'wallet_credit_naira',coalesce((v_package->>'wallet_credit')::numeric,0),'meal_cost_naira', v_meal_cost, 'total_commitment_naira', v_total,
       'uncosted_free_sides', (v_side_basis->>'uncosted_items')::integer, 'costed_free_sides', (v_side_basis->>'costed_items')::integer),
    'note', CASE
       WHEN coalesce(v_review.level,'none') = 'none'
         THEN 'Score below the Starter threshold, so no standard package applies. A manual grant is still allowed.'
       WHEN NOT (v_package->>'found')::boolean
         THEN 'No package is configured for this grade. Nothing will be populated until one is.'
       ELSE NULL END);
END
$function$
;

CREATE OR REPLACE FUNCTION hg_internal.capture_ambassador_grant_notice(p_grant uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE reward public.ambassador_grants%rowtype; target public.profiles%rowtype;
 prefs public.notification_preferences%rowtype; channel_name text; notice_id uuid;
BEGIN
 IF coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','')<>'service_role' THEN RAISE EXCEPTION 'ambassador_forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO reward FROM public.ambassador_grants WHERE id=p_grant;
 IF NOT FOUND OR reward.status<>'issued' THEN RETURN; END IF;
 SELECT * INTO target FROM public.profiles WHERE id=reward.ambassador_id AND is_active;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO prefs FROM public.notification_preferences WHERE user_id=target.id;
 IF prefs.hp_updates IS FALSE THEN RETURN; END IF;
 FOREACH channel_name IN ARRAY ARRAY['in_app','push'] LOOP
  IF channel_name='push' AND (target.push_enabled IS FALSE OR prefs.push_enabled IS FALSE) THEN CONTINUE; END IF;
  -- Adopt historical random-ID notices; never resend them on a grant retry.
  IF EXISTS(SELECT 1 FROM public.notifications WHERE user_id=target.id AND type='ambassador_grant_issued'
    AND reference_id=reward.id AND channel=channel_name) THEN CONTINUE; END IF;
  -- Same UUIDv5 identity as notification_service.send_notification.
  notice_id:=extensions.uuid_generate_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8',
    'holy-grills:request-notification:'||target.id||':ambassador_grant_issued:ambassador_grant:'||reward.id||':'||channel_name);
  INSERT INTO public.notifications(id,user_id,type,title,body,channel,action_url,campus_id,reference_id,metadata)
  VALUES(notice_id,target.id,'ambassador_grant_issued','Ambassador reward approved',
    'Your '||replace(reward.reward_category,'_',' ')||' reward for '||reward.month||' has been issued.',channel_name,
    CASE WHEN reward.reward_category='wallet_credit' THEN '/wallet' ELSE '/rewards' END,target.campus_id,reward.id,jsonb_build_object('_dispatch_version',1,'reference_type','ambassador_grant','reference_id',reward.id))
  ON CONFLICT(id) DO NOTHING;
 END LOOP;
END $function$
;

CREATE OR REPLACE FUNCTION public.hg_wallet_funding_analytics(p_actor uuid, p_campus uuid DEFAULT NULL::uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE actor public.profiles%rowtype;scope uuid;result jsonb;
 as_of timestamptz:=now();today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
 first_day date;last_day date;range_start timestamptz;range_end timestamptz;forecast_end timestamptz;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND OR actor.role::text NOT IN('admin','super_admin') THEN RAISE EXCEPTION 'wallet_analytics_forbidden' USING ERRCODE='42501'; END IF;
 IF actor.role::text='admin' THEN
  IF actor.campus_id IS NULL OR (p_campus IS NOT NULL AND p_campus IS DISTINCT FROM actor.campus_id) THEN RAISE EXCEPTION 'wallet_analytics_forbidden' USING ERRCODE='42501'; END IF;
  scope:=actor.campus_id;
 ELSE scope:=p_campus; END IF;
 IF scope IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.campuses WHERE id=scope) THEN RAISE EXCEPTION 'wallet_analytics_campus_invalid'; END IF;
 first_day:=coalesce(p_from,today-29);last_day:=coalesce(p_to,today);
 IF last_day<first_day OR last_day-first_day>365 THEN RAISE EXCEPTION 'wallet_analytics_date_invalid'; END IF;
 range_start:=first_day::timestamp AT TIME ZONE 'Africa/Lagos';range_end:=(last_day+1)::timestamp AT TIME ZONE 'Africa/Lagos';
 forecast_end:=(today+90)::timestamp AT TIME ZONE 'Africa/Lagos';
 WITH customers AS MATERIALIZED (
  -- Exclude current super-admin accounts from every metric, not just balances.
  SELECT id,campus_id,is_active FROM public.profiles WHERE role::text<>'super_admin'
 ), balances AS (
  SELECT w.balance,w.currency,c.is_active,
   w.currency='NGN' AND w.balance>=0 AND w.balance::text NOT IN('NaN','Infinity','-Infinity') AS valid
  FROM public.wallets w JOIN customers c ON c.id=w.user_id WHERE scope IS NULL OR c.campus_id=scope
 ), plans AS MATERIALIZED (
  SELECT f.id,f.user_id,f.amount_kobo,f.interval_days,f.stop_after,f.end_at,f.state,f.successful_payments,
   f.total_credited_kobo,f.next_due_at,
   c.is_active AND c.campus_id IS NOT DISTINCT FROM f.campus_id AS owner_eligible,
   nullif(btrim(f.card_authorization->>'authorization_code'),'') IS NOT NULL AS card_present,
   EXISTS(SELECT 1 FROM hg_internal.wallet_funding_attempts a WHERE a.plan_id=f.id AND a.state IN('setup','handed_off')) AS awaiting_payment
  FROM hg_internal.wallet_funding_plans f JOIN customers c ON c.id=f.user_id WHERE scope IS NULL OR f.campus_id=scope
 ), eligible AS MATERIALIZED (
  SELECT * FROM plans WHERE state='active' AND owner_eligible AND card_present AND NOT awaiting_payment
   AND next_due_at IS NOT NULL AND interval_days BETWEEN 1 AND 365
   AND (end_at IS NULL OR end_at>as_of) AND (stop_after IS NULL OR successful_payments<stop_after)
 ), forecast_events AS MATERIALIZED (
  -- At most one overdue contribution now; never count a missed-window burst.
  SELECT e.amount_kobo,due.at FROM eligible e
  CROSS JOIN LATERAL generate_series(0,least(89,coalesce(e.stop_after-e.successful_payments-1,89))) cycle(n)
  CROSS JOIN LATERAL (SELECT greatest(e.next_due_at,as_of)+make_interval(days=>cycle.n*e.interval_days) AS at) due
  WHERE due.at<forecast_end AND (e.end_at IS NULL OR due.at<e.end_at)
 ), transactions AS MATERIALIZED (
  SELECT t.id,t.type,t.amount,t.reference_type,t.created_at,
   t.type='credit' AND t.provider='paystack' AND t.reference_type IN('topup','bank_transfer') AS is_funding,
   EXISTS(SELECT 1 FROM hg_internal.wallet_funding_attempts a WHERE a.transaction_id=t.id AND a.state='succeeded') AS is_auto,
   (t.type='refund' OR (t.type='credit' AND t.reference_type IN('refund','event_ticket_refund'))) AS is_refund
  FROM public.wallet_transactions t JOIN customers c ON c.id=t.user_id
  WHERE t.created_at>=range_start AND t.created_at<range_end AND (scope IS NULL OR t.campus_id=scope)
   AND t.amount>0 AND t.amount::text NOT IN('NaN','Infinity','-Infinity')
 ), transfers AS MATERIALIZED (
  SELECT t.amount_kobo,t.created_at FROM hg_internal.wallet_transfers t
  JOIN customers sender ON sender.id=t.sender_id JOIN customers recipient ON recipient.id=t.recipient_id
  WHERE t.created_at>=range_start AND t.created_at<range_end AND (scope IS NULL OR t.campus_id=scope)
 ), current_attempts AS (
  SELECT a.state,a.updated_at,f.state AS plan_state,f.amount_kobo
  FROM hg_internal.wallet_funding_attempts a JOIN plans f ON f.id=a.plan_id
 ), history_daily AS (
  SELECT (created_at AT TIME ZONE 'Africa/Lagos')::date AS day,
   coalesce(sum(amount) FILTER(WHERE is_funding AND NOT is_auto),0) AS manual_funding,
   coalesce(sum(amount) FILTER(WHERE is_funding AND is_auto),0) AS automatic_funding,
   coalesce(sum(amount) FILTER(WHERE is_refund),0) AS refunds,
   coalesce(sum(amount) FILTER(WHERE type='debit' AND reference_type IS DISTINCT FROM 'wallet_transfer'),0) AS wallet_debits
  FROM transactions GROUP BY 1
 ), forecast_daily AS (
  SELECT (at AT TIME ZONE 'Africa/Lagos')::date AS day,sum(amount_kobo)::numeric/100 AS amount,count(*) AS contributions
  FROM forecast_events GROUP BY 1
 )
 SELECT jsonb_build_object('as_of',as_of,'timezone','Africa/Lagos','currency','NGN','campus_id',scope,'excluded_roles',jsonb_build_array('super_admin'),
  'period',jsonb_build_object('from_date',first_day,'to_date',last_day),
  'balances',(SELECT jsonb_build_object(
   'outstanding',coalesce(sum(balance) FILTER(WHERE valid),0),
   'wallet_accounts',count(*) FILTER(WHERE valid),'funded_accounts',count(*) FILTER(WHERE valid AND balance>0),
   'inactive_balance',coalesce(sum(balance) FILTER(WHERE valid AND NOT is_active),0),
   'average_funded_balance',coalesce(avg(balance) FILTER(WHERE valid AND balance>0),0),
   'balance_issues',count(*) FILTER(WHERE NOT valid OR valid IS NULL)) FROM balances),
  'activity',(SELECT jsonb_build_object(
   'funding_received',coalesce(sum(amount) FILTER(WHERE is_funding),0),
   'automatic_received',coalesce(sum(amount) FILTER(WHERE is_funding AND is_auto),0),
   'automatic_contributions',count(*) FILTER(WHERE is_funding AND is_auto),
   'manual_funding_received',coalesce(sum(amount) FILTER(WHERE is_funding AND NOT is_auto),0),
   'refunds_credited',coalesce(sum(amount) FILTER(WHERE is_refund),0),
   'other_credits',coalesce(sum(amount) FILTER(WHERE type='credit' AND NOT coalesce(is_funding,false) AND NOT coalesce(is_refund,false) AND reference_type IS DISTINCT FROM 'wallet_transfer'),0),
   'wallet_debits',coalesce(sum(amount) FILTER(WHERE type='debit' AND reference_type IS DISTINCT FROM 'wallet_transfer'),0),
   'adjustments',count(*) FILTER(WHERE type='adjustment')) FROM transactions),
  'transfers',(SELECT jsonb_build_object('count',count(*),'volume',coalesce(sum(amount_kobo),0)::numeric/100) FROM transfers),
  'reward_credit',public.hg_wallet_reward_report(scope,NULL,range_start,range_end),
  'automatic_funding',(SELECT jsonb_build_object('owners',count(DISTINCT user_id),'plans',count(*),
   'states',jsonb_build_object('active',count(*) FILTER(WHERE state='active'),'draft',count(*) FILTER(WHERE state='draft'),
    'attention',count(*) FILTER(WHERE state='attention'),'stopped',count(*) FILTER(WHERE state='stopped'),'completed',count(*) FILTER(WHERE state='completed')),
   'lifetime_credited',coalesce(sum(total_credited_kobo),0)::numeric/100,'lifetime_contributions',coalesce(sum(successful_payments),0)) FROM plans),
  'payment_health',(SELECT jsonb_build_object('awaiting_first_payment',count(*) FILTER(WHERE state='setup' AND plan_state='draft'),
   'awaiting_confirmation',count(*) FILTER(WHERE state='handed_off'),
   'unconfirmed_amount',coalesce(sum(amount_kobo) FILTER(WHERE state='handed_off'),0)::numeric/100,
   'failed_in_period',count(*) FILTER(WHERE state='failed' AND updated_at>=range_start AND updated_at<range_end)) FROM current_attempts),
  'projection',jsonb_build_object('eligible_plans',(SELECT count(*) FROM eligible),
   'excluded_active_plans',(SELECT count(*) FROM plans WHERE state='active')-(SELECT count(*) FROM eligible),
   'overdue_plans',(SELECT count(*) FROM eligible WHERE next_due_at<as_of),
   'horizons',(SELECT jsonb_agg(jsonb_build_object('days',h.days,'through_date',today+h.days-1,
      'amount',coalesce((SELECT sum(amount_kobo)::numeric/100 FROM forecast_events WHERE at<(today+h.days)::timestamp AT TIME ZONE 'Africa/Lagos'),0),
      'contributions',(SELECT count(*) FROM forecast_events WHERE at<(today+h.days)::timestamp AT TIME ZONE 'Africa/Lagos')) ORDER BY h.days)
     FROM (VALUES(7),(30),(90)) h(days)),
   'daily',(SELECT jsonb_agg(jsonb_build_object('date',today+d.n,'amount',coalesce(f.amount,0),'contributions',coalesce(f.contributions,0)) ORDER BY d.n)
     FROM generate_series(0,29) d(n) LEFT JOIN forecast_daily f ON f.day=today+d.n)),
  'daily_history',(SELECT jsonb_agg(jsonb_build_object('date',first_day+d.n,
    'manual_funding',coalesce(h.manual_funding,0),'automatic_funding',coalesce(h.automatic_funding,0),
    'refunds',coalesce(h.refunds,0),'wallet_debits',coalesce(h.wallet_debits,0)) ORDER BY d.n)
   FROM generate_series(0,last_day-first_day) d(n) LEFT JOIN history_daily h ON h.day=first_day+d.n)
 ) INTO result;
 RETURN result;
END $function$
;

-- Full-value credits cannot be voided by merely hiding their grant row.
ALTER TABLE public.ambassador_grants ADD CONSTRAINT ambassador_wallet_grant_status
 CHECK (reward_category<>'wallet_credit' OR status='issued');

CREATE FUNCTION public.hg_set_ambassador_level_package(p_actor uuid,p_campus uuid,p_level text,p_values jsonb,p_expected timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE actor public.profiles%rowtype; existing public.ambassador_level_packages%rowtype;
 hp integer;sides integer;meal numeric;wallet numeric;days integer;enabled boolean;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND OR actor.role::text NOT IN ('admin','super_admin') OR
  (actor.role::text<>'super_admin' AND (p_campus IS NULL OR p_campus IS DISTINCT FROM actor.campus_id))
 THEN RAISE EXCEPTION 'ambassador_forbidden' USING ERRCODE='42501'; END IF;
 IF p_campus IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.campuses WHERE id=p_campus AND is_active)
  THEN RAISE EXCEPTION 'ambassador_package_invalid'; END IF;
 IF p_level IS NULL OR p_level NOT IN ('none','starter','active','strong_impact','exceptional') OR jsonb_typeof(p_values) IS DISTINCT FROM 'object'
  OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_values) k WHERE k NOT IN ('hp_amount','free_sides','meal_discount','wallet_credit','validity_days','is_active'))
  OR jsonb_typeof(p_values->'hp_amount') IS DISTINCT FROM 'number' OR jsonb_typeof(p_values->'free_sides') IS DISTINCT FROM 'number'
  OR jsonb_typeof(p_values->'meal_discount') IS DISTINCT FROM 'number' OR jsonb_typeof(p_values->'wallet_credit') IS DISTINCT FROM 'number'
  OR jsonb_typeof(p_values->'validity_days') IS DISTINCT FROM 'number' OR jsonb_typeof(p_values->'is_active') IS DISTINCT FROM 'boolean'
  THEN RAISE EXCEPTION 'ambassador_package_invalid'; END IF;
 IF (p_values->>'hp_amount')::numeric<>trunc((p_values->>'hp_amount')::numeric)
  OR (p_values->>'free_sides')::numeric<>trunc((p_values->>'free_sides')::numeric)
  OR (p_values->>'validity_days')::numeric<>trunc((p_values->>'validity_days')::numeric)
  THEN RAISE EXCEPTION 'ambassador_package_invalid'; END IF;
 hp:=(p_values->>'hp_amount')::integer;sides:=(p_values->>'free_sides')::integer;
 meal:=(p_values->>'meal_discount')::numeric;wallet:=(p_values->>'wallet_credit')::numeric;
 days:=(p_values->>'validity_days')::integer;enabled:=(p_values->>'is_active')::boolean;
 IF hp NOT BETWEEN 0 AND 1000000 OR sides NOT BETWEEN 0 AND 20 OR days NOT BETWEEN 1 AND 365
  OR meal NOT BETWEEN 0 AND 1000000 OR wallet NOT BETWEEN 0 AND 1000000 OR meal<>round(meal,2) OR wallet<>round(wallet,2)
  OR (p_level='none' AND hp+sides+meal+wallet<>0) THEN RAISE EXCEPTION 'ambassador_package_invalid'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('hg-ambassador-package:'||coalesce(p_campus::text,'global')||':'||p_level,0));
 SELECT * INTO existing FROM public.ambassador_level_packages WHERE campus_id IS NOT DISTINCT FROM p_campus AND level=p_level FOR UPDATE;
 IF FOUND THEN
  IF p_expected IS DISTINCT FROM existing.updated_at THEN
   IF existing.hp_amount=hp AND existing.free_sides=sides AND existing.meal_discount=meal AND existing.wallet_credit=wallet
    AND existing.validity_days=days AND existing.is_active=enabled THEN RETURN to_jsonb(existing)||'{"replayed":true}'::jsonb; END IF;
   RAISE EXCEPTION 'ambassador_package_changed';
  END IF;
  UPDATE public.ambassador_level_packages SET hp_amount=hp,free_sides=sides,meal_discount=meal,wallet_credit=wallet,
   validity_days=days,is_active=enabled,updated_at=clock_timestamp() WHERE id=existing.id RETURNING * INTO existing;
 ELSE
  IF p_expected IS NOT NULL THEN RAISE EXCEPTION 'ambassador_package_changed'; END IF;
  INSERT INTO public.ambassador_level_packages(campus_id,level,hp_amount,free_sides,meal_discount,wallet_credit,validity_days,is_active,created_by)
   VALUES(p_campus,p_level,hp,sides,meal,wallet,days,enabled,p_actor) RETURNING * INTO existing;
 END IF;
 INSERT INTO public.admin_audit_logs(actor_id,actor_role,action,entity_type,entity_id,campus_id,after_value)
 VALUES(actor.id,actor.role::text,'ambassador_package_changed','ambassador_level_packages',existing.id::text,p_campus,to_jsonb(existing));
 RETURN to_jsonb(existing);
END $$;
REVOKE ALL ON FUNCTION public.hg_set_ambassador_level_package(uuid,uuid,text,jsonb,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_set_ambassador_level_package(uuid,uuid,text,jsonb,timestamptz) TO service_role;

CREATE FUNCTION public.hg_ambassador_my_perks(p_user uuid,p_month text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal AS $$
DECLARE result jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.ambassadors a JOIN public.profiles p ON p.id=a.profile_id
  WHERE a.profile_id=p_user AND a.status='active' AND p.is_active) THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('level',coalesce((SELECT level FROM public.ambassador_monthly_reviews WHERE ambassador_id=p_user AND month=p_month),'none'),
  'packages',(SELECT jsonb_agg(public.hg_ambassador_level_package(p_user,grade)) FROM unnest(ARRAY['starter','active','strong_impact','exceptional']) grade),
  'wallet_credit_held',coalesce((SELECT sum(remaining) FROM hg_internal.wallet_reward_positions WHERE holder_id=p_user),0),
  'wallet_credit_issued',coalesce((SELECT sum(amount) FROM hg_internal.wallet_reward_origins WHERE recipient_id=p_user),0)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.hg_ambassador_my_perks(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_my_perks(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.hg_issue_ambassador_grant_atomic(uuid,uuid,text,numeric,text,text,integer,integer,text,uuid,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_issue_ambassador_grant_atomic(uuid,uuid,text,numeric,text,text,integer,integer,text,uuid,boolean,text) TO service_role;

REVOKE ALL ON FUNCTION public.hg_ambassador_level_package(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_level_package(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION public.hg_issue_monthly_package(uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_issue_monthly_package(uuid,text,uuid) TO service_role;

REVOKE ALL ON FUNCTION public.hg_ambassador_reward_summary(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_reward_summary(uuid,text) TO service_role;

REVOKE ALL ON FUNCTION hg_internal.capture_ambassador_grant_notice(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hg_internal.capture_ambassador_grant_notice(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.hg_wallet_funding_analytics(uuid,uuid,date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_wallet_funding_analytics(uuid,uuid,date,date) TO service_role;
