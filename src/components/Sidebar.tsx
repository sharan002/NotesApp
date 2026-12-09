import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  Cloud,
  CloudOff,
  Copy,
  Download,
  FilePlus2,
  FileUp,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Lock,
  LogIn,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  Star,
  StarOff,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { exportPage } from '../lib/exporters';
import { buildFolderChildrenMap, canMoveFolder, canNestPage, sortFolders, sortPages } from '../lib/folderTree';
import { exportFolderAsZip } from '../lib/folderZipIO';
import { setPrefs, toggleInList, usePrefs } from '../lib/prefs';
import { SECRET_FOLDER_ID } from '../lib/secretFolder';
import { PAGE_TEMPLATES } from '../lib/starterPages';
import { describeError, toast } from '../lib/toast';
import type { FolderDoc, PageDoc } from '../types/workspace';
import { ConfirmDialog } from './ConfirmDialog';
import { PromptDialog } from './Dialog';
import { MoveDialog, type MoveSubject } from './MoveDialog';
import { Popover } from './editor/Toolbar';
import { PWAInstallButton } from './PWAInstallButton';

type DropZone = 'before' | 'inside' | 'after';
type DragItem = { kind: 'page' | 'folder'; id: string };

type Row =
  | { kind: 'folder'; folder: FolderDoc; depth: number; hasChildren: boolean; expanded: boolean; count: number }
  | { kind: 'page'; page: PageDoc; depth: number; hasChildren: boolean; expanded: boolean };

interface SidebarProps {
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  isCollapsedDesktop: boolean;
  onCollapseDesktop: () => void;
  onOpenSearch: () => void;
  onOpenImport: (folderId: string) => void;
  onOpenReminders: () => void;
  onOpenSettings: () => void;
  onOpenTrash: () => void;
  onImportFiles: (files: File[], folderId: string) => void;
}

const DRAG_MIME = 'application/x-folio-item';

export const Sidebar: React.FC<SidebarProps> = (props) => {
  const ws = useWorkspace();
  const {
    user,
    pages,
    folders,
    activePageId,
    syncStatus,
    isOnline,
    reminders,
    secretUnlocked,
    signInWithGoogle,
    signOutUser,
    setActivePageId,
    createPage,
    createFromTemplate,
    openTodayJournal,
    createFolder,
    renameFolder,
    moveFolder,
    setFolderOrder,
    deleteFolder,
    movePageToFolder,
    nestPage,
    renamePage,
    duplicatePage,
    updatePageMeta,
    trashPage,
    unlockSecret,
    lockSecret,
  } = ws;
  const prefs = usePrefs();
  const sortMode = prefs.sortMode;

  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<null | { kind: 'page' | 'folder'; id: string; anchor: HTMLElement }>(null);
  const [moveSubject, setMoveSubject] = useState<MoveSubject | null>(null);
  const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
  const [confirmFolder, setConfirmFolder] = useState<FolderDoc | null>(null);
  const [templatesAnchor, setTemplatesAnchor] = useState<HTMLElement | null>(null);
  const [dropTarget, setDropTarget] = useState<null | { key: string; zone: DropZone }>(null);
  const [secretPrompt, setSecretPrompt] = useState(false);
  const [fileDropActive, setFileDropActive] = useState(false);
  const dragRef = useRef<DragItem | null>(null);

  // ---------------------------------------------------------------------------
  // Tree model
  // ---------------------------------------------------------------------------
  const model = useMemo(() => {
    const live = pages.filter((p) => !p.isTrashed);
    const byId = new Map(live.map((p) => [p.id, p]));
    const folderIds = new Set(folders.map((f) => f.id));
    const effFolder = (p: PageDoc) => {
      const f = p.folderId || '';
      return f === SECRET_FOLDER_ID || folderIds.has(f) ? f : '';
    };
    const children = new Map<string, PageDoc[]>();
    const rootsByFolder = new Map<string, PageDoc[]>();
    for (const p of live) {
      const parent = p.parentId ? byId.get(p.parentId) : undefined;
      if (parent && parent.id !== p.id && effFolder(parent) === effFolder(p)) {
        const list = children.get(parent.id) || [];
        list.push(p);
        children.set(parent.id, list);
      } else {
        const key = effFolder(p);
        const list = rootsByFolder.get(key) || [];
        list.push(p);
        rootsByFolder.set(key, list);
      }
    }
    const folderChildren = buildFolderChildrenMap(folders);
    // Count pages per folder subtree (for the badge).
    const direct = new Map<string, number>();
    for (const p of live) direct.set(effFolder(p), (direct.get(effFolder(p)) || 0) + 1);
    return { live, byId, effFolder, children, rootsByFolder, folderChildren, direct };
  }, [pages, folders]);

  const expandedFolders = useMemo(() => new Set(prefs.expandedFolders), [prefs.expandedFolders]);
  const expandedPages = useMemo(() => new Set(prefs.expandedPages), [prefs.expandedPages]);

  const pushPageRows = useCallback(
    (rows: Row[], list: PageDoc[], depth: number, guard: Set<string>) => {
      for (const p of sortPages(list, sortMode)) {
        if (guard.has(p.id)) continue;
        guard.add(p.id);
        const kids = model.children.get(p.id) || [];
        const expanded = expandedPages.has(p.id);
        rows.push({ kind: 'page', page: p, depth, hasChildren: kids.length > 0, expanded });
        if (expanded && kids.length) pushPageRows(rows, kids, depth + 1, guard);
      }
    },
    [model, sortMode, expandedPages]
  );

  const folderRows = useMemo(() => {
    const rows: Row[] = [];
    const guard = new Set<string>();
    const visit = (parentId: string, depth: number) => {
      for (const f of sortFolders(model.folderChildren.get(parentId) || [], sortMode)) {
        if (guard.has(f.id)) continue;
        guard.add(f.id);
        const subFolders = model.folderChildren.get(f.id) || [];
        const rootPages = model.rootsByFolder.get(f.id) || [];
        const expanded = expandedFolders.has(f.id);
        rows.push({
          kind: 'folder',
          folder: f,
          depth,
          hasChildren: subFolders.length + rootPages.length > 0,
          expanded,
          count: model.direct.get(f.id) || 0,
        });
        if (expanded) {
          visit(f.id, depth + 1);
          pushPageRows(rows, rootPages, depth + 1, new Set());
        }
      }
    };
    visit('', 0);
    return rows;
  }, [model, sortMode, expandedFolders, pushPageRows]);

  const rootPageRows = useMemo(() => {
    const rows: Row[] = [];
    pushPageRows(rows, model.rootsByFolder.get('') || [], 0, new Set());
    return rows;
  }, [model, pushPageRows]);

  const secretRows = useMemo(() => {
    const rows: Row[] = [];
    if (secretUnlocked) pushPageRows(rows, model.rootsByFolder.get(SECRET_FOLDER_ID) || [], 1, new Set());
    return rows;
  }, [model, pushPageRows, secretUnlocked]);

  const favorites = useMemo(
    () => sortPages(model.live.filter((p) => p.isFavorite), 'manual'),
    [model.live]
  );
  const upcomingReminders = reminders.filter((r) => !r.reminderFired).length;

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------
  const openPage = useCallback(
    (id: string) => {
      setActivePageId(id);
      props.onCloseMobile();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setActivePageId, props.onCloseMobile]
  );

  const toggleFolder = useCallback((id: string, on?: boolean) => {
    setPrefs((p) => ({ expandedFolders: toggleInList(p.expandedFolders, id, on) }));
  }, []);
  const togglePage = useCallback((id: string, on?: boolean) => {
    setPrefs((p) => ({ expandedPages: toggleInList(p.expandedPages, id, on) }));
  }, []);

  const newPageIn = useCallback(
    (folderId: string, parentId?: string) => {
      if (folderId && folderId !== SECRET_FOLDER_ID) toggleFolder(folderId, true);
      if (parentId) togglePage(parentId, true);
      createPage({ folderId, parentId });
      props.onCloseMobile();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [createPage, toggleFolder, togglePage, props.onCloseMobile]
  );

  /** Put `pageId` next to `target` (same folder & parent), before or after it. */
  const placePageNear = useCallback(
    (pageId: string, target: PageDoc, zone: 'before' | 'after') => {
      const page = model.byId.get(pageId);
      if (!page || page.id === target.id) return;
      const targetParent = target.parentId && model.byId.get(target.parentId) ? target.parentId : '';
      const targetFolder = model.effFolder(target);
      if (targetParent) {
        if (page.parentId !== targetParent && !nestPage(pageId, targetParent)) return;
      } else if (model.effFolder(page) !== targetFolder || page.parentId) {
        movePageToFolder(pageId, targetFolder);
      }
      if (sortMode !== 'manual') return;
      const siblings = sortPages(
        (targetParent ? model.children.get(targetParent) : model.rootsByFolder.get(targetFolder))?.filter((p) => p.id !== pageId) || [],
        'manual'
      );
      const idx = siblings.findIndex((p) => p.id === target.id);
      if (idx < 0) return;
      const neighbor = zone === 'before' ? siblings[idx - 1] : siblings[idx + 1];
      const order =
        neighbor === undefined
          ? target.order + (zone === 'before' ? -1 : 1)
          : (target.order + neighbor.order) / 2;
      updatePageMeta(pageId, { order });
    },
    [model, nestPage, movePageToFolder, updatePageMeta, sortMode]
  );

  const placeFolderNear = useCallback(
    (folderId: string, target: FolderDoc, zone: 'before' | 'after') => {
      if (folderId === target.id) return;
      const parent = target.parentId && folders.some((f) => f.id === target.parentId) ? target.parentId : '';
      if (!canMoveFolder(folders, folderId, parent)) {
        toast.error("A folder can't be moved inside itself.");
        return;
      }
      if (!moveFolder(folderId, parent)) return;
      if (sortMode !== 'manual') return;
      const siblings = sortFolders((model.folderChildren.get(parent) || []).filter((f) => f.id !== folderId), 'manual');
      const idx = siblings.findIndex((f) => f.id === target.id);
      if (idx < 0) return;
      const neighbor = zone === 'before' ? siblings[idx - 1] : siblings[idx + 1];
      const order = neighbor === undefined ? target.order + (zone === 'before' ? -1 : 1) : (target.order + neighbor.order) / 2;
      setFolderOrder(folderId, order);
    },
    [folders, model, moveFolder, setFolderOrder, sortMode]
  );

  const handleDrop = useCallback(
    (item: DragItem, target: { kind: 'page' | 'folder' | 'root-pages' | 'root-folders' | 'secret'; id: string }, zone: DropZone) => {
      if (item.kind === 'page') {
        if (target.kind === 'folder') {
          movePageToFolder(item.id, target.id);
          toggleFolder(target.id, true);
        } else if (target.kind === 'root-pages' || target.kind === 'root-folders') {
          movePageToFolder(item.id, '');
        } else if (target.kind === 'secret') {
          movePageToFolder(item.id, SECRET_FOLDER_ID);
        } else if (target.kind === 'page') {
          const tp = model.byId.get(target.id);
          if (!tp) return;
          if (zone === 'inside') {
            if (!canNestPage(pages, item.id, target.id)) {
              toast.error("A page can't be moved inside itself.");
              return;
            }
            if (nestPage(item.id, target.id)) togglePage(target.id, true);
          } else placePageNear(item.id, tp, zone);
        }
      } else {
        if (target.kind === 'folder') {
          const tf = folders.find((f) => f.id === target.id);
          if (!tf) return;
          if (zone === 'inside') {
            if (moveFolder(item.id, target.id)) toggleFolder(target.id, true);
          } else placeFolderNear(item.id, tf, zone);
        } else if (target.kind === 'root-folders' || target.kind === 'root-pages') {
          moveFolder(item.id, '');
        } else if (target.kind === 'page') {
          // Dropping a folder onto a page: move the folder next to the page's folder.
          const tp = model.byId.get(target.id);
          const pf = tp ? model.effFolder(tp) : '';
          if (pf && pf !== SECRET_FOLDER_ID && pf !== item.id) moveFolder(item.id, pf);
        }
      }
    },
    [folders, model, pages, moveFolder, movePageToFolder, nestPage, placeFolderNear, placePageNear, toggleFolder, togglePage]
  );

  // Drag handlers shared by all rows (kept stable for memoised rows).
  const dnd = useMemo(
    () => ({
      start(e: React.DragEvent, item: DragItem) {
        dragRef.current = item;
        e.dataTransfer.effectAllowed = 'move';
        try {
          e.dataTransfer.setData(DRAG_MIME, JSON.stringify(item));
          e.dataTransfer.setData('text/plain', item.id);
        } catch {
          // some browsers restrict custom types; dragRef is the source of truth
        }
      },
      end() {
        dragRef.current = null;
        setDropTarget(null);
      },
    }),
    []
  );

  const rowDragOver = useCallback((e: React.DragEvent, key: string, kind: 'page' | 'folder') => {
    const item = dragRef.current;
    if (!item) return;
    if (item.kind === 'folder' && kind === 'page') return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - rect.top) / rect.height;
    let zone: DropZone = 'inside';
    if (!(item.kind === 'page' && kind === 'folder')) zone = y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside';
    setDropTarget((cur) => (cur && cur.key === key && cur.zone === zone ? cur : { key, zone }));
  }, []);

  const rowDrop = useCallback(
    (e: React.DragEvent, target: { kind: 'page' | 'folder'; id: string }) => {
      const item = dragRef.current;
      const zone = dropTarget?.zone || 'inside';
      setDropTarget(null);
      dragRef.current = null;
      if (!item) return;
      e.preventDefault();
      e.stopPropagation();
      if (item.id === target.id) return;
      handleDrop(item, target, zone);
    },
    [dropTarget, handleDrop]
  );

  const sectionDropProps = (kind: 'root-pages' | 'root-folders' | 'secret', key: string) => ({
    onDragOver: (e: React.DragEvent) => {
      const item = dragRef.current;
      if (!item) return;
      if (kind === 'secret' && item.kind !== 'page') return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDropTarget((cur) => (cur?.key === key ? cur : { key, zone: 'inside' }));
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget((cur) => (cur?.key === key ? null : cur));
    },
    onDrop: (e: React.DragEvent) => {
      const item = dragRef.current;
      setDropTarget(null);
      dragRef.current = null;
      if (!item) return;
      e.preventDefault();
      handleDrop(item, { kind, id: '' }, 'inside');
    },
  });

  // ---------------------------------------------------------------------------
  // Row rendering
  // ---------------------------------------------------------------------------
  const rowHandlers = useRef({
    openPage,
    toggleFolder,
    togglePage,
    newPageIn,
    setMenu,
    setRenaming,
    renamePage,
    renameFolder,
    rowDragOver,
    rowDrop,
    dnd,
    setDropTarget,
  });
  rowHandlers.current = {
    openPage,
    toggleFolder,
    togglePage,
    newPageIn,
    setMenu,
    setRenaming,
    renamePage,
    renameFolder,
    rowDragOver,
    rowDrop,
    dnd,
    setDropTarget,
  };

  const renderRows = (rows: Row[]) =>
    rows.map((row) => {
      const key = row.kind === 'folder' ? `f:${row.folder.id}` : `p:${row.page.id}`;
      return (
        <TreeRow
          key={key}
          row={row}
          rowKey={key}
          active={row.kind === 'page' && row.page.id === activePageId}
          renaming={renaming === (row.kind === 'folder' ? row.folder.id : row.page.id)}
          drop={dropTarget?.key === key ? dropTarget.zone : null}
          handlers={rowHandlers}
        />
      );
    });

  // ---------------------------------------------------------------------------
  // Menus
  // ---------------------------------------------------------------------------
  const menuPage = menu?.kind === 'page' ? model.byId.get(menu.id) : undefined;
  const menuFolder = menu?.kind === 'folder' ? folders.find((f) => f.id === menu.id) : undefined;
  const closeMenu = () => setMenu(null);

  const syncLabel = !user
    ? 'Saved on this device'
    : !isOnline
    ? 'Offline · changes saved on device'
    : syncStatus === 'syncing'
    ? 'Syncing…'
    : syncStatus === 'error'
    ? 'Sync problem — retrying'
    : syncStatus === 'offline-pending'
    ? 'Waiting to sync'
    : 'All changes synced';

  const content = (
    <div
      className="flex flex-col h-full"
      onDragOver={(e) => {
        if (!dragRef.current && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setFileDropActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setFileDropActive(false);
      }}
      onDrop={(e) => {
        if (dragRef.current) return;
        const files = Array.from(e.dataTransfer.files || []);
        setFileDropActive(false);
        if (files.length) {
          e.preventDefault();
          props.onImportFiles(files, '');
        }
      }}
    >
      {/* Account header */}
      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {user?.photoURL ? (
            <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className="w-7 h-7 rounded-full shrink-0" />
          ) : (
            <span className="w-7 h-7 rounded-full bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-bold flex items-center justify-center shrink-0">
              F
            </span>
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate">{user?.displayName || 'Folio'}</div>
            <div className="text-[11px] text-stone-500 truncate flex items-center gap-1">
              {user && isOnline ? <Cloud className="w-3 h-3" /> : <CloudOff className="w-3 h-3" />}
              {syncLabel}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={props.onCloseMobile}
          aria-label="Close sidebar"
          className="lg:hidden p-2 rounded-lg hover:bg-stone-200/70 dark:hover:bg-stone-800"
        >
          <X className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={props.onCollapseDesktop}
          aria-label="Collapse sidebar"
          title="Collapse sidebar (Ctrl+\)"
          className="hidden lg:inline-flex p-1.5 rounded-lg hover:bg-stone-200/70 dark:hover:bg-stone-800"
        >
          <ChevronsLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Quick actions */}
      <div className="px-2 space-y-0.5">
        <NavBtn icon={<Search className="w-4 h-4" />} label="Search" hint="Ctrl K" onClick={() => { props.onOpenSearch(); props.onCloseMobile(); }} />
        <NavBtn icon={<CalendarDays className="w-4 h-4" />} label="Today's journal" onClick={() => { openTodayJournal(); props.onCloseMobile(); }} />
        <NavBtn
          icon={<BellRing className="w-4 h-4" />}
          label="Reminders"
          badge={upcomingReminders || undefined}
          onClick={() => { props.onOpenReminders(); props.onCloseMobile(); }}
        />
        <NavBtn icon={<FileUp className="w-4 h-4" />} label="Import" onClick={() => { props.onOpenImport(''); props.onCloseMobile(); }} />
        <NavBtn icon={<Settings className="w-4 h-4" />} label="Settings & backup" onClick={() => { props.onOpenSettings(); props.onCloseMobile(); }} />
      </div>

      <div className="px-2 pt-2 flex gap-1">
        <button
          type="button"
          onClick={() => newPageIn('')}
          className="flex-1 h-9 inline-flex items-center justify-center gap-2 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-sm font-medium hover:opacity-90"
        >
          <FilePlus2 className="w-4 h-4" /> New page
        </button>
        <button
          type="button"
          aria-label="New page from template"
          title="New page from template"
          onClick={(e) => setTemplatesAnchor(templatesAnchor ? null : e.currentTarget)}
          className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
      </div>

      {/* Tree */}
      <div className={`flex-1 overflow-y-auto overscroll-contain px-2 pt-3 pb-4 ${fileDropActive ? 'ring-2 ring-inset ring-blue-500 rounded-lg' : ''}`}>
        {favorites.length > 0 && (
          <Section title="Favorites">
            {favorites.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => openPage(p.id)}
                className={`w-full flex items-center gap-2 h-8 px-2 rounded-md text-sm text-left ${
                  p.id === activePageId ? 'bg-stone-200/80 dark:bg-stone-800 font-medium' : 'hover:bg-stone-200/50 dark:hover:bg-stone-800/60'
                }`}
              >
                <span className="w-4 text-center shrink-0">{p.icon || '📄'}</span>
                <span className="truncate">{p.title || 'Untitled'}</span>
              </button>
            ))}
          </Section>
        )}

        <Section
          title="Folders"
          dropActive={dropTarget?.key === 'root-folders'}
          dropProps={sectionDropProps('root-folders', 'root-folders')}
          action={
            <button
              type="button"
              aria-label="New folder"
              title="New folder"
              onClick={() => setNewFolderParent('')}
              className="p-1 rounded hover:bg-stone-200 dark:hover:bg-stone-700"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          }
        >
          {folderRows.length === 0 ? (
            <button type="button" onClick={() => setNewFolderParent('')} className="w-full text-left px-2 py-1.5 text-xs text-stone-400 hover:text-stone-600">
              + Create a folder
            </button>
          ) : (
            renderRows(folderRows)
          )}
        </Section>

        <Section
          title="Pages"
          dropActive={dropTarget?.key === 'root-pages'}
          dropProps={sectionDropProps('root-pages', 'root-pages')}
          action={
            <button type="button" aria-label="New page" title="New page" onClick={() => newPageIn('')} className="p-1 rounded hover:bg-stone-200 dark:hover:bg-stone-700">
              <Plus className="w-3.5 h-3.5" />
            </button>
          }
        >
          {rootPageRows.length === 0 ? <div className="px-2 py-1.5 text-xs text-stone-400">No loose pages</div> : renderRows(rootPageRows)}
        </Section>

        {/* Secret folder */}
        <div className="mt-3" {...(secretUnlocked ? sectionDropProps('secret', 'secret') : {})}>
          <div
            className={`flex items-center gap-1 h-8 px-2 rounded-md text-sm ${dropTarget?.key === 'secret' ? 'bg-blue-500/15 ring-1 ring-blue-500' : 'hover:bg-stone-200/50 dark:hover:bg-stone-800/60'}`}
          >
            <button
              type="button"
              className="flex-1 flex items-center gap-2 text-left min-w-0"
              onClick={() => (secretUnlocked ? toggleFolder(SECRET_FOLDER_ID) : setSecretPrompt(true))}
            >
              {secretUnlocked ? <Unlock className="w-3.5 h-3.5 text-stone-400" /> : <Lock className="w-3.5 h-3.5 text-stone-400" />}
              <span className="truncate">Secret</span>
            </button>
            {secretUnlocked && (
              <>
                <button type="button" title="New secret page" aria-label="New secret page" onClick={() => newPageIn(SECRET_FOLDER_ID)} className="p-1 rounded hover:bg-stone-200 dark:hover:bg-stone-700">
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button type="button" title="Lock" aria-label="Lock secret folder" onClick={lockSecret} className="p-1 rounded hover:bg-stone-200 dark:hover:bg-stone-700">
                  <Lock className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
          {secretUnlocked && expandedFolders.has(SECRET_FOLDER_ID) && (
            secretRows.length ? renderRows(secretRows) : <div className="pl-8 py-1 text-xs text-stone-400">Empty — drag pages here</div>
          )}
        </div>

        <button
          type="button"
          onClick={() => { props.onOpenTrash(); props.onCloseMobile(); }}
          className="mt-2 w-full flex items-center gap-2 h-8 px-2 rounded-md text-sm text-stone-600 dark:text-stone-300 hover:bg-stone-200/50 dark:hover:bg-stone-800/60"
        >
          <Trash2 className="w-4 h-4" /> Trash
          {pages.some((p) => p.isTrashed) && <span className="ml-auto text-[11px] text-stone-400">{pages.filter((p) => p.isTrashed).length}</span>}
        </button>
      </div>

      {/* Footer */}
      <div className="border-t border-stone-200/80 dark:border-stone-800 p-2 space-y-2 pb-safe">
        <PWAInstallButton />
        {user ? (
          <button type="button" onClick={() => void signOutUser()} className="w-full flex items-center gap-2 h-9 px-2 rounded-md text-sm text-stone-600 dark:text-stone-300 hover:bg-stone-200/50 dark:hover:bg-stone-800/60">
            <LogOut className="w-4 h-4" /> Sign out
          </button>
        ) : (
          <button type="button" onClick={() => void signInWithGoogle()} className="w-full flex items-center gap-2 h-9 px-2 rounded-md text-sm font-medium hover:bg-stone-200/50 dark:hover:bg-stone-800/60">
            <LogIn className="w-4 h-4" /> Sign in to sync
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop */}
      {!props.isCollapsedDesktop && (
        <aside className="hidden lg:flex w-72 shrink-0 h-full flex-col border-r border-stone-200/80 dark:border-stone-800 bg-stone-50 dark:bg-[#202020] select-none">
          {content}
        </aside>
      )}
      {/* Mobile drawer */}
      {props.isOpenMobile && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/40" onClick={props.onCloseMobile} />
          <aside className="relative w-[86vw] max-w-sm h-full bg-stone-50 dark:bg-[#202020] shadow-2xl select-none pt-[env(safe-area-inset-top)]">
            {content}
          </aside>
        </div>
      )}

      {templatesAnchor && (
        <Popover anchor={templatesAnchor} onClose={() => setTemplatesAnchor(null)} width={250}>
          {PAGE_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                createFromTemplate(t.id);
                setTemplatesAnchor(null);
                props.onCloseMobile();
              }}
              className="w-full flex items-start gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              <span className="text-lg leading-6">{t.icon}</span>
              <span className="min-w-0">
                <span className="block text-sm">{t.label}</span>
                <span className="block text-[11px] text-stone-500 truncate">{t.description}</span>
              </span>
            </button>
          ))}
        </Popover>
      )}

      {menu && menuPage && (
        <Popover anchor={menu.anchor} onClose={closeMenu} width={220}>
          <MenuItem icon={<Plus className="w-4 h-4" />} onClick={() => { closeMenu(); newPageIn(model.effFolder(menuPage), menuPage.id); }}>
            Add sub-page
          </MenuItem>
          <MenuItem icon={<Pencil className="w-4 h-4" />} onClick={() => { closeMenu(); setRenaming(menuPage.id); }}>
            Rename
          </MenuItem>
          <MenuItem
            icon={menuPage.isFavorite ? <StarOff className="w-4 h-4" /> : <Star className="w-4 h-4" />}
            onClick={() => { closeMenu(); updatePageMeta(menuPage.id, { isFavorite: !menuPage.isFavorite }); }}
          >
            {menuPage.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          </MenuItem>
          <MenuItem icon={<Copy className="w-4 h-4" />} onClick={() => { closeMenu(); duplicatePage(menuPage.id); }}>
            Duplicate
          </MenuItem>
          <MenuItem icon={<FolderInput className="w-4 h-4" />} onClick={() => { closeMenu(); setMoveSubject({ kind: 'page', id: menuPage.id }); }}>
            Move to…
          </MenuItem>
          <MenuItem
            icon={<Download className="w-4 h-4" />}
            onClick={() => {
              closeMenu();
              exportPage(menuPage, 'md', user?.uid ?? null).catch((err) => toast.error(describeError(err)));
            }}
          >
            Export as Markdown
          </MenuItem>
          <div className="my-1 h-px bg-stone-100 dark:bg-stone-800" />
          <MenuItem danger icon={<Trash2 className="w-4 h-4" />} onClick={() => { closeMenu(); trashPage(menuPage.id); }}>
            Move to Trash
          </MenuItem>
        </Popover>
      )}

      {menu && menuFolder && (
        <Popover anchor={menu.anchor} onClose={closeMenu} width={220}>
          <MenuItem icon={<FilePlus2 className="w-4 h-4" />} onClick={() => { closeMenu(); newPageIn(menuFolder.id); }}>
            New page here
          </MenuItem>
          <MenuItem icon={<FolderPlus className="w-4 h-4" />} onClick={() => { closeMenu(); setNewFolderParent(menuFolder.id); }}>
            New folder inside
          </MenuItem>
          <MenuItem icon={<Pencil className="w-4 h-4" />} onClick={() => { closeMenu(); setRenaming(menuFolder.id); }}>
            Rename
          </MenuItem>
          <MenuItem icon={<FolderInput className="w-4 h-4" />} onClick={() => { closeMenu(); setMoveSubject({ kind: 'folder', id: menuFolder.id }); }}>
            Move to…
          </MenuItem>
          <MenuItem icon={<FileUp className="w-4 h-4" />} onClick={() => { closeMenu(); props.onOpenImport(menuFolder.id); }}>
            Import into folder
          </MenuItem>
          <MenuItem
            icon={<Download className="w-4 h-4" />}
            onClick={() => {
              closeMenu();
              exportFolderAsZip(menuFolder.name, pages.filter((p) => !p.isTrashed), folders, menuFolder.id).catch((err) =>
                toast.error(describeError(err))
              );
            }}
          >
            Export folder (.zip)
          </MenuItem>
          <div className="my-1 h-px bg-stone-100 dark:bg-stone-800" />
          <MenuItem danger icon={<Trash2 className="w-4 h-4" />} onClick={() => { closeMenu(); setConfirmFolder(menuFolder); }}>
            Delete folder
          </MenuItem>
        </Popover>
      )}

      {moveSubject && <MoveDialog subject={moveSubject} onClose={() => setMoveSubject(null)} />}

      {newFolderParent !== null && (
        <PromptDialog
          title={newFolderParent ? 'New folder inside' : 'New folder'}
          label="Folder name"
          placeholder="e.g. Work"
          confirmLabel="Create"
          onClose={() => setNewFolderParent(null)}
          onSubmit={(name) => {
            createFolder(name.trim(), newFolderParent || undefined);
            if (newFolderParent) toggleFolder(newFolderParent, true);
            setNewFolderParent(null);
          }}
        />
      )}

      {confirmFolder && (
        <ConfirmDialog
          title={`Delete “${confirmFolder.name}”?`}
          message="Only the folder is removed. Its pages and sub-folders move up one level — no notes are deleted."
          confirmLabel="Delete folder"
          onCancel={() => setConfirmFolder(null)}
          onConfirm={() => {
            deleteFolder(confirmFolder.id);
            setConfirmFolder(null);
          }}
        />
      )}

      {secretPrompt && (
        <SecretPrompt
          onClose={() => setSecretPrompt(false)}
          onSubmit={(pw) => {
            if (unlockSecret(pw)) {
              setSecretPrompt(false);
              toggleFolder(SECRET_FOLDER_ID, true);
              return true;
            }
            return false;
          }}
        />
      )}
    </>
  );
};

// -----------------------------------------------------------------------------

type RowHandlers = React.MutableRefObject<{
  openPage: (id: string) => void;
  toggleFolder: (id: string, on?: boolean) => void;
  togglePage: (id: string, on?: boolean) => void;
  newPageIn: (folderId: string, parentId?: string) => void;
  setMenu: (m: { kind: 'page' | 'folder'; id: string; anchor: HTMLElement } | null) => void;
  setRenaming: (id: string | null) => void;
  renamePage: (id: string, title: string) => void;
  renameFolder: (id: string, name: string) => void;
  rowDragOver: (e: React.DragEvent, key: string, kind: 'page' | 'folder') => void;
  rowDrop: (e: React.DragEvent, target: { kind: 'page' | 'folder'; id: string }) => void;
  dnd: { start: (e: React.DragEvent, item: DragItem) => void; end: () => void };
  setDropTarget: React.Dispatch<React.SetStateAction<null | { key: string; zone: DropZone }>>;
}>;

const TreeRow = memo(function TreeRow({
  row,
  rowKey,
  active,
  renaming,
  drop,
  handlers,
}: {
  row: Row;
  rowKey: string;
  active: boolean;
  renaming: boolean;
  drop: DropZone | null;
  handlers: RowHandlers;
}) {
  const isFolder = row.kind === 'folder';
  const id = isFolder ? row.folder.id : row.page.id;
  const label = isFolder ? row.folder.name : row.page.title || 'Untitled';
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  const openMenu = (anchor: HTMLElement) => handlers.current.setMenu({ kind: row.kind, id, anchor });

  return (
    <div
      draggable={!renaming}
      onDragStart={(e) => handlers.current.dnd.start(e, { kind: row.kind, id })}
      onDragEnd={() => handlers.current.dnd.end()}
      onDragOver={(e) => handlers.current.rowDragOver(e, rowKey, row.kind)}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) handlers.current.setDropTarget((cur) => (cur?.key === rowKey ? null : cur));
      }}
      onDrop={(e) => handlers.current.rowDrop(e, { kind: row.kind, id })}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(menuBtnRef.current || (e.currentTarget as HTMLElement));
      }}
      className={`group relative flex items-center h-8 rounded-md text-sm cursor-pointer ${
        active ? 'bg-stone-200/80 dark:bg-stone-800 font-medium' : 'hover:bg-stone-200/50 dark:hover:bg-stone-800/60'
      } ${drop === 'inside' ? 'bg-blue-500/15 ring-1 ring-blue-500' : ''}`}
      style={{ paddingLeft: 4 + row.depth * 14 }}
      onClick={() => {
        if (renaming) return;
        if (isFolder) handlers.current.toggleFolder(id);
        else handlers.current.openPage(id);
      }}
    >
      {drop === 'before' && <span className="absolute left-2 right-2 -top-px h-0.5 bg-blue-500 rounded" />}
      {drop === 'after' && <span className="absolute left-2 right-2 -bottom-px h-0.5 bg-blue-500 rounded" />}
      <button
        type="button"
        aria-label={row.expanded ? 'Collapse' : 'Expand'}
        onClick={(e) => {
          e.stopPropagation();
          if (isFolder) handlers.current.toggleFolder(id);
          else handlers.current.togglePage(id);
        }}
        className={`w-5 h-6 shrink-0 flex items-center justify-center rounded text-stone-400 hover:bg-stone-300/60 dark:hover:bg-stone-700 ${
          row.hasChildren || isFolder ? '' : 'invisible'
        }`}
      >
        {row.expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      </button>
      <span className="w-5 shrink-0 text-center text-[15px] leading-none">
        {isFolder ? (
          row.expanded ? <FolderOpen className="w-4 h-4 inline text-stone-500" /> : <Folder className="w-4 h-4 inline text-stone-500" />
        ) : (
          row.page.icon || '📄'
        )}
      </span>
      {renaming ? (
        <RenameInput
          initial={isFolder ? row.folder.name : row.page.title}
          onDone={(value) => {
            const hs = handlers.current;
            hs.setRenaming(null);
            if (value === null) return;
            if (isFolder) {
              if (value.trim()) hs.renameFolder(id, value.trim());
            } else hs.renamePage(id, value);
          }}
        />
      ) : (
        <span className="flex-1 min-w-0 truncate pl-1.5">{label}</span>
      )}
      {isFolder && !renaming && row.count > 0 && (
        <span className="text-[11px] text-stone-400 pr-1 group-hover:hidden">{row.count}</span>
      )}
      {!renaming && (
        <span className="flex items-center pr-1 lg:opacity-0 lg:group-hover:opacity-100 focus-within:opacity-100">
          <button
            ref={menuBtnRef}
            type="button"
            aria-label={`Options for ${label}`}
            onClick={(e) => {
              e.stopPropagation();
              openMenu(e.currentTarget);
            }}
            className="p-1 rounded text-stone-500 hover:bg-stone-300/60 dark:hover:bg-stone-700"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label={isFolder ? `New page in ${label}` : `New sub-page in ${label}`}
            onClick={(e) => {
              e.stopPropagation();
              if (isFolder) handlers.current.newPageIn(id);
              else handlers.current.newPageIn('', id);
            }}
            className="p-1 rounded text-stone-500 hover:bg-stone-300/60 dark:hover:bg-stone-700"
          >
            <Plus className="w-4 h-4" />
          </button>
        </span>
      )}
    </div>
  );
});

const RenameInput: React.FC<{ initial: string; onDone: (value: string | null) => void }> = ({ initial, onDone }) => {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      autoFocus
      value={value}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(value);
        if (e.key === 'Escape') finish(null);
      }}
      className="flex-1 min-w-0 h-6 mx-1 px-1.5 rounded bg-white dark:bg-stone-900 border border-blue-500 text-sm outline-none"
    />
  );
};

const Section: React.FC<{
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  dropActive?: boolean;
  dropProps?: React.HTMLAttributes<HTMLDivElement>;
}> = ({ title, action, children, dropActive, dropProps }) => (
  <div className="mb-3">
    <div
      {...dropProps}
      className={`flex items-center justify-between h-7 px-2 rounded-md text-[11px] font-semibold uppercase tracking-wider text-stone-400 ${
        dropActive ? 'bg-blue-500/15 ring-1 ring-blue-500 text-blue-600' : ''
      }`}
      title={dropProps ? 'Drop here to move to the top level' : undefined}
    >
      <span>{title}</span>
      {action}
    </div>
    {children}
  </div>
);

const NavBtn: React.FC<{ icon: React.ReactNode; label: string; hint?: string; badge?: number; onClick: () => void }> = ({
  icon,
  label,
  hint,
  badge,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full flex items-center gap-2.5 h-8 px-2 rounded-md text-sm text-stone-700 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800/70"
  >
    <span className="text-stone-500">{icon}</span>
    <span className="flex-1 text-left truncate">{label}</span>
    {badge ? <span className="text-[11px] px-1.5 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">{badge}</span> : null}
    {hint && <span className="hidden lg:inline text-[11px] text-stone-400">{hint}</span>}
  </button>
);

const MenuItem: React.FC<{ icon: React.ReactNode; onClick: () => void; children: React.ReactNode; danger?: boolean }> = ({
  icon,
  onClick,
  children,
  danger,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-lg text-sm text-left ${
      danger ? 'text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40' : 'hover:bg-stone-100 dark:hover:bg-stone-800'
    }`}
  >
    {icon}
    {children}
  </button>
);

const SecretPrompt: React.FC<{ onClose: () => void; onSubmit: (pw: string) => boolean }> = ({ onClose, onSubmit }) => {
  const [error, setError] = useState(false);
  return (
    <PromptDialog
      title="Unlock Secret folder"
      label="Password"
      type="password"
      confirmLabel="Unlock"
      onClose={onClose}
      onSubmit={(pw) => setError(!onSubmit(pw))}
      extra={error ? <p className="mt-2 text-xs text-red-600">Wrong password.</p> : null}
    />
  );
};

