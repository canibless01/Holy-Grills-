"""Execute Celery's real eager retry path, with no broker or provider traffic."""
from unittest.mock import Mock, patch
import pytest
from flask import Flask
from requests.exceptions import ReadTimeout
from app.tasks import scheduled

JOBS = [
    ('birthday_hp_awards', 'app.services.birthdays.process_birthdays', 3),
    ('ambassador_promo_reminder', 'app.services.ambassador_service.send_promo_completion_reminders', 2),
    ('monthly_birthday_report', 'app.services.birthdays.queue_monthly_report', 2),
]

@pytest.mark.parametrize('name,target,limit', JOBS)
def test_transport_failure_retries_and_logs_recovery(name, target, limit):
    task = getattr(scheduled, name)
    with patch('app.tasks.celery_app._worker_flask_app', return_value=Flask('retry-fixture')), \
         patch.object(scheduled, 'get_db', return_value=Mock()), \
         patch.object(scheduled, '_log_cron_execution') as log, \
         patch(target, side_effect=[ReadTimeout('interrupted database read'), {'recovered': True}]) as service:
        assert task.apply(throw=False).get(propagate=True) == {'recovered': True}
    assert service.call_count == 2
    assert [call.args[1] for call in log.call_args_list] == ['failed', 'success']

@pytest.mark.parametrize('name,target,limit', JOBS)
def test_persistent_failure_stops_at_configured_limit(name, target, limit):
    task = getattr(scheduled, name)
    with patch('app.tasks.celery_app._worker_flask_app', return_value=Flask('retry-fixture')), \
         patch.object(scheduled, 'get_db', return_value=Mock()), \
         patch.object(scheduled, '_log_cron_execution') as log, \
         patch(target, side_effect=ReadTimeout('database unavailable')) as service:
        with pytest.raises(ReadTimeout):
            task.apply(throw=False).get(propagate=True)
    assert service.call_count == limit + 1
    assert len(log.call_args_list) == limit + 1
    assert all(call.args[1] == 'failed' for call in log.call_args_list)
