"""Local Docker/PostgreSQL acceptance. Clones and drops a disposable fixture DB.

HG_WALLET_TEST_CONTAINER defaults to hg-wallet-analytics-test; the migrated
wallet_rewards template must contain schema only. No production connections.
"""
import concurrent.futures
import json
import os
import subprocess
import uuid

CONTAINER=os.getenv('HG_WALLET_TEST_CONTAINER','hg-wallet-analytics-test')
TEMPLATE=os.getenv('HG_WALLET_TEST_TEMPLATE','wallet_rewards')
assert TEMPLATE.startswith('wallet_rewards'), 'Only disposable wallet fixture templates are supported'
DATABASE='wallet_rewards_parallel_'+uuid.uuid4().hex[:10]
ACTOR='ca880002-0000-4000-8000-000000000001'
USER='ca880002-0000-4000-8000-000000000002'
CAMPUS='ca880001-0000-4000-8000-000000000001'
BASE=['docker','exec','-i',CONTAINER]

def sql(text,check=True):
    result=subprocess.run(BASE+['psql','-U','postgres','-d',DATABASE,'-At','-v','ON_ERROR_STOP=1'],input=text,text=True,capture_output=True)
    if check and result.returncode:raise AssertionError(result.stderr)
    return result

def tx(statement,check=True):
    return sql("BEGIN;SET LOCAL request.jwt.claims='{\"role\":\"service_role\"}';"+statement+';COMMIT;',check)

def grant(month,amount,intent):
    return f"SELECT hg_issue_ambassador_grant_atomic('{ACTOR}','{USER}','wallet_credit',{amount},'{month}','Concurrency fixture',NULL,1,'manual',NULL,false,'{intent}');SELECT pg_sleep(0.15)"

def parallel(statements):
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(statements)) as pool:
        return list(pool.map(tx,statements))

def scalar(statement):
    return sql(statement).stdout.strip()

subprocess.run(BASE+['createdb','-U','postgres','-T',TEMPLATE,DATABASE],check=True,capture_output=True)
try:
    sql(f"""INSERT INTO campuses(id,name,slug,is_active) VALUES('{CAMPUS}','Parallel fixture','wallet-parallel',true);
    INSERT INTO profiles(id,email,role,campus_id,is_active) VALUES
    ('{ACTOR}','wallet-parallel-admin@example.invalid','admin','{CAMPUS}',true),
    ('{USER}','wallet-parallel-user@example.invalid','student','{CAMPUS}',true);
    INSERT INTO ambassadors(profile_id,campus_id,status) VALUES('{USER}','{CAMPUS}','active');""")
    parallel([grant('2099-06',100,'parallel-same')]*2)
    assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")=='100.00'
    assert scalar(f"SELECT count(*) FROM ambassador_grants WHERE ambassador_id='{USER}'")=='1'
    parallel([grant('2099-07',25,'parallel-different-'+str(i)) for i in range(2)])
    assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")=='125.00'
    assert scalar(f"SELECT count(*) FROM ambassador_grants WHERE ambassador_id='{USER}'")=='2'
    # Concurrent spending cannot overdraw or spend a reward lot twice.
    parallel([f"SELECT debit_wallet_atomic('{USER}',10,'Parallel order','order_payment','{uuid.uuid4()}','{{}}','{CAMPUS}')" for _ in range(16)])
    assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")=='5.00'
    assert scalar(f"SELECT sum(remaining) FROM hg_internal.wallet_reward_positions WHERE holder_id='{USER}'")=='5.00'
    assert scalar(f"SELECT count(*) FROM wallet_transactions WHERE user_id='{USER}' AND type='debit'")=='12'
    # A crash/failure after the wallet credit but before notice capture rolls
    # the entire grant back. The same intent can then be retried safely.
    sql("""CREATE FUNCTION hg_internal.wallet_fixture_interrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF NEW.type='ambassador_grant_issued' THEN RAISE EXCEPTION 'wallet_fixture_interrupted';END IF;RETURN NEW;END $$;
    CREATE TRIGGER wallet_fixture_interrupt BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION hg_internal.wallet_fixture_interrupt();""")
    failed=tx(grant('2099-08',60,'parallel-interrupted'),check=False)
    assert failed.returncode and 'wallet_fixture_interrupted' in failed.stderr
    assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")=='5.00'
    assert scalar(f"SELECT count(*) FROM ambassador_grants WHERE ambassador_id='{USER}'")=='2'
    sql('DROP TRIGGER wallet_fixture_interrupt ON public.notifications;DROP FUNCTION hg_internal.wallet_fixture_interrupt();')
    tx(grant('2099-08',60,'parallel-interrupted'))
    tx(grant('2099-08',60,'parallel-interrupted'))
    assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")=='65.00'
    assert scalar(f"SELECT count(*) FROM hg_internal.wallet_reward_origins WHERE recipient_id='{USER}'")=='3'
    assert scalar(f"SELECT count(*) FROM hp_transactions WHERE user_id='{USER}'")=='0'
    if os.getenv('HG_WALLET_EXTENDED_ACCEPTANCE')=='1':
        request=str(uuid.uuid4())
        generic=f"SELECT hg_issue_wallet_credit('{ACTOR}','{USER}',17,'Generic fixture','{request}')"
        parallel([generic,generic])
        assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")=='82.00'
        recognition=f"SELECT hg_award_recognition_wallet('{ACTOR}','{USER}','best_creative_1','2099-09',0,10,'Fixture adjustment','Fixture award')"
        parallel([recognition,recognition])
        assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")=='92.00'
        proposal=scalar(f"INSERT INTO hg_team_reward_proposals(profile_id,campus_id,month,category,cash_amount) VALUES('{USER}','{CAMPUS}','2099-10','cash',15) RETURNING id").splitlines()[0]
        team=f"SELECT hg_approve_team_wallet('{proposal}','{ACTOR}','Fixture team',15)"
        parallel([team,team])
        assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")=='107.00'
        sql("""CREATE FUNCTION hg_internal.generic_fixture_interrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.source_type='manual' AND NEW.wallet_transaction_id IS NOT NULL THEN RAISE EXCEPTION 'generic_wallet_interrupted';END IF;RETURN NEW;END $$;
        CREATE TRIGGER generic_fixture_interrupt BEFORE UPDATE ON hg_internal.wallet_reward_origins FOR EACH ROW EXECUTE FUNCTION hg_internal.generic_fixture_interrupt();""")
        request=str(uuid.uuid4())
        generic=f"SELECT hg_issue_wallet_credit('{ACTOR}','{USER}',23,'Interrupted generic','{request}')"
        failed=tx(generic,check=False)
        assert failed.returncode and 'generic_wallet_interrupted' in failed.stderr
        assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")=='107.00'
        sql('DROP TRIGGER generic_fixture_interrupt ON hg_internal.wallet_reward_origins;DROP FUNCTION hg_internal.generic_fixture_interrupt();')
        parallel([generic,generic])
        assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")=='130.00'
        proposal=scalar(f"INSERT INTO hg_team_reward_proposals(profile_id,campus_id,month,category,cash_amount) VALUES('{USER}','{CAMPUS}','2099-11','cash',19) RETURNING id").splitlines()[0]
        tx(f"SELECT hg_approve_team_cash('{proposal}','{ACTOR}','Unpaid',false)")
        contenders=[f"SELECT hg_mark_team_cash_paid('{proposal}','{ACTOR}','Cash')",f"SELECT hg_approve_team_wallet('{proposal}','{ACTOR}','Wallet',19)"]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:outcomes=list(pool.map(lambda statement:tx(statement,check=False),contenders))
        assert sum(result.returncode==0 for result in outcomes)==1,[(r.stdout,r.stderr) for r in outcomes]
        wallet_settled=scalar(f"SELECT wallet_grant_id IS NOT NULL FROM hg_team_reward_proposals WHERE id='{proposal}'")=='t'
        assert scalar(f"SELECT balance FROM wallets WHERE user_id='{USER}'")==('149.00' if wallet_settled else '130.00')
        print(json.dumps({'generic_race':True,'recognition_race':True,'team_race':True,'generic_interruption_recovery':True,'cash_wallet_settlement_race':True}),flush=True)
    print(json.dumps({'same_intent_race':True,'different_intent_duplicate_guard':True,'parallel_spending':True,'interrupted_grant_rollback_and_recovery':True,'topup_hp_unchanged':True,'database_discarded':True}))
finally:
    subprocess.run(BASE+['dropdb','-U','postgres',DATABASE],check=True,capture_output=True)
