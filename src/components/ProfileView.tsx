import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  CloudUpload,
  Globe,
  LogOut,
  Mail,
  Moon,
  Settings as SettingsIcon,
  ShieldCheck,
  Sun,
  Target,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import {
  AppTheme,
  NavSection,
  ReminderItem,
  TaskItem,
  UserMode,
  UserProfile,
  VALIDATION_LIMITS,
} from '../types';
import { getTodayInTimezone } from '../utils/datetime';

interface ProfileViewProps {
  userMode: UserMode;
  user: User | null;
  profile: UserProfile;
  tasks: TaskItem[];
  reminders: ReminderItem[];
  onUpdateProfile: (updates: {
    displayName?: string;
    roleTitle?: string;
    bio?: string;
    dailyGoal?: number;
    theme?: AppTheme;
  }) => Promise<void>;
  onNavigate: (section: NavSection) => void;
  onStartAccountUpgrade?: () => void;
  onExitGuestMode?: () => void;
  onClearGuestData?: () => void;
}

export function ProfileView({
  userMode,
  user,
  profile,
  tasks,
  reminders,
  onUpdateProfile,
  onNavigate,
  onStartAccountUpgrade,
  onExitGuestMode,
  onClearGuestData,
}: ProfileViewProps) {
  const isGuest = userMode === 'guest';
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [roleTitle, setRoleTitle] = useState(profile.roleTitle || '');
  const [bio, setBio] = useState(profile.bio || '');
  const [dailyGoal, setDailyGoal] = useState<number>(profile.dailyGoal || 5);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [confirmClearGuest, setConfirmClearGuest] = useState(false);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setRoleTitle(profile.roleTitle || '');
    setBio(profile.bio || '');
    setDailyGoal(profile.dailyGoal || 5);
  }, [profile]);

  const todayStr = getTodayInTimezone(profile.timezone);

  const stats = useMemo(() => {
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === 'completed').length;
    const pendingTasks = totalTasks - completedTasks;
    const completedReminders = reminders.filter((r) => r.status === 'completed').length;
    const totalItems = totalTasks + reminders.length;
    const totalCompleted = completedTasks + completedReminders;
    const productivityPct = totalItems > 0 ? Math.round((totalCompleted / totalItems) * 100) : 0;

    const completedToday = tasks.filter(
      (t) => t.status === 'completed' && t.dueDate === todayStr
    ).length;

    return {
      totalTasks,
      completedTasks,
      pendingTasks,
      completedReminders,
      productivityPct,
      completedToday,
    };
  }, [tasks, reminders, todayStr]);

  const providerLabels = user
    ? user.providerData
        .map((p) =>
          p.providerId === 'google.com'
            ? 'Google'
            : p.providerId === 'password'
            ? 'Email & Password'
            : p.providerId
        )
        .join(' · ')
    : 'Local Guest Browser Storage';

  const initials = (profile.displayName || user?.email || 'G')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    try {
      await onUpdateProfile({
        displayName: displayName.trim() || profile.displayName,
        roleTitle: roleTitle.trim().slice(0, VALIDATION_LIMITS.roleTitleMaxLength),
        bio: bio.trim().slice(0, VALIDATION_LIMITS.bioMaxLength),
        dailyGoal,
      });
      setSavedMsg(isGuest ? 'Guest profile saved in this browser.' : 'Profile updated in Firestore.');
      window.setTimeout(() => setSavedMsg(''), 3000);
    } finally {
      setSaving(false);
    }
  };

  const goalPct = Math.min(100, Math.round((stats.completedToday / Math.max(1, dailyGoal)) * 100));

  return (
    <div className="max-w-4xl w-full space-y-6">
      {/* Page Title */}
      <div className="pb-5 border-b border-[#E4DED3] dark:border-[#303541]">
        <p className="text-[11px] uppercase tracking-[0.16em] text-[#9B8054] dark:text-[#C6A66B] font-medium">
          Personal Workspace
        </p>
        <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-medium text-[#252821] dark:text-[#F5F1E8] tracking-tight">
          Profile &amp; Goals
        </h2>
      </div>

      {savedMsg && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="px-4 py-3 text-xs font-medium text-[#252821] dark:text-[#F5F1E8] bg-[#829080]/15 dark:bg-[#C6A66B]/15 border border-[#829080]/40 dark:border-[#C6A66B]/40 rounded-xl flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#829080] dark:text-[#C6A66B]" />
          <span>{savedMsg}</span>
        </motion.div>
      )}

      {/* Profile Summary Header */}
      <section className="editorial-surface rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {user?.photoURL && !avatarFailed ? (
              <img
                src={user.photoURL}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-16 h-16 rounded-2xl object-cover border border-[#E4DED3] dark:border-[#303541] shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-[#252821] dark:bg-[#10131A] border border-[#9B8054]/45 dark:border-[#C6A66B]/45 flex items-center justify-center text-[#F5F2EC] dark:text-[#C6A66B] text-xl font-editorial font-medium shrink-0">
                {initials || 'G'}
              </div>
            )}

            <div className="min-w-0">
              <h3 className="font-editorial text-xl sm:text-2xl font-medium text-[#252821] dark:text-[#F5F1E8] truncate">
                {profile.displayName}
              </h3>
              <p className="text-sm text-[#9B8054] dark:text-[#C6A66B] truncate">
                {isGuest
                  ? 'Guest Mode · Local Browser Workspace'
                  : profile.roleTitle || 'Personal Productivity Workspace'}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#77786F] dark:text-[#A7A9B1]">
                {!isGuest && profile.email && (
                  <>
                    <span className="inline-flex items-center gap-1 break-all">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      {profile.email}
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span className="inline-flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  {profile.timezone}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-[#ECE8DF] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-xl w-full sm:w-auto">
              <button
                type="button"
                onClick={() => void onUpdateProfile({ theme: 'light' })}
                className={`min-h-[36px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  profile.theme === 'light'
                    ? 'bg-[#FFFEFA] text-[#252821] shadow-xs'
                    : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Light
              </button>
              <button
                type="button"
                onClick={() => void onUpdateProfile({ theme: 'dark' })}
                className={`min-h-[36px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  profile.theme === 'dark'
                    ? 'bg-[#1D2330] text-[#F5F1E8] shadow-xs'
                    : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Dark
              </button>
            </div>
          </div>
        </div>

        {/* Hairline Account Productivity Strip */}
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E4DED3] dark:bg-[#303541] border border-[#E4DED3] dark:border-[#303541] rounded-xl overflow-hidden">
          <div className="bg-[#FFFEFA] dark:bg-[#171B24] p-4 min-w-0">
            <p className="text-[11px] uppercase tracking-[0.1em] text-[#77786F] dark:text-[#A7A9B1]">
              Total Tasks
            </p>
            <p className="mt-1 font-editorial text-2xl font-medium tabular-nums text-[#252821] dark:text-[#F5F1E8]">
              {stats.totalTasks}
            </p>
          </div>
          <div className="bg-[#FFFEFA] dark:bg-[#171B24] p-4 min-w-0">
            <p className="text-[11px] uppercase tracking-[0.1em] text-[#77786F] dark:text-[#A7A9B1]">
              Completed
            </p>
            <p className="mt-1 font-editorial text-2xl font-medium tabular-nums text-[#829080] dark:text-[#7189A8]">
              {stats.completedTasks}
            </p>
          </div>
          <div className="bg-[#FFFEFA] dark:bg-[#171B24] p-4 min-w-0">
            <p className="text-[11px] uppercase tracking-[0.1em] text-[#77786F] dark:text-[#A7A9B1]">
              Pending
            </p>
            <p className="mt-1 font-editorial text-2xl font-medium tabular-nums text-[#252821] dark:text-[#F5F1E8]">
              {stats.pendingTasks}
            </p>
          </div>
          <div className="bg-[#FFFEFA] dark:bg-[#171B24] p-4 min-w-0">
            <p className="text-[11px] uppercase tracking-[0.1em] text-[#77786F] dark:text-[#A7A9B1]">
              Productivity
            </p>
            <p className="mt-1 font-editorial text-2xl font-medium tabular-nums text-[#9B8054] dark:text-[#C6A66B]">
              {stats.productivityPct}%
            </p>
          </div>
        </div>

        {/* Daily Focus Goal Bar */}
        <div className="mt-5 pt-5 border-t border-[#E4DED3] dark:border-[#303541]">
          <div className="flex items-center justify-between gap-2 text-xs mb-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#252821] dark:text-[#F5F1E8]">
              <Target className="w-3.5 h-3.5 text-[#9B8054] dark:text-[#C6A66B]" />
              Today&apos;s Task Goal Progress
            </span>
            <span className="tabular-nums text-[#77786F] dark:text-[#A7A9B1]">
              {stats.completedToday} / {dailyGoal} tasks ({goalPct}%)
            </span>
          </div>
          <div className="h-1.5 bg-[#ECE8DF] dark:bg-[#171B24] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#9B8054] dark:bg-[#C6A66B] rounded-full transition-all duration-300"
              style={{ width: `${goalPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Optional Account Upgrade Card for Guests */}
      {isGuest && (
        <section className="editorial-subtle rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
                Create an account to save and sync your data
              </h3>
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] leading-relaxed font-body">
                Your guest tasks, reminders, calendar schedule, preferences, and AI history are
                saved locally in this browser. Create an optional account anytime to migrate them
                to private cloud storage.
              </p>
            </div>
            {onStartAccountUpgrade && (
              <button
                type="button"
                onClick={onStartAccountUpgrade}
                className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold btn-editorial-primary rounded-xl whitespace-nowrap shrink-0"
              >
                <CloudUpload className="w-4 h-4 shrink-0" />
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
                    Delete all local guest data?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearGuestData();
                      setConfirmClearGuest(false);
                    }}
                    className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Yes, Clear Everything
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
        </section>
      )}

      {/* Personal Information Form */}
      <form onSubmit={handleSave} className="editorial-surface rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4DED3] dark:border-[#303541] flex items-center gap-2">
          <UserIcon className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B] shrink-0" />
          <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
            Personal Details &amp; Focus Goals
          </h3>
        </div>

        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="min-w-0">
              <label
                htmlFor="profile-name"
                className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                Display Name
              </label>
              <input
                id="profile-name"
                type="text"
                required
                maxLength={VALIDATION_LIMITS.displayNameMaxLength}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="profile-role"
                className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                Role or Focus Title
              </label>
              <input
                id="profile-role"
                type="text"
                maxLength={VALIDATION_LIMITS.roleTitleMaxLength}
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="e.g., Architect · Researcher · Founder"
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="profile-bio"
                className="text-xs font-medium text-[#77786F] dark:text-[#A7A9B1]"
              >
                Focus Note
              </label>
              <span className="text-xs text-[#77786F] dark:text-[#A7A9B1] tabular-nums">
                {bio.length}/{VALIDATION_LIMITS.bioMaxLength}
              </span>
            </div>
            <textarea
              id="profile-bio"
              rows={3}
              maxLength={VALIDATION_LIMITS.bioMaxLength}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Write a brief note on your seasonal goals or current priorities..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B] resize-none font-body"
            />
          </div>

          <div className="max-w-xs">
            <label
              htmlFor="profile-goal"
              className="block text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
            >
              Daily Completed Tasks Goal (1–50)
            </label>
            <input
              id="profile-goal"
              type="number"
              min={VALIDATION_LIMITS.dailyGoalMin}
              max={VALIDATION_LIMITS.dailyGoalMax}
              value={dailyGoal}
              onChange={(e) => setDailyGoal(Number(e.target.value))}
              className="w-full min-h-[42px] px-3.5 py-2 text-sm tabular-nums bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
            />
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto min-h-[42px] px-5 py-2 text-xs font-semibold btn-editorial-primary disabled:opacity-60 rounded-xl whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </div>
      </form>

      {/* Account & Security Overview (Registered Users) */}
      {!isGuest && (
        <section className="editorial-surface rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <ShieldCheck className="w-5 h-5 text-[#829080] dark:text-[#C6A66B] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#252821] dark:text-[#F5F1E8]">
                Account Security &amp; Preferences
              </h3>
              <p className="mt-0.5 text-xs text-[#77786F] dark:text-[#A7A9B1] break-words">
                Sign-in provider:{' '}
                <strong className="text-[#252821] dark:text-[#F5F1E8]">{providerLabels}</strong> ·
                Email verified
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium btn-editorial-secondary rounded-xl whitespace-nowrap shrink-0"
          >
            <SettingsIcon className="w-3.5 h-3.5" />
            Manage Password &amp; Settings
          </button>
        </section>
      )}
    </div>
  );
}
