import React, { useEffect, useState } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
  User,
} from 'firebase/auth';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Moon,
  Send,
  ShieldAlert,
  Sun,
  Volume2,
} from 'lucide-react';
import { auth, FIREBASE_MESSAGING_SENDER_ID, FIREBASE_PROJECT_ID } from '../firebase';
import {
  getNotificationCapability,
  NotificationCapability,
  registerFocusServiceWorker,
  requestBrowserNotificationPermission,
  showBrowserDesktopNotification,
} from '../services/pushArchitecture';
import { AppTheme, NotificationSettings, SoundTone, UserProfile } from '../types';
import { detectBrowserTimezone, getTimezoneOptions } from '../utils/datetime';
import { playNotificationSound } from '../utils/sound';

interface SettingsViewProps {
  user: User;
  profile: UserProfile;
  onUpdateProfile: (updates: {
    displayName?: string;
    timezone?: string;
    theme?: AppTheme;
    notificationSettings?: NotificationSettings;
  }) => Promise<void>;
  onPermissionSync: () => void;
}

const LEAD_TIME_OPTIONS = [5, 10, 15, 30, 60];
const SNOOZE_OPTIONS = [5, 10, 15, 30, 60];
const SOUND_TONES: Array<{ value: SoundTone; label: string }> = [
  { value: 'chime', label: 'Chime' },
  { value: 'bell', label: 'Bell' },
  { value: 'soft', label: 'Soft Pulse' },
  { value: 'none', label: 'Silent' },
];

export function SettingsView({
  user,
  profile,
  onUpdateProfile,
  onPermissionSync,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [timezone, setTimezone] = useState(profile.timezone);
  const [ns, setNs] = useState<NotificationSettings>(profile.notificationSettings);
  const [capability, setCapability] = useState<NotificationCapability>(() =>
    getNotificationCapability()
  );
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState('');
  const [swStatus, setSwStatus] = useState<string>('');
  const [testNotice, setTestNotice] = useState('');

  // Password management state
  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [pwdLoading, setPwdLoading] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');

  useEffect(() => {
    setDisplayName(profile.displayName);
    setTimezone(profile.timezone);
    setNs(profile.notificationSettings);
  }, [profile]);

  const timezoneOptions = getTimezoneOptions(timezone);

  const persistSettings = async (
    nextNs: NotificationSettings,
    extra?: { displayName?: string; timezone?: string; theme?: AppTheme }
  ) => {
    setSaving(true);
    setSavedBanner('');
    try {
      await onUpdateProfile({
        ...extra,
        notificationSettings: nextNs,
      });
      setSavedBanner('Settings saved to your Firestore profile.');
      window.setTimeout(() => setSavedBanner(''), 3000);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMasterNotifications = async () => {
    const nextEnabled = !ns.enabled;
    const cap = getNotificationCapability();
    let perm = cap.permission;

    if (nextEnabled && cap.supported && cap.permission === 'default') {
      perm = await requestBrowserNotificationPermission();
    }

    const updatedCap = getNotificationCapability();
    setCapability(updatedCap);
    onPermissionSync();

    const nextNs: NotificationSettings = {
      ...ns,
      enabled: nextEnabled && perm !== 'denied' ? true : nextEnabled,
      permissionStatus: updatedCap.permission,
    };
    setNs(nextNs);
    await persistSettings(nextNs);
  };

  const handleRequestPermissionClick = async () => {
    const result = await requestBrowserNotificationPermission();
    const updatedCap = getNotificationCapability();
    setCapability(updatedCap);
    onPermissionSync();

    const nextNs: NotificationSettings = {
      ...ns,
      enabled: result === 'granted' ? true : ns.enabled,
      permissionStatus: result,
    };
    setNs(nextNs);
    await persistSettings(nextNs);
  };

  const handleSendTestNotification = () => {
    setTestNotice('');
    const cap = getNotificationCapability();
    setCapability(cap);

    if (!cap.supported) {
      setTestNotice('This browser does not support the Web Notifications API.');
      return;
    }
    if (cap.permission !== 'granted') {
      setTestNotice('Browser notification permission is not granted yet.');
      return;
    }

    const ok = showBrowserDesktopNotification({
      title: 'FocusAI Test Reminder',
      body: `Desktop notifications are active in ${timezone}.`,
      tag: `focusai-test-${Date.now()}`,
    });

    if (ns.soundEnabled && ns.soundTone !== 'none') {
      playNotificationSound(ns.soundTone);
    }

    setTestNotice(
      ok
        ? 'Test desktop notification dispatched.'
        : 'Browser blocked the desktop notification popup.'
    );
  };

  const handleRegisterServiceWorker = async () => {
    const res = await registerFocusServiceWorker();
    if (res.registered) {
      setSwStatus(`Service worker registered (${res.scope}). Ready for FCM VAPID wiring.`);
    } else {
      setSwStatus(res.error || 'Could not register service worker.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');

    if (newPassword.length < 6) {
      setPwdError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwdError('New password and confirmation do not match.');
      return;
    }
    if (!user.email) {
      setPwdError('No account email found for re-authentication.');
      return;
    }

    setPwdLoading(true);
    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwdSuccess('Password updated securely.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update password.';
      setPwdError(
        msg.includes('invalid-credential') || msg.includes('wrong-password')
          ? 'Current password is incorrect.'
          : msg
      );
    } finally {
      setPwdLoading(false);
    }
  };

  const handleSendResetLink = async () => {
    if (!user.email) return;
    setPwdError('');
    setPwdSuccess('');
    setPwdLoading(true);
    try {
      await sendPasswordResetEmail(auth, user.email);
      setPwdSuccess(`Password reset email sent to ${user.email}.`);
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setPwdLoading(false);
    }
  };

  return (
    <div className="max-w-4xl w-full space-y-5 sm:space-y-6">
      {savedBanner && (
        <div className="px-4 py-3 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      {/* 1. Profile, Timezone & Appearance */}
      <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Account, Timezone &amp; Appearance
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Reminders are evaluated accurately in your configured IANA timezone.
          </p>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="min-w-0">
              <label
                htmlFor="settings-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Display Name
              </label>
              <input
                id="settings-name"
                type="text"
                maxLength={100}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-0 px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="settings-email"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Account Email
              </label>
              <input
                id="settings-email"
                type="email"
                disabled
                value={profile.email}
                className="w-full min-h-[44px] sm:min-h-0 px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div className="min-w-0">
              <label
                htmlFor="settings-tz"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-slate-400" />
                User Timezone
              </label>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <select
                  id="settings-tz"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="flex-1 min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setTimezone(detectBrowserTimezone())}
                  className="min-h-[44px] sm:min-h-0 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Auto-Detect
                </button>
              </div>
            </div>

            <div className="min-w-0">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Workspace Theme
              </span>
              <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg w-full sm:w-fit">
                <button
                  type="button"
                  onClick={() => void persistSettings(ns, { theme: 'light' })}
                  className={`min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    profile.theme === 'light'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  Light
                </button>
                <button
                  type="button"
                  onClick={() => void persistSettings(ns, { theme: 'dark' })}
                  className={`min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    profile.theme === 'dark'
                      ? 'bg-slate-800 text-slate-100 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  Dark
                </button>
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void persistSettings(ns, {
                  displayName: displayName.trim() || profile.displayName,
                  timezone,
                })
              }
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white accent-gradient disabled:opacity-60 rounded-lg transition-all whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : 'Save Account & Timezone'}
            </button>
          </div>
        </div>
      </section>

      {/* 2. Password & Account Security */}
      <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Lock className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Password Management
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Update your account password or request a secure Firebase password reset link.
            </p>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          {pwdError && (
            <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg break-words">
              {pwdError}
            </div>
          )}
          {pwdSuccess && (
            <div className="p-3 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg break-words">
              {pwdSuccess}
            </div>
          )}

          {hasPasswordProvider ? (
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="min-w-0">
                  <label
                    htmlFor="pwd-current"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Current Password
                  </label>
                  <input
                    id="pwd-current"
                    type={showPasswords ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="min-w-0">
                  <label
                    htmlFor="pwd-new"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    New Password
                  </label>
                  <input
                    id="pwd-new"
                    type={showPasswords ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="min-w-0">
                  <label
                    htmlFor="pwd-confirm"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Confirm New Password
                  </label>
                  <input
                    id="pwd-confirm"
                    type={showPasswords ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Repeat new password"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 self-start"
                >
                  {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showPasswords ? 'Hide passwords' : 'Show passwords'}
                </button>

                <button
                  type="submit"
                  disabled={pwdLoading}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white accent-gradient disabled:opacity-60 rounded-lg transition-all whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {pwdLoading ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                You are signed in via <strong className="text-slate-900 dark:text-slate-200">Google OAuth</strong>. Your primary credentials are managed by Google, or you can request an email reset link to attach a backup password.
              </p>
              <button
                type="button"
                disabled={pwdLoading}
                onClick={() => void handleSendResetLink()}
                className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {pwdLoading ? 'Sending...' : 'Send Password Reset Email'}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 3. Notification Settings */}
      <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Notification Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-all">
              Persisted in your Firestore profile (`users/{profile.userId}`).
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ns.enabled}
            aria-label="Enable notifications"
            onClick={() => void handleToggleMasterNotifications()}
            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
              ns.enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                ns.enabled ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-6">
          {/* Browser Notification Permission Block */}
          <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {capability.permission === 'granted' ? (
                  <Bell className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                ) : capability.permission === 'denied' ? (
                  <BellOff className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Browser Notification Permission:{' '}
                    <span
                      className={
                        capability.permission === 'granted'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : capability.permission === 'denied'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      {capability.supported
                        ? capability.permission.charAt(0).toUpperCase() +
                          capability.permission.slice(1)
                        : 'Unavailable'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {capability.permission === 'granted'
                      ? 'Desktop notifications are permitted while FocusAI is open.'
                      : capability.permission === 'denied'
                      ? 'Browser notifications are currently blocked by your browser settings and will not fire until re-enabled.'
                      : !capability.supported
                      ? 'Your current browser or embedded context does not expose the Web Notifications API.'
                      : 'Click "Request Permission" to allow desktop notifications when reminders are due.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                {capability.supported && capability.permission === 'default' && (
                  <button
                    type="button"
                    onClick={() => void handleRequestPermissionClick()}
                    className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold text-white accent-gradient rounded-lg transition-all whitespace-nowrap shrink-0"
                  >
                    Request Permission
                  </button>
                )}
                {capability.supported && capability.permission === 'granted' && (
                  <button
                    type="button"
                    onClick={handleSendTestNotification}
                    className="w-full sm:w-auto min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send Test Notification
                  </button>
                )}
              </div>
            </div>

            {testNotice && (
              <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">{testNotice}</p>
            )}

            {/* Denied Recovery Guide */}
            {capability.permission === 'denied' && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  How to re-enable notifications in browser settings
                </div>
                <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5 list-disc pl-5">
                  <li>
                    <strong className="text-slate-800 dark:text-slate-200">Chrome / Edge:</strong>{' '}
                    Click the lock or site-settings icon in the address bar →{' '}
                    <em>Site settings</em> → set <em>Notifications</em> to <strong>Allow</strong>,
                    then reload FocusAI.
                  </li>
                  <li>
                    <strong className="text-slate-800 dark:text-slate-200">Safari (macOS):</strong>{' '}
                    Open <em>Safari → Settings → Websites → Notifications</em>, locate this site,
                    and change it to <strong>Allow</strong>.
                  </li>
                  <li>
                    <strong className="text-slate-800 dark:text-slate-200">Firefox:</strong> Click
                    the permissions icon next to the URL, clear the blocked Notifications setting,
                    and click Request Permission again.
                  </li>
                </ul>
              </div>
            )}
          </div>

          {/* Timing & Behavior Preferences */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="min-w-0">
              <label
                htmlFor="settings-default-time"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Default Reminder Time
              </label>
              <input
                id="settings-default-time"
                type="time"
                value={ns.defaultTime}
                onChange={(e) => setNs({ ...ns, defaultTime: e.target.value })}
                className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="settings-snooze"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Default Snooze Duration
              </label>
              <select
                id="settings-snooze"
                value={ns.snoozeDefaultMinutes}
                onChange={(e) => setNs({ ...ns, snoozeDefaultMinutes: Number(e.target.value) })}
                className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {SNOOZE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m >= 60 ? `${m / 60} hour` : `${m} minutes`}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="settings-lead"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Upcoming Alert Lead Time
              </label>
              <select
                id="settings-lead"
                disabled={!ns.upcomingAlertsEnabled}
                value={ns.upcomingLeadMinutes}
                onChange={(e) => setNs({ ...ns, upcomingLeadMinutes: Number(e.target.value) })}
                className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-50"
              >
                {LEAD_TIME_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m} minutes before
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Toggles List */}
          <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 border-t border-b border-slate-200/80 dark:border-slate-800/80">
            {[
              {
                key: 'notifyOnDue' as const,
                title: 'Notify at scheduled reminder time',
                desc: 'Deliver desktop and in-app notifications when a reminder reaches its scheduled time.',
                checked: ns.notifyOnDue,
              },
              {
                key: 'upcomingAlertsEnabled' as const,
                title: 'Upcoming reminder alerts',
                desc: `Send an early heads-up alert ${ns.upcomingLeadMinutes} minutes before a scheduled reminder.`,
                checked: ns.upcomingAlertsEnabled,
              },
              {
                key: 'notifyOnOverdue' as const,
                title: 'Missed & overdue reminder alerts',
                desc: 'Highlight reminders whose scheduled time passed while you were away.',
                checked: ns.notifyOnOverdue,
              },
              {
                key: 'soundEnabled' as const,
                title: 'Notification sound chime',
                desc: 'Play a gentle audio alert when a reminder triggers while FocusAI is open.',
                checked: ns.soundEnabled,
              },
            ].map((item) => (
              <div key={item.key} className="py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{item.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.checked}
                  onClick={() => setNs({ ...ns, [item.key]: !item.checked })}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
                    item.checked ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                      item.checked ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>

          {/* Sound Tone Picker */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-slate-400" />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Sound Preference
              </span>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
              <select
                aria-label="Notification sound tone"
                disabled={!ns.soundEnabled}
                value={ns.soundTone}
                onChange={(e) => setNs({ ...ns, soundTone: e.target.value as SoundTone })}
                className="w-full sm:w-auto min-w-0 min-h-[42px] sm:min-h-0 px-3 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-50"
              >
                {SOUND_TONES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!ns.soundEnabled || ns.soundTone === 'none'}
                onClick={() => playNotificationSound(ns.soundTone)}
                className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Preview Sound
              </button>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => void persistSettings(ns)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white accent-gradient disabled:opacity-60 rounded-lg transition-all whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : 'Save Notification Preferences'}
            </button>
          </div>
        </div>
      </section>

      {/* 4. Background & Push Notification Architecture */}
      <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <Cloud className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Background Push &amp; Firebase Cloud Messaging Readiness
            </h2>
          </div>
          <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 break-all">
            Project: {FIREBASE_PROJECT_ID}
          </span>
        </div>

        <div className="p-4 sm:p-6 space-y-4 text-xs text-slate-600 dark:text-slate-400 leading-relaxed break-words">
          <p>
            <strong className="text-slate-900 dark:text-slate-100">Real-world browser limitation:</strong>{' '}
            Client-side timers and the Web Notifications API only fire while FocusAI is open in a
            browser tab. If the browser or website is completely closed, missed reminders are
            detected and surfaced automatically the next time you open FocusAI.
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleRegisterServiceWorker()}
              className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Register Notification Service Worker
            </button>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Service Worker API:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {capability.serviceWorkerSupported ? 'Supported' : 'Unsupported'}
              </strong>{' '}
              · Push API:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {capability.pushManagerSupported ? 'Supported' : 'Unsupported'}
              </strong>{' '}
              · Sender ID:{' '}
              <code className="font-mono-tabular break-all">{FIREBASE_MESSAGING_SENDER_ID}</code>
            </span>
          </div>

          {swStatus && (
            <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400 break-words">{swStatus}</p>
          )}
        </div>
      </section>
    </div>
  );
}
