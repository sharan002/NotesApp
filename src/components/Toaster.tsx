import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { dismissToast, subscribeToasts, type ToastItem } from '../lib/toast';

export const Toaster: React.FC = () => {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => subscribeToasts(setItems), []);
  if (items.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="fixed z-[120] left-1/2 -translate-x-1/2 bottom-20 lg:bottom-6 w-[min(28rem,calc(100vw-1.5rem))] flex flex-col gap-2 pointer-events-none"
    >
      {items.map((t) => (
        <div
          key={t.id}
          role={t.kind === 'error' ? 'alert' : 'status'}
          className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#2a2a2a] shadow-lg px-3.5 py-2.5 text-sm"
        >
          {t.kind === 'error' ? (
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-500" />
          ) : t.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-green-600" />
          ) : (
            <Info className="w-4 h-4 mt-0.5 shrink-0 text-blue-500" />
          )}
          <span className="flex-1 break-words">{t.message}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                t.action?.run();
                dismissToast(t.id);
              }}
              className="shrink-0 font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              {t.action.label}
            </button>
          )}
          <button type="button" aria-label="Dismiss" onClick={() => dismissToast(t.id)} className="shrink-0 text-stone-400 hover:text-stone-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
