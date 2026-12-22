from unittest.mock import MagicMock, patch
import pytest
from flask import Flask, g
from app.services import ambassador_reports as reports
from app.services.ambassador_service import AmbassadorError


def database():
    db = MagicMock()
    db.rpc.return_value = {
        'profile': {'nickname': 'Peace', 'phone': '08012345678'},
        'ambassador': {'whatsapp_phone': '08087654321'},
        'metrics': {'signups': 3, 'orders': 2, 'shared_count': 1, 'assigned_count': 5, 'completion_rate': 20},
        'review': {'id': 'review', 'score': 46, 'level': 'active', 'signups_count': 999},
        'summary': {'level_label': 'Active', 'performance': {'hp': 100, 'wallet_credit': 500}},
        'exceptional': {},
    }
    db.table.return_value.insert.return_value.execute.return_value = [{'id': 'snapshot'}]
    return db


def test_report_uses_one_scoped_read_no_milestone_or_grant_calls_and_returns_snapshot_id():
    db = database()
    with Flask(__name__).test_request_context(headers={'X-Campus-ID': 'forged-campus'}):
        g.user_role = 'community_manager'; g.campus_id = 'own-campus'
        with patch('app.services.ambassador_service.build_review', side_effect=AssertionError('must not grant on read')):
            result = reports.monthly_report(db, 'ambassador', '2026-12', 'manager')
    db.rpc.assert_called_once_with('hg_ambassador_monthly_report_data', {
        'p_actor': 'manager', 'p_scope': 'own-campus', 'p_ambassador': 'ambassador', 'p_month': '2026-12'})
    assert result['report_id'] == 'snapshot'
    assert result['counted']['signups'] == 3
    assert result['earned']['wallet_credit'] == 500
    assert '1 shared of 5 assigned' in result['message']
    assert db.table.call_count == 1


@pytest.mark.parametrize('error,status', [('forbidden',403), ('not_found',404), ('range',400), ('unavailable',503)])
def test_failed_scoped_read_never_writes_or_returns_a_report(error,status):
    db = database(); db.rpc.return_value = {'error':error}
    with pytest.raises(AmbassadorError) as exc:
        reports.monthly_report(db,'ambassador','2026-12','actor')
    assert exc.value.status == status
    db.table.assert_not_called()


def test_missing_grade_does_not_invent_a_score_or_level():
    db=database();db.rpc.return_value['review']={};db.rpc.return_value['summary']={}
    result=reports.monthly_report(db,'ambassador','2026-12','actor')
    assert result['score'] is None and result['has_record'] is False


def test_saved_report_failure_still_allows_copy_without_fake_receipt():
    db=database();db.table.return_value.insert.return_value.execute.side_effect=RuntimeError('offline')
    result=reports.monthly_report(db,'ambassador','2026-12','actor')
    assert result['message'] and result['report_id'] is None


def test_grading_settings_are_batched_and_campus_values_win():
    from app.services import ambassador_service as svc
    from tests.test_ambassador_programme import MockDB
    db = MockDB()
    db.seed('system_settings', [
        {'key':'ambassador_score_signups_target','value':20,'campus_id':None},
        {'key':'ambassador_score_signups_target','value':4,'campus_id':'own'},
        {'key':'ambassador_score_signups_target','value':999,'campus_id':'foreign'},
        {'key':'ambassador_level_active','value':'NaN','campus_id':'own'},
    ])
    with Flask(__name__).test_request_context():
        g.campus_id='own'
        first=svc._score_targets(db)
        assert first['signups']==4 and first['active']==40
        assert svc._score_targets(db)==first
