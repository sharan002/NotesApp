import React, { useState } from 'react';
import { Bell, BellRing, CalendarPlus, Clock, ExternalLink, Trash2, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  downloadReminderIcs,
  formatReminderDateTime,
  getNotificationPermission,
  requestReminderNotificationPermission,
} from '../lib/reminderNotifier';

interface RemindersModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RemindersModal: React.FC<RemindersModalProps> = ({ isOpen, onClose }) => {
  const {
    reminders,
    setActivePageId,
    setBlockReminder,
    snoozeBlockReminder,
  } = useWorkspace();

  const [permission, setPermission] = useState(() => getNotificationPermission());

  if (!isOpen) return null;

  const handleEnableAlerts = async () => {
    const res = await requestReminderNotificationPermission();
    setPermission(res);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Daily diary reminders"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#222222] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2.5">
            <BellRing className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Diary Reminders
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Tap any block in your notes to schedule a reminder alert.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reminders"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Permission status bar */}
        {permission !== 'granted' && (
          <div className="px-5 py-3 border-b border-amber-200/70 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-amber-900 dark:text-amber-200">
              {permission === 'denied'
                ? 'Notifications are blocked in browser settings. You can still download .ics calendar alarms.'
                : 'Enable notifications so mobile/desktop alerts fire when reminders become due.'}
            </span>
            {permission !== 'denied' && permission !== 'unsupported' && (
              <button
                type="button"
                onClick={() => void handleEnableAlerts()}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium hover:bg-amber-700 cursor-pointer shrink-0"
              >
                Enable Alerts
              </button>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {reminders.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Bell className="w-8 h-8 text-stone-300 dark:text-stone-600 mx-auto" />
              <div className="text-sm font-medium text-stone-700 dark:text-stone-300">
                No reminders scheduled yet
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 max-w-sm mx-auto">
                Click the block menu (or the bell icon in the block gutter / mobile toolbar) on any diary paragraph or to-do item to schedule a reminder.
              </p>
            </div>
          ) : (
            reminders.map((rem) => {
              const isPast = rem.reminderAt <= Date.now();
              return (
                <div
                  key={`${rem.pageId}-${rem.blockId}`}
                  className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/60 dark:bg-[#1c1c1c] p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                        <span>{rem.pageIcon}</span>
                        <span className="font-medium text-stone-700 dark:text-stone-300 truncate">
                          {rem.pageTitle}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            isPast
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-blue-600 dark:text-blue-400'
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          {formatReminderDateTime(rem.reminderAt)}
                        </span>
                      </div>
                      <div className="text-sm text-stone-900 dark:text-stone-100 line-clamp-2">
                        {rem.reminderLabel || rem.blockContent}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePageId(rem.pageId);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 font-medium cursor-pointer"
                    >
                      <span>Open Note</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void snoozeBlockReminder(rem.pageId, rem.blockId, 15)}
                      className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                    >
                      Snooze 15m
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadReminderIcs(
                          `${rem.pageTitle} — Diary Reminder`,
                          rem.reminderLabel || rem.blockContent,
                          rem.reminderAt
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                      <span>.ics Alarm</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void setBlockReminder(rem.pageId, rem.blockId, null)}
                      aria-label="Clear reminder"
                      className="ml-auto inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
