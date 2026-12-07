import { type FolderDoc, type PageDoc } from '../types/workspace';
import { buildStarterPages } from './starterPages';

const LOCAL_PAGES_KEY = 'folio_local_pages_v1';
const LOCAL_FOLDERS_KEY = 'folio_local_folders_v1';

export function loadLocalPages(): PageDoc[] {
  try {
    const raw = localStorage.getItem(LOCAL_PAGES_KEY);
    if (!raw) {
      const now = Date.now();
      const seeded = buildStarterPages('local_draft_user').map((p, idx) => ({
        ...p,
        createdAtMs: now - (3 - idx) * 60000,
        updatedAtMs: now - idx * 1000,
      }));
      saveLocalPages(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((p: PageDoc) => ({
      ...p,
      folderId: p.folderId || '',
      createdAtMs: p.createdAtMs || p.updatedAtMs || Date.now(),
      updatedAtMs: p.updatedAtMs || p.createdAtMs || Date.now(),
    }));
  } catch {
    return [];
  }
}

export function saveLocalPages(pages: PageDoc[]): void {
  try {
    localStorage.setItem(LOCAL_PAGES_KEY, JSON.stringify(pages));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function clearLocalPages(): void {
  try {
    localStorage.removeItem(LOCAL_PAGES_KEY);
  } catch {
    // Ignore
  }
}

export function loadLocalFolders(): FolderDoc[] {
  try {
    const raw = localStorage.getItem(LOCAL_FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((f: FolderDoc) => ({
      ...f,
      name: f.name || 'Untitled Folder',
      icon: f.icon || '📁',
      order: typeof f.order === 'number' ? f.order : 0,
      createdAtMs: f.createdAtMs || f.updatedAtMs || Date.now(),
      updatedAtMs: f.updatedAtMs || f.createdAtMs || Date.now(),
    }));
  } catch {
    return [];
  }
}

export function saveLocalFolders(folders: FolderDoc[]): void {
  try {
    localStorage.setItem(LOCAL_FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    // Ignore
  }
}

export function clearLocalFolders(): void {
  try {
    localStorage.removeItem(LOCAL_FOLDERS_KEY);
  } catch {
    // Ignore
  }
}
