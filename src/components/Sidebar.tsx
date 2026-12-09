import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchiveRestore,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  Copy,
  FilePlus2,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  LogIn,
  Lock,
  LogOut,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import { useWorkspace } from '../context/WorkspaceContext';
import { SECRET_FOLDER_ID } from '../lib/secretFolder';
import { exportFolderAsZip } from '../lib/folderZipIO';
import { type FolderDoc, type PageDoc } from '../types/workspace';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  isCollapsedDesktop: boolean;
  onCollapseDesktop: () => void;
  onOpenSearch: () => void;
  onOpenImport: (folderId?: string) => void;
  onOpenReminders: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpenMobile,
  onCloseMobile,
  isCollapsedDesktop,
  onCollapseDesktop,
  onOpenSearch,
  onOpenImport,
  onOpenReminders,
}) => {
  const {
    user,
    isCloudMode,
    syncStatus,
    pages,
    folders,
    reminders,
    activePageId,
    setActivePageId,
    createPage,
    renamePage,
    duplicatePage,
    updatePageMeta,
    trashPage,
    restorePage,
    deletePagePermanently,
    createFolder,
    renameFolder,
    deleteFolder,
    movePageToFolder,
    signInWithGoogle,
    signOutUser,
    authError,
    secretUnlocked,
    unlockSecret,
    lockSecret,
  } = useWorkspace();

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(() => new Set());

  const [menuPageId, setMenuPageId] = useState<string | null>(null);
  const [moveSubmenuPageId, setMoveSubmenuPageId] = useState<string | null>(null);
  const [renamingPageId, setRenamingPageId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderDraft, setNewFolderDraft] = useState('');
  const [menuFolderId, setMenuFolderId] = useState<string | null>(null);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderDraft, setRenameFolderDraft] = useState('');

  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  const [secretOpen, setSecretOpen] = useState(false);
  const [secretPrompt, setSecretPrompt] = useState(false);
  const [secretDraft, setSecretDraft] = useState('');
  const [secretError, setSecretError] = useState(false);

  const [showTrash, setShowTrash] = useState(false);
  const [trashSelectMode, setTrashSelectMode] = useState(false);
  const [selectedTrashIds, setSelectedTrashIds] = useState<Set<string>>(() => new Set());
  const [confirm, setConfirm] = useState<
    | { kind: 'trash'; pageId: string; title: string }
    | { kind: 'purge'; ids: string[]; title: string }
    | { kind: 'folder'; folderId: string; title: string }
    | null
  >(null);

  const renameInputRef = useRef<HTMLInputElement>(null);
  const renameFolderInputRef = useRef<HTMLInputElement>(null);
  const newFolderInputRef = useRef<HTMLInputElement>(null);

  // Close menus on outside click
  useEffect(() => {
    if (!menuPageId && !menuFolderId) return;
    const close = () => {
      setMenuPageId(null);
      setMoveSubmenuPageId(null);
      setMenuFolderId(null);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuPageId, menuFolderId]);

  useEffect(() => {
    if (renamingPageId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renamingPageId]);

  useEffect(() => {
    if (renamingFolderId && renameFolderInputRef.current) {
      renameFolderInputRef.current.focus();
      renameFolderInputRef.current.select();
    }
  }, [renamingFolderId]);

  useEffect(() => {
    if (creatingFolder && newFolderInputRef.current) {
      newFolderInputRef.current.focus();
    }
  }, [creatingFolder]);

  // Auto-expand ancestor chain and containing folder whenever activePageId changes
  useEffect(() => {
    if (!activePageId) return;
    const map = new Map(pages.map((p) => [p.id, p]));
    const active = map.get(activePageId);
    if (active?.folderId) {
      setExpandedFolderIds((prev) => {
        if (prev.has(active.folderId!)) return prev;
        return new Set(prev).add(active.folderId!);
      });
    }

    const ancestors: string[] = [];
    let curr = active;
    let guard = 0;
    while (curr?.parentId && guard < 20) {
      ancestors.push(curr.parentId);
      curr = map.get(curr.parentId);
      guard++;
    }
    if (ancestors.length > 0) {
      setExpandedIds((prev) => {
        const next = new Set(prev);
        let changed = false;
        for (const a of ancestors) {
          if (!next.has(a)) {
            next.add(a);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
  }, [activePageId, pages]);

  const activePages = useMemo(
    () => pages.filter((p) => !p.isTrashed).sort((a, b) => a.order - b.order),
    [pages]
  );

  const sortedFolders = useMemo(
    () => [...folders].sort((a, b) => a.order - b.order),
    [folders]
  );

  const trashedPages = useMemo(() => pages.filter((p) => p.isTrashed), [pages]);

  // Drop selections for pages that left the trash (restored/deleted elsewhere)
  useEffect(() => {
    setSelectedTrashIds((prev) => {
      const valid = new Set(trashedPages.map((p) => p.id));
      const next = new Set([...prev].filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
    if (trashedPages.length === 0) setTrashSelectMode(false);
  }, [trashedPages]);

  const toggleTrashSelected = (id: string) =>
    setSelectedTrashIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const exitTrashSelect = () => {
    setTrashSelectMode(false);
    setSelectedTrashIds(new Set());
  };

  const restoreSelected = async () => {
    const ids = [...selectedTrashIds];
    await Promise.all(ids.map((id) => restorePage(id)));
    exitTrashSelect();
  };

  const favoritePages = useMemo(
    () => activePages.filter((p) => p.isFavorite),
    [activePages]
  );

  // Build per-parent map across active pages
  const childrenMap = useMemo(() => {
    const map = new Map<string, PageDoc[]>();
    for (const p of activePages) {
      if (p.parentId) {
        const list = map.get(p.parentId) || [];
        list.push(p);
        map.set(p.parentId, list);
      }
    }
    return map;
  }, [activePages]);

  const activeIdsSet = useMemo(() => new Set(activePages.map((p) => p.id)), [activePages]);
  const folderIdsSet = useMemo(() => {
    const set = new Set(sortedFolders.map((f) => f.id));
    set.add(SECRET_FOLDER_ID);
    return set;
  }, [sortedFolders]);

  // Root pages belonging to a specific folder (or '' for Private/Unfiled)
  const getRootPagesForFolder = (folderId: string): PageDoc[] => {
    return activePages.filter((p) => {
      const pf = p.folderId && folderIdsSet.has(p.folderId) ? p.folderId : '';
      if (pf !== folderId) return false;
      if (!p.parentId || !activeIdsSet.has(p.parentId)) return true;
      const parent = activePages.find((cand) => cand.id === p.parentId);
      const parentFolder = parent?.folderId && folderIdsSet.has(parent.folderId) ? parent.folderId : '';
      return parentFolder !== folderId;
    });
  };

  const privateRootPages = useMemo(() => getRootPagesForFolder(''), [activePages, folderIdsSet, activeIdsSet]);
  const secretRootPages = useMemo(
    () => (secretUnlocked ? getRootPagesForFolder(SECRET_FOLDER_ID) : []),
    [secretUnlocked, activePages, folderIdsSet, activeIdsSet]
  );

  const submitSecret = () => {
    if (unlockSecret(secretDraft)) {
      setSecretPrompt(false);
      setSecretDraft('');
      setSecretError(false);
      setSecretOpen(true);
    } else {
      setSecretError(true);
      setSecretDraft('');
    }
  };

  const toggleExpand = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpandFolder = (folderId: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const handleSelectPage = (id: string) => {
    if (renamingPageId === id) return;
    setActivePageId(id);
    setMenuPageId(null);
    setMoveSubmenuPageId(null);
    onCloseMobile();
  };

  const handleCreateSubpage = async (parentId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuPageId(null);
    setExpandedIds((prev) => new Set(prev).add(parentId));
    await createPage({ parentId });
    onCloseMobile();
  };

  const startRename = (page: PageDoc) => {
    setMenuPageId(null);
    setMoveSubmenuPageId(null);
    setRenamingPageId(page.id);
    setRenameDraft(page.title || '');
  };

  const commitRename = async (pageId: string) => {
    const draft = renameDraft;
    setRenamingPageId(null);
    await renamePage(pageId, draft);
  };

  const handleCreateFolderSubmit = async () => {
    const trimmed = newFolderDraft.trim();
    setCreatingFolder(false);
    setNewFolderDraft('');
    if (!trimmed) return;
    const newId = await createFolder(trimmed, '📁');
    setExpandedFolderIds((prev) => new Set(prev).add(newId));
  };

  const startRenameFolder = (folder: FolderDoc) => {
    setMenuFolderId(null);
    setRenamingFolderId(folder.id);
    setRenameFolderDraft(folder.name);
  };

  const commitRenameFolder = async (folderId: string) => {
    const draft = renameFolderDraft.trim();
    setRenamingFolderId(null);
    if (draft) {
      await renameFolder(folderId, draft);
    }
  };

  const renderPageRows = (items: PageDoc[], depth: number) => {
    if (items.length === 0) return null;

    return items.map((page) => {
      const children = (childrenMap.get(page.id) || []).filter(
        (c) => (c.folderId || '') === (page.folderId || '')
      );
      const hasChildren = children.length > 0;
      const isExpanded = expandedIds.has(page.id);
      const isActive = page.id === activePageId;
      const isMenuOpen = menuPageId === page.id;
      const isRenaming = renamingPageId === page.id;
      const isMoveOpen = moveSubmenuPageId === page.id;

      return (
        <div key={page.id}>
          <div
            role="button"
            tabIndex={0}
            draggable={!isRenaming}
            onDragStart={(e) => {
              setDraggedPageId(page.id);
              e.dataTransfer.setData('text/plain', page.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => {
              setDraggedPageId(null);
              setDragOverFolderId(null);
            }}
            onClick={() => handleSelectPage(page.id)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              startRename(page);
            }}
            onKeyDown={(e) => {
              if (isRenaming) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleSelectPage(page.id);
              }
            }}
            style={{ paddingLeft: `${8 + Math.min(depth, 8) * 14}px` }}
            className={`group relative flex items-center gap-1.5 pr-2 min-h-[40px] lg:min-h-[32px] rounded-lg text-sm transition-colors cursor-pointer select-none ${
              isActive
                ? 'bg-stone-200/80 dark:bg-stone-800 text-stone-900 dark:text-stone-100 font-medium'
                : 'text-stone-600 dark:text-stone-300 hover:bg-stone-200/50 dark:hover:bg-stone-800/60'
            }`}
          >
            <button
              type="button"
              aria-label={isExpanded ? 'Collapse subpages' : 'Expand subpages'}
              onClick={(e) => toggleExpand(page.id, e)}
              className={`w-6 h-6 flex items-center justify-center rounded hover:bg-stone-300/60 dark:hover:bg-stone-700 shrink-0 ${
                hasChildren ? 'opacity-100' : 'opacity-0 group-hover:opacity-60'
              }`}
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>

            <span className="text-base leading-none shrink-0">{page.icon || '📄'}</span>

            {isRenaming ? (
              <input
                ref={renameInputRef}
                type="text"
                value={renameDraft}
                maxLength={300}
                aria-label="Rename page"
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={() => void commitRename(page.id)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void commitRename(page.id);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setRenamingPageId(null);
                  }
                }}
                className="flex-1 min-w-0 bg-white dark:bg-[#191919] px-1.5 py-0.5 rounded border border-blue-500 text-sm text-stone-900 dark:text-stone-100 focus:outline-none"
              />
            ) : (
              <span className="flex-1 truncate">{page.title || 'Untitled'}</span>
            )}

            {!isRenaming && (
              <div className="flex items-center gap-0.5 opacity-100 lg:opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                <button
                  type="button"
                  aria-label="Page actions"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuFolderId(null);
                    setMoveSubmenuPageId(null);
                    setMenuPageId(isMenuOpen ? null : page.id);
                  }}
                  className="w-7 h-7 lg:w-6 lg:h-6 flex items-center justify-center rounded hover:bg-stone-300/70 dark:hover:bg-stone-700 text-stone-500 dark:text-stone-400"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Add subpage"
                  title="Add page inside"
                  onClick={(e) => void handleCreateSubpage(page.id, e)}
                  className="w-7 h-7 lg:w-6 lg:h-6 flex items-center justify-center rounded hover:bg-stone-300/70 dark:hover:bg-stone-700 text-stone-500 dark:text-stone-400"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {isMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-2 top-full mt-1 z-50 w-56 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#252525] shadow-lg p-1 text-xs"
              >
                <button
                  type="button"
                  onClick={() => startRename(page)}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Rename</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => void handleCreateSubpage(page.id, e)}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add page inside</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMoveSubmenuPageId(isMoveOpen ? null : page.id)}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                >
                  <span className="flex items-center gap-2">
                    <FolderInput className="w-3.5 h-3.5" />
                    <span>Move to folder</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-stone-400" />
                </button>

                {isMoveOpen && (
                  <div className="mx-1 my-1 rounded-lg border border-stone-200/80 dark:border-stone-700 bg-stone-50 dark:bg-[#1d1d1d] p-1 space-y-0.5 max-h-40 overflow-y-auto">
                    <button
                      type="button"
                      onClick={() => {
                        void movePageToFolder(page.id, '');
                        setMenuPageId(null);
                        setMoveSubmenuPageId(null);
                      }}
                      className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-stone-200/70 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                    >
                      <span className="truncate">Private (No folder)</span>
                      {!(page.folderId || '') && <Check className="w-3 h-3 text-blue-500" />}
                    </button>
                    {secretUnlocked && (
                      <button
                        type="button"
                        onClick={() => {
                          void movePageToFolder(page.id, SECRET_FOLDER_ID);
                          setSecretOpen(true);
                          setMenuPageId(null);
                          setMoveSubmenuPageId(null);
                        }}
                        className="w-full flex items-center justify-between gap-1 px-2 py-1.5 rounded hover:bg-stone-200/70 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                      >
                        <span className="truncate">🔒 Secret</span>
                        {page.folderId === SECRET_FOLDER_ID && <Check className="w-3 h-3 text-blue-500 shrink-0" />}
                      </button>
                    )}
                    {sortedFolders.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          void movePageToFolder(page.id, f.id);
                          setExpandedFolderIds((prev) => new Set(prev).add(f.id));
                          setMenuPageId(null);
                          setMoveSubmenuPageId(null);
                        }}
                        className="w-full flex items-center justify-between gap-1 px-2 py-1.5 rounded hover:bg-stone-200/70 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                      >
                        <span className="truncate">
                          {f.icon} {f.name}
                        </span>
                        {page.folderId === f.id && <Check className="w-3 h-3 text-blue-500 shrink-0" />}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    void updatePageMeta(page.id, { isFavorite: !page.isFavorite });
                    setMenuPageId(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                >
                  <Star className="w-3.5 h-3.5" />
                  <span>{page.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void duplicatePage(page.id);
                    setMenuPageId(null);
                    onCloseMobile();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Duplicate</span>
                </button>
                <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
                <button
                  type="button"
                  onClick={() => {
                    setConfirm({ kind: 'trash', pageId: page.id, title: page.title || 'Untitled' });
                    setMenuPageId(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Move to Trash</span>
                </button>
              </div>
            )}
          </div>

          {isExpanded && depth < 20 && renderPageRows(children, depth + 1)}
        </div>
      );
    });
  };

  const syncLabel = useMemo(() => {
    switch (syncStatus) {
      case 'synced':
        return { icon: <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />, text: 'Cloud synced' };
      case 'syncing':
        return { icon: <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin" />, text: 'Syncing…' };
      case 'offline-pending':
        return { icon: <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />, text: 'Offline · Queued' };
      case 'offline-synced':
        return { icon: <CloudOff className="w-3.5 h-3.5 text-stone-500" />, text: 'Offline · Cached' };
      default:
        return { icon: <CloudOff className="w-3.5 h-3.5 text-stone-500" />, text: 'Device only' };
    }
  }, [syncStatus]);

  const upcomingCount = useMemo(
    () => reminders.filter((r) => !r.reminderFired).length,
    [reminders]
  );

  const sidebarContent = (
    <aside
      aria-label="Workspace navigation"
      className="h-full w-72 lg:w-[260px] flex flex-col bg-[#f7f7f5] dark:bg-[#202020] border-r border-stone-200/80 dark:border-stone-800 select-none"
    >
      {/* Top Workspace Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-3 border-b border-stone-200/60 dark:border-stone-800/80">
        <div className="flex items-center gap-2.5 min-w-0">
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || 'User'}
              referrerPolicy="no-referrer"
              className="w-6 h-6 rounded-md object-cover shrink-0"
            />
          ) : (
            <div className="w-6 h-6 rounded-md bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-bold flex items-center justify-center shrink-0">
              F
            </div>
          )}
          <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
            {user?.displayName ? `${user.displayName.split(' ')[0]}'s Folio` : 'Folio'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              void createPage();
              onCloseMobile();
            }}
            title="New page"
            aria-label="Create new page"
            className="w-9 h-9 lg:w-7 lg:h-7 flex items-center justify-center rounded-md text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onCollapseDesktop}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
            className="hidden lg:flex w-7 h-7 items-center justify-center rounded-md text-stone-500 hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="lg:hidden w-9 h-9 flex items-center justify-center rounded-md text-stone-500 hover:bg-stone-200/70 dark:hover:bg-stone-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Primary Quick Actions */}
      <div className="px-2 py-2 space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onOpenSearch();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 min-h-[40px] lg:min-h-[32px] rounded-lg text-sm text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800/70 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <Search className="w-4 h-4 text-stone-500" />
            <span>Search</span>
          </span>
          <span className="hidden lg:inline text-[11px] font-mono text-stone-400">⌘K</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenReminders();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 min-h-[40px] lg:min-h-[32px] rounded-lg text-sm text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800/70 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-stone-500" />
            <span>Reminders</span>
          </span>
          {upcomingCount > 0 && (
            <span className="text-xs font-medium tabular-nums text-amber-600 dark:text-amber-400">
              {upcomingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenImport('');
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-2.5 min-h-[40px] lg:min-h-[32px] rounded-lg text-sm text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800/70 transition-colors cursor-pointer"
        >
          <Upload className="w-4 h-4 text-stone-500" />
          <span>Import Notes</span>
        </button>
      </div>

      {/* Scrollable Folders & Page Trees */}
      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-4">
        {favoritePages.length > 0 && (
          <div>
            <div className="px-2.5 py-1 text-[11px] font-medium text-stone-400 dark:text-stone-500">
              Favorites
            </div>
            <div className="space-y-0.5">
              {favoritePages.map((fav) => (
                <button
                  key={`fav-${fav.id}`}
                  type="button"
                  onClick={() => handleSelectPage(fav.id)}
                  className={`w-full flex items-center gap-2 px-2.5 min-h-[40px] lg:min-h-[32px] rounded-lg text-sm text-left transition-colors cursor-pointer ${
                    fav.id === activePageId
                      ? 'bg-stone-200/80 dark:bg-stone-800 text-stone-900 dark:text-stone-100 font-medium'
                      : 'text-stone-600 dark:text-stone-300 hover:bg-stone-200/50 dark:hover:bg-stone-800/60'
                  }`}
                >
                  <span className="text-base leading-none shrink-0">{fav.icon || '📄'}</span>
                  <span className="truncate">{fav.title || 'Untitled'}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Folders Section (CRUD + ZIP Export + Drag/Drop target) */}
        <div>
          <div className="flex items-center justify-between px-2.5 py-1">
            <span className="text-[11px] font-medium text-stone-400 dark:text-stone-500">
              Folders
            </span>
            <button
              type="button"
              aria-label="Create folder"
              title="Create new folder"
              onClick={() => {
                setCreatingFolder(true);
                setNewFolderDraft('');
              }}
              className="w-6 h-6 flex items-center justify-center rounded hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-500 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>

          {creatingFolder && (
            <div className="px-2 pb-1.5 flex items-center gap-1">
              <input
                ref={newFolderInputRef}
                type="text"
                value={newFolderDraft}
                maxLength={120}
                placeholder="Folder name..."
                onChange={(e) => setNewFolderDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleCreateFolderSubmit();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setCreatingFolder(false);
                    setNewFolderDraft('');
                  }
                }}
                className="flex-1 min-w-0 px-2 py-1 rounded-md border border-blue-500 bg-white dark:bg-[#191919] text-xs text-stone-900 dark:text-stone-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCreateFolderSubmit()}
                className="px-2 py-1 rounded-md bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-medium cursor-pointer"
              >
                Add
              </button>
            </div>
          )}

          {sortedFolders.length === 0 && !creatingFolder ? (
            <button
              type="button"
              onClick={() => {
                setCreatingFolder(true);
                setNewFolderDraft('');
              }}
              className="w-full text-left px-2.5 py-1.5 text-xs text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 cursor-pointer"
            >
              + Create a folder to organize notes
            </button>
          ) : (
            <div className="space-y-0.5">
              {sortedFolders.map((folder) => {
                const isExpanded = expandedFolderIds.has(folder.id);
                const folderRootPages = getRootPagesForFolder(folder.id);
                const totalInFolder = activePages.filter((p) => p.folderId === folder.id).length;
                const isMenuOpen = menuFolderId === folder.id;
                const isRenaming = renamingFolderId === folder.id;
                const isDropTarget = dragOverFolderId === folder.id && draggedPageId !== null;

                return (
                  <div key={folder.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => toggleExpandFolder(folder.id)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        startRenameFolder(folder);
                      }}
                      onDragOver={(e) => {
                        if (draggedPageId || e.dataTransfer.types.includes('text/plain')) {
                          e.preventDefault();
                          setDragOverFolderId(folder.id);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverFolderId === folder.id) setDragOverFolderId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const droppedId = draggedPageId || e.dataTransfer.getData('text/plain');
                        setDragOverFolderId(null);
                        setDraggedPageId(null);
                        if (droppedId) {
                          void movePageToFolder(droppedId, folder.id);
                          setExpandedFolderIds((prev) => new Set(prev).add(folder.id));
                        }
                      }}
                      className={`group relative flex items-center gap-1.5 px-2 min-h-[40px] lg:min-h-[32px] rounded-lg text-sm cursor-pointer transition-colors ${
                        isDropTarget
                          ? 'bg-blue-100/80 dark:bg-blue-950/50 text-blue-900 dark:text-blue-100'
                          : 'text-stone-700 dark:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800/60'
                      }`}
                    >
                      <span className="w-5 h-5 flex items-center justify-center text-stone-400 shrink-0">
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </span>
                      {isExpanded ? (
                        <FolderOpen className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      ) : (
                        <Folder className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      )}

                      {isRenaming ? (
                        <input
                          ref={renameFolderInputRef}
                          type="text"
                          value={renameFolderDraft}
                          maxLength={120}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameFolderDraft(e.target.value)}
                          onBlur={() => void commitRenameFolder(folder.id)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void commitRenameFolder(folder.id);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setRenamingFolderId(null);
                            }
                          }}
                          className="flex-1 min-w-0 bg-white dark:bg-[#191919] px-1.5 py-0.5 rounded border border-blue-500 text-sm text-stone-900 dark:text-stone-100 focus:outline-none"
                        />
                      ) : (
                        <span className="flex-1 truncate font-medium">{folder.name}</span>
                      )}

                      {!isRenaming && totalInFolder > 0 && (
                        <span className="text-[11px] tabular-nums text-stone-400 group-hover:hidden shrink-0">
                          {totalInFolder}
                        </span>
                      )}

                      {!isRenaming && (
                        <div className="flex items-center gap-0.5 opacity-100 lg:opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            aria-label="Folder actions"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuPageId(null);
                              setMenuFolderId(isMenuOpen ? null : folder.id);
                            }}
                            className="w-7 h-7 lg:w-6 lg:h-6 flex items-center justify-center rounded hover:bg-stone-300/70 dark:hover:bg-stone-700 text-stone-500"
                          >
                            <MoreHorizontal className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Add page to folder"
                            title="New page in folder"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedFolderIds((prev) => new Set(prev).add(folder.id));
                              void createPage({ folderId: folder.id });
                              onCloseMobile();
                            }}
                            className="w-7 h-7 lg:w-6 lg:h-6 flex items-center justify-center rounded hover:bg-stone-300/70 dark:hover:bg-stone-700 text-stone-500"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      {isMenuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-2 top-full mt-1 z-50 w-52 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#252525] shadow-lg p-1 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFolderId(null);
                              setExpandedFolderIds((prev) => new Set(prev).add(folder.id));
                              void createPage({ folderId: folder.id });
                              onCloseMobile();
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                          >
                            <FilePlus2 className="w-3.5 h-3.5" />
                            <span>New page in folder</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => startRenameFolder(folder)}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Rename folder</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFolderId(null);
                              void exportFolderAsZip(folder.name, pages, folder.id);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5" />
                            <span>Export folder (.zip)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFolderId(null);
                              onOpenImport(folder.id);
                              onCloseMobile();
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Import notes here</span>
                          </button>
                          <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFolderId(null);
                              setConfirm({ kind: 'folder', folderId: folder.id, title: folder.name });
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete folder</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {isExpanded && (
                      <div className="pl-2 space-y-0.5">
                        {folderRootPages.length === 0 ? (
                          <div className="pl-7 py-1.5 text-xs text-stone-400">
                            Empty folder · drag a note here
                          </div>
                        ) : (
                          renderPageRows(folderRootPages, 1)
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Private (Unfiled) Section — also acts as Drop target to unfile */}
        <div
          onDragOver={(e) => {
            if (draggedPageId || e.dataTransfer.types.includes('text/plain')) {
              e.preventDefault();
              setDragOverFolderId('__private__');
            }
          }}
          onDragLeave={() => {
            if (dragOverFolderId === '__private__') setDragOverFolderId(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            const droppedId = draggedPageId || e.dataTransfer.getData('text/plain');
            setDragOverFolderId(null);
            setDraggedPageId(null);
            if (droppedId) {
              void movePageToFolder(droppedId, '');
            }
          }}
          className={`rounded-lg transition-colors ${
            dragOverFolderId === '__private__' ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
          }`}
        >
          <div className="flex items-center justify-between px-2.5 py-1">
            <span className="text-[11px] font-medium text-stone-400 dark:text-stone-500">
              Private
            </span>
            <button
              type="button"
              aria-label="Add root page"
              onClick={() => {
                void createPage();
                onCloseMobile();
              }}
              className="w-6 h-6 flex items-center justify-center rounded hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-500 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-0.5">
            {privateRootPages.length === 0 ? (
              <div className="px-2.5 py-3 text-xs text-stone-400">
                No unfiled pages. Click + to create one.
              </div>
            ) : (
              renderPageRows(privateRootPages, 0)
            )}
          </div>
        </div>

        {/* Secret (password protected) folder */}
        <div>
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              if (secretUnlocked) setSecretOpen((v) => !v);
              else {
                setSecretPrompt((v) => !v);
                setSecretError(false);
                setSecretDraft('');
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !secretUnlocked) setSecretPrompt(true);
            }}
            className="group w-full flex items-center gap-1.5 px-2 min-h-[40px] lg:min-h-[32px] rounded-lg text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800/60 cursor-pointer"
          >
            <span className="w-5 h-5 flex items-center justify-center text-stone-400 shrink-0">
              {secretUnlocked && secretOpen ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </span>
            {secretUnlocked ? (
              <Unlock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <Lock className="w-4 h-4 text-stone-500 shrink-0" />
            )}
            <span className="flex-1 truncate font-medium">Secret</span>
            {secretUnlocked && (
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  aria-label="New page in Secret"
                  title="New secret page"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSecretOpen(true);
                    void createPage({ folderId: SECRET_FOLDER_ID });
                    onCloseMobile();
                  }}
                  className="w-7 h-7 lg:w-6 lg:h-6 flex items-center justify-center rounded hover:bg-stone-300/70 dark:hover:bg-stone-700 text-stone-500"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Lock Secret folder"
                  title="Lock"
                  onClick={(e) => {
                    e.stopPropagation();
                    lockSecret();
                    setSecretOpen(false);
                  }}
                  className="w-7 h-7 lg:w-6 lg:h-6 flex items-center justify-center rounded hover:bg-stone-300/70 dark:hover:bg-stone-700 text-stone-500"
                >
                  <Lock className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {!secretUnlocked && secretPrompt && (
            <form
              className="px-2 pb-1.5 pt-0.5 flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                submitSecret();
              }}
            >
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                autoComplete="off"
                value={secretDraft}
                placeholder={secretError ? 'Wrong password' : 'Password'}
                aria-label="Secret folder password"
                onChange={(e) => {
                  setSecretDraft(e.target.value);
                  setSecretError(false);
                }}
                className={`flex-1 min-w-0 px-2 py-1 rounded-md border bg-white dark:bg-[#191919] text-xs text-stone-900 dark:text-stone-100 focus:outline-none ${
                  secretError ? 'border-red-500 placeholder:text-red-500' : 'border-blue-500'
                }`}
              />
              <button
                type="submit"
                className="px-2 py-1 rounded-md bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-medium cursor-pointer"
              >
                Open
              </button>
            </form>
          )}

          {secretUnlocked && secretOpen && (
            <div className="pl-2 space-y-0.5">
              {secretRootPages.length === 0 ? (
                <div className="pl-7 py-1.5 text-xs text-stone-400">Empty · click + to add a secret page</div>
              ) : (
                renderPageRows(secretRootPages, 1)
              )}
            </div>
          )}
        </div>

        {/* Trash Toggle */}
        <div>
          <button
            type="button"
            onClick={() => setShowTrash((v) => !v)}
            className="w-full flex items-center justify-between px-2.5 min-h-[40px] lg:min-h-[32px] rounded-lg text-sm text-stone-500 dark:text-stone-400 hover:bg-stone-200/50 dark:hover:bg-stone-800/60 cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <Trash2 className="w-4 h-4" />
              <span>Trash</span>
            </span>
            {trashedPages.length > 0 && (
              <span className="text-xs tabular-nums text-stone-400">{trashedPages.length}</span>
            )}
          </button>

          {showTrash && (
            <div className="mt-1 space-y-1 pl-2 pr-1">
              {trashedPages.length === 0 ? (
                <div className="px-2 py-2 text-xs text-stone-400">Trash is empty</div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-1 px-1 pb-0.5 text-xs">
                    {trashSelectMode ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedTrashIds(
                              selectedTrashIds.size === trashedPages.length
                                ? new Set()
                                : new Set(trashedPages.map((p) => p.id))
                            )
                          }
                          className="px-1.5 py-1 rounded text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
                        >
                          {selectedTrashIds.size === trashedPages.length ? 'Clear' : 'Select all'}
                        </button>
                        <span className="text-stone-400 tabular-nums">{selectedTrashIds.size} selected</span>
                        <button
                          type="button"
                          onClick={exitTrashSelect}
                          className="px-1.5 py-1 rounded text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
                        >
                          Done
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setTrashSelectMode(true)}
                        className="ml-auto px-1.5 py-1 rounded text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
                      >
                        Select
                      </button>
                    )}
                  </div>

                  {trashSelectMode && selectedTrashIds.size > 0 && (
                    <div className="flex gap-1 px-1 pb-1">
                      <button
                        type="button"
                        onClick={() => void restoreSelected()}
                        className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs bg-stone-200/70 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-300/70 dark:hover:bg-stone-700 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restore ({selectedTrashIds.size})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirm({
                            kind: 'purge',
                            ids: [...selectedTrashIds],
                            title:
                              selectedTrashIds.size === 1
                                ? trashedPages.find((p) => selectedTrashIds.has(p.id))?.title || 'Untitled'
                                : `${selectedTrashIds.size} notes`,
                          })
                        }
                        className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-950 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete ({selectedTrashIds.size})
                      </button>
                    </div>
                  )}

                  {trashedPages.map((tp) => {
                    const selected = selectedTrashIds.has(tp.id);
                    return (
                      <div
                        key={tp.id}
                        onClick={trashSelectMode ? () => toggleTrashSelected(tp.id) : undefined}
                        className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-xs ${
                          trashSelectMode ? 'cursor-pointer' : ''
                        } ${
                          selected
                            ? 'bg-stone-200/80 dark:bg-stone-800 border-stone-400 dark:border-stone-600'
                            : 'bg-white/70 dark:bg-[#191919]/60 border-stone-200/70 dark:border-stone-800'
                        }`}
                      >
                        {trashSelectMode && (
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleTrashSelected(tp.id)}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Select ${tp.title || 'Untitled'}`}
                            className="w-4 h-4 shrink-0 accent-stone-700 cursor-pointer"
                          />
                        )}
                        <span className="truncate flex-1 text-stone-700 dark:text-stone-300">
                          {tp.icon || '📄'} {tp.title || 'Untitled'}
                        </span>
                        {!trashSelectMode && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              title="Restore"
                              aria-label="Restore page"
                              onClick={() => void restorePage(tp.id)}
                              className="p-1 rounded hover:bg-stone-200 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete permanently"
                              aria-label="Delete permanently"
                              onClick={() =>
                                setConfirm({ kind: 'purge', ids: [tp.id], title: tp.title || 'Untitled' })
                              }
                              className="p-1 rounded hover:bg-red-100 dark:hover:bg-red-950/60 text-red-600 dark:text-red-400"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Cloud Sync & Account Panel */}
      <div className="p-3 border-t border-stone-200/80 dark:border-stone-800 space-y-2.5">
        <PWAInstallButton />

        <div className="flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400 px-1">
          <span className="flex items-center gap-1.5 truncate">
            {syncLabel.icon}
            <span className="truncate">{syncLabel.text}</span>
          </span>
          <button
            type="button"
            onClick={() => void exportFolderAsZip('NotesApp-Backup', pages, '')}
            title="Download all notes as ZIP backup"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArchiveRestore className="w-3.5 h-3.5" />
            <span>Backup</span>
          </button>
        </div>

        {authError && (
          <p className="text-[11px] text-red-600 dark:text-red-400 px-1 break-words">
            {authError}
          </p>
        )}

        {isCloudMode && user ? (
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-xs text-stone-500 dark:text-stone-400 truncate">
              {user.email || user.displayName}
            </span>
            <button
              type="button"
              onClick={() => void signOutUser()}
              title="Sign out"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="w-full min-h-[40px] flex items-center justify-center gap-2 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" />
            <span>Sign in with Google to Sync</span>
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <>
      {!isCollapsedDesktop && <div className="hidden lg:block h-full shrink-0">{sidebarContent}</div>}

      {isOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {confirm && (
        <ConfirmDialog
          title={
            confirm.kind === 'trash'
              ? 'Move to Trash?'
              : confirm.kind === 'folder'
                ? 'Delete folder?'
                : 'Delete permanently?'
          }
          message={
            confirm.kind === 'trash' ? (
              <>"{confirm.title}" will be moved to Trash. You can restore it from there.</>
            ) : confirm.kind === 'folder' ? (
              <>The folder "{confirm.title}" will be deleted. Notes inside it are kept and moved out of the folder.</>
            ) : (
              <>"{confirm.title}" will be deleted forever. This cannot be undone.</>
            )
          }
          confirmLabel={confirm.kind === 'trash' ? 'Move to Trash' : 'Delete'}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const c = confirm;
            setConfirm(null);
            if (c.kind === 'trash') void trashPage(c.pageId);
            else if (c.kind === 'folder') void deleteFolder(c.folderId);
            else {
              void Promise.all(c.ids.map((id) => deletePagePermanently(id)));
              exitTrashSelect();
            }
          }}
        />
      )}
    </>
  );
};
