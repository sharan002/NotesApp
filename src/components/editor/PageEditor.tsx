import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { DOMSerializer, type Slice } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { saveAttachment, type AttachmentKind } from '../../lib/attachmentStorage';
import { getPageHtml } from '../../lib/docStore';
import { escapeHtml, pageLinkHref, parsePageLink, plainTextToHtml } from '../../lib/htmlText';
import { htmlToClipboardText, looksLikeMarkdown, markdownToHtml } from '../../lib/markdown';
import { usePrefs } from '../../lib/prefs';
import { describeError, toast } from '../../lib/toast';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { PageDoc } from '../../types/workspace';
import { inputCls, PromptDialog } from '../Dialog';
import { buildExtensions } from './extensions';
import { FindBar } from './FindBar';
import { atItems, slashItems, type MenuActions } from './menuItems';
import { MenuBridge } from './suggestions';
import { SuggestionPopup } from './SuggestionPopup';
import { Toolbar } from './Toolbar';

const SAVE_DELAY_MS = 400;

export interface PageEditorHandle {
  focusStart: () => void;
  getEditor: () => Editor | null;
  saveNow: () => void;
}

interface PageEditorProps {
  page: PageDoc;
  readOnly: boolean;
  header: React.ReactNode;
  footer?: React.ReactNode;
  handleRef?: React.MutableRefObject<PageEditorHandle | null>;
  onAddReminder: () => void;
  onStats?: (stats: { words: number; chars: number }) => void;
}

const isMod = (e: KeyboardEvent) => e.ctrlKey || e.metaKey;

function kindForFile(file: File): { kind: AttachmentKind; nodeKind: string } | null {
  const type = file.type || '';
  if (type.startsWith('image/')) return { kind: 'image', nodeKind: 'image' };
  if (type.startsWith('audio/')) return { kind: 'audio', nodeKind: 'audio' };
  if (type === 'application/pdf' || /\.pdf$/i.test(file.name)) return { kind: 'pdf', nodeKind: 'pdf' };
  return { kind: 'pdf', nodeKind: 'file' };
}

function stripTags(html: string): string {
  return html.replace(/<img[^>]*>/gi, ' [img] ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
}

/** Clean HTML pasted from Word / Google Docs / web pages. */
function cleanPastedHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(meta|link|style|script|title|xml|o:p)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(meta|link)[^>]*\/?>/gi, '')
    .replace(/<img[^>]+src=["']data:[^"']*["'][^>]*>/gi, '')
    .replace(/\son\w+=("[^"]*"|'[^']*')/gi, '');
}

export const PageEditor: React.FC<PageEditorProps> = ({ page, readOnly, header, footer, handleRef, onAddReminder, onStats }) => {
  const { user, pages, updatePageHtml, registerBeforeFlush, createPage, setActivePageId } = useWorkspace();
  const prefs = usePrefs();

  const uidRef = useRef<string | null>(user?.uid ?? null);
  uidRef.current = user?.uid ?? null;
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const pageIdRef = useRef(page.id);
  pageIdRef.current = page.id;
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const onAddReminderRef = useRef(onAddReminder);
  onAddReminderRef.current = onAddReminder;
  const onStatsRef = useRef(onStats);
  onStatsRef.current = onStats;

  const initialHtml = useMemo(() => getPageHtml(page.blocks) || '<p></p>', []); // eslint-disable-line react-hooks/exhaustive-deps
  const lastSyncedRef = useRef(initialHtml);
  const dirtyRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const plainPasteRef = useRef(false);
  const editorRef = useRef<Editor | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const insertPosRef = useRef<number | null>(null);

  const [find, setFind] = useState<null | { replace: boolean }>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const bridge = useMemo(() => new MenuBridge(), []);

  // ---- Saving ---------------------------------------------------------------
  const saveNow = useCallback(() => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const editor = editorRef.current;
    if (!dirtyRef.current || !editor || editor.isDestroyed) return;
    dirtyRef.current = false;
    const html = editor.getHTML();
    if (html === lastSyncedRef.current) return;
    lastSyncedRef.current = html;
    updatePageHtml(pageIdRef.current, html);
  }, [updatePageHtml]);
  const saveNowRef = useRef(saveNow);
  saveNowRef.current = saveNow;

  const scheduleSave = useCallback(() => {
    dirtyRef.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveNowRef.current(), SAVE_DELAY_MS);
  }, []);

  const pushStats = useCallback(() => {
    if (statsTimer.current) clearTimeout(statsTimer.current);
    statsTimer.current = setTimeout(() => {
      const editor = editorRef.current;
      if (!editor || editor.isDestroyed) return;
      const cc = editor.storage.characterCount;
      onStatsRef.current?.({ words: cc.words(), chars: cc.characters() });
    }, 500);
  }, []);

  // ---- Attachments ----------------------------------------------------------
  const insertFiles = useCallback(async (files: File[], at?: number | null) => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed || readOnlyRef.current) return;
    if (typeof at === 'number') {
      const pos = Math.min(Math.max(0, at), editor.state.doc.content.size);
      editor.commands.setTextSelection(pos);
    }
    for (const file of files) {
      try {
        // Text documents dropped into a note are inserted as text.
        if (/\.(md|markdown|txt)$/i.test(file.name) || file.type === 'text/plain' || file.type === 'text/markdown') {
          if (file.size > 2 * 1024 * 1024) throw new Error(`${file.name} is too large to insert as text.`);
          const text = await file.text();
          const html = /\.(md|markdown)$/i.test(file.name) || looksLikeMarkdown(text) ? markdownToHtml(text) : plainTextToHtml(text);
          editor.chain().focus().insertContent(html).run();
          continue;
        }
        const kinds = kindForFile(file);
        if (!kinds) continue;
        const blob = file.type ? file : new Blob([file], { type: 'application/octet-stream' });
        const saved = await saveAttachment({
          uid: uidRef.current,
          pageId: pageIdRef.current,
          kind: kinds.kind,
          file: blob,
          fileName: file.name || `${kinds.nodeKind}-${Date.now()}`,
        });
        if (editor.isDestroyed) return;
        if (kinds.nodeKind === 'image') {
          editor
            .chain()
            .focus()
            .insertContent({ type: 'image', attrs: { attachmentId: saved.attachmentId, alt: saved.fileName } })
            .run();
        } else {
          editor
            .chain()
            .focus()
            .insertContent({
              type: 'fileAttachment',
              attrs: {
                attachmentId: saved.attachmentId,
                kind: kinds.nodeKind,
                fileName: saved.fileName,
                mimeType: saved.mimeType,
                fileSize: saved.fileSize,
              },
            })
            .run();
        }
      } catch (error) {
        toast.error(describeError(error));
      }
    }
  }, []);

  const pickFiles = useCallback((accept: string) => {
    const input = fileInputRef.current;
    if (!input) return;
    insertPosRef.current = editorRef.current?.state.selection.from ?? null;
    input.accept = accept;
    input.value = '';
    input.click();
  }, []);

  // ---- Menus ----------------------------------------------------------------
  const actions = useMemo<MenuActions>(
    () => ({
      pickFiles: (accept) => pickFiles(accept),
      pickDate: () => setDateOpen(true),
      addReminder: () => onAddReminderRef.current(),
      createSubpage: (editor) => {
        const id = createPage({ parentId: pageIdRef.current, navigate: false });
        editor
          .chain()
          .focus()
          .insertContent([
            { type: 'text', text: '📄 Untitled', marks: [{ type: 'link', attrs: { href: pageLinkHref(id) } }] },
            { type: 'text', text: ' ' },
          ])
          .run();
        saveNowRef.current();
        setActivePageId(id);
      },
      getPages: () => pagesRef.current,
      currentPageId: () => pageIdRef.current,
    }),
    [pickFiles, createPage, setActivePageId]
  );
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const extensions = useMemo(
    () =>
      buildExtensions({
        getUid: () => uidRef.current,
        bridge,
        placeholder: 'Start writing…',
        sources: () => ({
          slashItems: (q) => slashItems(actionsRef.current, q),
          atItems: (q) => atItems(actionsRef.current, q),
        }),
      }),
    [bridge]
  );

  // ---- Editor ---------------------------------------------------------------
  const editor = useEditor(
    {
      extensions,
      content: initialHtml,
      editable: !readOnly,
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      enableContentCheck: false,
      editorProps: {
        attributes: {
          class: 'folio-prose',
          spellcheck: prefs.spellcheck ? 'true' : 'false',
          autocapitalize: 'sentences',
          'aria-label': 'Page content',
        },
        transformPastedHTML: cleanPastedHtml,
        handlePaste: (view: EditorView, event: ClipboardEvent) => {
          if (readOnlyRef.current) return true;
          const data = event.clipboardData;
          if (!data) return false;
          const html = data.getData('text/html');
          const text = data.getData('text/plain');
          const files = Array.from(data.files || []);
          if (files.length > 0 && (!html || !stripTags(html).replace(/\[img\]/g, '').trim())) {
            event.preventDefault();
            void insertFiles(files);
            return true;
          }
          const plain = plainPasteRef.current;
          plainPasteRef.current = false;
          if (plain && text) {
            event.preventDefault();
            const ed = editorRef.current;
            if (ed) {
              const lines = text.replace(/\r\n?/g, '\n');
              if (!lines.includes('\n')) ed.commands.insertContent(escapeHtml(lines));
              else ed.commands.insertContent(plainTextToHtml(lines));
            }
            return true;
          }
          const inCode = view.state.selection.$from.parent.type.spec.code;
          if (!html && text && !inCode && looksLikeMarkdown(text)) {
            event.preventDefault();
            editorRef.current?.commands.insertContent(markdownToHtml(text));
            return true;
          }
          return false;
        },
        handleDrop: (view: EditorView, event: DragEvent, _slice: Slice, moved: boolean) => {
          if (moved) return false;
          const files = Array.from(event.dataTransfer?.files || []);
          if (files.length === 0) return false;
          event.preventDefault();
          if (readOnlyRef.current) return true;
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          void insertFiles(files, at?.pos ?? null);
          return true;
        },
        clipboardTextSerializer: (slice: Slice, view: EditorView) => {
          const content = slice.content;
          if (content.childCount === 1 && content.firstChild?.isTextblock && !content.firstChild.type.spec.code) {
            return content.firstChild.textContent;
          }
          if (content.childCount === 1 && content.firstChild?.type.spec.code) return content.firstChild.textContent;
          try {
            const div = document.createElement('div');
            div.appendChild(DOMSerializer.fromSchema(view.state.schema).serializeFragment(content));
            return htmlToClipboardText(div.innerHTML);
          } catch {
            return content.textBetween(0, content.size, '\n\n', '\n');
          }
        },
        handleKeyDown: (_view: EditorView, event: KeyboardEvent) => {
          if (isMod(event) && event.shiftKey && event.key.toLowerCase() === 'v') {
            plainPasteRef.current = true;
            setTimeout(() => (plainPasteRef.current = false), 1000);
            return false;
          }
          if (isMod(event) && !event.shiftKey && event.key.toLowerCase() === 'k') {
            const ed = editorRef.current;
            if (ed && (!ed.state.selection.empty || ed.isActive('link'))) {
              event.preventDefault();
              setLinkOpen(true);
              return true;
            }
          }
          return false;
        },
        handleDOMEvents: {
          click: (_view: EditorView, event: MouseEvent) => {
            const a = (event.target as HTMLElement | null)?.closest?.('a');
            if (!a) return false;
            const href = a.getAttribute('href') || '';
            const pageId = parsePageLink(href);
            if (pageId) {
              event.preventDefault();
              setActivePageId(pageId);
              return true;
            }
            if (readOnlyRef.current || event.ctrlKey || event.metaKey) {
              event.preventDefault();
              if (/^(https?:|mailto:|tel:)/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
              return true;
            }
            event.preventDefault();
            return false;
          },
        },
      },
      onCreate: ({ editor: ed }) => {
        editorRef.current = ed;
        pushStats();
      },
      onUpdate: () => {
        scheduleSave();
        pushStats();
      },
    },
    []
  );
  editorRef.current = editor;

  // Flush on unmount / page switch / app hide.
  useEffect(() => {
    const unregister = registerBeforeFlush(() => saveNowRef.current());
    return () => {
      unregister();
      saveNowRef.current();
      if (statsTimer.current) clearTimeout(statsTimer.current);
    };
  }, [registerBeforeFlush]);

  // Read-only and spellcheck toggles.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (editor.isEditable === readOnly) editor.setEditable(!readOnly, false);
  }, [editor, readOnly]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dom.setAttribute('spellcheck', prefs.spellcheck ? 'true' : 'false');
  }, [editor, prefs.spellcheck]);

  // Apply content that changed elsewhere (another device, version restore) when we have no local edits.
  const incomingHtml = useMemo(() => getPageHtml(page.blocks) || '<p></p>', [page.blocks]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (incomingHtml === lastSyncedRef.current) return;
    if (dirtyRef.current) return; // our pending save wins; it will be written shortly
    lastSyncedRef.current = incomingHtml;
    if (incomingHtml === editor.getHTML()) return;
    const { from, to } = editor.state.selection;
    editor.commands.setContent(incomingHtml, { emitUpdate: false });
    const max = editor.state.doc.content.size;
    try {
      editor.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
    } catch {
      // selection outside the new document: leave default
    }
    pushStats();
  }, [editor, incomingHtml, pushStats]);

  // Page-wide shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isMod(e) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'f' && !e.shiftKey) {
        e.preventDefault();
        setFind((f) => (f ? { ...f } : { replace: false }));
      } else if (k === 'h' && !e.shiftKey) {
        if (readOnlyRef.current) return;
        e.preventDefault();
        setFind({ replace: true });
      } else if (k === 's' && !e.shiftKey) {
        e.preventDefault();
        saveNowRef.current();
        toast.success('Saved');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (handleRef) {
    handleRef.current = {
      focusStart: () => editor?.chain().focus('start').run(),
      getEditor: () => editorRef.current,
      saveNow: () => saveNowRef.current(),
    };
  }

  const fontClass = page.fontStyle === 'serif' ? 'font-doc-serif' : page.fontStyle === 'mono' ? 'font-doc-mono' : 'font-doc-sans';

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {editor && !readOnly && (
        <Toolbar
          editor={editor}
          onLink={() => setLinkOpen(true)}
          onPickFiles={pickFiles}
          onFind={() => setFind({ replace: false })}
          onOpenPage={(id) => setActivePageId(id)}
        />
      )}
      {editor && find && (
        <FindBar
          editor={editor}
          readOnly={readOnly}
          showReplace={find.replace}
          onToggleReplace={() => setFind((f) => ({ replace: !f?.replace }))}
          onClose={() => setFind(null)}
        />
      )}
      <div data-page-scroll="true" className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div className={`mx-auto w-full ${page.fullWidth ? 'max-w-none px-6 sm:px-12' : 'max-w-3xl px-5 sm:px-10'} pb-40 lg:pb-24`}>
          {header}
          <div
            className={fontClass}
            style={{ fontSize: `${prefs.textScale}%` }}
            onMouseDown={(e) => {
              // Clicking empty space under the text focuses the end of the note.
              if (e.target === e.currentTarget && editor && !readOnly) {
                e.preventDefault();
                editor.chain().focus('end').run();
              }
            }}
          >
            <EditorContent editor={editor} />
          </div>
          {footer}
        </div>
      </div>
      <SuggestionPopup bridge={bridge} />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length) void insertFiles(files, insertPosRef.current);
          e.target.value = '';
        }}
      />
      {linkOpen && editor && <LinkDialog editor={editor} pages={pages} currentPageId={page.id} onClose={() => setLinkOpen(false)} />}
      {dateOpen && editor && (
        <PromptDialog
          title="Insert a date"
          label="Date"
          type="date"
          initialValue={new Date().toISOString().slice(0, 10)}
          confirmLabel="Insert"
          onClose={() => {
            setDateOpen(false);
            editor.commands.focus();
          }}
          onSubmit={(value) => {
            const [y, m, d] = value.split('-').map(Number);
            const date = new Date(y, (m || 1) - 1, d || 1);
            if (!Number.isNaN(date.getTime())) {
              editor
                .chain()
                .focus()
                .insertContent(
                  escapeHtml(date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })) + ' '
                )
                .run();
            }
            setDateOpen(false);
          }}
        />
      )}
    </div>
  );
};

function normalizeUrl(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  if (/^(https?:|mailto:|tel:|folio:)/i.test(v)) return v;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `mailto:${v}`;
  return `https://${v}`;
}

const LinkDialog: React.FC<{ editor: Editor; pages: PageDoc[]; currentPageId: string; onClose: () => void }> = ({
  editor,
  pages,
  currentPageId,
  onClose,
}) => {
  const existing = (editor.getAttributes('link') as { href?: string }).href || '';
  const [query, setQuery] = useState('');
  const close = () => {
    onClose();
    editor.commands.focus();
  };
  const apply = (href: string, label: string) => {
    if (!href) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else if (editor.state.selection.empty && !editor.isActive('link')) {
      editor
        .chain()
        .focus()
        .insertContent([
          { type: 'text', text: label || href, marks: [{ type: 'link', attrs: { href } }] },
          { type: 'text', text: ' ' },
        ])
        .run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    }
    onClose();
  };
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pages
      .filter((p) => !p.isTrashed && p.id !== currentPageId && (!q || (p.title || 'untitled').toLowerCase().includes(q)))
      .slice(0, 6);
  }, [pages, query, currentPageId]);

  return (
    <PromptDialog
      title={existing ? 'Edit link' : 'Add link'}
      label="Web address"
      type="url"
      placeholder="https://example.com"
      initialValue={parsePageLink(existing) ? '' : existing}
      allowEmpty={Boolean(existing)}
      confirmLabel={existing ? 'Update' : 'Add link'}
      onClose={close}
      onSubmit={(v) => apply(normalizeUrl(v), v.trim())}
      extra={
        <div className="mt-4">
          <div className="text-xs font-medium text-stone-500 mb-1.5">Or link to a page</div>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search pages" className={inputCls} />
          <div className="mt-2 max-h-48 overflow-y-auto">
            {matches.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => apply(pageLinkHref(p.id), p.title || 'Untitled')}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <span>{p.icon || '📄'}</span>
                <span className="truncate">{p.title || 'Untitled'}</span>
              </button>
            ))}
          </div>
        </div>
      }
    />
  );
};
