import type { Editor, Range } from '@tiptap/core';
import { escapeHtml, pageLinkHref } from '../../lib/htmlText';
import type { PageDoc } from '../../types/workspace';
import { filterItems, type MenuItem } from './suggestions';

export interface MenuActions {
  pickFiles: (accept: string) => void;
  pickDate: () => void;
  addReminder: () => void;
  createSubpage: (editor: Editor) => void;
  getPages: () => PageDoc[];
  currentPageId: () => string;
}

const fmtDate = (d: Date) => d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const fmtTime = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function clear(editor: Editor, range: Range) {
  return editor.chain().focus().deleteRange(range);
}

export function buildSlashItems(actions: MenuActions): MenuItem[] {
  return [
    { id: 'text', section: 'Basic', label: 'Text', icon: '¶', hint: 'Plain paragraph', keywords: 'paragraph normal', run: (e, r) => clear(e, r).setParagraph().run() },
    { id: 'h1', section: 'Basic', label: 'Heading 1', icon: 'H1', hint: 'Big section heading', keywords: 'title h1', run: (e, r) => clear(e, r).setHeading({ level: 1 }).run() },
    { id: 'h2', section: 'Basic', label: 'Heading 2', icon: 'H2', hint: 'Medium heading', keywords: 'subtitle h2', run: (e, r) => clear(e, r).setHeading({ level: 2 }).run() },
    { id: 'h3', section: 'Basic', label: 'Heading 3', icon: 'H3', hint: 'Small heading', keywords: 'h3', run: (e, r) => clear(e, r).setHeading({ level: 3 }).run() },
    { id: 'bullet', section: 'Lists', label: 'Bulleted list', icon: '•', keywords: 'ul unordered bullet', run: (e, r) => clear(e, r).toggleBulletList().run() },
    { id: 'numbered', section: 'Lists', label: 'Numbered list', icon: '1.', keywords: 'ol ordered number', run: (e, r) => clear(e, r).toggleOrderedList().run() },
    { id: 'todo', section: 'Lists', label: 'Checklist', icon: '☑', hint: 'To-do items', keywords: 'todo task checkbox check', run: (e, r) => clear(e, r).toggleTaskList().run() },
    { id: 'quote', section: 'Blocks', label: 'Quote', icon: '❝', keywords: 'blockquote citation', run: (e, r) => clear(e, r).toggleBlockquote().run() },
    { id: 'code', section: 'Blocks', label: 'Code block', icon: '</>', keywords: 'code snippet pre', run: (e, r) => clear(e, r).toggleCodeBlock().run() },
    { id: 'divider', section: 'Blocks', label: 'Divider', icon: '—', keywords: 'hr horizontal rule line separator', run: (e, r) => clear(e, r).setHorizontalRule().run() },
    {
      id: 'table',
      section: 'Blocks',
      label: 'Table',
      icon: '▦',
      hint: '3 × 3 table',
      keywords: 'grid spreadsheet',
      run: (e, r) => clear(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      id: 'callout',
      section: 'Blocks',
      label: 'Callout',
      icon: '💡',
      hint: 'Highlighted note',
      keywords: 'note tip info highlight',
      run: (e, r) =>
        clear(e, r)
          .insertContent('<blockquote><p>💡 </p></blockquote>')
          .run(),
    },
    { id: 'image', section: 'Media', label: 'Image', icon: '🖼', hint: 'Upload a picture', keywords: 'photo picture png jpg', run: (e, r) => { clear(e, r).run(); actions.pickFiles('image/*'); } },
    { id: 'file', section: 'Media', label: 'File / PDF / audio', icon: '📎', hint: 'Attach a file', keywords: 'pdf audio attachment upload', run: (e, r) => { clear(e, r).run(); actions.pickFiles('application/pdf,audio/*'); } },
    { id: 'subpage', section: 'Pages', label: 'Sub-page', icon: '📄', hint: 'New page inside this one', keywords: 'page child nested', run: (e, r) => { clear(e, r).run(); actions.createSubpage(e); } },
    {
      id: 'date',
      section: 'Insert',
      label: "Today's date",
      icon: '📅',
      keywords: 'date today now',
      run: (e, r) => clear(e, r).insertContent(escapeHtml(fmtDate(new Date()))).run(),
    },
    {
      id: 'datetime',
      section: 'Insert',
      label: 'Date & time',
      icon: '🕒',
      keywords: 'time now timestamp',
      run: (e, r) => clear(e, r).insertContent(escapeHtml(`${fmtDate(new Date())}, ${fmtTime(new Date())}`)).run(),
    },
    { id: 'reminder', section: 'Insert', label: 'Reminder', icon: '⏰', hint: 'Get notified about this page', keywords: 'alarm notify remind', run: (e, r) => { clear(e, r).run(); actions.addReminder(); } },
  ];
}

export function slashItems(actions: MenuActions, query: string): MenuItem[] {
  return filterItems(buildSlashItems(actions), query);
}

export function atItems(actions: MenuActions, query: string): MenuItem[] {
  const now = new Date();
  const day = (offset: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    return d;
  };
  const insertText = (text: string) => (e: Editor, r: Range) => clear(e, r).insertContent(escapeHtml(text) + ' ').run();
  const nextMonday = (() => {
    const d = new Date(now);
    d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7));
    return d;
  })();
  const dates: MenuItem[] = [
    { id: 'today', section: 'Dates', label: 'Today', hint: fmtDate(now), icon: '📅', keywords: 'date now', run: insertText(fmtDate(now)) },
    { id: 'now', section: 'Dates', label: 'Now', hint: `${fmtDate(now)}, ${fmtTime(now)}`, icon: '🕒', keywords: 'time datetime current', run: insertText(`${fmtDate(now)}, ${fmtTime(now)}`) },
    { id: 'time', section: 'Dates', label: 'Time', hint: fmtTime(now), icon: '⌚', keywords: 'clock', run: insertText(fmtTime(now)) },
    { id: 'tomorrow', section: 'Dates', label: 'Tomorrow', hint: fmtDate(day(1)), icon: '📆', keywords: 'next day', run: insertText(fmtDate(day(1))) },
    { id: 'yesterday', section: 'Dates', label: 'Yesterday', hint: fmtDate(day(-1)), icon: '📆', keywords: 'previous day', run: insertText(fmtDate(day(-1))) },
    { id: 'nextweek', section: 'Dates', label: 'Next week', hint: fmtDate(nextMonday), icon: '🗓', keywords: 'monday', run: insertText(fmtDate(nextMonday)) },
    { id: 'pick', section: 'Dates', label: 'Pick a date…', icon: '🗓', keywords: 'calendar choose custom', run: (e, r) => { clear(e, r).run(); actions.pickDate(); } },
    { id: 'remind', section: 'Dates', label: 'Remind me…', icon: '⏰', keywords: 'reminder alarm notify', run: (e, r) => { clear(e, r).run(); actions.addReminder(); } },
  ];
  const current = actions.currentPageId();
  const pages: MenuItem[] = actions
    .getPages()
    .filter((p) => !p.isTrashed && p.id !== current)
    .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
    .map((p) => ({
      id: `page:${p.id}`,
      section: 'Link to page',
      label: p.title || 'Untitled',
      icon: p.icon || '📄',
      keywords: 'page link',
      run: (e: Editor, r: Range) =>
        clear(e, r)
          .insertContent([
            { type: 'text', text: p.title || 'Untitled', marks: [{ type: 'link', attrs: { href: pageLinkHref(p.id) } }] },
            { type: 'text', text: ' ' },
          ])
          .run(),
    }));
  const q = query.trim();
  const datesFiltered = filterItems(dates, q);
  const pagesFiltered = q ? filterItems(pages, q, 8) : pages.slice(0, 5);
  return [...datesFiltered, ...pagesFiltered];
}
