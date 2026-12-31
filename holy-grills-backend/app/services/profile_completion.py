"""Progressive profiling: what a student profile still needs.

Signup collects identity only: name, email, phone, password, campus. Faculty,
department, academic level and date of birth arrive later, from the completion
card at checkout or from the Profile page. Nothing about browsing, the cart or a
referral link should wait for them.

This module is the single definition of "complete", so the API, the checkout
gate and the SQL flag in
`migrations/20261222120000_progressive_profiling.sql` cannot drift apart.
"""

REQUIRED_PROFILE_FIELDS = ("department", "academic_level", "date_of_birth")

FIELD_LABELS = {
    "department": "department",
    "academic_level": "academic level",
    "date_of_birth": "date of birth",
}


def _present(value):
    return isinstance(value, str) and bool(value.strip())


def missing_profile_fields(profile):
    """Return the required fields the profile is still missing, in form order.

    `profiles` stores the readable value (`department`, `academic_level`) and,
    for most rows, the reference id as well. Either one counts, because older
    rows carry only the id and the name is derived from the departments table.
    """
    profile = profile or {}
    missing = []
    if not (_present(profile.get("department")) or profile.get("department_id")):
        missing.append("department")
    if not (_present(profile.get("academic_level")) or profile.get("academic_level_id")):
        missing.append("academic_level")
    if not _present(profile.get("date_of_birth")):
        missing.append("date_of_birth")
    return missing


def profile_is_complete(profile):
    return not missing_profile_fields(profile)
