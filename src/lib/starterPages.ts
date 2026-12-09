import { createSafeId, type PageDoc } from '../types/workspace';
import { buildDocBlocks } from './docStore';

export interface CoverPreset {
  id: string;
  label: string;
  kind: 'image' | 'gradient';
  value: string;
}

export const COVER_PRESETS: CoverPreset[] = [
  {
    id: 'alpine-mist',
    label: 'Alpine Mist',
    kind: 'image',
    value: '/src/assets/images/cover_alpine_mist_1796584202459.jpg',
  },
  {
    id: 'botanical-desk',
    label: 'Travertine Botanical',
    kind: 'image',
    value: '/src/assets/images/cover_botanical_desk_1796584202959.jpg',
  },
  {
    id: 'brutalist-arch',
    label: 'Architectural Arches',
    kind: 'image',
    value: '/src/assets/images/cover_brutalist_arch_1796584203663.jpg',
  },
  {
    id: 'ocean-horizon',
    label: 'Ocean Horizon',
    kind: 'image',
    value: '/src/assets/images/cover_ocean_horizon_1796584203088.jpg',
  },
  {
    id: 'grad-slate',
    label: 'Slate Wash',
    kind: 'gradient',
    value: 'linear-gradient(135deg, #334155 0%, #64748b 100%)',
  },
  {
    id: 'grad-stone',
    label: 'Warm Stone',
    kind: 'gradient',
    value: 'linear-gradient(135deg, #d6d3d1 0%, #a8a29e 100%)',
  },
  {
    id: 'grad-indigo',
    label: 'Deep Indigo',
    kind: 'gradient',
    value: 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)',
  },
  {
    id: 'grad-sage',
    label: 'Forest Sage',
    kind: 'gradient',
    value: 'linear-gradient(135deg, #14532d 0%, #4d7c0f 100%)',
  },
];

export const PAGE_ICONS = [
  '📄', '📝', '📘', '📓', '💡', '🎯', '✅', '🚀',
  '🗂️', '📅', '🧭', '⚡', '🔖', '🌿', '🏔️', '🌊',
  '🛠️', '💬', '📊', '🎨', '🔍', '🔒', '✨', '🏡',
];

const WELCOME_HTML = [
  '<h2>Your personal notebook</h2>',
  '<p>Folio is a fast, private notepad. Just start typing — everything is saved automatically, works offline, and syncs to your other devices when you sign in.</p>',
  '<h3>Formatting</h3>',
  '<ul>',
  '<li><p>Use the toolbar, or shortcuts: <strong>Ctrl+B</strong> bold, <em>Ctrl+I</em> italic, <u>Ctrl+U</u> underline, <mark>highlight</mark>.</p></li>',
  '<li><p>Type <code>#</code> + space for a heading, <code>-</code> + space for a list, <code>[ ]</code> + space for a checklist, <code>&gt;</code> + space for a quote.</p></li>',
  '<li><p>Type <code>/</code> to insert anything (tables, images, dividers…) and <code>@</code> to insert a date or link another note.</p></li>',
  '</ul>',
  '<h3>Copy &amp; paste</h3>',
  '<p>Paste from Google Docs, Word, web pages or Markdown and the formatting is kept. Press <strong>Ctrl+Shift+V</strong> to paste as plain text. Paste or drop images straight into a note.</p>',
  '<h3>Organise</h3>',
  '<ul data-type="taskList">',
  '<li data-type="taskItem" data-checked="true"><p>Create folders — and folders inside folders</p></li>',
  '<li data-type="taskItem" data-checked="false"><p>Drag notes and folders in the sidebar to move them (or use “Move to…” on mobile)</p></li>',
  '<li data-type="taskItem" data-checked="false"><p>Find anything with <strong>Ctrl+K</strong>; find &amp; replace inside a note with <strong>Ctrl+F</strong></p></li>',
  '</ul>',
  '<blockquote><p>Your notes are also kept in a version history on this device, and you can download a full backup any time from Settings.</p></blockquote>',
].join('');

export function buildStarterPages(ownerId: string): PageDoc[] {
  const now = Date.now();
  const page = (title: string, icon: string, html: string, order: number, cover = ''): PageDoc => ({
    id: createSafeId('pg'),
    ownerId,
    parentId: '',
    folderId: '',
    title,
    icon,
    cover,
    fontStyle: 'sans',
    fullWidth: false,
    isFavorite: false,
    isTrashed: false,
    order,
    blocks: buildDocBlocks(html, []),
    createdAtMs: now,
    updatedAtMs: now,
  });
  return [
    page('Welcome to Folio', '📘', WELCOME_HTML, 0),
    page('Quick notes', '📝', '<p></p>', 1),
  ];
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export interface PageTemplate {
  id: string;
  label: string;
  icon: string;
  description: string;
  title: () => string;
  html: () => string;
}

const longDate = () =>
  new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

export function journalTitle(date = new Date()): string {
  return date.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
}

export const PAGE_TEMPLATES: PageTemplate[] = [
  { id: 'blank', label: 'Blank note', icon: '📄', description: 'Start from an empty page', title: () => '', html: () => '<p></p>' },
  {
    id: 'journal',
    label: 'Daily journal',
    icon: '📓',
    description: 'Gratitude, focus and notes for today',
    title: () => journalTitle(),
    html: () =>
      `<p><em>${longDate()}</em></p><h3>Today I'm grateful for</h3><ul><li><p></p></li></ul><h3>Top priorities</h3><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul><h3>Notes</h3><p></p>`,
  },
  {
    id: 'meeting',
    label: 'Meeting notes',
    icon: '💬',
    description: 'Agenda, notes and action items',
    title: () => `Meeting — ${journalTitle()}`,
    html: () =>
      '<p><strong>Attendees:</strong> </p><h3>Agenda</h3><ol><li><p></p></li></ol><h3>Notes</h3><p></p><h3>Action items</h3><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>',
  },
  {
    id: 'todo',
    label: 'To-do list',
    icon: '✅',
    description: 'A simple checklist',
    title: () => 'To-do',
    html: () =>
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>',
  },
  {
    id: 'project',
    label: 'Project plan',
    icon: '🚀',
    description: 'Goal, milestones and tasks',
    title: () => 'New project',
    html: () =>
      '<h3>Goal</h3><p></p><h3>Milestones</h3><table><tbody><tr><th><p>Milestone</p></th><th><p>Due</p></th><th><p>Status</p></th></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table><h3>Tasks</h3><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>',
  },
  {
    id: 'reading',
    label: 'Reading notes',
    icon: '📚',
    description: 'Book or article summary',
    title: () => 'Reading notes',
    html: () =>
      '<p><strong>Title:</strong> <br><strong>Author:</strong> </p><h3>Summary</h3><p></p><h3>Key ideas</h3><ul><li><p></p></li></ul><h3>Quotes</h3><blockquote><p></p></blockquote>',
  },
];
