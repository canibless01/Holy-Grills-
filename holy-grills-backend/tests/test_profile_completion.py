"""Progressive profiling contracts: what counts as complete, and the order gate.

Signup collects identity only, so these two things must agree forever:
  * `app/services/profile_completion.py` decides what is missing,
  * `POST /api/orders` refuses a student order until nothing is missing.

Run: python -m unittest tests.test_profile_completion
"""
import inspect
import unittest
from unittest.mock import MagicMock, patch

from flask import Flask, g

from app.routes import orders
from app.services import auth_service
from app.services.profile_completion import missing_profile_fields, profile_is_complete
from app.messages import MSG

COMPLETE = {
    "role": "student",
    "department": "Computer Science",
    "department_id": "11111111-1111-4111-8111-111111111111",
    "academic_level": "300L",
    "academic_level_id": "22222222-2222-4222-8222-222222222222",
    "date_of_birth": "2004-05-01",
}
USER_ID = "33333333-3333-4333-8333-333333333333"


class MissingFieldsTests(unittest.TestCase):
    def test_complete_profile_has_no_gaps(self):
        self.assertEqual(missing_profile_fields(COMPLETE), [])
        self.assertTrue(profile_is_complete(COMPLETE))

    def test_signup_shape_reports_all_three(self):
        profile = {"role": "student", "department": None, "academic_level": None, "date_of_birth": None}
        self.assertEqual(missing_profile_fields(profile), ["department", "academic_level", "date_of_birth"])
        self.assertFalse(profile_is_complete(profile))

    def test_reference_id_alone_counts(self):
        profile = {
            "department_id": COMPLETE["department_id"],
            "academic_level_id": COMPLETE["academic_level_id"],
            "date_of_birth": COMPLETE["date_of_birth"],
        }
        self.assertTrue(profile_is_complete(profile))

    def test_blank_strings_are_not_data(self):
        profile = {"department": "   ", "academic_level": "", "date_of_birth": "2004-05-01"}
        self.assertEqual(missing_profile_fields(profile), ["department", "academic_level"])

    def test_none_profile_is_incomplete(self):
        self.assertEqual(missing_profile_fields(None), ["department", "academic_level", "date_of_birth"])


class OrderGateTests(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__)
        self.app.config.update(ENFORCE_PROFILE_COMPLETION=True)
        self.db = MagicMock()
        self.query = self.db.table.return_value
        for name in ("select", "eq", "limit"):
            getattr(self.query, name).return_value = self.query

    def gate(self, rows, config=None):
        self.query.execute.return_value = rows
        with self.app.test_request_context("/api/orders", method="POST", json={}):
            if config:
                self.app.config.update(config)
            with patch.object(orders, "get_db", return_value=self.db):
                g.user_id = USER_ID
                return orders._profile_gate(USER_ID)

    def test_incomplete_profile_blocks_with_a_stable_code(self):
        response = self.gate([{"role": "student", "department": None, "department_id": None,
                               "academic_level": None, "academic_level_id": None,
                               "date_of_birth": None}])
        payload, status = response
        self.assertEqual(status, 400)
        self.assertEqual(payload.get_json()["code"], "PROFILE_INCOMPLETE")
        self.assertEqual(payload.get_json()["missing"], ["department", "academic_level", "date_of_birth"])

    def test_complete_profile_passes(self):
        self.assertIsNone(self.gate([COMPLETE]))

    def test_staff_are_never_blocked(self):
        self.assertIsNone(self.gate([{**COMPLETE, "role": "kitchen", "department": None,
                                      "department_id": None, "academic_level": None,
                                      "academic_level_id": None, "date_of_birth": None}]))

    def test_profile_read_outage_does_not_close_the_kitchen(self):
        self.query.execute.side_effect = RuntimeError("supabase down")
        self.assertIsNone(self.gate([]))

    def test_gate_can_be_switched_off_from_config(self):
        self.assertIsNone(self.gate([{"role": "student"}], config={"ENFORCE_PROFILE_COMPLETION": False}))

    def test_create_order_calls_the_gate_for_signed_in_orders(self):
        with self.app.test_request_context("/api/orders", method="POST", json={"items": [], "payment_method": "wallet"}):
            g.user_id = USER_ID
            with patch.object(orders, "_profile_gate", return_value=None) as gate:
                with patch.object(orders, "jsonify"):
                    try:
                        inspect.unwrap(orders.create_order)()
                    except Exception:
                        pass
                gate.assert_called_once_with(USER_ID)


class StepSaveTests(unittest.TestCase):
    """Each step of the card posts one field, and the backend resolves it alone."""

    def setUp(self):
        self.app = Flask(__name__)
        self.db = MagicMock()
        self.query = self.db.table.return_value
        for name in ("select", "eq", "single", "update"):
            getattr(self.query, name).return_value = self.query
        self.written = {}

    def save(self, body, stored):
        self.query.execute.side_effect = [stored, [{"id": USER_ID}]]
        with self.app.app_context():
            with patch.object(auth_service, "get_user_client", return_value=self.db):
                with patch.object(self.query, "update", side_effect=self._capture_update):
                    return auth_service.update_profile(USER_ID, body)

    def _capture_update(self, patch_body):
        self.written.update(patch_body)
        return self.query

    def test_department_step_writes_the_department_and_its_mapping(self):
        dept = {"id": "44444444-4444-4444-8444-444444444444", "name": "Computer Science", "faculty": "School of Computing"}
        with patch.object(auth_service, "resolve_department", return_value=dept):
            self.save({"department": "Computer Science"}, {"campus_id": None, "department": None, "academic_level": None})
        self.assertEqual(self.written["department"], "Computer Science")
        self.assertEqual(self.written["department_id"], dept["id"])
        self.assertEqual(self.written["faculty"], "School of Computing")

    def test_level_step_writes_only_the_level_value(self):
        with patch.object(auth_service, "resolve_level", return_value={"value": "300L"}):
            self.save({"academic_level": "300L"}, {"campus_id": None, "department": "Computer Science", "academic_level": None})
        self.assertEqual(self.written["academic_level"], "300L")
        self.assertNotIn("department", self.written)

    def test_birthday_step_writes_only_the_birthday(self):
        self.save({"date_of_birth": "2004-05-01"}, {"date_of_birth": None})
        self.assertEqual(self.written["date_of_birth"], "2004-05-01")
        self.assertNotIn("academic_level", self.written)


class BirthdayLockTests(unittest.TestCase):
    """The birthday is set once by the customer and corrected by an admin only."""

    def setUp(self):
        self.app = Flask(__name__)
        self.db = MagicMock()
        self.query = self.db.table.return_value
        for name in ("select", "eq", "single", "update"):
            getattr(self.query, name).return_value = self.query

    def save(self, body, stored, updated=None):
        # First execute is the stored-birthday read, second is the write.
        self.query.execute.side_effect = [stored, updated if updated is not None else [{"id": USER_ID}]]
        with self.app.app_context():
            with patch.object(auth_service, "get_user_client", return_value=self.db):
                return auth_service.update_profile(USER_ID, body)

    def test_changing_a_set_birthday_is_refused(self):
        with self.assertRaises(ValueError) as raised:
            self.save({"date_of_birth": "2010-02-02"}, {"date_of_birth": "2000-01-01"})
        self.assertEqual(str(raised.exception), MSG.BIRTHDAY_LOCKED)

    def test_the_same_birthday_can_be_saved_again(self):
        result = self.save({"date_of_birth": "2000-01-01"}, {"date_of_birth": "2000-01-01"})
        self.assertEqual(result, {"id": USER_ID})

    def test_the_first_set_is_allowed(self):
        result = self.save({"date_of_birth": "2000-01-01"}, {"date_of_birth": None})
        self.assertEqual(result, {"id": USER_ID})

    def test_other_fields_never_touch_the_birthday(self):
        # No birthday in the patch, so there is no stored-value read at all.
        self.query.execute.side_effect = [[{"id": USER_ID}]]
        with self.app.app_context():
            with patch.object(auth_service, "get_user_client", return_value=self.db):
                result = auth_service.update_profile(USER_ID, {"full_name": "Ada Obi"})
        self.assertEqual(result, {"id": USER_ID})
        self.query.update.assert_called_once()


if __name__ == "__main__":
    unittest.main()
