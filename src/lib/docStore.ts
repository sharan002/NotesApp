/**
 * Document storage format.
 *
 * A page is a single rich-text document (HTML produced by the editor). To stay
 * compatible with the existing Firestore security rules, the HTML is stored in
 * the page's `blocks` array as ordered "chunk" items (`color: 'doc'`), and page
 * reminders are stored as items with `color: 'reminder'`.
 *
 * Pages written by older versions of the app (one item per paragraph / list
 * item / image ...) are converted to HTML on read, so no note is ever lost.
 */
import {
  BLUEPRINT_LIMITS,
  createEmptyBlock,
  createSafeId,
  type BlockItem,
} from '../types/workspace';
import { escapeHtml, htmlToPlainText, pageLinkHref, plainTextToHtml } from './htmlText';
import { expandPlainBlocksIfNeeded } from './plainText';

export const DOC_MARK = 'doc';
export const REMINDER_MARK = 'reminder';
/** Max characters per stored chunk (rules allow 50 000). */
export const DOC_CHUNK_SIZE = 45000;
/** Firestore documents are limited to 1 MiB; keep a safety margin. */
export const MAX_DOC_BYTES = 900 * 1024;

export interface PageReminder {
  id: string;
  at: number;
  fired: boolean;
  label: string;
}

export function isDocFormat(blocks: BlockItem[]): boolean {
  return blocks.some((b) => b.color === DOC_MARK);
}

const htmlCache = new WeakMap<BlockItem[], string>();

/** Returns the page document as HTML (cached per blocks array). Never throws. */
export function getPageHtml(blocks: BlockItem[] | undefined | null): string {
  if (!Array.isArray(blocks) || blocks.length === 0) return '<p></p>';
  const cached = htmlCache.get(blocks);
  if (cached !== undefined) return cached;
  let html: string;
  try {
    if (isDocFormat(blocks)) {
      html = blocks
        .filter((b) => b.color === DOC_MARK)
        .sort((a, b) => chunkIndex(a.id) - chunkIndex(b.id))
        .map((b) => b.content)
        .join('');
    } else {
      html = legacyBlocksToHtml(blocks.filter((b) => b.color !== REMINDER_MARK));
    }
  } catch {
    html = plainTextToHtml(blocks.map((b) => b.content || '').join('\n'));
  }
  if (!html) html = '<p></p>';
  htmlCache.set(blocks, html);
  return html;
}

function chunkIndex(id: string): number {
  const n = parseInt(id.replace(/^doc/, ''), 10);
  return Number.isFinite(n) ? n : 0;
}

const textCache = new WeakMap<BlockItem[], string>();

/** Plain text of a page (cached per blocks array). */
export function getPageText(blocks: BlockItem[] | undefined | null): string {
  if (!Array.isArray(blocks)) return '';
  const cached = textCache.get(blocks);
  if (cached !== undefined) return cached;
  const text = htmlToPlainText(getPageHtml(blocks));
  textCache.set(blocks, text);
  return text;
}

export function getPageReminders(blocks: BlockItem[] | undefined | null): PageReminder[] {
  if (!Array.isArray(blocks)) return [];
  const out: PageReminder[] = [];
  for (const b of blocks) {
    if (typeof b.reminderAt === 'number' && b.reminderAt > 0) {
      out.push({
        id: b.id,
        at: b.reminderAt,
        fired: Boolean(b.reminderFired),
        label: (b.reminderLabel || (b.color === REMINDER_MARK ? b.content : b.content) || '').slice(
          0,
          BLUEPRINT_LIMITS.REMINDER_LABEL_MAX
        ),
      });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Splits a string into chunks without breaking UTF-16 surrogate pairs. */
export function splitIntoChunks(text: string, size = DOC_CHUNK_SIZE): string[] {
  if (!text) return [''];
  const chunks: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + size);
    if (end < text.length) {
      const code = text.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end -= 1;
    }
    chunks.push(text.slice(i, end));
    i = end;
  }
  return chunks;
}

/** Builds the stored blocks for a page from its HTML and reminders. */
export function buildDocBlocks(html: string, reminders: PageReminder[]): BlockItem[] {
  const safeReminders = reminders.slice(0, 50);
  const maxChunks = BLUEPRINT_LIMITS.BLOCKS_MAX - safeReminders.length;
  const chunks = splitIntoChunks(html || '<p></p>').slice(0, maxChunks);
  const docBlocks: BlockItem[] = chunks.map((content, i) => ({
    ...createEmptyBlock('paragraph', ''),
    id: `doc${i}`,
    content,
    color: DOC_MARK,
  }));
  const reminderBlocks: BlockItem[] = safeReminders.map((r) => ({
    ...createEmptyBlock('paragraph', ''),
    id: (r.id || createSafeId('rem')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, BLUEPRINT_LIMITS.BLOCK_ID_MAX) || createSafeId('rem'),
    content: r.label.slice(0, BLUEPRINT_LIMITS.REMINDER_LABEL_MAX),
    color: REMINDER_MARK,
    reminderAt: Math.round(r.at),
    reminderFired: r.fired,
    ...(r.label ? { reminderLabel: r.label.slice(0, BLUEPRINT_LIMITS.REMINDER_LABEL_MAX) } : {}),
  }));
  return [...docBlocks, ...reminderBlocks];
}

/** Replaces only the reminders of a page, converting legacy pages to the doc format. */
export function withReminders(blocks: BlockItem[], reminders: PageReminder[]): BlockItem[] {
  return buildDocBlocks(getPageHtml(blocks), reminders);
}

export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/** Approximate stored size of a page (title + blocks), in bytes. */
export function estimatePageBytes(title: string, blocks: BlockItem[]): number {
  let total = utf8Length(title) + 600;
  for (const b of blocks) total += utf8Length(b.content) + 260 + utf8Length(b.details || '');
  return total;
}

// ---------------------------------------------------------------------------
// Legacy (block-per-paragraph) conversion
// ---------------------------------------------------------------------------

function inlineText(text: string): string {
  let html = escapeHtml(text || '');
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  return html.replace(/\n/g, '<br>');
}

function para(text: string): string {
  return text ? `<p>${inlineText(text)}</p>` : '<p></p>';
}

type ListKind = 'ul' | 'ol' | 'task';
interface OpenList {
  kind: ListKind;
  liOpen: boolean;
}

function openTag(kind: ListKind): string {
  return kind === 'task' ? '<ul data-type="taskList">' : `<${kind}>`;
}
function closeTag(kind: ListKind): string {
  return kind === 'ol' ? '</ol>' : '</ul>';
}

export function legacyBlocksToHtml(rawBlocks: BlockItem[]): string {
  const blocks = expandPlainBlocksIfNeeded(rawBlocks);
  const out: string[] = [];
  const stack: OpenList[] = [];

  const closeAllLists = () => {
    while (stack.length) {
      const top = stack.pop()!;
      if (top.liOpen) out.push('</li>');
      out.push(closeTag(top.kind));
    }
  };

  for (const b of blocks) {
    const isList = b.type === 'bullet' || b.type === 'numbered' || b.type === 'todo';
    if (!isList) {
      closeAllLists();
    }
    switch (b.type) {
      case 'bullet':
      case 'numbered':
      case 'todo': {
        const kind: ListKind = b.type === 'bullet' ? 'ul' : b.type === 'numbered' ? 'ol' : 'task';
        let level = Math.max(0, Math.min(BLUEPRINT_LIMITS.BLOCK_INDENT_MAX, b.indent || 0));
        if (stack.length === 0) level = 0;
        else level = Math.min(level, stack[stack.length - 1].liOpen ? stack.length : stack.length - 1);
        // Close deeper lists
        while (stack.length > level + 1) {
          const top = stack.pop()!;
          if (top.liOpen) out.push('</li>');
          out.push(closeTag(top.kind));
        }
        // Same level but different list type -> start a new list
        if (stack.length === level + 1 && stack[level].kind !== kind) {
          const top = stack.pop()!;
          if (top.liOpen) out.push('</li>');
          out.push(closeTag(top.kind));
        }
        if (stack.length === level + 1) {
          if (stack[level].liOpen) out.push('</li>');
          stack[level].liOpen = false;
        } else {
          out.push(openTag(kind));
          stack.push({ kind, liOpen: false });
        }
        if (kind === 'task') {
          out.push(`<li data-type="taskItem" data-checked="${b.checked ? 'true' : 'false'}">${para(b.content)}`);
        } else {
          out.push(`<li>${para(b.content)}`);
        }
        stack[stack.length - 1].liOpen = true;
        break;
      }
      case 'h1':
      case 'h2':
      case 'h3':
        out.push(`<${b.type}>${inlineText(b.content)}</${b.type}>`);
        break;
      case 'quote':
        out.push(`<blockquote>${para(b.content)}</blockquote>`);
        break;
      case 'callout':
        out.push(`<blockquote>${para(`${b.calloutIcon || '💡'} ${b.content}`)}</blockquote>`);
        break;
      case 'code': {
        const lang = (b.language || '').replace(/[^a-zA-Z0-9_-]/g, '');
        out.push(`<pre><code${lang ? ` class="language-${lang}"` : ''}>${escapeHtml(b.content || '')}</code></pre>`);
        break;
      }
      case 'divider':
        out.push('<hr>');
        break;
      case 'toggle':
        out.push(`<p><strong>${inlineText(b.content)}</strong></p>`);
        if (b.details) out.push(plainTextToHtml(b.details));
        break;
      case 'page': {
        const title = escapeHtml(b.content || 'Subpage');
        out.push(
          b.refPageId ? `<p>📄 <a href="${pageLinkHref(b.refPageId)}">${title}</a></p>` : `<p>📄 ${title}</p>`
        );
        break;
      }
      case 'bookmark': {
        const url = (b.url || '').trim();
        if (url) {
          const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
          out.push(`<p><a href="${escapeHtml(href)}">${escapeHtml(b.content || url)}</a></p>`);
        } else if (b.content) {
          out.push(para(b.content));
        }
        break;
      }
      case 'image':
        if (b.attachmentId) {
          out.push(
            `<img data-attachment-id="${escapeHtml(b.attachmentId)}" alt="${escapeHtml(b.fileName || 'Image')}">`
          );
        }
        if (b.content) out.push(para(b.content));
        break;
      case 'audio':
      case 'pdf':
        if (b.attachmentId) {
          out.push(
            `<div data-type="file-attachment" data-attachment-id="${escapeHtml(b.attachmentId)}" data-kind="${b.type}" data-file-name="${escapeHtml(
              b.fileName || (b.type === 'pdf' ? 'Document.pdf' : 'Audio')
            )}" data-mime-type="${escapeHtml(b.mimeType || '')}" data-file-size="${Number(b.fileSize) || 0}"></div>`
          );
        }
        if (b.content) out.push(para(b.content));
        break;
      case 'table': {
        const rows = b.tableRows || [];
        if (rows.length > 0) {
          const width = Math.max(1, ...rows.map((r) => r.cells.length));
          const htmlRows = rows.map((r, ri) => {
            const cells = Array.from({ length: width }, (_, ci) => r.cells[ci] ?? '');
            const tag = ri === 0 ? 'th' : 'td';
            return `<tr>${cells.map((c) => `<${tag}>${para(c)}</${tag}>`).join('')}</tr>`;
          });
          out.push(`<table><tbody>${htmlRows.join('')}</tbody></table>`);
        }
        break;
      }
      case 'toc':
        break;
      default:
        out.push(para(b.content));
        break;
    }
  }
  closeAllLists();
  return out.join('') || '<p></p>';
}

/** Creates a new page's blocks from HTML (no reminders). */
export function htmlToNewPageBlocks(html: string): BlockItem[] {
  return buildDocBlocks(html || '<p></p>', []);
}
