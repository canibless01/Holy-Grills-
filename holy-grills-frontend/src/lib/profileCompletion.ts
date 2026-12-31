/**
 * Progressive profiling, client side.
 *
 * Signup now collects identity only. Department, academic level and birthday are
 * collected at the first checkout, or on the Profile page. The server marks the
 * gaps on `GET /auth/me` (`profile_missing`), and this module is the single
 * place the app reads that answer, with a local fallback for a cached session
 * that predates the field.
 */

export const PROFILE_REQUIRED_FIELDS = ['department', 'academic_level', 'date_of_birth'];

const clean = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/**
 * @returns {string[]} the required fields still missing, in form order.
 *
 * No user object means "we have not heard back yet", never "incomplete". The
 * session loads over the network, so answering `['department', ...]` for a
 * signed-out-looking first paint made the profiling pop-up mount and unmount in
 * the same second — it flashed on every reload, even for a finished profile.
 */
export function missingProfileFields(user) {
  if (!user) return [];
  const fromServer = user?.profile_missing;
  if (Array.isArray(fromServer)) {
    return PROFILE_REQUIRED_FIELDS.filter((field) => fromServer.includes(field));
  }
  const profile = user?.profile || {};
  const missing = [];
  if (!(clean(profile.department) || profile.department_id)) missing.push('department');
  if (!(clean(profile.academic_level) || profile.academic_level_id)) missing.push('academic_level');
  if (!clean(profile.date_of_birth)) missing.push('date_of_birth');
  return missing;
}

export function isProfileIncomplete(user) {
  return missingProfileFields(user).length > 0;
}

/** How many of the three details are still missing (0 when the profile is done). */
export function profileStepsLeft(user) {
  return missingProfileFields(user).length;
}
