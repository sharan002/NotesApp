export type BlockType =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'toggle'
  | 'quote'
  | 'callout'
  | 'code'
  | 'divider'
  | 'page'
  | 'image'
  | 'audio'
  | 'pdf'
  | 'bookmark'
  | 'table'
  | 'toc';

export type FontStyle = 'sans' | 'serif' | 'mono';
export type ThemeMode = 'light' | 'dark' | 'system';

export interface TableRowItem {
  cells: string[];
}

export interface BlockItem {
  id: string;
  type: BlockType;
  content: string;
  checked: boolean;
  indent: number;
  language: string;
  calloutIcon: string;
  color: string;
  isOpen: boolean;
  details: string;
  attachmentId?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  refPageId?: string;
  url?: string;
  tableRows?: TableRowItem[];
  reminderAt?: number;
  reminderFired?: boolean;
  reminderLabel?: string;
}

export interface FolderDoc {
  id: string;
  ownerId: string;
  /** Parent folder id ('' = top level). Enables folders inside folders. */
  parentId?: string;
  name: string;
  icon: string;
  order: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface PageDoc {
  id: string;
  ownerId: string;
  parentId: string;
  folderId?: string;
  title: string;
  icon: string;
  cover: string;
  fontStyle: FontStyle;
  fullWidth: boolean;
  isFavorite: boolean;
  isTrashed: boolean;
  order: number;
  blocks: BlockItem[];
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  theme: ThemeMode;
  defaultFont: FontStyle;
  seededStarter: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SyncStatus =
  | 'synced'
  | 'syncing'
  | 'offline-pending'
  | 'offline-synced'
  | 'local-only'
  | 'error';

export const BLUEPRINT_LIMITS = {
  ID_MAX: 128,
  ID_PATTERN: /^[a-zA-Z0-9_\-]+$/,
  PARENT_ID_PATTERN: /^[a-zA-Z0-9_\-]*$/,
  FOLDER_NAME_MAX: 120,
  TITLE_MAX: 300,
  ICON_MAX: 32,
  COVER_MAX: 512,
  BLOCKS_MAX: 250,
  BLOCK_ID_MAX: 64,
  BLOCK_CONTENT_MAX: 50000,
  BLOCK_DETAILS_MAX: 5000,
  BLOCK_LANG_MAX: 32,
  BLOCK_ICON_MAX: 16,
  BLOCK_COLOR_MAX: 24,
  BLOCK_INDENT_MAX: 4,
  BLOCK_URL_MAX: 2048,
  REMINDER_LABEL_MAX: 200,
  FILE_NAME_MAX: 255,
  MIME_TYPE_MAX: 128,
  MAX_ATTACHMENT_BYTES: Math.floor(6.5 * 1024 * 1024),
  TABLE_ROWS_MAX: 30,
  TABLE_COLS_MAX: 12,
  TABLE_CELL_MAX: 1000,
  DISPLAY_NAME_MAX: 120,
  EMAIL_MAX: 254,
  PHOTO_URL_MAX: 1024,
} as const;

export function createSafeId(prefix = 'pg'): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  const raw = `${prefix}_${Date.now().toString(36)}_${randomPart}`;
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, BLUEPRINT_LIMITS.ID_MAX);
}

export function createEmptyBlock(type: BlockType = 'paragraph', content = ''): BlockItem {
  const base: BlockItem = {
    id: createSafeId('blk').slice(0, BLUEPRINT_LIMITS.BLOCK_ID_MAX),
    type,
    content: content.slice(0, BLUEPRINT_LIMITS.BLOCK_CONTENT_MAX),
    checked: false,
    indent: 0,
    language: type === 'code' ? 'typescript' : '',
    calloutIcon: type === 'callout' ? '💡' : '',
    color: '',
    isOpen: true,
    details: '',
  };

  if (type === 'table') {
    base.tableRows = [
      { cells: ['Column 1', 'Column 2', 'Column 3'] },
      { cells: ['', '', ''] },
      { cells: ['', '', ''] },
    ];
  } else if (type === 'bookmark') {
    base.url = '';
  }

  return base;
}

export function sanitizeBlock(b: Partial<BlockItem>): BlockItem {
  const validTypes: BlockType[] = [
    'paragraph',
    'h1',
    'h2',
    'h3',
    'bullet',
    'numbered',
    'todo',
    'toggle',
    'quote',
    'callout',
    'code',
    'divider',
    'page',
    'image',
    'audio',
    'pdf',
    'bookmark',
    'table',
    'toc',
  ];
  const type = validTypes.includes(b.type as BlockType) ? (b.type as BlockType) : 'paragraph';
  const rawId = typeof b.id === 'string' && b.id.trim() ? b.id : createSafeId('blk');
  const safeId =
    rawId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, BLUEPRINT_LIMITS.BLOCK_ID_MAX) ||
    createSafeId('blk');

  const out: BlockItem = {
    id: safeId,
    type,
    content: String(b.content ?? '').slice(0, BLUEPRINT_LIMITS.BLOCK_CONTENT_MAX),
    checked: Boolean(b.checked),
    indent: Math.max(0, Math.min(BLUEPRINT_LIMITS.BLOCK_INDENT_MAX, Number(b.indent) || 0)),
    language: String(b.language ?? '').slice(0, BLUEPRINT_LIMITS.BLOCK_LANG_MAX),
    calloutIcon: String(b.calloutIcon ?? '').slice(0, BLUEPRINT_LIMITS.BLOCK_ICON_MAX),
    color: String(b.color ?? '').slice(0, BLUEPRINT_LIMITS.BLOCK_COLOR_MAX),
    isOpen: typeof b.isOpen === 'boolean' ? b.isOpen : true,
    details: String(b.details ?? '').slice(0, BLUEPRINT_LIMITS.BLOCK_DETAILS_MAX),
  };

  if (typeof b.attachmentId === 'string' && b.attachmentId.length > 0) {
    out.attachmentId = b.attachmentId.slice(0, BLUEPRINT_LIMITS.ID_MAX);
  }
  if (typeof b.fileName === 'string' && b.fileName.length > 0) {
    out.fileName = b.fileName.slice(0, BLUEPRINT_LIMITS.FILE_NAME_MAX);
  }
  if (typeof b.mimeType === 'string' && b.mimeType.length > 0) {
    out.mimeType = b.mimeType.slice(0, BLUEPRINT_LIMITS.MIME_TYPE_MAX);
  }
  if (typeof b.fileSize === 'number' && Number.isFinite(b.fileSize) && b.fileSize >= 0) {
    out.fileSize = Math.min(10485760, Math.round(b.fileSize));
  }
  if (typeof b.refPageId === 'string' && b.refPageId.length > 0) {
    out.refPageId = b.refPageId.slice(0, BLUEPRINT_LIMITS.ID_MAX);
  }
  if (typeof b.url === 'string' && b.url.length > 0) {
    out.url = b.url.slice(0, BLUEPRINT_LIMITS.BLOCK_URL_MAX);
  }
  if (Array.isArray(b.tableRows)) {
    out.tableRows = b.tableRows.slice(0, BLUEPRINT_LIMITS.TABLE_ROWS_MAX).map((row) => ({
      cells: Array.isArray(row?.cells)
        ? row.cells
            .slice(0, BLUEPRINT_LIMITS.TABLE_COLS_MAX)
            .map((c) => String(c ?? '').slice(0, BLUEPRINT_LIMITS.TABLE_CELL_MAX))
        : [],
    }));
  }
  if (typeof b.reminderAt === 'number' && Number.isFinite(b.reminderAt) && b.reminderAt >= 0) {
    out.reminderAt = Math.round(b.reminderAt);
  }
  if (typeof b.reminderFired === 'boolean') {
    out.reminderFired = b.reminderFired;
  }
  if (typeof b.reminderLabel === 'string' && b.reminderLabel.length > 0) {
    out.reminderLabel = b.reminderLabel.slice(0, BLUEPRINT_LIMITS.REMINDER_LABEL_MAX);
  }

  return out;
}

export function sanitizeBlocks(blocks: Partial<BlockItem>[]): BlockItem[] {
  return blocks.slice(0, BLUEPRINT_LIMITS.BLOCKS_MAX).map(sanitizeBlock);
}

export function sanitizeFolderFields(folder: Partial<FolderDoc>): {
  parentId: string;
  name: string;
  icon: string;
  order: number;
} {
  const cleanName = String(folder.name ?? '').trim().slice(0, BLUEPRINT_LIMITS.FOLDER_NAME_MAX);
  const rawParent = String(folder.parentId ?? '').replace(/[^a-zA-Z0-9_\-]/g, '');
  return {
    parentId: rawParent.slice(0, BLUEPRINT_LIMITS.ID_MAX),
    name: cleanName || 'Untitled Folder',
    icon: String(folder.icon ?? '📁').slice(0, BLUEPRINT_LIMITS.ICON_MAX),
    order: typeof folder.order === 'number' && Number.isFinite(folder.order) ? folder.order : 0,
  };
}

export function sanitizePageFields(page: Partial<PageDoc>): {
  parentId: string;
  folderId: string;
  title: string;
  icon: string;
  cover: string;
  fontStyle: FontStyle;
  fullWidth: boolean;
  isFavorite: boolean;
  isTrashed: boolean;
  order: number;
  blocks: BlockItem[];
} {
  const fontStyle: FontStyle =
    page.fontStyle === 'serif' || page.fontStyle === 'mono' ? page.fontStyle : 'sans';
  const rawParent = String(page.parentId ?? '').replace(/[^a-zA-Z0-9_\-]/g, '');
  const rawFolder = String(page.folderId ?? '').replace(/[^a-zA-Z0-9_\-]/g, '');

  return {
    parentId: rawParent.slice(0, BLUEPRINT_LIMITS.ID_MAX),
    folderId: rawFolder.slice(0, BLUEPRINT_LIMITS.ID_MAX),
    title: String(page.title ?? '').slice(0, BLUEPRINT_LIMITS.TITLE_MAX),
    icon: String(page.icon ?? '📄').slice(0, BLUEPRINT_LIMITS.ICON_MAX),
    cover: String(page.cover ?? '').slice(0, BLUEPRINT_LIMITS.COVER_MAX),
    fontStyle,
    fullWidth: Boolean(page.fullWidth),
    isFavorite: Boolean(page.isFavorite),
    isTrashed: Boolean(page.isTrashed),
    order: typeof page.order === 'number' && Number.isFinite(page.order) ? page.order : 0,
    blocks: sanitizeBlocks(Array.isArray(page.blocks) ? page.blocks : []),
  };
}
