import React, { useMemo, useState } from 'react';
import { BellOff, BellRing, CalendarPlus, Clock, Trash2 } from 'lucide-react';
import { useWorkspace, type ReminderEntry } from '../context/WorkspaceContext';
import {
  downloadReminderIcs,
  formatReminderDateTime,
  getNotificationPermission,
  requestReminderNotificationPermission,
} from '../lib/reminderNotifier';
import { toast } from '../lib/toast';
import type { PageDoc } from '../types/workspace';
import { inputCls, Modal, primaryBtn, secondaryBtn } from './Dialog';

function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function quickTimes(): { label: string; at: number }[] {
  const now = new Date();
  const inHour = Date.now() + 60 * 60000;
  const tonight = new Date(now);
  tonight.setHours(20, 0, 0, 0);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const nextWeek = new Date(now);
  nextWeek.setDate(nextWeek.getDate() + (((8 - nextWeek.getDay()) % 7) || 7));
  nextWeek.setHours(9, 0, 0, 0);
  const list = [{ label: 'In 1 hour', at: inHour }];
  if (tonight.getTime() > Date.now() + 10 * 60000) list.push({ label: 'Tonight 8 PM', at: tonight.getTime() });
  list.push({ label: 'Tomorrow 9 AM', at: tomorrow.getTime() }, { label: 'Next Monday 9 AM', at: nextWeek.getTime() });
  return list;
}

const NotificationHint: React.FC = () => {
  const [perm, setPerm] = useState(getNotificationPermission());
  if (perm === 'granted' || perm === 'unsupported') return null;
  return (
    <div className="mb-4 flex items-center justify-between gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
      <span>{perm === 'denied' ? 'Notifications are blocked in your browser settings. Reminders will show inside Folio.' : 'Allow notifications to be alerted even when Folio is in the background.'}</span>
      {perm !== 'denied' && (
        <button
          type="button"
          onClick={() => void requestReminderNotificationPermission().then(setPerm)}
          className="shrink-0 px-2.5 py-1 rounded-md bg-amber-600 text-white font-medium"
        >
          Allow
        </button>
      )}
    </div>
  );
};

export const PageReminderDialog: React.FC<{ page: PageDoc; onClose: () => void }> = ({ page, onClose }) => {
  const { reminders, addReminder, removeReminder } = useWorkspace();
  const [when, setWhen] = useState(() => toLocalInput(Date.now() + 60 * 60000));
  const [label, setLabel] = useState('');
  const list = useMemo(
    () => reminders.filter((r) => r.pageId === page.id).sort((a, b) => a.reminderAt - b.reminderAt),
    [reminders, page.id]
  );

  const add = (at: number) => {
    if (!Number.isFinite(at) || at < Date.now() - 60000) {
      toast.error('Pick a time in the future.');
      return;
    }
    addReminder(page.id, at, label);
    toast.success(`Reminder set for ${formatReminderDateTime(at)}`);
    setLabel('');
    void requestReminderNotificationPermission();
  };

  return (
    <Modal title={`Reminders · ${page.title || 'Untitled'}`} onClose={onClose}>
      <NotificationHint />
      <label className="block mb-3">
        <span className="block text-xs font-medium text-stone-500 mb-1.5">What to remember (optional)</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={page.title || 'Look at this page'} className={inputCls} maxLength={200} />
      </label>
      <div className="flex flex-wrap gap-2 mb-3">
        {quickTimes().map((q) => (
          <button key={q.label} type="button" onClick={() => add(q.at)} className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-sm hover:bg-stone-50 dark:hover:bg-stone-800">
            {q.label}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={inputCls} aria-label="Reminder date and time" />
        <button type="button" className={primaryBtn} onClick={() => add(new Date(when).getTime())}>
          Add
        </button>
      </div>

      {list.length > 0 && (
        <div className="mt-5 space-y-1.5">
          <div className="text-xs font-medium text-stone-500">Scheduled</div>
          {list.map((r) => (
            <ReminderRow key={r.reminderId} entry={r} onRemove={() => removeReminder(r.pageId, r.reminderId)} />
          ))}
        </div>
      )}
    </Modal>
  );
};

const ReminderRow: React.FC<{ entry: ReminderEntry; onRemove: () => void; onOpen?: () => void; showPage?: boolean }> = ({
  entry,
  onRemove,
  onOpen,
  showPage,
}) => {
  const { snoozeReminder } = useWorkspace();
  const overdue = entry.reminderFired || entry.reminderAt <= Date.now();
  return (
    <div className="flex items-center gap-2 rounded-lg border border-stone-200 dark:border-stone-700 px-3 py-2">
      <span className={overdue ? 'text-stone-400' : 'text-amber-600'}>{overdue ? <BellOff className="w-4 h-4" /> : <BellRing className="w-4 h-4" />}</span>
      <button type="button" disabled={!onOpen} onClick={onOpen} className="min-w-0 flex-1 text-left">
        <div className="text-sm truncate">
          {showPage && <span className="mr-1">{entry.pageIcon}</span>}
          {entry.label || entry.pageTitle || 'Reminder'}
        </div>
        <div className="text-xs text-stone-500 truncate">
          {formatReminderDateTime(entry.reminderAt)}
          {showPage && entry.label ? ` · ${entry.pageTitle || 'Untitled'}` : ''}
          {entry.reminderFired ? ' · done' : ''}
        </div>
      </button>
      <button type="button" title="Snooze 1 hour" onClick={() => snoozeReminder(entry.pageId, entry.reminderId, 60)} className="p-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800">
        <Clock className="w-4 h-4" />
      </button>
      <button
        type="button"
        title="Add to calendar (.ics)"
        onClick={() => downloadReminderIcs(entry.pageTitle || 'Folio reminder', entry.label || '', entry.reminderAt)}
        className="p-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800"
      >
        <CalendarPlus className="w-4 h-4" />
      </button>
      <button type="button" title="Delete reminder" onClick={onRemove} className="p-1.5 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40">
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );
};

export const RemindersModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { reminders, removeReminder, setActivePageId } = useWorkspace();
  const upcoming = reminders.filter((r) => !r.reminderFired).sort((a, b) => a.reminderAt - b.reminderAt);
  const past = reminders.filter((r) => r.reminderFired).sort((a, b) => b.reminderAt - a.reminderAt).slice(0, 30);
  return (
    <Modal title="Reminders" onClose={onClose}>
      <NotificationHint />
      {reminders.length === 0 && (
        <p className="text-sm text-stone-500">
          No reminders yet. Open a page and choose <b>Remind me</b>, or type <b>@remind</b> in a note.
        </p>
      )}
      {upcoming.length > 0 && (
        <div className="space-y-1.5 mb-5">
          <div className="text-xs font-medium text-stone-500">Upcoming</div>
          {upcoming.map((r) => (
            <ReminderRow
              key={r.reminderId}
              entry={r}
              showPage
              onOpen={() => {
                setActivePageId(r.pageId);
                onClose();
              }}
              onRemove={() => removeReminder(r.pageId, r.reminderId)}
            />
          ))}
        </div>
      )}
      {past.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-stone-500">Past</div>
          {past.map((r) => (
            <ReminderRow
              key={r.reminderId}
              entry={r}
              showPage
              onOpen={() => {
                setActivePageId(r.pageId);
                onClose();
              }}
              onRemove={() => removeReminder(r.pageId, r.reminderId)}
            />
          ))}
        </div>
      )}
      <div className="mt-4 flex justify-end">
        <button type="button" className={secondaryBtn} onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
};
