"""Weekly activity against mocked HTTP only; no WhatsApp or production writes."""
import os,json
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4290')
C='ce880001-0000-4000-8000-000000000001';U='ce880002-0000-4000-8000-000000000001';A='ce880002-0000-4000-8000-000000000002';B='ce880002-0000-4000-8000-000000000003'
P='ce880003-0000-4000-8000-000000000001';Q='ce880003-0000-4000-8000-000000000002';G='ce880003-0000-4000-8000-000000000003'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);expect.set_options(timeout=20000)
 for case in ('mobile','desktop','lost_response','conflict','existing_shared'):
  state={'writes':[],'receipts':{},'status':{P:'shared' if case=='existing_shared' else 'pending',Q:'pending',G:'pending'},'list_promos':0};errors=[]
  ctx=browser.new_context(viewport={'width':1280 if case=='desktop' else 393,'height':960})
  ctx.add_init_script(f"localStorage.setItem('hg_access_token','fixture');localStorage.setItem('hg_user_role','community_manager');localStorage.setItem('hg_campus_id','{C}');localStorage.setItem('hg_user_campus_id','{C}');localStorage.setItem('hg_admin_campus_id','{C}');localStorage.setItem('hg_cookie_consent',JSON.stringify({{essential:true,analytics:false}}));")
  def post(id):return {'id':id,'day':'2026-12-01','status':state['status'][id],'updated_at':'2026-12-01T08:00:00Z','caption':'Fixture post '+id[-1]}
  def api(route):
   req=route.request;parsed=urlparse(req.url);path=parsed.path;data={};status=200
   if path.endswith('/auth/me'):data={'id':U,'role':'community_manager','campus_id':C,'full_name':'Fixture manager'}
   elif path.endswith('/campuses'):data={'campuses':[{'id':C,'name':'Fixture campus','is_active':True}]}
   elif path.endswith('/activity-grid'):
    if req.method=='GET':data={'people':[{'profile_id':A,'full_name':'Ada Site Name','nickname':'Campus Ada','phone':'08012345678','whatsapp_phone':'+2348099999999','posts':[post(P),post(Q)]},{'profile_id':B,'full_name':'Grace Site Name','nickname':'Grace','phone':'08087654321','posts':[post(G)]}]}
    else:
     body=req.post_data_json;state['writes'].append(body)
     if case=='conflict':status=409;data={'error':'These records changed. Reload the week before saving your updates.'};state['status'][P]='shared'
     else:
      if body['request_id'] not in state['receipts']:
       for entry in body['changes']:state['status'][entry['id']]=entry['status']
       state['receipts'][body['request_id']]={'saved':len(body['changes'])}
      if case=='lost_response' and len(state['writes'])==1:status=503;data={'error':'Controlled response interrupted'}
      else:data=state['receipts'][body['request_id']]
   elif path.endswith('/promo-messages'):state['list_promos']+=1;data={'messages':[]}
   elif '/notifications' in path:data={'notifications':[]}
   elif '/cart' in path:data={'items':[]}
   elif any(x in path for x in ('orders','tiers','saved','feature-flags')):data=[]
   route.fulfill(status=status,json=data)
  ctx.route('**/api/**',api);ctx.route('https://wa.me/**',lambda r:r.abort())
  page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(BASE+'/community-manager?section=ambassadorpromo',wait_until='domcontentloaded')
  page.get_by_label('Activity week',exact=True).fill('2026-11-30')
  expect(page.get_by_text('Ada Site Name',exact=True)).to_be_visible()
  expect(page.get_by_text('Campus Ada',exact=True)).to_be_visible()
  expect(page.get_by_role('link',name='Open WhatsApp for Ada Site Name')).to_have_attribute('href','https://wa.me/2348099999999?text=')
  page.get_by_label('Ada Site Name 2026-12-01',exact=True).click()
  expect(page.get_by_role('button',name='Save updates',exact=True)).to_be_enabled()
  if case=='mobile':
   page.screenshot(path='/workspace/audit-wallet/ambassador-activity-mobile.png',full_page=True)
   assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth')
  page.get_by_role('button',name='Save updates',exact=True).click()
  if case=='lost_response':
   expect(page.get_by_role('alert')).to_contain_text('Controlled response interrupted')
   page.get_by_role('button',name='Save updates',exact=True).click()
  if case=='conflict':
   expect(page.get_by_role('alert')).to_contain_text('records changed')
   expect(page.get_by_role('button',name='Save updates',exact=True)).to_be_disabled()
   page.get_by_role('button',name='Reload week',exact=True).click()
  else:expect(page.get_by_text('Activity updated',exact=True)).to_be_visible()
  expect(page.get_by_role('button',name='Save updates',exact=True)).to_be_disabled()
  changed={entry['id'] for entry in state['writes'][0]['changes']}
  assert changed==({Q} if case=='existing_shared' else {P,Q}),changed
  assert G not in changed and state['status'][G]=='pending'
  assert state['writes'][0]['week']=='2026-11-30'
  if case=='lost_response':assert len(state['writes'])==2 and state['writes'][0]==state['writes'][1]
  assert state['list_promos']==0,'Opening grid fetched every promotional message'
  assert not errors,errors
  print('PASS',case,'week-grid manual batching, contact matching and safe recovery',flush=True);ctx.close()
 browser.close()
