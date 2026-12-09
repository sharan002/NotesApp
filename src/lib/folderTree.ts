/**
 * Pure helpers for nested folders and nested pages. All functions are cycle-safe:
 * corrupted data (a folder that is its own ancestor, a missing parent) is treated
 * as top level instead of looping forever.
 */
import type { FolderDoc, PageDoc } from '../types/workspace';

export const ROOT = '';

type FolderIndex = Map<string, FolderDoc>;

function indexFolders(folders: FolderDoc[]): FolderIndex {
  return new Map(folders.map((f) => [f.id, f]));
}

function effectiveParentIn(byId: FolderIndex, folderId: string): string {
  const parentId = byId.get(folderId)?.parentId || '';
  if (!parentId || !byId.has(parentId) || parentId === folderId) return ROOT;
  // Walk up from the parent; reaching folderId again (or any repeat) means a cycle.
  const seen = new Set<string>([folderId]);
  let cur: string = parentId;
  let guard = 0;
  while (cur && guard < 1000) {
    if (seen.has(cur)) return ROOT;
    seen.add(cur);
    const next: string = byId.get(cur)?.parentId || '';
    if (!next || !byId.has(next)) break;
    cur = next;
    guard++;
  }
  return parentId;
}

/** Returns the effective parent id of a folder ('' when missing / invalid / cyclic). */
export function effectiveFolderParent(folders: FolderDoc[], folderId: string): string {
  return effectiveParentIn(indexFolders(folders), folderId);
}

/** Map parentId -> child folders (sorted), using effective (cycle-free) parents. */
export function buildFolderChildrenMap(folders: FolderDoc[]): Map<string, FolderDoc[]> {
  const map = new Map<string, FolderDoc[]>();
  const byId = indexFolders(folders);
  for (const f of folders) {
    const parent = effectiveParentIn(byId, f.id);
    const list = map.get(parent) || [];
    list.push(f);
    map.set(parent, list);
  }
  for (const list of map.values()) list.sort(compareByOrderThenName);
  return map;
}

function compareByOrderThenName(a: { order: number; name?: string }, b: { order: number; name?: string }) {
  return a.order - b.order || (a.name || '').localeCompare(b.name || '');
}

/** Ancestors from the top-level folder down to (not including) `folderId`. */
export function getFolderAncestors(folders: FolderDoc[], folderId: string): FolderDoc[] {
  const byId = indexFolders(folders);
  const chain: FolderDoc[] = [];
  const seen = new Set<string>([folderId]);
  let cur = effectiveParentIn(byId, folderId);
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const f = byId.get(cur);
    if (!f) break;
    chain.unshift(f);
    cur = effectiveParentIn(byId, cur);
  }
  return chain;
}

export function getFolderPathLabel(folders: FolderDoc[], folderId: string): string {
  const f = folders.find((x) => x.id === folderId);
  if (!f) return '';
  return [...getFolderAncestors(folders, folderId), f].map((x) => x.name).join(' / ');
}

/** All folder ids inside `rootId` (including rootId). */
export function collectFolderSubtreeIds(folders: FolderDoc[], rootId: string): Set<string> {
  const children = buildFolderChildrenMap(folders);
  const out = new Set<string>();
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    for (const c of children.get(id) || []) stack.push(c.id);
  }
  return out;
}

/** Can `folderId` be moved into `newParentId` ('' = top level)? */
export function canMoveFolder(folders: FolderDoc[], folderId: string, newParentId: string): boolean {
  if (!folders.some((f) => f.id === folderId)) return false;
  if (newParentId === ROOT) return true;
  if (newParentId === folderId) return false;
  if (!folders.some((f) => f.id === newParentId)) return false;
  return !collectFolderSubtreeIds(folders, folderId).has(newParentId);
}

/**
 * Deleting a folder keeps everything inside it: its sub-folders and pages move up
 * to the deleted folder's parent.
 */
export function planFolderDelete(
  folders: FolderDoc[],
  pages: PageDoc[],
  folderId: string
): { newParentId: string; folderIds: string[]; pageIds: string[] } {
  const byId = indexFolders(folders);
  const newParentId = effectiveParentIn(byId, folderId);
  const folderIds = folders
    .filter((f) => f.id !== folderId && effectiveParentIn(byId, f.id) === folderId)
    .map((f) => f.id);
  const pageIds = pages.filter((p) => (p.folderId || '') === folderId).map((p) => p.id);
  return { newParentId, folderIds, pageIds };
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

/** Ids of all descendants of `rootId` (not including it). Cycle-safe. */
export function collectPageDescendantIds(pages: PageDoc[], rootId: string): string[] {
  const children = new Map<string, string[]>();
  for (const p of pages) {
    if (!p.parentId || p.parentId === p.id) continue;
    const list = children.get(p.parentId) || [];
    list.push(p.id);
    children.set(p.parentId, list);
  }
  const out: string[] = [];
  const seen = new Set<string>([rootId]);
  const stack = [...(children.get(rootId) || [])];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    stack.push(...(children.get(id) || []));
  }
  return out;
}

/** Can page `pageId` become a sub-page of `newParentId`? */
export function canNestPage(pages: PageDoc[], pageId: string, newParentId: string): boolean {
  if (!newParentId) return true;
  if (pageId === newParentId) return false;
  if (!pages.some((p) => p.id === newParentId)) return false;
  return !collectPageDescendantIds(pages, pageId).includes(newParentId);
}

/** Page ancestors from the root down to (not including) `pageId`. Cycle-safe. */
export function getPageAncestors(pages: PageDoc[], pageId: string): PageDoc[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const chain: PageDoc[] = [];
  const seen = new Set<string>([pageId]);
  let cur = byId.get(pageId)?.parentId || '';
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const p = byId.get(cur);
    if (!p || p.isTrashed) break;
    chain.unshift(p);
    cur = p.parentId || '';
  }
  return chain;
}

export type SortMode = 'manual' | 'alpha' | 'edited' | 'created';

export function sortPages(pages: PageDoc[], mode: SortMode): PageDoc[] {
  const list = [...pages];
  switch (mode) {
    case 'alpha':
      return list.sort((a, b) =>
        (a.title || 'Untitled').localeCompare(b.title || 'Untitled', undefined, { numeric: true, sensitivity: 'base' })
      );
    case 'edited':
      return list.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
    case 'created':
      return list.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    default:
      return list.sort((a, b) => a.order - b.order || (a.createdAtMs || 0) - (b.createdAtMs || 0));
  }
}

export function sortFolders(folders: FolderDoc[], mode: SortMode): FolderDoc[] {
  const list = [...folders];
  if (mode === 'alpha') {
    return list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }
  return list.sort(compareByOrderThenName);
}
