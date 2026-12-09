/**
 * Import / export of notes as files (.txt, .md, .html, .docx, .zip) and full backups.
 */
import type JSZipType from 'jszip';
import {
  BLUEPRINT_LIMITS,
  createSafeId,
  sanitizeFolderFields,
  sanitizePageFields,
  type FolderDoc,
  type PageDoc,
} from '../types/workspace';
import { buildDocBlocks, getPageHtml, getPageReminders, getPageText } from './docStore';
import { collectFolderSubtreeIds, buildFolderChildrenMap } from './folderTree';
import { decodeEntities, escapeHtml, extractAttachmentIds, plainTextToHtml } from './htmlText';
import { htmlToMarkdown, markdownToHtml } from './markdown';

async function loadJSZip(): Promise<typeof JSZipType> {
  const mod = await import('jszip');
  return (mod.default || mod) as unknown as typeof JSZipType;
}

export function sanitizeFileSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .slice(0, 80)
    .trim();
  return cleaned || 'Untitled';
}

export function slugify(raw: string): string {
  return (raw || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'untitled';
}

// ---------------------------------------------------------------------------
// Converting a file's text to a page document
// ---------------------------------------------------------------------------

export interface ParsedDocument {
  title?: string;
  html: string;
}

export function parseTextFile(raw: string): ParsedDocument {
  const text = raw.replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  // Folio's own .txt export header: Title / ===== / Created: / Edited:
  if (lines.length >= 2 && lines[0].trim() && /^={3,}$/.test(lines[1].trim())) {
    let i = 2;
    while (i < lines.length && (/^(Created|Edited):/.test(lines[i]) || lines[i].trim() === '')) i++;
    return { title: lines[0].trim().slice(0, BLUEPRINT_LIMITS.TITLE_MAX), html: plainTextToHtml(lines.slice(i).join('\n')) };
  }
  return { html: plainTextToHtml(text) };
}

export function parseMarkdownFile(raw: string): ParsedDocument {
  const text = raw.replace(/\r\n?/g, '\n');
  const match = /^\s*#\s+(.+)\n?/.exec(text);
  if (match) {
    return {
      title: match[1].trim().slice(0, BLUEPRINT_LIMITS.TITLE_MAX),
      html: markdownToHtml(text.slice(match[0].length)),
    };
  }
  return { html: markdownToHtml(text) };
}

export function parseHtmlFile(raw: string): ParsedDocument {
  let html = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|iframe|object|embed)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|meta|link)[^>]*>/gi, '');
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  if (bodyMatch) html = bodyMatch[1];
  html = html.replace(/<\/?(html|head|body)[^>]*>/gi, '').replace(/<title[\s\S]*?<\/title>/gi, '');
  // Drop inline event handlers and javascript: URLs defensively (the editor schema drops them too).
  html = html.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/javascript:/gi, '');
  const title = titleMatch ? decodeEntities(titleMatch[1].replace(/<[^>]+>/g, '')).trim() : undefined;
  return { title: title ? title.slice(0, BLUEPRINT_LIMITS.TITLE_MAX) : undefined, html: html.trim() || '<p></p>' };
}

export async function parseDocxFile(buffer: ArrayBuffer): Promise<ParsedDocument> {
  const mammothModule = await import('mammoth');
  const mammoth = (mammothModule as unknown as { default?: typeof mammothModule }).default || mammothModule;
  const result = await mammoth.convertToHtml(
    { arrayBuffer: buffer },
    {
      // Images inside Word files are not imported (they would exceed sync limits).
      convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })),
    }
  );
  return { html: (result.value || '').replace(/<img[^>]*src=""[^>]*>/g, '') || '<p></p>' };
}

const TEXT_EXT = /\.(txt|text)$/i;
const MD_EXT = /\.(md|markdown|mdown)$/i;
const HTML_EXT = /\.(html|htm)$/i;
const DOCX_EXT = /\.docx$/i;

export function isImportableName(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.includes('__macosx/') || lower.endsWith('.ds_store')) return false;
  return TEXT_EXT.test(lower) || MD_EXT.test(lower) || HTML_EXT.test(lower) || DOCX_EXT.test(lower);
}

export function stripExtension(fileName: string): string {
  const base = fileName.split('/').pop() || fileName;
  return base.replace(/\.(txt|text|md|markdown|mdown|html|htm|docx)$/i, '').replace(/^\d+\s*-\s*/, '').trim() || 'Imported note';
}

async function parseByName(name: string, getText: () => Promise<string>, getBuffer: () => Promise<ArrayBuffer>) {
  if (DOCX_EXT.test(name)) return parseDocxFile(await getBuffer());
  const text = await getText();
  if (MD_EXT.test(name)) return parseMarkdownFile(text);
  if (HTML_EXT.test(name)) return parseHtmlFile(text);
  return parseTextFile(text);
}

function makePage(
  ownerId: string,
  opts: { title: string; html: string; folderId: string; parentId?: string; order: number; icon?: string }
): PageDoc {
  const now = Date.now();
  const clean = sanitizePageFields({
    parentId: opts.parentId || '',
    folderId: opts.folderId,
    title: opts.title.slice(0, BLUEPRINT_LIMITS.TITLE_MAX),
    icon: opts.icon || '📝',
    order: opts.order,
    blocks: buildDocBlocks(opts.html, []),
  });
  return { id: createSafeId('pg'), ownerId, ...clean, createdAtMs: now, updatedAtMs: now };
}

function makeFolder(ownerId: string, name: string, parentId: string, order: number): FolderDoc {
  const now = Date.now();
  const clean = sanitizeFolderFields({ name, parentId, icon: '📁', order });
  return { id: createSafeId('fld'), ownerId, ...clean, createdAtMs: now, updatedAtMs: now };
}

export interface ImportResult {
  pages: PageDoc[];
  folders: FolderDoc[];
  skipped: string[];
}

/** Imports a zip: directories become folders, supported files become notes. */
export async function importZipBuffer(
  data: ArrayBuffer | Uint8Array,
  targetFolderId: string,
  ownerId: string,
  startOrder: number
): Promise<ImportResult> {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(data);
  const result: ImportResult = { pages: [], folders: [], skipped: [] };
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  const supported = entries.filter((e) => isImportableName(e.name));
  for (const e of entries) if (!isImportableName(e.name) && !e.name.toLowerCase().includes('__macosx/')) result.skipped.push(e.name);
  if (supported.length === 0) return result;

  // Strip a single shared wrapper directory (like exported folder zips).
  const split = supported.map((e) => e.name.split('/').filter(Boolean));
  const tops = new Set(split.map((parts) => (parts.length > 1 ? parts[0] : '')));
  const stripTop = tops.size === 1 && !tops.has('');

  const folderByPath = new Map<string, string>();
  let order = startOrder;
  const ensureFolder = (dirParts: string[]): string => {
    if (dirParts.length === 0) return targetFolderId;
    const key = dirParts.join('/').toLowerCase();
    const existing = folderByPath.get(key);
    if (existing) return existing;
    const parentId = ensureFolder(dirParts.slice(0, -1));
    const folder = makeFolder(ownerId, dirParts[dirParts.length - 1], parentId, order++);
    result.folders.push(folder);
    folderByPath.set(key, folder.id);
    return folder.id;
  };

  const items = supported
    .map((entry, i) => ({ entry, parts: stripTop ? split[i].slice(1) : split[i] }))
    .sort((a, b) => a.parts.join('/').localeCompare(b.parts.join('/'), undefined, { numeric: true }));

  for (const { entry, parts } of items) {
    const folderId = ensureFolder(parts.slice(0, -1));
    const name = parts[parts.length - 1] || entry.name;
    try {
      const parsed = await parseByName(
        name,
        () => entry.async('string'),
        () => entry.async('arraybuffer')
      );
      result.pages.push(
        makePage(ownerId, { title: parsed.title || stripExtension(name), html: parsed.html, folderId, order: order++ })
      );
    } catch {
      result.skipped.push(entry.name);
    }
  }
  return result;
}

export async function importNotesFromFiles(
  files: File[],
  targetFolderId: string,
  ownerId: string,
  startOrder: number
): Promise<ImportResult> {
  const result: ImportResult = { pages: [], folders: [], skipped: [] };
  let order = startOrder;
  for (const file of files) {
    const name = file.name;
    try {
      if (/\.zip$/i.test(name)) {
        const sub = await importZipBuffer(await file.arrayBuffer(), targetFolderId, ownerId, order);
        result.pages.push(...sub.pages);
        result.folders.push(...sub.folders);
        result.skipped.push(...sub.skipped);
        order += sub.pages.length + sub.folders.length;
      } else if (isImportableName(name) || file.type.startsWith('text/')) {
        const parsed = await parseByName(
          name,
          () => file.text(),
          () => file.arrayBuffer()
        );
        result.pages.push(
          makePage(ownerId, {
            title: parsed.title || stripExtension(name),
            html: parsed.html,
            folderId: targetFolderId,
            order: order++,
          })
        );
      } else {
        result.skipped.push(name);
      }
    } catch {
      result.skipped.push(name);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function pageToMarkdown(page: PageDoc): string {
  const body = htmlToMarkdown(getPageHtml(page.blocks));
  return `# ${page.title || 'Untitled'}\n\n${body}\n`;
}

export function pageToPlainText(page: PageDoc): string {
  const title = page.title || 'Untitled';
  const created = page.createdAtMs ? new Date(page.createdAtMs).toLocaleString() : '';
  const edited = page.updatedAtMs ? new Date(page.updatedAtMs).toLocaleString() : created;
  return `${title}\n${'='.repeat(Math.min(60, Math.max(8, title.length)))}\nCreated: ${created}\nEdited: ${edited}\n\n${getPageText(page.blocks)}\n`;
}

/** Pages inside a folder subtree (including sub-folders and sub-pages). */
export function collectFolderTreePages(pages: PageDoc[], folders: FolderDoc[], folderId: string): PageDoc[] {
  if (!folderId) return pages.filter((p) => !p.isTrashed);
  const ids = collectFolderSubtreeIds(folders, folderId);
  return pages.filter((p) => !p.isTrashed && ids.has(p.folderId || ''));
}

/** Builds a zip mirroring the folder structure: sub-folders and sub-pages become directories. */
export async function buildFolderZipArchive(
  rootName: string,
  allPages: PageDoc[],
  folders: FolderDoc[],
  folderId: string
): Promise<{ zip: JSZipType; fileCount: number; fileName: string }> {
  const JSZip = await loadJSZip();
  const zip = new JSZip();
  const rootDir = zip.folder(sanitizeFileSegment(rootName)) || zip;
  const active = allPages.filter((p) => !p.isTrashed);
  const childFolders = buildFolderChildrenMap(folders);
  const activeIds = new Set(active.map((p) => p.id));
  let fileCount = 0;

  const writePages = (container: JSZipType, items: PageDoc[], depth: number) => {
    if (depth > 30) return;
    const used = new Set<string>();
    const sorted = [...items].sort((a, b) => a.order - b.order);
    for (const page of sorted) {
      let base = sanitizeFileSegment(page.title || 'Untitled');
      let n = 2;
      while (used.has(base.toLowerCase())) base = `${sanitizeFileSegment(page.title || 'Untitled')} (${n++})`;
      used.add(base.toLowerCase());
      container.file(`${base}.md`, pageToMarkdown(page));
      fileCount++;
      const children = active.filter((c) => c.parentId === page.id && (c.folderId || '') === (page.folderId || ''));
      if (children.length > 0) writePages(container.folder(base) || container, children, depth + 1);
    }
  };

  const writeFolder = (container: JSZipType, fid: string, depth: number) => {
    if (depth > 30) return;
    const rootsHere = active.filter((p) => {
      if ((p.folderId || '') !== fid) return false;
      if (!p.parentId || !activeIds.has(p.parentId)) return true;
      const parent = active.find((x) => x.id === p.parentId);
      return (parent?.folderId || '') !== fid;
    });
    writePages(container, rootsHere, 0);
    const used = new Set<string>();
    for (const sub of childFolders.get(fid) || []) {
      let name = sanitizeFileSegment(sub.name);
      let n = 2;
      while (used.has(name.toLowerCase())) name = `${sanitizeFileSegment(sub.name)} (${n++})`;
      used.add(name.toLowerCase());
      writeFolder(container.folder(name) || container, sub.id, depth + 1);
    }
  };

  writeFolder(rootDir, folderId, 0);
  if (fileCount === 0) rootDir.file('README.txt', `"${rootName}" has no notes yet.\n`);
  return { zip, fileCount, fileName: `${slugify(rootName)}-notes.zip` };
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function exportFolderAsZip(
  name: string,
  pages: PageDoc[],
  folders: FolderDoc[],
  folderId: string
): Promise<number> {
  const { zip, fileCount, fileName } = await buildFolderZipArchive(name, pages, folders, folderId);
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(blob, fileName);
  return fileCount;
}

// ---------------------------------------------------------------------------
// Full backup (lossless) and restore
// ---------------------------------------------------------------------------

export const BACKUP_FILE = 'folio-backup.json';

export interface BackupAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  kind: 'image' | 'audio' | 'pdf';
  path: string;
}

export interface BackupData {
  app: 'folio';
  version: 2;
  exportedAt: string;
  folders: Array<{ id: string; parentId: string; name: string; icon: string; order: number }>;
  pages: Array<{
    id: string;
    parentId: string;
    folderId: string;
    title: string;
    icon: string;
    cover: string;
    fontStyle: string;
    fullWidth: boolean;
    isFavorite: boolean;
    isTrashed: boolean;
    order: number;
    html: string;
    reminders: Array<{ id: string; at: number; fired: boolean; label: string }>;
    createdAtMs: number;
    updatedAtMs: number;
  }>;
  attachments: BackupAttachment[];
}

export async function buildBackupZip(
  pages: PageDoc[],
  folders: FolderDoc[],
  getAttachment: (id: string) => Promise<{ blob: Blob; fileName: string; mimeType: string; kind: string } | null>
): Promise<Blob> {
  const JSZip = await loadJSZip();
  const zip = new JSZip();
  const data: BackupData = {
    app: 'folio',
    version: 2,
    exportedAt: new Date().toISOString(),
    folders: folders.map((f) => ({ id: f.id, parentId: f.parentId || '', name: f.name, icon: f.icon, order: f.order })),
    pages: pages.map((p) => ({
      id: p.id,
      parentId: p.parentId,
      folderId: p.folderId || '',
      title: p.title,
      icon: p.icon,
      cover: p.cover,
      fontStyle: p.fontStyle,
      fullWidth: p.fullWidth,
      isFavorite: p.isFavorite,
      isTrashed: p.isTrashed,
      order: p.order,
      html: getPageHtml(p.blocks),
      reminders: getPageReminders(p.blocks),
      createdAtMs: p.createdAtMs || Date.now(),
      updatedAtMs: p.updatedAtMs || Date.now(),
    })),
    attachments: [],
  };

  const ids = new Set<string>();
  for (const p of data.pages) for (const id of extractAttachmentIds(p.html)) ids.add(id);
  for (const id of ids) {
    try {
      const att = await getAttachment(id);
      if (!att) continue;
      const path = `attachments/${id}-${sanitizeFileSegment(att.fileName)}`;
      zip.file(path, att.blob);
      const kind = att.kind === 'audio' || att.kind === 'pdf' ? att.kind : 'image';
      data.attachments.push({ id, fileName: att.fileName, mimeType: att.mimeType, kind, path });
    } catch {
      // Missing attachments are skipped; the note text is still backed up.
    }
  }

  zip.file(BACKUP_FILE, JSON.stringify(data, null, 1));
  // Human-readable copies (open with any text editor).
  const readable = zip.folder('notes (readable)');
  if (readable) {
    const used = new Set<string>();
    for (const p of pages.filter((x) => !x.isTrashed)) {
      let base = sanitizeFileSegment(p.title || 'Untitled');
      let n = 2;
      while (used.has(base.toLowerCase())) base = `${sanitizeFileSegment(p.title || 'Untitled')} (${n++})`;
      used.add(base.toLowerCase());
      readable.file(`${base}.md`, pageToMarkdown(p));
    }
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export interface RestorePlan {
  folders: FolderDoc[];
  pages: PageDoc[];
  attachments: Array<{ oldId: string; newId: string; blob: Blob; fileName: string; mimeType: string; kind: 'image' | 'audio' | 'pdf' }>;
}

/** Reads a backup zip and returns copies with fresh ids, placed under `targetFolderId`. */
export async function readBackupZip(
  data: ArrayBuffer | Uint8Array,
  ownerId: string,
  targetFolderId: string,
  startOrder: number
): Promise<RestorePlan | null> {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(data);
  const file = zip.file(BACKUP_FILE);
  if (!file) return null;
  const backup = JSON.parse(await file.async('string')) as BackupData;
  if (backup?.app !== 'folio' || !Array.isArray(backup.pages)) throw new Error('This is not a Folio backup file.');

  const folderMap = new Map<string, string>();
  for (const f of backup.folders || []) folderMap.set(f.id, createSafeId('fld'));
  const pageMap = new Map<string, string>();
  for (const p of backup.pages) pageMap.set(p.id, createSafeId('pg'));

  const attachments: RestorePlan['attachments'] = [];
  const attMap = new Map<string, string>();
  for (const a of backup.attachments || []) {
    const entry = zip.file(a.path);
    if (!entry) continue;
    const blob = new Blob([await entry.async('arraybuffer')], { type: a.mimeType });
    const newId = createSafeId('att');
    attMap.set(a.id, newId);
    attachments.push({ oldId: a.id, newId, blob, fileName: a.fileName, mimeType: a.mimeType, kind: a.kind });
  }

  const now = Date.now();
  let order = startOrder;
  const folders: FolderDoc[] = (backup.folders || []).map((f) => {
    const clean = sanitizeFolderFields({
      name: f.name,
      icon: f.icon,
      order: order++,
      parentId: f.parentId && folderMap.has(f.parentId) ? folderMap.get(f.parentId) : targetFolderId,
    });
    return { id: folderMap.get(f.id)!, ownerId, ...clean, createdAtMs: now, updatedAtMs: now };
  });

  const pages: PageDoc[] = backup.pages.map((p) => {
    let html = String(p.html || '<p></p>');
    for (const [oldId, newId] of attMap) html = html.split(`data-attachment-id="${oldId}"`).join(`data-attachment-id="${newId}"`);
    for (const [oldId, newId] of pageMap) html = html.split(`folio://page/${oldId}"`).join(`folio://page/${newId}"`);
    const clean = sanitizePageFields({
      parentId: p.parentId && pageMap.has(p.parentId) ? pageMap.get(p.parentId) : '',
      folderId: p.folderId && folderMap.has(p.folderId) ? folderMap.get(p.folderId) : targetFolderId,
      title: p.title,
      icon: p.icon,
      cover: p.cover,
      fontStyle: p.fontStyle as PageDoc['fontStyle'],
      fullWidth: p.fullWidth,
      isFavorite: p.isFavorite,
      isTrashed: p.isTrashed,
      order: order++,
      blocks: buildDocBlocks(html, (p.reminders || []).map((r) => ({ ...r, id: createSafeId('rem') }))),
    });
    return {
      id: pageMap.get(p.id)!,
      ownerId,
      ...clean,
      createdAtMs: p.createdAtMs || now,
      updatedAtMs: p.updatedAtMs || now,
    };
  });

  return { folders, pages, attachments };
}

/** Computes moving a page (and all its sub-pages) into a folder. */
export function computeRecursiveFolderMove(
  allPages: PageDoc[],
  rootPageId: string,
  targetFolderId: string
): { movedIds: Set<string>; clearRootParent: boolean; updatedPages: PageDoc[] } {
  const childrenMap = new Map<string, PageDoc[]>();
  for (const p of allPages) {
    if (p.parentId) {
      const list = childrenMap.get(p.parentId) || [];
      list.push(p);
      childrenMap.set(p.parentId, list);
    }
  }
  const movedIds = new Set<string>();
  const stack = [rootPageId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (movedIds.has(id)) continue;
    movedIds.add(id);
    for (const ch of childrenMap.get(id) || []) stack.push(ch.id);
  }
  const rootPage = allPages.find((p) => p.id === rootPageId);
  const clearRootParent = Boolean(rootPage && rootPage.parentId && !movedIds.has(rootPage.parentId));
  const now = Date.now();
  const updatedPages = allPages.map((p) => {
    if (!movedIds.has(p.id)) return p;
    return {
      ...p,
      folderId: targetFolderId,
      parentId: p.id === rootPageId && clearRootParent ? '' : p.parentId,
      updatedAtMs: now,
    };
  });
  return { movedIds, clearRootParent, updatedPages };
}

export { escapeHtml };
