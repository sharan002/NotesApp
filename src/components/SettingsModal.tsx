import React, { useEffect, useRef, useState } from 'react';
import { Download, HardDrive, Loader2, Monitor, Moon, Sun, Upload } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { getLocalBlobRecord, loadAttachmentUrl } from '../lib/attachmentStorage';
import { buildBackupZip, downloadBlob } from '../lib/folderZipIO';
import { requestPersistentStorage } from '../lib/localDb';
import { setPrefs, usePrefs, type ThemeMode } from '../lib/prefs';
import { getNotificationPermission, requestReminderNotificationPermission } from '../lib/reminderNotifier';
import { describeError, toast } from '../lib/toast';
import { Modal, secondaryBtn } from './Dialog';
import { useImporter } from './ImportNotesModal';

const SHORTCUTS: [string, string][] = [
  ['Ctrl K', 'Search pages'],
  ['Ctrl Alt N', 'New page'],
  ['Ctrl F / Ctrl H', 'Find / replace in page'],
  ['Ctrl S', 'Save now'],
  ['Ctrl P', 'Print / save as PDF'],
  ['Ctrl B · I · U', 'Bold · italic · underline'],
  ['Ctrl Shift S', 'Strikethrough'],
  ['Ctrl E', 'Inline code'],
  ['Ctrl K (text selected)', 'Add link'],
  ['Ctrl Alt 1–3', 'Headings'],
  ['Ctrl Shift 7 / 8 / 9', 'Numbered / bulleted / checklist'],
  ['Ctrl Shift V', 'Paste as plain text'],
  ['Ctrl Z / Ctrl Y', 'Undo / redo'],
  ['Tab / Shift Tab', 'Indent / outdent list'],
  ['/', 'Insert menu'],
  ['@', 'Dates, reminders and page links'],
  ['Ctrl \\', 'Toggle sidebar'],
];

export const SettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { user, pages, folders, themeMode, setThemeMode, signInWithGoogle, signOutUser, secretUnlocked } = useWorkspace();
  const prefs = usePrefs();
  const runImport = useImporter();
  const [busy, setBusy] = useState<null | 'backup' | 'restore'>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<string>('');
  const [notif, setNotif] = useState(getNotificationPermission());
  const restoreRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
    void navigator.storage
      ?.estimate?.()
      .then((e) => {
        if (e.usage !== undefined) setUsage(`${(e.usage / 1024 / 1024).toFixed(1)} MB used on this device`);
      })
      .catch(() => undefined);
  }, []);

  const backup = async () => {
    setBusy('backup');
    try {
      const uid = user?.uid ?? null;
      const blob = await buildBackupZip(pages, folders, async (id) => {
        let rec = await getLocalBlobRecord(id);
        if (!rec && uid) {
          await loadAttachmentUrl({ uid, attachmentId: id });
          rec = await getLocalBlobRecord(id);
        }
        return rec ? { blob: rec.blob, fileName: rec.fileName, mimeType: rec.mimeType, kind: rec.kind } : null;
      });
      const date = new Date().toISOString().slice(0, 10);
      downloadBlob(blob, `folio-backup-${date}.zip`);
      setPrefs({ lastBackupAt: Date.now() });
      toast.success('Backup downloaded. Keep it somewhere safe (cloud drive, USB).');
    } catch (error) {
      toast.error(`Backup failed: ${describeError(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const restore = async (file: File) => {
    setBusy('restore');
    try {
      await runImport([file], '');
    } catch (error) {
      toast.error(`Restore failed: ${describeError(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const themeBtn = (mode: ThemeMode, icon: React.ReactNode, label: string) => (
    <button
      type="button"
      onClick={() => setThemeMode(mode)}
      className={`flex-1 flex flex-col items-center gap-1 py-2 rounded-lg border text-xs ${
        themeMode === mode ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30' : 'border-stone-200 dark:border-stone-700'
      }`}
    >
      {icon}
      {label}
    </button>
  );

  const lastBackup = prefs.lastBackupAt ? new Date(prefs.lastBackupAt).toLocaleDateString() : 'never';

  return (
    <Modal title="Settings" onClose={onClose} wide>
      <div className="space-y-6">
        <section>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400 mb-2">Appearance</h3>
          <div className="flex gap-2">
            {themeBtn('light', <Sun className="w-4 h-4" />, 'Light')}
            {themeBtn('dark', <Moon className="w-4 h-4" />, 'Dark')}
            {themeBtn('system', <Monitor className="w-4 h-4" />, 'System')}
          </div>
          <label className="mt-4 block">
            <span className="flex justify-between text-sm">
              <span>Text size</span>
              <span className="text-stone-500">{prefs.textScale}%</span>
            </span>
            <input
              type="range"
              min={80}
              max={150}
              step={5}
              value={prefs.textScale}
              onChange={(e) => setPrefs({ textScale: Number(e.target.value) })}
              className="w-full mt-1"
            />
          </label>
          <Toggle label="Spell check" checked={prefs.spellcheck} onChange={(v) => setPrefs({ spellcheck: v })} />
          <Toggle label="Show word count" checked={prefs.showWordCount} onChange={(v) => setPrefs({ showWordCount: v })} />
          <label className="mt-3 flex items-center justify-between gap-3 text-sm">
            <span>Sort pages in sidebar</span>
            <select
              value={prefs.sortMode}
              onChange={(e) => setPrefs({ sortMode: e.target.value as typeof prefs.sortMode })}
              className="h-9 px-2 rounded-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-sm"
            >
              <option value="manual">Manual (drag to reorder)</option>
              <option value="alpha">A → Z</option>
              <option value="edited">Last edited</option>
              <option value="created">Newest first</option>
            </select>
          </label>
        </section>

        <section>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400 mb-2">Backup & restore</h3>
          <p className="text-sm text-stone-500 mb-3">
            A backup is one .zip with every page, folder and attachment, plus readable Markdown copies. Last backup: {lastBackup}.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy !== null} onClick={() => void backup()} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 disabled:opacity-50">
              {busy === 'backup' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Download backup
            </button>
            <button type="button" disabled={busy !== null} onClick={() => restoreRef.current?.click()} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm border border-stone-200 dark:border-stone-700 disabled:opacity-50">
              {busy === 'restore' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Restore from backup
            </button>
            <input
              ref={restoreRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void restore(f);
              }}
            />
          </div>
          {!secretUnlocked && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">The Secret folder is locked, so its pages are not included. Unlock it first to back them up too.</p>}
          <p className="mt-2 text-xs text-stone-500">Restoring adds the backup's pages as copies — nothing you have now is overwritten.</p>
        </section>

        <section>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400 mb-2">Device & sync</h3>
          <div className="space-y-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-stone-400" />
                {persisted ? 'Protected storage is on' : 'Ask the browser not to clear Folio data'}
              </span>
              {!persisted && (
                <button
                  type="button"
                  className={secondaryBtn}
                  onClick={() =>
                    void requestPersistentStorage().then((ok) => {
                      setPersisted(ok);
                      if (!ok) toast.info('The browser declined. Installing Folio as an app usually allows it.');
                    })
                  }
                >
                  Turn on
                </button>
              )}
            </div>
            {usage && <div className="text-xs text-stone-500">{usage}</div>}
            <div className="flex items-center justify-between gap-3">
              <span>Reminder notifications: {notif === 'granted' ? 'allowed' : notif === 'denied' ? 'blocked in browser settings' : notif === 'unsupported' ? 'not supported here' : 'not allowed yet'}</span>
              {notif === 'default' && (
                <button type="button" className={secondaryBtn} onClick={() => void requestReminderNotificationPermission().then(setNotif)}>
                  Allow
                </button>
              )}
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="truncate">{user ? `Signed in as ${user.email || user.displayName}` : 'Not signed in — notes stay on this device only'}</span>
              {user ? (
                <button type="button" className={secondaryBtn} onClick={() => void signOutUser()}>
                  Sign out
                </button>
              ) : (
                <button type="button" className={secondaryBtn} onClick={() => void signInWithGoogle()}>
                  Sign in
                </button>
              )}
            </div>
          </div>
        </section>

        <section>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400 mb-2">Keyboard shortcuts</h3>
          <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
            {SHORTCUTS.map(([keys, what]) => (
              <div key={keys} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-stone-600 dark:text-stone-300">{what}</span>
                <kbd className="text-[11px] px-1.5 py-0.5 rounded border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 whitespace-nowrap">{keys}</kbd>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-stone-500">On Mac use ⌘ instead of Ctrl.</p>
        </section>
      </div>
    </Modal>
  );
};

const Toggle: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void }> = ({ label, checked, onChange }) => (
  <label className="mt-3 flex items-center justify-between gap-3 text-sm cursor-pointer">
    <span>{label}</span>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4" />
  </label>
);
