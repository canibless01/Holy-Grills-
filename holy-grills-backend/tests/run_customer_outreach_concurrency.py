"""Real competing staff transactions, only in a disposable local database."""
import concurrent.futures,json,subprocess,uuid
BASE=['docker','exec','-i','hg-wallet-analytics-test'];DB='welcome_parallel_'+uuid.uuid4().hex[:8]
def sql(query,check=True):
    r=subprocess.run(BASE+['psql','-U','postgres','-d',DB,'-At','-v','ON_ERROR_STOP=1'],input=query,text=True,capture_output=True)
    if check and r.returncode:raise RuntimeError(r.stderr)
    return r
subprocess.run(BASE+['createdb','-U','postgres','-T','wallet_rewards_v2',DB],check=True,capture_output=True)
try:
    c,a,b,u,v=[str(uuid.uuid4()) for _ in range(5)]
    sql(f"INSERT INTO campuses(id,name,slug) VALUES('{c}','Welcome concurrency','welcome-{c}');INSERT INTO profiles(id,email,full_name,role,campus_id,is_active,phone) VALUES('{a}','{a}@example.invalid','Manager A','community_manager','{c}',true,'08012345678'),('{b}','{b}@example.invalid','Manager B','community_manager','{c}',true,'08012345678'),('{u}','{u}@example.invalid','Customer','student','{c}',true,'08012345678'),('{v}','{v}@example.invalid','Interrupted','student','{c}',true,'08012345678');")
    def share(actor,target=u):
        request_id=str(uuid.uuid4())
        return sql(f"SELECT hg_customer_outreach('{actor}','{c}','share',jsonb_build_object('user_id','{target}','request_id','{request_id}'),'Hey {{{{first_name}}}}');")
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:results=list(pool.map(share,[a,b]))
    values=[json.loads(r.stdout.strip()) for r in results]
    assert sum('error' not in r for r in values)==1 and sum(r.get('error')=='already_shared' for r in values)==1,values
    assert sql(f"SELECT count(*) FROM hg_internal.customer_outreach_actions WHERE user_id='{u}'").stdout.strip()=='1'
    sql("CREATE FUNCTION hg_internal.interrupt_welcome_action() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'welcome_interrupted';END $$;CREATE TRIGGER interrupt_welcome_action BEFORE INSERT ON hg_internal.customer_outreach_actions FOR EACH ROW EXECUTE FUNCTION hg_internal.interrupt_welcome_action();")
    failed=sql(f"SELECT hg_customer_outreach('{a}','{c}','share',jsonb_build_object('user_id','{v}','request_id',gen_random_uuid()),'Hey');",False)
    assert failed.returncode and 'welcome_interrupted' in failed.stderr
    assert sql(f"SELECT count(*) FROM hg_internal.customer_outreach WHERE user_id='{v}'").stdout.strip()=='0'
    sql('DROP TRIGGER interrupt_welcome_action ON hg_internal.customer_outreach_actions;DROP FUNCTION hg_internal.interrupt_welcome_action();')
    assert 'error' not in json.loads(share(a,v).stdout.strip())
    print(json.dumps({'competing_staff_one_winner':True,'interrupted_receipt_rolled_back':True,'recovery_succeeds':True}))
finally:
    subprocess.run(BASE+['dropdb','-U','postgres',DB],check=True,capture_output=True)
