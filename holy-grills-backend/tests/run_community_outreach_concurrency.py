import subprocess,uuid,concurrent.futures,json
base=['docker','exec','-i','hg-wallet-analytics-test'];name='outreach_parallel_'+uuid.uuid4().hex[:8]
def sql(query,check=True):
 r=subprocess.run(base+['psql','-U','postgres','-d',name,'-At','-v','ON_ERROR_STOP=1'],input=query,text=True,capture_output=True)
 if check and r.returncode:raise RuntimeError(r.stderr)
 return r
actor='df770002-0000-4000-8000-000000000001';campus='df770001-0000-4000-8000-000000000001'
def tx(kind):return sql("BEGIN;SET LOCAL request.jwt.claims='{\"role\":\"service_role\"}';SELECT hg_capture_community_staff_notice('"+actor+"','"+campus+"','"+kind+"','Fixture','Fixture');COMMIT;")
subprocess.run(base+['createdb','-U','postgres','-T','wallet_rewards_v2',name],check=True,capture_output=True)
try:
 sql(f"INSERT INTO campuses(id,name,slug,is_active) VALUES('{campus}','Outreach parallel','outreach-parallel',true);INSERT INTO profiles(id,email,full_name,role,campus_id,is_active) VALUES('{actor}','parallel@example.invalid','Fixture CM','community_manager','{campus}',true);")
 with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(tx,['promo_distribution']*2))
 assert sql(f"SELECT count(*) FROM notifications WHERE user_id='{actor}'").stdout.strip()=='2'
 sql("CREATE FUNCTION hg_internal.outreach_interrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.channel='push' AND NEW.metadata->>'community_kind'='birthday_tomorrow' THEN RAISE EXCEPTION 'outreach_interrupted';END IF;RETURN NEW;END $$;CREATE TRIGGER outreach_interrupt BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION hg_internal.outreach_interrupt();")
 failed=sql(f"BEGIN;SET LOCAL request.jwt.claims='{{\"role\":\"service_role\"}}';SELECT hg_capture_community_staff_notice('{actor}','{campus}','birthday_tomorrow','Fixture','Fixture');COMMIT;",False)
 assert failed.returncode and 'outreach_interrupted' in failed.stderr
 assert sql(f"SELECT count(*) FROM notifications WHERE user_id='{actor}'").stdout.strip()=='2'
 sql('DROP TRIGGER outreach_interrupt ON notifications;DROP FUNCTION hg_internal.outreach_interrupt();')
 with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(tx,['birthday_tomorrow']*2))
 assert sql(f"SELECT count(*) FROM notifications WHERE user_id='{actor}'").stdout.strip()=='4'
 print(json.dumps({'concurrent_capture_once_per_channel':True,'interrupted_capture_rolled_back':True,'recovery_once':True,'disposable_database_dropped':True}))
finally:subprocess.run(base+['dropdb','-U','postgres',name],check=True,capture_output=True)
