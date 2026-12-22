"""Existing team navigation and community reads over mocked transport."""
import json,os,re
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4199');A='ca770001-0000-4000-8000-000000000001';B='ca770001-0000-4000-8000-000000000002';U='ca770002-0000-4000-8000-000000000001'
expect.set_options(timeout=20000)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for case,width in [('mobile',393),('desktop',1280),('scope',1280),('team_member',393),('cm_nonmember',393),('retry',393)]:
  role='community_manager' if case in ('team_member','cm_nonmember') else 'super_admin' if case=='scope' else 'admin';member=case=='team_member'
  ctx=browser.new_context(viewport={'width':width,'height':1000},permissions=['clipboard-read','clipboard-write'])
  ctx.add_init_script(f"localStorage.setItem('hg_access_token','fixture');localStorage.setItem('hg_user_role','{role}');localStorage.setItem('hg_campus_id','{A}');localStorage.setItem('hg_user_campus_id','{A}');localStorage.setItem('hg_admin_campus_id','{A}');localStorage.setItem('hg_cookie_consent',JSON.stringify({{essential:true,analytics:false,date:new Date().toISOString()}}));")
  reads=[];errors=[]
  def api(route):
   req=route.request;path=urlparse(req.url).path;data={}
   if path.endswith('/auth/me'):data={'id':U,'full_name':'Fixture member','role':role,'campus_id':A,'profile':{'team_workspace':member}}
   elif path.endswith('/campuses'):data={'campuses':[{'id':id,'name':name,'slug':name,'is_active':True} for id,name in [(A,'Fixture A'),(B,'Fixture B')]]}
   elif path.endswith('/analytics/users'):data={'engagement':{'active_users':2,'visitors':5,'page_views':8,'new_signups':1,'funnel':{'menu_visitors':5,'checkout_after_menu':3,'paid_linked_accounts':1},'pages':[],'daily':[],'streaks':{}}}
   elif path.endswith('/engagement/community'):
    reads.append({'campus':req.headers.get('x-campus-id'),'url':req.url})
    if case=='retry' and len(reads)==1:route.fulfill(status=503,json={'error':'Controlled roster failure'});return
    foreign=reads[-1]['campus']==B
    data={'month':'2026-12','week_start':'2026-11-30','birthday_total':1,'birthdays':[{'id':U,'name':'Fixture celebrant B' if foreign else 'Fixture celebrant A','birthday':'05 Dec','faculty':'Fixture faculty','department':'Fixture department','phone':'+2348012345678'}],'streak_total':1,'checked_today':1,'streaks':[{'id':U,'name':'Fixture streak','cycle_week_number':2,'checked_days':3}],'birthday_reports':[{'state':'accepted','provider':'resend','updated_at':'2026-12-01T06:00:00Z','people_at_send':1}]}
   elif path.endswith('/notifications'):data={'notifications':[]}
   elif path.endswith('/wallet'):data={'balance':0}
   elif path.endswith('/hp/balance'):data={'active':0,'pending':0}
   elif '/cart' in path:data={'items':[]}
   elif any(x in path for x in ('tiers','saved','feature-flags','orders','early-supporters')):data=[]
   route.fulfill(status=200,json=data)
  ctx.route('**/api/**',api);ctx.route('https://*.onesignal.com/**',lambda route:route.abort());ctx.route('https://res.cloudinary.com/**',lambda route:route.abort())
  page=ctx.new_page();page.on('pageerror',lambda error:errors.append(str(error)))
  page.goto(BASE+('/community-manager' if role=='community_manager' else '/admin?section=activity'),wait_until='domcontentloaded')
  if role=='community_manager':
   link=page.get_by_role('link',name='Team workspace',exact=True)
   if member:expect(link).to_have_attribute('href','/team');expect(link).to_be_visible()
   else:expect(link).to_have_count(0)
   assert not reads
  else:
   page.get_by_role('button',name='Community pulse',exact=True).click()
   if case=='retry':
    expect(page.get_by_role('alert')).to_contain_text('Controlled roster failure');page.get_by_role('button',name='Retry',exact=True).click()
   expect(page.get_by_role('heading',name='Fixture celebrant A',exact=True)).to_be_visible()
   expect(page.get_by_text('Fixture streak',exact=True)).to_be_visible()
   expect(page.get_by_role('link',name='HP balances by source',exact=True)).to_have_attribute('href','/admin?section=hp')
   page.get_by_role('button',name='Copy community update',exact=True).click();expect(page.get_by_role('button',name='Copied',exact=True)).to_be_visible()
   clip=page.evaluate('navigator.clipboard.readText()');assert 'Checked in this week: 1.' in clip and 'Fixture' not in clip and '+234' not in clip
   if case=='scope':
    page.get_by_role('button',name='Fixture A',exact=True).click();page.get_by_role('button',name='Fixture B',exact=True).click()
    expect(page.get_by_role('heading',name='Fixture celebrant B',exact=True)).to_be_visible();assert reads[-1]['campus']==B
   page.get_by_text('Monthly email status',exact=True).click();expect(page.get_by_text(re.compile('Provider accepted'))).to_be_visible()
  assert not errors,errors
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),'horizontal overflow'
  page.evaluate('window.scrollTo(0,0)')
  if case in ('mobile','desktop','team_member'):page.screenshot(path=f'/workspace/audit-wallet/community-{case}.png',full_page=True)
  print(json.dumps({'case':case,'passed':True}),flush=True);ctx.close()
 browser.close()
