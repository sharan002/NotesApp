import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BellRing, Cloud, UploadCloud, X } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ImportNotesModal, useImporter } from './components/ImportNotesModal';
import { MobileBottomBar } from './components/MobileBottomBar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { EmptyWorkspaceState, PageView } from './components/PageView';
import { RemindersModal } from './components/Reminders';
import { SearchModal } from './components/SearchModal';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TabBar } from './components/TabBar';
import { Toaster } from './components/Toaster';
import { TopBar } from './components/TopBar';
import { TrashModal } from './components/TrashModal';
import type { PageEditorHandle } from './components/editor/PageEditor';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { describeError, toast } from './lib/toast';

const TABS_KEY = 'folio.openTabs';
const GUEST_BANNER_KEY = 'folio_guest_banner_dismissed_v1';

function readTabs(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(TABS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
  } catch {
    return [];
  }
}

const WorkspaceShell: React.FC = () => {
  const {
    authReady,
    user,
    pages,
    pagesLoading,
    activePage,
    activePageId,
    hasLocalDraftsToImport,
    importLocalDraftsToCloud,
    dismissLocalDraftsImport,
    signInWithGoogle,
    dueReminderBanner,
    dismissDueReminderBanner,
    snoozeReminder,
    createPage,
    setActivePageId,
  } = useWorkspace();

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [importFolderId, setImportFolderId] = useState<string | null>(null);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [guestBannerHidden, setGuestBannerHidden] = useState(() => localStorage.getItem(GUEST_BANNER_KEY) === '1');
  const editorHandle = useRef<PageEditorHandle | null>(null);
  const runImport = useImporter();

  const saveNow = useCallback(() => editorHandle.current?.saveNow(), []);

  // ---- Tabs (desktop) -------------------------------------------------------
  const [openTabIds, setOpenTabIds] = useState<string[]>(readTabs);
  useEffect(() => {
    if (!activePageId) return;
    setOpenTabIds((prev) => (prev.includes(activePageId) ? prev : [...prev, activePageId].slice(-12)));
  }, [activePageId]);
  useEffect(() => {
    try {
      localStorage.setItem(TABS_KEY, JSON.stringify(openTabIds));
    } catch {
      // ignore
    }
  }, [openTabIds]);
  const openTabs = useMemo(() => {
    const map = new Map(pages.filter((p) => !p.isTrashed).map((p) => [p.id, p]));
    return openTabIds.map((id) => map.get(id)).filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [openTabIds, pages]);
  const closeTab = useCallback(
    (pageId: string) => {
      setOpenTabIds((prev) => {
        const idx = prev.indexOf(pageId);
        const next = prev.filter((id) => id !== pageId);
        if (pageId === activePageId) setActivePageId(next[Math.min(idx, next.length - 1)] ?? null);
        return next;
      });
    },
    [activePageId, setActivePageId]
  );

  // ---- Scroll position per page --------------------------------------------
  const scrollPositions = useRef<Record<string, number>>({});
  const activeIdRef = useRef(activePageId);
  activeIdRef.current = activePageId;
  useEffect(() => {
    const onScroll = (e: Event) => {
      const el = e.target as HTMLElement;
      if (el?.dataset?.pageScroll === 'true' && activeIdRef.current) scrollPositions.current[activeIdRef.current] = el.scrollTop;
    };
    document.addEventListener('scroll', onScroll, true);
    return () => document.removeEventListener('scroll', onScroll, true);
  }, []);
  useLayoutEffect(() => {
    if (!activePageId) return;
    const el = document.querySelector<HTMLElement>('[data-page-scroll="true"]');
    if (el) el.scrollTop = scrollPositions.current[activePageId] ?? 0;
  }, [activePageId]);

  // ---- Hide the bottom bar while typing on phones ---------------------------
  useEffect(() => {
    const update = () => {
      const el = document.activeElement as HTMLElement | null;
      const editing = Boolean(el && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'file'].includes((el as HTMLInputElement).type))));
      setTyping(editing && window.innerWidth < 1024);
    };
    const onOut = () => setTimeout(update, 0);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', onOut);
    return () => {
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', onOut);
    };
  }, []);

  // ---- Back button (mobile / PWA) -------------------------------------------
  const overlays = [
    { open: importFolderId !== null, close: () => setImportFolderId(null) },
    { open: remindersOpen, close: () => setRemindersOpen(false) },
    { open: settingsOpen, close: () => setSettingsOpen(false) },
    { open: trashOpen, close: () => setTrashOpen(false) },
    { open: searchOpen, close: () => setSearchOpen(false) },
    { open: mobileSidebarOpen, close: () => setMobileSidebarOpen(false) },
  ];
  const overlayCount = overlays.filter((o) => o.open).length;
  const overlaysRef = useRef(overlays);
  overlaysRef.current = overlays;
  const setPageRef = useRef(setActivePageId);
  setPageRef.current = setActivePageId;
  const navRef = useRef<{ count: number; pageId: string | null; ignorePops: number }>({ count: 0, pageId: null, ignorePops: 0 });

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
    try {
      if (delta > 0) {
        for (let i = 0; i < delta; i++) window.history.pushState({ folioOverlay: true, folioPage: nav.pageId }, '');
      } else if (delta < 0) {
        const back = -delta;
        if (pageChanged) {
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
        if (prevPage === null) window.history.replaceState({ folioPage: activePageId }, '');
        else window.history.pushState({ folioPage: activePageId }, '');
      }
    } catch {
      // history API can throw in sandboxed iframes; navigation still works without it
    }
  }, [authReady, overlayCount, activePageId]);

  // ---- Global shortcuts -----------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'k' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (k === 'n' && e.altKey) {
        e.preventDefault();
        createPage();
      } else if (e.key === '\\') {
        e.preventDefault();
        setDesktopSidebarCollapsed((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [createPage]);

  // ---- Last-resort error reporting (never let a stray promise kill the app) --
  useEffect(() => {
    const onRejection = (e: PromiseRejectionEvent) => {
      console.error('Unhandled promise rejection', e.reason);
      e.preventDefault();
    };
    const onError = (e: ErrorEvent) => {
      if (String(e.message || '').includes('ResizeObserver')) return;
      console.error('Unhandled error', e.error || e.message);
    };
    window.addEventListener('unhandledrejection', onRejection);
    window.addEventListener('error', onError);
    return () => {
      window.removeEventListener('unhandledrejection', onRejection);
      window.removeEventListener('error', onError);
    };
  }, []);

  const importFiles = useCallback(
    (files: File[], folderId: string) => {
      runImport(files, folderId).catch((err) => toast.error(`Import failed: ${describeError(err)}`));
    },
    [runImport]
  );

  if (!authReady) {
    return (
      <div className="h-dvh w-screen flex items-center justify-center bg-white dark:bg-[#191919]">
        <div className="text-sm text-stone-400">Loading your notes…</div>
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
        onOpenImport={(folderId) => setImportFolderId(folderId || '')}
        onOpenReminders={() => setRemindersOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenTrash={() => setTrashOpen(true)}
        onImportFiles={importFiles}
      />

      <main className="flex-1 min-w-0 flex flex-col h-full">
        <TopBar
          isCollapsedDesktop={desktopSidebarCollapsed}
          onExpandDesktop={() => setDesktopSidebarCollapsed(false)}
          onOpenMobileMenu={() => setMobileSidebarOpen(true)}
          saveNow={saveNow}
        />
        <div className="hidden lg:block">
          <TabBar
            openTabs={openTabs}
            activePageId={activePageId}
            onSelectTab={(id) => setActivePageId(id)}
            onCloseTab={closeTab}
            onNewTab={() => createPage()}
          />
        </div>
        <OfflineIndicator />

        {dueReminderBanner && (
          <div className="shrink-0 px-4 py-2 border-b border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/50 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 text-amber-950 dark:text-amber-100 min-w-0">
              <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
              <span className="font-semibold shrink-0">
                {dueReminderBanner.pageIcon} {dueReminderBanner.pageTitle || 'Untitled'}
              </span>
              {dueReminderBanner.label && <span className="truncate">— {dueReminderBanner.label}</span>}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActivePageId(dueReminderBanner.pageId);
                  dismissDueReminderBanner();
                }}
                className="px-2.5 py-1 rounded-md bg-amber-600 text-white font-medium"
              >
                Open
              </button>
              <button
                type="button"
                onClick={() => {
                  snoozeReminder(dueReminderBanner.pageId, dueReminderBanner.reminderId, 15);
                  dismissDueReminderBanner();
                }}
                className="px-2.5 py-1 rounded-md border border-amber-300 dark:border-amber-800"
              >
                Snooze 15 min
              </button>
              <button type="button" onClick={dismissDueReminderBanner} aria-label="Dismiss reminder" className="p-1 rounded-md">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {!user && !guestBannerHidden && (
          <div className="shrink-0 px-4 py-2 border-b border-stone-200/70 dark:border-stone-800 bg-stone-50/80 dark:bg-[#202020] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 text-stone-600 dark:text-stone-300">
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              Notes are saved on this device. Sign in to sync between phone and computer.
            </span>
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => void signInWithGoogle()} className="px-3 py-1.5 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 font-medium">
                Sign in with Google
              </button>
              <button
                type="button"
                aria-label="Hide"
                onClick={() => {
                  localStorage.setItem(GUEST_BANNER_KEY, '1');
                  setGuestBannerHidden(true);
                }}
                className="p-1.5 rounded-md"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          </div>
        )}

        {user && hasLocalDraftsToImport && (
          <div className="shrink-0 px-4 py-2 border-b border-blue-200/80 dark:border-blue-900/60 bg-blue-50/80 dark:bg-blue-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 text-blue-900 dark:text-blue-200">
              <UploadCloud className="w-3.5 h-3.5 shrink-0" />
              Notes you wrote before signing in are still on this device. Add them to your account?
            </span>
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => void importLocalDraftsToCloud()} className="px-3 py-1 rounded-md bg-blue-600 text-white font-medium">
                Add to account
              </button>
              <button type="button" onClick={dismissLocalDraftsImport} aria-label="Not now" className="p-1 rounded-md">
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          </div>
        )}

        {pagesLoading ? (
          <div className="flex-1 max-w-3xl w-full mx-auto px-6 py-14 space-y-4">
            <div className="h-9 w-2/3 rounded-lg bg-stone-100 dark:bg-stone-800 animate-pulse" />
            <div className="h-4 w-1/3 rounded bg-stone-100 dark:bg-stone-800 animate-pulse" />
            <div className="space-y-2.5 pt-6">
              <div className="h-5 w-full rounded bg-stone-100 dark:bg-stone-800 animate-pulse" />
              <div className="h-5 w-5/6 rounded bg-stone-100 dark:bg-stone-800 animate-pulse" />
            </div>
          </div>
        ) : activePage ? (
          <PageView key={activePage.id} page={activePage} editorHandle={editorHandle} />
        ) : (
          <EmptyWorkspaceState onOpenSidebar={() => setMobileSidebarOpen(true)} />
        )}

        <MobileBottomBar hidden={typing} onOpenPages={() => setMobileSidebarOpen(true)} onOpenSearch={() => setSearchOpen(true)} />
      </main>

      {searchOpen && <SearchModal onClose={() => setSearchOpen(false)} />}
      {importFolderId !== null && <ImportNotesModal initialFolderId={importFolderId} onClose={() => setImportFolderId(null)} />}
      {remindersOpen && <RemindersModal onClose={() => setRemindersOpen(false)} />}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      {trashOpen && <TrashModal onClose={() => setTrashOpen(false)} />}
      <Toaster />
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
