/** Single-page export, print and clipboard helpers (browser only). */
import type { PageDoc } from '../types/workspace';
import { loadAttachmentUrl } from './attachmentStorage';
import { getPageHtml, getPageText } from './docStore';
import { downloadBlob, pageToMarkdown, pageToPlainText, slugify } from './folderZipIO';
import { escapeHtml } from './htmlText';
import { toast } from './toast';

const DOC_CSS = `
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.6; color: #1c1917; max-width: 760px; margin: 40px auto; padding: 0 24px; }
  h1.doc-title { font-size: 2em; margin-bottom: 0.2em; }
  .doc-meta { color: #78716c; font-size: 0.85em; margin-bottom: 2em; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #d6d3d1; padding: 6px 10px; vertical-align: top; }
  th { background: #f5f5f4; }
  blockquote { border-left: 3px solid #d6d3d1; margin-left: 0; padding-left: 1em; color: #57534e; }
  pre { background: #f5f5f4; padding: 12px; border-radius: 6px; white-space: pre-wrap; }
  code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.9em; }
  mark { padding: 0 2px; }
  ul[data-type="taskList"] { list-style: none; padding-left: 0.2em; }
  ul[data-type="taskList"] li { display: flex; gap: 0.5em; }
  ul[data-type="taskList"] li > label { flex: none; }
  .file-attachment { border: 1px solid #d6d3d1; border-radius: 8px; padding: 6px 10px; display: inline-block; }
  @media print { body { margin: 0; max-width: none; } }
`;

async function blobUrlToDataUrl(url: string): Promise<string | null> {
  try {
    const blob = await (await fetch(url)).blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Replaces attachment references with embedded data URLs so the file is self-contained. */
export async function embedAttachments(html: string, uid: string | null): Promise<string> {
  const ids = [...new Set([...html.matchAll(/<img[^>]*data-attachment-id="([a-zA-Z0-9_-]+)"[^>]*>/g)].map((m) => m[1]))];
  let out = html;
  for (const id of ids) {
    const loaded = await loadAttachmentUrl({ uid, attachmentId: id });
    const dataUrl = loaded ? await blobUrlToDataUrl(loaded.url) : null;
    out = out.replace(new RegExp(`<img([^>]*)data-attachment-id="${id}"([^>]*)>`, 'g'), (_m, a: string, b: string) =>
      dataUrl ? `<img${a}src="${dataUrl}"${b}>` : `<img${a}${b}>`
    );
  }
  out = out.replace(
    /<div[^>]*data-type="file-attachment"[^>]*data-file-name="([^"]*)"[^>]*><\/div>/g,
    '<p class="file-attachment">📎 $1</p>'
  );
  return out;
}

export async function buildStandaloneHtml(page: PageDoc, uid: string | null): Promise<string> {
  const body = await embedAttachments(getPageHtml(page.blocks), uid);
  const title = escapeHtml(page.title || 'Untitled');
  const edited = page.updatedAtMs ? new Date(page.updatedAtMs).toLocaleString() : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>${DOC_CSS}</style></head><body><h1 class="doc-title">${escapeHtml(
    page.icon || ''
  )} ${title}</h1><div class="doc-meta">${escapeHtml(edited)}</div>${body}</body></html>`;
}

export type ExportFormat = 'md' | 'txt' | 'html' | 'doc';

export async function exportPage(page: PageDoc, format: ExportFormat, uid: string | null) {
  const base = slugify(page.title || 'untitled');
  try {
    if (format === 'md') {
      downloadBlob(new Blob([pageToMarkdown(page)], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
    } else if (format === 'txt') {
      downloadBlob(new Blob([pageToPlainText(page)], { type: 'text/plain;charset=utf-8' }), `${base}.txt`);
    } else if (format === 'html') {
      const html = await buildStandaloneHtml(page, uid);
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${base}.html`);
    } else {
      // Word opens HTML documents saved with the .doc extension and the msword type.
      const html = (await buildStandaloneHtml(page, uid)).replace(
        '<html>',
        '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">'
      );
      downloadBlob(new Blob(['﻿', html], { type: 'application/msword' }), `${base}.doc`);
    }
  } catch (error) {
    console.error(error);
    toast.error('Export failed. Please try again.');
  }
}

/** Prints the page (choose "Save as PDF" in the print dialog for a PDF). */
export async function printPage(page: PageDoc, uid: string | null) {
  try {
    const html = await buildStandaloneHtml(page, uid);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    const win = iframe.contentWindow;
    if (!doc || !win) throw new Error('Print frame unavailable');
    doc.open();
    doc.write(html);
    doc.close();
    const images = Array.from(doc.images);
    await Promise.all(
      images.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => ((img.onload = r), (img.onerror = r)))))
    );
    win.focus();
    win.print();
    setTimeout(() => iframe.remove(), 60000);
  } catch (error) {
    console.error(error);
    window.print();
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    Object.assign(field.style, { position: 'fixed', left: '-9999px', top: '0' });
    document.body.appendChild(field);
    field.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    field.remove();
    return ok;
  }
}

export async function copyPage(page: PageDoc, mode: 'markdown' | 'plain' | 'rich', uid: string | null) {
  let ok = false;
  if (mode === 'markdown') ok = await copyText(pageToMarkdown(page));
  else if (mode === 'plain') ok = await copyText(`${page.title || 'Untitled'}\n\n${getPageText(page.blocks)}`);
  else {
    try {
      const html = await embedAttachments(`<h1>${escapeHtml(page.title || 'Untitled')}</h1>${getPageHtml(page.blocks)}`, uid);
      const text = `${page.title || 'Untitled'}\n\n${getPageText(page.blocks)}`;
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ]);
      ok = true;
    } catch {
      ok = await copyText(`${page.title || 'Untitled'}\n\n${getPageText(page.blocks)}`);
    }
  }
  if (ok) toast.success('Copied to clipboard');
  else toast.error('Copy failed. Your browser blocked clipboard access.');
}
