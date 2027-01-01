"""Campus menu viewport/selection checks over mocked HTTP; no production writes."""
import os,json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4281')
A='ca770001-0000-4000-8000-000000000001';U='ca770002-0000-4000-8000-000000000001'
NAMES=['Federal University of Technology Akure — FUTA Main Campus']+[f'Campus {i}: Federal University of Technology — School of Computing and Applied Sciences' for i in range(1,30)]
CAMPUSES=[{'id':A if i==0 else f'ca770001-0000-4000-8000-{i+1:012d}','name':name,'slug':f'fixture-{i}','is_active':True} for i,name in enumerate(NAMES)]
expect.set_options(timeout=15000)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width,height,role in [(320,700,'super_admin'),(393,852,'super_admin'),(740,360,'super_admin'),(1280,900,'super_admin'),(320,700,'admin')]:
  ctx=browser.new_context(viewport={'width':width,'height':height});errors=[];scopes=[]
  ctx.add_init_script(f"localStorage.setItem('hg_access_token','fixture');localStorage.setItem('hg_user_role','{role}');localStorage.setItem('hg_campus_id','{A}');localStorage.setItem('hg_user_campus_id','{A}');localStorage.setItem('hg_admin_campus_id','{A}');localStorage.setItem('hg_cookie_consent',JSON.stringify({{essential:true,analytics:false,date:new Date().toISOString()}}));")
  def api(route):
   path=urlparse(route.request.url).path;data={}
   if path.endswith('/auth/me'):data={'id':U,'full_name':'Fixture staff','role':role,'campus_id':A,'profile':{'team_workspace':True}}
   elif path.endswith('/campuses'):data={'campuses':CAMPUSES}
   elif path.endswith('/engagement/birthday-outreach'):
    scope=route.request.headers.get('x-campus-id');scopes.append(scope)
    data={'people':[],'total':0,'offset':0,'settings':{'advance_template':'Hello {name}','birthday_template':'Happy birthday {name}','birthday_reminders_enabled':True,'birthday_reminder_time':'09:00','promo_reminders_enabled':True,'promo_reminder_time':'09:00','promo_reminder_days':[0,2,4]},'campus_name':next((c['name'] for c in CAMPUSES if c['id']==scope),'All Campuses'),'campus_id':scope}
   elif path.endswith('/notifications'):data={'notifications':[]}
   elif path.endswith('/wallet'):data={'balance':0}
   elif path.endswith('/hp/balance'):data={'active':0,'pending':0}
   elif '/cart' in path:data={'items':[]}
   elif any(x in path for x in ('tiers','saved','feature-flags','orders','early-supporters')):data=[]
   route.fulfill(status=200,json=data)
  ctx.route('**/api/**',api);ctx.route('https://*.onesignal.com/**',lambda r:r.abort())
  page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(BASE+'/admin?section=birthdayoutreach',wait_until='domcontentloaded')
  expect(page.get_by_role('heading',name='Birthday outreach',exact=True)).to_be_visible()
  if role=='admin':
   expect(page.get_by_role('button',name=NAMES[0],exact=True)).to_have_count(0)
   expect(page.get_by_title(NAMES[0],exact=True)).to_be_visible()
  else:
   trigger=page.get_by_role('button',name=NAMES[0],exact=True);trigger.click()
   menu=page.get_by_role('dialog',name='Select a campus');expect(menu).to_be_visible()
   box=menu.bounding_box();assert box['x']>=7 and box['x']+box['width']<=width-7,box
   assert box['y']>=7 and box['y']+box['height']<=height-7,box
   assert menu.evaluate('(e)=>e.scrollHeight>e.clientHeight'),'Long list must scroll'
   label=menu.get_by_role('button',name=NAMES[1],exact=True).locator('span').first
   assert label.evaluate('(e)=>getComputedStyle(e).whiteSpace==="normal" && e.scrollWidth<=e.clientWidth+1'),'Full campus names must wrap'
   page.wait_for_timeout(250);page.screenshot(path=f'/workspace/audit-wallet/campus-picker-{width}.png')
   page.keyboard.press('Escape');expect(menu).to_have_count(0);expect(trigger).to_be_focused()
   trigger.click();menu.get_by_role('button',name=NAMES[-1],exact=True).click()
   expect(menu).to_have_count(0);expect(page.get_by_role('button',name=NAMES[-1],exact=True)).to_be_visible()
   assert page.evaluate("localStorage.getItem('hg_admin_campus_id')")==CAMPUSES[-1]['id']
   expect(page.get_by_role('heading',name=NAMES[-1],exact=True)).to_be_visible();assert scopes[-1]==CAMPUSES[-1]['id']
   page.get_by_role('button',name=NAMES[-1],exact=True).click();page.get_by_role('dialog',name='Select a campus').get_by_role('button',name='All Campuses',exact=True).click()
   expect(page.get_by_role('dialog',name='Select a campus')).to_have_count(0);expect(page.get_by_role('button',name='All Campuses',exact=True)).to_be_visible();assert page.evaluate("localStorage.getItem('hg_admin_scope_all')")=='1'
  assert not errors,errors
  print(json.dumps({'width':width,'height':height,'role':role,'passed':True}))
  ctx.close()
 browser.close()
