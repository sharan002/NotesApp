/**
 * Markdown <-> HTML conversion used for paste, import, export and "copy as markdown".
 */
import { Marked, type Tokens } from 'marked';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

const marked = new Marked({
  gfm: true,
  breaks: true,
  async: false,
  renderer: {
    list(token: Tokens.List) {
      if (!token.items.some((item) => item.task)) return false;
      // A Markdown list can mix "- item" and "- [ ] task" lines. Keep plain bullets as a
      // bullet list and checkbox lines as a checklist, splitting the list into runs.
      const runs: { task: boolean; items: Tokens.ListItem[] }[] = [];
      for (const item of token.items) {
        const last = runs[runs.length - 1];
        if (last && last.task === !!item.task) last.items.push(item);
        else runs.push({ task: !!item.task, items: [item] });
      }
      return runs
        .map((run) => {
          if (run.task) {
            const items = run.items
              .map(
                (item) =>
                  `<li data-type="taskItem" data-checked="${item.checked ? 'true' : 'false'}">${this.parser.parse(item.tokens)}</li>`
              )
              .join('');
            return `<ul data-type="taskList">${items}</ul>`;
          }
          const items = run.items.map((item) => `<li>${this.parser.parse(item.tokens)}</li>`).join('');
          if (!token.ordered) return `<ul>${items}</ul>`;
          return token.start && token.start !== 1 ? `<ol start="${token.start}">${items}</ol>` : `<ol>${items}</ol>`;
        })
        .join('');
    },
    checkbox() {
      return '';
    },
  },
});

export function markdownToHtml(markdown: string): string {
  try {
    const html = marked.parse(markdown || '', { async: false }) as string;
    return html.trim() || '<p></p>';
  } catch {
    return `<p>${(markdown || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string)}</p>`;
  }
}

/** Heuristic: does this plain text look like Markdown worth converting on paste? */
export function looksLikeMarkdown(text: string): boolean {
  if (!text || text.length < 3) return false;
  const lines = text.split(/\r?\n/);
  let score = 0;
  for (const line of lines.slice(0, 200)) {
    if (/^#{1,6}\s+\S/.test(line)) score += 2;
    else if (/^\s*[-*+]\s+\[( |x|X)\]\s+/.test(line)) score += 2;
    else if (/^\s*([-*+]|\d+[.)])\s+\S/.test(line)) score += 1;
    else if (/^>\s?\S/.test(line)) score += 1;
    else if (/^```/.test(line)) score += 2;
    else if (/^\|.+\|\s*$/.test(line)) score += 1;
    if (/\*\*[^*\n]+\*\*/.test(line) || /\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(line)) score += 1;
  }
  return score >= 2;
}

function createTurndown(escape: boolean): TurndownService {
  const service = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
    strongDelimiter: '**',
    hr: '---',
  });
  service.use(gfm);
  if (!escape) service.escape = (s: string) => s;

  service.addRule('folioTaskItem', {
    filter: (node) => node.nodeName === 'LI' && node.getAttribute('data-type') === 'taskItem',
    replacement: (content, node) => {
      const checked = (node as HTMLElement).getAttribute('data-checked') === 'true';
      const body = content.replace(/^\n+/, '').replace(/\n+$/, '').replace(/\n/gm, '\n    ');
      return `- [${checked ? 'x' : ' '}] ${body}\n`;
    },
  });
  service.addRule('folioListItem', {
    filter: (node) => node.nodeName === 'LI' && node.getAttribute('data-type') !== 'taskItem',
    replacement: (content, node) => {
      const parent = node.parentNode as HTMLElement | null;
      let prefix = '- ';
      if (parent && parent.nodeName === 'OL') {
        const start = Number(parent.getAttribute('start')) || 1;
        const index = Array.prototype.indexOf.call(parent.children, node) as number;
        prefix = `${start + index}. `;
      }
      const pad = ' '.repeat(prefix.length);
      const body = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n(?!$)/gm, `\n${pad}`);
      return prefix + body + (node.nextSibling && !/\n$/.test(body) ? '\n' : '');
    },
  });
  service.addRule('folioTaskLabel', {
    filter: (node) => node.nodeName === 'LABEL' && node.parentElement?.getAttribute('data-type') === 'taskItem',
    replacement: () => '',
  });
  service.addRule('folioImage', {
    filter: (node) => node.nodeName === 'IMG' && Boolean((node as HTMLElement).getAttribute('data-attachment-id')),
    replacement: (_content, node) => {
      const el = node as HTMLElement;
      return `![${el.getAttribute('alt') || 'image'}](attachment:${el.getAttribute('data-attachment-id')})`;
    },
  });
  service.addRule('folioFile', {
    filter: (node) => node.nodeName === 'DIV' && (node as HTMLElement).getAttribute('data-type') === 'file-attachment',
    replacement: (_content, node) => {
      const el = node as HTMLElement;
      return `\n\n[📎 ${el.getAttribute('data-file-name') || 'file'}](attachment:${el.getAttribute('data-attachment-id')})\n\n`;
    },
  });
  service.addRule('folioMark', {
    filter: ['mark', 'u', 'sub', 'sup'],
    replacement: (content) => content,
  });
  return service;
}

/** Editor tables carry <colgroup> and <p> inside cells, which stop GFM table conversion. */
function prepareForTurndown(html: string): string {
  if (!html || !/<table/i.test(html)) return html || '';
  return html
    .replace(/<colgroup[\s\S]*?<\/colgroup>/gi, '')
    .replace(/<(td|th)([^>]*)>([\s\S]*?)<\/\1>/gi, (_m, tag: string, attrs: string, inner: string) => {
      const flat = inner
        .replace(/<\/p>\s*<p[^>]*>/gi, '<br>')
        .replace(/<\/?p[^>]*>/gi, '')
        .trim();
      return `<${tag}${attrs}>${flat}</${tag}>`;
    });
}

let exportService: TurndownService | null = null;
let clipboardService: TurndownService | null = null;

/** HTML -> Markdown for files (characters that would change meaning are escaped). */
export function htmlToMarkdown(html: string): string {
  try {
    exportService ??= createTurndown(true);
    return exportService.turndown(prepareForTurndown(html)).trim();
  } catch {
    return '';
  }
}

/** HTML -> readable Markdown-style text for the clipboard (no backslash escaping). */
export function htmlToClipboardText(html: string): string {
  try {
    clipboardService ??= createTurndown(false);
    return clipboardService.turndown(prepareForTurndown(html)).trim();
  } catch {
    return '';
  }
}
