import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BellRing, FileText, Image as ImageIcon, Lock, Plus, Smile, Unlock, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { getPageHtml } from '../lib/docStore';
import { printPage } from '../lib/exporters';
import { PAGE_LINK_PREFIX } from '../lib/htmlText';
import { setPrefs, toggleInList, usePrefs } from '../lib/prefs';
import { formatReminderDateTime } from '../lib/reminderNotifier';
import { COVER_PRESETS, PAGE_ICONS, PAGE_TEMPLATES } from '../lib/starterPages';
import { BLUEPRINT_LIMITS, type BlockItem, type PageDoc } from '../types/workspace';
import { ErrorBoundary } from './ErrorBoundary';
import { PageEditor, type PageEditorHandle } from './editor/PageEditor';
import { PageReminderDialog } from './Reminders';

function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

/** Page ids linked from a page's content (cached per content array). */
const linkCache = new WeakMap<BlockItem[], Set<string>>();
function linkedIds(blocks: BlockItem[]): Set<string> {
  let set = linkCache.get(blocks);
  if (!set) {
    set = new Set<string>();
    const html = getPageHtml(blocks);
    if (html.includes(PAGE_LINK_PREFIX)) {
      const re = /folio:\/\/page\/([A-Za-z0-9_-]+)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(html))) set.add(m[1]);
    }
    linkCache.set(blocks, set);
  }
  return set;
}

interface PageViewProps {
  page: PageDoc;
  editorHandle: React.MutableRefObject<PageEditorHandle | null>;
}

export const PageView: React.FC<PageViewProps> = ({ page, editorHandle }) => {
  const { user, pages, reminders, setActivePageId, createPage, updatePageTitle, updatePageAppearance, restorePage } = useWorkspace();
  const prefs = usePrefs();
  const lockedByUser = prefs.readOnlyPages.includes(page.id);
  const readOnly = lockedByUser || page.isTrashed;
  const validMs = (ms: unknown) => (typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0);
  const createdMs = validMs(page.createdAtMs) || validMs(page.updatedAtMs) || Date.now();
  const editedMs = Math.max(validMs(page.updatedAtMs), createdMs);
  const [picker, setPicker] = useState<null | 'icon' | 'cover'>(null);
  const [coverFailed, setCoverFailed] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [stats, setStats] = useState<{ words: number; chars: number } | null>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);

  // Auto-size the title and focus it for brand-new pages.
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [page.title]);
  useEffect(() => {
    const fresh = !page.title && Date.now() - (page.createdAtMs || 0) < 8000;
    if (fresh && !readOnly) titleRef.current?.focus();
    setCoverFailed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.id]);

  // Ctrl+P prints the current page (not the whole app).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        editorHandle.current?.saveNow();
        void printPage(page, user?.uid ?? null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [page, user, editorHandle]);

  const subpages = useMemo(
    () => pages.filter((p) => !p.isTrashed && p.parentId === page.id).sort((a, b) => a.order - b.order),
    [pages, page.id]
  );
  const backlinks = useMemo(
    () => pages.filter((p) => !p.isTrashed && p.id !== page.id && linkedIds(p.blocks).has(page.id)),
    [pages, page.id]
  );
  const pageReminders = useMemo(
    () => reminders.filter((r) => r.pageId === page.id && !r.reminderFired).sort((a, b) => a.reminderAt - b.reminderAt),
    [reminders, page.id]
  );

  const isGradient = page.cover.startsWith('linear-gradient');
  const isBlankPage =
    !page.title && !readOnly && stats?.chars === 0 && !/<(img|div|table|hr|ul|ol)/i.test(getPageHtml(page.blocks));

  const header = (
    <>
      {page.cover && (
        <div className={`group relative h-32 sm:h-44 ${page.fullWidth ? '-mx-6 sm:-mx-12' : '-mx-5 sm:-mx-10'} overflow-hidden bg-stone-200 dark:bg-stone-800`}>
          {isGradient || coverFailed ? (
            <div className="w-full h-full" style={{ background: isGradient ? page.cover : 'linear-gradient(135deg,#cbd5e1,#94a3b8)' }} />
          ) : (
            <img
              src={page.cover}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setCoverFailed(true)}
              className="w-full h-full object-cover"
            />
          )}
          {!readOnly && (
            <div className="absolute bottom-2 right-3 flex gap-2 lg:opacity-0 group-hover:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={() => setPicker((p) => (p === 'cover' ? null : 'cover'))}
                className="px-2.5 py-1 rounded-lg bg-white/90 dark:bg-[#202020]/90 text-xs font-medium border border-stone-200/70 dark:border-stone-700"
              >
                Change cover
              </button>
              <button
                type="button"
                aria-label="Remove cover"
                onClick={() => updatePageAppearance(page.id, { cover: '' })}
                className="p-1.5 rounded-lg bg-white/90 dark:bg-[#202020]/90 border border-stone-200/70 dark:border-stone-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      <div className={`group relative ${page.cover ? 'pt-3' : 'pt-8 sm:pt-12'}`}>
        <div className="flex items-end gap-2 mb-2 min-h-[28px]">
          {page.icon && (
            <button
              type="button"
              aria-label="Change page icon"
              disabled={readOnly}
              onClick={() => setPicker((p) => (p === 'icon' ? null : 'icon'))}
              className={`${
                page.cover ? '-mt-10 bg-white dark:bg-[#191919] shadow-sm' : ''
              } w-14 h-14 rounded-2xl flex items-center justify-center text-4xl hover:bg-stone-100 dark:hover:bg-stone-800`}
            >
              {page.icon}
            </button>
          )}
          {!readOnly && (
            <div className="flex flex-wrap gap-1 lg:opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
              <HeaderBtn onClick={() => setPicker((p) => (p === 'icon' ? null : 'icon'))} icon={<Smile className="w-3.5 h-3.5" />}>
                Icon
              </HeaderBtn>
              {!page.cover && (
                <HeaderBtn
                  onClick={() => updatePageAppearance(page.id, { cover: COVER_PRESETS[4].value })}
                  icon={<ImageIcon className="w-3.5 h-3.5" />}
                >
                  Cover
                </HeaderBtn>
              )}
              <HeaderBtn onClick={() => setReminderOpen(true)} icon={<BellRing className="w-3.5 h-3.5" />}>
                Remind me
              </HeaderBtn>
              <HeaderBtn onClick={() => createPage({ parentId: page.id })} icon={<Plus className="w-3.5 h-3.5" />}>
                Sub-page
              </HeaderBtn>
            </div>
          )}
        </div>

        {picker === 'icon' && (
          <PickerPanel onClose={() => setPicker(null)} title="Choose icon">
            <div className="grid grid-cols-7 gap-1">
              {PAGE_ICONS.map((icon) => (
                <button
                  key={icon}
                  type="button"
                  onClick={() => {
                    updatePageAppearance(page.id, { icon });
                    setPicker(null);
                  }}
                  className="h-10 rounded-lg text-xl hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  {icon}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                updatePageAppearance(page.id, { icon: '' });
                setPicker(null);
              }}
              className="mt-2 text-xs text-stone-500 hover:underline"
            >
              Remove icon
            </button>
          </PickerPanel>
        )}
        {picker === 'cover' && (
          <PickerPanel onClose={() => setPicker(null)} title="Cover">
            <div className="grid grid-cols-2 gap-2">
              {COVER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setCoverFailed(false);
                    updatePageAppearance(page.id, { cover: preset.value });
                    setPicker(null);
                  }}
                  className="relative h-14 rounded-lg overflow-hidden border border-stone-200 dark:border-stone-700"
                >
                  {preset.kind === 'image' ? (
                    <img src={preset.value} alt={preset.label} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full" style={{ background: preset.value }} />
                  )}
                  <span className="absolute bottom-1 left-1.5 text-[10px] font-medium text-white drop-shadow">{preset.label}</span>
                </button>
              ))}
            </div>
          </PickerPanel>
        )}

        <textarea
          ref={titleRef}
          rows={1}
          value={page.title}
          readOnly={readOnly}
          maxLength={BLUEPRINT_LIMITS.TITLE_MAX}
          placeholder="Untitled"
          aria-label="Page title"
          spellCheck={prefs.spellcheck}
          onChange={(e) => updatePageTitle(page.id, e.target.value.replace(/\n/g, ' '))}
          onKeyDown={(e) => {
            const el = e.currentTarget;
            if (e.key === 'Enter' || (e.key === 'ArrowDown' && el.selectionStart === el.value.length)) {
              e.preventDefault();
              editorHandle.current?.focusStart();
            }
          }}
          className="w-full resize-none overflow-hidden bg-transparent text-3xl sm:text-4xl font-bold tracking-tight leading-tight placeholder:text-stone-300 dark:placeholder:text-stone-600 outline-none"
        />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 mb-5 text-xs text-stone-400">
          <span data-testid="page-created">
            Created{' '}
            <time dateTime={new Date(createdMs).toISOString()} className="text-stone-500 dark:text-stone-400">
              {formatDateTime(createdMs)}
            </time>
          </span>
          <span data-testid="page-edited">
            Edited{' '}
            <time dateTime={new Date(editedMs).toISOString()} className="text-stone-500 dark:text-stone-400">
              {formatDateTime(editedMs)}
            </time>
          </span>
          {prefs.showWordCount && stats && (
            <span>
              {stats.words.toLocaleString()} words · {stats.chars.toLocaleString()} characters
            </span>
          )}
          {pageReminders.map((r) => (
            <button
              key={r.reminderId}
              type="button"
              onClick={() => setReminderOpen(true)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300"
            >
              <BellRing className="w-3 h-3" /> {formatReminderDateTime(r.reminderAt)}
            </button>
          ))}
        </div>

        {page.isTrashed && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-lg bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-800 dark:text-red-200">
            <span>This page is in the Trash.</span>
            <button type="button" onClick={() => restorePage(page.id)} className="font-medium hover:underline">
              Restore
            </button>
          </div>
        )}
        {lockedByUser && !page.isTrashed && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-lg bg-stone-100 dark:bg-stone-800/60 px-3 py-2 text-xs text-stone-600 dark:text-stone-300">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" /> This page is locked against accidental edits.
            </span>
            <button
              type="button"
              onClick={() => setPrefs((p) => ({ readOnlyPages: toggleInList(p.readOnlyPages, page.id, false) }))}
              className="inline-flex items-center gap-1 font-medium hover:underline"
            >
              <Unlock className="w-3.5 h-3.5" /> Unlock
            </button>
          </div>
        )}
      </div>
    </>
  );

  const footer = (
    <>
      {isBlankPage && (
        <div className="mt-6 rounded-xl border border-dashed border-stone-200 dark:border-stone-700 p-4">
          <div className="text-xs font-medium text-stone-500 mb-2">Start from a template</div>
          <div className="flex flex-wrap gap-2">
            {PAGE_TEMPLATES.filter((t) => t.id !== 'blank').map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  const ed = editorHandle.current?.getEditor();
                  if (!ed) return;
                  ed.commands.setContent(t.html(), { emitUpdate: true });
                  if (!page.title) updatePageTitle(page.id, t.title());
                  if (page.icon === '📄') updatePageAppearance(page.id, { icon: t.icon });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-sm hover:bg-stone-50 dark:hover:bg-stone-800"
              >
                <span>{t.icon}</span> {t.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {subpages.length > 0 && (
        <section className="mt-10 pt-4 border-t border-stone-100 dark:border-stone-800">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400 mb-2">Sub-pages</h3>
          <div className="grid gap-1">
            {subpages.map((p) => (
              <PageLinkRow key={p.id} page={p} onOpen={() => setActivePageId(p.id)} />
            ))}
          </div>
        </section>
      )}
      {backlinks.length > 0 && (
        <section className="mt-6 pt-4 border-t border-stone-100 dark:border-stone-800">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400 mb-2">Linked from</h3>
          <div className="grid gap-1">
            {backlinks.map((p) => (
              <PageLinkRow key={p.id} page={p} onOpen={() => setActivePageId(p.id)} />
            ))}
          </div>
        </section>
      )}
    </>
  );

  return (
    <>
      <ErrorBoundary inline key={page.id}>
        <PageEditor
          page={page}
          readOnly={readOnly}
          header={header}
          footer={footer}
          handleRef={editorHandle}
          onAddReminder={() => setReminderOpen(true)}
          onStats={setStats}
        />
      </ErrorBoundary>
      {reminderOpen && <PageReminderDialog page={page} onClose={() => setReminderOpen(false)} />}
    </>
  );
};

const HeaderBtn: React.FC<{ onClick: () => void; icon: React.ReactNode; children: React.ReactNode }> = ({ onClick, icon, children }) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-800 dark:hover:text-stone-200"
  >
    {icon}
    {children}
  </button>
);

const PickerPanel: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const t = setTimeout(() => {
      document.addEventListener('mousedown', onDown);
      document.addEventListener('touchstart', onDown);
    }, 0);
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      className="absolute left-0 top-12 z-40 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#242424] shadow-xl p-3"
    >
      <div className="text-xs font-medium text-stone-500 mb-2">{title}</div>
      {children}
    </div>
  );
};

const PageLinkRow: React.FC<{ page: PageDoc; onOpen: () => void }> = ({ page, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800"
  >
    <span className="shrink-0">{page.icon || <FileText className="w-4 h-4 text-stone-400" />}</span>
    <span className="truncate underline decoration-stone-300 dark:decoration-stone-600 underline-offset-4">{page.title || 'Untitled'}</span>
  </button>
);

export const EmptyWorkspaceState: React.FC<{ onOpenSidebar: () => void }> = ({ onOpenSidebar }) => {
  const { createPage, openTodayJournal } = useWorkspace();
  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-sm text-center space-y-4">
        <div className="text-5xl">📝</div>
        <h2 className="text-lg font-semibold">No page open</h2>
        <p className="text-sm text-stone-500">Pick a page from the sidebar, or start something new.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => createPage()}
            className="px-3.5 py-2 rounded-lg text-sm font-medium bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900"
          >
            New page
          </button>
          <button
            type="button"
            onClick={openTodayJournal}
            className="px-3.5 py-2 rounded-lg text-sm border border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800"
          >
            Today's journal
          </button>
          <button
            type="button"
            onClick={onOpenSidebar}
            className="lg:hidden px-3.5 py-2 rounded-lg text-sm border border-stone-200 dark:border-stone-700"
          >
            Browse pages
          </button>
        </div>
      </div>
    </div>
  );
};
