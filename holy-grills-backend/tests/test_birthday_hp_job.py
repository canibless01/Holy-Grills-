"""The birthday job must never lose a celebrant, and must say who was lost.

On 30 Nov 2026 Inioluwa Oluwateru was due a birthday award and received nothing
while a celebrant on the same tier was paid. The per-user loop raised out of the
whole batch, so whoever sorted last in that batch was never reached — and the
batch reported a single generic failure, so nothing named her.

These tests fail against the old job: it raised, and 'Aggajjj' was never paid.
"""
import unittest
from unittest.mock import MagicMock, patch
from app.services import birthdays


def _person(uid, campus='campus-1', hp=150):
    return {'id': uid, 'campus_id': campus, 'hp': hp}


class BirthdayJobTests(unittest.TestCase):
    def setUp(self):
        self.db = MagicMock()
        self.sent = []

        def rpc(name, args=None):
            if name == 'hg_due_birthdays':
                return self.people.pop(0) if self.people else []
            if name == 'hg_process_birthday':
                user = args['p_user']
                self.sent.append((user, args['p_hp']))
                if user == self.failing:
                    raise RuntimeError('per-user failure')
                return {'processed': True, 'reference_id': 'ref-' + user,
                        'hp_awarded': args['p_hp']}
            if name == 'hg_birthday_miss_check':
                return []
            raise AssertionError('unexpected rpc ' + name)

        self.db.rpc.side_effect = rpc
        self.people = []
        self.failing = None

    def _run(self):
        """Run the job, keeping its results even when it fails loudly.

        A run with an unpaid celebrant raises on purpose (so Celery records the
        failure), but only after everyone was attempted.
        """
        from flask import Flask
        app = Flask(__name__)
        self.raised = None
        with app.app_context(), \
                patch.object(birthdays, 'get_db', return_value=self.db), \
                patch.object(birthdays, 'is_feature_enabled', return_value=True):
            try:
                return birthdays.process_birthdays()
            except RuntimeError as exc:
                self.raised = str(exc)
                return None

    def test_one_failure_does_not_lose_the_next_celebrant(self):
        """The 30 Nov bug: the batch used to die on the first exception."""
        self.people = [[_person('aggajjj'), _person('inioluwa')]]
        self.failing = 'aggajjj'
        self._run()
        paid = [u for u, _ in self.sent]
        self.assertIn('inioluwa', paid, 'the celebrant after a failure must still be paid')
        # and the run still fails, naming the person who was missed
        self.assertIn('aggajjj', self.raised or '')
        self.assertIn('inioluwa', [u for u, _ in self.sent])

    def test_a_failure_is_named_and_retried(self):
        self.people = [[_person('inioluwa')]]
        self.failing = 'inioluwa'
        self._run()
        # one attempt plus one retry in the same run
        self.assertEqual([u for u, _ in self.sent], ['inioluwa', 'inioluwa'])
        self.assertIn('inioluwa', self.raised or '', 'the run must fail, naming her')

    def test_no_failure_means_no_named_failures(self):
        self.people = [[_person('a'), _person('b')]]
        result = self._run()
        self.assertEqual(result['failed'], [])
        self.assertEqual(result['processed'], 2)

    def test_the_tier_perk_wins_over_the_flat_setting(self):
        """100 / 150 / 200 / 250 is the intended ladder, not one flat number.

        A system setting applies to every tier at once, which would flatten the
        ladder, so the perk is read first and the setting is only the fallback
        when a tier defines no perk.
        """
        self.people = [[_person('inioluwa', hp=150)]]
        with patch.object(birthdays, 'resolve_perk', return_value=200):
            self._run()
        self.assertEqual(self.sent, [('inioluwa', 200)])

    def test_with_no_tier_perk_the_setting_is_used(self):
        self.people = [[_person('inioluwa', hp=150)]]
        with patch.object(birthdays, 'resolve_perk', return_value=None), \
                patch.object(birthdays, 'get_validated_setting', return_value=150):
            self._run()
        self.assertEqual(self.sent, [('inioluwa', 150)])

    def test_a_replay_is_reported_as_already_not_an_error(self):
        def rpc(name, args=None):
            if name == 'hg_due_birthdays':
                return self.people.pop(0) if self.people else []
            if name == 'hg_process_birthday':
                return {'replayed': True, 'reference_id': 'r1'}
            return []
        self.db.rpc.side_effect = rpc
        self.people = [[_person('a')]]
        result = self._run()
        self.assertEqual(result['already'], 1)
        self.assertEqual(result['failed'], [])

    def test_a_person_who_failed_is_not_retried_for_ever(self):
        """Their receipt was never written, so they stay in the scan."""
        same = _person('stuck')
        self.people = [[same], [same], [same]]
        self.failing = 'stuck'
        self._run()
        self.assertLessEqual(len(self.sent), 2, 'the run must not spin on one person')

    def test_miss_check_names_today_s_unpaid_celebrants(self):
        def rpc(name, args=None):
            if name == 'hg_due_birthdays':
                return self.people.pop(0) if self.people else []
            if name == 'hg_process_birthday':
                return {'processed': True, 'hp_awarded': 150}
            if name == 'hg_birthday_miss_check':
                return [{'id': 'inioluwa', 'missing': True}, {'id': 'ok', 'missing': False}]
            return []
        self.db.rpc.side_effect = rpc
        self.people = [[_person('inioluwa')]]
        result = self._run()
        self.assertEqual([r['id'] for r in result['missed']], ['inioluwa'])


if __name__ == '__main__':
    unittest.main()
