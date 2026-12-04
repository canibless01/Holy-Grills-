from unittest.mock import Mock
import pytest
from flask import Flask
from app.db import SupabaseClient
from app.routes import engagement
A='ce770001-0000-4000-8000-000000000001';B='ce770001-0000-4000-8000-000000000002';U='ce770002-0000-4000-8000-000000000001'


def client(monkeypatch,role='admin'):
 db=SupabaseClient('https://example.invalid','fixture','fixture');db.auth_get_user=Mock(return_value={'id':U})
 response=Mock(status_code=200,content=b'{}');response.json.return_value={'id':U,'role':role,'campus_id':A,'is_active':True}
 db._session.get=Mock(return_value=response);db.rpc=Mock(return_value={'streak_total':0,'birthdays':[]})
 monkeypatch.setattr(engagement,'get_db',lambda:db);monkeypatch.setattr('app.middleware.auth.get_db',lambda:db)
 app=Flask('community-routes');app.register_blueprint(engagement.engagement_bp,url_prefix='/api/engagement')
 return app.test_client(),db


def test_actor_scope_month_and_bound_are_server_bound(monkeypatch):
 c,db=client(monkeypatch)
 r=c.get('/api/engagement/community?month=2026-12&birth_offset=50&p_actor=spoof',headers={'Authorization':'Bearer fixture'})
 assert r.status_code==200
 assert db.rpc.call_args.args[1]=={'p_actor':U,'p_scope':A,'p_month':'2026-12-01','p_birth_offset':50,'p_streak_offset':0,'p_limit':50}


@pytest.mark.parametrize('role',['student','community_manager','team_member','kitchen','rider'])
def test_personal_rosters_require_financial_admin(monkeypatch,role):
 c,db=client(monkeypatch,role)
 assert c.get('/api/engagement/community',headers={'Authorization':'Bearer fixture'}).status_code==403
 db.rpc.assert_not_called()


def test_campus_admin_header_cannot_change_assigned_scope(monkeypatch):
 c,db=client(monkeypatch)
 assert c.get('/api/engagement/community',headers={'Authorization':'Bearer fixture','X-Campus-ID':B}).status_code==200
 assert db.rpc.call_args.args[1]['p_scope']==A


def test_super_admin_selected_scope_reaches_database(monkeypatch):
 c,db=client(monkeypatch,'super_admin')
 assert c.get('/api/engagement/community',headers={'Authorization':'Bearer fixture','X-Campus-ID':B}).status_code==200
 assert db.rpc.call_args.args[1]['p_scope']==B


@pytest.mark.parametrize('query',['month=2026-13','month=2026-2','month=garbage','birth_offset=-1','streak_offset=oops'])
def test_invalid_filters_do_not_reach_database(monkeypatch,query):
 c,db=client(monkeypatch)
 assert c.get('/api/engagement/community?'+query,headers={'Authorization':'Bearer fixture'}).status_code==400
 db.rpc.assert_not_called()
