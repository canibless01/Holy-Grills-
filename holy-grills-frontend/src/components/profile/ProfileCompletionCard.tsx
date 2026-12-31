import { useEffect, useMemo, useState } from 'react';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { liveApi } from '@/lib/liveApi';
import { msg } from '@/lib/messages';
import { missingProfileFields } from '@/lib/profileCompletion';
import { toast } from '@/components/ui/use-toast';
import { Building2, Cake, Check, ChevronRight, GraduationCap, Loader2 } from 'lucide-react';

const LATER_KEY = 'hg_profile_card_later';

const STEPS = [
  { id: 'department', label: 'Department', Icon: Building2 },
  { id: 'academic_level', label: 'Level', Icon: GraduationCap },
  { id: 'date_of_birth', label: 'Birthday', Icon: Cake },
];

const STEP_COPY = {
  department: {
    titleKey: 'FE_PROFILE_STEP_DEPARTMENT_TITLE',
    title: 'Which department are you in?',
    bodyKey: 'FE_PROFILE_STEP_DEPARTMENT_BODY',
    body: 'Pick your school, then your department. We use it for your campus group and the reports the kitchen runs.',
    actionKey: 'FE_PROFILE_ACTION_NEXT_LEVEL',
    action: 'Continue to level',
  },
  academic_level: {
    titleKey: 'FE_PROFILE_STEP_LEVEL_TITLE',
    title: 'What level are you in?',
    bodyKey: 'FE_PROFILE_STEP_LEVEL_BODY',
    body: 'Your year group keeps campus activities and leaderboards accurate.',
    actionKey: 'FE_PROFILE_ACTION_NEXT_BIRTHDAY',
    action: 'Continue to birthday',
  },
  date_of_birth: {
    titleKey: 'FE_PROFILE_STEP_DOB_TITLE',
    title: 'When is your birthday?',
    bodyKey: 'FE_PROFILE_STEP_DOB_BODY',
    body: "We'd love to celebrate you! Add your birthday so Holy Grills can surprise you with something special when your day comes around.",
    actionKey: 'FE_PROFILE_ACTION_FINISH',
    action: 'Finish profile',
  },
};

/**
 * ProfileCompletionCard: the second half of signup, one step at a time.
 *
 * Signup asks for identity only. This card asks for the three fields the rest of
 * the product reads, in order and never all at once:
 *
 *   1. department (school first, inside the step, from the department mapping)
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
  const stepId = missing[0] || null;
  const stepIndex = stepId ? STEPS.findIndex((s) => s.id === stepId) : -1;
  const step = stepIndex >= 0 ? STEPS[stepIndex] : null;
  const copy = stepId ? STEP_COPY[stepId] : null;

  useEffect(() => {
    if (variant === 'checkout') return;
    try { setPostponed(sessionStorage.getItem(LATER_KEY) === '1'); } catch { /* private mode */ }
  }, [variant]);

  useEffect(() => {
    if (!stepId || stepId === 'date_of_birth') {
      // The last step needs no reference lists. Clear loading here or a customer
      // who arrives on step 3 alone would find the action disabled forever.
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
  }, [campusId, retry, stepId]);

  // The school is asked first because it is how a student finds their
  // department, but it is never sent: the backend derives faculty from the
  // department mapping (update_profile sets department_id and faculty together).
  const faculties = useMemo(
    () => [...new Set(departments.map((d) => (d.faculty || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [departments],
  );
  const facultyOf = (department) => (department.faculty || '').trim() || msg('FE_REGISTER_OTHER_SCHOOL', 'Other');
  const visibleDepartments = useMemo(() => {
    const scoped = faculties.length === 0 || !faculty ? departments : departments.filter((d) => facultyOf(d) === faculty);
    return [...scoped].sort((a, b) => a.name.localeCompare(b.name));
  }, [departments, faculty, faculties.length]);

  // Coming back to the step with a department already picked restores its school.
  useEffect(() => {
    if (faculty || !departmentId) return;
    const chosen = departments.find((d) => d.id === departmentId);
    if (chosen) setFaculty(facultyOf(chosen));
  }, [departments, departmentId, faculty]);

  const today = new Date().toISOString().slice(0, 10);
  const unavailable = (stepId === 'department' || stepId === 'academic_level')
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
    if (stepId === 'department') {
      const department = departments.find((d) => d.id === departmentId);
      if (faculties.length > 0 && !faculty) { setError(msg('FE_PROFILE_SCHOOL_REQUIRED', 'Pick your school or faculty to continue.')); return; }
      if (!department) { setError(msg('FE_PROFILE_DEPARTMENT_REQUIRED', 'Pick your department to continue.')); return; }
      save({ department: department.name });
      return;
    }
    if (stepId === 'academic_level') {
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

  if (!step || postponed) return null;

  const fieldClass = 'w-full appearance-none rounded-xl border border-border bg-background py-3 pl-11 pr-4 text-sm font-medium text-foreground focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/25 disabled:opacity-50';
  const labelClass = 'mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-muted-foreground';

  return (
    <section className="overflow-hidden rounded-3xl border border-border bg-card shadow-card" aria-labelledby="profile-completion-title">
      {/* Header: the step, not the whole form. One icon, one question, one exit. */}
      <div className="flex items-start gap-3 border-b border-border bg-secondary/50 px-4 py-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <step.Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            {msg('FE_PROFILE_CARD_EYEBROW', 'Finish your profile')} · Step {stepIndex + 1} of 3
          </p>
          <h2 id="profile-completion-title" className="mt-0.5 font-heading text-[15px] font-extrabold leading-snug text-foreground">
            {msg(copy.titleKey, copy.title)}
          </h2>
        </div>
        {variant !== 'checkout' && (
          <button type="button" onClick={postpone} className="shrink-0 rounded-full px-2 py-1 text-[11px] font-bold text-muted-foreground hover:bg-card hover:text-foreground">
            {msg('FE_PROFILE_LATER', 'Later')}
          </button>
        )}
      </div>

      <div className="space-y-3.5 p-4">
        {/* Stepper: named, numbered, and honest about what is left. */}
        <ol className="flex items-start gap-1.5" aria-label="Profile steps">
          {STEPS.map((s, i) => {
            const done = i < stepIndex;
            const current = i === stepIndex;
            return (
              <li key={s.id} className="flex flex-1 items-start gap-1.5">
                <div className="flex flex-1 flex-col items-center gap-1">
                  <span
                    aria-current={current ? 'step' : undefined}
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
                      done ? 'bg-primary text-white' : current ? 'bg-primary/15 text-primary ring-1 ring-primary/40' : 'bg-secondary text-muted-foreground'
                    }`}
                  >
                    {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                  </span>
                  <span className={`text-[10px] font-semibold ${current ? 'text-foreground' : 'text-muted-foreground'}`}>{s.label}</span>
                </div>
                {i < STEPS.length - 1 && <span className={`mt-3 h-px flex-1 ${done ? 'bg-primary/50' : 'bg-border'}`} aria-hidden="true" />}
              </li>
            );
          })}
        </ol>

        <p className="text-xs leading-relaxed text-muted-foreground">{msg(copy.bodyKey, copy.body)}</p>

        {variant === 'checkout' && (
          <p className="rounded-xl bg-secondary/60 px-3 py-2 text-[11px] font-semibold leading-relaxed text-foreground">
            {msg('FE_PROFILE_COMPLETE_CHECKOUT_BODY', 'Add these details to place this order. You only do this once.')}
          </p>
        )}

        {unavailable ? (
          <div role="alert" className="rounded-xl border border-border p-3 text-sm text-destructive">
            {msg('REFERENCE_DATA_UNAVAILABLE', 'This list is temporarily unavailable. Please try again.')}
            <button type="button" onClick={() => setRetry((value) => value + 1)} className="ml-2 font-bold underline">
              {msg('FE_PLATFORM_RETRY', 'Retry')}
            </button>
          </div>
        ) : stepId === 'department' ? (
          <div className="space-y-3">
            {faculties.length > 0 && (
              <div>
                <label htmlFor="profile-faculty" className={labelClass}>{msg('FE_PROFILE_SCHOOL_LABEL', 'School / faculty')}</label>
                <div className="relative">
                  <Building2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <select
                    id="profile-faculty"
                    className={fieldClass}
                    value={faculty}
                    disabled={loading || saving}
                    onChange={(event) => { setFaculty(event.target.value); setDepartmentId(''); }}
                  >
                    <option value="">{msg('FE_PROFILE_SCHOOL_PLACEHOLDER', 'Pick your school or faculty')}</option>
                    {faculties.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <ChevronRight className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 rotate-90 text-muted-foreground" aria-hidden="true" />
                </div>
              </div>
            )}
            <div>
              <label htmlFor="profile-department" className={labelClass}>{msg('FE_PROFILE_DEPARTMENT_LABEL', 'Department')}</label>
              <div className="relative">
                <GraduationCap className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <select
                  id="profile-department"
                  className={fieldClass}
                  value={departmentId}
                  disabled={loading || saving || (faculties.length > 0 && !faculty)}
                  onChange={(event) => setDepartmentId(event.target.value)}
                >
                  <option value="">
                    {faculties.length > 0 && !faculty
                      ? msg('FE_PROFILE_DEPARTMENT_FIRST', 'Choose your school or faculty first')
                      : msg('FE_PROFILE_DEPARTMENT_PLACEHOLDER', 'Pick your department')}
                  </option>
                  {visibleDepartments.map((department) => (
                    <option key={department.id} value={department.id}>{department.name}</option>
                  ))}
                </select>
                <ChevronRight className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 rotate-90 text-muted-foreground" aria-hidden="true" />
              </div>
            </div>
          </div>
        ) : stepId === 'academic_level' ? (
          <div>
            <label htmlFor="profile-level" className={labelClass}>{msg('FE_PROFILE_LEVEL_LABEL', 'Level')}</label>
            <div className="relative">
              <GraduationCap className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <select
                id="profile-level"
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
              <ChevronRight className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 rotate-90 text-muted-foreground" aria-hidden="true" />
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="profile-birthday" className={labelClass}>{msg('FE_PROFILE_DOB_LABEL', 'Birthday')}</label>
            <div className="relative">
              <Cake className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                id="profile-birthday"
                type="date"
                className={fieldClass}
                value={birthday}
                max={today}
                disabled={saving}
                onChange={(event) => setBirthday(event.target.value)}
              />
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
              {msg('FE_PROFILE_DOB_LOCK_NOTE', 'Your birthday is used for birthday rewards, so it is set once. Ask the team if it needs correcting.')}
            </p>
          </div>
        )}

        {error && <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">{error}</p>}

        <button
          type="button"
          onClick={handleSave}
          disabled={saving || loading || unavailable}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3.5 font-bold text-white transition-opacity disabled:opacity-50"
        >
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {msg('FE_PROFILE_COMPLETE_SAVING', 'Saving...')}
            </>
          ) : (
            <>
              {msg(copy.actionKey, copy.action)}
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </button>

        <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
          {msg('FE_PROFILE_SAVE_NOTE', 'Each answer saves on its own. You can pause and pick this up later.')}
        </p>
      </div>
    </section>
  );
}
