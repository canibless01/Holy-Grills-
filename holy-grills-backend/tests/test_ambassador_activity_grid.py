from unittest.mock import MagicMock,patch
import pytest
from flask import Flask
from app.services import ambassador_activity as service
from app.services.ambassador_service import AmbassadorError
from app.routes import ambassadors
from app.middleware import auth
C='11111111-1111-4111-8111-111111111111';U='22222222-2222-4222-8222-222222222222';A='33333333-3333-4333-8333-333333333333';R='44444444-4444-4444-8444-444444444444'
CHANGE={'id':A,'status':'seen','expected_status':'pending','expected_updated_at':'2026-12-01T08:00:00Z'}


def test_read_is_one_scoped_call_with_a_normalised_week():
 db=MagicMock();db.rpc.return_value={'people':[]}
 assert service.activity(db,U,C,'2026-12-02')=={'people':[]}
 db.rpc.assert_called_once_with('hg_ambassador_activity_grid',{'p_actor':U,'p_scope':C,'p_week':'2026-11-30','p_action':'read','p_request':None,'p_changes':[]})
 db.table.assert_not_called()


@pytest.mark.parametrize('changes',[[],[CHANGE,CHANGE],[{**CHANGE,'id':'bad'}],[{**CHANGE,'status':'invalid'}],[{**CHANGE,'expected_updated_at':None}],[{**CHANGE,'unexpected':True}]])
def test_bad_batches_fail_before_database(changes):
 db=MagicMock()
 with pytest.raises(AmbassadorError):service.activity(db,U,C,'2026-11-30',changes,R)
 db.rpc.assert_not_called()


@pytest.mark.parametrize('error,status',[('forbidden',403),('stale',409),('conflict',409),('future',400)])
def test_database_denials_do_not_become_success(error,status):
 db=MagicMock();db.rpc.return_value={'error':error}
 with pytest.raises(AmbassadorError) as exc:service.activity(db,U,C,'2026-11-30',[CHANGE],R)
 assert exc.value.status==status


def test_interrupted_transport_is_a_retryable_503():
 db=MagicMock();db.rpc.side_effect=RuntimeError('private transport details')
 with pytest.raises(AmbassadorError) as exc:service.activity(db,U,C)
 assert exc.value.status==503 and 'private' not in str(exc.value)


@pytest.mark.parametrize('role',['student','rider','kitchen','event_organizer','community_manager','admin','super_admin'])
@pytest.mark.parametrize('method',['GET','POST'])
def test_real_middleware_and_forged_scope(role,method):
 app=Flask(__name__);app.register_blueprint(ambassadors.ambassadors_bp,url_prefix='/ambassadors')
 db=MagicMock();db.auth_get_user.return_value={'id':U}
 db.table.return_value.select.return_value.eq.return_value.single.return_value.execute.return_value={'id':U,'role':role,'campus_id':C,'is_active':True}
 db.rpc.return_value={'people':[]} if method=='GET' else {'saved':1}
 foreign='99999999-9999-4999-8999-999999999999'
 with patch.object(auth,'get_db',return_value=db),patch.object(ambassadors,'get_db',return_value=db):
  body={'week':'2026-11-30','request_id':R,'changes':[CHANGE]} if method=='POST' else None
  response=app.test_client().open('/ambassadors/staff/activity-grid?week=2026-11-30',method=method,json=body,headers={'Authorization':'Bearer fixture','X-Campus-ID':foreign})
 if role not in ('admin','super_admin','community_manager'):
  assert response.status_code==403;db.rpc.assert_not_called()
 else:
  assert response.status_code==200
  assert db.rpc.call_args.args[1]['p_scope']==(foreign if role=='super_admin' else C)
  assert db.rpc.call_args.args[1]['p_actor']==U


def test_case_variants_of_the_same_assignment_are_duplicates():
 db=MagicMock();id='abcdefab-cdef-4abc-8abc-abcdefabcdef'
 with pytest.raises(AmbassadorError):service.activity(db,U,C,'2026-11-30',[{**CHANGE,'id':id},{**CHANGE,'id':id.upper()}],R)
 db.rpc.assert_not_called()
