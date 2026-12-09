import { BLUEPRINT_LIMITS, createEmptyBlock, type BlockItem } from '../types/workspace';

const PLAIN_MARK = 'plain';

function computeNumberedIndices(blocks: BlockItem[]): number[] {
  const counters: Record<number, number> = {};
  return blocks.map((b) => {
    if (b.type === 'numbered') {
      counters[b.indent] = (counters[b.indent] || 0) + 1;
      Object.keys(counters).forEach((k) => {
        if (Number(k) > b.indent) delete counters[Number(k)];
      });
      return counters[b.indent];
    }
    Object.keys(counters).forEach((k) => delete counters[Number(k)]);
    return 0;
  });
}

/** Flatten structured blocks into readable plain text (used for word count, etc.). */
function legacyBlocksToText(blocks: BlockItem[]): string {
  const numbered = computeNumberedIndices(blocks);
  return blocks
    .map((b, i) => {
      const pad = '  '.repeat(b.indent || 0);
      switch (b.type) {
        case 'h1':
          return `# ${b.content}`;
        case 'h2':
          return `## ${b.content}`;
        case 'h3':
          return `### ${b.content}`;
        case 'bullet':
          return `${pad}- ${b.content}`;
        case 'numbered':
          return `${pad}${numbered[i]}. ${b.content}`;
        case 'todo':
          return `${pad}- [${b.checked ? 'x' : ' '}] ${b.content}`;
        case 'quote':
          return `> ${b.content}`;
        case 'divider':
          return '---';
        case 'bookmark':
          return b.url || b.content;
        case 'toggle':
          return b.details ? `${b.content}\n${b.details}` : b.content;
        case 'image':
        case 'audio':
        case 'pdf':
          return b.fileName ? `[${b.type}: ${b.fileName}]` : '';
        case 'table':
          return (b.tableRows || []).map((r) => r.cells.join('\t')).join('\n');
        default:
          return b.content;
      }
    })
    .join('\n');
}

/** Page text: concatenates plain chunks or flattens structured blocks. */
export function pageToText(blocks: BlockItem[]): string {
  if (blocks.length === 0) return '';
  if (blocks.every((b) => b.type === 'paragraph' && b.color === PLAIN_MARK)) {
    return blocks.map((b) => b.content).join('');
  }
  return legacyBlocksToText(blocks);
}

/** Store page text as one (or a few, for very long text) paragraph blocks. */
export function textToPage(text: string): BlockItem[] {
  const max = BLUEPRINT_LIMITS.BLOCK_CONTENT_MAX;
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += max) chunks.push(text.slice(i, i + max));
  if (chunks.length === 0) chunks.push('');
  return chunks.slice(0, BLUEPRINT_LIMITS.BLOCKS_MAX).map((c, i) => ({
    ...createEmptyBlock('paragraph', c),
    id: `plain${i}`,
    color: PLAIN_MARK,
  }));
}

/**
 * Safely expand legacy `color === 'plain'` text blocks into structured Notion-style
 * blocks when opening them in BlockEditor so nothing edited in PlainEditor is lost.
 */
export function expandPlainBlocksIfNeeded(blocks: BlockItem[]): BlockItem[] {
  if (blocks.length === 0) return blocks;
  if (!blocks.some((b) => b.color === PLAIN_MARK)) return blocks;

  const rawText = blocks.map((b) => b.content).join('');
  if (!rawText) {
    return [{ ...createEmptyBlock('paragraph', ''), id: 'plain_blk_0' }];
  }

  const lines = rawText.split(/\r?\n/);
  const out: BlockItem[] = [];
  let inCode = false;
  let codeLang = 'typescript';
  let codeLines: string[] = [];

  const pushBlock = (block: BlockItem) => {
    out.push({
      ...block,
      id: `plain_blk_${out.length}`,
      color: '',
    });
  };

  for (const line of lines) {
    if (inCode) {
      if (line.trim().startsWith('```')) {
        pushBlock({
          ...createEmptyBlock('code', codeLines.join('\n').slice(0, BLUEPRINT_LIMITS.BLOCK_CONTENT_MAX)),
          language: codeLang,
        });
        inCode = false;
        codeLines = [];
      } else {
        codeLines.push(line);
      }
      continue;
    }

    const fence = /^```([a-zA-Z0-9_-]*)\s*$/.exec(line.trim());
    if (fence) {
      inCode = true;
      codeLang = fence[1] || 'typescript';
      codeLines = [];
      continue;
    }

    const trimmed = line.trim();
    if (trimmed === '---' || trimmed === '***') {
      pushBlock(createEmptyBlock('divider', ''));
    } else if (/^###\s+/.test(line)) {
      pushBlock(createEmptyBlock('h3', line.replace(/^###\s+/, '')));
    } else if (/^##\s+/.test(line)) {
      pushBlock(createEmptyBlock('h2', line.replace(/^##\s+/, '')));
    } else if (/^#\s+/.test(line)) {
      pushBlock(createEmptyBlock('h1', line.replace(/^#\s+/, '')));
    } else if (/^\s*[-*]\s+\[(x|X| )\]\s*/.test(line)) {
      const m = /^(\s*)[-*]\s+\[(x|X| )\]\s*(.*)$/.exec(line)!;
      const indent = Math.min(BLUEPRINT_LIMITS.BLOCK_INDENT_MAX, Math.floor(m[1].length / 2));
      pushBlock({
        ...createEmptyBlock('todo', m[3]),
        checked: m[2].toLowerCase() === 'x',
        indent,
      });
    } else if (/^\s*[-*]\s+/.test(line)) {
      const m = /^(\s*)[-*]\s+(.*)$/.exec(line)!;
      const indent = Math.min(BLUEPRINT_LIMITS.BLOCK_INDENT_MAX, Math.floor(m[1].length / 2));
      pushBlock({ ...createEmptyBlock('bullet', m[2]), indent });
    } else if (/^\s*\d+\.\s+/.test(line)) {
      const m = /^(\s*)\d+\.\s+(.*)$/.exec(line)!;
      const indent = Math.min(BLUEPRINT_LIMITS.BLOCK_INDENT_MAX, Math.floor(m[1].length / 2));
      pushBlock({ ...createEmptyBlock('numbered', m[2]), indent });
    } else if (/^>\s?/.test(line)) {
      pushBlock(createEmptyBlock('quote', line.replace(/^>\s?/, '')));
    } else {
      pushBlock(createEmptyBlock('paragraph', line));
    }
  }

  if (inCode) {
    pushBlock({
      ...createEmptyBlock('code', codeLines.join('\n').slice(0, BLUEPRINT_LIMITS.BLOCK_CONTENT_MAX)),
      language: codeLang,
    });
  }

  if (out.length === 0) {
    return [{ ...createEmptyBlock('paragraph', ''), id: 'plain_blk_0' }];
  }

  if (out.length > BLUEPRINT_LIMITS.BLOCKS_MAX) {
    const head = out.slice(0, BLUEPRINT_LIMITS.BLOCKS_MAX - 1);
    const tailText = out
      .slice(BLUEPRINT_LIMITS.BLOCKS_MAX - 1)
      .map((b) => b.content)
      .join('\n')
      .slice(0, BLUEPRINT_LIMITS.BLOCK_CONTENT_MAX);
    head.push({
      ...createEmptyBlock('paragraph', tailText),
      id: `plain_blk_${BLUEPRINT_LIMITS.BLOCKS_MAX - 1}`,
    });
    return head;
  }

  return out;
}
