import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Globe,
  Mail,
  Moon,
  Settings as SettingsIcon,
  ShieldCheck,
  Sun,
  Target,
  User as UserIcon,
} from 'lucide-react';
import {
  AppTheme,
  NavSection,
  ReminderItem,
  TaskItem,
  UserProfile,
  VALIDATION_LIMITS,
} from '../types';
import { getTodayInTimezone } from '../utils/datetime';

interface ProfileViewProps {
  user: User;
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
}

export function ProfileView({
  user,
  profile,
  tasks,
  reminders,
  onUpdateProfile,
  onNavigate,
}: ProfileViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [roleTitle, setRoleTitle] = useState(profile.roleTitle || '');
  const [bio, setBio] = useState(profile.bio || '');
  const [dailyGoal, setDailyGoal] = useState<number>(profile.dailyGoal || 5);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);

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

  const providerLabels = user.providerData
    .map((p) => (p.providerId === 'google.com' ? 'Google' : p.providerId === 'password' ? 'Email & Password' : p.providerId))
    .join(' · ');

  const initials = (profile.displayName || user.email || 'U')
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
      setSavedMsg('Profile updated in Firestore.');
      window.setTimeout(() => setSavedMsg(''), 3000);
    } finally {
      setSaving(false);
    }
  };

  const goalPct = Math.min(100, Math.round((stats.completedToday / Math.max(1, dailyGoal)) * 100));

  return (
    <div className="max-w-4xl w-full space-y-5 sm:space-y-6">
      {savedMsg && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="px-4 py-3 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedMsg}</span>
        </motion.div>
      )}

      {/* Profile Summary Header */}
      <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {user.photoURL && !avatarFailed ? (
              <img
                src={user.photoURL}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl accent-gradient flex items-center justify-center text-white text-lg font-bold font-display shrink-0">
                {initials || 'U'}
              </div>
            )}

            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate font-display">
                {profile.displayName}
              </h2>
              <p className="text-sm text-indigo-600 dark:text-indigo-400 truncate">
                {profile.roleTitle || 'Productivity Workspace'}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 break-all">
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  {profile.email}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  {profile.timezone}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg w-full sm:w-auto">
              <button
                type="button"
                onClick={() => void onUpdateProfile({ theme: 'light' })}
                className={`min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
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
                onClick={() => void onUpdateProfile({ theme: 'dark' })}
                className={`min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  profile.theme === 'dark'
                    ? 'bg-slate-800 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Dark
              </button>
            </div>
          </div>
        </div>

        {/* Account Productivity Strip */}
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-px bg-slate-200 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="bg-white dark:bg-slate-900 p-4 min-w-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">Total Tasks</p>
            <p className="mt-1 text-xl font-semibold font-mono-tabular text-slate-900 dark:text-white">
              {stats.totalTasks}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 p-4 min-w-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">Completed</p>
            <p className="mt-1 text-xl font-semibold font-mono-tabular text-emerald-600 dark:text-emerald-400">
              {stats.completedTasks}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 p-4 min-w-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">Pending</p>
            <p className="mt-1 text-xl font-semibold font-mono-tabular text-slate-900 dark:text-white">
              {stats.pendingTasks}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 p-4 min-w-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">Productivity</p>
            <p className="mt-1 text-xl font-semibold font-mono-tabular text-indigo-600 dark:text-indigo-400">
              {stats.productivityPct}%
            </p>
          </div>
        </div>

        {/* Daily Focus Goal Bar */}
        <div className="mt-5 pt-5 border-t border-slate-200/80 dark:border-slate-800/80">
          <div className="flex items-center justify-between gap-2 text-xs mb-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
              <Target className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
              Today&apos;s Task Goal Progress
            </span>
            <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
              {stats.completedToday} / {dailyGoal} tasks ({goalPct}%)
            </span>
          </div>
          <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full accent-gradient rounded-full transition-all duration-300"
              style={{ width: `${goalPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Edit Personal Information Form */}
      <form
        onSubmit={handleSave}
        className="glass-surface border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
      >
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <UserIcon className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Personal Details &amp; Focus Goals
          </h3>
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="min-w-0">
              <label
                htmlFor="profile-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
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
                className="w-full min-h-[44px] sm:min-h-0 px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="profile-role"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Role or Focus Title
              </label>
              <input
                id="profile-role"
                type="text"
                maxLength={VALIDATION_LIMITS.roleTitleMaxLength}
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="e.g., Computer Science Student · Product Engineer"
                className="w-full min-h-[44px] sm:min-h-0 px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="profile-bio"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Focus Bio
              </label>
              <span className="text-xs text-slate-400 tabular-nums">
                {bio.length}/{VALIDATION_LIMITS.bioMaxLength}
              </span>
            </div>
            <textarea
              id="profile-bio"
              rows={3}
              maxLength={VALIDATION_LIMITS.bioMaxLength}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Write a brief reminder of your quarterly goals or working priorities..."
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 resize-none"
            />
          </div>

          <div className="max-w-xs">
            <label
              htmlFor="profile-goal"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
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
              className="w-full min-h-[44px] sm:min-h-0 px-3.5 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-5 py-2 text-xs font-semibold text-white accent-gradient disabled:opacity-60 rounded-lg transition-all whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </div>
      </form>

      {/* Account & Security Overview */}
      <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Account Security &amp; Preferences
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 break-words">
              Sign-in provider: <strong className="text-slate-700 dark:text-slate-200">{providerLabels || 'Firebase Auth'}</strong> · Email verified
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="w-full sm:w-auto min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <SettingsIcon className="w-3.5 h-3.5" />
          Manage Password &amp; Settings
        </button>
      </section>
    </div>
  );
}
