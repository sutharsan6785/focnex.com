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
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  RefreshCw,
  User as UserIcon,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { EditorialImage } from './EditorialImage';

type AuthViewMode = 'welcome' | 'login' | 'signup' | 'forgot';

interface AuthScreenProps {
  onContinueAsGuest: () => void;
  hasExistingGuestData?: boolean;
  initialMode?: AuthViewMode;
  isUpgradeFromGuest?: boolean;
  onCancelUpgrade?: () => void;
}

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
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console. You can continue as Guest or sign in with Google right now.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing authentication.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

function getPasswordStrength(password: string): { label: string; score: number } {
  if (!password) return { label: '', score: 0 };
  let score = 0;
  if (password.length >= 6) score++;
  if (password.length >= 10) score++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score++;
  if (score <= 1) return { label: 'Weak', score: 1 };
  if (score === 2) return { label: 'Fair', score: 2 };
  if (score === 3) return { label: 'Good', score: 3 };
  return { label: 'Strong', score: 4 };
}

export function AuthScreen({
  onContinueAsGuest,
  hasExistingGuestData = false,
  initialMode = 'welcome',
  isUpgradeFromGuest = false,
  onCancelUpgrade,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthViewMode>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const strength = getPasswordStrength(password);

  const switchMode = (next: AuthViewMode) => {
    setMode(next);
    setError('');
    setInfo('');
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

  const handleEmailSubmit = async (e: React.FormEvent) => {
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
          'Password reset link sent. Check your inbox and spam folder to choose a new password.'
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
      const cleanName = displayName.trim();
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

    setSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const inputBase =
    'w-full min-h-[44px] pl-10 pr-4 py-2.5 text-sm bg-[#FFFEFA] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] placeholder:text-[#77786F]/70 dark:placeholder:text-[#A7A9B1]/60 border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B] transition-colors';

  return (
    <div className="min-h-screen w-full editorial-canvas grid grid-cols-1 lg:grid-cols-12">
      {/* Left 7-Column Architectural Editorial Showcase (Desktop) */}
      <div className="hidden lg:flex lg:col-span-7 relative overflow-hidden bg-[#10131A]">
        <EditorialImage
          imageKey="authStudio"
          priority
          className="absolute inset-0 w-full h-full"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#10131A]/90 via-[#10131A]/35 to-[#10131A]/45"
        />

        <div className="relative z-10 flex flex-col justify-between w-full p-12 xl:p-16 text-[#F5F1E8]">
          {/* Quiet Brand Wordmark */}
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-lg bg-[#1D2330]/90 border border-[#C6A66B]/45 flex items-center justify-center text-[#C6A66B] font-editorial text-lg">
              F
            </span>
            <span className="text-xl font-medium font-editorial tracking-tight">FocusAI</span>
          </div>

          {/* Editorial Thesis */}
          <div className="max-w-lg space-y-6">
            <h1 className="font-editorial text-4xl xl:text-5xl leading-[1.15] font-normal tracking-tight text-[#F5F1E8]">
              Clarity begins with a quiet workspace.
            </h1>
            <p className="text-sm xl:text-base text-[#F5F1E8]/78 leading-relaxed">
              Organize tasks, time-block your calendar, run distraction-free Focus sessions, and
              collaborate with Focus AI — immediately in your browser, or synced privately across
              devices.
            </p>

            <div className="pt-4 border-t border-[#F5F1E8]/15 grid grid-cols-3 gap-6 text-xs text-[#F5F1E8]/80">
              <div>
                <p className="font-editorial text-[#C6A66B] text-sm mb-1">01</p>
                <p className="font-medium text-[#F5F1E8]">Tasks &amp; Calendar</p>
                <p className="mt-0.5 text-[#F5F1E8]/60">Structured daily rhythm</p>
              </div>
              <div>
                <p className="font-editorial text-[#C6A66B] text-sm mb-1">02</p>
                <p className="font-medium text-[#F5F1E8]">Focus Sanctuary</p>
                <p className="mt-0.5 text-[#F5F1E8]/60">Timed deep work blocks</p>
              </div>
              <div>
                <p className="font-editorial text-[#C6A66B] text-sm mb-1">03</p>
                <p className="font-medium text-[#F5F1E8]">Focus AI</p>
                <p className="mt-0.5 text-[#F5F1E8]/60">Personal daily planning</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right 5-Column Welcome & Auth Panel */}
      <div className="lg:col-span-5 flex flex-col justify-between min-h-screen bg-[#F5F2EC] dark:bg-[#10131A]">
        {/* Mobile Editorial Banner */}
        <div className="lg:hidden relative h-44 w-full overflow-hidden">
          <EditorialImage imageKey="dashboardHero" priority className="w-full h-full" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#10131A]/85 via-[#10131A]/30 to-transparent" />
          <div className="absolute bottom-4 left-5 right-5 flex items-center justify-between text-[#F5F1E8]">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-[#1D2330]/90 border border-[#C6A66B]/45 flex items-center justify-center text-[#C6A66B] font-editorial text-base">
                F
              </span>
              <span className="text-lg font-editorial font-medium">FocusAI</span>
            </div>
            <span className="text-xs text-[#F5F1E8]/75">Personal Workspace</span>
          </div>
        </div>

        {/* Centered Form Area */}
        <div className="flex-1 flex items-center justify-center px-6 py-10 sm:px-10 lg:px-12 xl:px-16">
          <div className="w-full max-w-md">
            <AnimatePresence mode="wait">
              <motion.div
                key={mode}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-6"
              >
                {/* Upgrade-from-Guest Notice */}
                {isUpgradeFromGuest && (
                  <div className="p-4 rounded-lg bg-[#ECE8DF] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] space-y-1.5">
                    <p className="text-xs font-semibold text-[#9B8054] dark:text-[#C6A66B]">
                      Preserve &amp; sync your guest workspace
                    </p>
                    <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] leading-relaxed">
                      Create an account or sign in below. Your local tasks, reminders, preferences,
                      and recent Focus AI messages will transfer automatically.
                    </p>
                    {onCancelUpgrade && (
                      <button
                        type="button"
                        onClick={onCancelUpgrade}
                        className="inline-flex items-center gap-1.5 pt-1 text-xs font-medium text-[#252821] dark:text-[#F5F1E8] hover:underline"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Return to Guest Mode
                      </button>
                    )}
                  </div>
                )}

                {/* WELCOME MODE — Guest Mode is PRIMARY */}
                {mode === 'welcome' ? (
                  <div className="space-y-7">
                    <div className="space-y-2.5">
                      <p className="text-xs font-medium text-[#9B8054] dark:text-[#C6A66B]">
                        No account required to begin
                      </p>
                      <h2 className="font-editorial text-3xl sm:text-4xl font-normal tracking-tight text-[#252821] dark:text-[#F5F1E8]">
                        Welcome to FocusAI
                      </h2>
                      <p className="text-sm text-[#77786F] dark:text-[#A7A9B1] leading-relaxed">
                        Step directly into your workspace as a Guest — tasks, reminders, calendar,
                        Focus Mode, analytics, and Focus AI work immediately in your browser.
                      </p>
                    </div>

                    <div className="space-y-3">
                      <button
                        type="button"
                        onClick={onContinueAsGuest}
                        className="w-full min-h-[48px] px-5 py-3 text-sm font-semibold btn-editorial-primary rounded-lg inline-flex items-center justify-center gap-2"
                      >
                        <span>
                          {hasExistingGuestData
                            ? 'Continue as Guest (Resume Workspace)'
                            : 'Continue as Guest'}
                        </span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>

                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="w-full min-h-[48px] px-5 py-3 text-sm font-medium btn-editorial-secondary rounded-lg inline-flex items-center justify-center gap-2"
                      >
                        <span>Sign In / Create Account</span>
                      </button>
                    </div>

                    <div className="pt-5 border-t border-[#E4DED3] dark:border-[#303541] space-y-2 text-xs text-[#77786F] dark:text-[#A7A9B1]">
                      <p>
                        Guest workspaces remain private on your own browser and restore automatically
                        on refresh. You can create an account later anytime to sync across devices.
                      </p>
                    </div>
                  </div>
                ) : (
                  /* LOGIN / SIGNUP / FORGOT PASSWORD FORMS */
                  <div className="space-y-6">
                    <div className="space-y-2">
                      {!isUpgradeFromGuest && (
                        <button
                          type="button"
                          onClick={() => switchMode('welcome')}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] transition-colors"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          Back to Welcome
                        </button>
                      )}
                      <h2 className="font-editorial text-3xl font-normal tracking-tight text-[#252821] dark:text-[#F5F1E8]">
                        {mode === 'login'
                          ? 'Sign in to FocusAI'
                          : mode === 'signup'
                          ? 'Create your account'
                          : 'Reset your password'}
                      </h2>
                      <p className="text-sm text-[#77786F] dark:text-[#A7A9B1]">
                        {mode === 'login'
                          ? 'Access your synced tasks, reminders, and Focus AI conversations.'
                          : mode === 'signup'
                          ? 'Save your productivity workspace privately in the cloud.'
                          : 'Enter your email and we will send a secure password reset link.'}
                      </p>
                    </div>

                    {mode !== 'forgot' && (
                      <>
                        <div className="grid grid-cols-2 p-1 bg-[#ECE8DF] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-lg">
                          <button
                            type="button"
                            onClick={() => switchMode('login')}
                            className={`min-h-[38px] text-xs font-semibold rounded-md transition-colors ${
                              mode === 'login'
                                ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] shadow-2xs'
                                : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                            }`}
                          >
                            Sign In
                          </button>
                          <button
                            type="button"
                            onClick={() => switchMode('signup')}
                            className={`min-h-[38px] text-xs font-semibold rounded-md transition-colors ${
                              mode === 'signup'
                                ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] shadow-2xs'
                                : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                            }`}
                          >
                            Create Account
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={googleLoading || submitting}
                          onClick={() => void handleGoogleSignIn()}
                          className="w-full min-h-[44px] px-4 py-2.5 text-sm font-medium btn-editorial-secondary rounded-lg inline-flex items-center justify-center gap-2.5 disabled:opacity-50"
                        >
                          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              fill="#4285F4"
                              d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
                            />
                            <path
                              fill="#34A853"
                              d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.29v3.1A12 12 0 0 0 12 24z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.99-3.1z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.99 3.1C6.23 6.88 8.88 4.77 12 4.77z"
                            />
                          </svg>
                          <span>{googleLoading ? 'Connecting...' : 'Continue with Google'}</span>
                        </button>

                        <div className="relative flex items-center">
                          <div className="flex-1 border-t border-[#E4DED3] dark:border-[#303541]" />
                          <span className="px-3 text-xs text-[#77786F] dark:text-[#A7A9B1]">
                            or continue with email
                          </span>
                          <div className="flex-1 border-t border-[#E4DED3] dark:border-[#303541]" />
                        </div>
                      </>
                    )}

                    <form onSubmit={handleEmailSubmit} className="space-y-4">
                      {mode === 'signup' && (
                        <div>
                          <label
                            htmlFor="auth-name"
                            className="block text-xs font-medium text-[#252821] dark:text-[#F5F1E8] mb-1.5"
                          >
                            Full Name
                          </label>
                          <div className="relative">
                            <UserIcon className="w-4 h-4 text-[#77786F] dark:text-[#A7A9B1] absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                              id="auth-name"
                              type="text"
                              value={displayName}
                              onChange={(e) => setDisplayName(e.target.value)}
                              placeholder="Alex Rivera"
                              autoComplete="name"
                              className={inputBase}
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="auth-email"
                          className="block text-xs font-medium text-[#252821] dark:text-[#F5F1E8] mb-1.5"
                        >
                          Email Address
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-[#77786F] dark:text-[#A7A9B1] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="auth-email"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@example.com"
                            autoComplete="email"
                            className={inputBase}
                          />
                        </div>
                      </div>

                      {mode !== 'forgot' && (
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label
                              htmlFor="auth-password"
                              className="block text-xs font-medium text-[#252821] dark:text-[#F5F1E8]"
                            >
                              Password
                            </label>
                            {mode === 'login' && (
                              <button
                                type="button"
                                onClick={() => switchMode('forgot')}
                                className="text-xs font-medium text-[#9B8054] dark:text-[#C6A66B] hover:underline"
                              >
                                Forgot password?
                              </button>
                            )}
                          </div>
                          <div className="relative">
                            <Lock className="w-4 h-4 text-[#77786F] dark:text-[#A7A9B1] absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                              id="auth-password"
                              type={showPassword ? 'text' : 'password'}
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="••••••••"
                              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                              className={`${inputBase} pr-11`}
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((s) => !s)}
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]"
                            >
                              {showPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>

                          {mode === 'signup' && password && (
                            <div className="mt-2 flex items-center justify-between text-xs text-[#77786F] dark:text-[#A7A9B1]">
                              <div className="flex items-center gap-1 flex-1 max-w-[160px]">
                                {[1, 2, 3, 4].map((step) => (
                                  <span
                                    key={step}
                                    className={`h-1 flex-1 rounded-full transition-colors ${
                                      step <= strength.score
                                        ? 'bg-[#9B8054] dark:bg-[#C6A66B]'
                                        : 'bg-[#E4DED3] dark:bg-[#303541]'
                                    }`}
                                  />
                                ))}
                              </div>
                              <span>{strength.label}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {mode === 'signup' && (
                        <div>
                          <label
                            htmlFor="auth-confirm"
                            className="block text-xs font-medium text-[#252821] dark:text-[#F5F1E8] mb-1.5"
                          >
                            Confirm Password
                          </label>
                          <div className="relative">
                            <Lock className="w-4 h-4 text-[#77786F] dark:text-[#A7A9B1] absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                              id="auth-confirm"
                              type={showPassword ? 'text' : 'password'}
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              placeholder="••••••••"
                              autoComplete="new-password"
                              className={inputBase}
                            />
                          </div>
                        </div>
                      )}

                      {error && (
                        <div className="p-3 rounded-lg bg-[#FBECEB] dark:bg-[#2E1A1B] border border-[#E7C2BF] dark:border-[#633235] text-xs text-[#9C3B38] dark:text-[#F2A6A0] flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{error}</span>
                        </div>
                      )}

                      {info && (
                        <div className="p-3 rounded-lg bg-[#EDF3EE] dark:bg-[#192822] border border-[#C8DACB] dark:border-[#2E4F40] text-xs text-[#3C6648] dark:text-[#A3D1B0] flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{info}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={submitting || googleLoading}
                        className="w-full min-h-[46px] px-4 py-2.5 text-sm font-semibold btn-editorial-primary rounded-lg inline-flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <span>
                          {submitting
                            ? 'Please wait...'
                            : mode === 'login'
                            ? 'Sign In'
                            : mode === 'signup'
                            ? 'Create Account'
                            : 'Send Reset Link'}
                        </span>
                        {!submitting && <ArrowRight className="w-4 h-4" />}
                      </button>

                      {mode === 'forgot' && (
                        <button
                          type="button"
                          onClick={() => switchMode('login')}
                          className="w-full text-center text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]"
                        >
                          Back to Sign In
                        </button>
                      )}
                    </form>

                    {!isUpgradeFromGuest && (
                      <div className="pt-4 border-t border-[#E4DED3] dark:border-[#303541] text-center">
                        <button
                          type="button"
                          onClick={onContinueAsGuest}
                          className="text-xs font-medium text-[#9B8054] dark:text-[#C6A66B] hover:underline"
                        >
                          Skip sign-in and continue as Guest
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* Minimal Editorial Footer */}
        <div className="px-6 py-4 sm:px-10 lg:px-12 border-t border-[#E4DED3] dark:border-[#303541] flex items-center justify-between text-xs text-[#77786F] dark:text-[#A7A9B1]">
          <span>FocusAI Workspace</span>
          <span>Private by default</span>
        </div>
      </div>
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

  const handleCheck = async () => {
    setChecking(true);
    setError('');
    setMessage('');
    try {
      await reload(user);
      if (auth.currentUser?.emailVerified) {
        await auth.currentUser.getIdToken(true);
        await onVerified();
      } else {
        setError('Your email is not verified yet. Open the link in your inbox, then try again.');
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
      setMessage('A fresh verification email has been sent.');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen editorial-canvas flex items-center justify-center p-6">
      <div className="w-full max-w-md editorial-surface border rounded-xl p-8 space-y-6">
        <div className="w-11 h-11 rounded-lg bg-[#ECE8DF] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] flex items-center justify-center text-[#9B8054] dark:text-[#C6A66B]">
          <Mail className="w-5 h-5" />
        </div>

        <div className="space-y-2">
          <h2 className="font-editorial text-2xl text-[#252821] dark:text-[#F5F1E8]">
            Verify your email
          </h2>
          <p className="text-sm text-[#77786F] dark:text-[#A7A9B1] leading-relaxed">
            We sent a verification link to{' '}
            <span className="font-medium text-[#252821] dark:text-[#F5F1E8]">{user.email}</span>.
            Confirm your address to unlock cloud sync.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-[#FBECEB] dark:bg-[#2E1A1B] border border-[#E7C2BF] dark:border-[#633235] text-xs text-[#9C3B38] dark:text-[#F2A6A0] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {message && (
          <div className="p-3 rounded-lg bg-[#EDF3EE] dark:bg-[#192822] border border-[#C8DACB] dark:border-[#2E4F40] text-xs text-[#3C6648] dark:text-[#A3D1B0] flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{message}</span>
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheck()}
            className="w-full min-h-[44px] px-4 py-2.5 text-sm font-semibold btn-editorial-primary rounded-lg inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            {checking ? 'Checking...' : "I've verified my email"}
          </button>

          <button
            type="button"
            disabled={resending}
            onClick={() => void handleResend()}
            className="w-full min-h-[44px] px-4 py-2.5 text-sm font-medium btn-editorial-secondary rounded-lg disabled:opacity-50"
          >
            {resending ? 'Sending...' : 'Resend verification email'}
          </button>

          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full py-2 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
