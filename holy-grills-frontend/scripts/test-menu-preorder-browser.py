"""Mixed delivery-day checkout with controlled HTTP; no real payment or order."""
import os,json,re
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4290')
C='11111111-1111-4111-8111-111111111111';U='22222222-2222-4222-8222-222222222222';O='33333333-3333-4333-8333-333333333333'
regular={'id':'regular-row','menu_item_id':'regular','quantity':1,'guest_campus_id':C,'menu_items':{'id':'regular','name':'Everyday wings','price':500,'is_available':True}}
weekend={'id':'weekend-row','menu_item_id':'weekend','quantity':1,'guest_campus_id':C,'menu_items':{'id':'weekend','name':'Weekend meal','price':700,'is_available':True,'campus_availability':{'available_weekdays':[6]}}}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);expect.set_options(timeout=20000)
 for case in ('member_all','member_regular_paid','guest_weekend'):
  member=case!='guest_weekend';rows=[regular,weekend];quotes=[];orders=[];removed=[];errors=[]
  ctx=browser.new_context(viewport={'width':393,'height':960})
  values={'hg_campus_id':C,'hg_user_campus_id':C,'hg_guest_cart':json.dumps(rows),'hg_cookie_consent':json.dumps({'essential':True,'analytics':False})}
  if member:values.update({'hg_access_token':'fixture','hg_user_role':'student'})
  ctx.add_init_script('for(const[k,v]of Object.entries('+json.dumps(values)+'))localStorage.setItem(k,v);')
  def api(route):
   req=route.request;parsed=urlparse(req.url);path=parsed.path;data=[]
   if path.endswith('/auth/me'):data={'id':U,'role':'student','campus_id':C,'full_name':'Fixture Student','phone':'08012345678','is_active':True}
   elif path.endswith('/campuses'):data=[{'id':C,'name':'FUTA','is_active':True}]
   elif path.endswith('/cart'):data={'items':[row for row in rows if row['id'] not in removed],'subtotal':sum(row['menu_items']['price'] for row in rows if row['id'] not in removed)}
   elif '/cart/' in path and req.method=='DELETE':removed.append(path.split('/')[-1]);data={}
   elif path.endswith('/wallet'):data={'balance':10000}
   elif path.endswith('/feature-flags'):data=[{'feature_name':'scheduled_orders','is_active':True,'campus_id':None}]
   elif path.endswith('/orders/delivery-windows/status'):
    data={'is_open':True,'remaining':50,'calendar':[{'date':date,'windows':[{'id':'win-'+date,'date':date,'opens_at':'08:00','closes_at':'16:00','remaining':50}]} for date in ('2026-12-11','2026-12-12','2026-12-14')]}
   elif path.endswith('/delivery/hostels'):data=[{'id':'hostel','name':'Fixture hostel','delivery_fee':100}]
   elif path.endswith('/delivery/calculate-fee'):data={'delivery_fee':100,'fee':100}
   elif path.endswith('/orders/reward-options'):data={'hp':[],'delivery':[]}
   elif path.endswith('/orders/quote'):
    body=req.post_data_json;quotes.append(body);subtotal=sum(500 if row['menu_item_id']=='regular' else 700 for row in body['items']);data={'subtotal':subtotal,'delivery_fee':100,'discount_amount':0,'total_amount':subtotal+100,'available_hp_rewards':[],'available_delivery_rewards':[],'reward_claims':[]}
   elif path.endswith('/orders') and req.method=='POST':
    orders.append(req.post_data_json);data={'id':O,'user_id':U,'campus_id':C,'payment_status':'paid','status':'received','total_amount':600,'order_items':[{'menu_item_id':'regular','name_snapshot':'Everyday wings','quantity':1}],'is_scheduled':False}
   elif path.endswith('/orders/'+O):data={'id':O,'user_id':U,'campus_id':C,'payment_status':'paid','status':'received','total_amount':600,'order_items':[{'name_snapshot':'Everyday wings','quantity':1}]}
   elif path.endswith('/notifications'):data={'notifications':[],'unread_count':0}
   elif path.endswith('/free-sides'):data={'count':0,'available_sides':[],'active_selections':[]}
   elif 'capacity' in path:data={'remaining':50,'is_open':True}
   route.fulfill(json=data)
  ctx.route('**/api/**',api);page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(BASE+'/checkout',wait_until='domcontentloaded')
  expect(page.get_by_text('Choose what to check out',exact=True)).to_be_visible()
  if case=='member_regular_paid':page.get_by_role('button',name=re.compile('^Everyday meals')).click()
  elif case=='guest_weekend':page.get_by_role('button',name=re.compile('^Weekend only')).click()
  if case!='member_regular_paid':
   expect(page.get_by_text('Sat, 12 Dec',exact=True)).to_be_visible()
   expect(page.get_by_text('Fri, 11 Dec',exact=True)).to_have_count(0)
   page.get_by_role('button',name='Use this date',exact=True).click()
  page.screenshot(path='/workspace/audit-wallet/preorder-before-location.png',full_page=True)
  page.get_by_role('button',name=re.compile('On.?Campus',re.I)).click()
  page.get_by_role('button',name=re.compile('^Fixture hostel')).click()
  expect(page.get_by_role('button',name=re.compile('^Place Order'))).to_be_enabled()
  expected=['regular'] if case=='member_regular_paid' else ['weekend'] if case=='guest_weekend' else ['regular','weekend']
  assert [row['menu_item_id'] for row in quotes[-1]['items']]==expected,quotes[-1]
  if case!='member_regular_paid':assert quotes[-1]['scheduled_date']=='2026-12-12' and quotes[-1]['is_scheduled']
  else:
   page.get_by_role('button',name=re.compile('^Wallet')).click()
   page.get_by_role('button',name=re.compile('^Place Order')).click()
   page.get_by_role('button',name='Confirm number and continue',exact=True).click()
   page.wait_for_url('**/order-confirmation/'+O)
   assert len(orders)==1 and [row['menu_item_id'] for row in orders[0]['items']]==['regular']
   assert removed==['regular-row'],removed
  assert not errors,errors
  print('PASS',case,'date, selected quote and paid cart isolation',flush=True);ctx.close()
 browser.close()
