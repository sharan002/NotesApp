/**
 * Device-only workspace (used when not signed in). Stored in IndexedDB, which has
 * no practical size limit, with automatic migration from the old localStorage format.
 */
import { type FolderDoc, type PageDoc } from '../types/workspace';
import { kvGet, kvSet } from './localDb';
import { buildStarterPages } from './starterPages';
import { toast } from './toast';

const LEGACY_PAGES_KEY = 'folio_local_pages_v1';
const LEGACY_FOLDERS_KEY = 'folio_local_folders_v1';
const PAGES_KEY = 'local_pages_v2';
const FOLDERS_KEY = 'local_folders_v2';
const DIRTY_KEY = 'folio_local_dirty_v1';

export const LOCAL_OWNER = 'local_draft_user';

function normalizePages(list: unknown): PageDoc[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((p): p is PageDoc => Boolean(p) && typeof (p as PageDoc).id === 'string')
    .map((p) => ({
      ...p,
      parentId: p.parentId || '',
      folderId: p.folderId || '',
      blocks: Array.isArray(p.blocks) ? p.blocks : [],
      order: typeof p.order === 'number' ? p.order : 0,
      createdAtMs: p.createdAtMs || p.updatedAtMs || Date.now(),
      updatedAtMs: p.updatedAtMs || p.createdAtMs || Date.now(),
    }));
}

function normalizeFolders(list: unknown): FolderDoc[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((f): f is FolderDoc => Boolean(f) && typeof (f as FolderDoc).id === 'string')
    .map((f) => ({
      ...f,
      parentId: f.parentId || '',
      name: f.name || 'Untitled Folder',
      icon: f.icon || '📁',
      order: typeof f.order === 'number' ? f.order : 0,
      createdAtMs: f.createdAtMs || f.updatedAtMs || Date.now(),
      updatedAtMs: f.updatedAtMs || f.createdAtMs || Date.now(),
    }));
}

export async function loadLocalWorkspace(): Promise<{ pages: PageDoc[]; folders: FolderDoc[] }> {
  const [storedPages, storedFolders] = await Promise.all([kvGet<PageDoc[]>(PAGES_KEY), kvGet<FolderDoc[]>(FOLDERS_KEY)]);
  if (storedPages !== undefined) {
    return { pages: normalizePages(storedPages), folders: normalizeFolders(storedFolders) };
  }
  // Migrate from the old localStorage format.
  let legacyPages: PageDoc[] | null = null;
  let legacyFolders: FolderDoc[] = [];
  try {
    const raw = localStorage.getItem(LEGACY_PAGES_KEY);
    if (raw) legacyPages = normalizePages(JSON.parse(raw));
    const rawF = localStorage.getItem(LEGACY_FOLDERS_KEY);
    if (rawF) legacyFolders = normalizeFolders(JSON.parse(rawF));
  } catch {
    legacyPages = null;
  }
  const pages = legacyPages ?? buildStarterPages(LOCAL_OWNER);
  const folders = legacyPages ? legacyFolders : [];
  const ok = (await kvSet(PAGES_KEY, pages)) && (await kvSet(FOLDERS_KEY, folders));
  if (ok && legacyPages) {
    try {
      localStorage.removeItem(LEGACY_PAGES_KEY);
      localStorage.removeItem(LEGACY_FOLDERS_KEY);
    } catch {
      // Ignore
    }
    markLocalDirty();
  }
  return { pages, folders };
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pending: { pages: PageDoc[]; folders: FolderDoc[] } | null = null;
let warned = false;

export function scheduleSaveLocalWorkspace(pages: PageDoc[], folders: FolderDoc[], onSaved?: () => void) {
  pending = { pages, folders };
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void flushLocalWorkspace().then(() => onSaved?.());
  }, 250);
}

export async function flushLocalWorkspace(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const data = pending;
  pending = null;
  if (!data) return;
  const ok = (await kvSet(PAGES_KEY, data.pages)) && (await kvSet(FOLDERS_KEY, data.folders));
  if (!ok && !warned) {
    warned = true;
    toast.error('This device refused to save notes (storage full or private mode). Sign in to keep them safe in the cloud.');
  }
}

export async function replaceLocalWorkspace(pages: PageDoc[], folders: FolderDoc[]) {
  pending = { pages, folders };
  await flushLocalWorkspace();
}

export function markLocalDirty() {
  try {
    localStorage.setItem(DIRTY_KEY, '1');
  } catch {
    // Ignore
  }
}

export function isLocalDirty(): boolean {
  try {
    return localStorage.getItem(DIRTY_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearLocalDirty() {
  try {
    localStorage.removeItem(DIRTY_KEY);
  } catch {
    // Ignore
  }
}
