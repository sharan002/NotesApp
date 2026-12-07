import React from 'react';
import { CloudOff } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

export const OfflineIndicator: React.FC = () => {
  const { isOnline, isCloudMode, pendingCount } = useWorkspace();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg border border-amber-300/70 dark:border-amber-700/60 bg-amber-50/95 dark:bg-amber-950/90 backdrop-blur-xs px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-100 shadow-sm"
    >
      <CloudOff className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
      <span>
        {isCloudMode
          ? pendingCount > 0
            ? `Offline · ${pendingCount} change${pendingCount === 1 ? '' : 's'} queued to sync`
            : 'Offline · Reading cached notes'
          : 'Offline · Saved on this device'}
      </span>
    </div>
  );
};
