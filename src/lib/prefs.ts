/** Device preferences persisted in localStorage, readable from React via usePrefs(). */
import { useSyncExternalStore } from 'react';
import type { SortMode } from './folderTree';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface Prefs {
  themeMode: ThemeMode;
  /** Editor text scale in percent (80–150). */
  textScale: number;
  spellcheck: boolean;
  sortMode: SortMode;
  showWordCount: boolean;
  /** Pages opened read-only on this device. */
  readOnlyPages: string[];
  expandedFolders: string[];
  expandedPages: string[];
  /** When the last full backup was downloaded (ms). */
  lastBackupAt: number;
}

const KEY = 'folio_prefs_v2';

const DEFAULTS: Prefs = {
  themeMode: 'system',
  textScale: 100,
  spellcheck: true,
  sortMode: 'manual',
  showWordCount: true,
  readOnlyPages: [],
  expandedFolders: [],
  expandedPages: [],
  lastBackupAt: 0,
};

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Prefs>) : {};
    const legacyTheme = localStorage.getItem('folio_theme_v1');
    const merged: Prefs = { ...DEFAULTS, ...parsed };
    if (!raw && (legacyTheme === 'dark' || legacyTheme === 'light')) merged.themeMode = legacyTheme;
    merged.textScale = Math.min(150, Math.max(80, Number(merged.textScale) || 100));
    for (const key of ['readOnlyPages', 'expandedFolders', 'expandedPages'] as const) {
      if (!Array.isArray(merged[key])) merged[key] = [];
    }
    if (!['manual', 'alpha', 'edited', 'created'].includes(merged.sortMode)) merged.sortMode = 'manual';
    if (!['light', 'dark', 'system'].includes(merged.themeMode)) merged.themeMode = 'system';
    return merged;
  } catch {
    return { ...DEFAULTS };
  }
}

let current: Prefs = typeof window === 'undefined' ? { ...DEFAULTS } : load();
const listeners = new Set<() => void>();

export function getPrefs(): Prefs {
  return current;
}

export function setPrefs(patch: Partial<Prefs> | ((prev: Prefs) => Partial<Prefs>)) {
  const delta = typeof patch === 'function' ? patch(current) : patch;
  current = { ...current, ...delta };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Storage full or blocked: keep the in-memory value.
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, getPrefs, getPrefs);
}

export function toggleInList(list: string[], id: string, on?: boolean): string[] {
  const has = list.includes(id);
  const want = on === undefined ? !has : on;
  if (want === has) return list;
  return want ? [...list, id] : list.filter((x) => x !== id);
}
