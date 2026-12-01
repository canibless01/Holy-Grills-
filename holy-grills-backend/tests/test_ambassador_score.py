"""Section 3: the ambassador performance score.

30 sign-ups + 40 completed orders + 30 promotional consistency. The tests pin
the three properties the policy actually promises: proportional inside a band,
capped at full marks, and a tier that follows the score.
"""
import os

import pytest

for _name in ('SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
              'JWT_SECRET', 'SECRET_KEY'):
    os.environ.setdefault(
        _name, 'https://example.supabase.co' if _name == 'SUPABASE_URL' else 'test')

from app.services import ambassador_service as svc  # noqa: E402


# --- the arithmetic -------------------------------------------------------
def test_a_perfect_month_scores_exactly_one_hundred():
    r = svc.score_performance(10, 5, 100)
    assert r["score"] == 100.0
    assert (r["signup_points"], r["order_points"], r["consistency_points"]) == (30.0, 40.0, 30.0)


def test_half_of_every_target_earns_half_of_every_band():
    r = svc.score_performance(5, 2, 50)
    # 5/10 sign-ups = 15, 2/5 orders = 16, 50% consistency = 15.
    assert (r["signup_points"], r["order_points"], r["consistency_points"]) == (15.0, 16.0, 15.0)
    assert r["score"] == 46.0


def test_a_dead_month_scores_zero_not_a_participation_medal():
    assert svc.score_performance(0, 0, 0)["score"] == 0.0


def test_beating_a_target_earns_no_more_than_full_marks():
    """Otherwise one huge month buys the year and the ladder stops meaning anything."""
    r = svc.score_performance(90, 40, 100)
    assert r["score"] == 100.0


def test_negative_counters_cannot_subtract_from_another_band():
    r = svc.score_performance(-5, 5, 100)
    assert r["signup_points"] == 0.0
    assert r["score"] == 70.0


def test_the_bands_are_independent():
    """Ten sign-ups with no orders must not read as a good month."""
    assert svc.score_performance(10, 0, 0)["score"] == 30.0


def test_half_of_one_order_counts():
    """Orders are whole, but the band is proportional: 1 of 5 is 8, not 0."""
    assert svc.score_performance(0, 1, 0)["order_points"] == 8.0


@pytest.mark.parametrize("signups,orders,consistency,expected", [
    (10, 5, 100, "strong_impact"),   # 100
    (8, 4, 80, "strong_impact"),     # 24 + 32 + 24 = 80, and 80 is still Strong Impact
    (5, 3, 70, "solid_impact"),      # 15 + 24 + 21 = 60
    (4, 2, 60, "growing_impact"),    # 12 + 16 + 18 = 46
    (3, 2, 40, "needs_support"),     # 9 + 16 + 12 = 37, just under the 40 line
])
def test_known_months_land_on_the_expected_tier(signups, orders, consistency, expected):
    assert svc.score_performance(signups, orders, consistency)["tier"] == expected


# --- thresholds are settings, not constants ------------------------------
def test_targets_can_be_lowered_without_touching_the_code():
    """Four sign-ups instead of ten means eight sign-ups maxes the band."""
    r = svc.score_performance(8, 4, 90, {"signups": 4})
    assert r["signup_points"] == 30.0
    assert r["score"] == 30.0 + 32.0 + 27.0


def test_a_raised_threshold_moves_the_tier_down():
    assert svc.tier_for_score(83) == "strong_impact"
    assert svc.tier_for_score(83, {"strong_impact": 90}) == "solid_impact"


@pytest.mark.parametrize("score,tier", [
    (100, "strong_impact"), (80, "strong_impact"),
    (79.99, "solid_impact"), (60, "solid_impact"),
    (59.99, "growing_impact"), (40, "growing_impact"),
    (39.99, "needs_support"), (0, "needs_support"), (None, "needs_support"),
])
def test_the_tier_boundaries_are_inclusive_at_the_bottom(score, tier):
    assert svc.tier_for_score(score) == tier


def test_a_zero_target_cannot_divide_by_zero():
    r = svc.score_performance(0, 0, 0, {"signups": 0, "orders": 0, "consistency": 0})
    assert r["score"] == 0.0


# --- the review row carries the score ------------------------------------
def test_a_built_review_shows_its_own_score():
    review = {"signups_count": 8, "orders_count": 4, "completion_rate": 90}
    perf = svc.score_breakdown(review, dict(svc.DEFAULT_SCORE_TARGETS))
    assert perf["score"] == 83.0
    assert perf["tier"] == "strong_impact"


def test_a_missing_counter_does_not_explode():
    perf = svc.score_breakdown({}, dict(svc.DEFAULT_SCORE_TARGETS))
    assert perf["score"] == 0.0
    assert perf["tier"] == "needs_support"


def test_the_score_is_pure():
    """Same numbers in, same numbers out — no clock, no database, no drift."""
    first = svc.score_performance(7, 3, 62)
    second = svc.score_performance(7, 3, 62)
    assert first == second
