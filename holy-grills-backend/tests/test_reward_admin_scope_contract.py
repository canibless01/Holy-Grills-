"""Exercise the real query interface and prevent service-role campus bypasses."""
from unittest.mock import Mock
import pytest
from flask import Flask
from app.db import SupabaseClient
from app.routes import admin

ACTOR='40000001-0000-4000-8000-000000000001'
RECIPIENT='40000001-0000-4000-8000-000000000002'
PROPOSAL='40000001-0000-4000-8000-000000000003'
CAMPUS='40000001-0000-4000-8000-000000000004'
FOREIGN='40000001-0000-4000-8000-000000000005'


def fixture(monkeypatch,*,role='admin',proposal_campus=CAMPUS,category='cash',missing=False):
    db=SupabaseClient('https://example.invalid','test-service','test-anon')
    db.auth_get_user=Mock(return_value={'id':ACTOR})
    reads=[]
    def get(url,**kwargs):
        params=kwargs.get('params',{});reads.append((url,params))
        if url.endswith('/profiles'):
            row={'id':ACTOR,'role':role,'campus_id':CAMPUS,'is_active':True}
            if params.get('id')=='eq.'+RECIPIENT:row={'id':RECIPIENT,'campus_id':proposal_campus}
        elif url.endswith('/hg_team_reward_proposals'):
            row=None if missing else {'id':PROPOSAL,'campus_id':proposal_campus,'category':category,'cash_amount':500 if category=='cash' else 0}
        elif url.endswith('/free_side_items'):
            row={'id':PROPOSAL,'campus_id':proposal_campus,'ingredient_cost':None}
            if kwargs.get('headers',{}).get('Accept')!='application/vnd.pgrst.object+json':row=[row]
        else:row=[]
        response=Mock(status_code=200,content=b'{}',headers={});response.json.return_value=row
        return response
    db._session.get=Mock(side_effect=get)
    patch_response=Mock(status_code=200,content=b'[]',headers={});patch_response.json.return_value=[{'id':PROPOSAL}]
    db._session.patch=Mock(return_value=patch_response)
    def rpc(name, params=None):
        if name=='hg_wallet_reward_report':
            return dict(issued_all_time=0,issued_period=0,in_circulation=0,net_spent=0,transferred=0)
        return {'paid':True}
    db.rpc=Mock(side_effect=rpc)
    monkeypatch.setattr(admin,'get_db',lambda:db)
    monkeypatch.setattr('app.middleware.auth.get_db',lambda:db)
    app=Flask(__name__);app.register_blueprint(admin.admin_bp,url_prefix='/api/admin')
    return app.test_client(),db,reads


def post(client,path,body=None):
    return client.post('/api/admin/'+path,json={} if body is None else body,headers={'Authorization':'Bearer audit-token'})


@pytest.mark.parametrize('category,rpc',[('cash','hg_approve_team_cash'),('hp','hg_approve_team_reward')])
def test_approve_uses_real_query_methods_and_dictionary_results(monkeypatch,category,rpc):
    client,db,_=fixture(monkeypatch,category=category)
    response=post(client,f'team-rewards/{PROPOSAL}/approve')
    assert response.status_code==200,response.data
    assert db.rpc.call_args.args[0]==rpc


@pytest.mark.parametrize('action',['approve','mark-paid','decline'])
def test_foreign_campus_admin_never_reaches_reward_mutation(monkeypatch,action):
    client,db,_=fixture(monkeypatch,proposal_campus=FOREIGN)
    response=post(client,f'team-rewards/{PROPOSAL}/{action}')
    assert response.status_code in (403,404),response.data
    db.rpc.assert_not_called()


@pytest.mark.parametrize('action',['approve','mark-paid','decline'])
def test_missing_proposal_does_not_reach_rpc(monkeypatch,action):
    client,db,_=fixture(monkeypatch,missing=True)
    assert post(client,f'team-rewards/{PROPOSAL}/{action}').status_code==404
    db.rpc.assert_not_called()


def test_super_admin_can_act_across_campuses(monkeypatch):
    client,db,_=fixture(monkeypatch,role='super_admin',proposal_campus=FOREIGN)
    assert post(client,f'team-rewards/{PROPOSAL}/approve').status_code==200
    assert db.rpc.call_args.args[0]=='hg_approve_team_cash'


def test_false_string_does_not_mark_cash_paid(monkeypatch):
    client,db,_=fixture(monkeypatch)
    assert post(client,f'team-rewards/{PROPOSAL}/approve',{'paid':'false'}).status_code==200
    assert db.rpc.call_args.args[1]['p_paid'] is False


@pytest.mark.parametrize('paid',[[],{},1,'yes'])
def test_invalid_paid_flag_is_rejected(monkeypatch,paid):
    client,db,_=fixture(monkeypatch)
    assert post(client,f'team-rewards/{PROPOSAL}/approve',{'paid':paid}).status_code==400
    db.rpc.assert_not_called()


def test_ledger_cannot_attribute_a_campus_reward_to_a_foreign_profile(monkeypatch):
    client,db,_=fixture(monkeypatch,proposal_campus=FOREIGN)
    response=post(client,'rewards/ledger',{'category':'hp','recipient_id':RECIPIENT,'hp':50})
    assert response.status_code in (403,404),response.data
    db.rpc.assert_not_called()


def test_cost_update_cannot_change_another_campuss_catalogue(monkeypatch):
    client,db,_=fixture(monkeypatch,proposal_campus=FOREIGN)
    response=client.put('/api/admin/rewards/free-side-costs',json={'items':[{'id':PROPOSAL,'ingredient_cost':100}]},headers={'Authorization':'Bearer audit-token'})
    assert response.status_code==200
    assert not response.get_json()['updated']
    db._session.patch.assert_not_called()


def test_ledger_sublists_share_the_summary_scope_and_real_expiry_values(monkeypatch):
    client,db,reads=fixture(monkeypatch)
    response=client.get('/api/admin/rewards/ledger?month=2026-12',headers={'Authorization':'Bearer audit-token'})
    assert response.status_code==200,response.data
    params={url.rsplit('/',1)[-1]:value for url,value in reads if not url.endswith('/profiles')}
    assert params['hg_reward_expenditure']['campus_id']=='eq.'+CAMPUS
    assert params['ambassador_meal_discounts']['owner.campus_id']=='eq.'+CAMPUS
    credit_reads=[value for url,value in reads if url.endswith('/free_side_credits')]
    assert any(value.get('campus_id')=='eq.'+CAMPUS for value in credit_reads)
    assert any(value.get('campus_id')=='is.null' and value.get('owner.campus_id')=='eq.'+CAMPUS for value in credit_reads)
    assert CAMPUS in str(params['free_side_items']['or'])
    assert 'expires_at.is.null' in str(params['free_side_credits']['or'])
    assert 'now()' not in str(params)


@pytest.mark.parametrize('action',['approve','mark-paid','decline'])
@pytest.mark.parametrize('body',[[],['not an object'],42])
def test_reward_actions_reject_non_object_bodies(monkeypatch,action,body):
    client,db,_=fixture(monkeypatch)
    assert post(client,f'team-rewards/{PROPOSAL}/{action}',body).status_code==400
    db.rpc.assert_not_called()


def test_own_campus_cost_update_keeps_its_scope_on_the_write(monkeypatch):
    client,db,_=fixture(monkeypatch)
    response=client.put('/api/admin/rewards/free-side-costs',json={'items':[{'id':PROPOSAL,'ingredient_cost':100}]},headers={'Authorization':'Bearer audit-token'})
    assert response.status_code==200,response.data
    assert response.get_json()['updated']==[PROPOSAL]
    assert db._session.patch.call_args.kwargs['params']['campus_id']=='eq.'+CAMPUS


@pytest.mark.parametrize('helper',['outstanding','pending_ingredient_costs','ledger_entries'])
def test_unavailable_report_sections_never_masquerade_as_zero(helper):
    from app.services import reward_ledger
    db=Mock()
    db.table.side_effect=RuntimeError('offline')
    with pytest.raises(reward_ledger.LedgerError) as error:
        getattr(reward_ledger,helper)(db)
    assert error.value.status==503


@pytest.mark.parametrize('amount',[float('nan'),float('inf'),float('-inf')])
def test_manual_reward_rejects_nonfinite_amount_before_writing(amount):
    from app.services import reward_ledger
    db=Mock()
    with pytest.raises(reward_ledger.LedgerError):
        reward_ledger.record_manual(db,ACTOR,category='hp',recipient_id=RECIPIENT,amount=amount)
    db.rpc.assert_not_called()


def test_persisted_ambassador_score_returns_the_real_rpc_receipt():
    from app.services import ambassador_service
    db=SupabaseClient('https://example.invalid','test-service','test-anon')
    receipt={'score':75,'level':'strong_impact'}
    response=Mock(status_code=200,content=b'{}');response.json.return_value=receipt
    db._session.post=Mock(return_value=response)
    assert ambassador_service.persist_review_score(db,ACTOR,'2026-12')==receipt
    db._session.post.assert_called_once()
    assert db._session.post.call_args.kwargs['json']=={'p_ambassador':ACTOR,'p_month':'2026-12'}
