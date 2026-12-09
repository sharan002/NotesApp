import JSZip from 'jszip';
import {
  BLUEPRINT_LIMITS,
  createEmptyBlock,
  createSafeId,
  sanitizeBlock,
  sanitizePageFields,
  type BlockItem,
  type PageDoc,
} from '../types/workspace';

function sanitizeFileSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  return cleaned || 'Untitled';
}

export function formatPageAsText(page: PageDoc): string {
  const lines: string[] = [];
  const title = page.title?.trim() || 'Untitled';
  const createdStr = page.createdAtMs ? new Date(page.createdAtMs).toLocaleString() : 'Unknown';
  const editedStr = page.updatedAtMs ? new Date(page.updatedAtMs).toLocaleString() : createdStr;

  lines.push(title);
  lines.push('='.repeat(Math.min(60, Math.max(8, title.length))));
  lines.push(`Created: ${createdStr}`);
  lines.push(`Edited: ${editedStr}`);
  lines.push('');

  let listCounter = 0;
  for (const b of page.blocks) {
    const indent = '  '.repeat(Math.max(0, b.indent || 0));
    const reminderNote = b.reminderAt
      ? ` [Reminder: ${new Date(b.reminderAt).toLocaleString()}]`
      : '';

    if (b.type === 'numbered') {
      listCounter += 1;
    } else {
      listCounter = 0;
    }

    switch (b.type) {
      case 'h1':
        lines.push(`# ${b.content}${reminderNote}`, '');
        break;
      case 'h2':
        lines.push(`## ${b.content}${reminderNote}`, '');
        break;
      case 'h3':
        lines.push(`### ${b.content}${reminderNote}`, '');
        break;
      case 'bullet':
        lines.push(`${indent}- ${b.content}${reminderNote}`);
        break;
      case 'numbered':
        lines.push(`${indent}${listCounter}. ${b.content}${reminderNote}`);
        break;
      case 'todo':
        lines.push(`${indent}- [${b.checked ? 'x' : ' '}] ${b.content}${reminderNote}`);
        break;
      case 'quote':
        lines.push(`> ${b.content}${reminderNote}`, '');
        break;
      case 'callout':
        lines.push(`${b.calloutIcon || '💡'} ${b.content}${reminderNote}`, '');
        break;
      case 'code':
        lines.push(`\`\`\`${b.language || ''}`, b.content, '```', '');
        break;
      case 'toggle':
        lines.push(`▸ ${b.content}${reminderNote}`);
        if (b.details) lines.push(`  ${b.details}`);
        lines.push('');
        break;
      case 'divider':
        lines.push('---', '');
        break;
      case 'page':
        lines.push(`[Subpage] ${b.content || 'Untitled'}`, '');
        break;
      case 'bookmark':
        lines.push(`${b.content || 'Bookmark'}: ${b.url || ''}${reminderNote}`, '');
        break;
      case 'image':
        lines.push(`[Image: ${b.fileName || 'image'}]${b.content ? ` ${b.content}` : ''}`, '');
        break;
      case 'audio':
        lines.push(`[Audio: ${b.fileName || 'audio'}]${b.content ? ` ${b.content}` : ''}`, '');
        break;
      case 'pdf':
        lines.push(`[PDF: ${b.fileName || 'document.pdf'}]${b.content ? ` ${b.content}` : ''}`, '');
        break;
      case 'table':
        if (b.tableRows && b.tableRows.length > 0) {
          for (const row of b.tableRows) {
            lines.push(`| ${row.cells.join(' | ')} |`);
          }
          lines.push('');
        }
        break;
      case 'toc':
        lines.push('[Table of Contents]', '');
        break;
      default:
        if (b.content || reminderNote) {
          lines.push(`${indent}${b.content}${reminderNote}`, '');
        }
        break;
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}

export async function buildFolderZipArchive(
  folderName: string,
  allPages: PageDoc[],
  folderId: string
): Promise<{ zip: JSZip; fileCount: number; fileName: string }> {
  const activePages = allPages.filter((p) => !p.isTrashed);
  const folderPages = collectFolderTreePages(activePages, folderId);

  const zip = new JSZip();
  const rootDirName = sanitizeFileSegment(folderName);
  const rootZip = zip.folder(rootDirName) || zip;

  const folderPageIds = new Set(folderPages.map((p) => p.id));
  const childrenByParent = new Map<string, PageDoc[]>();

  for (const p of folderPages) {
    const key = p.parentId && folderPageIds.has(p.parentId) ? p.parentId : '';
    const list = childrenByParent.get(key) || [];
    list.push(p);
    childrenByParent.set(key, list);
  }

  let fileCount = 0;

  const writeBranch = (parentId: string, container: JSZip, depth: number) => {
    if (depth > 15) return;
    const items = [...(childrenByParent.get(parentId) || [])].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0)
    );
    const padWidth = Math.max(2, String(items.length).length);
    const usedNames = new Set<string>();

    items.forEach((page, idx) => {
      const orderPrefix = String(idx + 1).padStart(padWidth, '0');
      const base = `${orderPrefix} - ${sanitizeFileSegment(page.title || 'Untitled')}`;
      let uniqueBase = base;
      let counter = 2;
      while (usedNames.has(uniqueBase.toLowerCase())) {
        uniqueBase = `${base} (${counter})`;
        counter += 1;
      }
      usedNames.add(uniqueBase.toLowerCase());

      container.file(`${uniqueBase}.txt`, formatPageAsText(page));
      fileCount += 1;

      const children = childrenByParent.get(page.id) || [];
      if (children.length > 0) {
        const subFolder = container.folder(uniqueBase) || container;
        writeBranch(page.id, subFolder, depth + 1);
      }
    });
  };

  writeBranch('', rootZip, 0);

  if (fileCount === 0) {
    rootZip.file('README.txt', `Folder "${folderName}" currently has no notes.\n`);
  }

  const archiveFileName = `${rootDirName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'folder'}-notes.zip`;
  return { zip, fileCount, fileName: archiveFileName };
}

export function collectFolderTreePages(activePages: PageDoc[], folderId: string): PageDoc[] {
  const resultMap = new Map<string, PageDoc>();
  const childrenMap = new Map<string, PageDoc[]>();

  for (const p of activePages) {
    if (p.parentId) {
      const list = childrenMap.get(p.parentId) || [];
      list.push(p);
      childrenMap.set(p.parentId, list);
    }
  }

  const addWithDescendants = (page: PageDoc, depth = 0) => {
    if (depth > 20 || resultMap.has(page.id)) return;
    resultMap.set(page.id, page);
    const children = childrenMap.get(page.id) || [];
    for (const child of children) {
      addWithDescendants(child, depth + 1);
    }
  };

  for (const p of activePages) {
    if ((p.folderId || '') === folderId) {
      addWithDescendants(p, 0);
    }
  }

  return Array.from(resultMap.values());
}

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
    const children = childrenMap.get(id) || [];
    for (const ch of children) {
      stack.push(ch.id);
    }
  }

  const rootPage = allPages.find((p) => p.id === rootPageId);
  const clearRootParent = Boolean(
    rootPage && rootPage.parentId && !movedIds.has(rootPage.parentId)
  );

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

export async function exportFolderAsZip(
  folderName: string,
  allPages: PageDoc[],
  folderId: string
): Promise<number> {
  const { zip, fileCount, fileName } = await buildFolderZipArchive(folderName, allPages, folderId);
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return fileCount;
}

export function parseMarkdownOrTextToBlocks(rawText: string): {
  extractedTitle?: string;
  blocks: BlockItem[];
} {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');

  let startIdx = 0;
  let extractedTitle: string | undefined;

  // Detect exported Folio header:
  // Title
  // ========
  // Created: ...
  // Edited: ...
  if (
    lines.length >= 2 &&
    lines[0].trim().length > 0 &&
    /^={3,}$/.test(lines[1].trim())
  ) {
    extractedTitle = lines[0].trim().slice(0, BLUEPRINT_LIMITS.TITLE_MAX);
    startIdx = 2;
    while (
      startIdx < lines.length &&
      (lines[startIdx].startsWith('Created:') ||
        lines[startIdx].startsWith('Edited:') ||
        lines[startIdx].trim() === '')
    ) {
      startIdx += 1;
    }
  } else if (lines.length >= 1 && lines[0].startsWith('# ')) {
    extractedTitle = lines[0].slice(2).trim().slice(0, BLUEPRINT_LIMITS.TITLE_MAX);
    startIdx = 1;
  }

  const blocks: BlockItem[] = [];
  let inCode = false;
  let codeLang = '';
  let codeLines: string[] = [];

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      if (!inCode) {
        inCode = true;
        codeLang = trimmed.slice(3).trim() || 'typescript';
        codeLines = [];
      } else {
        blocks.push(
          sanitizeBlock({
            ...createEmptyBlock('code', codeLines.join('\n')),
            language: codeLang,
          })
        );
        inCode = false;
        codeLang = '';
        codeLines = [];
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    if (trimmed === '') {
      continue;
    }

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      blocks.push(createEmptyBlock('divider', ''));
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push(createEmptyBlock('h3', trimmed.slice(4)));
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(createEmptyBlock('h2', trimmed.slice(3)));
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push(createEmptyBlock('h1', trimmed.slice(2)));
      continue;
    }

    const leadingSpaces = line.length - line.trimStart().length;
    const indent = Math.min(BLUEPRINT_LIMITS.BLOCK_INDENT_MAX, Math.floor(leadingSpaces / 2));

    const todoMatch = trimmed.match(/^[-*]\s+\[( |x|X)\]\s+(.*)$/);
    if (todoMatch) {
      blocks.push(
        sanitizeBlock({
          ...createEmptyBlock('todo', todoMatch[2]),
          checked: todoMatch[1].toLowerCase() === 'x',
          indent,
        })
      );
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      blocks.push(
        sanitizeBlock({
          ...createEmptyBlock('bullet', bulletMatch[1]),
          indent,
        })
      );
      continue;
    }

    const numberedMatch = trimmed.match(/^\d+\.\s+(.*)$/);
    if (numberedMatch) {
      blocks.push(
        sanitizeBlock({
          ...createEmptyBlock('numbered', numberedMatch[1]),
          indent,
        })
      );
      continue;
    }

    if (trimmed.startsWith('> ')) {
      blocks.push(createEmptyBlock('quote', trimmed.slice(2)));
      continue;
    }

    blocks.push(createEmptyBlock('paragraph', trimmed));
  }

  if (inCode && codeLines.length > 0) {
    blocks.push(
      sanitizeBlock({
        ...createEmptyBlock('code', codeLines.join('\n')),
        language: codeLang,
      })
    );
  }

  if (blocks.length === 0) {
    blocks.push(createEmptyBlock('paragraph', ''));
  }

  return {
    extractedTitle,
    blocks: blocks.slice(0, BLUEPRINT_LIMITS.BLOCKS_MAX),
  };
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.(txt|md|markdown|text)$/i, '').trim() || 'Imported Note';
}

function isSupportedTextPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  if (lower.includes('__macosx/') || lower.endsWith('/.ds_store') || lower === '.ds_store') {
    return false;
  }
  return /\.(txt|md|markdown|text)$/i.test(lower);
}

export async function importZipBufferToPages(
  data: ArrayBuffer | Uint8Array,
  targetFolderId: string,
  ownerId: string,
  startOrder: number
): Promise<PageDoc[]> {
  const zip = await JSZip.loadAsync(data);
  const entries: { path: string; text: string }[] = [];

  const fileEntries = Object.values(zip.files).filter(
    (entry) => !entry.dir && isSupportedTextPath(entry.name)
  );
  fileEntries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of fileEntries) {
    const text = await entry.async('string');
    entries.push({ path: entry.name, text });
  }

  if (entries.length === 0) return [];

  // Strip shared single top-level wrapper folder if present (like exported folder zips)
  const splitPaths = entries.map((e) => e.path.split('/').filter(Boolean));
  const topSegments = new Set(splitPaths.map((parts) => (parts.length > 1 ? parts[0] : '')));
  const stripTopWrapper =
    topSegments.size === 1 && !topSegments.has('') && splitPaths.every((parts) => parts.length > 1);

  const normalizedEntries = entries.map((e, idx) => {
    const parts = splitPaths[idx];
    const effectiveParts = stripTopWrapper ? parts.slice(1) : parts;
    return {
      relPath: effectiveParts.join('/'),
      parts: effectiveParts,
      text: e.text,
    };
  });

  // Map path without extension -> pageId so nested folder pages attach cleanly
  const pathKeyToId = new Map<string, string>();
  const createdPages: PageDoc[] = [];
  const now = Date.now();
  let order = startOrder;

  // Sort shallower entries first so parent pages get created before child pages
  normalizedEntries.sort((a, b) => a.parts.length - b.parts.length || a.relPath.localeCompare(b.relPath));

  for (const item of normalizedEntries) {
    const fileName = item.parts[item.parts.length - 1] || 'Imported Note.txt';
    const baseTitle = stripExtension(fileName);
    const parsed = parseMarkdownOrTextToBlocks(item.text);
    const pageTitle = (parsed.extractedTitle || baseTitle).slice(0, BLUEPRINT_LIMITS.TITLE_MAX);

    const parentDirParts = item.parts.slice(0, -1);
    let parentId = '';
    if (parentDirParts.length > 0) {
      const parentKey = parentDirParts.join('/').toLowerCase();
      if (pathKeyToId.has(parentKey)) {
        parentId = pathKeyToId.get(parentKey)!;
      } else {
        // Create container parent page for subfolder if no matching sibling file existed
        let grandParentId = '';
        if (parentDirParts.length > 1) {
          grandParentId = pathKeyToId.get(parentDirParts.slice(0, -1).join('/').toLowerCase()) || '';
        }
        const containerId = createSafeId('pg');
        const containerTitle = parentDirParts[parentDirParts.length - 1];
        const cleanContainer = sanitizePageFields({
          parentId: grandParentId,
          folderId: targetFolderId,
          title: containerTitle,
          icon: '📄',
          order: order++,
          blocks: [createEmptyBlock('paragraph', '')],
        });
        createdPages.push({
          id: containerId,
          ownerId,
          ...cleanContainer,
          createdAtMs: now,
          updatedAtMs: now,
        });
        pathKeyToId.set(parentKey, containerId);
        parentId = containerId;
      }
    }

    const pageId = createSafeId('pg');
    const clean = sanitizePageFields({
      parentId,
      folderId: targetFolderId,
      title: pageTitle,
      icon: '📝',
      order: order++,
      blocks: parsed.blocks,
    });

    createdPages.push({
      id: pageId,
      ownerId,
      ...clean,
      createdAtMs: now,
      updatedAtMs: now,
    });

    const withoutExtKey = [...parentDirParts, baseTitle].join('/').toLowerCase();
    pathKeyToId.set(withoutExtKey, pageId);
  }

  return createdPages;
}

export async function importNotesFromFiles(
  files: File[],
  targetFolderId: string,
  ownerId: string,
  startOrder: number
): Promise<PageDoc[]> {
  const imported: PageDoc[] = [];
  let nextOrder = startOrder;
  const now = Date.now();

  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      const buf = await file.arrayBuffer();
      const zipPages = await importZipBufferToPages(buf, targetFolderId, ownerId, nextOrder);
      imported.push(...zipPages);
      nextOrder += zipPages.length;
    } else if (isSupportedTextPath(lower) || file.type.startsWith('text/')) {
      const text = await file.text();
      const parsed = parseMarkdownOrTextToBlocks(text);
      const clean = sanitizePageFields({
        parentId: '',
        folderId: targetFolderId,
        title: (parsed.extractedTitle || stripExtension(file.name)).slice(0, BLUEPRINT_LIMITS.TITLE_MAX),
        icon: '📝',
        order: nextOrder++,
        blocks: parsed.blocks,
      });
      imported.push({
        id: createSafeId('pg'),
        ownerId,
        ...clean,
        createdAtMs: now,
        updatedAtMs: now,
      });
    }
  }

  return imported;
}
