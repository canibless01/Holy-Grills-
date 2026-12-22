import { useState, useRef, useEffect } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { Mail, Lock, ArrowRight, Check, Eye, EyeOff } from 'lucide-react';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { toast } from '@/components/ui/use-toast';
import { msg } from '@/lib/messages';
import { localStore } from '@/lib/storage';
import AuthShell from '@/components/auth/AuthShell';
import AuthField from '@/components/auth/AuthField';
import { haptic } from '@/lib/haptic';

// Role-based login — after POST /api/auth/login the user's role routes them:
// admin/super_admin → /admin, kitchen → /kitchen, rider → /rider, student → /dashboard.
const ROLE_HOME = { admin: '/admin', super_admin: '/admin', community_manager: '/admin', event_organizer: '/event-manager', kitchen: '/kitchen', rider: '/rider', student: '/dashboard' };

const loginDestination = (role, from, teamMember = false) => {
  const isStaff = ['admin', 'super_admin', 'kitchen', 'rider'].includes(role);
  // Team membership is additive: a member who also holds a staff panel keeps
  // that panel as their landing page. Only a member with no staff panel is
  // sent straight to their team week.
  if (teamMember && !isStaff && (!from || from === '/team')) return '/team';
  const studentRoutes = ['/', '/menu', '/cart', '/checkout', '/orders', '/track-orders', '/dashboard', '/hp-education', '/rewards', '/wallet', '/profile', '/addresses', '/notifications', '/notification-preferences', '/referrals', '/order-locks', '/streak', '/leaderboard', '/events', '/marketplace', '/faq', '/terms', '/our-story', '/hall-of-fame'];
  const isStudentRoute = (p) => {
    if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.includes(String.fromCharCode(92)) || p.includes(String.fromCharCode(10)) || p.includes(String.fromCharCode(13))) return false;
    const path = p.split(/[?#]/)[0];
    return studentRoutes.includes(path) || ['menu', 'orders', 'marketplace', 'events'].some(family => path.startsWith('/' + family + '/'));
  };
  let dest;
  if (isStaff) {
    dest = ROLE_HOME[role] || '/admin';
  } else if (from && isStudentRoute(from)) {
    dest = from;
  } else {
    dest = ROLE_HOME[role] || '/';
  }
  return dest;
};

// "Remember me" has two halves:
//   1. This app keeps the email address, so the sign-in screen opens pre-filled.
//   2. The password stays with the BROWSER's password manager — that is the
//      "save password?" prompt, and it is what pre-fills the password on the
//      next visit. Storing a password in localStorage would put it inside
//      reach of any script on the page, so we deliberately do not.
// For (2) to fire, Chrome/Safari/Edge need a real form submission: the fields
// must carry a `name` and the classic autocomplete tokens, and the form must be
// submitted (not have its handler called directly). Both are set up below.
const REMEMBER_FLAG = 'hg_remember';
const REMEMBER_EMAIL = 'hg_remember_email';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, user, isLoading } = useHolyGrill();
  const [email, setEmail] = useState(() => localStore.getItem(REMEMBER_EMAIL) || '');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(() => localStore.getItem(REMEMBER_FLAG) !== '0');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showPw, setShowPw] = useState(false);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const formRef = useRef(null);

  useEffect(() => {
    if (!isLoading && user?.role && !loading) {
      navigate(loginDestination(user.role, location.state?.from, !!user.profile?.team_workspace), { replace: true });
    }
  }, [isLoading, user?.role, user?.profile?.team_workspace, loading, location.state?.from, navigate]);

  const doLogin = async (emailVal, passwordVal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await login(emailVal, passwordVal);
      const role = data?.role || data?.user?.role || 'student';
      haptic('success');
      toast({ title: msg('FE_LOGIN_WELCOME_TITLE', '🔥 Welcome back!'), description: msg('FE_LOGIN_WELCOME_BODY', 'Good to see you again, {name}.', { name: data?.user?.full_name?.split(' ')[0] || 'griller' }) });
      navigate(loginDestination(role, location.state?.from, !!data?.team_workspace), { replace: true });
    } catch (err) {
      haptic('error');
      setError(err.message || msg('FE_LOGIN_FAILED', 'Login failed'));
    }
    setLoading(false);
  };

  // Persist (or forget) the remembered identity. Called from the real submit
  // path only — an autofilled-but-never-submitted form must not save anything.
  const applyRemember = (shouldRemember, emailVal) => {
    if (shouldRemember) {
      localStore.setItem(REMEMBER_FLAG, '1');
      if (emailVal) localStore.setItem(REMEMBER_EMAIL, emailVal.trim());
    } else {
      localStore.setItem(REMEMBER_FLAG, '0');
      localStore.removeItem(REMEMBER_EMAIL);
    }
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    // Read the DOM as well as state: a browser-autofilled field fills the
    // input without ever firing React's onChange, so `email`/`password` can
    // still be empty at the moment the user (or the browser) submits.
    const emailVal = (email || emailRef.current?.value || '').trim();
    const passwordVal = password || passwordRef.current?.value || '';
    setEmail(emailVal);
    setPassword(passwordVal);
    applyRemember(remember, emailVal);
    await doLogin(emailVal, passwordVal);
  };

  const onRememberChange = (next) => {
    setRemember(next);
    // Switching it off must forget the stored identity immediately — otherwise
    // the address is still pre-filled on the next visit.
    if (!next) {
      localStore.setItem(REMEMBER_FLAG, '0');
      localStore.removeItem(REMEMBER_EMAIL);
    } else {
      localStore.setItem(REMEMBER_FLAG, '1');
      if (emailRef.current?.value) localStore.setItem(REMEMBER_EMAIL, emailRef.current.value.trim());
    }
  };


  return (
    <AuthShell>
      <form ref={formRef} onSubmit={handleSubmit} className="w-full bg-card rounded-2xl border border-border shadow-card p-6 space-y-4 animate-slide-up">
        <div className="text-center mb-1">
          <h1 className="font-heading font-bold text-xl text-foreground">Welcome to the fire ❤️‍🔥</h1>
          <p className="text-xs text-muted-foreground mt-1">Order. Earn. Show up.</p>
        </div>

        <AuthField
          icon={Mail}
          label="Email"
          type="email"
          name="email"
          inputRef={emailRef}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="student@futa.edu.ng"
          required
          autoComplete="username"
        />

        <AuthField
          icon={Lock}
          label="Password"
          type={showPw ? 'text' : 'password'}
          name="password"
          inputRef={passwordRef}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          required
          autoComplete="current-password"
          trailing={
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              className="text-muted-foreground hover:text-foreground transition p-1"
              aria-label={showPw ? 'Hide password' : 'Show password'}
              tabIndex={-1}
            >
              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          }
        />

        {/* Remember me + forgot password */}
        <div className="flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 cursor-pointer select-none min-w-0">
            <span className={`w-4 h-4 shrink-0 rounded-[6px] border flex items-center justify-center transition-all ${remember ? 'bg-primary border-primary' : 'bg-card border border-border'}`}>
              {remember && <Check className="w-3 h-3 text-white" />}
            </span>
            <input type="checkbox" name="remember" checked={remember} onChange={(e) => onRememberChange(e.target.checked)} className="sr-only" />
            <span className="text-xs font-semibold text-muted-foreground truncate">Remember me</span>
          </label>
          <Link to="/forgot-password" className="text-xs text-muted-foreground font-semibold hover:text-primary transition shrink-0">Forgot password?</Link>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-destructive/10 border border-destructive/20">
            <span className="text-xs text-destructive font-semibold">{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-gradient-cta text-white font-bold shadow-glow disabled:opacity-60 active:scale-[0.98] transition-transform"
        >
          {loading ? (
            <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
          ) : (
            <>Sign In <ArrowRight className="w-4 h-4" /></>
          )}
        </button>

        <div className="text-center pt-0.5">
          <Link to="/register" state={{ from: location.state?.from }} className="text-xs text-primary font-bold hover:underline">Create account →</Link>
        </div>
      </form>
    </AuthShell>
  );
}
