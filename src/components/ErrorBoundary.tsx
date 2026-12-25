import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { FirestoreErrorInfo } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  parsedInfo: FirestoreErrorInfo | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      parsedInfo: null,
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error || 'Unexpected error');
    let parsedInfo: FirestoreErrorInfo | null = null;
    try {
      const candidate = JSON.parse(raw) as FirestoreErrorInfo;
      if (candidate && typeof candidate.error === 'string' && 'operationType' in candidate) {
        parsedInfo = candidate;
      }
    } catch {
      parsedInfo = null;
    }
    return {
      hasError: true,
      errorMessage: parsedInfo ? parsedInfo.error : raw,
      parsedInfo,
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught error:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const msg = this.state.errorMessage || 'An unexpected error occurred.';
    const lower = msg.toLowerCase();
    const isQuota = lower.includes('quota exceeded') || lower.includes('resource-exhausted');
    const isPerm = lower.includes('permission') || lower.includes('missing or insufficient permissions');

    let friendlyHint = 'Your local cached data remains safe. Reload the app to resume normal operation.';
    if (isQuota) {
      friendlyHint =
        'The free Firebase Spark daily quota was reached. Quotas automatically reset at midnight Pacific Time, and offline/local features remain usable.';
    } else if (isPerm) {
      friendlyHint =
        'Your account does not have permission for that operation, or your email still needs verification. Try signing in again with an authorized staff account.';
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-2xl border border-red-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-red-50 p-2.5 text-red-600 shrink-0">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                {isQuota
                  ? 'Free Cloud Quota Reached'
                  : isPerm
                  ? 'Access Permission Notice'
                  : 'Something went wrong'}
              </h1>
              <p className="mt-1 text-xs text-slate-600">{friendlyHint}</p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 break-words">
            <div className="font-semibold text-slate-900 mb-1">Details</div>
            <div>{msg}</div>
            {this.state.parsedInfo?.path && (
              <div className="mt-1 font-mono-num text-[11px] text-slate-500">
                Operation: {this.state.parsedInfo.operationType} · Resource: {this.state.parsedInfo.path}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reload Application
            </button>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '', parsedInfo: null })}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Try Recovering View
            </button>
          </div>
        </div>
      </div>
    );
  }
}
