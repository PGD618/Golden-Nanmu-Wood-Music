import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { ToastMessage } from '../types/music';

interface ToastProps {
  toast: ToastMessage | null;
}

export const Toast: React.FC<ToastProps> = ({ toast }) => {
  if (!toast) return null;

  const toneBorders: Record<NonNullable<ToastMessage['tone']>, string> = {
    info: 'border-[var(--border-strong)]',
    success: 'border-emerald-500/40',
    warning: 'border-amber-500/45',
    error: 'border-rose-500/45',
  };

  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'warning'
        ? AlertTriangle
        : toast.tone === 'error'
          ? AlertCircle
          : Info;

  const iconColor =
    toast.tone === 'success'
      ? 'text-emerald-500'
      : toast.tone === 'warning'
        ? 'text-amber-500'
        : toast.tone === 'error'
          ? 'text-rose-500'
          : 'text-[var(--accent)]';

  return (
    <div className="fixed top-16 right-6 z-[300] pointer-events-none">
      <div
        className={`flex items-center gap-2.5 px-4 py-2.5 rounded-2xl nanmu-panel text-[var(--text-primary)] border text-xs font-medium transition-opacity ${
          toneBorders[toast.tone ?? 'info']
        }`}
      >
        <Icon size={15} className={`${iconColor} shrink-0`} />
        <span>{toast.text}</span>
      </div>
    </div>
  );
};
