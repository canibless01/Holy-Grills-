"""Staff outreach controls over mocked transport; WhatsApp links are inspected, never sent."""
import json,re,os
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4199');A='ca770001-0000-4000-8000-000000000001';B='ca770001-0000-4000-8000-000000000002';U='ca770002-0000-4000-8000-000000000001'
expect.set_options(timeout=20000)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for case,width in [('cm_mobile',393),('admin_desktop',1280),('scope',1280),('save_retry',393),('day_link',393),('no_phone',393),('student_denied',393)]:
  role='super_admin' if case=='scope' else 'admin' if case=='admin_desktop' else 'student' if case=='student_denied' else 'community_manager'
  ctx=browser.new_context(viewport={'width':width,'height':1000});ctx.add_init_script(f"localStorage.setItem('hg_access_token','fixture');localStorage.setItem('hg_user_role','{role}');localStorage.setItem('hg_campus_id','{A}');localStorage.setItem('hg_user_campus_id','{A}');localStorage.setItem('hg_admin_campus_id','{A}');localStorage.setItem('hg_cookie_consent',JSON.stringify({{essential:true,analytics:false,date:new Date().toISOString()}}));")
  settings={'advance_template':'Hey {name}, share a photo for {birthday}?','birthday_template':'Happy birthday, {nickname}! From {campus}.','birthday_reminders_enabled':True,'birthday_reminder_time':'09:00','promo_reminders_enabled':True,'promo_reminder_time':'09:00','promo_reminder_days':[0,2,4]};stamp=None;writes=[];reads=[];errors=[]
  def api(route):
   global stamp
   req=route.request;url=urlparse(req.url);path=url.path;data={}
   if path.endswith('/auth/me'):data={'id':U,'full_name':'Fixture staff','role':role,'campus_id':A,'profile':{'team_workspace':True}}
   elif path.endswith('/campuses'):data={'campuses':[{'id':id,'name':name,'slug':name,'is_active':True} for id,name in [(A,'Fixture A'),(B,'Fixture B')]]}
   elif path.endswith('/engagement/birthday-outreach'):
    foreign=req.headers.get('x-campus-id')==B
    if req.method=='PUT':
     writes.append(req.post_data_json);settings.update(req.post_data_json['settings']);stamp='2026-12-04T11:00:00Z'
     if case=='save_retry' and len(writes)==1:route.fulfill(status=503,json={'error':'Controlled lost response'});return
    else:reads.append({'campus':req.headers.get('x-campus-id'),'params':parse_qs(url.query)})
    data={'people':[{'id':U,'name':'Fixture B person' if foreign else 'Fixture A person','phone':'' if case=='no_phone' else '08012345678','birthday':'05 Dec','faculty':'Fixture faculty','department':'Fixture department'}],'total':1,'offset':0,'month':'2026-12','settings':dict(settings),'updated_at':stamp,'campus_name':'Fixture B' if foreign else 'Fixture A','campus_id':B if foreign else A}
   elif path.endswith('/notifications'):data={'notifications':[]}
   elif path.endswith('/wallet'):data={'balance':0}
   elif path.endswith('/hp/balance'):data={'active':0,'pending':0}
   elif '/cart' in path:data={'items':[]}
   elif any(x in path for x in ('tiers','saved','feature-flags','orders','early-supporters')):data=[]
   route.fulfill(status=200,json=data)
  ctx.route('**/api/**',api);ctx.route('https://*.onesignal.com/**',lambda route:route.abort());ctx.route('https://res.cloudinary.com/**',lambda route:route.abort())
  page=ctx.new_page();page.on('pageerror',lambda error:errors.append(str(error)))
  target='/admin' if role in ('student','admin','super_admin') else '/community-manager'
  page.goto(BASE+target+'?section=birthdayoutreach'+('&day=2027-01-01' if case=='day_link' else ''),wait_until='domcontentloaded')
  if case=='student_denied':
   expect(page.get_by_role('heading',name='Access denied',exact=True)).to_be_visible();assert not reads
  else:
   expect(page.get_by_role('heading',name='Birthday outreach',exact=True)).to_be_visible();expect(page.get_by_role('heading',name='Fixture A person',exact=True)).to_be_visible()
   if case=='day_link':assert reads[-1]['params']['day']==['2027-01-01']
   if case=='scope':
    page.get_by_role('button',name='Fixture A',exact=True).click();page.get_by_role('button',name='Fixture B',exact=True).click()
    expect(page.get_by_role('heading',name='Fixture B person',exact=True)).to_be_visible();assert reads[-1]['campus']==B
   page.get_by_role('button',name='Photo request',exact=True).first.click();d=page.get_by_role('dialog')
   expect(d.get_by_label('Message',exact=True)).to_have_value('Hey Fixture B person, share a photo for 05 Dec?' if case=='scope' else 'Hey Fixture A person, share a photo for 05 Dec?')
   if case=='no_phone':expect(d.get_by_role('link',name='Open WhatsApp',exact=True)).to_have_count(0)
   else:
    href=d.get_by_role('link',name='Open WhatsApp',exact=True).get_attribute('href');assert href.startswith('https://wa.me/2348012345678?text=')
    assert parse_qs(urlparse(href).query)['text'][0]==d.get_by_label('Message',exact=True).input_value()
   page.keyboard.press('Escape')
   if d.is_visible():d.get_by_role('button',name=re.compile('Close',re.I)).first.click()
   page.get_by_text('Templates & reminders',exact=True).click()
   expect(page.get_by_label('Photo-request template',exact=True)).to_have_value(settings['advance_template'])
   if case=='save_retry':
    page.get_by_label('Photo-request template',exact=True).fill('Hello {name}, birthday photo for {birthday}?')
    page.get_by_role('button',name='Save outreach settings',exact=True).click();expect(page.get_by_role('alert')).to_contain_text('Controlled lost response')
    page.get_by_role('button',name='Save outreach settings',exact=True).click();expect(page.get_by_text('Outreach settings saved.',exact=True)).to_be_visible()
    assert len(writes)==2 and writes[0]==writes[1] and writes[0]['expected_updated_at'] is None
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),'horizontal overflow'
  assert not errors,errors
  page.evaluate('window.scrollTo(0,0)')
  if case in ('cm_mobile','admin_desktop'):page.screenshot(path=f'/workspace/audit-wallet/outreach-{case}.png',full_page=True)
  print(json.dumps({'case':case,'passed':True}),flush=True);ctx.close()
 browser.close()
