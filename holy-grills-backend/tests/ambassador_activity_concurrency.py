"""Real competing staff and interrupted-batch recovery in a disposable local clone."""
import json,subprocess,threading,uuid
from concurrent.futures import ThreadPoolExecutor
CONTAINER='hg-wallet-analytics-test';BASE='wallet_rewards_v2';DB='amb_grid_'+uuid.uuid4().hex[:12]
def command(args,body=None):
 r=subprocess.run(['docker','exec','-i',CONTAINER]+args,input=body,text=True,capture_output=True)
 if r.returncode:raise RuntimeError(r.stderr[-2000:])
 return r.stdout.strip()
def sql(body):return command(['psql','-U','postgres','-d',DB,'-qAt','-v','ON_ERROR_STOP=1'],body)
def result(body):return json.loads(sql(body).splitlines()[-1])
command(['createdb','-U','postgres','-T',BASE,DB])
try:
 c,a,b,u,m,p=[str(uuid.uuid4()) for _ in range(6)]
 sql(f"""INSERT INTO campuses(id,name,slug) VALUES('{c}','Local race','race-{c}');
 INSERT INTO auth.users(id,email) VALUES('{a}','{a}@example.invalid'),('{b}','{b}@example.invalid'),('{u}','{u}@example.invalid');
 UPDATE profiles SET role='community_manager',campus_id='{c}',is_active=true WHERE id IN ('{a}','{b}');
 UPDATE profiles SET role='student',campus_id='{c}',is_active=true WHERE id='{u}';
 INSERT INTO ambassadors(profile_id,campus_id,status) VALUES('{u}','{c}','active');
 INSERT INTO ambassador_promo_messages(id,created_by,campus_id,caption,month) VALUES('{m}','{a}','{c}','Race {{{{link}}}}','2026-12');
 INSERT INTO ambassador_promo_assignments(id,message_id,ambassador_id,month,status,created_at,updated_at) VALUES('{p}','{m}','{u}','2026-12','pending','2026-12-01T08:00+01','2026-12-01T08:00+01');""")
 payload=[{'id':p,'status':'seen','expected_status':'pending','expected_updated_at':'2026-12-01T07:00:00Z'}]
 changes=json.dumps(payload);barrier=threading.Barrier(2)
 def save(actor):
  barrier.wait(timeout=10)
  return result(f"SELECT hg_ambassador_activity_grid('{actor}','{c}','2026-11-30','save','{uuid.uuid4()}','{changes}'::jsonb);")
 with ThreadPoolExecutor(max_workers=2) as pool:out=list(pool.map(save,[a,b]))
 assert sum(x.get('saved')==1 for x in out)==1 and sum(x.get('error')=='stale' for x in out)==1,out
 assert sql(f"SELECT count(*) FROM hg_internal.ambassador_activity_batches WHERE campus_id='{c}';")=='1'
 sql(f"UPDATE ambassador_promo_assignments SET status='pending' WHERE id='{p}';")
 updated=sql(f"SELECT updated_at FROM ambassador_promo_assignments WHERE id='{p}';")
 payload[0].update(status='shared',expected_updated_at=updated);changes=json.dumps(payload);request=str(uuid.uuid4())
 # EOF closes the transaction without COMMIT, simulating an interrupted process.
 sql(f"BEGIN; SELECT hg_ambassador_activity_grid('{a}','{c}','2026-11-30','save','{request}','{changes}'::jsonb);")
 assert sql(f"SELECT status FROM ambassador_promo_assignments WHERE id='{p}';")=='pending'
 assert sql(f"SELECT count(*) FROM hg_internal.ambassador_activity_batches WHERE request_id='{request}';")=='0'
 first=result(f"SELECT hg_ambassador_activity_grid('{a}','{c}','2026-11-30','save','{request}','{changes}'::jsonb);")
 retry=result(f"SELECT hg_ambassador_activity_grid('{a}','{c}','2026-11-30','save','{request}','{changes}'::jsonb);")
 assert first['saved']==1 and retry['replayed']
 print('PASS competing managers: one winner; interrupted batch rolls back; same-key recovery saves once; lost response replays safely')
finally:
 command(['dropdb','-U','postgres','--force',DB])
