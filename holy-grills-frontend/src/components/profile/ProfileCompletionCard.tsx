import { useEffect, useMemo, useState } from 'react';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { liveApi } from '@/lib/liveApi';
import { msg } from '@/lib/messages';
import { missingProfileFields } from '@/lib/profileCompletion';
import { toast } from '@/components/ui/use-toast';

const LATER_KEY = 'hg_profile_card_later';

/**
 * ProfileCompletionCard: the second half of signup, one step at a time.
 *
 * Signup asks for identity only. This card asks for the three fields the rest of
 * the product reads, in order and never all at once:
 *
 *   1. department (the school comes from the department mapping)
 *   2. academic level
 *   3. birthday
 *
 * Every step saves on its own before the next one appears, so closing the app
 * loses nothing and the card resumes from the next incomplete step. The step is
 * derived from the server's `profile_missing`, never from local progress, so a
 * second device sees the same place in the sequence.
 *
 * `variant` only changes the framing:
 *   checkout  - blocking, no postpone, explains why the order waits
 *   dashboard - the home prompt, dismissible for the session
 *   profile   - the calm version on the account screen, dismissible for the session
 */
export default function ProfileCompletionCard({ variant = 'dashboard', onComplete = null }) {
  const { user, refreshUser } = useHolyGrill();
  const campusId = user?.campus_id || user?.profile?.campus_id || null;

  const [departments, setDepartments] = useState([]);
  const [levels, setLevels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);

  const [faculty, setFaculty] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [levelId, setLevelId] = useState('');
  const [birthday, setBirthday] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [postponed, setPostponed] = useState(false);

  const missing = missingProfileFields(user);
  const step = missing[0] || null;
  const stepNumber = 3 - missing.length + 1;

  useEffect(() => {
    if (variant === 'checkout') return;
    try { setPostponed(sessionStorage.getItem(LATER_KEY) === '1'); } catch { /* private mode */ }
  }, [variant]);

  useEffect(() => {
    if (!step || step === 'date_of_birth') {
      // The last step needs no reference lists. Clear the loading state here or
      // a customer who arrives on step 3 alone would find Save disabled forever.
      setLoading(false);
      return;
    }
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
  }, [campusId, retry, step]);

  // The school is asked first because it is how a student finds their
  // department, but it is never sent: the backend derives faculty from the
  // department mapping (update_profile sets department_id and faculty together).
  const facultys = useMemo(
    () => [...new Set(departments.map((d) => (d.faculty || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [departments],
  );
  const facultyOf = (department) => (department.faculty || '').trim() || msg('FE_REGISTER_OTHER_SCHOOL', 'Other');
  const visibleDepartments = useMemo(() => {
    const scoped = facultys.length === 0 || !faculty ? departments : departments.filter((d) => facultyOf(d) === faculty);
    return [...scoped].sort((a, b) => a.name.localeCompare(b.name));
  }, [departments, faculty, facultys.length]);

  // Coming back to the step with a department already picked restores its school.
  useEffect(() => {
    if (faculty || !departmentId) return;
    const chosen = departments.find((d) => d.id === departmentId);
    if (chosen) setFaculty(facultyOf(chosen));
  }, [departments, departmentId, faculty]);

  const today = new Date().toISOString().slice(0, 10);
  const unavailable = (step === 'department' || step === 'academic_level')
    && (loadError || (!loading && (departments.length === 0 || levels.length === 0)));

  const save = async (body) => {
    setError('');
    setSaving(true);
    try {
      // One field per call: the server patches only what it receives, and each
      // step is durable on its own before the next step is offered.
      await liveApi.auth.updateProfile(body);
      const refreshed = await refreshUser();
      if (!refreshed) throw new Error(msg('FE_PROFILE_COMPLETE_FAILED', 'Your profile could not be saved. Please retry.'));
      if (!missingProfileFields(refreshed).length) {
        toast({ title: msg('FE_PROFILE_COMPLETE_SAVED', 'Profile complete.') });
        if (onComplete) onComplete();
      }
    } catch (e) {
      setError(e.message || msg('FE_PROFILE_COMPLETE_FAILED', 'Your profile could not be saved. Please retry.'));
    }
    setSaving(false);
  };

  const handleSave = () => {
    setError('');
    if (step === 'department') {
      const department = departments.find((d) => d.id === departmentId);
      if (!department) { setError(msg('FE_PROFILE_DEPARTMENT_REQUIRED', 'Pick your department to continue.')); return; }
      save({ department: department.name });
      return;
    }
    if (step === 'academic_level') {
      const level = levels.find((l) => l.id === levelId);
      if (!level) { setError(msg('FE_PROFILE_LEVEL_REQUIRED', 'Pick your level to continue.')); return; }
      save({ academic_level: level.value || level.name || level.label || level.level });
      return;
    }
    if (!birthday) { setError(msg('FE_PROFILE_DOB_REQUIRED', 'Add your birthday to continue.')); return; }
    save({ date_of_birth: birthday });
  };

  const postpone = () => {
    try { sessionStorage.setItem(LATER_KEY, '1'); } catch { /* private mode */ }
    setPostponed(true);
  };

  if (!step) return null;
  if (postponed) return null;

  const heading = step === 'department'
    ? msg('FE_PROFILE_STEP_DEPARTMENT_TITLE', 'Which department are you in?')
    : step === 'academic_level'
      ? msg('FE_PROFILE_STEP_LEVEL_TITLE', 'What level are you in?')
      : msg('FE_PROFILE_STEP_DOB_TITLE', 'When is your birthday?');

  const body = step === 'department'
    ? msg('FE_PROFILE_STEP_DEPARTMENT_BODY', 'It connects you to your school and the right campus group.')
    : step === 'academic_level'
      ? msg('FE_PROFILE_STEP_LEVEL_BODY', 'It keeps your year group and campus activities accurate.')
      : msg('FE_PROFILE_STEP_DOB_BODY', "We'd love to celebrate you! Add your birthday so Holy Grills can surprise you with something special when your day comes around.");

  const fieldClass = 'mt-2 w-full rounded-xl border border-border bg-background px-3 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-50';
  const labelClass = 'block text-[11px] font-bold uppercase tracking-wide text-muted-foreground';

  return (
    <section className="rounded-2xl border border-border bg-card p-4 space-y-3" aria-labelledby="profile-completion-title">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            {msg('FE_PROFILE_CARD_EYEBROW', 'Finish your profile')} · Step {stepNumber} of 3
          </div>
          <h2 id="profile-completion-title" className="mt-1 font-heading font-bold text-base text-foreground">{heading}</h2>
        </div>
        {variant !== 'checkout' && (
          <button type="button" onClick={postpone} className="shrink-0 text-xs font-semibold text-muted-foreground hover:text-foreground">
            {msg('FE_PROFILE_LATER', 'Later')}
          </button>
        )}
      </div>

      {/* Progress: three segments, filled up to the step in front of you. */}
      <div className="flex gap-1.5" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <div key={n} className={`h-1 flex-1 rounded-full ${n <= stepNumber ? 'bg-primary' : 'bg-border'}`} />
        ))}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">{body}</p>

      {variant === 'checkout' && (
        <p className="text-xs font-semibold text-foreground">
          {msg('FE_PROFILE_COMPLETE_CHECKOUT_BODY', 'Add these details to place this order. You only do this once.')}
        </p>
      )}

      {unavailable ? (
        <div role="alert" className="text-sm text-destructive">
          {msg('REFERENCE_DATA_UNAVAILABLE', 'This list is temporarily unavailable. Please try again.')}
          <button type="button" onClick={() => setRetry((value) => value + 1)} className="ml-2 underline">
            {msg('FE_PLATFORM_RETRY', 'Retry')}
          </button>
        </div>
      ) : step === 'department' ? (
        <div className="space-y-3">
          {facultys.length > 0 && (
            <label className={labelClass}>
              {msg('FE_PROFILE_SCHOOL_LABEL', 'School / faculty')}
              <select
                className={fieldClass}
                value={faculty}
                disabled={loading || saving}
                onChange={(event) => { setFaculty(event.target.value); setDepartmentId(''); }}
              >
                <option value="">{msg('FE_PROFILE_SCHOOL_PLACEHOLDER', 'Pick your school or faculty')}</option>
                {facultys.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          )}
          <label className={labelClass}>
            {msg('FE_PROFILE_DEPARTMENT_LABEL', 'Department')}
            <select
              className={fieldClass}
              value={departmentId}
              disabled={loading || saving || (facultys.length > 0 && !faculty)}
              onChange={(event) => setDepartmentId(event.target.value)}
            >
              <option value="">
                {facultys.length > 0 && !faculty
                  ? msg('FE_PROFILE_DEPARTMENT_FIRST', 'Choose your school or faculty first')
                  : msg('FE_PROFILE_DEPARTMENT_PLACEHOLDER', 'Pick your department')}
              </option>
              {visibleDepartments.map((department) => (
                <option key={department.id} value={department.id}>{department.name}</option>
              ))}
            </select>
          </label>
        </div>
      ) : step === 'academic_level' ? (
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
      ) : (
        <label className={labelClass}>
          {msg('FE_PROFILE_DOB_LABEL', 'Birthday')}
          <input
            type="date"
            className={fieldClass}
            value={birthday}
            max={today}
            disabled={saving}
            onChange={(event) => setBirthday(event.target.value)}
          />
        </label>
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

      {step === 'date_of_birth' && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {msg('FE_PROFILE_DOB_LOCK_NOTE', 'Your birthday is used for birthday rewards, so it is set once. Ask the team if it needs correcting.')}
        </p>
      )}
    </section>
  );
}
