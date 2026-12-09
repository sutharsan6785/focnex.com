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
  CloudUpload,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Moon,
  Send,
  ShieldAlert,
  Sun,
  Trash2,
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
import { AppTheme, NotificationSettings, SoundTone, UserMode, UserProfile } from '../types';
import { detectBrowserTimezone, getTimezoneOptions } from '../utils/datetime';
import { playNotificationSound } from '../utils/sound';

interface SettingsViewProps {
  userMode: UserMode;
  user: User | null;
  profile: UserProfile;
  onUpdateProfile: (updates: {
    displayName?: string;
    timezone?: string;
    theme?: AppTheme;
    notificationSettings?: NotificationSettings;
  }) => Promise<void>;
  onPermissionSync: () => void;
  onStartAccountUpgrade?: () => void;
  onExitGuestMode?: () => void;
  onClearGuestData?: () => void;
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
  userMode,
  user,
  profile,
  onUpdateProfile,
  onPermissionSync,
  onStartAccountUpgrade,
  onExitGuestMode,
  onClearGuestData,
}: SettingsViewProps) {
  const isGuest = userMode === 'guest';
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
  const [confirmClearGuest, setConfirmClearGuest] = useState(false);

  const hasPasswordProvider = Boolean(user?.providerData.some((p) => p.providerId === 'password'));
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
      setSavedBanner(
        isGuest
          ? 'Settings saved locally for Guest Mode in this browser.'
          : 'Settings saved to your Firestore profile.'
      );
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
    if (!user?.email) {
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
    if (!user?.email) return;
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
    <div className="max-w-4xl w-full space-y-6">
      {/* Editorial Header */}
      <div className="pb-5 border-b border-[#E4DED3] dark:border-[#303541]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-[#9B8054] dark:text-[#C6A66B] font-medium">
          Preferences
        </p>
        <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-medium text-[#252821] dark:text-[#F5F1E8] tracking-tight">
          Workspace Settings
        </h2>
        <p className="mt-1 text-xs sm:text-sm text-[#77786F] dark:text-[#A7A9B1] font-body">
          Configure appearance, timezone precision, notifications, and account preferences.
        </p>
      </div>

      {savedBanner && (
        <div className="px-4 py-3 text-xs font-medium text-[#252821] dark:text-[#F5F1E8] bg-[#829080]/15 dark:bg-[#C6A66B]/15 border border-[#829080]/40 dark:border-[#C6A66B]/40 rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#829080] dark:text-[#C6A66B]" />
          <span>{savedBanner}</span>
        </div>
      )}

      {/* 1. Account, Timezone & Appearance */}
      <section className="editorial-surface rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4DED3] dark:border-[#303541]">
          <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
            Account, Timezone &amp; Appearance
          </h3>
          <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5 font-body">
            Reminders and schedules are evaluated accurately in your configured IANA timezone.
          </p>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="min-w-0">
              <label
                htmlFor="settings-name"
                className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                Display Name
              </label>
              <input
                id="settings-name"
                type="text"
                maxLength={100}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="settings-email"
                className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                {isGuest ? 'Account Status' : 'Account Email'}
              </label>
              <input
                id="settings-email"
                type="text"
                disabled
                value={isGuest ? 'Guest Mode (Local browser storage)' : profile.email}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#ECE8DF]/55 dark:bg-[#10131A]/55 text-[#77786F] dark:text-[#A7A9B1] border border-[#E4DED3] dark:border-[#303541] rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div className="min-w-0">
              <label
                htmlFor="settings-tz"
                className="flex items-center gap-1.5 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-[#9B8054] dark:text-[#C6A66B]" />
                User Timezone
              </label>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <select
                  id="settings-tz"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="flex-1 min-w-0 min-h-[42px] px-3 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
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
                  className="min-h-[42px] px-3.5 py-2 text-xs font-medium btn-editorial-secondary rounded-xl whitespace-nowrap shrink-0"
                >
                  Auto-Detect
                </button>
              </div>
            </div>

            <div className="min-w-0">
              <span className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5">
                Editorial Theme
              </span>
              <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-[#ECE8DF] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-xl w-full sm:w-fit">
                <button
                  type="button"
                  onClick={() => void persistSettings(ns, { theme: 'light' })}
                  className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    profile.theme === 'light'
                      ? 'bg-[#FFFEFA] text-[#252821] shadow-xs'
                      : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  Warm Linen
                </button>
                <button
                  type="button"
                  onClick={() => void persistSettings(ns, { theme: 'dark' })}
                  className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    profile.theme === 'dark'
                      ? 'bg-[#1D2330] text-[#F5F1E8] shadow-xs'
                      : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  Deep Slate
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
              className="w-full sm:w-auto min-h-[42px] px-5 py-2 text-xs font-semibold btn-editorial-primary disabled:opacity-60 rounded-xl whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : 'Save Account & Timezone'}
            </button>
          </div>
        </div>
      </section>

      {/* 2. Guest Mode Management OR Registered Password Management */}
      {isGuest ? (
        <section className="editorial-subtle rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E4DED3] dark:border-[#303541] flex items-center gap-2.5">
            <CloudUpload className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B] shrink-0" />
            <div>
              <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
                Guest Mode &amp; Optional Cloud Sync
              </h3>
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5 font-body">
                Create an account to save and sync your data across devices, or manage your local
                session.
              </p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] leading-relaxed font-body">
                All your tasks, reminders, calendar items, AI messages, and preferences stay
                privately in this browser until you choose to sync or clear them.
              </p>
              {onStartAccountUpgrade && (
                <button
                  type="button"
                  onClick={onStartAccountUpgrade}
                  className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold btn-editorial-primary rounded-xl whitespace-nowrap shrink-0"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  Create Account &amp; Sync
                </button>
              )}
            </div>

            <div className="pt-4 border-t border-[#E4DED3] dark:border-[#303541] flex flex-wrap items-center justify-between gap-3">
              {onExitGuestMode && (
                <button
                  type="button"
                  onClick={onExitGuestMode}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium btn-editorial-secondary rounded-xl whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Exit Guest Mode
                </button>
              )}

              {onClearGuestData &&
                (confirmClearGuest ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-rose-700 dark:text-rose-400">
                      Permanently delete local guest tasks, reminders, and chats?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClearGuestData();
                        setConfirmClearGuest(false);
                      }}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Confirm Clear Data
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearGuest(false)}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-medium btn-editorial-secondary rounded-lg whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearGuest(true)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Guest Data
                  </button>
                ))}
            </div>
          </div>
        </section>
      ) : (
        <section className="editorial-surface rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E4DED3] dark:border-[#303541] flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B] shrink-0" />
            <div>
              <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
                Password Management
              </h3>
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5 font-body">
                Update your account password or request a secure Firebase password reset link.
              </p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            {pwdError && (
              <div className="p-3 text-xs text-rose-800 dark:text-rose-200 bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl break-words">
                {pwdError}
              </div>
            )}
            {pwdSuccess && (
              <div className="p-3 text-xs text-[#252821] dark:text-[#F5F1E8] bg-[#829080]/15 dark:bg-[#C6A66B]/15 border border-[#829080]/40 dark:border-[#C6A66B]/40 rounded-xl break-words">
                {pwdSuccess}
              </div>
            )}

            {hasPasswordProvider ? (
              <form onSubmit={handleChangePassword} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="min-w-0">
                    <label
                      htmlFor="pwd-current"
                      className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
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
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
                    />
                  </div>
                  <div className="min-w-0">
                    <label
                      htmlFor="pwd-new"
                      className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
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
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
                    />
                  </div>
                  <div className="min-w-0">
                    <label
                      htmlFor="pwd-confirm"
                      className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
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
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setShowPasswords((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] self-start"
                  >
                    {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {showPasswords ? 'Hide passwords' : 'Show passwords'}
                  </button>

                  <button
                    type="submit"
                    disabled={pwdLoading}
                    className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold btn-editorial-primary disabled:opacity-60 rounded-xl whitespace-nowrap shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {pwdLoading ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] leading-relaxed font-body">
                  You are signed in via{' '}
                  <strong className="text-[#252821] dark:text-[#F5F1E8]">Google OAuth</strong>.
                  Your primary credentials are managed by Google, or you can request a reset link
                  to add a backup password.
                </p>
                <button
                  type="button"
                  disabled={pwdLoading}
                  onClick={() => void handleSendResetLink()}
                  className="w-full sm:w-auto min-h-[40px] px-4 py-2 text-xs font-medium btn-editorial-secondary rounded-xl whitespace-nowrap shrink-0"
                >
                  {pwdLoading ? 'Sending...' : 'Send Password Reset Email'}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 3. Notification Settings */}
      <section className="editorial-surface rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4DED3] dark:border-[#303541] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
              Notification Settings
            </h3>
            <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5 break-all font-body">
              {isGuest
                ? 'Saved locally in this browser for Guest Mode.'
                : `Synced with your Firestore profile (users/${profile.userId}).`}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ns.enabled}
            aria-label="Enable notifications"
            onClick={() => void handleToggleMasterNotifications()}
            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
              ns.enabled ? 'bg-[#9B8054] dark:bg-[#C6A66B]' : 'bg-[#E4DED3] dark:bg-[#303541]'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-[#FFFEFA] shadow transition-transform mt-0.5 ${
                ns.enabled ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Browser Notification Permission Block */}
          <div className="p-4 bg-[#F5F2EC] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-xl space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {capability.permission === 'granted' ? (
                  <Bell className="w-4 h-4 text-[#829080] dark:text-[#C6A66B] mt-0.5 shrink-0" />
                ) : capability.permission === 'denied' ? (
                  <BellOff className="w-4 h-4 text-rose-700 dark:text-rose-400 mt-0.5 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B] mt-0.5 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#252821] dark:text-[#F5F1E8]">
                    Browser Notification Permission:{' '}
                    <span
                      className={
                        capability.permission === 'granted'
                          ? 'text-[#829080] dark:text-[#C6A66B]'
                          : capability.permission === 'denied'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-[#9B8054] dark:text-[#C6A66B]'
                      }
                    >
                      {capability.supported
                        ? capability.permission.charAt(0).toUpperCase() +
                          capability.permission.slice(1)
                        : 'Unavailable'}
                    </span>
                  </p>
                  <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5 font-body">
                    {capability.permission === 'granted'
                      ? 'Desktop notifications are permitted while FocusAI is open.'
                      : capability.permission === 'denied'
                      ? 'Browser notifications are currently blocked in browser settings.'
                      : !capability.supported
                      ? 'Your current browser or embedded context does not expose the Web Notifications API.'
                      : 'Click "Request Permission" to allow desktop alerts when reminders are due.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                {capability.supported && capability.permission === 'default' && (
                  <button
                    type="button"
                    onClick={() => void handleRequestPermissionClick()}
                    className="w-full sm:w-auto min-h-[38px] px-4 py-2 text-xs font-semibold btn-editorial-primary rounded-xl whitespace-nowrap shrink-0"
                  >
                    Request Permission
                  </button>
                )}
                {capability.supported && capability.permission === 'granted' && (
                  <button
                    type="button"
                    onClick={handleSendTestNotification}
                    className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium btn-editorial-secondary rounded-xl whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send Test Alert
                  </button>
                )}
              </div>
            </div>

            {testNotice && (
              <p className="text-xs font-medium text-[#9B8054] dark:text-[#C6A66B]">{testNotice}</p>
            )}

            {capability.permission === 'denied' && (
              <div className="pt-3 border-t border-[#E4DED3] dark:border-[#303541] space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  How to re-enable notifications in browser settings
                </div>
                <ul className="text-xs text-[#77786F] dark:text-[#A7A9B1] space-y-1.5 list-disc pl-5 font-body">
                  <li>
                    <strong className="text-[#252821] dark:text-[#F5F1E8]">Chrome / Edge:</strong>{' '}
                    Click the site-settings icon in the address bar → <em>Site settings</em> → set{' '}
                    <em>Notifications</em> to <strong>Allow</strong>, then reload.
                  </li>
                  <li>
                    <strong className="text-[#252821] dark:text-[#F5F1E8]">Safari (macOS):</strong>{' '}
                    Open <em>Safari → Settings → Websites → Notifications</em> and choose{' '}
                    <strong>Allow</strong>.
                  </li>
                  <li>
                    <strong className="text-[#252821] dark:text-[#F5F1E8]">Firefox:</strong> Click
                    the permissions icon next to the URL, clear the blocked Notifications setting,
                    and request permission again.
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
                className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                Default Reminder Time
              </label>
              <input
                id="settings-default-time"
                type="time"
                value={ns.defaultTime}
                onChange={(e) => setNs({ ...ns, defaultTime: e.target.value })}
                className="w-full min-w-0 min-h-[42px] px-3 py-2 text-sm tabular-nums bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="settings-snooze"
                className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                Default Snooze Duration
              </label>
              <select
                id="settings-snooze"
                value={ns.snoozeDefaultMinutes}
                onChange={(e) => setNs({ ...ns, snoozeDefaultMinutes: Number(e.target.value) })}
                className="w-full min-w-0 min-h-[42px] px-3 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl"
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
                className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                Upcoming Alert Lead Time
              </label>
              <select
                id="settings-lead"
                disabled={!ns.upcomingAlertsEnabled}
                value={ns.upcomingLeadMinutes}
                onChange={(e) => setNs({ ...ns, upcomingLeadMinutes: Number(e.target.value) })}
                className="w-full min-w-0 min-h-[42px] px-3 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl disabled:opacity-50"
              >
                {LEAD_TIME_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m} minutes before
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Hairline Toggles List */}
          <div className="divide-y divide-[#E4DED3] dark:divide-[#303541] border-t border-b border-[#E4DED3] dark:border-[#303541]">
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
                  <p className="text-sm font-medium text-[#252821] dark:text-[#F5F1E8]">
                    {item.title}
                  </p>
                  <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] font-body">{item.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.checked}
                  onClick={() => setNs({ ...ns, [item.key]: !item.checked })}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
                    item.checked ? 'bg-[#9B8054] dark:bg-[#C6A66B]' : 'bg-[#E4DED3] dark:bg-[#303541]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-[#FFFEFA] shadow transition-transform mt-0.5 ${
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
              <Volume2 className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B]" />
              <span className="text-xs font-medium text-[#252821] dark:text-[#F5F1E8]">
                Sound Preference
              </span>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
              <select
                aria-label="Notification sound tone"
                disabled={!ns.soundEnabled}
                value={ns.soundTone}
                onChange={(e) => setNs({ ...ns, soundTone: e.target.value as SoundTone })}
                className="w-full sm:w-auto min-w-0 min-h-[38px] px-3 py-1.5 text-xs bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg disabled:opacity-50"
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
                className="w-full sm:w-auto min-h-[38px] px-3.5 py-1.5 text-xs font-medium btn-editorial-secondary disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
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
              className="w-full sm:w-auto min-h-[42px] px-5 py-2 text-xs font-semibold btn-editorial-primary disabled:opacity-60 rounded-xl whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : 'Save Notification Preferences'}
            </button>
          </div>
        </div>
      </section>

      {/* 4. Background & Push Notification Architecture */}
      <section className="editorial-surface rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4DED3] dark:border-[#303541] flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <Cloud className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B] shrink-0" />
            <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
              Background Push Readiness
            </h3>
          </div>
          <span className="text-xs tabular-nums text-[#77786F] dark:text-[#A7A9B1] break-all">
            Project: {FIREBASE_PROJECT_ID}
          </span>
        </div>

        <div className="p-6 space-y-4 text-xs text-[#77786F] dark:text-[#A7A9B1] leading-relaxed break-words font-body">
          <p>
            <strong className="text-[#252821] dark:text-[#F5F1E8]">Browser behavior:</strong>{' '}
            Client-side timers and the Web Notifications API fire while FocusAI is open in a
            browser tab. If the browser is closed, missed reminders are automatically surfaced the
            next time you return.
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleRegisterServiceWorker()}
              className="w-full sm:w-auto min-h-[38px] px-4 py-2 text-xs font-medium btn-editorial-secondary rounded-xl whitespace-nowrap shrink-0"
            >
              Register Notification Service Worker
            </button>
            <span className="text-xs">
              Service Worker:{' '}
              <strong className="text-[#252821] dark:text-[#F5F1E8]">
                {capability.serviceWorkerSupported ? 'Supported' : 'Unsupported'}
              </strong>{' '}
              · Push API:{' '}
              <strong className="text-[#252821] dark:text-[#F5F1E8]">
                {capability.pushManagerSupported ? 'Supported' : 'Unsupported'}
              </strong>{' '}
              · Sender ID:{' '}
              <code className="tabular-nums break-all">{FIREBASE_MESSAGING_SENDER_ID}</code>
            </span>
          </div>

          {swStatus && (
            <p className="text-xs font-medium text-[#9B8054] dark:text-[#C6A66B] break-words">
              {swStatus}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
