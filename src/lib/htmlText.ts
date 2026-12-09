/**
 * Small, dependency-free HTML helpers that work both in the browser and in Node
 * (used by search, word counts, exports and tests).
 */

const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
};

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+|#39);/g, (match, code: string) => {
    if (code[0] === '#') {
      const num = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      if (!Number.isFinite(num) || num < 0 || num > 0x10ffff) return match;
      try {
        return String.fromCodePoint(num);
      } catch {
        return match;
      }
    }
    return ENTITY_MAP[code] ?? ENTITY_MAP[code.toLowerCase()] ?? match;
  });
}

const BLOCK_END = /<\/(p|h[1-6]|li|div|tr|blockquote|pre|table|ul|ol|section|article|header|footer|details|summary)>/gi;

/** Converts HTML to readable plain text (keeps line structure). Never throws. */
export function htmlToPlainText(html: string): string {
  if (!html) return '';
  try {
    let text = html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<hr\s*\/?>/gi, '\n---\n')
      .replace(/<li[^>]*data-checked="true"[^>]*>/gi, '\n[x] ')
      .replace(/<li[^>]*data-checked="false"[^>]*>/gi, '\n[ ] ')
      .replace(/<li[^>]*>/gi, '\n• ')
      .replace(/<\/t[dh]>/gi, '\t')
      .replace(BLOCK_END, '\n')
      .replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, ' [image: $1] ')
      .replace(/<[^>]+>/g, '');
    text = decodeEntities(text);
    return text
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\n+/, '')
      .trimEnd();
  } catch {
    return '';
  }
}

/** Converts plain text into simple paragraphs. Blank lines become empty paragraphs. */
export function plainTextToHtml(text: string): string {
  const normalized = (text || '').replace(/\r\n?/g, '\n');
  if (!normalized) return '<p></p>';
  return normalized
    .split('\n')
    .map((line) => (line.length === 0 ? '<p></p>' : `<p>${escapeHtml(line)}</p>`))
    .join('');
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Attachment ids referenced by an HTML document (images and file attachments). */
export function extractAttachmentIds(html: string): string[] {
  const ids = new Set<string>();
  const re = /data-attachment-id="([a-zA-Z0-9_-]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) ids.add(m[1]);
  return [...ids];
}

export const PAGE_LINK_PREFIX = 'folio://page/';

export function pageLinkHref(pageId: string): string {
  return `${PAGE_LINK_PREFIX}${pageId}`;
}

export function parsePageLink(href: string | null | undefined): string | null {
  if (!href || !href.startsWith(PAGE_LINK_PREFIX)) return null;
  const id = href.slice(PAGE_LINK_PREFIX.length).replace(/[^a-zA-Z0-9_-]/g, '');
  return id || null;
}

/** Builds a short snippet around the first match of `query` in `text`. */
export function makeSnippet(text: string, query: string, radius = 60): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!query) return flat.slice(0, radius * 2);
  const idx = flat.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return flat.slice(0, radius * 2);
  const start = Math.max(0, idx - radius);
  const end = Math.min(flat.length, idx + query.length + radius);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}
