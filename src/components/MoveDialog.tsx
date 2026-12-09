import React, { useMemo, useState } from 'react';
import { ChevronRight, FileText, Folder, Home, Lock } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { buildFolderChildrenMap, canMoveFolder, canNestPage, collectFolderSubtreeIds, getFolderAncestors, getPageAncestors, sortFolders } from '../lib/folderTree';
import { setPrefs } from '../lib/prefs';
import { SECRET_FOLDER_ID } from '../lib/secretFolder';
import { toast } from '../lib/toast';
import { inputCls, Modal } from './Dialog';

export type MoveSubject = { kind: 'page' | 'folder'; id: string };

/** Tap-friendly "Move to…" picker (works on phones where drag and drop is awkward). */
export const MoveDialog: React.FC<{ subject: MoveSubject; onClose: () => void }> = ({ subject, onClose }) => {
  const { pages, folders, secretUnlocked, moveFolder, movePageToFolder, nestPage } = useWorkspace();
  const [query, setQuery] = useState('');

  const page = subject.kind === 'page' ? pages.find((p) => p.id === subject.id) : undefined;
  const folder = subject.kind === 'folder' ? folders.find((f) => f.id === subject.id) : undefined;
  const name = page ? page.title || 'Untitled' : folder?.name || '';

  const folderRows = useMemo(() => {
    const map = buildFolderChildrenMap(folders);
    const excluded = folder ? collectFolderSubtreeIds(folders, folder.id) : new Set<string>();
    const rows: { id: string; name: string; depth: number }[] = [];
    const seen = new Set<string>();
    const visit = (parent: string, depth: number) => {
      for (const f of sortFolders(map.get(parent) || [], 'manual')) {
        if (seen.has(f.id) || excluded.has(f.id)) continue;
        seen.add(f.id);
        rows.push({ id: f.id, name: f.name, depth });
        visit(f.id, depth + 1);
      }
    };
    visit('', 0);
    return rows;
  }, [folders, folder]);

  const pageTargets = useMemo(() => {
    if (!page) return [];
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return pages
      .filter((p) => !p.isTrashed && p.id !== page.id && (p.title || 'untitled').toLowerCase().includes(q) && canNestPage(pages, page.id, p.id))
      .slice(0, 12);
  }, [pages, page, query]);

  if (!page && !folder) return null;

  const q = query.trim().toLowerCase();
  const visibleFolders = q ? folderRows.filter((r) => r.name.toLowerCase().includes(q)) : folderRows;

  const currentFolder = page ? page.folderId || '' : folder?.parentId || '';

  /** Expand the destination (and its ancestors) in the sidebar so the moved item stays visible. */
  const revealFolder = (folderId: string) => {
    if (!folderId) return;
    const ids = [...getFolderAncestors(folders, folderId).map((f) => f.id), folderId];
    setPrefs((p) => ({ expandedFolders: Array.from(new Set([...p.expandedFolders, ...ids])) }));
  };
  const revealPage = (pageId: string) => {
    const chain = [...getPageAncestors(pages, pageId), pages.find((p) => p.id === pageId)].filter(Boolean) as typeof pages;
    const top = chain[0];
    if (top?.folderId) revealFolder(top.folderId);
    setPrefs((p) => ({ expandedPages: Array.from(new Set([...p.expandedPages, ...chain.map((c) => c.id)])) }));
  };

  const toFolder = (folderId: string, label: string) => {
    if (page) {
      movePageToFolder(page.id, folderId);
      revealFolder(folderId);
      toast.success(`Moved to ${label}`);
    } else if (folder) {
      if (folderId === SECRET_FOLDER_ID) return;
      if (!canMoveFolder(folders, folder.id, folderId)) {
        toast.error("A folder can't be moved inside itself.");
        return;
      }
      if (moveFolder(folder.id, folderId)) {
        revealFolder(folderId);
        toast.success(`Moved to ${label}`);
      }
    }
    onClose();
  };

  return (
    <Modal title={`Move “${name}”`} onClose={onClose}>
      <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={page ? 'Search folders or pages' : 'Search folders'} className={inputCls} />
      <div className="mt-3 space-y-0.5">
        {!q && (
          <Target
            icon={<Home className="w-4 h-4" />}
            label={page ? 'No folder (Pages)' : 'Top level'}
            current={currentFolder === '' && !(page && page.parentId)}
            onClick={() => toFolder('', page ? 'Pages' : 'top level')}
          />
        )}
        {visibleFolders.map((r) => (
          <Target
            key={r.id}
            depth={q ? 0 : r.depth}
            icon={<Folder className="w-4 h-4" />}
            label={r.name}
            current={currentFolder === r.id && !(page && page.parentId)}
            onClick={() => toFolder(r.id, r.name)}
          />
        ))}
        {page && secretUnlocked && !q && (
          <Target icon={<Lock className="w-4 h-4" />} label="Secret" current={currentFolder === SECRET_FOLDER_ID} onClick={() => toFolder(SECRET_FOLDER_ID, 'Secret')} />
        )}
        {page && pageTargets.length > 0 && (
          <>
            <div className="pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-stone-400">Inside a page</div>
            {pageTargets.map((p) => (
              <Target
                key={p.id}
                icon={<span className="w-4 text-center">{p.icon || <FileText className="w-4 h-4" />}</span>}
                label={p.title || 'Untitled'}
                current={page.parentId === p.id}
                onClick={() => {
                  if (nestPage(page.id, p.id)) {
                    revealPage(p.id);
                    toast.success(`Moved into ${p.title || 'Untitled'}`);
                  }
                  onClose();
                }}
              />
            ))}
          </>
        )}
        {page && !q && <p className="pt-3 text-xs text-stone-500">Tip: search to move this page inside another page.</p>}
        {q && visibleFolders.length === 0 && pageTargets.length === 0 && <p className="py-3 text-sm text-stone-500">No matches.</p>}
      </div>
    </Modal>
  );
};

const Target: React.FC<{ icon: React.ReactNode; label: string; depth?: number; current?: boolean; onClick: () => void }> = ({
  icon,
  label,
  depth = 0,
  current,
  onClick,
}) => (
  <button
    type="button"
    disabled={current}
    onClick={onClick}
    style={{ paddingLeft: 8 + depth * 16 }}
    className="w-full flex items-center gap-2 h-10 pr-2 rounded-lg text-sm text-left hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-50"
  >
    <span className="text-stone-500 shrink-0">{icon}</span>
    <span className="flex-1 truncate">{label}</span>
    {current ? <span className="text-[11px] text-stone-400">current</span> : <ChevronRight className="w-4 h-4 text-stone-300" />}
  </button>
);
