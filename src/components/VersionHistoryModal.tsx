import React, { useEffect, useMemo, useState } from 'react';
import { History, Loader2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { getPageHtml } from '../lib/docStore';
import { htmlToPlainText } from '../lib/htmlText';
import { toast } from '../lib/toast';
import { snapshotPage, versionsForPage, type VersionRecord } from '../lib/versions';
import type { PageDoc } from '../types/workspace';
import { Modal, primaryBtn, secondaryBtn } from './Dialog';

const REASONS: Record<string, string> = {
  auto: 'Auto-saved',
  manual: 'Saved manually',
  'before-restore': 'Before a restore',
  'before-remote-change': 'Before a change from another device',
  opened: 'Opened',
};

export const VersionHistoryModal: React.FC<{ page: PageDoc; onClose: () => void; beforeRestore: () => void }> = ({
  page,
  onClose,
  beforeRestore,
}) => {
  const { updatePageHtml } = useWorkspace();
  const [versions, setVersions] = useState<VersionRecord[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void versionsForPage(page.id).then((list) => {
      if (!alive) return;
      setVersions(list);
      setSelectedId(list[0]?.id ?? null);
    });
    return () => {
      alive = false;
    };
  }, [page.id]);

  const selected = versions?.find((v) => v.id === selectedId) || null;
  const preview = useMemo(() => (selected ? htmlToPlainText(selected.html) : ''), [selected]);
  const currentHtml = getPageHtml(page.blocks);

  const restore = async () => {
    if (!selected) return;
    beforeRestore();
    await snapshotPage(page.id, page.title, getPageHtml(page.blocks), 'before-restore', true);
    updatePageHtml(page.id, selected.html);
    toast.success('Version restored. The previous text was saved in history.');
    onClose();
  };

  return (
    <Modal
      title={`Version history · ${page.title || 'Untitled'}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className={secondaryBtn} onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className={primaryBtn}
            disabled={!selected || selected.html === currentHtml}
            onClick={() => void restore()}
          >
            Restore this version
          </button>
        </>
      }
    >
      <p className="text-xs text-stone-500 mb-3">
        Folio keeps a snapshot of each page at most every 10 minutes while you edit (80 per page, stored on this device).
      </p>
      {versions === null ? (
        <Loader2 className="w-5 h-5 animate-spin text-stone-400" />
      ) : versions.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-stone-500">
          <History className="w-4 h-4" /> No earlier versions on this device yet.
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row gap-3 min-h-[300px]">
          <div className="sm:w-52 shrink-0 max-h-48 sm:max-h-[55vh] overflow-y-auto space-y-0.5">
            {versions.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setSelectedId(v.id)}
                className={`w-full text-left px-2.5 py-2 rounded-lg text-sm ${
                  v.id === selectedId ? 'bg-stone-200 dark:bg-stone-700' : 'hover:bg-stone-100 dark:hover:bg-stone-800'
                }`}
              >
                <div className="font-medium">{new Date(v.ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</div>
                <div className="text-[11px] text-stone-500">{REASONS[v.reason] || v.reason}</div>
              </button>
            ))}
          </div>
          <div className="flex-1 min-w-0 rounded-lg border border-stone-200 dark:border-stone-700 p-3 max-h-[55vh] overflow-y-auto">
            {selected && (
              <>
                <div className="text-sm font-semibold mb-2">{selected.title || 'Untitled'}</div>
                <div className="text-sm whitespace-pre-wrap break-words text-stone-700 dark:text-stone-300">{preview || '(empty)'}</div>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};
