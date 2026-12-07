import { createEmptyBlock, createSafeId, type BlockItem, type FontStyle } from '../types/workspace';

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

export interface PageTemplate {
  id: string;
  name: string;
  description: string;
  icon: string;
  cover: string;
  fontStyle: FontStyle;
  title: string;
  blocks: () => BlockItem[];
}

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: 'blank',
    name: 'Blank Page',
    description: 'Start fresh with a clean sheet.',
    icon: '📄',
    cover: '',
    fontStyle: 'sans',
    title: '',
    blocks: () => [createEmptyBlock('paragraph', '')],
  },
  {
    id: 'meeting-notes',
    name: 'Meeting Notes',
    description: 'Agenda, discussion highlights, and action items.',
    icon: '🗓️',
    cover: '/src/assets/images/cover_brutalist_arch_1796584203663.jpg',
    fontStyle: 'sans',
    title: 'Weekly Sync — Notes',
    blocks: () => [
      { ...createEmptyBlock('callout', 'Date: Today · Attendees: Product, Design, Engineering'), calloutIcon: '📌' },
      createEmptyBlock('h2', 'Agenda'),
      createEmptyBlock('bullet', 'Review sprint milestones and blockers'),
      createEmptyBlock('bullet', 'Finalize offline sync edge cases'),
      createEmptyBlock('h2', 'Action Items'),
      createEmptyBlock('todo', 'Share updated roadmap before Friday'),
      createEmptyBlock('todo', 'Audit mobile PWA touch targets'),
    ],
  },
  {
    id: 'weekly-planner',
    name: 'Weekly Planner',
    description: 'Priorities and daily checklists.',
    icon: '✅',
    cover: '/src/assets/images/cover_botanical_desk_1796584202959.jpg',
    fontStyle: 'sans',
    title: 'Weekly Focus',
    blocks: () => [
      createEmptyBlock('h2', 'Top 3 Priorities'),
      createEmptyBlock('numbered', 'Ship core feature milestone'),
      createEmptyBlock('numbered', 'Write architecture summary'),
      createEmptyBlock('numbered', 'Clear inbox and review notes'),
      createEmptyBlock('divider', ''),
      createEmptyBlock('h2', 'Monday'),
      createEmptyBlock('todo', 'Deep work block (9:00 – 11:30)'),
      createEmptyBlock('todo', 'Review open tasks'),
      createEmptyBlock('h2', 'Tuesday'),
      createEmptyBlock('todo', 'Draft project brief'),
    ],
  },
  {
    id: 'project-spec',
    name: 'Project Brief',
    description: 'Goals, architecture notes, and technical snippet.',
    icon: '🧭',
    cover: '/src/assets/images/cover_alpine_mist_1796584202459.jpg',
    fontStyle: 'serif',
    title: 'Project Architecture Brief',
    blocks: () => [
      createEmptyBlock('quote', 'Keep the local interaction instant; let cloud sync stay invisible and reliable.'),
      createEmptyBlock('h2', 'Overview'),
      createEmptyBlock('paragraph', 'Outline the problem statement, key constraints, and expected outcomes here.'),
      createEmptyBlock('h2', 'Implementation Notes'),
      {
        ...createEmptyBlock('toggle', 'Offline Storage Strategy'),
        details: 'IndexedDB persistent local cache stores pages and mutations offline, syncing automatically via Firestore when connectivity returns.',
      },
      {
        ...createEmptyBlock('code', 'const syncReady = navigator.onLine && !hasPendingWrites;'),
        language: 'typescript',
      },
    ],
  },
];

export function buildStarterPages(ownerId: string) {
  const welcomeId = createSafeId('pg');
  const guideId = createSafeId('pg');
  const tasksId = createSafeId('pg');

  return [
    {
      id: welcomeId,
      ownerId,
      parentId: '',
      title: 'Welcome to Folio',
      icon: '📘',
      cover: '/src/assets/images/cover_alpine_mist_1796584202459.jpg',
      fontStyle: 'sans' as FontStyle,
      fullWidth: false,
      isFavorite: true,
      isTrashed: false,
      order: 0,
      blocks: [
        {
          ...createEmptyBlock(
            'callout',
            'Your notes are cached locally on this device and sync automatically to Firebase whenever you are online.'
          ),
          calloutIcon: '☁️',
        },
        createEmptyBlock('h2', 'Quick Keyboard & Slash Shortcuts'),
        createEmptyBlock('bullet', 'Type / anywhere in an empty or active line to insert Headings, Checklists, Toggles, Callouts, or Code blocks.'),
        createEmptyBlock('bullet', 'Use Markdown shortcuts at the start of a line: # for H1, ## for H2, - for Bullet, 1. for Numbered, [] for To-do, > for Quote, --- for Divider.'),
        createEmptyBlock('bullet', 'Press Cmd/Ctrl + K anytime to quickly search across every note offline or online.'),
        createEmptyBlock('divider', ''),
        createEmptyBlock('h2', 'Try Interactive Blocks'),
        createEmptyBlock('todo', 'Turn off Wi-Fi or Airplane mode and edit this line'),
        createEmptyBlock('todo', 'Install Folio to your mobile home screen or desktop'),
        {
          ...createEmptyBlock('toggle', 'How offline-to-cloud sync works'),
          details:
            'Folio uses Firestore persistent IndexedDB cache together with a Progressive Web App service worker. Every edit saves immediately on your device and reconciles with Firebase automatically when connectivity returns.',
          isOpen: false,
        },
      ],
    },
    {
      id: guideId,
      ownerId,
      parentId: welcomeId,
      title: 'Writing & Formatting Guide',
      icon: '✍️',
      cover: '/src/assets/images/cover_botanical_desk_1796584202959.jpg',
      fontStyle: 'serif' as FontStyle,
      fullWidth: false,
      isFavorite: false,
      isTrashed: false,
      order: 1,
      blocks: [
        createEmptyBlock('h1', 'Editorial & Structured Notes'),
        createEmptyBlock('paragraph', 'Switch between Sans, Serif, and Mono typography per page from the top-right page menu.'),
        createEmptyBlock('quote', 'Simplicity is about subtracting the obvious and adding the meaningful.'),
        {
          ...createEmptyBlock('code', '// Press Tab inside lists to indent\nconst workspace = "offline-first";'),
          language: 'typescript',
        },
      ],
    },
    {
      id: tasksId,
      ownerId,
      parentId: '',
      title: 'Daily Scratchpad',
      icon: '📝',
      cover: '/src/assets/images/cover_ocean_horizon_1796584203088.jpg',
      fontStyle: 'sans' as FontStyle,
      fullWidth: false,
      isFavorite: false,
      isTrashed: false,
      order: 2,
      blocks: [
        createEmptyBlock('h2', 'Today'),
        createEmptyBlock('todo', 'Capture quick ideas on the go'),
        createEmptyBlock('todo', 'Organize project notes into nested subpages'),
        createEmptyBlock('paragraph', 'Start typing below...'),
      ],
    },
  ];
}
