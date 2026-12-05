"""Mocked API acceptance for read-on-open; never sends a provider notification."""
import os,json,re
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4199')
A='ca770001-0000-4000-8000-000000000001';U='ca770002-0000-4000-8000-000000000001'
expect.set_options(timeout=20000)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for surface in ('student','staff'):
  for failure in (('none','load','write','closed') if surface=='staff' else ('none','load','write')):
   role='student' if surface=='student' else 'community_manager'
   ctx=browser.new_context(viewport={'width':393,'height':900})
   ctx.add_init_script(f"localStorage.setItem('hg_access_token','fixture');localStorage.setItem('hg_user_role','{role}');localStorage.setItem('hg_campus_id','{A}');localStorage.setItem('hg_user_campus_id','{A}');localStorage.setItem('hg_admin_campus_id','{A}');localStorage.setItem('hg_cookie_consent',JSON.stringify({{essential:true,analytics:false,date:new Date().toISOString()}}));")
   state={'fail_load':failure=='load','fail_write':failure=='write','writes':0,'read':False,'hold':False};errors=[];held=[]
   def api(route):
    path=urlparse(route.request.url).path;data={};status=200
    if path.endswith('/auth/me'):data={'id':U,'full_name':'Fixture user','role':role,'campus_id':A,'profile':{}}
    elif path.endswith('/notifications/read-all'):
     state['writes']+=1
     if state['fail_write']:status=503;data={'error':'Fixture sync failure'}
     else:state['read']=True
    elif path.endswith('/notifications'):
     if state['hold']:
      held.append(route);return
     if state['fail_load']:status=503;data={'error':'Fixture list failure'}
     else:data={'notifications':[{'id':'fixture-notice','type':'system','channel':'in_app','title':'Fixture update','body':'Fixture details','action_url':'/wallet','read_at':'2026-12-05T09:00:00Z' if state['read'] else None,'created_at':'2026-12-05T08:00:00Z'}],'unread_count':0 if state['read'] else 1}
    elif path.endswith('/campuses'):data={'campuses':[{'id':A,'name':'Fixture campus','slug':'fixture','is_active':True}]}
    elif path.endswith('/wallet'):data={'balance':0}
    elif path.endswith('/hp/balance'):data={'active':0,'pending':0}
    elif '/cart' in path:data={'items':[]}
    elif any(x in path for x in ('tiers','saved','feature-flags','orders','early-supporters')):data=[]
    route.fulfill(status=status,json=data)
   ctx.route('**/api/**',api);ctx.route('https://*.onesignal.com/**',lambda route:route.abort())
   page=ctx.new_page();page.on('pageerror',lambda error:errors.append(str(error)))
   page.goto(BASE+('/notifications' if surface=='student' else '/community-manager'),wait_until='domcontentloaded')
   if surface=='staff':
    bell=page.get_by_role('button',name='Notifications',exact=True);expect(bell).to_be_visible()
    assert state['writes']==0,'Closed bell marked notifications read'
    if failure=='closed':
     expect(bell).to_have_text('1');state['hold']=True
    bell.click()
    if failure=='closed':
     page.wait_for_timeout(300);assert held
     page.keyboard.press('Escape')
     for route in held:route.fulfill(status=200,json={'notifications':[],'unread_count':1})
     page.wait_for_timeout(500);assert state['writes']==0
     assert not errors,errors
     print(json.dumps({'surface':surface,'failure':failure,'passed':True}));ctx.close();continue
   if failure!='none':
    expect(page.get_by_role('alert').filter(has_text='Notifications could not sync')).to_be_visible()
    assert state['writes']==(0 if failure=='load' else 1)
    state['fail_load']=False;state['fail_write']=False
    page.get_by_role('button',name='Retry',exact=True).click()
   expect(page.get_by_text('Fixture update',exact=True)).to_be_visible()
   page.wait_for_function('true');expect(page.get_by_role('alert').filter(has_text='Notifications could not sync')).to_have_count(0)
   page.wait_for_timeout(500)
   assert state['read'] and state['writes']==(2 if failure=='write' else 1),state
   assert not page.get_by_role('button',name=re.compile('Mark all')).count()
   # A render must not start an acknowledgement loop. Deep links remain clickable.
   before=state['writes'];page.wait_for_timeout(500);assert state['writes']==before
   page.get_by_text('Fixture update',exact=True).click();expect(page).to_have_url(re.compile('/wallet$'))
   assert not errors,errors
   print(json.dumps({'surface':surface,'failure':failure,'passed':True}))
   ctx.close()
 browser.close()
