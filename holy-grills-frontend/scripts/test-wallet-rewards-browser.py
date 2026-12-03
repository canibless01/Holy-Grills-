"""Actual mobile/desktop controls over mocked transport. No live grants/sends."""
import json,os,re
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.getenv('HG_BROWSER_BASE','http://127.0.0.1:4199')
A='ca770001-0000-4000-8000-000000000001';U='ca770002-0000-4000-8000-000000000001'
LEVELS=['starter','active','strong_impact','exceptional']
expect.set_options(timeout=20000)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for case,width in [('package_mobile',393),('package_desktop',1280),('conflict',393),('wallet_grant',393),('wallet_metrics',1280),('user_wallet',393),('team_wallet',393),('recognition',393)]:
  ctx=browser.new_context(viewport={'width':width,'height':1000})
  ctx.add_init_script(f"localStorage.setItem('hg_access_token','controlled');localStorage.setItem('hg_user_role','admin');localStorage.setItem('hg_campus_id','{A}');localStorage.setItem('hg_user_campus_id','{A}');localStorage.setItem('hg_admin_campus_id','{A}');localStorage.setItem('hg_cookie_consent',JSON.stringify({{essential:true,analytics:false,date:new Date().toISOString()}}));")
  packages=[{'id':'global-'+grade,'campus_id':None,'level':grade,'hp_amount':100,'free_sides':1,'meal_discount':1000,'wallet_credit':0,'validity_days':60,'is_active':True,'updated_at':'2026-12-01T12:00:00Z'} for grade in LEVELS]
  writes=[];errors=[];team_state={'settled':False}
  metrics={'issued_all_time':100,'in_circulation':75,'net_spent':25,'transferred':60,'issued_period':100}
  def api(route):
   req=route.request;path=urlparse(req.url).path;data={}
   if path.endswith('/auth/me'):data={'id':U,'full_name':'Fixture admin','role':'admin','campus_id':A}
   elif path.endswith('/campuses'):data={'campuses':[{'id':A,'name':'Fixture campus','slug':'fixture','is_active':True}]}
   elif path.endswith('/ambassadors/staff/levels'):data={'labels':dict(zip(LEVELS,['Starter','Active','Strong Impact','Exceptional']))}
   elif path.endswith('/ambassadors/staff/monthly-view'):data={'ambassadors':[],'totals':{}}
   elif path.endswith('/rewards/ledger'):data={'report':{'categories':{},'actual_total_naira':25},'outstanding':[],'uncosted_items':[],'entries':[],'wallet_credit':metrics}
   elif path.endswith('/ambassadors/staff/packages'):data={'packages':packages,'campus_id':A,'levels':LEVELS}
   elif '/ambassadors/staff/packages/' in path and req.method=='PUT':
    writes.append(req.post_data_json)
    if case=='conflict':route.fulfill(status=409,json={'error':'This package changed while you were editing. Reload it before saving again.'});return
    if len(writes)==1:
     packages.append({'id':'campus-active','campus_id':A,'level':'active','updated_at':'2026-12-03T10:00:00Z',**writes[-1]['values']})
     route.fulfill(status=503,json={'error':'Controlled lost response'});return
    data={'package':packages[-1]}
   elif path.endswith('/ambassadors/staff/reviews'):data={'reviews':[{'ambassador_id':U,'month':'2026-12','recommendation':'none','decision':'pending','assigned_count':1,'seen_count':0,'shared_count':0,'completion_rate':0,'signups_count':0,'orders_count':0,'milestones':[]}]}
   elif path.endswith('/ambassadors/staff/grants'):
    if req.method=='POST':writes.append(req.post_data_json);data={'grant':{'id':U,'wallet_transaction_id':U}}
    else:data={'grants':[]}
   elif '/admin/users/' in path and path.endswith('/wallet-grants'):
    writes.append(req.post_data_json)
    if len(writes)==1:route.fulfill(status=503,json={'error':'Controlled lost response'});return
    data={'grant':{'id':U}}
   elif path.endswith('/admin/users'):data=[{'id':U,'full_name':'Fixture recipient','email':'fixture@example.invalid','role':'student','campus_id':A,'is_active':True}]
   elif path.endswith('/admin/team-rewards'):data={'proposals':[{'id':U,'profile_id':U,'name':'Fixture member','category':'cash','cash_amount':125.01,'status':'approved' if team_state['settled'] else 'proposed','wallet_grant_id':U if team_state['settled'] else None}] if case=='team_wallet' else []}
   elif path.endswith('/admin/team-rewards/'+U+'/approve'):writes.append(req.post_data_json);team_state['settled']=True;data={'proposal':{'id':U}}
   elif path.endswith('/ambassadors/staff/recognition-types'):data={'types':[{'code':'outstanding','label':'Outstanding Contribution','default_hp':500,'default_wallet_credit':25,'updated_at':'2026-12-01T12:00:00Z'}],'can_edit_defaults':False}
   elif path.endswith('/recognition') and req.method=='POST':writes.append(req.post_data_json);data={'recognition':{'id':U}}
   elif '/admin/users/' in path:data={'transactions':[],'orders':[]}

   elif 'free-side' in path:data={'items':[]}
   elif '/notifications' in path:data={'notifications':[]}
   elif path.endswith('/wallet'):data={'balance':0}
   elif path.endswith('/hp/balance'):data={'active':0,'pending':0}
   elif '/cart' in path:data={'items':[]}
   elif any(x in path for x in ('tiers','saved','feature-flags','orders','early-supporters')):data=[]
   route.fulfill(status=200,json=data)
  ctx.route('**/api/**',api)
  ctx.route('https://*.onesignal.com/**',lambda r:r.abort());ctx.route('https://res.cloudinary.com/**',lambda r:r.abort())
  page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
  target='/admin?section=users' if case=='user_wallet' else '/admin?section=ambassadorreviews' if case in ('wallet_grant','recognition') else '/admin?section=performance'
  page.goto(BASE+target,wait_until='domcontentloaded')
  if case=='user_wallet':
   page.get_by_role('button',name=re.compile('Fixture recipient')).first.click()
   page.get_by_role('button',name='Grant wallet credit',exact=True).click();d=page.get_by_role('dialog',name='Grant wallet credit',exact=True)
   d.get_by_label('Wallet amount (₦)',exact=True).fill('125.01');d.get_by_label('Reason for this credit',exact=True).fill('Verified contribution')
   d.get_by_role('button',name=re.compile('Credit wallet')).click()
   expect(d.get_by_role('alert')).to_have_text('Controlled lost response')
   d.get_by_role('button',name=re.compile('Credit wallet')).click();expect(d).not_to_be_visible()
   assert len(writes)==2 and writes[0]==writes[1] and writes[0]['amount']==125.01 and writes[0]['recipient_id']==U
  elif case=='team_wallet':
   page.get_by_role('button',name='Pay to wallet',exact=True).click();d=page.get_by_role('dialog')
   expect(d.get_by_label('Wallet amount (₦)',exact=True)).to_have_value('125.01')
   expect(d.get_by_label('Wallet amount (₦)',exact=True)).to_have_attribute('readonly','')
   d.get_by_label('Reason for this credit',exact=True).fill('Weekly contribution')
   d.get_by_role('button',name=re.compile('Credit wallet')).click();expect(d).not_to_be_visible()
   assert len(writes)==1 and writes[0]['payout_method']=='wallet' and writes[0]['expected_amount']==125.01
   expect(page.get_by_text('Credited to wallet — no cash handover is due.',exact=True)).to_be_visible()
   expect(page.get_by_role('button',name='Mark paid',exact=True)).to_have_count(0)
   expect(page.get_by_role('button',name='Pay to wallet',exact=True)).to_have_count(0)
  elif case=='recognition':
   page.get_by_role('button',name='Recognition reward',exact=True).click();d=page.get_by_role('dialog')
   expect(d.get_by_label('Wallet credit',exact=True)).to_have_value('25')
   d.get_by_label('Wallet credit',exact=True).fill('30')
   expect(d.get_by_role('button',name='Approve recognition reward',exact=True)).to_be_disabled()
   d.get_by_label('Reason for changing the default',exact=True).fill('Exceptional effort')
   d.get_by_role('button',name='Approve recognition reward',exact=True).click();expect(d).not_to_be_visible()
   assert len(writes)==1 and writes[0]['wallet_credit']==30 and writes[0]['hp']==500 and writes[0]['recognition']=='outstanding'
  elif case=='wallet_grant':
   page.get_by_role('button',name=re.compile(U[:8])).first.click()
   page.get_by_role('button',name='Issue reward',exact=True).click();d=page.get_by_role('dialog')
   d.get_by_label('Reward type',exact=True).select_option('wallet_credit')
   expect(d.get_by_label('Validity (days)',exact=True)).to_have_count(0)
   expect(d.get_by_label('Number of uses',exact=True)).to_have_count(0)
   d.get_by_label('Wallet amount (₦)',exact=True).fill('250.01');d.get_by_label('Reason',exact=True).fill('Verified contribution')
   d.get_by_role('button',name='Issue reward',exact=True).click();expect(d).not_to_be_visible()
   assert len(writes)==1 and writes[0]['reward_type']=='wallet_credit' and writes[0]['amount']==250.01 and writes[0]['validity_days'] is None
  elif case=='wallet_metrics':
   page.get_by_role('button',name='What it costs',exact=True).click()
   expect(page.get_by_role('heading',name='Wallet reward credits',exact=True)).to_be_visible()
   expect(page.get_by_text('Reward credit still circulating',exact=True)).to_be_visible()
   expect(page.get_by_text('₦75',exact=True)).to_be_visible()
  else:
   expect(page.get_by_role('heading',name='Monthly reward packages',exact=True)).to_be_visible()
   page.get_by_role('button',name='Edit package: Active',exact=True).click();d=page.get_by_role('dialog')
   d.get_by_label('Wallet credit',exact=True).fill('250');d.get_by_label('Meal discount',exact=True).fill('750')
   d.get_by_role('button',name='Save future package',exact=True).click()
   if case=='conflict':
    reload=d.get_by_role('button',name='Reload package before editing again',exact=True);expect(reload).to_be_visible()
    expect(d.get_by_role('button',name='Save future package',exact=True)).to_be_disabled()
    reload.click();expect(d).not_to_be_visible();assert len(writes)==1
   else:
    expect(page.get_by_text('Controlled lost response',exact=True).first).to_be_visible()
    d.get_by_role('button',name='Save future package',exact=True).click();expect(d).not_to_be_visible()
    assert len(writes)==2 and writes[0]==writes[1]
    assert writes[0]['expected_updated_at'] is None and writes[0]['values']['meal_discount']+writes[0]['values']['wallet_credit']==1000
    expect(page.get_by_text('₦250',exact=True)).to_be_visible()
   assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'horizontal overflow'
  assert not errors,errors
  page.screenshot(path=f'/workspace/audit-wallet/{case}.png',full_page=True)
  print(json.dumps({'case':case,'width':width,'passed':True}),flush=True);ctx.close()
 browser.close()
