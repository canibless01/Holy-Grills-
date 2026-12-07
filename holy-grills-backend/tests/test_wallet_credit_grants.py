from unittest.mock import Mock
import pytest
from flask import Flask
from app.db import SupabaseClient
from app.routes import admin_wallet_grants
from app.services import wallet_credit_grants
A='cc770001-0000-4000-8000-000000000001';B='cc770001-0000-4000-8000-000000000002'
ACTOR='cc770002-0000-4000-8000-000000000001';USER='cc770002-0000-4000-8000-000000000002';INTENT='cc770003-0000-4000-8000-000000000001'


def setup(monkeypatch,role='admin',recipient_campus=A):
 db=SupabaseClient('https://example.invalid','test-service','test-anon');db.auth_get_user=Mock(return_value={'id':ACTOR})
 def get(url,**kwargs):
  recipient=kwargs.get('params',{}).get('id')=='eq.'+USER
  value={'id':USER if recipient else ACTOR,'role':'student' if recipient else role,'campus_id':recipient_campus if recipient else A,'is_active':True}
  result=Mock(status_code=200,content=b'{}',headers={});result.json.return_value=value;return result
 db._session.get=Mock(side_effect=get);db.rpc=Mock(return_value={'id':INTENT,'transaction_id':INTENT,'replayed':False})
 monkeypatch.setattr(admin_wallet_grants,'get_db',lambda:db);monkeypatch.setattr('app.middleware.auth.get_db',lambda:db)
 app=Flask(__name__);app.register_blueprint(admin_wallet_grants.admin_wallet_grants_bp,url_prefix='/api/admin')
 return app.test_client(),db


def post(client,**changes):
 return client.post(f'/api/admin/users/{USER}/wallet-grants',json={'request_id':INTENT,'recipient_id':USER,'amount':125.01,'reason':'Verified contribution',**changes},headers={'Authorization':'Bearer fixture'})


def test_general_user_grant_binds_actor_recipient_and_source(monkeypatch):
 client,db=setup(monkeypatch)
 assert post(client,p_actor=USER,p_source='topup').status_code==201
 args=db.rpc.call_args.args[1]
 assert args['p_actor']==ACTOR and args['p_user']==USER and args['p_source']=='manual'
 assert args['p_request']==INTENT and args['p_amount']==125.01


@pytest.mark.parametrize('role',['student','community_manager','rider','kitchen','team_member'])
def test_nonfinancial_roles_cannot_grant_money(monkeypatch,role):
 client,db=setup(monkeypatch,role)
 assert post(client).status_code==403
 db.rpc.assert_not_called()


def test_campus_admin_cannot_grant_to_foreign_user(monkeypatch):
 client,db=setup(monkeypatch,recipient_campus=B)
 assert post(client).status_code==403
 db.rpc.assert_not_called()


def test_super_admin_all_campuses_can_grant_to_foreign_user(monkeypatch):
 client,db=setup(monkeypatch,'super_admin',B)
 assert post(client).status_code==201
 assert db.rpc.call_args.args[1]['p_user']==USER


@pytest.mark.parametrize('value',[0,-1,True,125.001,float('inf'),float('nan'),1000001])
def test_invalid_money_never_reaches_the_rpc(monkeypatch,value):
 client,db=setup(monkeypatch)
 assert post(client,amount=value).status_code==400
 db.rpc.assert_not_called()


def test_recipient_cannot_change_under_the_same_request_body(monkeypatch):
 client,db=setup(monkeypatch)
 assert post(client,recipient_id=ACTOR).status_code==400
 db.rpc.assert_not_called()


@pytest.mark.parametrize('reason',['','x'*501,[],{}])
def test_reason_is_required_and_bounded(monkeypatch,reason):
 client,db=setup(monkeypatch)
 assert post(client,reason=reason).status_code==400
 db.rpc.assert_not_called()


def test_unknown_or_changed_reward_intents_are_conflicts():
 assert wallet_credit_grants.database_error(Exception('wallet_reward_intent_conflict'))[1]==409
 assert wallet_credit_grants.database_error(Exception('wallet_reward_terms_changed'))[1]==409


def recognition_client(monkeypatch, role):
 from app.routes import ambassadors
 client,db=setup(monkeypatch,role)
 monkeypatch.setattr(ambassadors,'get_db',lambda:db)
 app=Flask('recognition-boundary')
 app.register_blueprint(ambassadors.ambassadors_bp,url_prefix='/api/ambassadors')
 return app.test_client(),db


@pytest.mark.parametrize('role',['admin','community_manager','student','team_member'])
def test_only_super_admin_can_change_global_recognition_wallet_defaults(monkeypatch,role):
 client,db=recognition_client(monkeypatch,role)
 response=client.put('/api/ambassadors/staff/recognition-types/outstanding/wallet',json={'wallet_credit':25},headers={'Authorization':'Bearer fixture'})
 assert response.status_code==403
 db.rpc.assert_not_called()


def test_stale_global_default_returns_conflict_not_server_error(monkeypatch):
 from app.db import SupabaseError
 client,db=recognition_client(monkeypatch,'super_admin')
 db.rpc.side_effect=SupabaseError('wallet_reward_terms_changed')
 response=client.put('/api/ambassadors/staff/recognition-types/outstanding/wallet',json={'wallet_credit':25,'expected_updated_at':'2026-12-01T12:00:00Z'},headers={'Authorization':'Bearer fixture'})
 assert response.status_code==409
 assert db.rpc.call_args.args[1]['p_actor']==ACTOR


def test_another_winner_for_the_same_recognition_is_a_conflict():
 assert wallet_credit_grants.database_error(Exception('duplicate key uq_amb_recognition_month'))[1]==409
