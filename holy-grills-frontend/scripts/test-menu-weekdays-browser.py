"""Campus menu weekday controls over mocked transport; no production mutations."""
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4290')
C='ce880001-0000-4000-8000-000000000001';U='ce880002-0000-4000-8000-000000000001';M='ce880002-0000-4000-8000-000000000002'
expect.set_options(timeout=20000)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for case in ('mobile','desktop','retry'):
  ctx=browser.new_context(viewport={'width':1280 if case=='desktop' else 393,'height':900})
  ctx.add_init_script(f"localStorage.setItem('hg_access_token','fixture');localStorage.setItem('hg_user_role','admin');localStorage.setItem('hg_campus_id','{C}');localStorage.setItem('hg_user_campus_id','{C}');localStorage.setItem('hg_admin_campus_id','{C}');localStorage.setItem('hg_cookie_consent',JSON.stringify({{essential:true,analytics:false,date:new Date().toISOString()}}));")
  state={'days':None,'writes':[]};errors=[]
  def api(route):
   req=route.request;path=urlparse(req.url).path;data={};status=200
   if path.endswith('/auth/me'):data={'id':U,'role':'admin','campus_id':C,'full_name':'Fixture admin'}
   elif path.endswith('/campuses'):data={'campuses':[{'id':C,'name':'Fixture campus','is_active':True}]}
   elif path.endswith('/menu/items/'+M+'/availability'):
    state['writes'].append(req.post_data_json)
    if case=='retry' and len(state['writes'])==1:status=503;data={'error':'Try again'}
    else:state['days']=req.post_data_json['available_weekdays'];data=req.post_data_json
   elif path.endswith('/menu/items'):data={'items':[{'id':M,'name':'Weekend meal','campus_id':C,'price':1000,'is_available':True,'campus_availability':{'available_weekdays':state['days']}}]}
   elif path.endswith('/menu/categories'):data={'categories':[]}
   elif '/notifications' in path:data={'notifications':[]}
   elif '/cart' in path:data={'items':[]}
   elif any(x in path for x in ('orders','tiers','saved','feature-flags')):data=[]
   route.fulfill(status=status,json=data)
  ctx.route('**/api/**',api);ctx.route('https://*.onesignal.com/**',lambda r:r.abort())
  page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(BASE+'/admin?section=menu',wait_until='domcontentloaded')
  page.get_by_role('button',name='Campus settings for Weekend meal',exact=True).click()
  heading=page.get_by_role('heading',name='Campus Menu Settings',exact=True);expect(heading).to_be_visible()
  page.get_by_role('button',name='Weekends',exact=True).click()
  for day in ('Mon','Tue','Wed','Thu','Fri'):expect(page.get_by_role('button',name=day,exact=True)).to_have_attribute('aria-pressed','false')
  for day in ('Sat','Sun'):expect(page.get_by_role('button',name=day,exact=True)).to_have_attribute('aria-pressed','true')
  if case=='mobile':
   page.screenshot(path='/workspace/audit-wallet/menu-weekdays-mobile.png',full_page=True)
   assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
   page.get_by_role('button',name='Sat',exact=True).click();page.get_by_role('button',name='Sun',exact=True).click()
   expect(page.get_by_role('button',name='Save Campus Settings',exact=True)).to_be_disabled()
   page.get_by_role('button',name='Weekends',exact=True).click()
  page.get_by_role('button',name='Save Campus Settings',exact=True).click()
  if case=='retry':
   expect(page.get_by_text('Could not save campus settings',exact=True).first).to_be_visible()
   expect(page.get_by_role('button',name='Sat',exact=True)).to_have_attribute('aria-pressed','true')
   page.get_by_role('button',name='Save Campus Settings',exact=True).click()
  expect(heading).not_to_be_visible()
  assert state['days']==[6,7],state
  assert all(row['available_weekdays']==[6,7] for row in state['writes'])
  assert not errors,errors
  print('PASS',case,'weekday selection, persistence and safe retry',flush=True);ctx.close()
 browser.close()
