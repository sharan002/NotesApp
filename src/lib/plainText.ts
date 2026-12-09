import { BLUEPRINT_LIMITS, createEmptyBlock, type BlockItem } from '../types/workspace';

/** Legacy marker used by an older plain-text editor (kept for reading old notes). */
const PLAIN_MARK = 'plain';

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
