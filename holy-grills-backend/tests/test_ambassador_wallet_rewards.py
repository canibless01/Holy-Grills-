"""Money-facing input contracts and role/campus boundaries for wallet perks."""
from unittest.mock import Mock
import pytest
from flask import Flask
from app.db import SupabaseClient
from app.services import ambassador_wallet_rewards as rewards, ambassador_service as svc
from app.routes import ambassadors

ACTOR='ca770002-0000-4000-8000-000000000001'
USER='ca770002-0000-4000-8000-000000000002'
CAMPUS='ca770001-0000-4000-8000-000000000001'
OTHER='ca770001-0000-4000-8000-000000000002'
VALUES=dict(hp_amount=100,free_sides=1,meal_discount=500,wallet_credit=250,validity_days=60,is_active=True)

@pytest.mark.parametrize('key,value', [('wallet_credit',-1),('wallet_credit',True),('wallet_credit',float('nan')),('wallet_credit',float('inf')),('wallet_credit',0.001),('wallet_credit',1000001),('hp_amount',1.2),('free_sides',21),('validity_days',0),('validity_days',1.5),('is_active','true')])
def test_invalid_package_terms_are_rejected_before_a_write(key,value):
    db=Mock()
    with pytest.raises(ValueError):
        rewards.save_package(db,ACTOR,CAMPUS,'active',{**VALUES,key:value},None)
    db.rpc.assert_not_called()


def test_package_preserves_exact_cent_values_and_zero_components():
    result=rewards.package_values({**VALUES,'wallet_credit':'250.01','meal_discount':0})
    assert result['wallet_credit']==250.01 and result['meal_discount']==0


def fixture(monkeypatch, role='admin'):
    db=SupabaseClient('https://example.invalid','test-service','test-anon')
    db.auth_get_user=Mock(return_value={'id':ACTOR})
    def get(url,**kwargs):
        result={'id':ACTOR,'role':role,'campus_id':CAMPUS,'is_active':True} if url.endswith('/profiles') else []
        response=Mock(status_code=200,content=b'{}',headers={});response.json.return_value=result
        return response
    db._session.get=Mock(side_effect=get)
    db.rpc=Mock(return_value={'id':'package',**VALUES})
    monkeypatch.setattr(ambassadors,'get_db',lambda:db)
    monkeypatch.setattr('app.middleware.auth.get_db',lambda:db)
    app=Flask(__name__);app.register_blueprint(ambassadors.ambassadors_bp,url_prefix='/api/ambassadors')
    return app.test_client(),db


@pytest.mark.parametrize('role',['student','community_manager','rider','kitchen'])
def test_nonfinancial_roles_cannot_configure_packages(monkeypatch,role):
    client,db=fixture(monkeypatch,role)
    result=client.put('/api/ambassadors/staff/packages/active',json={'values':VALUES},headers={'Authorization':'Bearer audit'})
    assert result.status_code==403
    db.rpc.assert_not_called()


def test_admin_package_write_uses_authenticated_actor_and_campus(monkeypatch):
    client,db=fixture(monkeypatch)
    result=client.put('/api/ambassadors/staff/packages/active',json={'values':VALUES},headers={'Authorization':'Bearer audit'})
    assert result.status_code==200,result.data
    assert db.rpc.call_args.args[1]['p_actor']==ACTOR
    assert db.rpc.call_args.args[1]['p_campus']==CAMPUS


def test_campus_admin_header_cannot_redirect_a_write_to_foreign_campus(monkeypatch):
    client,db=fixture(monkeypatch)
    result=client.put('/api/ambassadors/staff/packages/active',json={'values':VALUES},headers={'Authorization':'Bearer audit','X-Campus-ID':OTHER})
    assert result.status_code==200,result.data
    assert db.rpc.call_args.args[1]['p_campus']==CAMPUS


def test_super_admin_global_configuration_has_explicit_null_scope(monkeypatch):
    client,db=fixture(monkeypatch,'super_admin')
    result=client.put('/api/ambassadors/staff/packages/active',json={'values':VALUES},headers={'Authorization':'Bearer audit','X-Admin-Scope':'all'})
    assert result.status_code==200,result.data
    assert db.rpc.call_args.args[1]['p_campus'] is None


def test_wallet_grant_uses_atomic_reward_path_without_topup_processing(monkeypatch):
    db=Mock();db.rpc.return_value={'id':USER,'wallet_transaction_id':ACTOR}
    monkeypatch.setattr(svc,'_active_ambassador',lambda *_:{'profile_id':USER,'campus_id':CAMPUS})
    monkeypatch.setattr(svc,'audit',Mock());monkeypatch.setattr(svc,'_wake_grant_notices',Mock())
    result=svc.issue_grant(db,{'id':ACTOR},ambassador_id=USER,category='wallet_credit',amount=250.01,reason='Monthly contribution',month='2026-12')
    assert result['wallet_transaction_id']==ACTOR
    db.rpc.assert_called_once()
    fn,params=db.rpc.call_args.args
    assert fn=='hg_issue_ambassador_grant_atomic'
    assert params['p_category']=='wallet_credit' and params['p_amount']==250.01
    assert params['p_validity_days'] is None and params['p_uses']==1


def test_operations_wallet_report_uses_the_exact_report_window():
    db=Mock();db.rpc.return_value=dict(issued_period=100,net_spent_period=25,in_circulation=75)
    lines=rewards.operations_lines(db,{'campus_id':CAMPUS,'payload':{'period_start':'2026-12-01T20:00:00Z','period_end':'2026-12-02T20:00:00Z'}})
    assert '100.00' in lines[0] and '75.00' in lines[0]
    assert db.rpc.call_args.args[1]['p_start']=='2026-12-01T20:00:00Z'
    assert db.rpc.call_args.args[1]['p_end']=='2026-12-02T20:00:00Z'


@pytest.mark.parametrize('value',[None,{},dict(issued_all_time=0,issued_period=0,in_circulation=float('nan'),net_spent=0,transferred=0)])
def test_incomplete_financial_reports_are_not_silent_zero(value):
    from app.services.reward_ledger import LedgerError
    db=Mock();db.rpc.return_value=value
    with pytest.raises(LedgerError) as error:
        rewards.report(db,CAMPUS,'2026-12')
    assert error.value.status==503



def test_default_reward_month_follows_lagos_at_the_utc_month_boundary(monkeypatch):
    from datetime import datetime, timezone
    from app.utils import tz
    class Frozen(datetime):
        @classmethod
        def now(cls, zone=None):
            return datetime(2026,11,30,23,30,tzinfo=timezone.utc)
    monkeypatch.setattr(tz,'datetime',Frozen)
    assert svc.current_month()=='2026-12'
