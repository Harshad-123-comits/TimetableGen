import React from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';

export const LoadingState = ({ label = 'Loading...' }) => (
  <div
    className="flex flex-col items-center justify-center py-12 px-4 text-slate-300 bg-slate-900/40 rounded-xl border border-slate-800"
    role="status"
    aria-live="polite"
  >
    <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mb-3" />
    <p className="text-sm font-medium">{label}</p>
  </div>
);

export const ErrorState = ({ message = 'Something went wrong.', onRetry }) => (
  <div
    className="flex items-center justify-between gap-4 p-4 rounded-xl bg-red-950/60 border border-red-700/60 text-red-200"
    role="alert"
  >
    <div className="flex items-center gap-3 text-sm">
      <AlertCircle className="w-5 h-5 text-red-400 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-800/60 hover:bg-red-700 text-white text-xs font-medium shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        Retry
      </button>
    )}
  </div>
);

export const EmptyState = ({ title = 'No items found', description, action }) => (
  <div className="flex flex-col items-center justify-center py-12 px-4 text-center bg-slate-900/40 rounded-xl border border-slate-800">
    <Inbox className="w-10 h-10 text-slate-400 mb-3" aria-hidden="true" />
    <h3 className="text-base font-semibold text-white">{title}</h3>
    {description && <p className="text-sm text-slate-300 mt-1 max-w-md">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);
