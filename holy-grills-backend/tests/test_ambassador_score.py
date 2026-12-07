"""Section 3: the ambassador performance score.

30 sign-ups + 40 completed orders + 30 promotional consistency. The tests pin
the three properties the policy actually promises: proportional inside a band,
capped at full marks, and a monthly grade that follows the score.
"""
import os
from unittest.mock import Mock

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
    (10, 5, 100, "exceptional"),     # 100
    (8, 4, 80, "exceptional"),       # 24 + 32 + 24 = 80, and 80 is still Exceptional
    (5, 3, 70, "strong_impact"),     # 15 + 24 + 21 = 60
    (4, 2, 60, "active"),            # 12 + 16 + 18 = 46
    (3, 2, 40, "starter"),           # 9 + 16 + 12 = 37, just under the 40 line
])
def test_known_months_land_on_the_expected_grade(signups, orders, consistency, expected):
    assert svc.score_performance(signups, orders, consistency)["level"] == expected


# --- thresholds are settings, not constants ------------------------------
def test_targets_can_be_lowered_without_touching_the_code():
    """Four sign-ups instead of ten means eight sign-ups maxes the band."""
    r = svc.score_performance(8, 4, 90, {"signups": 4})
    assert r["signup_points"] == 30.0
    assert r["score"] == 30.0 + 32.0 + 27.0


def test_a_raised_threshold_moves_the_grade_down():
    assert svc.level_for_score(83) == "exceptional"
    assert svc.level_for_score(83, {"exceptional": 90}) == "strong_impact"


@pytest.mark.parametrize("score,level", [
    (100, "exceptional"), (80, "exceptional"),
    (79.99, "strong_impact"), (60, "strong_impact"),
    (59.99, "active"), (40, "active"),
    (39.99, "starter"), (20, "starter"),
    (19.99, "none"), (0, "none"), (None, "none"),
])
def test_the_grade_boundaries_are_inclusive_at_the_bottom(score, level):
    """20 / 40 / 60 / 80, exactly as agreed. The old table had no band below 40
    at all, so a month that earned almost nothing still looked like a grade."""
    assert svc.level_for_score(score) == level


def test_a_zero_target_cannot_divide_by_zero():
    r = svc.score_performance(0, 0, 0, {"signups": 0, "orders": 0, "consistency": 0})
    assert r["score"] == 0.0


# --- the review row carries the score ------------------------------------
def test_a_built_review_shows_its_own_score():
    review = {"signups_count": 8, "orders_count": 4, "completion_rate": 90}
    perf = svc.score_breakdown(review, dict(svc.DEFAULT_SCORE_TARGETS))
    assert perf["score"] == 83.0
    assert perf["level"] == "exceptional"


def test_a_missing_counter_does_not_explode():
    perf = svc.score_breakdown({}, dict(svc.DEFAULT_SCORE_TARGETS))
    assert perf["score"] == 0.0
    assert perf["level"] == "none"


def test_the_score_is_pure():
    """Same numbers in, same numbers out — no clock, no database, no drift."""
    first = svc.score_performance(7, 3, 62)
    second = svc.score_performance(7, 3, 62)
    assert first == second


# ---------------------------------------------------------------------------
# The monthly block in the weekly report
# ---------------------------------------------------------------------------
def test_the_weekly_report_carries_the_month_not_only_the_week():
    """The month block was always returned by hg_ambassador_insights and always
    thrown away by the report. It is the whole reason the message now says what
    an ambassador is actually standing on."""
    from app.services import ambassador_reports as rep
    from unittest.mock import patch

    payload = {
        'month': '2026-11', 'week_start': '2026-11-02', 'week_end': '2026-11-08',
        'as_of': '2026-11-08T00:00:00Z', 'order_basis': 'x', 'share_basis': 'y',
        'ambassadors': [{
            'ambassador': {'profile_id': 'amb-1'},
            'profile': {'full_name': 'Tunde'},
            'month': {'signups': 2, 'orders': 1, 'assigned_count': 3, 'shared_count': 2,
                      'completion_rate': 66.67, 'score': 61.5, 'level': 'strong_impact',
                      'level_label': 'Strong Impact'},
            'week': {'signups': 1, 'orders': 0, 'retained_order_value': 0,
                     'assigned_count': 1, 'shared_count': 1},
        }],
    }
    with patch.object(rep, 'insights', return_value=payload):
        result = rep.weekly(Mock(), 'actor', None, '2026-11-02')

    assert result['month'] == '2026-11'
    assert result['month_rows'][0]['score'] == 61.5
    assert result['month_rows'][0]['level'] == 'strong_impact'
    assert 'Month to date' in result['share_text']
    assert 'Strong Impact' in result['share_text']
    # The point of the whole thing, said in the message itself.
    assert 'not by adding the weeks together' in result['share_text']


def test_an_ungraded_month_says_so_rather_than_scoring_zero():
    from app.messages import MSG
    text = MSG.AMBASSADOR_WEEKLY_MONTH_ROW.format(
        name='Ada', signups=0, orders=0, assigned_count=0, shared_count=0,
        completion_rate=0, score_text=MSG.AMBASSADOR_WEEKLY_MONTH_UNGRADED,
        level='No standard reward')
    assert 'not graded yet' in text
    assert '0/100' not in text
