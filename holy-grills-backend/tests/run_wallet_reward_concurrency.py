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

subprocess.run(BASE+['createdb','-U','postgres','-T','wallet_rewards',DATABASE],check=True,capture_output=True)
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
    print(json.dumps({'same_intent_race':True,'different_intent_duplicate_guard':True,'parallel_spending':True,'interrupted_grant_rollback_and_recovery':True,'topup_hp_unchanged':True,'database_discarded':True}))
finally:
    subprocess.run(BASE+['dropdb','-U','postgres',DATABASE],check=True,capture_output=True)
