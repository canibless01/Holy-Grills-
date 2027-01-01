"""Real customer routes over mocked data; inspect DM links without sending messages."""
import os,json,re
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4290')
A='ce880001-0000-4000-8000-000000000001';B='ce880001-0000-4000-8000-000000000002';U='ce880002-0000-4000-8000-000000000001';O='ce880004-0000-4000-8000-000000000001'
expect.set_options(timeout=15000)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for case in ('member_confirmation','guest_confirmation','member_detail','guest_detail','unpaid','cancelled','missing_contact','contact_retry','contact_numeric'):
  guest=case.startswith('guest');contacts=[];errors=[];state={'fail_contact':case=='contact_retry'}
  ctx=browser.new_context(viewport={'width':393,'height':900})
  ctx.add_init_script(f"localStorage.setItem('hg_campus_id','{A}');localStorage.setItem('hg_cookie_consent',JSON.stringify({{essential:true,analytics:false,date:new Date().toISOString()}}));"+(f"localStorage.setItem('hg_access_token','fixture');localStorage.setItem('hg_user_role','student');localStorage.setItem('hg_user_campus_id','{A}');" if not guest else ''))
  order={'id':O,'order_number':'HG-PAID-42','user_id':None if guest else U,'campus_id':B,'status':'cancelled' if case=='cancelled' else 'received','payment_status':'pending' if case=='unpaid' else 'paid','created_at':'2026-12-07T09:00:00Z','total_amount':54321,'delivery_fee':250,'delivery_type':'off_campus','delivery_address_snapshot':{'line1':'Private address'},'order_items':[{'id':'item','menu_item_id':'meal','name_snapshot':'Grill plate','quantity':2,'line_total':4000,'selected_variations':[{'option_name':'Spicy'}],'order_addon_selections':[{'name_snapshot':'Fries','quantity':3,'price_snapshot':100}]}]}
  def api(route):
   req=route.request;path=urlparse(req.url).path;data={};status=200
   if path.endswith('/auth/me'):
    if guest:status=401;data={'error':'Unauthorized'}
    else:data={'id':U,'role':'student','campus_id':A,'full_name':'Fixture student'}
   elif path.endswith('/campuses'):data={'campuses':[{'id':id,'name':name,'slug':name,'is_active':True} for id,name in [(A,'Fixture A'),(B,'Fixture B')]]}
   elif path.endswith('/orders/'+O):
    if guest:assert parse_qs(urlparse(req.url).query).get('claim_token')==['private-guest-proof']
    data=order
   elif path.endswith('/storefront/config/public'):
    scope=req.headers.get('x-campus-id');contacts.append({'scope':scope,'authorization':req.headers.get('authorization')})
    if scope==B and state['fail_contact']:status=503;data={'error':'Contact unavailable'}
    else:data={'whatsapp_support_number':None if case=='missing_contact' else (2348012345678 if case=='contact_numeric' else '+2348012345678') if scope==B else '+2348099999999'}
   elif '/notifications' in path:data={'notifications':[]}
   elif path.endswith('/wallet'):data={'balance':0}
   elif path.endswith('/hp/balance'):data={'active':0,'pending':0}
   elif '/cart' in path:data={'items':[]}
   elif any(x in path for x in ('tiers','saved','feature-flags','early-supporters')):data=[]
   route.fulfill(status=status,json=data)
  ctx.route('**/api/**',api);ctx.route('https://*.onesignal.com/**',lambda r:r.abort());ctx.route('https://wa.me/**',lambda r:r.abort())
  page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  detail=case.endswith('detail');path=('/orders/' if detail else '/order-confirmation/')+O+('?claim_token=private-guest-proof' if guest else '')
  page.goto(BASE+path,wait_until='domcontentloaded')
  if case=='contact_retry':
   retry=page.get_by_role('button',name='Reload WhatsApp contact',exact=True);expect(retry).to_be_visible();state['fail_contact']=False;retry.click()
  link=page.get_by_role('link',name='Confirm on WhatsApp',exact=True)
  if case in ('unpaid','cancelled','missing_contact'):
   expect(page.get_by_text('Order Summary',exact=True)).to_be_visible();page.wait_for_timeout(300);expect(link).to_have_count(0)
   if case in ('unpaid','cancelled'):assert not any(c['scope']==B for c in contacts),'Unpaid/closed order fetched WhatsApp contact'
  else:
   expect(link).to_be_visible();url=urlparse(link.get_attribute('href'));body=parse_qs(url.query)['text'][0]
   assert url.netloc=='wa.me' and url.path=='/2348012345678'
   assert 'HG-PAID-42' in body and '2× Grill plate' in body and 'Spicy' in body and '6× Fries' in body
   assert all(text not in body for text in ('54321','250','4000','100','Private address','private-guest-proof','claim_token'))
   assert any(c['scope']==B for c in contacts) and all(not c['authorization'] for c in contacts)
   page.screenshot(path='/workspace/audit-wallet/order-whatsapp-'+case+'.png',full_page=True)
  assert not errors,errors
  print(json.dumps({'case':case,'passed':True}));ctx.close()
 browser.close()
