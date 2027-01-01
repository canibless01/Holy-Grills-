-- Deferred triggers run at commit after the Auth trigger's elevated context ends.
-- Supabase Auth must not receive access to the private reward ledger. Keep the
-- invariant in a private, fixed-table trigger with only the required read scope.
DO $$ BEGIN
 IF md5(pg_get_functiondef('hg_internal.check_wallet_reward_balance()'::regprocedure))<>'a6cc478de9e4f99867369d8d637da1fe' THEN
  RAISE EXCEPTION 'Wallet invariant source changed; inspect before applying';
 END IF;
END $$;
CREATE OR REPLACE FUNCTION hg_internal.check_wallet_reward_balance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,hg_internal AS $$
BEGIN
 IF TG_TABLE_SCHEMA<>'public' OR TG_TABLE_NAME<>'wallets' THEN
  RAISE EXCEPTION 'wallet_reward_invalid_trigger_context';
 END IF;
 IF (SELECT coalesce(sum(remaining),0) FROM hg_internal.wallet_reward_positions
     WHERE holder_id=NEW.user_id AND remaining>0)
    >coalesce((SELECT balance FROM public.wallets WHERE user_id=NEW.user_id),0)
 THEN RAISE EXCEPTION 'wallet_reward_balance_mismatch'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION hg_internal.check_wallet_reward_balance() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION hg_internal.check_wallet_reward_balance() TO service_role;
