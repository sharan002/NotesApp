import React, { useMemo, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal, secondaryBtn } from './Dialog';

export const TrashModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { pages, restorePage, deletePagesPermanently, emptyTrash, setActivePageId } = useWorkspace();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<null | { ids: string[]; all: boolean }>(null);
  const [query, setQuery] = useState('');

  // Show only the top of each trashed tree (sub-pages travel with their parent).
  const items = useMemo(() => {
    const trashed = pages.filter((p) => p.isTrashed);
    const ids = new Set(trashed.map((p) => p.id));
    const q = query.trim().toLowerCase();
    return trashed
      .filter((p) => !(p.parentId && ids.has(p.parentId)))
      .filter((p) => !q || (p.title || 'untitled').toLowerCase().includes(q))
      .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
  }, [pages, query]);
  const subCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of pages) if (p.isTrashed && p.parentId) map.set(p.parentId, (map.get(p.parentId) || 0) + 1);
    return map;
  }, [pages]);

  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allSelected = items.length > 0 && items.every((p) => selected.has(p.id));
  const chosen = items.filter((p) => selected.has(p.id)).map((p) => p.id);

  return (
    <Modal title="Trash" onClose={onClose} wide>
      {items.length === 0 && !query ? (
        <p className="text-sm text-stone-500">Trash is empty. Deleted pages stay here until you remove them for good.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by title"
              className="flex-1 min-w-[160px] h-9 px-3 rounded-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-sm outline-none focus:border-blue-500"
            />
            <label className="flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((p) => p.id)))}
              />
              Select all
            </label>
          </div>
          {chosen.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 mb-3 rounded-lg bg-stone-100 dark:bg-stone-800/70 px-3 py-2 text-sm">
              <span className="flex-1">{chosen.length} selected</span>
              <button
                type="button"
                onClick={() => {
                  chosen.forEach((id) => restorePage(id));
                  setSelected(new Set());
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-stone-300 dark:border-stone-600"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Restore
              </button>
              <button
                type="button"
                onClick={() => setConfirm({ ids: chosen, all: false })}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-600 text-white"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete forever
              </button>
            </div>
          )}
          <div className="space-y-1">
            {items.map((p) => (
              <div key={p.id} className="flex items-center gap-2 rounded-lg border border-stone-200 dark:border-stone-700 px-3 py-2">
                <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.title || 'Untitled'}`} />
                <button
                  type="button"
                  onClick={() => {
                    setActivePageId(p.id);
                    onClose();
                  }}
                  className="min-w-0 flex-1 text-left"
                  title="Open (read the page before restoring)"
                >
                  <div className="text-sm truncate">
                    {p.icon} {p.title || 'Untitled'}
                  </div>
                  <div className="text-xs text-stone-500">
                    {p.updatedAtMs ? new Date(p.updatedAtMs).toLocaleString() : ''}
                    {subCount.get(p.id) ? ` · +${subCount.get(p.id)} sub-page(s)` : ''}
                  </div>
                </button>
                <button type="button" title="Restore" onClick={() => restorePage(p.id)} className="p-2 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800">
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="Delete forever"
                  onClick={() => setConfirm({ ids: [p.id], all: false })}
                  className="p-2 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            {items.length === 0 && <p className="text-sm text-stone-500 py-2">No matches.</p>}
          </div>
          <div className="mt-4 flex justify-between gap-2">
            <button type="button" className={secondaryBtn} onClick={onClose}>
              Close
            </button>
            <button
              type="button"
              onClick={() => setConfirm({ ids: [], all: true })}
              className="px-3.5 py-2 rounded-lg text-sm font-medium text-red-600 border border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              Empty trash
            </button>
          </div>
        </>
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.all ? 'Empty the trash?' : `Delete ${confirm.ids.length === 1 ? 'this page' : `${confirm.ids.length} pages`} forever?`}
          message="This permanently removes the pages, their sub-pages and their attachments. It can't be undone."
          confirmLabel="Delete forever"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            if (confirm.all) emptyTrash();
            else deletePagesPermanently(confirm.ids);
            setSelected(new Set());
            setConfirm(null);
          }}
        />
      )}
    </Modal>
  );
};
