import React from 'react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';
import type { ToastMessage } from '../types/music';

interface ToastProps {
  toast: ToastMessage | null;
}

export const Toast: React.FC<ToastProps> = ({ toast }) => {
  if (!toast) return null;

  const toneStyles: Record<NonNullable<ToastMessage['tone']>, string> = {
    info: 'border-[#d49b38]/35 text-[#f5efe6]',
    success: 'border-emerald-400/35 text-emerald-100',
    warning: 'border-amber-400/45 text-amber-100',
    error: 'border-rose-400/45 text-rose-100',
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
      ? 'text-emerald-400'
      : toast.tone === 'warning'
        ? 'text-amber-400'
        : toast.tone === 'error'
          ? 'text-rose-400'
          : 'text-[#f4d382]';

  return (
    <div className="fixed top-5 right-6 z-[300] pointer-events-none">
      <div
        className={`flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-[#18120c]/95 backdrop-blur-xl border shadow-2xl text-xs font-medium transition-all ${
          toneStyles[toast.tone ?? 'info']
        }`}
      >
        <Icon size={15} className={`${iconColor} shrink-0`} />
        <span>{toast.text}</span>
      </div>
    </div>
  );
};
