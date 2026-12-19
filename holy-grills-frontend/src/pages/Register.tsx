import { isNativeApp } from '@/native/platform';
import { flushNativeSession } from '@/native/secureSession';
import { useState, useEffect, useId, useRef } from 'react';
import { Link, useSearchParams, useLocation } from 'react-router-dom';
import { ArrowRight, Mail, Lock, User, Phone, Calendar, Gift, ChevronDown, AlertCircle, Info, Eye, EyeOff, BookOpen, GraduationCap, MapPin, Search } from 'lucide-react';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { liveApi } from '@/lib/liveApi';
import { msg } from '@/lib/messages';
import { getStoredCampusId } from '@/lib/campusContext';
import { toast } from '@/components/ui/use-toast';
import AuthShell from '@/components/auth/AuthShell';
import AuthField from '@/components/auth/AuthField';
import { haptic } from '@/lib/haptic';

const ROLE_HOME = { admin: '/admin', super_admin: '/admin', kitchen: '/kitchen', rider: '/rider', student: '/' };
const STUDENT_HOME = '/';

export default function Register() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const from = location.state?.from;
  const guestOrderReturn = typeof from === 'string' && /^\/orders\/[0-9a-f-]{36}(?:\?[^#]*)?$/i.test(from) ? from : null;
  const giftReturn = typeof from === 'string' && /^\/wallet\?gift_to=[A-Za-z0-9_-]{3,80}(?:&[^#]*)?$/.test(from) ? from : null;
  const { register } = useHolyGrill();
  const [form, setForm] = useState({
    full_name: '', nickname: '', email: searchParams.get('email') || '', password: '', confirm: '',
    phone: '', date_of_birth: '', campus_id: getStoredCampusId() || '', department_id: '', academic_level_id: '', referred_by: searchParams.get('ref') || searchParams.get('referral') || '',
  });
  const [step, setStep] = useState(1);
  const [terms, setTerms] = useState(false);
  const [promotionalEmails, setPromotionalEmails] = useState(false);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [departments, setDepartments] = useState([]);
  const [faculty, setFaculty] = useState('');
  const [schoolSearch, setSchoolSearch] = useState('');
  const [departmentSearch, setDepartmentSearch] = useState('');
  const [academicLevels, setAcademicLevels] = useState([]);
  const [campuses, setCampuses] = useState([]);

  const [referencesError, setReferencesError] = useState(false);
  const [referencesLoading, setReferencesLoading] = useState(true);
  const [referenceRetry, setReferenceRetry] = useState(0);
  const loadedReference = useRef<string | null>(null);
  useEffect(() => {
    const key = `${form.campus_id}:${referenceRetry}`;
    if (loadedReference.current === key) return;
    let active = true;
    setReferencesLoading(true);
    setReferencesError(false);
    setDepartments([]);
    setAcademicLevels([]);
    const load = async () => {
      try {
        const snapshot = await liveApi.auth.registrationOptions(form.campus_id ? { campus_id: form.campus_id } : {}, referenceRetry > 0);
        if (!active) return;
        setCampuses(snapshot.campuses);
        setDepartments(snapshot.departments);
        setAcademicLevels(snapshot.levels);
        loadedReference.current = `${snapshot.campus_id || form.campus_id}:${referenceRetry}`;
        if (!form.campus_id && snapshot.campus_id) setForm(old => ({ ...old, campus_id: snapshot.campus_id }));
      } catch (error) {
        if (active) {
          // A previously selected campus may have been retired. Keep the
          // active campus selector available so the student can recover.
          if (Array.isArray(error.detail?.campuses)) setCampuses(error.detail.campuses);
          setReferencesError(true);
        }
      }
      finally { if (active) setReferencesLoading(false); }
    };
    load();
    return () => { active = false; };
  }, [form.campus_id, referenceRetry]);

  const set = (k, v) => {
    if (k === 'campus_id') { setFaculty(''); setSchoolSearch(''); setDepartmentSearch(''); }
    setForm((old) => ({ ...old, [k]: v,
      ...(k === 'campus_id' ? { department_id: '', academic_level_id: '' } : {}),
    }));
  };
  const schoolFor = (department) => department.faculty?.trim() || msg('FE_REGISTER_OTHER_SCHOOL', 'Other');
  const hasSchools = departments.some((department) => department.faculty?.trim());
  const schools = hasSchools ? [...new Set(departments.map(schoolFor))].sort((a, b) => a.localeCompare(b)) : [];
  const matchingSchools = schools.filter((school) => school.toLocaleLowerCase().includes(schoolSearch.trim().toLocaleLowerCase()));
  // Keep the chosen option mounted while searching, so native selects never
  // display a different value from the saved form selection.
  const visibleSchools = schools.filter((school) => school === faculty || matchingSchools.includes(school));
  const schoolDepartments = departments.filter((department) => !hasSchools || schoolFor(department) === faculty);
  const matchingDepartments = schoolDepartments.filter((department) => department.name.toLocaleLowerCase().includes(departmentSearch.trim().toLocaleLowerCase()));
  const visibleDepartments = schoolDepartments.filter((department) => department.id === form.department_id || matchingDepartments.includes(department))
    .sort((a, b) => a.name.localeCompare(b.name));

  const strength = (() => {
    let s = 0;
    if (form.password.length >= 8) s++;
    if (/[A-Z]/.test(form.password)) s++;
    if (/[a-z]/.test(form.password)) s++;
    if (/\d/.test(form.password)) s++;
    if (/[^A-Za-z0-9]/.test(form.password)) s++;
    return s;
  })();

  // Only guard the form's own integrity here — never the business rules.
  // Age, password policy, phone format and every other rule belong to the
  // backend: it decides what is valid and its message is what the user sees.
  const validateStep = (current: number) => {
    if (current === 1) {
      if (!form.full_name.trim()) return msg('FE_REGISTER_NAME_REQUIRED', 'Please enter your full name.');
      if (!form.email.trim()) return msg('FE_REGISTER_EMAIL_REQUIRED', 'Please enter your email.');
      if (!form.phone.trim()) return msg('FE_REGISTER_PHONE_REQUIRED', 'Please enter your phone number.');
      if (!form.password) return msg('FE_REGISTER_PASSWORD_REQUIRED', 'Please enter a password.');
      if (form.password !== form.confirm) return msg('FE_REGISTER_PASSWORD_MISMATCH', 'Passwords do not match.');
    }
    if (current === 2) {
      if (!form.campus_id && campuses.length > 1) return msg('FE_REGISTER_CAMPUS_REQUIRED', 'Please select your campus.');
      if (!form.date_of_birth) return msg('FE_REGISTER_DOB_REQUIRED', 'Please enter your date of birth.');
    }
    if (current === 3) {
      if (hasSchools && !faculty) return msg('FE_REGISTER_SCHOOL_REQUIRED', 'Please select your school or faculty.');
      if (!form.department_id) return msg('FE_REGISTER_DEPARTMENT_REQUIRED', 'Please select your department.');
      if (!form.academic_level_id) return msg('FE_REGISTER_LEVEL_REQUIRED', 'Please select your academic level.');
      if (!terms) return msg('FE_REGISTER_TERMS_REQUIRED', 'Please accept the Terms & Conditions.');
    }
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (step > 1 && (referencesLoading || referencesError)) return;
    const v = validateStep(step);
    if (v) { setError(v); return; }
    if (step < 3) { setStep(step + 1); return; }
    // Recheck all steps before submitting, including after campus changes.
    for (const previous of [1, 2]) {
      const issue = validateStep(previous);
      if (issue) { setStep(previous); setError(issue); return; }
    }
    setLoading(true);
    try {
      const phone = form.phone.startsWith('0') ? '+234' + form.phone.slice(1) : form.phone;
      const data = await register({
        full_name: form.full_name,
        promotional_emails: promotionalEmails,
        nickname: form.nickname.trim() || undefined,
        email: form.email.toLowerCase(),
        password: form.password,
        phone,
        date_of_birth: form.date_of_birth,
        campus_id: form.campus_id || undefined,
        department_id: form.department_id,
        academic_level_id: form.academic_level_id,
        department: departments.find((d) => d.id === form.department_id)?.name || undefined,
        academic_level: (() => { const l = academicLevels.find((x) => x.id === form.academic_level_id); return l ? (l.value || l.name || l.label || l.level) : undefined; })(),
        referred_by_code: form.referred_by || undefined,
      });
      // Supabase email confirmation is OFF — if session exists, navigate to home.
      // Queue the student tour even when the backend requires a separate login;
      // Home consumes it only after an authenticated student session is ready.
      const role = data?.role || data?.user?.role || 'student';
      const isStaff = ['admin', 'super_admin', 'kitchen', 'rider'].includes(role);
      if (!isStaff) localStorage.setItem('hg_onboarding_tour_pending', '1');
      const hasSession = data?.session || data?.access_token;
      if (hasSession) {
        haptic('success');
        toast({ title: msg('FE_REGISTER_SUCCESS_TITLE', "You're in ❤️‍🔥"), description: msg('FE_REGISTER_SUCCESS_BODY', 'Welcome to Holy Grills.') });
        if (isNativeApp()) await flushNativeSession();
        window.location.href = isStaff ? (ROLE_HOME[role] || '/admin') : (guestOrderReturn || giftReturn || STUDENT_HOME);
        return;
      }
      // No session returned — show generic notice (anti-enumeration: don't reveal if email confirmation is required)
      setInfo(data?.message || 'Account created. You can now log in.');
      setLoading(false);
    } catch (err) {
      haptic('error');
      setError(err.message);
    }
    setLoading(false);
  };

  return (
    <AuthShell>
      <form onSubmit={handleSubmit} className="w-full bg-card rounded-2xl border border-border shadow-card p-6 space-y-3.5 animate-slide-up">
        <div className="text-center mb-1">
          <h1 className="font-heading font-bold text-xl text-foreground">Join Holy Grills</h1>
          <p className="text-xs text-muted-foreground mt-1">Create your account in three short steps.</p>
        </div>
        <div aria-label={`Step ${step} of 3`} className="space-y-2">
          <div className="flex justify-between text-xs font-bold text-muted-foreground"><span>{['Your details', 'Your campus', 'Your studies'][step - 1]}</span><span>Step {step} of 3</span></div>
          <div className="flex gap-1" aria-hidden="true">{[1, 2, 3].map(n => <span key={n} className={`h-1.5 flex-1 rounded-full ${n <= step ? 'bg-primary' : 'bg-border'}`} />)}</div>
        </div>

        {referencesError && <div role="alert" className="text-sm text-destructive">
          {msg('REFERENCE_DATA_UNAVAILABLE', 'This list is temporarily unavailable. Please try again.')}
          <button type="button" onClick={() => setReferenceRetry((v) => v + 1)} className="ml-2 underline">{msg('FE_PLATFORM_RETRY', 'Retry')}</button>
        </div>}
        {step === 1 && <>
        <AuthField icon={User} label="Full Name" value={form.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder="Jane Doe" autoComplete="name" />
        <AuthField icon={User} label="Nickname (optional)" value={form.nickname} onChange={(e) => set('nickname', e.target.value)} placeholder="e.g. Speedy" />

        <AuthField icon={Mail} label="Email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="student@futa.edu.ng" autoComplete="email" />

        <AuthField icon={Phone} label="Phone Number" type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="08012345678 or +2348012345678" autoComplete="tel" />

        <AuthField
          icon={Lock}
          label="Password (min 8, uppercase + number + special)"
          type={showPw ? 'text' : 'password'}
          value={form.password}
          onChange={(e) => set('password', e.target.value)}
          placeholder="••••••••"
          autoComplete="new-password"
          trailing={
            <button type="button" onClick={() => setShowPw((v) => !v)} className="text-muted-foreground hover:text-foreground transition p-1" aria-label={showPw ? 'Hide password' : 'Show password'} tabIndex={-1}>
              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          }
        />
        {form.password.length > 0 && (
          <div className="flex gap-1 -mt-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${i < strength ? (strength <= 2 ? 'bg-primary' : strength <= 3 ? 'bg-accent' : 'bg-success') : 'bg-border'}`} />
            ))}
          </div>
        )}

        <AuthField
          icon={Lock}
          label="Confirm Password"
          type={showConfirm ? 'text' : 'password'}
          value={form.confirm}
          onChange={(e) => set('confirm', e.target.value)}
          placeholder="••••••••"
          autoComplete="new-password"
          trailing={
            <button type="button" onClick={() => setShowConfirm((v) => !v)} className="text-muted-foreground hover:text-foreground transition p-1" aria-label={showConfirm ? 'Hide password' : 'Show password'} tabIndex={-1}>
              {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          }
        />

        </>}
        {step === 2 && <>
        {/* Campus — Domain 0 multi-tenancy. Prefilled from the guest gate
            selection; user can confirm/switch. Sent as campus_id on register. */}
        {campuses.length > 0 && (
          <SelectField icon={MapPin} label="Campus" value={form.campus_id} onChange={(e) => set('campus_id', e.target.value)} placeholder="Pick your campus">
            {campuses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </SelectField>
        )}

        <AuthField icon={Calendar} label="When's your birthday?" type="date" value={form.date_of_birth} onChange={(e) => set('date_of_birth', e.target.value)} />

        </>}
        {step === 3 && <>
        {hasSchools && <SelectField
          disabled={referencesLoading || referencesError || !form.campus_id}
          icon={GraduationCap}
          label={msg('FE_REGISTER_SCHOOL_LABEL', 'School / faculty')}
          value={faculty}
          onChange={(event) => { setFaculty(event.target.value); setSchoolSearch(''); setDepartmentSearch(''); set('department_id', ''); }}
          searchValue={schoolSearch} onSearchChange={setSchoolSearch}
          searchLabel={msg('FE_REGISTER_SEARCH_SCHOOLS', 'Search schools or faculties')}
          noMatches={matchingSchools.length === 0}
          placeholder={msg('FE_REGISTER_SCHOOL_PLACEHOLDER', 'Pick your school or faculty')}
        >
          {visibleSchools.map((school) => <option key={school} value={school}>{school}</option>)}
        </SelectField>}

        <SelectField disabled={referencesLoading || referencesError || (hasSchools && !faculty)} icon={BookOpen} searchValue={departmentSearch} onSearchChange={setDepartmentSearch} searchLabel={msg('FE_REGISTER_SEARCH_DEPARTMENTS', 'Search departments')} noMatches={matchingDepartments.length === 0} label="What are you studying?" value={form.department_id || ''} onChange={(e) => set('department_id', e.target.value)} placeholder={hasSchools && !faculty ? msg('FE_REGISTER_SCHOOL_FIRST', 'Choose your school or faculty first') : msg('FE_REGISTER_DEPARTMENT_PLACEHOLDER', 'Pick your department')}>
          {visibleDepartments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </SelectField>

        <SelectField disabled={referencesLoading || referencesError} icon={GraduationCap} label="Your level" value={form.academic_level_id || ''} onChange={(e) => set('academic_level_id', e.target.value)} placeholder="Pick your level">
          {academicLevels.map((l) => (
            <option key={l.id} value={l.id}>{l.name || l.label || l.level}</option>
          ))}
        </SelectField>

        <AuthField icon={Gift} label="Referral Code (optional)" value={form.referred_by} onChange={(e) => set('referred_by', e.target.value.toUpperCase())} placeholder="JANE123" />

        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-beige-soft/60 border border-border cursor-pointer">
          <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="mt-0.5 w-4 h-4 accent-primary shrink-0" />
          <span className="text-[11px] text-foreground leading-relaxed">
            {msg('FE_REGISTER_TERMS', 'I agree to the Terms & Conditions and confirm I am at least 16 years old. Order notifications are sent separately.')} <Link to="/terms" className="text-primary font-bold">Terms & Conditions</Link>
          </span>
        </label>

        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-beige-soft/60 border border-border cursor-pointer">
          <input type="checkbox" checked={promotionalEmails} onChange={(e) => setPromotionalEmails(e.target.checked)} className="mt-0.5 w-4 h-4 accent-primary shrink-0" />
          <span className="text-[11px] text-foreground leading-relaxed">{msg('FE_REGISTER_PROMOTIONAL_EMAILS', 'Email me promotions, offers and product news (optional). You can unsubscribe at any time.')}</span>
        </label>

        </>}

        {error && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-destructive/10 border border-destructive/20">
            <AlertCircle className="w-4 h-4 text-destructive shrink-0" />
            <span className="text-xs text-destructive font-semibold">{error}</span>
          </div>
        )}

        {info && (
          <div className="space-y-2">
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-accent/10 border border-accent/20">
              <Info className="w-4 h-4 text-accent shrink-0 mt-0.5" />
              <span className="text-xs text-foreground font-medium leading-relaxed">{info}</span>
            </div>
            <div className="flex items-center gap-3 text-xs px-1">
              <Link to="/login" state={guestOrderReturn ? { from: guestOrderReturn } : undefined} className="text-primary font-bold hover:underline">Log in</Link>
              <span className="text-muted-foreground">·</span>
              <Link to="/forgot-password" className="text-primary font-bold hover:underline">Reset password</Link>
            </div>
          </div>
        )}

        {step > 1 && <button type="button" disabled={loading} onClick={() => { setStep(step - 1); setError(null); setInfo(null); }} className="w-full py-2 text-sm font-bold text-muted-foreground hover:text-foreground">Back</button>}
        <button type="submit" disabled={loading || (step > 1 && (referencesLoading || referencesError))} className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-gradient-cta text-white font-bold shadow-glow disabled:opacity-60 active:scale-[0.98] transition-transform">
          {loading ? (
            <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
          ) : (
            <>{step === 3 ? 'Create Account' : 'Continue'} <ArrowRight className="w-4 h-4" /></>
          )}
        </button>
      </form>

      <p className="text-center text-sm text-muted-foreground mt-5">
        Already have an account?{' '}
        <Link to="/login" state={guestOrderReturn ? { from: guestOrderReturn } : undefined} className="text-primary font-bold hover:underline">Log in</Link>
      </p>
    </AuthShell>
  );
}

function SelectField({ icon: Icon, label, value, onChange, placeholder, children, disabled = false, searchValue = undefined, onSearchChange = undefined, searchLabel = undefined, noMatches = false }) {
  const inputId = useId();
  return (
    <div>
      <label htmlFor={inputId} className="block text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-1.5">{label}</label>
      {onSearchChange && <div className="relative mb-1.5">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <input type="search" aria-label={searchLabel} placeholder={searchLabel} value={searchValue} disabled={disabled}
          onChange={(event) => onSearchChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
          className="w-full pl-10 pr-3 py-2 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50" />
      </div>}
      {onSearchChange && searchValue?.trim() && noMatches && <p role="status" className="text-xs text-muted-foreground mb-1.5">{msg('FE_REGISTER_SEARCH_EMPTY', 'No matches. Clear your search to browse all options.')}</p>}
      <div className="relative">
        <Icon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <select id={inputId}
          disabled={disabled}
          value={value}
          onChange={onChange}
          className="w-full pl-10 pr-9 py-3 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary/40 transition appearance-none"
        >
          <option value="">{placeholder}</option>
          {children}
        </select>
        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
      </div>
    </div>
  );
}