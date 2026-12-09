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
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { getLocalBlobRecord, uploadBlobToFirestore } from '../lib/attachmentStorage';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { computeRecursiveFolderMove } from '../lib/folderZipIO';
import {
  clearLocalFolders,
  clearLocalPages,
  loadLocalFolders,
  loadLocalPages,
  saveLocalFolders,
  saveLocalPages,
} from '../lib/localDraftStorage';
import {
  cancelNativeApkNotification,
  scheduleNativeApkNotification,
  triggerReminderNotification,
} from '../lib/reminderNotifier';
import { SECRET_FOLDER_ID, SECRET_PASSWORD, SECRET_SESSION_KEY } from '../lib/secretFolder';
import { buildStarterPages } from '../lib/starterPages';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  BLUEPRINT_LIMITS,
  createEmptyBlock,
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
  blockId: string;
  blockContent: string;
  reminderAt: number;
  reminderFired: boolean;
  reminderLabel?: string;
}

interface WorkspaceContextValue {
  authReady: boolean;
  user: User | null;
  isCloudMode: boolean;
  isOnline: boolean;
  syncStatus: SyncStatus;
  pendingCount: number;
  pagesLoading: boolean;
  pages: PageDoc[];
  folders: FolderDoc[];
  activePageId: string | null;
  activePage: PageDoc | null;
  theme: 'light' | 'dark';
  authError: string | null;
  hasLocalDraftsToImport: boolean;
  secretUnlocked: boolean;
  unlockSecret: (password: string) => boolean;
  lockSecret: () => void;
  reminders: ReminderEntry[];
  dueReminderBanner: ReminderEntry | null;
  setActivePageId: (id: string) => void;
  toggleTheme: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  importLocalDraftsToCloud: () => Promise<void>;
  dismissLocalDraftsImport: () => void;
  createFolder: (name: string, icon?: string) => Promise<string>;
  renameFolder: (folderId: string, name: string, icon?: string) => Promise<void>;
  deleteFolder: (folderId: string) => Promise<void>;
  movePageToFolder: (pageId: string, targetFolderId: string) => Promise<void>;
  importPagesToFolder: (importedPages: PageDoc[], targetFolderId: string) => Promise<void>;
  createPage: (options?: {
    parentId?: string;
    folderId?: string;
    title?: string;
    icon?: string;
    navigate?: boolean;
  }) => Promise<string>;
  renamePage: (pageId: string, title: string) => Promise<void>;
  duplicatePage: (pageId: string) => Promise<string | null>;
  updatePageContent: (pageId: string, patch: { title?: string; blocks?: BlockItem[] }) => void;
  updatePageAppearance: (
    pageId: string,
    patch: { icon?: string; cover?: string; fontStyle?: FontStyle; fullWidth?: boolean }
  ) => Promise<void>;
  updatePageMeta: (
    pageId: string,
    patch: { parentId?: string; folderId?: string; order?: number; isFavorite?: boolean }
  ) => Promise<void>;
  trashPage: (pageId: string) => Promise<void>;
  restorePage: (pageId: string) => Promise<void>;
  deletePagePermanently: (pageId: string) => Promise<void>;
  setBlockReminder: (
    pageId: string,
    blockId: string,
    reminderAt: number | null,
    reminderLabel?: string
  ) => Promise<void>;
  snoozeBlockReminder: (pageId: string, blockId: string, minutes: number) => Promise<void>;
  dismissDueReminderBanner: () => void;
  flushPendingEdits: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const THEME_KEY = 'folio_theme_v1';
const LAST_PAGE_KEY = 'folio_last_page_v1';
const PROFILE_OK_KEY = 'folio_profile_ok_v1_';
// Free-tier friendly: batch keystrokes into one write every few seconds.
const SAVE_DEBOUNCE_MS = 3000;

function toMillis(val: unknown): number {
  if (!val) return Date.now();
  if (typeof val === 'number') return val;
  if (typeof (val as Timestamp)?.toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [pages, setPages] = useState<PageDoc[]>(() => loadLocalPages());
  const [folders, setFolders] = useState<FolderDoc[]>(() => loadLocalFolders());
  const [pagesLoading, setPagesLoading] = useState(true);
  const [secretUnlocked, setSecretUnlocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(SECRET_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const secretUnlockedRef = useRef(secretUnlocked);
  secretUnlockedRef.current = secretUnlocked;
  const [activePageId, setActivePageIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_PAGE_KEY);
    } catch {
      return null;
    }
  });

  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [pendingDocIds, setPendingDocIds] = useState<Set<string>>(new Set());
  const [hasLocalDraftsToImport, setHasLocalDraftsToImport] = useState(false);
  const [dueReminderBanner, setDueReminderBanner] = useState<ReminderEntry | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore
    }
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  });

  const seedingUidRef = useRef<string | null>(null);
  const dirtyTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingPatchesRef = useRef<Map<string, { title?: string; blocks?: BlockItem[] }>>(new Map());
  // Last title+blocks known to be in Firestore, per page; lets us skip no-op writes.
  const syncedSigRef = useRef<Map<string, string>>(new Map());
  const pagesRef = useRef<PageDoc[]>(pages);
  pagesRef.current = pages;
  const foldersRef = useRef<FolderDoc[]>(folders);
  foldersRef.current = folders;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  const flushRef = useRef<() => Promise<void>>(async () => {});

  const setActivePageId = useCallback((id: string) => {
    void flushRef.current();
    setActivePageIdState(id);
    try {
      localStorage.setItem(LAST_PAGE_KEY, id);
    } catch {
      // Ignore
    }
  }, []);

  const visiblePages = useMemo(
    () =>
      secretUnlocked ? pages : pages.filter((p) => (p.folderId || '') !== SECRET_FOLDER_ID),
    [pages, secretUnlocked]
  );

  useEffect(() => {
    if (pagesLoading) return;
    const active = visiblePages.find((p) => p.id === activePageId && !p.isTrashed);
    if (!active) {
      const first = visiblePages.find((p) => !p.isTrashed);
      if (first) {
        setActivePageIdState(first.id);
      } else {
        setActivePageIdState(null);
      }
    }
  }, [visiblePages, activePageId, pagesLoading]);

  useEffect(() => {
    getRedirectResult(auth).catch((error) => {
      setAuthError(error instanceof Error ? error.message : 'Sign-in failed.');
    });
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const ensureUserProfile = useCallback(async (u: User) => {
    const userPath = `users/${u.uid}`;
    const userRef = doc(db, 'users', u.uid);
    const okKey = PROFILE_OK_KEY + u.uid;
    try {
      if (localStorage.getItem(okKey) === '1') return;
    } catch {
      // Ignore
    }
    try {
      const snap = await getDoc(userRef);
      try {
        if (snap.exists()) localStorage.setItem(okKey, '1');
      } catch {
        // Ignore
      }
      if (!snap.exists()) {
        if (seedingUidRef.current === u.uid) return;
        seedingUidRef.current = u.uid;

        const batch = writeBatch(db);
        batch.set(userRef, {
          uid: u.uid,
          displayName: (u.displayName || 'Workspace User').slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
          email: (u.email || '').slice(0, BLUEPRINT_LIMITS.EMAIL_MAX),
          photoURL: (u.photoURL || '').slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX),
          theme: theme,
          defaultFont: 'sans',
          seededStarter: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const starters = buildStarterPages(u.uid);
        for (const p of starters) {
          const clean = sanitizePageFields(p);
          const pageRef = doc(db, 'users', u.uid, 'pages', p.id);
          batch.set(pageRef, {
            id: p.id,
            ownerId: u.uid,
            ...clean,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } else {
        const data = snap.data();
        if (data?.theme === 'dark' || data?.theme === 'light') {
          setTheme(data.theme);
        }
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (!msg.includes('offline') && !msg.includes('unavailable')) {
        handleFirestoreError(error, OperationType.GET, userPath);
      }
    }
  }, [theme]);

  // Subscribe to pages & folders
  useEffect(() => {
    if (!authReady) return;

    if (!user) {
      setPages(loadLocalPages());
      setFolders(loadLocalFolders());
      setPagesLoading(false);
      setHasPendingWrites(false);
      setPendingDocIds(new Set());
      return;
    }

    setPagesLoading(true);
    void ensureUserProfile(user);

    try {
      const rawLocal = localStorage.getItem('folio_local_pages_v1');
      const localFolders = loadLocalFolders();
      let hasDrafts = localFolders.length > 0;
      if (rawLocal) {
        const parsed = JSON.parse(rawLocal);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const starterTitles = new Set([
            'Welcome to Folio',
            'Writing & Formatting Guide',
            'Daily Scratchpad',
          ]);
          const modified =
            parsed.length > 3 ||
            parsed.some(
              (p: PageDoc) =>
                p.ownerId === 'local_draft_user' && !starterTitles.has(p.title)
            );
          if (modified) hasDrafts = true;
        }
      }
      if (hasDrafts) setHasLocalDraftsToImport(true);
    } catch {
      // Ignore
    }

    const pagesPath = `users/${user.uid}/pages`;
    const pagesQuery = query(
      collection(db, 'users', user.uid, 'pages'),
      where('ownerId', '==', user.uid),
      limit(200)
    );

    const foldersPath = `users/${user.uid}/folders`;
    const foldersQuery = query(
      collection(db, 'users', user.uid, 'folders'),
      where('ownerId', '==', user.uid),
      limit(100)
    );

    const unsubPages = onSnapshot(
      pagesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        const nextPages: PageDoc[] = [];
        const nextPending = new Set<string>();

        snapshot.forEach((docSnap) => {
          if (docSnap.metadata.hasPendingWrites) {
            nextPending.add(docSnap.id);
          }
          const d = docSnap.data();
          if (!docSnap.metadata.hasPendingWrites) {
            try {
              const sp = sanitizePageFields({
                title: String(d.title || ''),
                blocks: Array.isArray(d.blocks) ? d.blocks : [],
              });
              syncedSigRef.current.set(docSnap.id, JSON.stringify([sp.title, sp.blocks]));
            } catch {
              syncedSigRef.current.delete(docSnap.id);
            }
          }
          const activePatch = pendingPatchesRef.current.get(docSnap.id);
          nextPages.push({
            id: docSnap.id,
            ownerId: String(d.ownerId || user.uid),
            parentId: String(d.parentId || ''),
            folderId: String(d.folderId || ''),
            title: activePatch?.title !== undefined ? activePatch.title : String(d.title || ''),
            icon: String(d.icon || '📄'),
            cover: String(d.cover || ''),
            fontStyle: (d.fontStyle as FontStyle) || 'sans',
            fullWidth: Boolean(d.fullWidth),
            isFavorite: Boolean(d.isFavorite),
            isTrashed: Boolean(d.isTrashed),
            order: typeof d.order === 'number' ? d.order : 0,
            blocks:
              activePatch?.blocks !== undefined
                ? activePatch.blocks
                : Array.isArray(d.blocks)
                ? d.blocks
                : [],
            createdAt: d.createdAt,
            updatedAt: d.updatedAt,
            createdAtMs: toMillis(d.createdAt),
            updatedAtMs: toMillis(d.updatedAt),
          });
        });

        nextPages.sort((a, b) => a.order - b.order);
        setPages(nextPages);
        setPendingDocIds(nextPending);
        setHasPendingWrites(snapshot.metadata.hasPendingWrites || nextPending.size > 0);
        setPagesLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, pagesPath);
      }
    );

    const unsubFolders = onSnapshot(
      foldersQuery,
      (snapshot) => {
        const nextFolders: FolderDoc[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          nextFolders.push({
            id: docSnap.id,
            ownerId: String(d.ownerId || user.uid),
            name: String(d.name || 'Untitled Folder'),
            icon: String(d.icon || '📁'),
            order: typeof d.order === 'number' ? d.order : 0,
            createdAt: d.createdAt,
            updatedAt: d.updatedAt,
            createdAtMs: toMillis(d.createdAt),
            updatedAtMs: toMillis(d.updatedAt),
          });
        });
        nextFolders.sort((a, b) => a.order - b.order);
        setFolders(nextFolders);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, foldersPath);
      }
    );

    return () => {
      unsubPages();
      unsubFolders();
    };
  }, [authReady, user, ensureUserProfile]);

  const flushPagePatch = useCallback(
    async (pageId: string) => {
      const timer = dirtyTimersRef.current.get(pageId);
      if (timer) {
        clearTimeout(timer);
        dirtyTimersRef.current.delete(pageId);
      }

      const patch = pendingPatchesRef.current.get(pageId);
      if (!patch) return;
      pendingPatchesRef.current.delete(pageId);

      if (!user) return;
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current) return;

      const sanitized = sanitizePageFields({
        title: patch.title !== undefined ? patch.title : current.title,
        blocks: patch.blocks !== undefined ? patch.blocks : current.blocks,
      });

      const sig = JSON.stringify([sanitized.title, sanitized.blocks]);
      if (syncedSigRef.current.get(pageId) === sig) return;

      const pagePath = `users/${user.uid}/pages/${pageId}`;
      try {
        syncedSigRef.current.set(pageId, sig);
        await updateDoc(doc(db, 'users', user.uid, 'pages', pageId), {
          title: sanitized.title,
          blocks: sanitized.blocks,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, pagePath);
      }
    },
    [user]
  );

  const flushPendingEdits = useCallback(async () => {
    const keys = Array.from(pendingPatchesRef.current.keys());
    await Promise.all(keys.map((id) => flushPagePatch(id)));
  }, [flushPagePatch]);

  flushRef.current = flushPendingEdits;

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingEdits();
      }
    };
    window.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [flushPendingEdits]);

  const updatePageContent = useCallback(
    (pageId: string, patch: { title?: string; blocks?: BlockItem[] }) => {
      setPages((prev) => {
        const next = prev.map((p) => {
          if (p.id !== pageId) return p;
          return {
            ...p,
            title: patch.title !== undefined ? patch.title.slice(0, BLUEPRINT_LIMITS.TITLE_MAX) : p.title,
            blocks: patch.blocks !== undefined ? patch.blocks.slice(0, BLUEPRINT_LIMITS.BLOCKS_MAX) : p.blocks,
            updatedAtMs: Date.now(),
          };
        });
        if (!user) {
          saveLocalPages(next);
        }
        return next;
      });

      if (!user) return;

      const existingPatch = pendingPatchesRef.current.get(pageId) || {};
      pendingPatchesRef.current.set(pageId, { ...existingPatch, ...patch });

      const existingTimer = dirtyTimersRef.current.get(pageId);
      if (existingTimer) clearTimeout(existingTimer);

      const newTimer = setTimeout(() => {
        void flushPagePatch(pageId);
      }, SAVE_DEBOUNCE_MS);
      dirtyTimersRef.current.set(pageId, newTimer);
    },
    [user, flushPagePatch]
  );

  // Folder CRUD
  const createFolder = useCallback(
    async (name: string, icon = '📁'): Promise<string> => {
      const folderId = createSafeId('fld');
      const ownerId = user ? user.uid : 'local_draft_user';
      const maxOrder = foldersRef.current.reduce((max, f) => Math.max(max, f.order), -1);
      const clean = sanitizeFolderFields({ name, icon, order: maxOrder + 1 });
      const now = Date.now();

      const nextFolder: FolderDoc = {
        id: folderId,
        ownerId,
        ...clean,
        createdAtMs: now,
        updatedAtMs: now,
      };

      if (!user) {
        setFolders((prev) => {
          const next = [...prev, nextFolder];
          saveLocalFolders(next);
          return next;
        });
        return folderId;
      }

      const folderPath = `users/${user.uid}/folders/${folderId}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'folders', folderId), {
          id: folderId,
          ownerId: user.uid,
          ...clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, folderPath);
      }
      return folderId;
    },
    [user]
  );

  const renameFolder = useCallback(
    async (folderId: string, name: string, icon?: string) => {
      const current = foldersRef.current.find((f) => f.id === folderId);
      if (!current) return;
      const clean = sanitizeFolderFields({
        name,
        icon: icon !== undefined ? icon : current.icon,
        order: current.order,
      });

      setFolders((prev) => {
        const next = prev.map((f) =>
          f.id === folderId ? { ...f, ...clean, updatedAtMs: Date.now() } : f
        );
        if (!user) saveLocalFolders(next);
        return next;
      });

      if (!user) return;
      const folderPath = `users/${user.uid}/folders/${folderId}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'folders', folderId), {
          name: clean.name,
          icon: clean.icon,
          order: clean.order,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, folderPath);
      }
    },
    [user]
  );

  const deleteFolder = useCallback(
    async (folderId: string) => {
      const affected = pagesRef.current.filter((p) => (p.folderId || '') === folderId);

      setFolders((prev) => {
        const next = prev.filter((f) => f.id !== folderId);
        if (!user) saveLocalFolders(next);
        return next;
      });

      setPages((prev) => {
        const next = prev.map((p) =>
          (p.folderId || '') === folderId ? { ...p, folderId: '', updatedAtMs: Date.now() } : p
        );
        if (!user) saveLocalPages(next);
        return next;
      });

      if (!user) return;
      const folderPath = `users/${user.uid}/folders/${folderId}`;
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'users', user.uid, 'folders', folderId));
        for (const p of affected) {
          batch.update(doc(db, 'users', user.uid, 'pages', p.id), {
            folderId: '',
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, folderPath);
      }
    },
    [user]
  );

  const movePageToFolder = useCallback(
    async (pageId: string, targetFolderId: string) => {
      await flushPendingEdits();
      const { movedIds, clearRootParent, updatedPages } = computeRecursiveFolderMove(
        pagesRef.current,
        pageId,
        targetFolderId
      );

      setPages(updatedPages);
      if (!user) {
        saveLocalPages(updatedPages);
        return;
      }

      const ids = Array.from(movedIds);
      try {
        for (let i = 0; i < ids.length; i += 400) {
          const slice = ids.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const id of slice) {
            const payload: Record<string, unknown> = {
              folderId: targetFolderId,
              updatedAt: serverTimestamp(),
            };
            if (id === pageId && clearRootParent) {
              payload.parentId = '';
            }
            batch.update(doc(db, 'users', user.uid, 'pages', id), payload);
          }
          await batch.commit();
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}/pages/${pageId}`);
      }
    },
    [user, flushPendingEdits]
  );

  const importPagesToFolder = useCallback(
    async (importedPages: PageDoc[], targetFolderId: string) => {
      if (importedPages.length === 0) return;
      await flushPendingEdits();
      const ownerId = user ? user.uid : 'local_draft_user';
      const now = Date.now();
      const normalized = importedPages.map((p) => ({
        ...p,
        ownerId,
        folderId: targetFolderId,
        createdAtMs: p.createdAtMs || now,
        updatedAtMs: p.updatedAtMs || now,
      }));

      const firstRoot = normalized.find((p) => !p.parentId) || normalized[0];

      if (!user) {
        setPages((prev) => {
          const next = [...prev, ...normalized];
          saveLocalPages(next);
          return next;
        });
        if (firstRoot) setActivePageId(firstRoot.id);
        return;
      }

      try {
        for (let i = 0; i < normalized.length; i += 400) {
          const slice = normalized.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const p of slice) {
            const clean = sanitizePageFields(p);
            batch.set(doc(db, 'users', user.uid, 'pages', p.id), {
              id: p.id,
              ownerId: user.uid,
              ...clean,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
        if (firstRoot) setActivePageId(firstRoot.id);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `users/${user.uid}/pages`);
      }
    },
    [user, flushPendingEdits, setActivePageId]
  );

  const renamePage = useCallback(
    async (pageId: string, title: string) => {
      const cleanTitle = title.trim().slice(0, BLUEPRINT_LIMITS.TITLE_MAX);
      const queued = pendingPatchesRef.current.get(pageId);
      if (queued) {
        queued.title = cleanTitle;
      }

      setPages((prev) => {
        const next = prev.map((p) =>
          p.id === pageId ? { ...p, title: cleanTitle, updatedAtMs: Date.now() } : p
        );
        if (!user) saveLocalPages(next);
        return next;
      });

      if (!user) return;
      const pagePath = `users/${user.uid}/pages/${pageId}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'pages', pageId), {
          title: cleanTitle,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, pagePath);
      }
    },
    [user]
  );

  const createPage = useCallback(
    async (options?: {
      parentId?: string;
      folderId?: string;
        title?: string;
      icon?: string;
      navigate?: boolean;
    }): Promise<string> => {
      await flushPendingEdits();
      const newId = createSafeId('pg');
      const ownerId = user ? user.uid : 'local_draft_user';
      const maxOrder = pagesRef.current.reduce((max, p) => Math.max(max, p.order), -1);
      const shouldNavigate = options?.navigate !== false;

      let inheritedFolderId = options?.folderId || '';
      if (!options?.folderId && options?.parentId) {
        const parentPage = pagesRef.current.find((p) => p.id === options.parentId);
        inheritedFolderId = parentPage?.folderId || '';
      }

      const clean = sanitizePageFields({
        parentId: options?.parentId || '',
        folderId: inheritedFolderId,
        title: options?.title !== undefined ? options.title : '',
        icon: options?.icon !== undefined ? options.icon : '📄',
        cover: '',
        fontStyle: 'sans',
        fullWidth: false,
        isFavorite: false,
        isTrashed: false,
        order: maxOrder + 1,
        blocks: [createEmptyBlock('paragraph', '')],
      });

      const now = Date.now();
      const newPage: PageDoc = {
        id: newId,
        ownerId,
        ...clean,
        createdAtMs: now,
        updatedAtMs: now,
      };

      if (!user) {
        setPages((prev) => {
          const next = [...prev, newPage];
          saveLocalPages(next);
          return next;
        });
        if (shouldNavigate) setActivePageId(newId);
        return newId;
      }

      const pagePath = `users/${user.uid}/pages/${newId}`;
      // Add the page to local state first so the "active page must exist" guard
      // does not bounce navigation back to another page before Firestore echoes it.
      setPages((prev) => (prev.some((p) => p.id === newId) ? prev : [...prev, newPage]));
      if (shouldNavigate) setActivePageId(newId);
      try {
        await setDoc(doc(db, 'users', user.uid, 'pages', newId), {
          id: newId,
          ownerId: user.uid,
          ...clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, pagePath);
      }
      return newId;
    },
    [user, flushPendingEdits, setActivePageId]
  );

  const duplicatePage = useCallback(
    async (pageId: string): Promise<string | null> => {
      const source = pagesRef.current.find((p) => p.id === pageId);
      if (!source) return null;
      const newId = createSafeId('pg');
      const ownerId = user ? user.uid : 'local_draft_user';
      const maxOrder = pagesRef.current.reduce((max, p) => Math.max(max, p.order), -1);

      const clean = sanitizePageFields({
        parentId: source.parentId,
        folderId: source.folderId || '',
        title: source.title ? `${source.title} (Copy)` : 'Untitled (Copy)',
        icon: source.icon,
        cover: source.cover,
        fontStyle: source.fontStyle,
        fullWidth: source.fullWidth,
        isFavorite: false,
        isTrashed: false,
        order: maxOrder + 1,
        blocks: source.blocks.map((b) => ({ ...b, id: createSafeId('blk').slice(0, 64) })),
      });

      const now = Date.now();
      if (!user) {
        const nextPage: PageDoc = {
          id: newId,
          ownerId,
          ...clean,
          createdAtMs: now,
          updatedAtMs: now,
        };
        setPages((prev) => {
          const next = [...prev, nextPage];
          saveLocalPages(next);
          return next;
        });
        setActivePageId(newId);
        return newId;
      }

      const pagePath = `users/${user.uid}/pages/${newId}`;
      setPages((prev) =>
        prev.some((p) => p.id === newId)
          ? prev
          : [...prev, { id: newId, ownerId, ...clean, createdAtMs: now, updatedAtMs: now }]
      );
      setActivePageId(newId);
      try {
        await setDoc(doc(db, 'users', user.uid, 'pages', newId), {
          id: newId,
          ownerId: user.uid,
          ...clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, pagePath);
      }
      return newId;
    },
    [user, setActivePageId]
  );

  const updatePageAppearance = useCallback(
    async (
      pageId: string,
      patch: { icon?: string; cover?: string; fontStyle?: FontStyle; fullWidth?: boolean }
    ) => {
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current) return;

      const merged = sanitizePageFields({
        icon: patch.icon !== undefined ? patch.icon : current.icon,
        cover: patch.cover !== undefined ? patch.cover : current.cover,
        fontStyle: patch.fontStyle !== undefined ? patch.fontStyle : current.fontStyle,
        fullWidth: patch.fullWidth !== undefined ? patch.fullWidth : current.fullWidth,
      });

      setPages((prev) => {
        const next = prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                icon: merged.icon,
                cover: merged.cover,
                fontStyle: merged.fontStyle,
                fullWidth: merged.fullWidth,
                updatedAtMs: Date.now(),
              }
            : p
        );
        if (!user) saveLocalPages(next);
        return next;
      });

      if (!user) return;
      const pagePath = `users/${user.uid}/pages/${pageId}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'pages', pageId), {
          icon: merged.icon,
          cover: merged.cover,
          fontStyle: merged.fontStyle,
          fullWidth: merged.fullWidth,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, pagePath);
      }
    },
    [user]
  );

  const updatePageMeta = useCallback(
    async (
      pageId: string,
      patch: { parentId?: string; folderId?: string; order?: number; isFavorite?: boolean }
    ) => {
      const current = pagesRef.current.find((p) => p.id === pageId);
      if (!current) return;

      const merged = sanitizePageFields({
        parentId: patch.parentId !== undefined ? patch.parentId : current.parentId,
        folderId: patch.folderId !== undefined ? patch.folderId : current.folderId,
        order: patch.order !== undefined ? patch.order : current.order,
        isFavorite: patch.isFavorite !== undefined ? patch.isFavorite : current.isFavorite,
      });

      setPages((prev) => {
        const next = prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                parentId: merged.parentId,
                folderId: merged.folderId,
                order: merged.order,
                isFavorite: merged.isFavorite,
                updatedAtMs: Date.now(),
              }
            : p
        );
        if (!user) saveLocalPages(next);
        return next;
      });

      if (!user) return;
      const pagePath = `users/${user.uid}/pages/${pageId}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'pages', pageId), {
          parentId: merged.parentId,
          folderId: merged.folderId,
          order: merged.order,
          isFavorite: merged.isFavorite,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, pagePath);
      }
    },
    [user]
  );

  // Block Reminders
  const setBlockReminder = useCallback(
    async (
      pageId: string,
      blockId: string,
      reminderAt: number | null,
      reminderLabel?: string
    ) => {
      const targetPage = pagesRef.current.find((p) => p.id === pageId);
      if (!targetPage) return;

      const targetBlock = targetPage.blocks.find((b) => b.id === blockId);
      if (!targetBlock) return;

      const nextBlocks = targetPage.blocks.map((b) => {
        if (b.id !== blockId) return b;
        if (reminderAt === null) {
          const copy = { ...b };
          delete copy.reminderAt;
          delete copy.reminderFired;
          delete copy.reminderLabel;
          return copy;
        }
        return {
          ...b,
          reminderAt,
          reminderFired: false,
          reminderLabel: reminderLabel
            ? reminderLabel.slice(0, BLUEPRINT_LIMITS.REMINDER_LABEL_MAX)
            : b.reminderLabel,
        };
      });

      updatePageContent(pageId, { blocks: nextBlocks });
      await flushPagePatch(pageId);

      if (reminderAt === null) {
        await cancelNativeApkNotification(blockId);
      } else {
        await scheduleNativeApkNotification(
          blockId,
          `Diary Reminder · ${targetPage.title || 'Untitled'}`,
          reminderLabel || targetBlock.content || 'Check your scheduled note block.',
          reminderAt
        );
      }
    },
    [updatePageContent, flushPagePatch]
  );

  const snoozeBlockReminder = useCallback(
    async (pageId: string, blockId: string, minutes: number) => {
      const targetAt = Date.now() + minutes * 60 * 1000;
      const page = pagesRef.current.find((p) => p.id === pageId);
      const block = page?.blocks.find((b) => b.id === blockId);
      setDueReminderBanner(null);
      await setBlockReminder(pageId, blockId, targetAt, block?.reminderLabel);
    },
    [setBlockReminder]
  );

  const dismissDueReminderBanner = useCallback(() => {
    setDueReminderBanner(null);
  }, []);

  // Poll every 15s + visibility change for due diary block reminders
  useEffect(() => {
    const checkDueReminders = () => {
      const now = Date.now();
      for (const page of pagesRef.current) {
        if (page.isTrashed) continue;
        if ((page.folderId || '') === SECRET_FOLDER_ID && !secretUnlockedRef.current) continue;
        let pageChanged = false;
        let firedEntry: ReminderEntry | null = null;

        const nextBlocks = page.blocks.map((b) => {
          if (b.reminderAt && b.reminderAt <= now && !b.reminderFired) {
            pageChanged = true;
            firedEntry = {
              pageId: page.id,
              pageTitle: page.title || 'Untitled',
              pageIcon: page.icon || '📄',
              blockId: b.id,
              blockContent: b.content || b.fileName || 'Scheduled block reminder',
              reminderAt: b.reminderAt,
              reminderFired: true,
              reminderLabel: b.reminderLabel,
            };
            return { ...b, reminderFired: true };
          }
          return b;
        });

        if (pageChanged && firedEntry) {
          const entry = firedEntry as ReminderEntry;
          updatePageContent(page.id, { blocks: nextBlocks });
          setDueReminderBanner(entry);
          void triggerReminderNotification(
            `${entry.pageIcon} ${entry.pageTitle}`,
            entry.reminderLabel || entry.blockContent,
            `folio-rem-${entry.blockId}`
          );
          break;
        }
      }
    };

    checkDueReminders();
    const timer = setInterval(checkDueReminders, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkDueReminders();
    };
    window.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('visibilitychange', onVisible);
    };
  }, [updatePageContent]);

  const trashPage = useCallback(
    async (pageId: string) => {
      await flushPagePatch(pageId);
      setPages((prev) => {
        const next = prev.map((p) => (p.id === pageId ? { ...p, isTrashed: true } : p));
        if (!user) saveLocalPages(next);
        return next;
      });

      if (!user) return;
      const pagePath = `users/${user.uid}/pages/${pageId}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'pages', pageId), {
          isTrashed: true,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, pagePath);
      }
    },
    [user, flushPagePatch]
  );

  const restorePage = useCallback(
    async (pageId: string) => {
      setPages((prev) => {
        const next = prev.map((p) => (p.id === pageId ? { ...p, isTrashed: false } : p));
        if (!user) saveLocalPages(next);
        return next;
      });

      if (!user) return;
      const pagePath = `users/${user.uid}/pages/${pageId}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'pages', pageId), {
          isTrashed: false,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, pagePath);
      }
    },
    [user]
  );

  const deletePagePermanently = useCallback(
    async (pageId: string) => {
      pendingPatchesRef.current.delete(pageId);
      const timer = dirtyTimersRef.current.get(pageId);
      if (timer) {
        clearTimeout(timer);
        dirtyTimersRef.current.delete(pageId);
      }

      setPages((prev) => {
        const next = prev.filter((p) => p.id !== pageId);
        if (!user) saveLocalPages(next);
        return next;
      });

      if (!user) return;
      const pagePath = `users/${user.uid}/pages/${pageId}`;
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'pages', pageId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, pagePath);
      }
    },
    [user]
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      if (user) {
        void updateDoc(doc(db, 'users', user.uid), {
          theme: next,
          updatedAt: serverTimestamp(),
        }).catch(() => {
          // Non-blocking preference sync
        });
      }
      return next;
    });
  }, [user]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await flushPendingEdits();
      const standalone =
        window.matchMedia?.('(display-mode: standalone)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (standalone || mobile) {
        await signInWithRedirect(auth, googleProvider);
      } else {
        await signInWithPopup(auth, googleProvider);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to sign in right now.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    }
  }, [flushPendingEdits]);

  const signOutUser = useCallback(async () => {
    await flushPendingEdits();
    await signOut(auth);
  }, [flushPendingEdits]);

  const importLocalDraftsToCloud = useCallback(async () => {
    if (!user) return;
    const localPages = loadLocalPages();
    const localFolders = loadLocalFolders();
    if (localPages.length === 0 && localFolders.length === 0) {
      setHasLocalDraftsToImport(false);
      return;
    }

    const batch = writeBatch(db);
    const folderIdMap = new Map<string, string>();
    const baseFolderOrder = foldersRef.current.reduce((m, f) => Math.max(m, f.order), -1) + 1;

    localFolders.forEach((lf, idx) => {
      const newFolderId = createSafeId('fld');
      folderIdMap.set(lf.id, newFolderId);
      const cleanFolder = sanitizeFolderFields({
        ...lf,
        order: baseFolderOrder + idx,
      });
      batch.set(doc(db, 'users', user.uid, 'folders', newFolderId), {
        id: newFolderId,
        ownerId: user.uid,
        ...cleanFolder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const idMap = new Map<string, string>();
    for (const lp of localPages) {
      idMap.set(lp.id, createSafeId('pg'));
    }

    const baseOrder = pagesRef.current.reduce((max, p) => Math.max(max, p.order), -1) + 1;

    for (let idx = 0; idx < Math.min(40, localPages.length); idx++) {
      const lp = localPages[idx];
      const newId = idMap.get(lp.id)!;
      const mappedParent = lp.parentId && idMap.has(lp.parentId) ? idMap.get(lp.parentId)! : '';
      const mappedFolder = lp.folderId && folderIdMap.has(lp.folderId) ? folderIdMap.get(lp.folderId)! : '';
      const mappedBlocks = lp.blocks.map((b) =>
        b.refPageId && idMap.has(b.refPageId) ? { ...b, refPageId: idMap.get(b.refPageId)! } : b
      );
      const clean = sanitizePageFields({
        ...lp,
        parentId: mappedParent,
        folderId: mappedFolder,
        blocks: mappedBlocks,
        order: baseOrder + idx,
      });

      for (const b of clean.blocks) {
        if (b.attachmentId && (b.type === 'image' || b.type === 'audio' || b.type === 'pdf')) {
          const rec = await getLocalBlobRecord(b.attachmentId);
          if (rec) {
            await uploadBlobToFirestore({
              uid: user.uid,
              pageId: newId,
              attachmentId: b.attachmentId,
              kind: rec.kind,
              fileName: rec.fileName,
              mimeType: rec.mimeType,
              blob: rec.blob,
            });
          }
        }
      }

      batch.set(doc(db, 'users', user.uid, 'pages', newId), {
        id: newId,
        ownerId: user.uid,
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      clearLocalPages();
      clearLocalFolders();
      setHasLocalDraftsToImport(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/pages`);
    }
  }, [user]);

  const dismissLocalDraftsImport = useCallback(() => {
    clearLocalPages();
    clearLocalFolders();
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

  const reminders: ReminderEntry[] = useMemo(() => {
    const out: ReminderEntry[] = [];
    for (const page of visiblePages) {
      if (page.isTrashed) continue;
      for (const b of page.blocks) {
        if (typeof b.reminderAt === 'number' && b.reminderAt > 0) {
          out.push({
            pageId: page.id,
            pageTitle: page.title || 'Untitled',
            pageIcon: page.icon || '📄',
            blockId: b.id,
            blockContent: b.content || b.fileName || 'Scheduled block reminder',
            reminderAt: b.reminderAt,
            reminderFired: Boolean(b.reminderFired),
            reminderLabel: b.reminderLabel,
          });
        }
      }
    }
    return out.sort((a, b) => a.reminderAt - b.reminderAt);
  }, [visiblePages]);

  const syncStatus: SyncStatus = useMemo(() => {
    if (!user) return 'local-only';
    if (!isOnline) {
      return hasPendingWrites || pendingPatchesRef.current.size > 0
        ? 'offline-pending'
        : 'offline-synced';
    }
    if (hasPendingWrites || pendingPatchesRef.current.size > 0) {
      return 'syncing';
    }
    return 'synced';
  }, [user, isOnline, hasPendingWrites]);

  const activePage = useMemo(
    () => visiblePages.find((p) => p.id === activePageId) || null,
    [visiblePages, activePageId]
  );

  const value: WorkspaceContextValue = {
    authReady,
    user,
    isCloudMode: Boolean(user),
    isOnline,
    syncStatus,
    pendingCount: pendingDocIds.size,
    pagesLoading,
    pages: visiblePages,
    folders,
    activePageId,
    activePage,
    theme,
    authError,
    hasLocalDraftsToImport,
    secretUnlocked,
    unlockSecret,
    lockSecret,
    reminders,
    dueReminderBanner,
    setActivePageId,
    toggleTheme,
    signInWithGoogle,
    signOutUser,
    importLocalDraftsToCloud,
    dismissLocalDraftsImport,
    createFolder,
    renameFolder,
    deleteFolder,
    movePageToFolder,
    importPagesToFolder,
    createPage,
    renamePage,
    duplicatePage,
    updatePageContent,
    updatePageAppearance,
    updatePageMeta,
    trashPage,
    restorePage,
    deletePagePermanently,
    setBlockReminder,
    snoozeBlockReminder,
    dismissDueReminderBanner,
    flushPendingEdits,
  };

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
