"""What a person types for a phone number, and what we store.

The signup form asks for a phone number and shows `08031234567`, because that is
how a Nigerian mobile number is written by hand. Almost nobody types
`+2348031234567` even when the API demands it, so the API stops demanding it:
both forms (and the two intermediate ones people paste from a contact card) end
up stored as `+2348031234567`.
"""
import unittest
from unittest.mock import MagicMock, patch

from flask import Flask

from app.services import auth_service
from app.utils.validators import normalize_nigerian_phone, validate_phone

STORED = '+2348031234567'

# The config pattern the register and profile endpoints check against.
STORED_PATTERN = r'^\+\d{10,15}$'


class NormalizePhoneTests(unittest.TestCase):
    def test_every_form_a_person_types_becomes_one_value(self):
        for typed in ('08031234567', '8031234567', '+2348031234567', '2348031234567',
                      '0803 123 4567', '0803-123-4567', '0803 123 4567 ', ' (0803) 123-4567 '):
            with self.subTest(typed=typed):
                self.assertEqual(normalize_nigerian_phone(typed), STORED)

    def test_the_stored_value_passes_the_pattern_the_api_checks(self):
        import re
        self.assertTrue(re.match(STORED_PATTERN, normalize_nigerian_phone('08031234567')))

    def test_blank_is_blank_not_an_error(self):
        for blank in (None, '', '   ', '\t\n'):
            with self.subTest(blank=blank):
                self.assertIsNone(normalize_nigerian_phone(blank))

    def test_something_that_is_not_a_number_is_passed_through_unchanged(self):
        for junk in ('abc', '12345', '0803123456789'):
            with self.subTest(junk=junk):
                self.assertEqual(normalize_nigerian_phone(junk), junk)

    def test_a_value_it_cannot_place_still_fails_the_pattern(self):
        for junk in ('abc', '12345', '0803123456789'):
            with self.subTest(junk=junk):
                self.assertFalse(validate_phone(normalize_nigerian_phone(junk), pattern=r'^\+\d{13}$'))

    def test_non_string_input_does_not_crash(self):
        self.assertEqual(normalize_nigerian_phone(8031234567), '+2348031234567')


class SignupAcceptsWhatTheFormShows(unittest.TestCase):
    """The form shows 08031234567, so signup has to accept 08031234567."""

    def setUp(self):
        self.app = Flask(__name__)
        self.app.config.update(MINIMUM_AGE=16, GRADUATION_HP=1000)

    def register(self, phone):
        db = MagicMock()
        db.auth_sign_up.return_value = {'user': {'id': 'bbbb0000-0000-4000-8000-000000000099'}}
        # No existing profile for this email, and the campus lookup finds its row.
        db.table.return_value.select.return_value.eq.return_value.execute.return_value = []
        db.table.return_value.select.return_value.eq.return_value.single.return_value.execute.return_value = {'id': 'x'}
        db.table.return_value.eq.return_value.update.return_value = []
        with self.app.app_context(), patch.object(auth_service, 'get_db', return_value=db), \
             patch.object(auth_service.hp_service, 'award_signup_bonus'):
            auth_service.register('audit@example.invalid', 'LongPassword!1', 'Audit', phone=phone)
        return db

    def test_the_080_form_opens_an_account(self):
        for phone in ('08031234567', '0803 123 4567', '+2348031234567'):
            with self.subTest(phone=phone):
                self.register(phone)

    def test_every_nigerian_mobile_prefix_is_accepted(self):
        # 070, 080, 081, 090 and 091 all start with 7, 8 or 9 after +234. The form
        # shows one example; it must not be the only prefix that works.
        for phone in ('07031234567', '08031234567', '08131234567', '09031234567', '09131234567',
                      '+2347031234567', '+2348131234567', '+2349031234567', '+2349131234567'):
            with self.subTest(phone=phone):
                self.register(phone)

    def test_a_prefix_that_is_not_mobile_is_refused(self):
        for phone in ('06031234567', '01031234567', '+2346031234567'):
            with self.subTest(phone=phone), self.assertRaises(ValueError):
                self.register(phone)

    def test_the_stored_number_is_the_international_form(self):
        db = self.register('08031234567')
        written = str(db.mock_calls)
        self.assertIn('+2348031234567', written)
        self.assertNotIn("'08031234567'", written)

    def test_a_090_number_is_stored_with_its_prefix_intact(self):
        db = self.register('09031234567')
        written = str(db.mock_calls)
        self.assertIn('+2349031234567', written)
        self.assertNotIn("'+2348031234567'", written)

    def test_a_number_that_is_not_nigerian_mobile_is_still_rejected(self):
        for phone in ('12345', '0803123456789', '+1 555 0100'):
            with self.subTest(phone=phone), self.assertRaises(ValueError):
                self.register(phone)

    def test_no_phone_is_still_allowed(self):
        self.register(None)


if __name__ == '__main__':
    unittest.main()
