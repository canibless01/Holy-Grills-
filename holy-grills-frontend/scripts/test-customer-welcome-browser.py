"""Manual welcome workflow over mocked transport; WhatsApp is never contacted."""
import os,json,re,runpy
from pathlib import Path
from urllib.parse import urlparse,parse_qs,urlencode
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4290')
A='ce880001-0000-4000-8000-000000000001';B='ce880001-0000-4000-8000-000000000002';U='ce880002-0000-4000-8000-000000000001'
P='ce880002-0000-4000-8000-000000000002';G='ce880002-0000-4000-8000-000000000003';N='ce880002-0000-4000-8000-000000000004'
DEFAULT=runpy.run_path(str(Path(__file__).resolve().parents[2]/'holy-grills-backend/app/messages.py'))['MSG'].CUSTOMER_WELCOME_TEMPLATE
expect.set_options(timeout=15000)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for case in ('mobile','desktop','scope','student','lost_response','conflict','pagination','settings_conflict'):
  role='student' if case=='student' else 'super_admin' if case=='scope' else 'admin' if case=='desktop' else 'community_manager'
  state={'shared':{},'requests':{},'posts':[],'reads':[],'template':DEFAULT,'stamp':None,'saves':[]};errors=[]
  ctx=browser.new_context(viewport={'width':1280 if case in ('desktop','scope') else 393,'height':900})
  ctx.add_init_script(f"localStorage.setItem('hg_access_token','fixture');localStorage.setItem('hg_user_role','{role}');localStorage.setItem('hg_campus_id','{A}');localStorage.setItem('hg_user_campus_id','{A}');localStorage.setItem('hg_admin_campus_id','{A}');localStorage.setItem('hg_cookie_consent',JSON.stringify({{essential:true,analytics:false,date:new Date().toISOString()}}));window.__waOpened=[];window.__waWindows=[];window.open=()=>{{const pop={{closed:false,opener:window,location:{{}},close(){{this.closed=true}}}};Object.defineProperty(pop.location,'href',{{set(value){{window.__waOpened.push(value)}}}});window.__waWindows.push(pop);return pop;}};")
  def people(scope):
   return [{'id':id,'full_name':name,'nickname':nick,'phone':phone,'whatsapp_phone':canonical,'created_at':f'2026-12-0{i+1}T00:00:00+00:00',**state['shared'].get(id,{})} for i,(id,name,nick,phone,canonical) in enumerate([(P,'Ada Lovelace' if scope!=B else 'B Ada Lovelace','AdaL','08012345678','2348012345678'),(G,'Grace Hopper','Grace','08087654321','2348087654321'),(N,'Missing Phone','',None,'')])]
  def api(route):
   req=route.request;url=urlparse(req.url);path=url.path;data={};status=200
   if path.endswith('/auth/me'):data={'id':U,'role':role,'campus_id':A,'full_name':'Fixture staff','profile':{'team_workspace':True}}
   elif path.endswith('/campuses'):data={'campuses':[{'id':id,'name':name,'slug':name,'is_active':True} for id,name in [(A,'Fixture A'),(B,'Fixture B')]]}
   elif path.endswith('/engagement/customers/template'):
    body=req.post_data_json;state['saves'].append(body)
    if case=='settings_conflict':status=409;data={'error':'Message changed. Reload.'};state['template']='Updated by another manager';state['stamp']='2026-12-07T10:00:00Z'
    else:state['template']=body['template'];state['stamp']='2026-12-07T10:00:00Z';data={'template':state['template'],'updated_at':state['stamp']}
   elif '/engagement/customers/' in path:
    person_id,action=path.split('/')[-2:];body=req.post_data_json;state['posts'].append({'id':person_id,'action':action,'body':body,'campus':req.headers.get('x-campus-id')})
    if action=='restore':state['shared'].pop(person_id,None);data={'id':person_id,'version':body['request_id'],'shared_at':None}
    else:
     saved=state['requests'].get(body['request_id'])
     if not saved:
      person=next(p for p in people(req.headers.get('x-campus-id')) if p['id']==person_id)
      text=state['template'].replace('{{first_name}}',person['full_name'].split()[0]).replace('{{nickname}}',person['nickname']).replace('{{name}}',person['full_name'])
      saved={'id':person_id,'message':text,'url':'https://wa.me/'+person['whatsapp_phone']+'?'+urlencode({'text':text}),'version':body['request_id'],'shared_at':'2026-12-07T10:00:00Z'}
      state['requests'][body['request_id']]=saved;state['shared'][person_id]={'version':body['request_id'],'shared_at':saved['shared_at']}
     if case=='lost_response' and len(state['posts'])==1:status=503;data={'error':'Response interrupted'}
     elif case=='conflict':status=409;data={'error':'Someone already shared this contact'}
     else:data=saved
   elif path.endswith('/engagement/customers'):
    q=parse_qs(url.query);scope=req.headers.get('x-campus-id');state['reads'].append({'query':q,'campus':scope});view=q.get('view',['pending'])[0]
    rows=people(scope);rows=[r for r in rows if (r['id'] in state['shared'])==(view=='shared')]
    if q.get('q'):rows=[r for r in rows if q['q'][0].lower() in r['full_name'].lower()]
    more=case=='pagination' and not q.get('after_id')
    if q.get('after_id'):rows=[]
    data={'people':rows,'has_more':more,'pending':3-len(state['shared']),'shared':len(state['shared']),'total':60 if case=='pagination' else len(rows),'template':state['template'],'updated_at':state['stamp'],'campus_name':'Fixture B' if scope==B else 'Fixture A'}
   elif '/notifications' in path:data={'notifications':[]}
   elif path.endswith('/wallet'):data={'balance':0}
   elif path.endswith('/hp/balance'):data={'active':0,'pending':0}
   elif '/cart' in path:data={'items':[]}
   elif any(x in path for x in ('tiers','saved','feature-flags','orders','early-supporters')):data=[]
   route.fulfill(status=status,json=data)
  ctx.route('**/api/**',api);ctx.route('https://*.onesignal.com/**',lambda r:r.abort());ctx.route('https://wa.me/**',lambda r:r.abort())
  page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(BASE+('/admin' if role in ('student','admin','super_admin') else '/community-manager')+'?section=customerwelcome',wait_until='domcontentloaded')
  if case=='student':expect(page.get_by_role('heading',name='Access denied',exact=True)).to_be_visible();assert not state['reads']
  else:
   expect(page.get_by_role('heading',name='Customer welcome',exact=True)).to_be_visible();expect(page.get_by_role('heading',name='Ada Lovelace',exact=True)).to_be_visible()
   if case=='scope':
    page.get_by_role('button',name='Fixture A',exact=True).click();page.get_by_role('dialog',name='Select a campus').get_by_role('button',name='Fixture B',exact=True).click()
    expect(page.get_by_role('heading',name='B Ada Lovelace',exact=True)).to_be_visible();assert state['reads'][-1]['campus']==B
   elif case=='pagination':
    page.get_by_role('button',name='Next page',exact=True).click();expect(page.get_by_text('Nothing on this page. Try the previous page.',exact=True)).to_be_visible()
    assert state['reads'][-1]['query']['after_id']==[N];page.get_by_role('button',name='Previous page',exact=True).click();expect(page.get_by_role('heading',name='Ada Lovelace',exact=True)).to_be_visible()
   elif case=='settings_conflict':
    page.get_by_text('Welcome message',exact=True).click();editor=page.get_by_role('textbox',name='Welcome message',exact=True);editor.fill('My unsaved {{nickname}}')
    page.get_by_role('button',name='Save message',exact=True).click();expect(page.get_by_role('alert')).to_contain_text('Message changed');expect(editor).to_have_value('My unsaved {{nickname}}')
    page.get_by_role('button',name='Reload saved message',exact=True).click();expect(editor).to_have_value('Updated by another manager')
   else:
    card=page.locator('article').filter(has=page.get_by_role('heading',name='Ada Lovelace',exact=True))
    expect(page.locator('article').filter(has=page.get_by_role('heading',name='Missing Phone',exact=True)).get_by_role('button',name='Share on WhatsApp',exact=True)).to_be_disabled()
    card.get_by_role('button',name='Message preview',exact=True).click();expect(page.get_by_role('dialog')).to_contain_text('Hey Ada! 👋❤️');page.get_by_role('dialog').get_by_role('button',name='Close dialog',exact=True).click()
    page.screenshot(path='/workspace/audit-wallet/welcome-'+case+'.png')
    card.get_by_role('button',name='Share on WhatsApp',exact=True).click()
    if case=='lost_response':
     expect(page.get_by_role('alert')).to_contain_text('Response interrupted');assert page.evaluate('window.__waOpened.length')==0
     card.get_by_role('button',name='Share on WhatsApp',exact=True).click()
    expect(page.get_by_role('heading',name='Ada Lovelace',exact=True)).to_have_count(0)
    if case=='conflict':assert page.evaluate('window.__waOpened.length')==0
    else:
     assert page.evaluate('window.__waOpened.length')==1
     link=page.evaluate('window.__waOpened[0]');assert urlparse(link).path=='/2348012345678' and parse_qs(urlparse(link).query)['text'][0].startswith('Hey Ada!')
     if case=='lost_response':assert state['posts'][0]['body']['request_id']==state['posts'][1]['body']['request_id']
     else:
      page.get_by_role('button',name=re.compile('^Shared')).click();expect(page.get_by_role('heading',name='Ada Lovelace',exact=True)).to_be_visible()
      page.get_by_role('button',name='Restore to welcome list',exact=True).click();page.get_by_role('button',name=re.compile('^To welcome')).click();expect(page.get_by_role('heading',name='Ada Lovelace',exact=True)).to_be_visible()
   assert not errors,errors
  print(json.dumps({'case':case,'passed':True}));ctx.close()
 browser.close()
