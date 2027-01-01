from datetime import date,datetime,timezone
from unittest.mock import MagicMock,patch
import pytest
from flask import Flask
from app.services.menu_schedule import available_on_day,fulfilment_day,validate_weekdays
from app.services import order_service
from app.routes import menu
from app.middleware import auth
from tests import test_checkout_quote as quote_fixtures
from tests.test_checkout_quote import CAMPUS,MEAL

@pytest.mark.parametrize('value',[[],[0],[8],[True],[1,1],['6'],'weekend',{},[None]])
def test_bad_weekday_inputs_are_rejected(value):
    with pytest.raises(ValueError):validate_weekdays(value)


def test_weekend_days_and_everyday_defaults():
    assert validate_weekdays([7,6])==[6,7]
    assert validate_weekdays(None) is None
    assert available_on_day({},date(2026,12,7))
    assert available_on_day({'available_weekdays':[6,7]},date(2026,12,12))
    assert not available_on_day({'available_weekdays':[6,7]},date(2026,12,7))


def test_fulfilment_day_uses_lagos_date_including_utc_boundary():
    assert fulfilment_day({'is_scheduled':True,'scheduled_for':'2026-12-11T23:30:00Z'})==date(2026,12,12)
    assert fulfilment_day({'is_scheduled':True,'scheduled_date':'2026-12-12'})==date(2026,12,12)
    assert fulfilment_day({},'2026-12-12T08:00:00+01:00')==date(2026,12,12)


class TestWeekdayQuotes:
    setup_method = quote_fixtures.CheckoutQuoteTests.setUp
    calculate = quote_fixtures.CheckoutQuoteTests.calculate
    def test_weekend_cart_can_quote_selected_saturday_but_not_monday(self):
        self.db.rows['menu_item_availability']=[{'menu_item_id':MEAL,'campus_id':CAMPUS,'is_available':True,'available_weekdays':[6]}]
        payload={**self.payload,'is_scheduled':True,'scheduled_date':'2026-12-12'}
        assert self.calculate(payload=payload)['total_amount']>0
        with pytest.raises(ValueError,match='selected delivery day'):
            self.calculate(payload={**payload,'scheduled_date':'2026-12-14'})


@pytest.mark.parametrize('role',['student','rider','community_manager','kitchen','admin','super_admin'])
def test_real_availability_handler_roles_and_campus_scoping(role):
    app=Flask(__name__);app.register_blueprint(menu.menu_bp,url_prefix='/menu')
    userdb=MagicMock();staff=MagicMock();q=userdb.table.return_value
    for method in ('select','eq','single'):getattr(q,method).return_value=q
    q.execute.return_value={'id':MEAL,'campus_id':CAMPUS,'deleted_at':None}
    q.upsert.return_value=[{'menu_item_id':MEAL,'campus_id':CAMPUS,'available_weekdays':[6]}]
    staff.auth_get_user.return_value={'id':MEAL}
    staff.table.return_value.select.return_value.eq.return_value.single.return_value.execute.return_value={'id':MEAL,'role':role,'campus_id':CAMPUS,'is_active':True}
    foreign='99999999-9999-4999-8999-999999999999'
    with patch.object(auth,'get_db',return_value=staff),patch.object(menu,'get_user_client',return_value=userdb):
        response=app.test_client().patch('/menu/items/'+MEAL+'/availability',json={'available_weekdays':[6],'campus_id':foreign},headers={'Authorization':'Bearer local','X-Campus-ID':foreign})
    if role not in ('admin','super_admin','kitchen'):
        assert response.status_code==403;q.upsert.assert_not_called()
    elif role=='super_admin':
        # A campus-local parent cannot be edited as if it belonged to another campus.
        assert response.status_code==404;q.upsert.assert_not_called()
    else:
        assert response.status_code==200
        assert q.upsert.call_args.args[0]['campus_id']==CAMPUS


def test_database_weekday_error_is_customer_readable():
    assert 'available delivery day' in order_service._normalize_rpc_error('menu_item_weekday_unavailable')
