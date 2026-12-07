import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { VALIDATION_LIMITS } from '../types';

type AuthMode = 'login' | 'signup' | 'forgot';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please double-check your credentials.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few moments before trying again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before finishing.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in your Firebase Console (Authentication → Sign-in method → Email/Password). You can continue with Google right now.';
    default:
      return err instanceof Error ? err.message : 'Unable to complete authentication.';
  }
}

function getPasswordStrength(password: string): { label: string; score: number; color: string } {
  if (!password) return { label: '', score: 0, color: 'bg-slate-700' };
  let score = 0;
  if (password.length >= 8) score++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;

  if (score <= 1) return { label: 'Weak', score: 1, color: 'bg-red-500' };
  if (score === 2) return { label: 'Fair', score: 2, color: 'bg-amber-500' };
  if (score === 3) return { label: 'Good', score: 3, color: 'bg-blue-500' };
  return { label: 'Strong', score: 4, color: 'bg-emerald-500' };
}

export function AuthScreen() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const strength = getPasswordStrength(password);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setInfo('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirm(false);
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    setError('');
    setInfo('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const cleanEmail = email.trim();
    if (!EMAIL_RE.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (mode === 'forgot') {
      setSubmitting(true);
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setInfo(
          'Password reset link sent. Check your inbox (and spam folder) to choose a new password.'
        );
      } catch (err) {
        setError(mapFirebaseAuthError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup') {
      const cleanName = displayName.trim().slice(0, VALIDATION_LIMITS.displayNameMaxLength);
      if (cleanName.length < 2) {
        setError('Please enter your name (at least 2 characters).');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }

      setSubmitting(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, { displayName: cleanName });
        await sendEmailVerification(cred.user);
      } catch (err) {
        setError(mapFirebaseAuthError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Login mode
    setSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-clip bg-slate-950 text-slate-100 flex flex-col justify-between p-4 sm:p-6">
      {/* Subtle animated dark indigo/blue ambient mesh */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="auth-orb-primary absolute -top-32 -left-24 w-[28rem] h-[28rem] rounded-full bg-indigo-600/20 blur-3xl" />
        <div className="auth-orb-secondary absolute -bottom-32 -right-24 w-[30rem] h-[30rem] rounded-full bg-blue-600/20 blur-3xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[36rem] h-[20rem] rounded-full bg-violet-600/10 blur-3xl" />
      </div>

      {/* Top Bar */}
      <header className="relative z-10 max-w-6xl w-full mx-auto flex items-center justify-between py-2">
        <span className="text-lg font-bold tracking-tight text-white font-display whitespace-nowrap shrink-0">
          FocusAI
        </span>
        <div className="flex items-center gap-4 text-xs text-slate-400">
          <button
            type="button"
            onClick={() => switchMode(mode === 'signup' ? 'login' : 'signup')}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {mode === 'signup' ? 'Sign In' : 'Create Account'}
          </button>
        </div>
      </header>

      {/* Main Split / Centered Card */}
      <main className="relative z-10 max-w-5xl w-full mx-auto my-auto py-6 sm:py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Editorial Left Context (Desktop) */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="hidden lg:block lg:col-span-6 space-y-6"
        >
          <h1 className="text-4xl font-bold tracking-tight text-white leading-tight font-display">
            Plan your day, track progress, and act faster with FocusAI.
          </h1>
          <p className="text-base text-slate-400 leading-relaxed max-w-lg">
            Unify your tasks, timed reminders, interactive calendar, productivity analytics, and
            Gemini-powered personal assistant in one synced workspace.
          </p>
          <div className="pt-4 border-t border-slate-800/80 grid grid-cols-2 gap-6 text-sm">
            <div>
              <p className="font-semibold text-white">Real-Time Cloud Sync</p>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                Every task, reminder, and AI chat stays private to your verified Firebase account.
              </p>
            </div>
            <div>
              <p className="font-semibold text-white">AI Productivity Copilot</p>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                Create tasks by voice or chat, summarize workloads, and generate daily focus plans.
              </p>
            </div>
          </div>
        </motion.div>

        {/* Glassmorphic Auth Card */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 w-full max-w-md mx-auto"
        >
          <div className="bg-slate-900/80 backdrop-blur-xl border border-slate-800/90 rounded-2xl p-5 sm:p-8 shadow-2xl shadow-slate-950/60">
            {/* Segmented Mode Switcher (Login / Sign Up) */}
            {mode !== 'forgot' && (
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-950/90 border border-slate-800/80 rounded-xl mb-6">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`min-h-[40px] py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                    mode === 'login'
                      ? 'bg-slate-800 text-white shadow-xs'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className={`min-h-[40px] py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                    mode === 'signup'
                      ? 'bg-slate-800 text-white shadow-xs'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={mode}
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                {mode === 'forgot' && (
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Sign In
                  </button>
                )}

                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white font-display">
                  {mode === 'login'
                    ? 'Welcome back'
                    : mode === 'signup'
                    ? 'Create your account'
                    : 'Reset your password'}
                </h2>
                <p className="mt-1.5 text-sm text-slate-400">
                  {mode === 'login'
                    ? 'Sign in with your email or Google account to continue.'
                    : mode === 'signup'
                    ? 'Set up your personal FocusAI productivity workspace.'
                    : 'Enter your account email and we will send a secure reset link.'}
                </p>

                {error && (
                  <div className="mt-4 p-3 text-xs text-red-200 bg-red-950/60 border border-red-800/80 rounded-lg flex items-start gap-2 break-words">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {info && (
                  <div className="mt-4 p-3 text-xs text-emerald-200 bg-emerald-950/60 border border-emerald-800/80 rounded-lg flex items-start gap-2 break-words">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{info}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
                  {mode === 'signup' && (
                    <div>
                      <label
                        htmlFor="auth-name"
                        className="block text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Full Name
                      </label>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="auth-name"
                          type="text"
                          autoComplete="name"
                          required
                          maxLength={VALIDATION_LIMITS.displayNameMaxLength}
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Alex Morgan"
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm bg-slate-950/80 text-white placeholder:text-slate-500 border border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 transition-colors"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        required
                        maxLength={VALIDATION_LIMITS.emailMaxLength}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm bg-slate-950/80 text-white placeholder:text-slate-500 border border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 transition-colors"
                      />
                    </div>
                  </div>

                  {mode !== 'forgot' && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="auth-password"
                          className="text-xs font-medium text-slate-300"
                        >
                          Password
                        </label>
                        {mode === 'login' && (
                          <button
                            type="button"
                            onClick={() => switchMode('forgot')}
                            className="text-xs font-medium text-indigo-400 hover:text-indigo-300 transition-colors"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="auth-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                          required
                          minLength={6}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm bg-slate-950/80 text-white placeholder:text-slate-500 border border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-200 transition-colors rounded-md"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      {mode === 'signup' && password.length > 0 && (
                        <div className="mt-2 space-y-1">
                          <div className="grid grid-cols-4 gap-1">
                            {[1, 2, 3, 4].map((idx) => (
                              <div
                                key={idx}
                                className={`h-1 rounded-full transition-colors ${
                                  idx <= strength.score ? strength.color : 'bg-slate-800'
                                }`}
                              />
                            ))}
                          </div>
                          <p className="text-[11px] text-slate-400">
                            Password strength:{' '}
                            <span className="font-medium text-slate-200">{strength.label}</span>
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {mode === 'signup' && (
                    <div>
                      <label
                        htmlFor="auth-confirm"
                        className="block text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Confirm Password
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="auth-confirm"
                          type={showConfirm ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={6}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm bg-slate-950/80 text-white placeholder:text-slate-500 border border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirm((v) => !v)}
                          aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                          className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-200 transition-colors rounded-md"
                        >
                          {showConfirm ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  <motion.button
                    whileTap={{ scale: 0.99 }}
                    type="submit"
                    disabled={submitting || googleLoading}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white accent-gradient rounded-lg shadow-md shadow-indigo-950/50 disabled:opacity-60 transition-all"
                  >
                    {submitting
                      ? mode === 'forgot'
                        ? 'Sending link...'
                        : mode === 'signup'
                        ? 'Creating account...'
                        : 'Signing in...'
                      : mode === 'forgot'
                      ? 'Send Password Reset Link'
                      : mode === 'signup'
                      ? 'Create Account'
                      : 'Sign In'}
                  </motion.button>
                </form>

                {mode !== 'forgot' && (
                  <>
                    <div className="my-5 flex items-center gap-3">
                      <div className="h-px flex-1 bg-slate-800" />
                      <span className="text-xs text-slate-500">or continue with</span>
                      <div className="h-px flex-1 bg-slate-800" />
                    </div>

                    <motion.button
                      whileTap={{ scale: 0.99 }}
                      type="button"
                      disabled={googleLoading || submitting}
                      onClick={() => void handleGoogleSignIn()}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-slate-100 bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 disabled:opacity-60 rounded-lg transition-colors"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                        />
                        <path
                          fill="#34A853"
                          d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                        />
                      </svg>
                      <span>{googleLoading ? 'Connecting...' : 'Continue with Google'}</span>
                    </motion.button>
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>
      </main>

      <footer className="relative z-10 max-w-6xl w-full mx-auto text-center text-xs text-slate-500 py-2">
        FocusAI · Private Firestore Sync &amp; AI Productivity Workspace
      </footer>
    </div>
  );
}

interface EmailVerificationGateProps {
  user: User;
  onVerified: () => Promise<void>;
}

export function EmailVerificationGate({ user, onVerified }: EmailVerificationGateProps) {
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleCheckVerification = async () => {
    setChecking(true);
    setError('');
    setMessage('');
    try {
      await reload(user);
      await user.getIdToken(true);
      if (user.emailVerified) {
        await onVerified();
      } else {
        setError('Your email is not verified yet. Please click the link we sent to your inbox.');
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setError('');
    setMessage('');
    try {
      await sendEmailVerification(user);
      setMessage('A fresh verification link has been sent to your email address.');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl"
      >
        <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 mb-5">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <h1 className="text-xl font-bold text-white font-display">Verify your email address</h1>
        <p className="mt-2 text-sm text-slate-400 leading-relaxed">
          To protect your private Firestore tasks and reminders, please click the verification link
          sent to <strong className="text-slate-200 break-all">{user.email}</strong>.
        </p>

        {error && (
          <div className="mt-4 p-3 text-xs text-red-200 bg-red-950/60 border border-red-800 rounded-lg">
            {error}
          </div>
        )}
        {message && (
          <div className="mt-4 p-3 text-xs text-emerald-200 bg-emerald-950/60 border border-emerald-800 rounded-lg">
            {message}
          </div>
        )}

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheckVerification()}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white accent-gradient rounded-lg transition-all disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            {checking ? 'Checking status...' : 'I have verified my email'}
          </button>

          <button
            type="button"
            disabled={resending}
            onClick={() => void handleResend()}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors disabled:opacity-60"
          >
            <Mail className="w-4 h-4" />
            {resending ? 'Sending...' : 'Resend Verification Email'}
          </button>

          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-400 hover:text-white transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out and use another account
          </button>
        </div>
      </motion.div>
    </div>
  );
}
