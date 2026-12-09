import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Timestamp,
} from 'firebase/firestore';
import {
  getLocalBlobRecord,
  removeAttachment,
  resumePendingUploads,
  saveAttachment,
  uploadBlobToFirestore,
} from '../lib/attachmentStorage';
import {
  buildDocBlocks,
  estimatePageBytes,
  getPageHtml,
  getPageReminders,
  MAX_DOC_BYTES,
  withReminders,
  type PageReminder,
} from '../lib/docStore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { computeRecursiveFolderMove, type ImportResult, type RestorePlan } from '../lib/folderZipIO';
import {
  canMoveFolder,
  canNestPage,
  collectPageDescendantIds,
  planFolderDelete,
} from '../lib/folderTree';
import { extractAttachmentIds } from '../lib/htmlText';
import { deleteVersionsForPage, requestPersistentStorage } from '../lib/localDb';
import {
  clearLocalDirty,
  flushLocalWorkspace,
  isLocalDirty,
  loadLocalWorkspace,
  LOCAL_OWNER,
  markLocalDirty,
  scheduleSaveLocalWorkspace,
} from '../lib/localDraftStorage';
import { outboxPut, outboxRemove, readOutbox } from '../lib/outbox';
import { setPrefs, usePrefs, type ThemeMode } from '../lib/prefs';
import {
  cancelNativeApkNotification,
  scheduleNativeApkNotification,
  triggerReminderNotification,
} from '../lib/reminderNotifier';
import { SECRET_FOLDER_ID, SECRET_PASSWORD, SECRET_SESSION_KEY } from '../lib/secretFolder';
import { buildStarterPages, journalTitle, PAGE_TEMPLATES } from '../lib/starterPages';
import { describeError, toast } from '../lib/toast';
import { snapshotPage } from '../lib/versions';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  BLUEPRINT_LIMITS,
  createSafeId,
  sanitizeFolderFields,
  sanitizePageFields,
  type BlockItem,
  type FolderDoc,
  type FontStyle,
  type PageDoc,
  type SyncStatus,
} from '../types/workspace';

export interface ReminderEntry {
  pageId: string;
  pageTitle: string;
  pageIcon: string;
  reminderId: string;
  label: string;
  reminderAt: number;
  reminderFired: boolean;
}

export interface CreatePageOptions {
  parentId?: string;
  folderId?: string;
  title?: string;
  icon?: string;
  html?: string;
  navigate?: boolean;
}

interface WorkspaceContextValue {
  authReady: boolean;
  user: User | null;
  isCloudMode: boolean;
  isOnline: boolean;
  syncStatus: SyncStatus;
  saveError: string | null;
  pagesLoading: boolean;
  /** All pages the user can currently see (Secret pages hidden while locked). */
  pages: PageDoc[];
  folders: FolderDoc[];
  activePageId: string | null;
  activePage: PageDoc | null;
  themeMode: ThemeMode;
  resolvedTheme: 'light' | 'dark';
  authError: string | null;
  hasLocalDraftsToImport: boolean;
  secretUnlocked: boolean;
  reminders: ReminderEntry[];
  dueReminderBanner: ReminderEntry | null;
  unlockSecret: (password: string) => boolean;
  lockSecret: () => void;
  setActivePageId: (id: string | null) => void;
  setThemeMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  importLocalDraftsToCloud: () => Promise<void>;
  dismissLocalDraftsImport: () => void;
  createFolder: (name: string, parentId?: string) => string;
  renameFolder: (folderId: string, name: string) => void;
  moveFolder: (folderId: string, newParentId: string) => boolean;
  setFolderOrder: (folderId: string, order: number) => void;
  deleteFolder: (folderId: string) => void;
  movePageToFolder: (pageId: string, targetFolderId: string) => void;
  nestPage: (pageId: string, newParentId: string) => boolean;
  importContent: (result: ImportResult, targetFolderId: string) => void;
  restoreBackup: (plan: RestorePlan) => Promise<void>;
  createPage: (options?: CreatePageOptions) => string;
  createFromTemplate: (templateId: string, folderId?: string) => string;
  openTodayJournal: () => void;
  renamePage: (pageId: string, title: string) => void;
  duplicatePage: (pageId: string) => string | null;
  updatePageTitle: (pageId: string, title: string) => void;
  updatePageHtml: (pageId: string, html: string) => void;
  updatePageAppearance: (
    pageId: string,
    patch: { icon?: string; cover?: string; fontStyle?: FontStyle; fullWidth?: boolean }
  ) => void;
  updatePageMeta: (pageId: string, patch: { order?: number; isFavorite?: boolean }) => void;
  trashPage: (pageId: string) => void;
  restorePage: (pageId: string) => void;
  deletePagesPermanently: (pageIds: string[]) => void;
  emptyTrash: () => void;
  addReminder: (pageId: string, at: number, label: string) => void;
  removeReminder: (pageId: string, reminderId: string) => void;
  snoozeReminder: (pageId: string, reminderId: string, minutes: number) => void;
  dismissDueReminderBanner: () => void;
  flushPendingEdits: () => void;
  registerBeforeFlush: (fn: () => void) => () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const LAST_PAGE_KEY = 'folio_last_page_v1';
const PROFILE_OK_KEY = 'folio_profile_ok_v1_';
const SAVE_DEBOUNCE_MS = 1200;
const SAVE_MAX_WAIT_MS = 6000;

function toMillis(val: unknown, fallback: number): number {
  if (!val) return fallback;
  if (typeof val === 'number') return val;
  if (typeof (val as Timestamp)?.toMillis === 'function') return (val as Timestamp).toMillis();
  return fallback;
}

/** Order-independent signature of a page's saved content. */
function contentSig(title: string, blocks: BlockItem[]): string {
  return JSON.stringify([
    title,
    blocks.map((b) => [b.id, b.type, b.content, b.color, b.checked, b.indent, b.reminderAt ?? null, b.reminderFired ?? null, b.reminderLabel ?? null]),
  ]);
}

function samePage(a: PageDoc, b: PageDoc): boolean {
  return (
    a.title === b.title &&
    a.icon === b.icon &&
    a.cover === b.cover &&
    a.parentId === b.parentId &&
    (a.folderId || '') === (b.folderId || '') &&
    a.fontStyle === b.fontStyle &&
    a.fullWidth === b.fullWidth &&
    a.isFavorite === b.isFavorite &&
    a.isTrashed === b.isTrashed &&
    a.order === b.order &&
    a.updatedAtMs === b.updatedAtMs &&
    (a.blocks === b.blocks || (a.blocks.length === b.blocks.length && a.blocks.every((x, i) => x === b.blocks[i] || (x.id === b.blocks[i].id && x.content === b.blocks[i].content && x.reminderAt === b.blocks[i].reminderAt && x.reminderFired === b.blocks[i].reminderFired))))
  );
}

function isPermissionError(error: unknown): boolean {
  return String((error as { code?: string } | null)?.code || '').includes('permission-denied');
}

interface PendingPatch {
  title?: string;
  blocks?: BlockItem[];
  ts: number;
}

function folderWriteData(f: FolderDoc, uid: string) {
  const clean = sanitizeFolderFields(f);
  return {
    id: f.id,
    ownerId: uid,
    name: clean.name,
    icon: clean.icon,
    order: clean.order,
    // Only include parentId for nested folders, so top-level folders also work with older rules.
    ...(clean.parentId ? { parentId: clean.parentId } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function pageWriteData(p: PageDoc, uid: string) {
  const clean = sanitizePageFields(p);
  return { id: p.id, ownerId: uid, ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
}

/** Commits many writes in Firestore-sized batches without blocking the UI. */
function commitInBatches(
  ops: Array<{ kind: 'set' | 'update' | 'delete'; ref: DocumentReference; data?: Record<string, unknown> }>,
  onError: (error: unknown) => void
) {
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) {
      if (op.kind === 'set') batch.set(op.ref, op.data!);
      else if (op.kind === 'update') batch.update(op.ref, op.data!);
      else batch.delete(op.ref);
    }
    batch.commit().catch(onError);
  }
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isOnline = useOnlineStatus();
  const prefs = usePrefs();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [allPages, setAllPages] = useState<PageDoc[]>([]);
  const [folders, setFolders] = useState<FolderDoc[]>([]);
  const [pagesLoading, setPagesLoading] = useState(true);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [dirtyCount, setDirtyCount] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [hasLocalDraftsToImport, setHasLocalDraftsToImport] = useState(false);
  const [dueReminderBanner, setDueReminderBanner] = useState<ReminderEntry | null>(null);
  const [systemDark, setSystemDark] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
  );
  const [secretUnlocked, setSecretUnlocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(SECRET_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [activePageId, setActivePageIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_PAGE_KEY);
    } catch {
      return null;
    }
  });

  const userRef = useRef<User | null>(null);
  userRef.current = user;
  const pagesRef = useRef<PageDoc[]>(allPages);
  pagesRef.current = allPages;
  const foldersRef = useRef<FolderDoc[]>(folders);
  foldersRef.current = folders;
  const secretUnlockedRef = useRef(secretUnlocked);
  secretUnlockedRef.current = secretUnlocked;
  const localLoadedRef = useRef(false);
  const pendingRef = useRef<Map<string, PendingPatch>>(new Map());
  const timersRef = useRef<Map<string, { debounce: ReturnType<typeof setTimeout>; first: number }>>(new Map());
  const syncedSigRef = useRef<Map<string, string>>(new Map());
  const recoveredScopesRef = useRef<Set<string>>(new Set());
  const beforeFlushRef = useRef<Set<() => void>>(new Set());
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const profileCheckedRef = useRef<string | null>(null);

  const scope = () => (userRef.current ? userRef.current.uid : 'local');

  // ---------------------------------------------------------------------------
  // Theme
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const resolvedTheme: 'light' | 'dark' =
    prefs.themeMode === 'system' ? (systemDark ? 'dark' : 'light') : prefs.themeMode;
  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolvedTheme === 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', resolvedTheme === 'dark' ? '#191919' : '#ffffff');
  }, [resolvedTheme]);
  const setThemeMode = useCallback((mode: ThemeMode) => setPrefs({ themeMode: mode }), []);
  const toggleTheme = useCallback(
    () => setPrefs((p) => ({ themeMode: (p.themeMode === 'system' ? (systemDark ? 'dark' : 'light') : p.themeMode) === 'dark' ? 'light' : 'dark' })),
    [systemDark]
  );

  // ---------------------------------------------------------------------------
  // Local (guest) persistence
  // ---------------------------------------------------------------------------
  const persistLocal = useCallback((nextPages: PageDoc[], nextFolders: FolderDoc[]) => {
    if (userRef.current || !localLoadedRef.current) return;
    markLocalDirty();
    const savedAt = Date.now();
    scheduleSaveLocalWorkspace(nextPages, nextFolders, () => {
      const box = readOutbox('local');
      for (const id of Object.keys(box)) outboxRemove('local', id, savedAt);
    });
  }, []);

  /** Applies a change to the page list (and persists it in guest mode). */
  const mutatePages = useCallback(
    (updater: (prev: PageDoc[]) => PageDoc[]) => {
      const next = updater(pagesRef.current);
      pagesRef.current = next;
      setAllPages(next);
      persistLocal(next, foldersRef.current);
      return next;
    },
    [persistLocal]
  );

  const mutateFolders = useCallback(
    (updater: (prev: FolderDoc[]) => FolderDoc[]) => {
      const next = updater(foldersRef.current);
      foldersRef.current = next;
      setFolders(next);
      persistLocal(pagesRef.current, next);
      return next;
    },
    [persistLocal]
  );

  // ---------------------------------------------------------------------------
  // Navigation
  // ---------------------------------------------------------------------------
  const flushRef = useRef<() => void>(() => {});

  const setActivePageId = useCallback((id: string | null) => {
    flushRef.current();
    setActivePageIdState(id);
    try {
      if (id) localStorage.setItem(LAST_PAGE_KEY, id);
      else localStorage.removeItem(LAST_PAGE_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const visiblePages = useMemo(
    () => (secretUnlocked ? allPages : allPages.filter((p) => (p.folderId || '') !== SECRET_FOLDER_ID)),
    [allPages, secretUnlocked]
  );
  const visiblePagesRef = useRef(visiblePages);
  visiblePagesRef.current = visiblePages;

  useEffect(() => {
    if (pagesLoading) return;
    const active = visiblePages.find((p) => p.id === activePageId && !p.isTrashed);
    if (!active) {
      const first = [...visiblePages].filter((p) => !p.isTrashed).sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))[0];
      setActivePageIdState(first ? first.id : null);
    }
  }, [visiblePages, activePageId, pagesLoading]);

  // ---------------------------------------------------------------------------
  // Auth
  // ---------------------------------------------------------------------------
  useEffect(() => {
    getRedirectResult(auth).catch((error) => {
      setAuthError(describeError(error));
    });
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    void requestPersistentStorage();
    return unsub;
  }, []);

  const ensureUserProfile = useCallback(async (u: User) => {
    if (profileCheckedRef.current === u.uid) return;
    profileCheckedRef.current = u.uid;
    const okKey = PROFILE_OK_KEY + u.uid;
    try {
      if (localStorage.getItem(okKey) === '1') return;
    } catch {
      // Ignore
    }
    try {
      const userRef = doc(db, 'users', u.uid);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        try {
          localStorage.setItem(okKey, '1');
        } catch {
          // Ignore
        }
        return;
      }
      const batch = writeBatch(db);
      batch.set(userRef, {
        uid: u.uid,
        displayName: (u.displayName || 'Folio User').slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
        email: (u.email || '').slice(0, BLUEPRINT_LIMITS.EMAIL_MAX),
        photoURL: (u.photoURL || '').slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX),
        theme: 'system',
        defaultFont: 'sans',
        seededStarter: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      for (const p of buildStarterPages(u.uid)) {
        batch.set(doc(db, 'users', u.uid, 'pages', p.id), pageWriteData(p, u.uid));
      }
      await batch.commit();
      try {
        localStorage.setItem(okKey, '1');
      } catch {
        // Ignore
      }
    } catch (error) {
      profileCheckedRef.current = null;
      const code = String((error as { code?: string })?.code || '');
      if (!code.includes('unavailable')) console.warn('Profile setup failed', error);
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Crash recovery (outbox) — re-applies edits that never reached storage
  // ---------------------------------------------------------------------------
  const applyRecovered = useCallback((scopeKey: string, pagesNow: PageDoc[]) => {
    if (recoveredScopesRef.current.has(scopeKey)) return;
    recoveredScopesRef.current.add(scopeKey);
    const box = readOutbox(scopeKey);
    const ids = Object.keys(box);
    if (ids.length === 0) return;
    let recovered = 0;
    for (const id of ids) {
      const entry = box[id];
      const page = pagesNow.find((p) => p.id === id);
      if (!page) {
        outboxRemove(scopeKey, id);
        continue;
      }
      const htmlDiffers = entry.html !== undefined && entry.html !== getPageHtml(page.blocks);
      const titleDiffers = entry.title !== undefined && entry.title !== page.title;
      if (!htmlDiffers && !titleDiffers) {
        outboxRemove(scopeKey, id);
        continue;
      }
      if (entry.ts <= (page.updatedAtMs || 0) && scopeKey !== 'local') {
        // The stored copy is newer (edited on another device) — keep it.
        outboxRemove(scopeKey, id);
        continue;
      }
      recovered++;
      const patch: PendingPatch = { ts: Date.now() };
      if (titleDiffers) patch.title = entry.title;
      if (htmlDiffers) patch.blocks = buildDocBlocks(entry.html!, getPageReminders(page.blocks));
      mutatePagesRef.current((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, ...(patch.title !== undefined ? { title: patch.title } : {}), ...(patch.blocks ? { blocks: patch.blocks } : {}) }
            : p
        )
      );
      queuePatchRef.current(id, patch, true);
    }
    if (recovered > 0) toast.info(`Recovered ${recovered} unsaved ${recovered === 1 ? 'note' : 'notes'} from your last session.`);
  }, []);

  // ---------------------------------------------------------------------------
  // Data subscription
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;

    if (!user) {
      setPagesLoading(true);
      localLoadedRef.current = false;
      setHasPendingWrites(false);
      setSaveError(null);
      void loadLocalWorkspace().then(({ pages, folders: localFolders }) => {
        if (cancelled) return;
        pagesRef.current = pages;
        foldersRef.current = localFolders;
        setAllPages(pages);
        setFolders(localFolders);
        localLoadedRef.current = true;
        setPagesLoading(false);
        applyRecovered('local', pages);
      });
      return () => {
        cancelled = true;
      };
    }

    setPagesLoading(true);
    void ensureUserProfile(user);
    resumePendingUploads(user.uid);

    // Offer to upload notes written while signed out.
    if (isLocalDirty()) {
      void loadLocalWorkspace().then(({ pages }) => {
        if (!cancelled) setHasLocalDraftsToImport(pages.length > 0);
      });
    }

    const uid = user.uid;
    let firstPagesSnapshot = true;
    const serverPages = new Map<string, PageDoc>();
    const unsubPages = onSnapshot(
      query(collection(db, 'users', uid, 'pages'), where('ownerId', '==', uid)),
      { includeMetadataChanges: true },
      (snapshot) => {
        const now = Date.now();
        // Only process documents that changed: keeps big notebooks fast.
        for (const change of snapshot.docChanges({ includeMetadataChanges: true })) {
          const docSnap = change.doc;
          if (change.type === 'removed') {
            serverPages.delete(docSnap.id);
            continue;
          }
          const d = docSnap.data({ serverTimestamps: 'estimate' });
          const blocks: BlockItem[] = Array.isArray(d.blocks) ? d.blocks : [];
          const title = String(d.title || '');
          if (!docSnap.metadata.hasPendingWrites) syncedSigRef.current.set(docSnap.id, contentSig(title, blocks));
          serverPages.set(docSnap.id, {
            id: docSnap.id,
            ownerId: String(d.ownerId || uid),
            parentId: String(d.parentId || ''),
            folderId: String(d.folderId || ''),
            title,
            icon: String(d.icon || '📄'),
            cover: String(d.cover || ''),
            fontStyle: (['sans', 'serif', 'mono'].includes(d.fontStyle) ? d.fontStyle : 'sans') as FontStyle,
            fullWidth: Boolean(d.fullWidth),
            isFavorite: Boolean(d.isFavorite),
            isTrashed: Boolean(d.isTrashed),
            order: typeof d.order === 'number' ? d.order : 0,
            blocks,
            createdAtMs: toMillis(d.createdAt, now),
            updatedAtMs: toMillis(d.updatedAt, now),
          });
        }
        // Overlay edits that are still waiting to be saved.
        const prevById = new Map(pagesRef.current.map((p) => [p.id, p]));
        const merged: PageDoc[] = [];
        for (const server of serverPages.values()) {
          const local = pendingRef.current.get(server.id);
          const prev = prevById.get(server.id);
          let page = server;
          if (local) {
            page = {
              ...server,
              ...(local.title !== undefined ? { title: local.title } : {}),
              ...(local.blocks !== undefined ? { blocks: local.blocks } : {}),
            };
          }
          if (prev && samePage(prev, page)) page = prev;
          merged.push(page);
        }
        pagesRef.current = merged;
        setAllPages(merged);
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        setPagesLoading(false);
        if (firstPagesSnapshot) {
          firstPagesSnapshot = false;
          applyRecovered(uid, merged);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/pages`);
        setPagesLoading(false);
      }
    );

    const unsubFolders = onSnapshot(
      query(collection(db, 'users', uid, 'folders'), where('ownerId', '==', uid)),
      (snapshot) => {
        const next: FolderDoc[] = [];
        const now = Date.now();
        snapshot.forEach((docSnap) => {
          const d = docSnap.data({ serverTimestamps: 'estimate' });
          next.push({
            id: docSnap.id,
            ownerId: String(d.ownerId || uid),
            parentId: String(d.parentId || ''),
            name: String(d.name || 'Untitled Folder'),
            icon: String(d.icon || '📁'),
            order: typeof d.order === 'number' ? d.order : 0,
            createdAtMs: toMillis(d.createdAt, now),
            updatedAtMs: toMillis(d.updatedAt, now),
          });
        });
        foldersRef.current = next;
        setFolders(next);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/folders`)
    );

    return () => {
      cancelled = true;
      unsubPages();
      unsubFolders();
    };
  }, [authReady, user, ensureUserProfile, applyRecovered]);

  // ---------------------------------------------------------------------------
  // Saving page content (debounced, crash-safe, never blocks the UI)
  // ---------------------------------------------------------------------------
  const updateDirtyCount = () => setDirtyCount(pendingRef.current.size);

  const flushPage = useCallback((pageId: string) => {
    const timer = timersRef.current.get(pageId);
    if (timer) {
      clearTimeout(timer.debounce);
      timersRef.current.delete(pageId);
    }
    const patch = pendingRef.current.get(pageId);
    if (!patch) return;
    const u = userRef.current;
    if (!u) {
      pendingRef.current.delete(pageId);
      updateDirtyCount();
      return;
    }
    const current = pagesRef.current.find((p) => p.id === pageId);
    if (!current) {
      pendingRef.current.delete(pageId);
      outboxRemove(u.uid, pageId);
      updateDirtyCount();
      return;
    }
    const clean = sanitizePageFields({
      title: patch.title !== undefined ? patch.title : current.title,
      blocks: patch.blocks !== undefined ? patch.blocks : current.blocks,
    });
    if (estimatePageBytes(clean.title, clean.blocks) > MAX_DOC_BYTES) {
      setSaveError(
        `"${clean.title || 'Untitled'}" is too large to sync (over ~900 KB). It is saved on this device — split it into smaller notes or remove large pasted content.`
      );
      return; // keep pending + outbox, so nothing is lost
    }
    const sig = contentSig(clean.title, clean.blocks);
    pendingRef.current.delete(pageId);
    updateDirtyCount();
    if (syncedSigRef.current.get(pageId) === sig) {
      outboxRemove(u.uid, pageId, patch.ts);
      return;
    }
    const uid = u.uid;
    updateDoc(doc(db, 'users', uid, 'pages', pageId), {
      title: clean.title,
      blocks: clean.blocks,
      updatedAt: serverTimestamp(),
    })
      .then(() => {
        syncedSigRef.current.set(pageId, sig);
        if (!pendingRef.current.has(pageId)) outboxRemove(uid, pageId, patch.ts);
        setSaveError(null);
      })
      .catch((error) => {
        if (userRef.current?.uid !== uid) return;
        // Put the change back so it is retried; newer edits win if any.
        if (!pendingRef.current.has(pageId)) {
          pendingRef.current.set(pageId, patch);
          updateDirtyCount();
        }
        setSaveError(`Couldn't save "${clean.title || 'Untitled'}": ${describeError(error)} Retrying…`);
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        retryTimerRef.current = setTimeout(() => flushRef.current(), 20000);
      });
  }, []);

  const flushPendingEdits = useCallback(() => {
    for (const fn of beforeFlushRef.current) {
      try {
        fn();
      } catch {
        // Ignore
      }
    }
    for (const id of Array.from(pendingRef.current.keys())) flushPage(id);
    if (!userRef.current) void flushLocalWorkspace();
  }, [flushPage]);
  flushRef.current = flushPendingEdits;

  const registerBeforeFlush = useCallback((fn: () => void) => {
    beforeFlushRef.current.add(fn);
    return () => {
      beforeFlushRef.current.delete(fn);
    };
  }, []);

  /** Queue a content change for saving. */
  const queuePatch = useCallback(
    (pageId: string, patch: PendingPatch, immediate = false) => {
      const existing = pendingRef.current.get(pageId);
      pendingRef.current.set(pageId, { ...existing, ...patch, ts: patch.ts });
      updateDirtyCount();
      if (!userRef.current) {
        pendingRef.current.delete(pageId);
        updateDirtyCount();
        return;
      }
      const timer = timersRef.current.get(pageId);
      const first = timer?.first ?? Date.now();
      if (timer) clearTimeout(timer.debounce);
      if (immediate || Date.now() - first >= SAVE_MAX_WAIT_MS) {
        timersRef.current.delete(pageId);
        flushPage(pageId);
        return;
      }
      timersRef.current.set(pageId, { debounce: setTimeout(() => flushPage(pageId), SAVE_DEBOUNCE_MS), first });
    },
    [flushPage]
  );
  const queuePatchRef = useRef(queuePatch);
  queuePatchRef.current = queuePatch;
  const mutatePagesRef = useRef(mutatePages);
  mutatePagesRef.current = mutatePages;

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushRef.current();
    };
    const onPageHide = () => flushRef.current();
    const onOnline = () => flushRef.current();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const updatePageHtml = useCallback(
    (pageId: string, html: string) => {
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current) return;
      if (getPageHtml(current.blocks) === html) return;
      const blocks = buildDocBlocks(html, getPageReminders(current.blocks));
      const now = Date.now();
      if (!outboxPut(scope(), pageId, { html })) {
        console.warn('Outbox write failed (storage full)');
      }
      mutatePages((prev) => prev.map((p) => (p.id === pageId ? { ...p, blocks, updatedAtMs: now } : p)));
      queuePatch(pageId, { blocks, ts: now });
      void snapshotPage(pageId, current.title, html, 'auto');
    },
    [mutatePages, queuePatch]
  );

  const updatePageTitle = useCallback(
    (pageId: string, rawTitle: string) => {
      const title = rawTitle.slice(0, BLUEPRINT_LIMITS.TITLE_MAX);
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current || current.title === title) return;
      const now = Date.now();
      outboxPut(scope(), pageId, { title });
      mutatePages((prev) => prev.map((p) => (p.id === pageId ? { ...p, title, updatedAtMs: now } : p)));
      queuePatch(pageId, { title, ts: now });
    },
    [mutatePages, queuePatch]
  );

  const renamePage = useCallback(
    (pageId: string, title: string) => {
      updatePageTitle(pageId, title.trim());
      flushPage(pageId);
    },
    [updatePageTitle, flushPage]
  );

  // ---------------------------------------------------------------------------
  // Generic cloud write helpers
  // ---------------------------------------------------------------------------
  const cloudUpdatePage = useCallback((pageId: string, data: Record<string, unknown>) => {
    const u = userRef.current;
    if (!u) return;
    updateDoc(doc(db, 'users', u.uid, 'pages', pageId), { ...data, updatedAt: serverTimestamp() }).catch((error) =>
      handleFirestoreError(error, OperationType.UPDATE, `users/${u.uid}/pages/${pageId}`)
    );
  }, []);

  const writeNewContent = useCallback((newPages: PageDoc[], newFolders: FolderDoc[]) => {
    const u = userRef.current;
    if (!u) return;
    const ops = [
      ...newFolders.map((f) => ({
        kind: 'set' as const,
        ref: doc(db, 'users', u.uid, 'folders', f.id),
        data: folderWriteData(f, u.uid),
      })),
      ...newPages.map((p) => ({
        kind: 'set' as const,
        ref: doc(db, 'users', u.uid, 'pages', p.id),
        data: pageWriteData(p, u.uid),
      })),
    ];
    commitInBatches(ops, (error) => {
      if (isPermissionError(error) && newFolders.some((f) => f.parentId)) {
        toast.error(
          'Folders inside folders need the updated Firestore rules. Deploy firestore.rules (firebase deploy --only firestore:rules) and try again.'
        );
      } else handleFirestoreError(error, OperationType.WRITE, `users/${u.uid}`);
    });
  }, []);

  // ---------------------------------------------------------------------------
  // Folders
  // ---------------------------------------------------------------------------
  const createFolder = useCallback(
    (name: string, parentId = ''): string => {
      const id = createSafeId('fld');
      const maxOrder = foldersRef.current.reduce((m, f) => Math.max(m, f.order), -1);
      const validParent = parentId && foldersRef.current.some((f) => f.id === parentId) ? parentId : '';
      const now = Date.now();
      const folder: FolderDoc = {
        id,
        ownerId: userRef.current?.uid || LOCAL_OWNER,
        ...sanitizeFolderFields({ name, parentId: validParent, icon: '📁', order: maxOrder + 1 }),
        createdAtMs: now,
        updatedAtMs: now,
      };
      mutateFolders((prev) => [...prev, folder]);
      writeNewContent([], [folder]);
      return id;
    },
    [mutateFolders, writeNewContent]
  );

  const renameFolder = useCallback(
    (folderId: string, name: string) => {
      const current = foldersRef.current.find((f) => f.id === folderId);
      const clean = sanitizeFolderFields({ ...current, name });
      if (!current || clean.name === current.name) return;
      mutateFolders((prev) => prev.map((f) => (f.id === folderId ? { ...f, name: clean.name, updatedAtMs: Date.now() } : f)));
      const u = userRef.current;
      if (u) {
        updateDoc(doc(db, 'users', u.uid, 'folders', folderId), { name: clean.name, updatedAt: serverTimestamp() }).catch(
          (error) => handleFirestoreError(error, OperationType.UPDATE, `users/${u.uid}/folders/${folderId}`)
        );
      }
    },
    [mutateFolders]
  );

  const moveFolder = useCallback(
    (folderId: string, newParentId: string): boolean => {
      if (!canMoveFolder(foldersRef.current, folderId, newParentId)) {
        toast.error("A folder can't be moved inside itself.");
        return false;
      }
      const current = foldersRef.current.find((f) => f.id === folderId);
      if (!current || (current.parentId || '') === newParentId) return true;
      const prevParent = current.parentId || '';
      mutateFolders((prev) => prev.map((f) => (f.id === folderId ? { ...f, parentId: newParentId, updatedAtMs: Date.now() } : f)));
      const u = userRef.current;
      if (u) {
        updateDoc(doc(db, 'users', u.uid, 'folders', folderId), { parentId: newParentId, updatedAt: serverTimestamp() }).catch(
          (error) => {
            mutateFolders((prev) => prev.map((f) => (f.id === folderId ? { ...f, parentId: prevParent } : f)));
            if (isPermissionError(error)) {
              toast.error(
                'Moving folders inside folders needs the updated Firestore rules. Deploy firestore.rules (firebase deploy --only firestore:rules) and try again.'
              );
            } else handleFirestoreError(error, OperationType.UPDATE, `users/${u.uid}/folders/${folderId}`);
          }
        );
      }
      return true;
    },
    [mutateFolders]
  );

  const setFolderOrder = useCallback(
    (folderId: string, order: number) => {
      if (!Number.isFinite(order)) return;
      const current = foldersRef.current.find((f) => f.id === folderId);
      if (!current || current.order === order) return;
      mutateFolders((prev) => prev.map((f) => (f.id === folderId ? { ...f, order, updatedAtMs: Date.now() } : f)));
      const u = userRef.current;
      if (u) {
        updateDoc(doc(db, 'users', u.uid, 'folders', folderId), { order, updatedAt: serverTimestamp() }).catch((error) =>
          handleFirestoreError(error, OperationType.UPDATE, `users/${u.uid}/folders/${folderId}`)
        );
      }
    },
    [mutateFolders]
  );

  const deleteFolder = useCallback(
    (folderId: string) => {
      const plan = planFolderDelete(foldersRef.current, pagesRef.current, folderId);
      const childFolders = new Set(plan.folderIds);
      const childPages = new Set(plan.pageIds);
      const now = Date.now();
      mutateFolders((prev) =>
        prev.filter((f) => f.id !== folderId).map((f) => (childFolders.has(f.id) ? { ...f, parentId: plan.newParentId, updatedAtMs: now } : f))
      );
      mutatePages((prev) => prev.map((p) => (childPages.has(p.id) ? { ...p, folderId: plan.newParentId, updatedAtMs: now } : p)));
      const u = userRef.current;
      if (!u) return;
      commitInBatches(
        [
          { kind: 'delete', ref: doc(db, 'users', u.uid, 'folders', folderId) },
          ...plan.folderIds.map((id) => ({
            kind: 'update' as const,
            ref: doc(db, 'users', u.uid, 'folders', id),
            data: { parentId: plan.newParentId, updatedAt: serverTimestamp() },
          })),
          ...plan.pageIds.map((id) => ({
            kind: 'update' as const,
            ref: doc(db, 'users', u.uid, 'pages', id),
            data: { folderId: plan.newParentId, updatedAt: serverTimestamp() },
          })),
        ],
        (error) => handleFirestoreError(error, OperationType.DELETE, `users/${u.uid}/folders/${folderId}`)
      );
    },
    [mutateFolders, mutatePages]
  );

  // ---------------------------------------------------------------------------
  // Pages: create / move / nest
  // ---------------------------------------------------------------------------
  const createPage = useCallback(
    (options?: CreatePageOptions): string => {
      const id = createSafeId('pg');
      const maxOrder = pagesRef.current.reduce((m, p) => Math.max(m, p.order), -1);
      let folderId = options?.folderId || '';
      if (!options?.folderId && options?.parentId) {
        folderId = pagesRef.current.find((p) => p.id === options.parentId)?.folderId || '';
      }
      const now = Date.now();
      const clean = sanitizePageFields({
        parentId: options?.parentId || '',
        folderId,
        title: options?.title ?? '',
        icon: options?.icon ?? '📄',
        order: maxOrder + 1,
        blocks: buildDocBlocks(options?.html || '<p></p>', []),
      });
      const page: PageDoc = { id, ownerId: userRef.current?.uid || LOCAL_OWNER, ...clean, createdAtMs: now, updatedAtMs: now };
      mutatePages((prev) => [...prev, page]);
      writeNewContent([page], []);
      if (options?.navigate !== false) setActivePageId(id);
      return id;
    },
    [mutatePages, writeNewContent, setActivePageId]
  );

  const createFromTemplate = useCallback(
    (templateId: string, folderId = ''): string => {
      const tpl = PAGE_TEMPLATES.find((t) => t.id === templateId) || PAGE_TEMPLATES[0];
      return createPage({ title: tpl.title(), icon: tpl.icon, html: tpl.html(), folderId });
    },
    [createPage]
  );

  const openTodayJournal = useCallback(() => {
    const title = journalTitle();
    const existing = pagesRef.current.find((p) => !p.isTrashed && p.title === title && p.icon === '📓');
    if (existing) {
      setActivePageId(existing.id);
      return;
    }
    const journal = foldersRef.current.find((f) => f.name === 'Journal' && !f.parentId);
    const folderId = journal ? journal.id : createFolder('Journal');
    createFromTemplate('journal', folderId);
  }, [createFolder, createFromTemplate, setActivePageId]);

  const movePageToFolder = useCallback(
    (pageId: string, targetFolderId: string) => {
      const { movedIds, clearRootParent, updatedPages } = computeRecursiveFolderMove(pagesRef.current, pageId, targetFolderId);
      mutatePages(() => updatedPages);
      const u = userRef.current;
      if (!u) return;
      commitInBatches(
        Array.from(movedIds).map((id) => ({
          kind: 'update' as const,
          ref: doc(db, 'users', u.uid, 'pages', id),
          data: {
            folderId: targetFolderId,
            ...(id === pageId && clearRootParent ? { parentId: '' } : {}),
            updatedAt: serverTimestamp(),
          },
        })),
        (error) => handleFirestoreError(error, OperationType.UPDATE, `users/${u.uid}/pages/${pageId}`)
      );
    },
    [mutatePages]
  );

  const nestPage = useCallback(
    (pageId: string, newParentId: string): boolean => {
      const pages = pagesRef.current;
      if (!canNestPage(pages, pageId, newParentId)) {
        toast.error("A page can't be moved inside itself.");
        return false;
      }
      const page = pages.find((p) => p.id === pageId);
      if (!page) return false;
      const parent = newParentId ? pages.find((p) => p.id === newParentId) : null;
      const targetFolder = parent ? parent.folderId || '' : page.folderId || '';
      const descendants = new Set(collectPageDescendantIds(pages, pageId));
      const now = Date.now();
      mutatePages((prev) =>
        prev.map((p) => {
          if (p.id === pageId) return { ...p, parentId: newParentId, folderId: targetFolder, updatedAtMs: now };
          if (descendants.has(p.id)) return { ...p, folderId: targetFolder, updatedAtMs: now };
          return p;
        })
      );
      const u = userRef.current;
      if (u) {
        commitInBatches(
          [
            {
              kind: 'update' as const,
              ref: doc(db, 'users', u.uid, 'pages', pageId),
              data: { parentId: newParentId, folderId: targetFolder, updatedAt: serverTimestamp() },
            },
            ...Array.from(descendants).map((id) => ({
              kind: 'update' as const,
              ref: doc(db, 'users', u.uid, 'pages', id),
              data: { folderId: targetFolder, updatedAt: serverTimestamp() },
            })),
          ],
          (error) => handleFirestoreError(error, OperationType.UPDATE, `users/${u.uid}/pages/${pageId}`)
        );
      }
      return true;
    },
    [mutatePages]
  );

  const importContent = useCallback(
    (result: ImportResult, targetFolderId: string) => {
      if (result.pages.length === 0 && result.folders.length === 0) return;
      const uid = userRef.current?.uid || LOCAL_OWNER;
      const folderIds = new Set(foldersRef.current.map((f) => f.id));
      const newFolders = result.folders.map((f) => ({ ...f, ownerId: uid }));
      for (const f of newFolders) folderIds.add(f.id);
      const newPages = result.pages.map((p) => ({
        ...p,
        ownerId: uid,
        folderId: p.folderId && (folderIds.has(p.folderId) || p.folderId === SECRET_FOLDER_ID) ? p.folderId : targetFolderId,
      }));
      mutateFolders((prev) => [...prev, ...newFolders]);
      mutatePages((prev) => [...prev, ...newPages]);
      writeNewContent(newPages, newFolders);
      const first = newPages.find((p) => !p.parentId) || newPages[0];
      if (first) setActivePageId(first.id);
    },
    [mutateFolders, mutatePages, writeNewContent, setActivePageId]
  );

  const restoreBackup = useCallback(
    async (plan: RestorePlan) => {
      const uid = userRef.current?.uid || null;
      // Attachments first (saved on this device immediately, uploaded in the background).
      const idMap = new Map<string, string>();
      for (const att of plan.attachments) {
        try {
          const saved = await saveAttachment({
            uid,
            pageId: plan.pages[0]?.id || 'restore',
            kind: att.kind,
            file: att.blob,
            fileName: att.fileName,
          });
          idMap.set(att.newId, saved.attachmentId);
        } catch {
          // Skip attachments that can't be stored.
        }
      }
      const pages = plan.pages.map((p) => {
        let html = getPageHtml(p.blocks);
        for (const [planned, real] of idMap) html = html.split(`data-attachment-id="${planned}"`).join(`data-attachment-id="${real}"`);
        return { ...p, blocks: buildDocBlocks(html, getPageReminders(p.blocks)) };
      });
      importContent({ pages, folders: plan.folders, skipped: [] }, '');
    },
    [importContent]
  );

  const duplicatePage = useCallback(
    (pageId: string): string | null => {
      const source = pagesRef.current.find((p) => p.id === pageId);
      if (!source) return null;
      return createPage({
        parentId: source.parentId,
        folderId: source.folderId,
        title: source.title ? `${source.title} (copy)` : 'Untitled (copy)',
        icon: source.icon,
        html: getPageHtml(source.blocks),
      });
    },
    [createPage]
  );

  const updatePageAppearance = useCallback(
    (pageId: string, patch: { icon?: string; cover?: string; fontStyle?: FontStyle; fullWidth?: boolean }) => {
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current) return;
      const merged = sanitizePageFields({ ...current, ...patch });
      mutatePages((prev) =>
        prev.map((p) =>
          p.id === pageId
            ? { ...p, icon: merged.icon, cover: merged.cover, fontStyle: merged.fontStyle, fullWidth: merged.fullWidth, updatedAtMs: Date.now() }
            : p
        )
      );
      cloudUpdatePage(pageId, { icon: merged.icon, cover: merged.cover, fontStyle: merged.fontStyle, fullWidth: merged.fullWidth });
    },
    [mutatePages, cloudUpdatePage]
  );

  const updatePageMeta = useCallback(
    (pageId: string, patch: { order?: number; isFavorite?: boolean }) => {
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current) return;
      const order = typeof patch.order === 'number' && Number.isFinite(patch.order) ? patch.order : current.order;
      const isFavorite = patch.isFavorite !== undefined ? patch.isFavorite : current.isFavorite;
      mutatePages((prev) => prev.map((p) => (p.id === pageId ? { ...p, order, isFavorite } : p)));
      cloudUpdatePage(pageId, { order, isFavorite });
    },
    [mutatePages, cloudUpdatePage]
  );

  // ---------------------------------------------------------------------------
  // Trash
  // ---------------------------------------------------------------------------
  const setTrashed = useCallback(
    (ids: string[], value: boolean) => {
      if (ids.length === 0) return;
      const set = new Set(ids);
      mutatePages((prev) => prev.map((p) => (set.has(p.id) ? { ...p, isTrashed: value } : p)));
      const u = userRef.current;
      if (!u) return;
      commitInBatches(
        ids.map((id) => ({
          kind: 'update' as const,
          ref: doc(db, 'users', u.uid, 'pages', id),
          data: { isTrashed: value, updatedAt: serverTimestamp() },
        })),
        (error) => handleFirestoreError(error, OperationType.UPDATE, `users/${u.uid}/pages`)
      );
    },
    [mutatePages]
  );

  const trashPage = useCallback(
    (pageId: string) => {
      flushPage(pageId);
      const pages = pagesRef.current;
      const ids = [pageId, ...collectPageDescendantIds(pages, pageId)].filter((id) => {
        const p = pages.find((x) => x.id === id);
        return p && !p.isTrashed;
      });
      setTrashed(ids, true);
    },
    [flushPage, setTrashed]
  );

  const restorePage = useCallback(
    (pageId: string) => {
      const pages = pagesRef.current;
      const ids = [pageId, ...collectPageDescendantIds(pages, pageId)].filter((id) => pages.find((x) => x.id === id)?.isTrashed);
      setTrashed(ids, false);
    },
    [setTrashed]
  );

  const deletePagesPermanently = useCallback(
    (pageIds: string[]) => {
      const pages = pagesRef.current;
      const all = new Set<string>();
      for (const id of pageIds) {
        all.add(id);
        for (const d of collectPageDescendantIds(pages, id)) all.add(d);
      }
      if (all.size === 0) return;
      // Attachments only used by the deleted pages are removed too.
      const used = new Set<string>();
      for (const p of pages) if (!all.has(p.id)) for (const a of extractAttachmentIds(getPageHtml(p.blocks))) used.add(a);
      const orphanAttachments = new Set<string>();
      for (const p of pages) {
        if (!all.has(p.id)) continue;
        for (const a of extractAttachmentIds(getPageHtml(p.blocks))) if (!used.has(a)) orphanAttachments.add(a);
        for (const b of p.blocks) if (b.attachmentId && !used.has(b.attachmentId)) orphanAttachments.add(b.attachmentId);
      }
      for (const id of all) {
        pendingRef.current.delete(id);
        const t = timersRef.current.get(id);
        if (t) clearTimeout(t.debounce);
        timersRef.current.delete(id);
        outboxRemove(scope(), id);
        void deleteVersionsForPage(id);
        void cancelNativeApkNotification(id);
      }
      updateDirtyCount();
      mutatePages((prev) => prev.filter((p) => !all.has(p.id)));
      const u = userRef.current;
      for (const att of orphanAttachments) void removeAttachment(u ? u.uid : null, att);
      if (!u) return;
      commitInBatches(
        Array.from(all).map((id) => ({ kind: 'delete' as const, ref: doc(db, 'users', u.uid, 'pages', id) })),
        (error) => handleFirestoreError(error, OperationType.DELETE, `users/${u.uid}/pages`)
      );
    },
    [mutatePages]
  );

  const emptyTrash = useCallback(() => {
    deletePagesPermanently(visiblePagesRef.current.filter((p) => p.isTrashed).map((p) => p.id));
  }, [deletePagesPermanently]);

  // ---------------------------------------------------------------------------
  // Reminders (page level)
  // ---------------------------------------------------------------------------
  const setPageReminders = useCallback(
    (pageId: string, reminders: PageReminder[]) => {
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current) return;
      const blocks = withReminders(current.blocks, reminders);
      mutatePages((prev) => prev.map((p) => (p.id === pageId ? { ...p, blocks } : p)));
      queuePatch(pageId, { blocks, ts: Date.now() }, true);
    },
    [mutatePages, queuePatch]
  );

  const addReminder = useCallback(
    (pageId: string, at: number, label: string) => {
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current || !Number.isFinite(at)) return;
      const reminder: PageReminder = {
        id: createSafeId('rem'),
        at,
        fired: false,
        label: label.trim().slice(0, BLUEPRINT_LIMITS.REMINDER_LABEL_MAX),
      };
      setPageReminders(pageId, [...getPageReminders(current.blocks), reminder]);
      void scheduleNativeApkNotification(reminder.id, current.title || 'Folio reminder', reminder.label || 'Reminder', at);
    },
    [setPageReminders]
  );

  const removeReminder = useCallback(
    (pageId: string, reminderId: string) => {
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current) return;
      setPageReminders(pageId, getPageReminders(current.blocks).filter((r) => r.id !== reminderId));
      void cancelNativeApkNotification(reminderId);
    },
    [setPageReminders]
  );

  const snoozeReminder = useCallback(
    (pageId: string, reminderId: string, minutes: number) => {
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current) return;
      const at = Date.now() + minutes * 60000;
      setPageReminders(
        pageId,
        getPageReminders(current.blocks).map((r) => (r.id === reminderId ? { ...r, at, fired: false } : r))
      );
      setDueReminderBanner(null);
      const r = getPageReminders(current.blocks).find((x) => x.id === reminderId);
      void scheduleNativeApkNotification(reminderId, current.title || 'Folio reminder', r?.label || 'Reminder', at);
    },
    [setPageReminders]
  );

  const dismissDueReminderBanner = useCallback(() => setDueReminderBanner(null), []);

  useEffect(() => {
    const check = () => {
      const now = Date.now();
      for (const page of pagesRef.current) {
        if (page.isTrashed) continue;
        if ((page.folderId || '') === SECRET_FOLDER_ID && !secretUnlockedRef.current) continue;
        const reminders = getPageReminders(page.blocks);
        const due = reminders.filter((r) => !r.fired && r.at <= now);
        if (due.length === 0) continue;
        setPageReminders(
          page.id,
          reminders.map((r) => (due.some((d) => d.id === r.id) ? { ...r, fired: true } : r))
        );
        for (const r of due) {
          const entry: ReminderEntry = {
            pageId: page.id,
            pageTitle: page.title || 'Untitled',
            pageIcon: page.icon || '📄',
            reminderId: r.id,
            label: r.label || page.title || 'Reminder',
            reminderAt: r.at,
            reminderFired: true,
          };
          setDueReminderBanner(entry);
          void triggerReminderNotification(`${entry.pageIcon} ${entry.pageTitle}`, entry.label, `folio-rem-${r.id}`);
        }
      }
    };
    const start = setTimeout(check, 3000);
    const timer = setInterval(check, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [setPageReminders]);

  const reminders = useMemo(() => {
    const out: ReminderEntry[] = [];
    for (const page of visiblePages) {
      if (page.isTrashed) continue;
      for (const r of getPageReminders(page.blocks)) {
        out.push({
          pageId: page.id,
          pageTitle: page.title || 'Untitled',
          pageIcon: page.icon || '📄',
          reminderId: r.id,
          label: r.label,
          reminderAt: r.at,
          reminderFired: r.fired,
        });
      }
    }
    return out.sort((a, b) => a.reminderAt - b.reminderAt);
  }, [visiblePages]);

  // ---------------------------------------------------------------------------
  // Account
  // ---------------------------------------------------------------------------
  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    flushRef.current();
    await flushLocalWorkspace();
    try {
      const standalone =
        window.matchMedia?.('(display-mode: standalone)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (standalone || mobile) await signInWithRedirect(auth, googleProvider);
      else await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = String((error as { code?: string })?.code || '');
      if (!code.includes('popup-closed-by-user') && !code.includes('cancelled-popup-request')) {
        setAuthError(describeError(error));
      }
    }
  }, []);

  const signOutUser = useCallback(async () => {
    flushRef.current();
    if (pendingRef.current.size > 0) {
      toast.info('Some changes are still waiting to sync. They will upload the next time you sign in.');
    }
    pendingRef.current.clear();
    for (const t of timersRef.current.values()) clearTimeout(t.debounce);
    timersRef.current.clear();
    updateDirtyCount();
    profileCheckedRef.current = null;
    recoveredScopesRef.current.clear();
    try {
      await signOut(auth);
    } catch (error) {
      toast.error(describeError(error));
    }
  }, []);

  const importLocalDraftsToCloud = useCallback(async () => {
    const u = userRef.current;
    if (!u) return;
    const { pages: localPages, folders: localFolders } = await loadLocalWorkspace();
    const folderMap = new Map(localFolders.map((f) => [f.id, createSafeId('fld')]));
    const pageMap = new Map(localPages.map((p) => [p.id, createSafeId('pg')]));
    const baseOrder = pagesRef.current.reduce((m, p) => Math.max(m, p.order), -1) + 1;
    const newFolders: FolderDoc[] = localFolders.map((f, i) => ({
      ...f,
      id: folderMap.get(f.id)!,
      ownerId: u.uid,
      parentId: f.parentId && folderMap.has(f.parentId) ? folderMap.get(f.parentId)! : '',
      order: baseOrder + i,
    }));
    const newPages: PageDoc[] = localPages.map((p, i) => {
      let html = getPageHtml(p.blocks);
      for (const [oldId, newId] of pageMap) html = html.split(`folio://page/${oldId}"`).join(`folio://page/${newId}"`);
      return {
        ...p,
        id: pageMap.get(p.id)!,
        ownerId: u.uid,
        parentId: p.parentId && pageMap.has(p.parentId) ? pageMap.get(p.parentId)! : '',
        folderId:
          p.folderId === SECRET_FOLDER_ID ? SECRET_FOLDER_ID : p.folderId && folderMap.has(p.folderId) ? folderMap.get(p.folderId)! : '',
        order: baseOrder + localFolders.length + i,
        blocks: buildDocBlocks(html, getPageReminders(p.blocks)),
      };
    });
    mutateFolders((prev) => [...prev, ...newFolders]);
    mutatePages((prev) => [...prev, ...newPages]);
    writeNewContent(newPages, newFolders);
    // Images saved on this device keep their ids; upload them in the background.
    for (const p of newPages) {
      for (const attId of extractAttachmentIds(getPageHtml(p.blocks))) {
        void getLocalBlobRecord(attId)
          .then((rec) =>
            rec
              ? uploadBlobToFirestore({
                  uid: u.uid,
                  pageId: p.id,
                  attachmentId: attId,
                  kind: rec.kind,
                  fileName: rec.fileName,
                  mimeType: rec.mimeType,
                  blob: rec.blob,
                })
              : undefined
          )
          .catch(() => undefined);
      }
    }
    clearLocalDirty();
    setHasLocalDraftsToImport(false);
    toast.success(`Imported ${newPages.length} ${newPages.length === 1 ? 'note' : 'notes'} to your account.`);
  }, [mutateFolders, mutatePages, writeNewContent]);

  const dismissLocalDraftsImport = useCallback(() => {
    // The device notes are kept (visible again when signed out); we only stop asking.
    clearLocalDirty();
    setHasLocalDraftsToImport(false);
  }, []);

  const unlockSecret = useCallback((password: string): boolean => {
    if (password !== SECRET_PASSWORD) return false;
    setSecretUnlocked(true);
    try {
      sessionStorage.setItem(SECRET_SESSION_KEY, '1');
    } catch {
      // Ignore
    }
    return true;
  }, []);

  const lockSecret = useCallback(() => {
    setSecretUnlocked(false);
    try {
      sessionStorage.removeItem(SECRET_SESSION_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const syncStatus: SyncStatus = useMemo(() => {
    if (!user) return 'local-only';
    if (saveError) return 'error';
    const busy = hasPendingWrites || dirtyCount > 0;
    if (!isOnline) return busy ? 'offline-pending' : 'offline-synced';
    return busy ? 'syncing' : 'synced';
  }, [user, isOnline, hasPendingWrites, dirtyCount, saveError]);

  const activePage = useMemo(
    () => visiblePages.find((p) => p.id === activePageId && !p.isTrashed) || null,
    [visiblePages, activePageId]
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      authReady,
      user,
      isCloudMode: Boolean(user),
      isOnline,
      syncStatus,
      saveError,
      pagesLoading,
      pages: visiblePages,
      folders,
      activePageId,
      activePage,
      themeMode: prefs.themeMode,
      resolvedTheme,
      authError,
      hasLocalDraftsToImport,
      secretUnlocked,
      reminders,
      dueReminderBanner,
      unlockSecret,
      lockSecret,
      setActivePageId,
      setThemeMode,
      toggleTheme,
      signInWithGoogle,
      signOutUser,
      importLocalDraftsToCloud,
      dismissLocalDraftsImport,
      createFolder,
      renameFolder,
      moveFolder,
      setFolderOrder,
      deleteFolder,
      movePageToFolder,
      nestPage,
      importContent,
      restoreBackup,
      createPage,
      createFromTemplate,
      openTodayJournal,
      renamePage,
      duplicatePage,
      updatePageTitle,
      updatePageHtml,
      updatePageAppearance,
      updatePageMeta,
      trashPage,
      restorePage,
      deletePagesPermanently,
      emptyTrash,
      addReminder,
      removeReminder,
      snoozeReminder,
      dismissDueReminderBanner,
      flushPendingEdits,
      registerBeforeFlush,
    }),
    [
      authReady,
      user,
      isOnline,
      syncStatus,
      saveError,
      pagesLoading,
      visiblePages,
      folders,
      activePageId,
      activePage,
      prefs.themeMode,
      resolvedTheme,
      authError,
      hasLocalDraftsToImport,
      secretUnlocked,
      reminders,
      dueReminderBanner,
      unlockSecret,
      lockSecret,
      setActivePageId,
      setThemeMode,
      toggleTheme,
      signInWithGoogle,
      signOutUser,
      importLocalDraftsToCloud,
      dismissLocalDraftsImport,
      createFolder,
      renameFolder,
      moveFolder,
      setFolderOrder,
      deleteFolder,
      movePageToFolder,
      nestPage,
      importContent,
      restoreBackup,
      createPage,
      createFromTemplate,
      openTodayJournal,
      renamePage,
      duplicatePage,
      updatePageTitle,
      updatePageHtml,
      updatePageAppearance,
      updatePageMeta,
      trashPage,
      restorePage,
      deletePagesPermanently,
      emptyTrash,
      addReminder,
      removeReminder,
      snoozeReminder,
      dismissDueReminderBanner,
      flushPendingEdits,
      registerBeforeFlush,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
