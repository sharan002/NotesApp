import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BellRing,
  Bold,
  Bookmark,
  CalendarPlus,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Code,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  GripVertical,
  Heading1,
  Heading2,
  Indent,
  Italic,
  List,
  ListOrdered,
  Outdent,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { removeAttachment, saveAttachment, type AttachmentKind } from '../lib/attachmentStorage';
import {
  downloadReminderIcs,
  formatReminderDateTime,
  getNotificationPermission,
  requestReminderNotificationPermission,
} from '../lib/reminderNotifier';
import {
  BLUEPRINT_LIMITS,
  createEmptyBlock,
  createSafeId,
  type BlockItem,
  type BlockType,
} from '../types/workspace';
import { expandPlainBlocksIfNeeded } from '../lib/plainText';
import { AttachmentBlock } from './AttachmentBlock';
import { SLASH_OPTIONS, SlashMenu, filterSlashOptions } from './SlashMenu';
import { ConfirmDialog } from './ConfirmDialog';
import { AtMenu, type AtInsertion } from './AtMenu';

interface BlockEditorProps {
  pageId: string;
  blocks: BlockItem[];
  onChange: (nextBlocks: BlockItem[]) => void;
  registerFocusFirst?: (fn: () => void) => void;
}

const CALLOUT_ICONS = ['💡', '📌', '☁️', '✅', '⚠️', '🔥', '📝', '🎯'];
const CODE_LANGUAGES = ['typescript', 'javascript', 'python', 'bash', 'json', 'sql', 'markdown', 'css'];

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

function getBookmarkHost(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    const normalized = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    return new URL(normalized).hostname;
  } catch {
    return rawUrl;
  }
}

function normalizeUrl(rawUrl?: string): string {
  if (!rawUrl) return '#';
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function getPageClipboardText(blocks: BlockItem[]): string {
  return blocks.map((block, index) => {
    if (block.type === 'divider') return '---';
    if (block.type === 'page') return block.content || 'Subpage';
    if (block.type === 'todo') return `${block.checked ? '☑' : '☐'} ${block.content}`;
    if (block.type === 'bullet') return `• ${block.content}`;
    if (block.type === 'numbered') return `${index + 1}. ${block.content}`;
    if (block.type === 'table' && block.tableRows) {
      return block.tableRows.map((row) => row.cells.join('\t')).join('\n');
    }
    return block.content;
  }).join('\n');
}

function copyTextThroughBrowser(text: string): void {
  const previousFocus = document.activeElement as HTMLTextAreaElement | HTMLInputElement | null;
  const previousStart = previousFocus && 'selectionStart' in previousFocus ? previousFocus.selectionStart : null;
  const previousEnd = previousFocus && 'selectionEnd' in previousFocus ? previousFocus.selectionEnd : null;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.setAttribute('aria-hidden', 'true');
  Object.assign(field.style, { position: 'fixed', left: '-10000px', top: '0', opacity: '0' });
  field.addEventListener('copy', (event) => {
    event.preventDefault();
    event.clipboardData?.setData('text/plain', text);
  });
  document.body.appendChild(field);
  field.focus();
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (previousFocus?.isConnected) {
    previousFocus.focus();
    if (previousStart !== null && previousEnd !== null) {
      previousFocus.setSelectionRange(previousStart, previousEnd);
    }
  }
  if (!copied && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(() => undefined);
  }
}

export const BlockEditor: React.FC<BlockEditorProps> = ({
  pageId,
  blocks: rawBlocks,
  onChange,
  registerFocusFirst,
}) => {
  const blocks = useMemo(() => expandPlainBlocksIfNeeded(rawBlocks), [rawBlocks]);
  const { user, pages, activePage, createPage, setActivePageId, setBlockReminder } = useWorkspace();
  const uid = user?.uid || null;

  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const selectedRangeRef = useRef<{ start: number; end: number } | null>(null);
  const [selectedRange, setSelectedRange] = useState<{ start: number; end: number } | null>(null);
  const dragSelectAnchorRef = useRef<number | null>(null);

  const updateSelectionRange = useCallback((range: { start: number; end: number } | null) => {
    selectedRangeRef.current = range;
    setSelectedRange(range);
  }, []);

  useEffect(() => {
    const handleWindowMouseUp = () => {
      dragSelectAnchorRef.current = null;
    };
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => window.removeEventListener('mouseup', handleWindowMouseUp);
  }, []);
  const [slashState, setSlashState] = useState<{ blockId: string; start: number; query: string } | null>(null);
  const [atState, setAtState] = useState<{ blockId: string; start: number; query: string } | null>(null);
  const [menuBlockId, setMenuBlockId] = useState<string | null>(null);
  const [calloutPickerBlockId, setCalloutPickerBlockId] = useState<string | null>(null);
  const [copiedBlockId, setCopiedBlockId] = useState<string | null>(null);
  const [draggedBlockId, setDraggedBlockId] = useState<string | null>(null);
  const [dragOverBlockId, setDragOverBlockId] = useState<string | null>(null);
  const [deleteBlockIndex, setDeleteBlockIndex] = useState<number | null>(null);
  const [reminderBlockId, setReminderBlockId] = useState<string | null>(null);
  const [reminderDateTime, setReminderDateTime] = useState('');
  const [reminderLabel, setReminderLabel] = useState('');
  const [notifPerm, setNotifPerm] = useState(() => getNotificationPermission());

  const undoStackRef = useRef<BlockItem[][]>([]);
  const redoStackRef = useRef<BlockItem[][]>([]);
  const inputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const pendingFocusRef = useRef<{ id: string; caret?: number } | null>(null);

  useEffect(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    setSlashState(null);
    setAtState(null);
    setMenuBlockId(null);
    setCalloutPickerBlockId(null);
    setReminderBlockId(null);
  }, [pageId]);

  useEffect(() => {
    if (!menuBlockId && !calloutPickerBlockId) return;
    const close = () => {
      setMenuBlockId(null);
      setCalloutPickerBlockId(null);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuBlockId, calloutPickerBlockId]);

  const commitBlocks = useCallback(
    (next: BlockItem[], recordHistory = true) => {
      const capped = next.slice(0, BLUEPRINT_LIMITS.BLOCKS_MAX);
      if (recordHistory) {
        undoStackRef.current = [...undoStackRef.current.slice(-30), blocks];
        redoStackRef.current = [];
      }
      onChange(capped);
    },
    [blocks, onChange]
  );

  useEffect(() => {
    if (!registerFocusFirst) return;
    registerFocusFirst(() => {
      if (blocks.length === 0) {
        const nb = createEmptyBlock('paragraph', '');
        pendingFocusRef.current = { id: nb.id, caret: 0 };
        commitBlocks([nb]);
      } else {
        const first = blocks[0];
        const el = inputRefs.current.get(first.id);
        if (el) {
          el.focus();
          el.setSelectionRange(0, 0);
        }
      }
    });
  }, [registerFocusFirst, blocks, commitBlocks]);

  useEffect(() => {
    inputRefs.current.forEach((el) => {
      if (el) {
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
      }
    });

    if (pendingFocusRef.current) {
      const { id, caret } = pendingFocusRef.current;
      const target = inputRefs.current.get(id);
      if (target) {
        pendingFocusRef.current = null;
        target.focus();
        const pos = caret !== undefined ? Math.min(caret, target.value.length) : target.value.length;
        target.setSelectionRange(pos, pos);
      }
    }
  }, [blocks]);

  useEffect(() => {
    const handleUndoRedo = (e: KeyboardEvent) => {
      if (!focusedBlockId) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          if (redoStackRef.current.length > 0) {
            e.preventDefault();
            const next = redoStackRef.current[redoStackRef.current.length - 1];
            redoStackRef.current = redoStackRef.current.slice(0, -1);
            undoStackRef.current = [...undoStackRef.current, blocks];
            onChange(next);
          }
        } else if (undoStackRef.current.length > 0) {
          const prev = undoStackRef.current[undoStackRef.current.length - 1];
          if (prev.length !== blocks.length) {
            e.preventDefault();
            undoStackRef.current = undoStackRef.current.slice(0, -1);
            redoStackRef.current = [...redoStackRef.current, blocks];
            onChange(prev);
          }
        }
      }
    };
    window.addEventListener('keydown', handleUndoRedo);
    return () => window.removeEventListener('keydown', handleUndoRedo);
  }, [focusedBlockId, blocks, onChange]);

  const numberedIndices = useMemo(() => computeNumberedIndices(blocks), [blocks]);

  const headingsForToc = useMemo(
    () =>
      blocks.filter(
        (b) => (b.type === 'h1' || b.type === 'h2' || b.type === 'h3') && b.content.trim().length > 0
      ),
    [blocks]
  );

  const pageMap = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);

  const updateBlock = (id: string, patch: Partial<BlockItem>) => {
    commitBlocks(
      blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
      false
    );
  };

  const insertBlockAfter = (afterIndex: number, type: BlockType = 'paragraph', content = '', indent = 0) => {
    const nb = { ...createEmptyBlock(type, content), indent };
    const next = [...blocks];
    next.splice(afterIndex + 1, 0, nb);
    pendingFocusRef.current = { id: nb.id, caret: 0 };
    commitBlocks(next);
  };

  const deleteBlockAt = (index: number) => {
    const target = blocks[index];
    if (target?.attachmentId) {
      void removeAttachment(uid, target.attachmentId);
    }
    if (blocks.length <= 1) {
      const reset = createEmptyBlock('paragraph', '');
      pendingFocusRef.current = { id: reset.id, caret: 0 };
      commitBlocks([reset]);
      return;
    }
    const prev = blocks[index - 1];
    const next = blocks.filter((_, i) => i !== index);
    if (prev) {
      pendingFocusRef.current = { id: prev.id, caret: prev.content.length };
    } else if (next[0]) {
      pendingFocusRef.current = { id: next[0].id, caret: 0 };
    }
    commitBlocks(next);
  };

  const insertAtText = (blockId: string, text: string) => {
    const st = atState;
    const block = blocks.find((b) => b.id === blockId);
    setAtState(null);
    if (!st || !block) return;
    const end = st.start + 1 + st.query.length;
    const content = `${block.content.slice(0, st.start)}${text}${block.content.slice(end)}`;
    updateBlock(blockId, { content });
    pendingFocusRef.current = { id: blockId, caret: st.start + text.length };
  };

  const requestDeleteBlock = (index: number) => {
    const target = blocks[index];
    if (!target) return;
    const hasContent =
      target.content.trim().length > 0 ||
      !!target.attachmentId ||
      !['paragraph', 'h1', 'h2', 'h3', 'bullet', 'numbered', 'todo', 'quote', 'toggle', 'callout', 'code'].includes(
        target.type
      );
    if (hasContent) setDeleteBlockIndex(index);
    else deleteBlockAt(index);
  };

  const moveBlock = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= blocks.length || fromIndex === toIndex) return;
    const next = [...blocks];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    commitBlocks(next);
  };

  const turnBlockInto = async (blockId: string, newType: BlockType) => {
    const idx = blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) return;

    const current = blocks[idx];
    const activeSlash = slashState?.blockId === blockId ? slashState : null;
    const isMidBlockSlash = activeSlash !== null && activeSlash.start > 0;

    setSlashState(null);
    setMenuBlockId(null);

    if (isMidBlockSlash) {
      const slashEnd = activeSlash.start + 1 + activeSlash.query.length;
      const beforeSlash = current.content.slice(0, activeSlash.start).replace(/[ \t]+$/, '');
      const afterSlash = current.content.slice(slashEnd).replace(/^[ \t]+/, '');
      const remainingContent = [beforeSlash, afterSlash].filter(Boolean).join(' ');
      const updatedCurrent: BlockItem = { ...current, content: remainingContent };

      if (newType === 'page') {
        const newChildId = await createPage({
          parentId: pageId,
          title: 'Untitled subpage',
          icon: '📄',
          navigate: false,
        });
        const pageBlock: BlockItem = {
          ...createEmptyBlock('page', 'Untitled subpage'),
          refPageId: newChildId,
        };
        const next = blocks.map((b) => (b.id === blockId ? updatedCurrent : b));
        next.splice(idx + 1, 0, pageBlock);
        if (idx === blocks.length - 1) {
          next.push(createEmptyBlock('paragraph', ''));
        }
        commitBlocks(next);
        return;
      }

      if (newType === 'divider') {
        const divBlock = createEmptyBlock('divider', '');
        const nextPara = createEmptyBlock('paragraph', '');
        const next = blocks.map((b) => (b.id === blockId ? updatedCurrent : b));
        next.splice(idx + 1, 0, divBlock, nextPara);
        pendingFocusRef.current = { id: nextPara.id, caret: 0 };
        commitBlocks(next);
        return;
      }

      const newBlock: BlockItem = {
        ...createEmptyBlock(newType, ''),
        indent: current.indent,
        language: newType === 'code' ? 'typescript' : '',
        calloutIcon: newType === 'callout' ? '💡' : '',
      };
      const next = blocks.map((b) => (b.id === blockId ? updatedCurrent : b));
      next.splice(idx + 1, 0, newBlock);
      if (['image', 'audio', 'pdf', 'table', 'toc', 'bookmark'].includes(newType) && idx === blocks.length - 1) {
        next.push(createEmptyBlock('paragraph', ''));
      }
      pendingFocusRef.current = { id: newBlock.id, caret: 0 };
      commitBlocks(next);
      return;
    }

    const cleanedContent = activeSlash
      ? current.content.slice(1 + activeSlash.query.length).trimStart()
      : current.content;

    // Special: /page creates a real nested child page inside current page!
    if (newType === 'page') {
      const childTitle = cleanedContent.trim() || 'Untitled subpage';
      const newChildId = await createPage({
        parentId: pageId,
        title: childTitle,
        icon: '📄',
        navigate: false,
      });
      const pageBlock: BlockItem = {
        ...createEmptyBlock('page', childTitle),
        id: current.id,
        refPageId: newChildId,
      };
      const next = blocks.map((b) => (b.id === blockId ? pageBlock : b));
      const trailing = createEmptyBlock('paragraph', '');
      if (idx === blocks.length - 1) {
        next.push(trailing);
      }
      commitBlocks(next);
      return;
    }

    if (newType === 'divider') {
      const divBlock: BlockItem = { ...current, type: 'divider', content: '' };
      const nextPara = createEmptyBlock('paragraph', '');
      const next = [...blocks];
      next[idx] = divBlock;
      next.splice(idx + 1, 0, nextPara);
      pendingFocusRef.current = { id: nextPara.id, caret: 0 };
      commitBlocks(next);
      return;
    }

    const templateBlock = createEmptyBlock(newType, cleanedContent);
    const updated: BlockItem = {
      ...templateBlock,
      id: current.id,
      indent: current.indent,
      language: newType === 'code' ? current.language || 'typescript' : '',
      calloutIcon: newType === 'callout' ? current.calloutIcon || '💡' : '',
    };

    const next = blocks.map((b) => (b.id === blockId ? updated : b));
    if (['image', 'audio', 'pdf', 'table', 'toc', 'bookmark'].includes(newType) && idx === blocks.length - 1) {
      next.push(createEmptyBlock('paragraph', ''));
    }
    pendingFocusRef.current = { id: blockId, caret: updated.content.length };
    commitBlocks(next);
  };

  const handleWrapInlineFormat = (blockId: string, marker: string) => {
    const el = inputRefs.current.get(blockId);
    const block = blocks.find((b) => b.id === blockId);
    if (!el || !block) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (start === end) return;
    const selected = block.content.slice(start, end);
    const wrapped = `${block.content.slice(0, start)}${marker}${selected}${marker}${block.content.slice(end)}`;
    updateBlock(blockId, { content: wrapped });
    pendingFocusRef.current = { id: blockId, caret: end + marker.length * 2 };
  };

  const handleBlockBlur = (blockId: string, e: React.FocusEvent<HTMLTextAreaElement>) => {
    const container = e.currentTarget.closest('.relative');
    if (!container?.contains(e.relatedTarget as Node | null)) {
      setSlashState((cur) => (cur?.blockId === blockId ? null : cur));
      setAtState((cur) => (cur?.blockId === blockId ? null : cur));
    }
  };

  const handleContentChange = (block: BlockItem, index: number, rawVal: string) => {
    const val = rawVal.slice(0, BLUEPRINT_LIMITS.BLOCK_CONTENT_MAX);

    // "@" mention menu and "/" slash command menu (start of block or after whitespace)
    if (block.type !== 'code') {
      const caret = inputRefs.current.get(block.id)?.selectionStart ?? val.length;
      const beforeCaret = val.slice(0, caret);
      const atMatch = /(^|\s)@([^\s@]{0,20})$/.exec(beforeCaret);
      const rawSlash = /(^|\s)\/([^/\n]{0,24})$/.exec(beforeCaret);
      const slashMatch = rawSlash && filterSlashOptions(rawSlash[2]).length > 0 ? rawSlash : null;

      if (atMatch && (!slashMatch || atMatch.index >= slashMatch.index)) {
        setAtState({ blockId: block.id, start: caret - atMatch[2].length - 1, query: atMatch[2] });
        setSlashState((cur) => (cur?.blockId === block.id ? null : cur));
      } else if (slashMatch) {
        setSlashState({ blockId: block.id, start: caret - slashMatch[2].length - 1, query: slashMatch[2] });
        setAtState((cur) => (cur?.blockId === block.id ? null : cur));
      } else {
        if (atState?.blockId === block.id) setAtState(null);
        if (slashState?.blockId === block.id) setSlashState(null);
      }
    }

    if (block.type === 'paragraph') {
      if (val === '# ') {
        updateBlock(block.id, { type: 'h1', content: '' });
        return;
      }
      if (val === '## ') {
        updateBlock(block.id, { type: 'h2', content: '' });
        return;
      }
      if (val === '### ') {
        updateBlock(block.id, { type: 'h3', content: '' });
        return;
      }
      if (val === '- ' || val === '* ') {
        updateBlock(block.id, { type: 'bullet', content: '' });
        return;
      }
      if (val === '1. ') {
        updateBlock(block.id, { type: 'numbered', content: '' });
        return;
      }
      if (val === '[] ' || val === '[ ] ') {
        updateBlock(block.id, { type: 'todo', content: '', checked: false });
        return;
      }
      if (val === '> ') {
        updateBlock(block.id, { type: 'quote', content: '' });
        return;
      }
      if (val === '```') {
        updateBlock(block.id, { type: 'code', content: '', language: 'typescript' });
        return;
      }
      if (val === '---') {
        const next = [...blocks];
        next[index] = { ...block, type: 'divider', content: '' };
        const nextPara = createEmptyBlock('paragraph', '');
        next.splice(index + 1, 0, nextPara);
        pendingFocusRef.current = { id: nextPara.id, caret: 0 };
        commitBlocks(next);
        return;
      }
    }

    updateBlock(block.id, { content: val });
  };

  const handlePasteMedia = async (
    e: React.ClipboardEvent<HTMLTextAreaElement>,
    index: number
  ) => {
    const files = Array.from(e.clipboardData?.files || []);
    if (files.length === 0) return;

    const file = files[0];
    let kind: AttachmentKind | null = null;
    if (file.type.startsWith('image/')) kind = 'image';
    else if (file.type.startsWith('audio/')) kind = 'audio';
    else if (file.type === 'application/pdf') kind = 'pdf';
    if (!kind) return;

    e.preventDefault();
    try {
      const saved = await saveAttachment({
        uid,
        pageId,
        kind,
        file,
        fileName: file.name || `pasted-${kind}`,
      });
      const attBlock: BlockItem = {
        ...createEmptyBlock(kind, ''),
        attachmentId: saved.attachmentId,
        fileName: saved.fileName,
        mimeType: saved.mimeType,
        fileSize: saved.fileSize,
      };
      const next = [...blocks];
      next.splice(index + 1, 0, attBlock);
      commitBlocks(next);
    } catch {
      // Ignore invalid pasted media
    }
  };

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    block: BlockItem,
    index: number
  ) => {
    const el = e.currentTarget;
    const selStart = el.selectionStart ?? 0;
    const selEnd = el.selectionEnd ?? 0;

    // The editor is presented as one page, so Ctrl/Cmd+A applies to the
    // entire page rather than only the textarea that currently has focus.
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      updateSelectionRange(blocks.length > 0 ? { start: 0, end: blocks.length - 1 } : null);
      return;
    }
    const activeRange = selectedRangeRef.current;
    if ((e.metaKey || e.ctrlKey) && activeRange && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      copyTextThroughBrowser(getPageClipboardText(blocks.slice(activeRange.start, activeRange.end + 1)));
      return;
    }
    if ((e.metaKey || e.ctrlKey) && activeRange && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      const slice = blocks.slice(activeRange.start, activeRange.end + 1);
      copyTextThroughBrowser(getPageClipboardText(slice));
      updateSelectionRange(null);
      slice.forEach((item) => {
        if (item.attachmentId) void removeAttachment(uid, item.attachmentId);
      });
      const remaining = blocks.filter((_, i) => i < activeRange.start || i > activeRange.end);
      if (remaining.length === 0) {
        const empty = createEmptyBlock('paragraph', '');
        pendingFocusRef.current = { id: empty.id, caret: 0 };
        commitBlocks([empty]);
      } else {
        const focusIdx = Math.min(activeRange.start, remaining.length - 1);
        pendingFocusRef.current = { id: remaining[focusIdx].id, caret: 0 };
        commitBlocks(remaining);
      }
      return;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && activeRange) {
      e.preventDefault();
      const slice = blocks.slice(activeRange.start, activeRange.end + 1);
      updateSelectionRange(null);
      slice.forEach((item) => {
        if (item.attachmentId) void removeAttachment(uid, item.attachmentId);
      });
      const remaining = blocks.filter((_, i) => i < activeRange.start || i > activeRange.end);
      if (remaining.length === 0) {
        const empty = createEmptyBlock('paragraph', '');
        pendingFocusRef.current = { id: empty.id, caret: 0 };
        commitBlocks([empty]);
      } else {
        const focusIdx = Math.min(activeRange.start, remaining.length - 1);
        pendingFocusRef.current = { id: remaining[focusIdx].id, caret: 0 };
        commitBlocks(remaining);
      }
      return;
    }
    if (e.key !== 'Shift' && activeRange) {
      if (e.key !== 'Control' && e.key !== 'Meta' && e.key !== 'c') {
        updateSelectionRange(null);
      }
    }

    if (slashState?.blockId === block.id && ['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Tab'].includes(e.key)) {
      return;
    }
    if (atState?.blockId === block.id && ['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Tab'].includes(e.key)) {
      return;
    }

    // Inline formatting keyboard shortcuts
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey) {
      const k = e.key.toLowerCase();
      if (k === 'b') {
        e.preventDefault();
        handleWrapInlineFormat(block.id, '**');
        return;
      }
      if (k === 'i') {
        e.preventDefault();
        handleWrapInlineFormat(block.id, '*');
        return;
      }
      if (k === 'e') {
        e.preventDefault();
        handleWrapInlineFormat(block.id, '`');
        return;
      }
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (block.type === 'code') {
        const before = block.content.slice(0, selStart);
        const after = block.content.slice(selEnd);
        updateBlock(block.id, { content: `${before}  ${after}` });
        pendingFocusRef.current = { id: block.id, caret: selStart + 2 };
        return;
      }
      const delta = e.shiftKey ? -1 : 1;
      const nextIndent = Math.max(0, Math.min(BLUEPRINT_LIMITS.BLOCK_INDENT_MAX, block.indent + delta));
      if (nextIndent !== block.indent) {
        updateBlock(block.id, { indent: nextIndent });
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      if (block.type === 'code') {
        if (e.metaKey || e.ctrlKey) {
          e.preventDefault();
          insertBlockAfter(index, 'paragraph', '', 0);
        }
        return;
      }

      e.preventDefault();

      if (['bullet', 'numbered', 'todo'].includes(block.type) && block.content.trim() === '') {
        if (block.indent > 0) {
          updateBlock(block.id, { indent: block.indent - 1 });
        } else {
          updateBlock(block.id, { type: 'paragraph', indent: 0 });
        }
        return;
      }

      const before = block.content.slice(0, selStart);
      const after = block.content.slice(selEnd);
      const nextType: BlockType = ['bullet', 'numbered', 'todo'].includes(block.type)
        ? block.type
        : 'paragraph';

      const nb = {
        ...createEmptyBlock(nextType, after),
        indent: ['bullet', 'numbered', 'todo'].includes(nextType) ? block.indent : 0,
      };
      const next = blocks.map((b, i) => (i === index ? { ...b, content: before } : b));
      next.splice(index + 1, 0, nb);
      pendingFocusRef.current = { id: nb.id, caret: 0 };
      commitBlocks(next);
      return;
    }

    if (e.key === 'Backspace' && selStart === 0 && selEnd === 0) {
      if (block.type !== 'paragraph') {
        e.preventDefault();
        if (block.indent > 0) {
          updateBlock(block.id, { indent: block.indent - 1 });
        } else {
          updateBlock(block.id, { type: 'paragraph', checked: false });
        }
        return;
      }

      if (block.indent > 0) {
        e.preventDefault();
        updateBlock(block.id, { indent: block.indent - 1 });
        return;
      }

      if (index > 0) {
        e.preventDefault();
        const prev = blocks[index - 1];
        const nonEditablePrev = ['divider', 'image', 'audio', 'pdf', 'table', 'toc', 'page', 'bookmark'].includes(prev.type);
        if (nonEditablePrev) {
          deleteBlockAt(index - 1);
          return;
        }
        const joinPos = prev.content.length;
        const mergedContent = (prev.content + block.content).slice(
          0,
          BLUEPRINT_LIMITS.BLOCK_CONTENT_MAX
        );
        const next = blocks
          .map((b, i) => (i === index - 1 ? { ...b, content: mergedContent } : b))
          .filter((_, i) => i !== index);
        pendingFocusRef.current = { id: prev.id, caret: joinPos };
        commitBlocks(next);
      }
      return;
    }

    if (e.key === 'ArrowUp' && selStart === 0 && index > 0) {
      for (let i = index - 1; i >= 0; i--) {
        const targetEl = inputRefs.current.get(blocks[i].id);
        if (targetEl) {
          e.preventDefault();
          targetEl.focus();
          targetEl.setSelectionRange(targetEl.value.length, targetEl.value.length);
          break;
        }
      }
    } else if (e.key === 'ArrowDown' && selStart === block.content.length && index < blocks.length - 1) {
      for (let i = index + 1; i < blocks.length; i++) {
        const targetEl = inputRefs.current.get(blocks[i].id);
        if (targetEl) {
          e.preventDefault();
          targetEl.focus();
          targetEl.setSelectionRange(0, 0);
          break;
        }
      }
    }
  };

  const copyCode = async (block: BlockItem) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(block.content);
      } else {
        copyTextThroughBrowser(block.content);
      }
    } catch {
      copyTextThroughBrowser(block.content);
    }
    setCopiedBlockId(block.id);
    setTimeout(() => setCopiedBlockId(null), 1500);
  };

  const toDateTimeLocal = (ms: number): string => {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  };

  const openReminderEditor = (block: BlockItem) => {
    setMenuBlockId(null);
    const defaultMs = block.reminderAt || Date.now() + 60 * 60 * 1000;
    setReminderDateTime(toDateTimeLocal(defaultMs));
    setReminderLabel(block.reminderLabel || block.content.slice(0, 120) || '');
    setReminderBlockId(block.id);
    setNotifPerm(getNotificationPermission());
  };

  const applyPresetReminder = (targetMs: number) => {
    setReminderDateTime(toDateTimeLocal(targetMs));
  };

  const saveReminderForBlock = async () => {
    if (!reminderBlockId || !reminderDateTime) return;
    const parsedMs = new Date(reminderDateTime).getTime();
    if (!Number.isFinite(parsedMs) || parsedMs <= 0) return;

    if (notifPerm === 'default') {
      const res = await requestReminderNotificationPermission();
      setNotifPerm(res);
    }

    await setBlockReminder(
      pageId,
      reminderBlockId,
      parsedMs,
      reminderLabel.trim() || undefined
    );
    setReminderBlockId(null);
  };

  const focusedBlock = useMemo(
    () => blocks.find((b) => b.id === focusedBlockId) || null,
    [blocks, focusedBlockId]
  );
  const focusedBlockIndex = useMemo(
    () => blocks.findIndex((b) => b.id === focusedBlockId),
    [blocks, focusedBlockId]
  );
  const reminderTargetBlock = useMemo(
    () => blocks.find((b) => b.id === reminderBlockId) || null,
    [blocks, reminderBlockId]
  );

  return (
    <div
      className="relative pb-24"
      onClick={() => {
        if (dragSelectAnchorRef.current === null && selectedRangeRef.current) {
          if (selectedRangeRef.current.start === selectedRangeRef.current.end) {
            updateSelectionRange(null);
          }
        }
      }}
      onCopy={(e) => {
        const range = selectedRangeRef.current;
        if (!range) return;
        e.preventDefault();
        e.clipboardData.setData(
          'text/plain',
          getPageClipboardText(blocks.slice(range.start, range.end + 1))
        );
      }}
    >
      {blocks.map((block, index) => {
        const indentPx = 0;
        const isDragTarget = dragOverBlockId === block.id && draggedBlockId !== block.id;
        const isBlockSelected =
          selectedRange !== null && index >= selectedRange.start && index <= selectedRange.end;

        return (
          <div
            key={block.id}
            style={{ paddingLeft: `${indentPx}px` }}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              dragSelectAnchorRef.current = index;
              updateSelectionRange(null);
            }}
            onMouseEnter={(e) => {
              if (dragSelectAnchorRef.current === null || e.buttons !== 1) return;
              if (index !== dragSelectAnchorRef.current) {
                window.getSelection()?.removeAllRanges();
                updateSelectionRange({
                  start: Math.min(dragSelectAnchorRef.current, index),
                  end: Math.max(dragSelectAnchorRef.current, index),
                });
              }
            }}
            className={`group relative flex items-start gap-1 ${isBlockSelected ? 'rounded-sm bg-blue-500/20' : ''}`}
          >
            {/* Desktop Notion Left Gutter Controls (+, Reminder bell, Drag/Menu handle) */}
            <div className="hidden">
              <button
                type="button"
                title="Add block below"
                aria-label="Add block below"
                onClick={() => insertBlockAfter(index, 'paragraph', '', block.indent)}
                className="w-6 h-6 flex items-center justify-center rounded hover:bg-stone-200/70 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                title={block.reminderAt ? 'Edit diary reminder' : 'Set diary reminder'}
                aria-label="Set diary reminder"
                onClick={(e) => {
                  e.stopPropagation();
                  openReminderEditor(block);
                }}
                className={`w-6 h-6 flex items-center justify-center rounded hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer ${
                  block.reminderAt
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-stone-400 hover:text-stone-700 dark:hover:text-stone-200'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Drag to reorder or click for block menu"
                aria-label="Block options"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuBlockId(menuBlockId === block.id ? null : block.id);
                }}
                className="w-6 h-6 flex items-center justify-center rounded hover:bg-stone-200/70 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-grab active:cursor-grabbing"
              >
                <GripVertical className="w-4 h-4" />
              </button>
            </div>

            {/* Block Action Context Menu */}
            {menuBlockId === block.id && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute left-0 top-8 z-50 w-60 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#242424] shadow-xl p-1.5 text-xs space-y-1"
              >
                <div className="px-2 py-1 text-[11px] font-medium text-stone-400">Turn into</div>
                <div className="grid grid-cols-2 gap-1 px-1 max-h-48 overflow-y-auto">
                  {SLASH_OPTIONS.slice(0, 12).map((opt) => (
                    <button
                      key={opt.type}
                      type="button"
                      onClick={() => void turnBlockInto(block.id, opt.type)}
                      className="flex items-center gap-1.5 px-2 py-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 text-left truncate"
                    >
                      <span className="shrink-0 opacity-70">{opt.icon}</span>
                      <span className="truncate">{opt.label}</span>
                    </button>
                  ))}
                </div>
                <div className="border-t border-stone-100 dark:border-stone-800 my-1" />
                <button
                  type="button"
                  onClick={() => openReminderEditor(block)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-amber-50 dark:hover:bg-amber-950/30 text-amber-700 dark:text-amber-300 font-medium"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>{block.reminderAt ? 'Edit reminder' : 'Set diary reminder'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const dup: BlockItem = {
                      ...block,
                      id: createSafeId('blk').slice(0, 64),
                    };
                    const next = [...blocks];
                    next.splice(index + 1, 0, dup);
                    setMenuBlockId(null);
                    commitBlocks(next);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    moveBlock(index, index - 1);
                    setMenuBlockId(null);
                  }}
                  disabled={index === 0}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 disabled:opacity-40"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  <span>Move up</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    moveBlock(index, index + 1);
                    setMenuBlockId(null);
                  }}
                  disabled={index === blocks.length - 1}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 disabled:opacity-40"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  <span>Move down</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuBlockId(null);
                    requestDeleteBlock(index);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            )}

            {/* Block Body Renderer */}
            <div className="relative flex-1 min-w-0">
              {block.type === 'divider' ? (
                <div
                  role="separator"
                  tabIndex={0}
                  onClick={() => setFocusedBlockId(block.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace' || e.key === 'Delete') {
                      e.preventDefault();
                      deleteBlockAt(index);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      insertBlockAfter(index, 'paragraph', '', 0);
                    }
                  }}
                  className="py-3 cursor-pointer focus:outline-none"
                >
                  <div className="h-px w-full bg-stone-200 dark:bg-stone-800" />
                </div>
              ) : block.type === 'page' ? (
                (() => {
                  const targetPage = block.refPageId ? pageMap.get(block.refPageId) : undefined;
                  return (
                    <div className="my-1 flex items-center justify-between gap-2 rounded-lg border border-stone-200/80 dark:border-stone-800 bg-stone-50/70 dark:bg-[#222] px-3 min-h-[42px]">
                      <button
                        type="button"
                        onClick={() => {
                          if (targetPage && !targetPage.isTrashed) {
                            setActivePageId(targetPage.id);
                          }
                        }}
                        className="flex-1 flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                      >
                        <span className="text-base leading-none shrink-0">
                          {targetPage?.icon || '📄'}
                        </span>
                        <span className="text-sm font-medium text-stone-800 dark:text-stone-100 underline decoration-stone-300 dark:decoration-stone-700 underline-offset-4 truncate">
                          {targetPage ? targetPage.title || 'Untitled' : block.content || 'Subpage'}
                        </span>
                        {targetPage?.isTrashed && (
                          <span className="text-xs text-stone-400">(In Trash)</span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDeleteBlock(index)}
                        aria-label="Remove subpage link"
                        className="w-7 h-7 flex items-center justify-center rounded text-stone-400 hover:text-red-600 hover:bg-stone-200/60 dark:hover:bg-stone-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })()
              ) : block.type === 'image' || block.type === 'audio' || block.type === 'pdf' ? (
                <AttachmentBlock
                  uid={uid}
                  pageId={pageId}
                  block={block}
                  kind={block.type}
                  onUpdate={(patch) => updateBlock(block.id, patch)}
                  onDelete={() => requestDeleteBlock(index)}
                />
              ) : block.type === 'bookmark' ? (
                <div className="my-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-[#222221] p-3.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <Bookmark className="w-4 h-4 text-stone-400 shrink-0" />
                    <input
                      type="url"
                      value={block.url || ''}
                      placeholder="Paste URL (e.g. https://example.com)..."
                      onChange={(e) =>
                        updateBlock(block.id, {
                          url: e.target.value.slice(0, BLUEPRINT_LIMITS.BLOCK_URL_MAX),
                        })
                      }
                      className="flex-1 bg-transparent text-xs font-mono text-stone-700 dark:text-stone-200 placeholder:text-stone-400 focus:outline-none"
                    />
                    {block.url && (
                      <a
                        href={normalizeUrl(block.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white dark:bg-[#191919] border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => requestDeleteBlock(index)}
                      aria-label="Delete bookmark"
                      className="p-1.5 rounded-md text-stone-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={block.content}
                    placeholder={
                      block.url ? `Title for ${getBookmarkHost(block.url)}` : 'Bookmark title or note...'
                    }
                    onChange={(e) => updateBlock(block.id, { content: e.target.value })}
                    className="w-full bg-transparent text-sm font-medium text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none"
                  />
                </div>
              ) : block.type === 'table' ? (
                (() => {
                  const rows = block.tableRows && block.tableRows.length > 0
                    ? block.tableRows
                    : [{ cells: ['Column 1', 'Column 2'] }, { cells: ['', ''] }];
                  const colCount = rows[0]?.cells.length || 2;
                  return (
                    <div className="my-2.5 space-y-1.5">
                      <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1e1e1e]">
                        <table className="w-full border-collapse text-sm">
                          <tbody>
                            {rows.map((row, rIdx) => (
                              <tr
                                key={rIdx}
                                className={
                                  rIdx === 0
                                    ? 'bg-stone-50 dark:bg-[#252525] font-medium'
                                    : 'border-t border-stone-200/80 dark:border-stone-800'
                                }
                              >
                                {row.cells.map((cellVal, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="border-r last:border-r-0 border-stone-200/80 dark:border-stone-800 p-0 min-w-[110px]"
                                  >
                                    <input
                                      type="text"
                                      value={cellVal}
                                      placeholder={rIdx === 0 ? `Header ${cIdx + 1}` : ''}
                                      onChange={(e) => {
                                        const val = e.target.value.slice(0, BLUEPRINT_LIMITS.TABLE_CELL_MAX);
                                        const nextRows = rows.map((r, ri) =>
                                          ri === rIdx
                                            ? {
                                                cells: r.cells.map((c, ci) => (ci === cIdx ? val : c)),
                                              }
                                            : r
                                        );
                                        updateBlock(block.id, { tableRows: nextRows });
                                      }}
                                      className="w-full bg-transparent px-3 py-2 text-sm text-stone-800 dark:text-stone-200 focus:outline-none focus:bg-blue-50/40 dark:focus:bg-blue-950/20"
                                    />
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                        <button
                          type="button"
                          onClick={() => {
                            if (rows.length >= BLUEPRINT_LIMITS.TABLE_ROWS_MAX) return;
                            updateBlock(block.id, {
                              tableRows: [...rows, { cells: Array(colCount).fill('') }],
                            });
                          }}
                          className="px-2 py-1 rounded hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                        >
                          + Row
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (colCount >= BLUEPRINT_LIMITS.TABLE_COLS_MAX) return;
                            updateBlock(block.id, {
                              tableRows: rows.map((r, ri) => ({
                                cells: [...r.cells, ri === 0 ? `Column ${colCount + 1}` : ''],
                              })),
                            });
                          }}
                          className="px-2 py-1 rounded hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                        >
                          + Column
                        </button>
                        {rows.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              updateBlock(block.id, { tableRows: rows.slice(0, -1) })
                            }
                            className="px-2 py-1 rounded hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                          >
                            - Row
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => requestDeleteBlock(index)}
                          className="ml-auto px-2 py-1 rounded text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        >
                          Delete table
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : block.type === 'toc' ? (
                <div className="my-2 rounded-xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/70 dark:bg-[#212120] p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-stone-400 dark:text-stone-500">
                      Table of Contents
                    </span>
                    <button
                      type="button"
                      onClick={() => requestDeleteBlock(index)}
                      aria-label="Remove table of contents"
                      className="text-stone-400 hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {headingsForToc.length === 0 ? (
                    <div className="text-xs text-stone-400">
                      Add Heading 1, 2, or 3 blocks to populate this outline.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {headingsForToc.map((h) => (
                        <button
                          key={`toc-${h.id}`}
                          type="button"
                          onClick={() => {
                            const targetEl = inputRefs.current.get(h.id);
                            if (targetEl) {
                              targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              targetEl.focus();
                            }
                          }}
                          style={{
                            paddingLeft:
                              h.type === 'h3' ? '24px' : h.type === 'h2' ? '12px' : '0px',
                          }}
                          className="block w-full text-left text-sm text-stone-700 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white underline decoration-stone-300 dark:decoration-stone-700 underline-offset-4 py-0.5 truncate cursor-pointer"
                        >
                          {h.content}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : block.type === 'code' ? (
                <div className="my-1.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#222222] overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-1.5 border-b border-stone-200/80 dark:border-stone-800 text-xs text-stone-500">
                    <select
                      aria-label="Code language"
                      value={block.language || 'typescript'}
                      onChange={(e) => updateBlock(block.id, { language: e.target.value })}
                      className="bg-transparent font-mono text-xs text-stone-600 dark:text-stone-300 focus:outline-none cursor-pointer"
                    >
                      {CODE_LANGUAGES.map((lang) => (
                        <option key={lang} value={lang} className="bg-white dark:bg-[#222]">
                          {lang}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void copyCode(block)}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded hover:bg-stone-200/70 dark:hover:bg-stone-700 text-stone-600 dark:text-stone-300 cursor-pointer"
                    >
                      {copiedBlockId === block.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <textarea
                    ref={(el) => {
                      if (el) inputRefs.current.set(block.id, el);
                      else inputRefs.current.delete(block.id);
                    }}
                    rows={1}
                    value={block.content}
                    placeholder="Write code snippet..."
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={(e) => handleBlockBlur(block.id, e)}
                    onChange={(e) => handleContentChange(block, index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(e, block, index)}
                    className="w-full resize-none bg-transparent px-4 py-3 font-mono text-[13px] leading-relaxed text-stone-800 dark:text-stone-200 focus:outline-none placeholder:text-stone-400"
                  />
                </div>
              ) : block.type === 'callout' ? (
                <div className="relative my-1.5 flex items-start gap-3 rounded-xl border border-stone-200/90 dark:border-stone-800 bg-stone-50/90 dark:bg-[#232322] px-4 py-3">
                  <button
                    type="button"
                    aria-label="Change callout icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCalloutPickerBlockId(calloutPickerBlockId === block.id ? null : block.id);
                    }}
                    className="text-lg leading-none pt-0.5 shrink-0 hover:scale-110 transition-transform cursor-pointer"
                  >
                    {block.calloutIcon || '💡'}
                  </button>
                  {calloutPickerBlockId === block.id && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-3 top-11 z-40 flex items-center gap-1 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#252525] p-1.5 shadow-lg"
                    >
                      {CALLOUT_ICONS.map((ic) => (
                        <button
                          key={ic}
                          type="button"
                          onClick={() => {
                            updateBlock(block.id, { calloutIcon: ic });
                            setCalloutPickerBlockId(null);
                          }}
                          className="w-8 h-8 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center text-base"
                        >
                          {ic}
                        </button>
                      ))}
                    </div>
                  )}
                  <textarea
                    ref={(el) => {
                      if (el) inputRefs.current.set(block.id, el);
                      else inputRefs.current.delete(block.id);
                    }}
                    rows={1}
                    value={block.content}
                    placeholder="Write a callout note..."
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={(e) => handleBlockBlur(block.id, e)}
                    onChange={(e) => handleContentChange(block, index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(e, block, index)}
                    className="flex-1 resize-none bg-transparent text-[15px] leading-relaxed text-stone-800 dark:text-stone-200 focus:outline-none placeholder:text-stone-400"
                  />
                </div>
              ) : block.type === 'quote' ? (
                <div className="my-1.5 flex items-start gap-3 rounded-xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-900/30 px-4 py-3">
                  <span
                    aria-hidden="true"
                    className="font-serif text-2xl leading-none text-stone-400 dark:text-stone-500 select-none pt-0.5"
                  >
                    “
                  </span>
                  <textarea
                    ref={(el) => {
                      if (el) inputRefs.current.set(block.id, el);
                      else inputRefs.current.delete(block.id);
                    }}
                    rows={1}
                    value={block.content}
                    placeholder="Quote..."
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={(e) => handleBlockBlur(block.id, e)}
                    onChange={(e) => handleContentChange(block, index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(e, block, index)}
                    className="flex-1 resize-none bg-transparent text-[15px] italic leading-relaxed text-stone-700 dark:text-stone-300 focus:outline-none placeholder:text-stone-400"
                  />
                </div>
              ) : block.type === 'toggle' ? (
                <div className="py-1">
                  <div className="flex items-start gap-1.5">
                    <button
                      type="button"
                      aria-label={block.isOpen ? 'Collapse toggle' : 'Expand toggle'}
                      onClick={() => updateBlock(block.id, { isOpen: !block.isOpen })}
                      className="w-7 h-7 mt-0.5 flex items-center justify-center rounded-md hover:bg-stone-200/60 dark:hover:bg-stone-800 text-stone-500 shrink-0 cursor-pointer"
                    >
                      {block.isOpen ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>
                    <textarea
                      ref={(el) => {
                        if (el) inputRefs.current.set(block.id, el);
                        else inputRefs.current.delete(block.id);
                      }}
                      rows={1}
                      value={block.content}
                      placeholder="Toggle heading"
                      onFocus={() => setFocusedBlockId(block.id)}
                      onChange={(e) => handleContentChange(block, index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, block, index)}
                      className="flex-1 resize-none bg-transparent py-1 text-[15px] font-medium leading-relaxed text-stone-900 dark:text-stone-100 focus:outline-none placeholder:text-stone-400"
                    />
                  </div>
                  {block.isOpen && (
                    <div className="ml-8 mt-1 rounded-lg border border-stone-200/70 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-900/20 px-3 py-2">
                      <textarea
                        rows={2}
                        value={block.details}
                        placeholder="Add collapsible details inside this toggle..."
                        onChange={(e) =>
                          updateBlock(block.id, {
                            details: e.target.value.slice(0, BLUEPRINT_LIMITS.BLOCK_DETAILS_MAX),
                          })
                        }
                        className="w-full resize-none bg-transparent text-sm leading-relaxed text-stone-600 dark:text-stone-300 focus:outline-none placeholder:text-stone-400"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-start gap-2 py-0.5">
                  {block.type === 'todo' && (
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={block.checked}
                      aria-label="Toggle task complete"
                      onClick={() => updateBlock(block.id, { checked: !block.checked })}
                      className={`mt-1.5 w-[18px] h-[18px] rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        block.checked
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'border-stone-400 dark:border-stone-500 hover:border-stone-600 dark:hover:border-stone-300'
                      }`}
                    >
                      {block.checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>
                  )}

                  {block.type === 'bullet' && (
                    <span
                      aria-hidden="true"
                      className="mt-2.5 w-1.5 h-1.5 rounded-full bg-stone-800 dark:bg-stone-200 shrink-0 mx-1.5"
                    />
                  )}

                  {block.type === 'numbered' && (
                    <span
                      aria-hidden="true"
                      className="mt-1 min-w-[20px] text-right text-[15px] font-medium tabular-nums text-stone-500 dark:text-stone-400 shrink-0 select-none"
                    >
                      {numberedIndices[index]}.
                    </span>
                  )}

                  <textarea
                    ref={(el) => {
                      if (el) inputRefs.current.set(block.id, el);
                      else inputRefs.current.delete(block.id);
                    }}
                    rows={1}
                    value={block.content}
                    placeholder={
                      block.type === 'h1'
                        ? 'Heading 1'
                        : block.type === 'h2'
                        ? 'Heading 2'
                        : block.type === 'h3'
                        ? 'Heading 3'
                        : block.type === 'todo'
                        ? 'To-do'
                        : focusedBlockId === block.id
                        ? "Type '/' for commands..."
                        : ''
                    }
                    onFocus={() => setFocusedBlockId(block.id)}
                    onBlur={(e) => handleBlockBlur(block.id, e)}
                    onPaste={(e) => void handlePasteMedia(e, index)}
                    onChange={(e) => handleContentChange(block, index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(e, block, index)}
                    className={`flex-1 resize-none bg-transparent py-0.5 focus:outline-none placeholder:text-stone-300 dark:placeholder:text-stone-600 ${
                      block.type === 'h1'
                        ? 'text-2xl sm:text-[28px] font-bold tracking-tight leading-snug pt-3 pb-1 text-stone-900 dark:text-stone-100'
                        : block.type === 'h2'
                        ? 'text-xl sm:text-[22px] font-semibold tracking-tight leading-snug pt-2.5 pb-0.5 text-stone-900 dark:text-stone-100'
                        : block.type === 'h3'
                        ? 'text-lg font-semibold leading-snug pt-2 text-stone-900 dark:text-stone-100'
                        : block.type === 'todo' && block.checked
                        ? 'text-[15px] leading-relaxed line-through text-stone-400 dark:text-stone-500'
                        : 'text-[15px] leading-relaxed text-stone-800 dark:text-stone-200'
                    }`}
                  />
                </div>
              )}

              {/* Block Reminder Metadata Row (unboxed typography link) */}
              {block.reminderAt && block.reminderAt > 0 && (
                <button
                  type="button"
                  onClick={() => openReminderEditor(block)}
                  className={`mt-0.5 mb-1 inline-flex items-center gap-1.5 text-xs font-medium hover:underline cursor-pointer ${
                    block.reminderFired
                      ? 'text-stone-400 dark:text-stone-500'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>
                    {formatReminderDateTime(block.reminderAt)}
                    {block.reminderFired ? ' · Notified' : ''}
                  </span>
                </button>
              )}

              {/* @ Mention Menu (date / time) */}
              {atState?.blockId === block.id && (
                <AtMenu
                  query={atState.query}
                  onSelect={(text: AtInsertion) => insertAtText(block.id, text)}
                  onClose={() => setAtState(null)}
                />
              )}

              {/* Slash Command Menu */}
              {slashState?.blockId === block.id && (
                <SlashMenu
                  query={slashState.query}
                  onSelect={(type) => void turnBlockInto(block.id, type)}
                  onClose={() => setSlashState(null)}
                />
              )}
            </div>
          </div>
        );
      })}

      {/* Click empty space below last block to focus/append */}
      <div
        onClick={() => {
          const last = blocks[blocks.length - 1];
          if (last && last.type === 'paragraph' && last.content === '') {
            inputRefs.current.get(last.id)?.focus();
          } else {
            insertBlockAfter(blocks.length - 1, 'paragraph', '', 0);
          }
        }}
        className="h-32 cursor-text"
      />

      {/* Mobile Touch Formatting Toolbar */}
      {focusedBlock && focusedBlockIndex !== -1 && (
        <div className="hidden">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              insertBlockAfter(focusedBlockIndex, 'paragraph', '', focusedBlock.indent);
            }}
            aria-label="Add block"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 shrink-0"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              handleWrapInlineFormat(focusedBlock.id, '**');
            }}
            aria-label="Bold"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-stone-700 dark:text-stone-200 shrink-0"
          >
            <Bold className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              handleWrapInlineFormat(focusedBlock.id, '*');
            }}
            aria-label="Italic"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-stone-700 dark:text-stone-200 shrink-0"
          >
            <Italic className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              handleWrapInlineFormat(focusedBlock.id, '`');
            }}
            aria-label="Inline code"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-stone-700 dark:text-stone-200 shrink-0"
          >
            <Code className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              void turnBlockInto(focusedBlock.id, focusedBlock.type === 'h1' ? 'paragraph' : 'h1');
            }}
            aria-label="Heading 1"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg shrink-0 ${
              focusedBlock.type === 'h1'
                ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
                : 'text-stone-700 dark:text-stone-200'
            }`}
          >
            <Heading1 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              void turnBlockInto(focusedBlock.id, focusedBlock.type === 'h2' ? 'paragraph' : 'h2');
            }}
            aria-label="Heading 2"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg shrink-0 ${
              focusedBlock.type === 'h2'
                ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
                : 'text-stone-700 dark:text-stone-200'
            }`}
          >
            <Heading2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              void turnBlockInto(focusedBlock.id, focusedBlock.type === 'todo' ? 'paragraph' : 'todo');
            }}
            aria-label="To-do"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg shrink-0 ${
              focusedBlock.type === 'todo'
                ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
                : 'text-stone-700 dark:text-stone-200'
            }`}
          >
            <CheckSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              void turnBlockInto(focusedBlock.id, focusedBlock.type === 'bullet' ? 'paragraph' : 'bullet');
            }}
            aria-label="Bulleted list"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg shrink-0 ${
              focusedBlock.type === 'bullet'
                ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
                : 'text-stone-700 dark:text-stone-200'
            }`}
          >
            <List className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              void turnBlockInto(
                focusedBlock.id,
                focusedBlock.type === 'numbered' ? 'paragraph' : 'numbered'
              );
            }}
            aria-label="Numbered list"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg shrink-0 ${
              focusedBlock.type === 'numbered'
                ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
                : 'text-stone-700 dark:text-stone-200'
            }`}
          >
            <ListOrdered className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              void turnBlockInto(focusedBlock.id, 'page');
            }}
            aria-label="Insert subpage"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-stone-700 dark:text-stone-200 shrink-0"
          >
            <FileText className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              void turnBlockInto(focusedBlock.id, focusedBlock.type === 'code' ? 'paragraph' : 'code');
            }}
            aria-label="Code block"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg shrink-0 ${
              focusedBlock.type === 'code'
                ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
                : 'text-stone-700 dark:text-stone-200'
            }`}
          >
            <Code2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              updateBlock(focusedBlock.id, { indent: Math.max(0, focusedBlock.indent - 1) });
            }}
            aria-label="Outdent"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-stone-700 dark:text-stone-200 shrink-0"
          >
            <Outdent className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              updateBlock(focusedBlock.id, {
                indent: Math.min(BLUEPRINT_LIMITS.BLOCK_INDENT_MAX, focusedBlock.indent + 1),
              });
            }}
            aria-label="Indent"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-stone-700 dark:text-stone-200 shrink-0"
          >
            <Indent className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              moveBlock(focusedBlockIndex, focusedBlockIndex - 1);
            }}
            aria-label="Move up"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-stone-700 dark:text-stone-200 shrink-0"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              moveBlock(focusedBlockIndex, focusedBlockIndex + 1);
            }}
            aria-label="Move down"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-stone-700 dark:text-stone-200 shrink-0"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              openReminderEditor(focusedBlock);
            }}
            aria-label="Set diary reminder"
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg shrink-0 ${
              focusedBlock.reminderAt
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-stone-700 dark:text-stone-200'
            }`}
          >
            <Bell className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              requestDeleteBlock(focusedBlockIndex);
            }}
            aria-label="Delete block"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-red-600 dark:text-red-400 shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      )}

      {deleteBlockIndex !== null && blocks[deleteBlockIndex] && (
        <ConfirmDialog
          title="Delete this block?"
          message={
            blocks[deleteBlockIndex].attachmentId
              ? 'The block and its attached file will be removed.'
              : 'The block and its content will be removed. You can undo with Ctrl+Z.'
          }
          confirmLabel="Delete"
          onCancel={() => setDeleteBlockIndex(null)}
          onConfirm={() => {
            const i = deleteBlockIndex;
            setDeleteBlockIndex(null);
            deleteBlockAt(i);
          }}
        />
      )}

      {/* Block Reminder Modal */}
      {reminderBlockId && reminderTargetBlock && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
          onClick={() => setReminderBlockId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Schedule diary block reminder"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#222222] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-100 dark:border-stone-800">
              <div className="flex items-center gap-2">
                <BellRing className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                  Block Diary Reminder
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReminderBlockId(null)}
                aria-label="Close reminder modal"
                className="w-7 h-7 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPresetReminder(Date.now() + 15 * 60 * 1000)}
                  className="px-2.5 py-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                >
                  In 15 min
                </button>
                <button
                  type="button"
                  onClick={() => applyPresetReminder(Date.now() + 60 * 60 * 1000)}
                  className="px-2.5 py-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                >
                  In 1 hour
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setHours(20, 0, 0, 0);
                    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
                    applyPresetReminder(d.getTime());
                  }}
                  className="px-2.5 py-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                >
                  Tonight 8 PM
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() + 1);
                    d.setHours(9, 0, 0, 0);
                    applyPresetReminder(d.getTime());
                  }}
                  className="px-2.5 py-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                >
                  Tomorrow 9 AM
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="block font-medium text-stone-700 dark:text-stone-300">
                  Date &amp; time
                </label>
                <input
                  type="datetime-local"
                  value={reminderDateTime}
                  onChange={(e) => setReminderDateTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#191919] text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-medium text-stone-700 dark:text-stone-300">
                  Notification message
                </label>
                <input
                  type="text"
                  value={reminderLabel}
                  maxLength={BLUEPRINT_LIMITS.REMINDER_LABEL_MAX}
                  placeholder="Optional reminder note..."
                  onChange={(e) => setReminderLabel(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#191919] text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              {reminderDateTime && (
                <button
                  type="button"
                  onClick={() => {
                    const ms = new Date(reminderDateTime).getTime();
                    if (Number.isFinite(ms)) {
                      downloadReminderIcs(
                        `${activePage?.title || 'Diary'} — Reminder`,
                        reminderLabel || reminderTargetBlock.content,
                        ms
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300 hover:underline cursor-pointer"
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  <span>Also export .ics calendar alarm for phone</span>
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-stone-100 dark:border-stone-800 bg-stone-50/70 dark:bg-[#1c1c1c]">
              {reminderTargetBlock.reminderAt ? (
                <button
                  type="button"
                  onClick={() => {
                    void setBlockReminder(pageId, reminderTargetBlock.id, null);
                    setReminderBlockId(null);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  Clear Reminder
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReminderBlockId(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void saveReminderForBlock()}
                  className="px-4 py-1.5 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-medium hover:opacity-90 cursor-pointer"
                >
                  Save Reminder
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
