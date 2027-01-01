-- Wallet settlement changes the payout method, not the proposal's identity.
-- Keep (profile, month, cash) occupied so Prepare cannot recreate the claim.
DO $patch$ DECLARE body text;BEGIN
 IF md5(pg_get_functiondef('public.hg_approve_team_wallet(uuid,uuid,text,numeric)'::regprocedure)) <> '94883647a45756902402404d73b146ce'
 OR md5(pg_get_functiondef('public.hg_mark_team_cash_paid(uuid,uuid,text)'::regprocedure)) <> '04f062fea0aac1f691c50035c4dfcfe3'
 OR md5(pg_get_functiondef('public.hg_team_reward_queue(text,uuid)'::regprocedure)) <> '87e30df55f4861bb747d822c9d4424aa'
 THEN RAISE EXCEPTION 'Team reward source changed; inspect before migration'; END IF;
 body:=pg_get_functiondef('public.hg_approve_team_wallet(uuid,uuid,text,numeric)'::regprocedure);
 body:=replace(body,'proposal.status=''approved'' AND proposal.category=''wallet_credit'' AND proposal.wallet_grant_id IS NOT NULL',
                    'proposal.status=''approved'' AND proposal.wallet_grant_id IS NOT NULL');
 body:=replace(body,'SET category=''wallet_credit'',status=''approved''','SET status=''approved''');
 EXECUTE body;
 body:=pg_get_functiondef('public.hg_mark_team_cash_paid(uuid,uuid,text)'::regprocedure);
 EXECUTE replace(body,'IF v_p.category = ''wallet_credit'' THEN','IF v_p.wallet_grant_id IS NOT NULL OR v_p.category = ''wallet_credit'' THEN');
 body:=pg_get_functiondef('public.hg_team_reward_queue(text,uuid)'::regprocedure);
 EXECUTE replace(body,'p.status, p.category,','p.status, p.category, p.wallet_grant_id,');
END $patch$;
-- Compatibility for any wallet settlement made between these two releases.
-- The immutable payout receipt remains attached; balances and costs do not move.
UPDATE public.hg_team_reward_proposals SET category='cash'
 WHERE category='wallet_credit' AND wallet_grant_id IS NOT NULL;
