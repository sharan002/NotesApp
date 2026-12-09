import React from 'react';
import { CloudOff } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

export const OfflineIndicator: React.FC = () => {
  const { isOnline, user } = useWorkspace();
  if (isOnline || !user) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="shrink-0 flex items-center justify-center gap-2 px-3 py-1 text-[11px] font-medium bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-100 border-b border-amber-200/70 dark:border-amber-900/60"
    >
      <CloudOff className="w-3.5 h-3.5 shrink-0" />
      You're offline. Everything you write is saved on this device and syncs when you're back online.
    </div>
  );
};
