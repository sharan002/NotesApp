import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { createPortal } from 'react-dom';
import type { SelectionBookmark } from '@tiptap/pm/state';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  CheckSquare,
  ChevronDown,
  Code,
  Code2,
  ExternalLink,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  Link2Off,
  List,
  ListOrdered,
  Minus,
  Paperclip,
  Pencil,
  Quote,
  Redo2,
  RemoveFormatting,
  Search,
  Strikethrough,
  Subscript as SubIcon,
  Superscript as SupIcon,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react';
import { parsePageLink } from '../../lib/htmlText';

export const TEXT_COLORS = [
  { name: 'Default', value: '' },
  { name: 'Gray', value: '#78716c' },
  { name: 'Brown', value: '#92400e' },
  { name: 'Orange', value: '#ea580c' },
  { name: 'Yellow', value: '#ca8a04' },
  { name: 'Green', value: '#16a34a' },
  { name: 'Blue', value: '#2563eb' },
  { name: 'Purple', value: '#9333ea' },
  { name: 'Pink', value: '#db2777' },
  { name: 'Red', value: '#dc2626' },
];

export const HIGHLIGHTS = [
  { name: 'None', value: '' },
  { name: 'Yellow', value: '#fef08a' },
  { name: 'Green', value: '#bbf7d0' },
  { name: 'Blue', value: '#bfdbfe' },
  { name: 'Purple', value: '#e9d5ff' },
  { name: 'Pink', value: '#fbcfe8' },
  { name: 'Red', value: '#fecaca' },
  { name: 'Orange', value: '#fed7aa' },
  { name: 'Gray', value: '#e7e5e4' },
];

/** "rgb(220, 38, 38)" -> "#dc2626", so colours read back from saved HTML match the swatches. */
function normalizeColor(value: string | undefined): string {
  const v = (value || '').trim().toLowerCase();
  const m = v.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!m) return v;
  return '#' + m.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('');
}

const FONT_SIZES = ['', '12px', '14px', '16px', '18px', '20px', '24px', '30px', '36px', '48px'];

const STYLES: { label: string; value: string }[] = [
  { label: 'Normal text', value: 'p' },
  { label: 'Heading 1', value: 'h1' },
  { label: 'Heading 2', value: 'h2' },
  { label: 'Heading 3', value: 'h3' },
  { label: 'Heading 4', value: 'h4' },
  { label: 'Code block', value: 'code' },
];

/** Keep the editor selection when pressing toolbar buttons. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

const Btn: React.FC<{
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
}> = ({ title, active, disabled, onClick, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    aria-pressed={active}
    disabled={disabled}
    onMouseDown={keepFocus}
    onClick={onClick}
    className={`h-8 min-w-8 px-1.5 shrink-0 inline-flex items-center justify-center rounded-md text-stone-600 dark:text-stone-300 transition-colors disabled:opacity-35 disabled:pointer-events-none ${
      active
        ? 'bg-stone-200 dark:bg-stone-700 text-stone-900 dark:text-white'
        : 'hover:bg-stone-100 dark:hover:bg-stone-800'
    }`}
  >
    {children}
  </button>
);

const Sep = () => <span className="w-px h-5 bg-stone-200 dark:bg-stone-700 mx-1 shrink-0" />;

/** A floating panel positioned under an anchor button (escapes the scrolling toolbar). */
export const Popover: React.FC<{
  anchor: HTMLElement | null;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
  label?: string;
}> = ({ anchor, onClose, children, width = 220, label }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const vw = window.visualViewport?.width || window.innerWidth;
    const left = Math.max(8, Math.min(r.left, vw - width - 8));
    setPos({ top: r.bottom + 6, left });
  }, [anchor, width]);
  useEffect(() => {
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
    };
  }, [anchor, onClose]);
  if (!pos) return null;
  // Rendered into <body>: the toolbar uses backdrop-filter, which would otherwise become the
  // containing block for this fixed panel (wrong position, clipped, or painted under the page).
  return createPortal(
    <div
      ref={ref}
      data-popover={label || undefined}
      onMouseDown={keepFocus}
      style={{ top: pos.top, left: pos.left, width }}
      className="fixed z-[80] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#252525] shadow-xl p-2"
    >
      {children}
    </div>,
    document.body
  );
};

interface ToolbarProps {
  editor: Editor;
  onLink: () => void;
  onPickFiles: (accept: string) => void;
  onFind: () => void;
  onOpenPage: (pageId: string) => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({ editor, onLink, onPickFiles, onFind, onOpenPage }) => {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return null;
      const heading = [1, 2, 3, 4].find((l) => e.isActive('heading', { level: l }));
      const textStyle = e.getAttributes('textStyle') as { color?: string; fontSize?: string };
      return {
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
        style: e.isActive('codeBlock') ? 'code' : heading ? `h${heading}` : 'p',
        fontSize: textStyle.fontSize || '',
        color: normalizeColor(textStyle.color),
        highlight: normalizeColor((e.getAttributes('highlight') as { color?: string }).color) || (e.isActive('highlight') ? '#fef08a' : ''),
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        underline: e.isActive('underline'),
        strike: e.isActive('strike'),
        code: e.isActive('code'),
        sub: e.isActive('subscript'),
        sup: e.isActive('superscript'),
        alignLeft: e.isActive({ textAlign: 'left' }),
        alignCenter: e.isActive({ textAlign: 'center' }),
        alignRight: e.isActive({ textAlign: 'right' }),
        alignJustify: e.isActive({ textAlign: 'justify' }),
        bullet: e.isActive('bulletList'),
        ordered: e.isActive('orderedList'),
        task: e.isActive('taskList'),
        quote: e.isActive('blockquote'),
        codeBlock: e.isActive('codeBlock'),
        link: e.isActive('link'),
        linkHref: (e.getAttributes('link') as { href?: string }).href || '',
        table: e.isActive('table'),
        inList: e.isActive('listItem') || e.isActive('taskItem'),
      };
    },
  });
  const [open, setOpen] = useState<null | { kind: 'color' | 'highlight' | 'table'; anchor: HTMLElement }>(null);
  const [grid, setGrid] = useState({ r: 3, c: 3 });
  // The text selection when the user last pressed the toolbar. On phones, tapping the toolbar
  // (or a colour swatch, or a native <select>) can collapse the selection before the command
  // runs, so colour/highlight/bold would apply to nothing. We restore it when that happened.
  const savedSel = useRef<SelectionBookmark | null>(null);
  const rememberSelection = () => {
    if (open) return; // keep the selection captured when the popover opened
    savedSel.current = editor.state.selection.empty ? null : editor.state.selection.getBookmark();
  };

  if (!s) return null;
  const chain = () => {
    const bookmark = savedSel.current;
    const c = editor.chain().focus();
    if (!bookmark || !editor.state.selection.empty) return c;
    return c.command(({ tr }) => {
      try {
        const sel = bookmark.resolve(tr.doc);
        if (!sel.empty) tr.setSelection(sel);
      } catch {
        // The document changed underneath (e.g. remote edit); keep the current selection.
      }
      return true;
    });
  };
  const listItemType = editor.isActive('taskItem') ? 'taskItem' : 'listItem';

  const setStyle = (v: string) => {
    if (v === 'p') chain().setParagraph().run();
    else if (v === 'code') chain().toggleCodeBlock().run();
    else chain().setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 | 4 }).run();
  };

  const openPop = (kind: 'color' | 'highlight' | 'table') => (e: React.MouseEvent<HTMLButtonElement>) => {
    const anchor = e.currentTarget;
    setOpen((cur) => (cur?.kind === kind ? null : { kind, anchor }));
  };
  const closePop = () => {
    setOpen(null);
    savedSel.current = null;
  };

  return (
    <div
      onPointerDownCapture={rememberSelection}
      className="shrink-0 border-b border-stone-200/80 dark:border-stone-800 bg-white/95 dark:bg-[#191919]/95 backdrop-blur"
    >
      <div
        role="toolbar"
        aria-label="Formatting"
        className="flex items-center gap-0.5 px-2 py-1 overflow-x-auto no-scrollbar"
      >
        <Btn title="Undo (Ctrl+Z)" disabled={!s.canUndo} onClick={() => chain().undo().run()}>
          <Undo2 className="w-4 h-4" />
        </Btn>
        <Btn title="Redo (Ctrl+Y)" disabled={!s.canRedo} onClick={() => chain().redo().run()}>
          <Redo2 className="w-4 h-4" />
        </Btn>
        <Sep />
        <label className="relative shrink-0">
          <span className="sr-only">Text style</span>
          <select
            value={s.style}
            onChange={(e) => setStyle(e.target.value)}
            className="h-8 pl-2 pr-6 rounded-md bg-transparent hover:bg-stone-100 dark:hover:bg-stone-800 text-sm appearance-none cursor-pointer outline-none"
          >
            {STYLES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3 h-3 absolute right-1.5 top-2.5 pointer-events-none text-stone-400" />
        </label>
        <label className="relative shrink-0">
          <span className="sr-only">Font size</span>
          <select
            value={s.fontSize}
            onChange={(e) =>
              e.target.value ? chain().setFontSize(e.target.value).run() : chain().unsetFontSize().run()
            }
            className="h-8 pl-2 pr-6 rounded-md bg-transparent hover:bg-stone-100 dark:hover:bg-stone-800 text-sm appearance-none cursor-pointer outline-none"
          >
            {FONT_SIZES.map((v) => (
              <option key={v} value={v}>
                {v ? v.replace('px', '') : 'Size'}
              </option>
            ))}
            {s.fontSize && !FONT_SIZES.includes(s.fontSize) && <option value={s.fontSize}>{s.fontSize}</option>}
          </select>
          <ChevronDown className="w-3 h-3 absolute right-1.5 top-2.5 pointer-events-none text-stone-400" />
        </label>
        <Sep />
        <Btn title="Bold (Ctrl+B)" active={s.bold} onClick={() => chain().toggleBold().run()}>
          <Bold className="w-4 h-4" />
        </Btn>
        <Btn title="Italic (Ctrl+I)" active={s.italic} onClick={() => chain().toggleItalic().run()}>
          <Italic className="w-4 h-4" />
        </Btn>
        <Btn title="Underline (Ctrl+U)" active={s.underline} onClick={() => chain().toggleUnderline().run()}>
          <UnderlineIcon className="w-4 h-4" />
        </Btn>
        <Btn title="Strikethrough (Ctrl+Shift+S)" active={s.strike} onClick={() => chain().toggleStrike().run()}>
          <Strikethrough className="w-4 h-4" />
        </Btn>
        <Btn title="Text colour" active={Boolean(s.color)} onClick={openPop('color')}>
          <Baseline className="w-4 h-4" style={{ color: s.color || undefined }} />
        </Btn>
        <Btn title="Highlight" active={Boolean(s.highlight)} onClick={openPop('highlight')}>
          <Highlighter className="w-4 h-4" />
        </Btn>
        <Sep />
        <Btn title="Bulleted list" active={s.bullet} onClick={() => chain().toggleBulletList().run()}>
          <List className="w-4 h-4" />
        </Btn>
        <Btn title="Numbered list" active={s.ordered} onClick={() => chain().toggleOrderedList().run()}>
          <ListOrdered className="w-4 h-4" />
        </Btn>
        <Btn title="Checklist" active={s.task} onClick={() => chain().toggleTaskList().run()}>
          <CheckSquare className="w-4 h-4" />
        </Btn>
        <Btn title="Decrease indent (Shift+Tab)" disabled={!s.inList} onClick={() => chain().liftListItem(listItemType).run()}>
          <IndentDecrease className="w-4 h-4" />
        </Btn>
        <Btn title="Increase indent (Tab)" disabled={!s.inList} onClick={() => chain().sinkListItem(listItemType).run()}>
          <IndentIncrease className="w-4 h-4" />
        </Btn>
        <Sep />
        <Btn title="Align left" active={s.alignLeft} onClick={() => chain().setTextAlign('left').run()}>
          <AlignLeft className="w-4 h-4" />
        </Btn>
        <Btn title="Align center" active={s.alignCenter} onClick={() => chain().setTextAlign('center').run()}>
          <AlignCenter className="w-4 h-4" />
        </Btn>
        <Btn title="Align right" active={s.alignRight} onClick={() => chain().setTextAlign('right').run()}>
          <AlignRight className="w-4 h-4" />
        </Btn>
        <Btn title="Justify" active={s.alignJustify} onClick={() => chain().setTextAlign('justify').run()}>
          <AlignJustify className="w-4 h-4" />
        </Btn>
        <Sep />
        <Btn title="Link (select text, then Ctrl+K)" active={s.link} onClick={onLink}>
          <Link2 className="w-4 h-4" />
        </Btn>
        <Btn title="Insert image" onClick={() => onPickFiles('image/*')}>
          <ImagePlus className="w-4 h-4" />
        </Btn>
        <Btn title="Attach file (PDF, audio, …)" onClick={() => onPickFiles('*/*')}>
          <Paperclip className="w-4 h-4" />
        </Btn>
        <Btn title="Table" active={s.table} onClick={openPop('table')}>
          <TableIcon className="w-4 h-4" />
        </Btn>
        <Btn title="Quote" active={s.quote} onClick={() => chain().toggleBlockquote().run()}>
          <Quote className="w-4 h-4" />
        </Btn>
        <Btn title="Inline code (Ctrl+E)" active={s.code} onClick={() => chain().toggleCode().run()}>
          <Code className="w-4 h-4" />
        </Btn>
        <Btn title="Code block" active={s.codeBlock} onClick={() => chain().toggleCodeBlock().run()}>
          <Code2 className="w-4 h-4" />
        </Btn>
        <Btn title="Divider" onClick={() => chain().setHorizontalRule().run()}>
          <Minus className="w-4 h-4" />
        </Btn>
        <Btn title="Subscript" active={s.sub} onClick={() => chain().toggleSubscript().run()}>
          <SubIcon className="w-4 h-4" />
        </Btn>
        <Btn title="Superscript" active={s.sup} onClick={() => chain().toggleSuperscript().run()}>
          <SupIcon className="w-4 h-4" />
        </Btn>
        <Btn title="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().run()}>
          <RemoveFormatting className="w-4 h-4" />
        </Btn>
        <Sep />
        <Btn title="Find & replace (Ctrl+F)" onClick={onFind}>
          <Search className="w-4 h-4" />
        </Btn>
      </div>

      {s.link && (
        <ContextRow>
          <span className="text-xs text-stone-500 truncate max-w-[50vw]">
            {parsePageLink(s.linkHref) ? 'Link to a page in Folio' : s.linkHref}
          </span>
          <Btn
            title="Open link"
            onClick={() => {
              const pageId = parsePageLink(s.linkHref);
              if (pageId) onOpenPage(pageId);
              else if (s.linkHref) window.open(s.linkHref, '_blank', 'noopener,noreferrer');
            }}
          >
            <ExternalLink className="w-4 h-4" />
          </Btn>
          <Btn title="Edit link" onClick={onLink}>
            <Pencil className="w-4 h-4" />
          </Btn>
          <Btn title="Remove link" onClick={() => chain().extendMarkRange('link').unsetLink().run()}>
            <Link2Off className="w-4 h-4" />
          </Btn>
        </ContextRow>
      )}

      {s.table && (
        <ContextRow>
          <span className="text-xs text-stone-500 shrink-0">Table:</span>
          <TextBtn onClick={() => chain().addRowBefore().run()}>+ Row above</TextBtn>
          <TextBtn onClick={() => chain().addRowAfter().run()}>+ Row below</TextBtn>
          <TextBtn onClick={() => chain().addColumnBefore().run()}>+ Col left</TextBtn>
          <TextBtn onClick={() => chain().addColumnAfter().run()}>+ Col right</TextBtn>
          <TextBtn onClick={() => chain().deleteRow().run()}>− Row</TextBtn>
          <TextBtn onClick={() => chain().deleteColumn().run()}>− Col</TextBtn>
          <TextBtn onClick={() => chain().toggleHeaderRow().run()}>Header row</TextBtn>
          <TextBtn onClick={() => chain().mergeOrSplit().run()}>Merge / split</TextBtn>
          <Btn title="Delete table" onClick={() => chain().deleteTable().run()}>
            <Trash2 className="w-4 h-4 text-red-600" />
          </Btn>
        </ContextRow>
      )}

      {open?.kind === 'color' && (
        <Popover anchor={open.anchor} onClose={closePop} label="Text colour">
          <div className="text-[11px] font-medium text-stone-500 px-1 pb-1">Text colour</div>
          <div className="grid grid-cols-5 gap-1">
            {TEXT_COLORS.map((c) => (
              <button
                key={c.name}
                type="button"
                title={c.name}
                aria-label={c.name}
                aria-pressed={s.color === c.value}
                onClick={() => {
                  if (c.value) chain().setColor(c.value).run();
                  else chain().unsetColor().run();
                  closePop();
                }}
                className={`h-8 rounded-md border text-sm font-semibold ${
                  s.color === c.value ? 'border-blue-500' : 'border-stone-200 dark:border-stone-700'
                }`}
                style={{ color: c.value || undefined }}
              >
                A
              </button>
            ))}
          </div>
        </Popover>
      )}
      {open?.kind === 'highlight' && (
        <Popover anchor={open.anchor} onClose={closePop} label="Highlight colour">
          <div className="text-[11px] font-medium text-stone-500 px-1 pb-1">Highlight</div>
          <div className="grid grid-cols-5 gap-1">
            {HIGHLIGHTS.map((c) => (
              <button
                key={c.name}
                type="button"
                title={c.name}
                aria-label={c.name}
                aria-pressed={s.highlight === c.value}
                onClick={() => {
                  if (c.value) chain().setHighlight({ color: c.value }).run();
                  else chain().unsetHighlight().run();
                  closePop();
                }}
                className={`h-8 rounded-md border text-xs ${
                  s.highlight === c.value ? 'border-blue-500' : 'border-stone-200 dark:border-stone-700'
                }`}
                style={{ background: c.value || undefined, color: c.value ? '#1c1917' : undefined }}
              >
                {c.value ? '' : '✕'}
              </button>
            ))}
          </div>
        </Popover>
      )}
      {open?.kind === 'table' && (
        <Popover anchor={open.anchor} onClose={closePop} width={200}>
          <div className="text-[11px] font-medium text-stone-500 px-1 pb-1">
            Insert table {grid.r} × {grid.c}
          </div>
          <div className="grid grid-cols-8 gap-0.5" onMouseLeave={() => setGrid({ r: 3, c: 3 })}>
            {Array.from({ length: 64 }, (_, i) => {
              const r = Math.floor(i / 8) + 1;
              const c = (i % 8) + 1;
              const on = r <= grid.r && c <= grid.c;
              return (
                <button
                  key={i}
                  type="button"
                  aria-label={`${r} by ${c}`}
                  onMouseEnter={() => setGrid({ r, c })}
                  onClick={() => {
                    chain().insertTable({ rows: r, cols: c, withHeaderRow: true }).run();
                    closePop();
                  }}
                  className={`h-5 rounded-sm border ${
                    on ? 'bg-blue-500/30 border-blue-500' : 'border-stone-200 dark:border-stone-700'
                  }`}
                />
              );
            })}
          </div>
        </Popover>
      )}
    </div>
  );
};

const ContextRow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex items-center gap-1 px-3 py-1 border-t border-stone-100 dark:border-stone-800 overflow-x-auto no-scrollbar">
    {children}
  </div>
);

const TextBtn: React.FC<{ onClick: () => void; children: React.ReactNode }> = ({ onClick, children }) => (
  <button
    type="button"
    onMouseDown={keepFocus}
    onClick={onClick}
    className="h-7 px-2 shrink-0 rounded-md text-xs text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 whitespace-nowrap"
  >
    {children}
  </button>
);
