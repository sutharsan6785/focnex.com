import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
  isPermissionError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isQuotaError: false,
      isPermissionError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'An unexpected application error occurred.';
    let parsedMsg = raw;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.error === 'string') {
        parsedMsg = `${parsed.operationType?.toUpperCase() || 'FIRESTORE'} (${parsed.path || 'unknown'}): ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    const lower = parsedMsg.toLowerCase();
    return {
      hasError: true,
      message: parsedMsg,
      isQuotaError: lower.includes('quota exceeded'),
      isPermissionError: lower.includes('permission') || lower.includes('insufficient'),
    };
  }

  render() {
    if (this.state.hasError) {
      const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`;
      return (
        <div className="min-h-screen bg-[#F5F2EC] dark:bg-[#10131A] flex items-center justify-center p-6">
          <div className="max-w-lg w-full editorial-surface rounded-2xl p-8">
            <div className="flex items-center gap-3 text-rose-700 dark:text-rose-400 mb-4">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="font-editorial text-xl font-medium text-[#252821] dark:text-[#F5F1E8]">
                {this.state.isQuotaError
                  ? 'Firestore Daily Quota Exceeded'
                  : this.state.isPermissionError
                  ? 'Access Permission Error'
                  : 'Something went wrong'}
              </h1>
            </div>
            <p className="text-sm text-[#77786F] dark:text-[#A7A9B1] leading-relaxed mb-4 font-body">
              {this.state.isQuotaError
                ? 'Your Firestore free-tier daily quota has been reached. Quotas reset the next day, or you can upgrade your project plan in the Firebase Console.'
                : this.state.message}
            </p>
            {this.state.isQuotaError && (
              <a
                href={upgradeUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-block text-sm font-medium text-[#9B8054] dark:text-[#C6A66B] underline mb-5"
              >
                Open Firestore Database Upgrade Settings
              </a>
            )}
            <div className="pt-4 border-t border-[#E4DED3] dark:border-[#303541] flex items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold btn-editorial-primary rounded-xl whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
                Reload FocusAI
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
