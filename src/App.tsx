import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BellRing, Cloud, UploadCloud, X } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ImportNotesModal } from './components/ImportNotesModal';
import { MobileBottomBar } from './components/MobileBottomBar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { EmptyWorkspaceState, PageView } from './components/PageView';
import { RemindersModal } from './components/RemindersModal';
import { SearchModal } from './components/SearchModal';
import { Sidebar } from './components/Sidebar';
import { TabBar } from './components/TabBar';
import { TopBar } from './components/TopBar';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { type BlockItem } from './types/workspace';

const WorkspaceShell: React.FC = () => {
  const {
    authReady,
    user,
    isCloudMode,
    pages,
    pagesLoading,
    activePage,
    hasLocalDraftsToImport,
    importLocalDraftsToCloud,
    dismissLocalDraftsImport,
    signInWithGoogle,
    dueReminderBanner,
    dismissDueReminderBanner,
    snoozeBlockReminder,
    createPage,
    updatePageContent,
    setActivePageId,
    activePageId,
  } = useWorkspace();

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFolderId, setImportFolderId] = useState('');
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  // ---- Multi-note Tab Bar & Scroll Preservation ----
  const [openTabIds, setOpenTabIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('folio.openTabs');
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const prevActivePageIdRef = useRef<string | null>(null);

  // Keep openTabIds synced with activePageId & non-trashed pages
  useEffect(() => {
    if (!activePageId) return;
    setOpenTabIds((prev) => (prev.includes(activePageId) ? prev : [...prev, activePageId]));
  }, [activePageId]);

  useEffect(() => {
    try {
      localStorage.setItem('folio.openTabs', JSON.stringify(openTabIds));
    } catch {
      // ignore storage errors
    }
  }, [openTabIds]);

  const openTabs = useMemo(() => {
    const pageMap = new Map(pages.filter((p) => !p.isTrashed).map((p) => [p.id, p]));
    return openTabIds.map((id) => pageMap.get(id)).filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [openTabIds, pages]);

  const saveCurrentScroll = useCallback(() => {
    const currentId = prevActivePageIdRef.current;
    if (!currentId) return;
    const el = document.querySelector<HTMLElement>('[data-page-scroll="true"]');
    if (el) {
      scrollPositionsRef.current[currentId] = el.scrollTop;
    }
  }, []);

  useLayoutEffect(() => {
    if (prevActivePageIdRef.current && prevActivePageIdRef.current !== activePageId) {
      // Scroll was saved before switch; restore new page's scroll
      const el = document.querySelector<HTMLElement>('[data-page-scroll="true"]');
      if (el && activePageId) {
        el.scrollTop = scrollPositionsRef.current[activePageId] ?? 0;
      }
    }
    prevActivePageIdRef.current = activePageId;
  }, [activePageId]);

  const handleSelectTab = useCallback(
    (pageId: string) => {
      if (pageId === activePageId) return;
      saveCurrentScroll();
      setActivePageId(pageId);
    },
    [activePageId, saveCurrentScroll, setActivePageId]
  );

  const handleCloseTab = useCallback(
    (pageId: string) => {
      setOpenTabIds((prev) => {
        const idx = prev.indexOf(pageId);
        const next = prev.filter((id) => id !== pageId);
        if (pageId === activePageId) {
          const fallbackId = next[Math.min(idx, next.length - 1)] ?? null;
          saveCurrentScroll();
          setActivePageId(fallbackId);
        }
        return next;
      });
    },
    [activePageId, saveCurrentScroll, setActivePageId]
  );

  const handleNewTab = useCallback(async () => {
    saveCurrentScroll();
    await createPage({ title: 'Untitled' });
  }, [createPage, saveCurrentScroll]);

  // ---- Drag-and-Drop .txt / .md Import ----
  const handleFileDrop = useCallback(
    async (e: React.DragEvent<HTMLElement>) => {
      e.preventDefault();
      setIsDraggingFiles(false);
      const files = Array.from(e.dataTransfer.files).filter((f) =>
        /\.(txt|md|markdown)$/i.test(f.name)
      );
      if (files.length === 0) return;

      for (const file of files) {
        const text = await file.text();
        const title = file.name.replace(/\.(txt|md|markdown)$/i, '') || 'Imported Note';
        const createdId = await createPage({ title });
        if (createdId) {
          const lines = text.replace(/\r\n/g, '\n').split('\n');
          const blocks: BlockItem[] = (lines.length > 0 ? lines : ['']).map((line) => ({
            id: crypto.randomUUID(),
            type: 'paragraph',
            content: line,
            checked: false,
            indent: 0,
            language: 'typescript',
            details: '',
            calloutIcon: '💡',
            color: 'default',
            isOpen: false,
          }));
          updatePageContent(createdId, { title, blocks });
        }
      }
    },
    [createPage, updatePageContent]
  );


  // ---- Back-button support (mobile/PWA) ----
  // Every opened panel and every page switch gets a browser-history entry, so the
  // system Back button closes the panel / returns to the previous note instead of
  // exiting the app.
  const overlays = [
    { open: importOpen, close: () => setImportOpen(false) },
    { open: remindersOpen, close: () => setRemindersOpen(false) },
    { open: searchOpen, close: () => setSearchOpen(false) },
    { open: mobileSidebarOpen, close: () => setMobileSidebarOpen(false) },
  ];
  const overlayCount = overlays.filter((o) => o.open).length;
  const overlaysRef = useRef(overlays);
  overlaysRef.current = overlays;
  const setPageRef = useRef(setActivePageId);
  setPageRef.current = setActivePageId;
  const navRef = useRef<{ count: number; pageId: string | null; ignorePops: number }>({
    count: 0,
    pageId: null,
    ignorePops: 0,
  });

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const nav = navRef.current;
      if (nav.ignorePops > 0) {
        nav.ignorePops--;
        return;
      }
      const top = overlaysRef.current.find((o) => o.open);
      if (top) {
        nav.count = Math.max(0, nav.count - 1);
        top.close();
        return;
      }
      const id = (e.state as { folioPage?: string } | null)?.folioPage;
      if (id) {
        nav.pageId = id;
        setPageRef.current(id);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (!authReady) return;
    const nav = navRef.current;
    const pageChanged = nav.pageId !== activePageId && activePageId !== null;
    const delta = overlayCount - nav.count;
    const prevPage = nav.pageId;
    nav.count = overlayCount;
    if (pageChanged) nav.pageId = activePageId;

    if (delta > 0) {
      for (let i = 0; i < delta; i++) window.history.pushState({ folioOverlay: true }, '');
    } else if (delta < 0) {
      const back = -delta;
      if (pageChanged) {
        // Closing a panel by picking a note: reuse the panel's entry for the note.
        window.history.replaceState({ folioPage: activePageId }, '');
        if (back > 1) {
          nav.ignorePops++;
          window.history.go(-(back - 1));
        }
      } else {
        nav.ignorePops++;
        window.history.go(-back);
      }
    } else if (pageChanged) {
      if (prevPage === null) {
        window.history.replaceState({ folioPage: activePageId }, '');
      } else {
        window.history.pushState({ folioPage: activePageId }, '');
      }
    }
  }, [authReady, overlayCount, activePageId]);

  // Global Cmd+K / Ctrl+K shortcut for Quick Find
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  if (!authReady) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-white dark:bg-[#191919]">
        <div className="text-sm text-stone-400">Loading workspace…</div>
      </div>
    );
  }

  return (
    <div className="h-dvh w-screen overflow-hidden flex bg-white dark:bg-[#191919] text-stone-900 dark:text-stone-100">
      <Sidebar
        isOpenMobile={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        isCollapsedDesktop={desktopSidebarCollapsed}
        onCollapseDesktop={() => setDesktopSidebarCollapsed(true)}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenImport={(folderId) => {
          setImportFolderId(folderId || '');
          setImportOpen(true);
        }}
        onOpenReminders={() => setRemindersOpen(true)}
      />

      <main
        className="flex-1 min-w-0 flex flex-col h-full relative"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setIsDraggingFiles(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDraggingFiles(false);
          }
        }}
        onDrop={(e) => void handleFileDrop(e)}
      >
        <TopBar
          isCollapsedDesktop={desktopSidebarCollapsed}
          onExpandDesktop={() => setDesktopSidebarCollapsed(false)}
          onOpenMobileMenu={() => setMobileSidebarOpen(true)}
        />
        <TabBar
          openTabs={openTabs}
          activePageId={activePageId}
          onSelectTab={handleSelectTab}
          onCloseTab={handleCloseTab}
          onNewTab={() => void handleNewTab()}
        />

        {isDraggingFiles && (
          <div className="absolute inset-0 z-50 bg-blue-500/10 backdrop-blur-[1px] border-2 border-dashed border-blue-500 rounded-lg m-2 flex items-center justify-center pointer-events-none">
            <div className="px-5 py-3 rounded-xl bg-white dark:bg-stone-900 shadow-lg border border-stone-200 dark:border-stone-700 text-sm font-medium text-stone-800 dark:text-stone-100 flex items-center gap-2">
              <UploadCloud className="w-4 h-4 text-blue-500" />
              <span>Drop .txt or .md files to import as notes</span>
            </div>
          </div>
        )}

        {/* Due Diary Block Reminder Foreground Banner */}
        {dueReminderBanner && (
          <div className="px-4 py-2.5 border-b border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/50 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 text-amber-950 dark:text-amber-100 min-w-0">
              <BellRing className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="font-semibold shrink-0">
                {dueReminderBanner.pageIcon} {dueReminderBanner.pageTitle}:
              </span>
              <span className="truncate">
                {dueReminderBanner.reminderLabel || dueReminderBanner.blockContent}
              </span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActivePageId(dueReminderBanner.pageId);
                  dismissDueReminderBanner();
                }}
                className="px-2.5 py-1 rounded-md bg-amber-600 text-white font-medium hover:bg-amber-700 cursor-pointer"
              >
                Open Note
              </button>
              <button
                type="button"
                onClick={() =>
                  void snoozeBlockReminder(
                    dueReminderBanner.pageId,
                    dueReminderBanner.blockId,
                    15
                  )
                }
                className="px-2.5 py-1 rounded-md border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
              >
                Snooze 15m
              </button>
              <button
                type="button"
                onClick={dismissDueReminderBanner}
                aria-label="Dismiss reminder"
                className="p-1 rounded-md text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Quiet Cloud Sync Prompt when writing as local guest */}
        {!isCloudMode && !user && (
          <div className="px-4 py-2 border-b border-stone-200/70 dark:border-stone-800 bg-stone-50/80 dark:bg-[#202020] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 text-stone-600 dark:text-stone-300">
              <Cloud className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              <span>Working offline on this device. Sign in to sync notes across web and mobile.</span>
            </span>
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-3 py-1.5 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 font-medium hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        )}

        {/* Prompt to upload pre-login local drafts into Firebase cloud */}
        {isCloudMode && hasLocalDraftsToImport && (
          <div className="px-4 py-2 border-b border-blue-200/80 dark:border-blue-900/60 bg-blue-50/80 dark:bg-blue-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 text-blue-900 dark:text-blue-200">
              <UploadCloud className="w-3.5 h-3.5 shrink-0" />
              <span>You have offline draft notes saved on this device. Import them to your cloud workspace?</span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void importLocalDraftsToCloud()}
                className="px-3 py-1 rounded-md bg-blue-600 text-white font-medium hover:bg-blue-700 cursor-pointer"
              >
                Import to Cloud
              </button>
              <button
                type="button"
                onClick={dismissLocalDraftsImport}
                aria-label="Dismiss import"
                className="p-1 rounded-md text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {pagesLoading ? (
          <div className="flex-1 max-w-3xl w-full mx-auto px-6 py-14 space-y-4">
            <div className="h-9 w-2/3 rounded-lg bg-stone-100 dark:bg-stone-800 animate-pulse" />
            <div className="h-4 w-1/3 rounded bg-stone-100 dark:bg-stone-800 animate-pulse" />
            <div className="space-y-2.5 pt-6">
              <div className="h-5 w-full rounded bg-stone-100 dark:bg-stone-800 animate-pulse" />
              <div className="h-5 w-5/6 rounded bg-stone-100 dark:bg-stone-800 animate-pulse" />
              <div className="h-5 w-4/6 rounded bg-stone-100 dark:bg-stone-800 animate-pulse" />
            </div>
          </div>
        ) : activePage ? (
          <PageView page={activePage} />
        ) : (
          <EmptyWorkspaceState />
        )}
      </main>

      <MobileBottomBar
        onOpenPages={() => setMobileSidebarOpen(true)}
        onOpenSearch={() => setSearchOpen(true)}
      />

      <OfflineIndicator />
      <SearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
      <ImportNotesModal
        isOpen={importOpen}
        initialFolderId={importFolderId}
        onClose={() => setImportOpen(false)}
      />
      <RemindersModal isOpen={remindersOpen} onClose={() => setRemindersOpen(false)} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceProvider>
        <WorkspaceShell />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
