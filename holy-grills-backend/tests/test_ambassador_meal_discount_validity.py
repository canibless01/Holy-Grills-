"""Meal vouchers live 60 days, and a team member can hold one.

Fourteen days was too short for a monthly reward: a voucher that expires before
it is used is a promise quietly broken, and holding it open longer costs nothing
because an unredeemed voucher is not expenditure. The grant path also required
an active ambassador, so the team package ("500 HP + N1,000 meal discount")
could not be issued at all — team members are not ambassadors.
"""
import unittest
from app.services.ambassador_service import grant_validity_defaults


class MealDiscountValidityTests(unittest.TestCase):
    def test_meal_discount_defaults_to_sixty_days(self):
        key, fallback = grant_validity_defaults('meal_discount')
        self.assertEqual(key, 'ambassador_meal_discount_default_validity')
        self.assertEqual(fallback, 60, 'fourteen was the bug this pins')

    def test_free_side_defaults_to_sixty_days(self):
        key, fallback = grant_validity_defaults('free_side')
        self.assertEqual(key, 'free_side_credits_validity_days')
        self.assertEqual(fallback, 60)

    def test_hp_uses_the_meal_key_only_as_a_bound(self):
        # hp is bounded by the same ceiling; it must not silently become 14
        _, fallback = grant_validity_defaults('hp')
        self.assertEqual(fallback, 60)


if __name__ == '__main__':
    unittest.main()
