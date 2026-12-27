import { useEffect, useMemo, useState } from 'react';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { liveApi } from '@/lib/liveApi';
import { msg } from '@/lib/messages';
import { toast } from '@/components/ui/use-toast';

/**
 * ProfileCompletionCard — the second half of signup.
 *
 * Signup asks for identity only, so this card collects the three fields the
 * rest of the product reads: department, academic level and birthday. It is
 * rendered where the data is first needed (checkout, blocking) and where it can
 * be finished quietly (Profile). It is not a new page and not a popup.
 *
 * `variant="checkout"` explains why the order waits. `variant="profile"` is the
 * calmer version on the account screen.
 */
export default function ProfileCompletionCard({ variant = 'checkout', onComplete = null }) {
  const { user, refreshUser } = useHolyGrill();
  const campusId = user?.campus_id || user?.profile?.campus_id || null;

  const [departments, setDepartments] = useState([]);
  const [levels, setLevels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);

  const [faculty, setFaculty] = useState('');
  const [departmentId, setDepartmentId] = useState(user?.profile?.department_id || '');
  const [levelId, setLevelId] = useState(user?.profile?.academic_level_id || '');
  const [birthday, setBirthday] = useState(user?.profile?.date_of_birth || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    (async () => {
      try {
        const snapshot = await liveApi.auth.registrationOptions(campusId ? { campus_id: campusId } : {}, retry > 0);
        if (!active) return;
        setDepartments(snapshot.departments || []);
        setLevels(snapshot.levels || []);
      } catch {
        if (active) setLoadError(true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [campusId, retry]);

  const schools = useMemo(
    () => [...new Set(departments.map((d) => (d.faculty || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [departments],
  );
  const schoolOf = (department) => (department.faculty || '').trim() || msg('FE_REGISTER_OTHER_SCHOOL', 'Other');
  const visibleDepartments = useMemo(() => {
    const scoped = schools.length && faculty ? departments.filter((d) => schoolOf(d) === faculty) : departments;
    return [...scoped].sort((a, b) => a.name.localeCompare(b.name));
  }, [departments, faculty, schools.length]);

  const today = new Date().toISOString().slice(0, 10);
  // An empty list is not a valid answer for a field that blocks checkout:
  // treat it like a load failure so the student gets the same retry.
  const unavailable = loadError || (!loading && (departments.length === 0 || levels.length === 0));

  const handleSave = async () => {
    setError('');
    const department = departments.find((d) => d.id === departmentId);
    const level = levels.find((l) => l.id === levelId);
    if (!department || !level || !birthday) {
      setError(msg('FE_PROFILE_COMPLETE_REQUIRED', 'Fill in every field to continue.'));
      return;
    }
    setSaving(true);
    try {
      // Only these three fields: updateProfile patches what it is given, so a
      // completion never rewrites the name, phone or nickname the student set.
      await liveApi.auth.updateProfile({
        department: department.name,
        academic_level: level.value || level.name || level.label || level.level,
        date_of_birth: birthday,
      });
      const refreshed = await refreshUser();
      if (!refreshed) throw new Error(msg('FE_PROFILE_COMPLETE_FAILED', 'Your profile could not be saved. Please retry.'));
      toast({ title: msg('FE_PROFILE_COMPLETE_SAVED', 'Profile complete.') });
      if (onComplete) onComplete();
    } catch (e) {
      setError(e.message || msg('FE_PROFILE_COMPLETE_FAILED', 'Your profile could not be saved. Please retry.'));
    }
    setSaving(false);
  };

  const fieldClass = 'mt-1.5 w-full rounded-xl border border-border bg-background px-3 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-50';
  const labelClass = 'block text-[11px] font-bold uppercase tracking-wide text-muted-foreground';

  return (
    <section className="rounded-2xl border border-border bg-card p-4 space-y-3" aria-labelledby="profile-completion-title">
      <div>
        <h2 id="profile-completion-title" className="font-heading font-bold text-base text-foreground">
          {msg('FE_PROFILE_COMPLETE_TITLE', 'Finish your profile')}
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {variant === 'checkout'
            ? msg('FE_PROFILE_COMPLETE_CHECKOUT_BODY', 'Add these details to place this order. You only do this once.')
            : msg('FE_PROFILE_COMPLETE_BODY', 'A few details set up your orders, your department and your birthday rewards.')}
        </p>
      </div>

      {unavailable ? (
        <div role="alert" className="text-sm text-destructive">
          {msg('REFERENCE_DATA_UNAVAILABLE', 'This list is temporarily unavailable. Please try again.')}
          <button type="button" onClick={() => setRetry((value) => value + 1)} className="ml-2 underline">
            {msg('FE_PLATFORM_RETRY', 'Retry')}
          </button>
        </div>
      ) : (
        <>
          {schools.length > 0 && (
            <label className={labelClass}>
              {msg('FE_PROFILE_SCHOOL_LABEL', 'School / faculty')}
              <select
                className={fieldClass}
                value={faculty}
                disabled={loading || saving}
                onChange={(event) => { setFaculty(event.target.value); setDepartmentId(''); }}
              >
                <option value="">{msg('FE_PROFILE_SCHOOL_PLACEHOLDER', 'Pick your school or faculty')}</option>
                {schools.map((school) => <option key={school} value={school}>{school}</option>)}
              </select>
            </label>
          )}

          <label className={labelClass}>
            {msg('FE_PROFILE_DEPARTMENT_LABEL', 'Department')}
            <select
              className={fieldClass}
              value={departmentId}
              disabled={loading || saving || (schools.length > 0 && !faculty)}
              onChange={(event) => setDepartmentId(event.target.value)}
            >
              <option value="">
                {schools.length > 0 && !faculty
                  ? msg('FE_PROFILE_DEPARTMENT_FIRST', 'Choose your school or faculty first')
                  : msg('FE_PROFILE_DEPARTMENT_PLACEHOLDER', 'Pick your department')}
              </option>
              {visibleDepartments.map((department) => (
                <option key={department.id} value={department.id}>{department.name}</option>
              ))}
            </select>
          </label>

          <label className={labelClass}>
            {msg('FE_PROFILE_LEVEL_LABEL', 'Level')}
            <select
              className={fieldClass}
              value={levelId}
              disabled={loading || saving}
              onChange={(event) => setLevelId(event.target.value)}
            >
              <option value="">{msg('FE_PROFILE_LEVEL_PLACEHOLDER', 'Pick your level')}</option>
              {levels.map((level) => (
                <option key={level.id} value={level.id}>{level.name || level.label || level.level}</option>
              ))}
            </select>
          </label>

          <label className={labelClass}>
            {msg('FE_PROFILE_DOB_LABEL', 'When is your birthday?')}
            <input
              type="date"
              className={fieldClass}
              value={birthday}
              max={today}
              disabled={saving}
              onChange={(event) => setBirthday(event.target.value)}
            />
          </label>
        </>
      )}

      {error && <p role="alert" className="text-xs font-semibold text-destructive">{error}</p>}

      <button
        type="button"
        onClick={handleSave}
        disabled={saving || loading || unavailable}
        className="w-full rounded-xl bg-primary py-3 font-bold text-white transition-opacity disabled:opacity-50"
      >
        {saving ? msg('FE_PROFILE_COMPLETE_SAVING', 'Saving...') : msg('FE_PROFILE_COMPLETE_ACTION', 'Save and continue')}
      </button>
    </section>
  );
}
