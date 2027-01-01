from unittest.mock import Mock
from urllib.parse import urlparse, parse_qs
import pytest
from flask import Flask
from requests.exceptions import ReadTimeout
from app.db import SupabaseClient
from app.routes import customer_outreach as routes
from app.services.customer_outreach import personalize, validate_template, run
from app.messages import MSG

A='ce880001-0000-4000-8000-000000000001';B='ce880001-0000-4000-8000-000000000002'
U='ce880002-0000-4000-8000-000000000001';P='ce880002-0000-4000-8000-000000000002';R='ce880003-0000-4000-8000-000000000001'

def client(monkeypatch, role='community_manager'):
    db=SupabaseClient('https://example.invalid','fixture','fixture');db.auth_get_user=Mock(return_value={'id':U})
    response=Mock(status_code=200,content=b'{}');response.json.return_value={'id':U,'role':role,'campus_id':A,'is_active':True}
    db._session.get=Mock(return_value=response);db.rpc=Mock(return_value={'people':[],'template':MSG.CUSTOMER_WELCOME_TEMPLATE})
    monkeypatch.setattr(routes,'get_db',lambda:db);monkeypatch.setattr('app.middleware.auth.get_db',lambda:db)
    app=Flask('customer-outreach');app.register_blueprint(routes.customer_outreach_bp,url_prefix='/api/engagement/customers')
    return app.test_client(),db

@pytest.mark.parametrize('role',['student','rider','kitchen','event_organizer'])
def test_customer_phone_list_is_staff_only(monkeypatch,role):
    c,db=client(monkeypatch,role)
    assert c.get('/api/engagement/customers',headers={'Authorization':'Bearer fixture'}).status_code==403
    db.rpc.assert_not_called()

@pytest.mark.parametrize('role',['community_manager','admin'])
def test_campus_header_cannot_change_staff_scope(monkeypatch,role):
    c,db=client(monkeypatch,role)
    assert c.get('/api/engagement/customers?q=Blessing&view=shared',headers={'Authorization':'Bearer fixture','X-Campus-ID':B}).status_code==200
    args=db.rpc.call_args.args[1]
    assert args['p_scope']==A and args['p_actor']==U and args['p_data']=={'view':'shared','q':'Blessing'}

def test_super_admin_uses_selected_campus(monkeypatch):
    c,db=client(monkeypatch,'super_admin')
    c.get('/api/engagement/customers',headers={'Authorization':'Bearer fixture','X-Campus-ID':B})
    assert db.rpc.call_args.args[1]['p_scope']==B

@pytest.mark.parametrize('query',['view=all','after_at=garbage&after_id='+P,'after_at=2026-12-01T00:00:00&after_id='+P,'after_id='+P])
def test_invalid_cursors_do_not_read_database(monkeypatch,query):
    c,db=client(monkeypatch)
    assert c.get('/api/engagement/customers?'+query,headers={'Authorization':'Bearer fixture'}).status_code==400
    db.rpc.assert_not_called()

def test_share_is_actor_bound_and_returns_encoded_direct_message(monkeypatch):
    c,db=client(monkeypatch)
    db.rpc.return_value={'id':P,'phone':'2348012345678','full_name':'Blessing Oluwasegun','nickname':'Kani','template':MSG.CUSTOMER_WELCOME_TEMPLATE}
    r=c.post(f'/api/engagement/customers/{P}/share',json={'request_id':R,'p_actor':P,'campus_id':B},headers={'Authorization':'Bearer fixture'})
    assert r.status_code==200
    args=db.rpc.call_args.args[1];assert args['p_actor']==U and args['p_scope']==A and args['p_data']=={'user_id':P,'request_id':R}
    url=urlparse(r.json['url']);assert url.netloc=='wa.me' and url.path=='/2348012345678'
    assert parse_qs(url.query)['text'][0].startswith('Hey Blessing! 👋❤️')
    assert '{{first_name}}' not in r.json['message']

@pytest.mark.parametrize('template',['Hello {{password}}','Hello {name}','Hello {{name.__class__}}','',None])
def test_invalid_template_never_mutates(monkeypatch,template):
    c,db=client(monkeypatch)
    r=c.put('/api/engagement/customers/template',json={'template':template},headers={'Authorization':'Bearer fixture'})
    assert r.status_code==400;db.rpc.assert_not_called()

def test_template_save_preserves_compare_timestamp(monkeypatch):
    c,db=client(monkeypatch);stamp='2026-12-07T09:00:00+00:00'
    r=c.put('/api/engagement/customers/template',json={'template':'Hello {{nickname}}','expected_updated_at':stamp},headers={'Authorization':'Bearer fixture'})
    assert r.status_code==200 and db.rpc.call_args.args[1]['p_data']['expected_updated_at']

def test_restore_requires_expected_version(monkeypatch):
    c,db=client(monkeypatch)
    r=c.post(f'/api/engagement/customers/{P}/restore',json={'request_id':R},headers={'Authorization':'Bearer fixture'})
    assert r.status_code==400;db.rpc.assert_not_called()

@pytest.mark.parametrize('error,status',[('forbidden',403),('changed',409),('already_shared',409),('phone',400),('campus_required',400)])
def test_database_errors_remain_actionable(monkeypatch,error,status):
    c,db=client(monkeypatch);db.rpc.return_value={'error':error}
    assert c.post(f'/api/engagement/customers/{P}/share',json={'request_id':R},headers={'Authorization':'Bearer fixture'}).status_code==status

def test_timeout_is_not_reported_as_shared(monkeypatch):
    c,db=client(monkeypatch);db.rpc.side_effect=ReadTimeout()
    assert c.post(f'/api/engagement/customers/{P}/share',json={'request_id':R},headers={'Authorization':'Bearer fixture'}).status_code==503

def test_personalization_is_single_pass_and_has_fallbacks():
    template='{{first_name}} / {{name}} / {{nickname}}'
    assert personalize(template,{'full_name':'Ada Lovelace','nickname':'AdaL'})=='Ada / Ada Lovelace / AdaL'
    assert personalize('{{nickname}}',{'full_name':'Ada Lovelace'})=='Ada'
    assert personalize('{{first_name}}',{})=='friend'
    assert personalize('{{first_name}}',{'full_name':'{{nickname}} User','nickname':'Wrong'})=='{{nickname}}'
    assert validate_template(MSG.CUSTOMER_WELCOME_TEMPLATE)==MSG.CUSTOMER_WELCOME_TEMPLATE
