"""Real controls over mocked transport. No live customer data or writes."""
import json,os,re
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4199')
A='ca770001-0000-4000-8000-000000000001';B='ca770001-0000-4000-8000-000000000002';U='ca770002-0000-4000-8000-000000000001'
expect.set_options(timeout=20000)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for case,width in [('mobile',393),('desktop',1280),('retry',393),('zero',393),('scope',1280),('community_role',393),('overview',1280),('dates',393)]:
  role='super_admin' if case=='scope' else 'community_manager' if case=='community_role' else 'admin'
  ctx=browser.new_context(viewport={'width':width,'height':1000})
  ctx.add_init_script(f"localStorage.setItem('hg_access_token','controlled');localStorage.setItem('hg_user_role','{role}');localStorage.setItem('hg_campus_id','{A}');localStorage.setItem('hg_user_campus_id','{A}');localStorage.setItem('hg_admin_campus_id','{A}');localStorage.setItem('hg_cookie_consent',JSON.stringify({{essential:true,analytics:false,date:new Date().toISOString()}}));")
  reads=[];errors=[]
  def api(route):
   req=route.request;url=urlparse(req.url);path=url.path;data={}
   if path.endswith('/auth/me'):data={'id':U,'full_name':'Fixture admin','role':role,'campus_id':A}
   elif path.endswith('/campuses'):data={'campuses':[{'id':key,'name':name,'slug':name.replace(' ','-'),'is_active':True} for key,name in [(A,'Fixture A'),(B,'Fixture B')]]}
   elif path.endswith('/analytics/users'):
    reads.append({'params':parse_qs(url.query),'campus':req.headers.get('x-campus-id')})
    if case=='retry' and len(reads)==1:route.fulfill(status=503,json={'error':'Controlled activity failure'});return
    empty=case=='zero';changed=reads[-1]['campus']==B
    value={'active_users':0 if empty else 17,'visitors':0 if empty else 25 if changed else 100,'page_views':0 if empty else 200,'new_signups':0 if empty else 4,'tier_breakdown':{},'funnel':{'menu_visitors':0 if empty else 80,'checkout_after_menu':0 if empty else 30,'paid_linked_accounts':0 if empty else 10},'pages':[] if empty else [{'path':'/menu','views':120,'visitors':80},{'path':'/checkout','views':40,'visitors':30}],'daily':[{'day':'2026-12-01','active_users':17,'visitors':100,'page_views':200,'checkins':8}],'streaks':{'qualified_weeks':2,'failed_weeks':1}}
    data={**value,'engagement':value}
   elif path.endswith('/notifications'):data={'notifications':[]}
   elif path.endswith('/wallet'):data={'balance':0}
   elif path.endswith('/hp/balance'):data={'active':0,'pending':0}
   elif '/cart' in path:data={'items':[]}
   elif any(key in path for key in ('tiers','saved','feature-flags','orders','early-supporters')):data=[]
   route.fulfill(status=200,json=data)
  ctx.route('**/api/**',api);ctx.route('https://*.onesignal.com/**',lambda route:route.abort());ctx.route('https://res.cloudinary.com/**',lambda route:route.abort())
  page=ctx.new_page();page.on('pageerror',lambda error:errors.append(str(error)))
  page.goto(BASE+'/admin?section='+('dashboard' if case=='overview' else 'activity'),wait_until='domcontentloaded')
  if case=='community_role':
   expect(page.get_by_role('heading',name='Site activity',exact=True)).to_have_count(0)
   page.wait_for_timeout(700);assert not reads,'Community manager fetched financial-admin activity'
  elif case=='overview':
   expect(page.get_by_role('link',name='View activity report',exact=True)).to_be_visible()
   expect(page.get_by_role('region',name='Explore the ecosystem')).to_be_visible()
   assert len(reads)==1,'Overview introduced a duplicate activity read'
   page.get_by_role('link',name='View activity report',exact=True).click()
   expect(page.get_by_role('heading',name='Site activity',exact=True)).to_be_visible()
  else:
   expect(page.get_by_role('heading',name='Site activity',exact=True)).to_be_visible()
   if case=='retry':
    expect(page.get_by_role('alert')).to_contain_text('Controlled activity failure')
    expect(page.get_by_text('No consented page visits recorded in this period.',exact=True)).to_have_count(0)
    page.get_by_role('button',name='Retry',exact=True).click()
   if case=='zero':expect(page.get_by_text('No consented page visits recorded in this period.',exact=True)).to_be_visible()
   else:
    expect(page.get_by_role('row',name='/menu 120 80',exact=True)).to_be_visible()
    expect(page.get_by_text('50',exact=True)).to_be_visible();expect(page.get_by_text('20',exact=True)).to_be_visible()
    if case=='scope':
     page.get_by_role('button',name='Fixture A',exact=True).click();page.get_by_role('button',name='Fixture B',exact=True).click()
     expect(page.get_by_text('25',exact=True)).to_be_visible();assert reads[-1]['campus']==B
    if case=='dates':
     page.get_by_label('From date',exact=True).fill('2026-11-01')
     page.get_by_role('button',name='Refresh now',exact=True).click()
     expect(page.get_by_role('row',name='/menu 120 80',exact=True)).to_be_visible()
     assert reads[-1]['params']['from_date']==['2026-11-01']
    page.get_by_text('Daily activity breakdown',exact=True).click()
    expect(page.get_by_role('row',name='2026-12-01 17 100 200 8',exact=True)).to_be_visible()
  assert not errors,errors
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),'Horizontal overflow'
  page.evaluate('window.scrollTo(0,0)')
  if case in ('mobile','desktop','overview'):page.screenshot(path=f'/workspace/audit-wallet/activity-{case}.png',full_page=True)
  print(json.dumps({'case':case,'passed':True}),flush=True);ctx.close()
 browser.close()
