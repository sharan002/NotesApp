import React, { useMemo, useRef, useState } from 'react';
import {
  FileText,
  Image as ImageIcon,
  Plus,
  Smile,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { COVER_PRESETS, PAGE_ICONS } from '../lib/starterPages';
import { BLUEPRINT_LIMITS, type PageDoc } from '../types/workspace';
import { BlockEditor } from './BlockEditor';
import { pageToText } from '../lib/plainText';
import { AtMenu } from './AtMenu';

interface PageViewProps {
  page: PageDoc;
}

function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

export const PageView: React.FC<PageViewProps> = ({ page }) => {
  const titleRef = useRef<HTMLInputElement>(null);
  const titleWrapRef = useRef<HTMLDivElement>(null);
  const [titleAt, setTitleAt] = useState<{ start: number; query: string } | null>(null);
  const {
    pages,
    setActivePageId,
    createPage,
    updatePageContent,
    updatePageAppearance,
    syncStatus,
  } = useWorkspace();

  const [showIconPicker, setShowIconPicker] = useState(false);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const focusFirstBlockRef = useRef<(() => void) | null>(null);

  const subpages = useMemo(
    () =>
      pages
        .filter((p) => !p.isTrashed && p.parentId === page.id)
        .sort((a, b) => a.order - b.order),
    [pages, page.id]
  );

  const wordCount = useMemo(() => {
    const t = pageToText(page.blocks).trim();
    return t ? t.split(/\s+/).length : 0;
  }, [page.blocks]);

  const fontClass =
    page.fontStyle === 'serif'
      ? 'font-doc-serif'
      : page.fontStyle === 'mono'
      ? 'font-doc-mono'
      : 'font-doc-sans';

  const containerWidthClass = page.fullWidth
    ? 'max-w-full px-5 sm:px-10 lg:px-16'
    : 'max-w-3xl mx-auto px-5 sm:px-10 lg:px-12';

  const isGradientCover = page.cover.startsWith('linear-gradient');

  const createdLabel = useMemo(
    () => formatDateTime(page.createdAtMs || page.updatedAtMs || Date.now()),
    [page.createdAtMs, page.updatedAtMs]
  );

  const updatedLabel = useMemo(
    () => formatDateTime(page.updatedAtMs || page.createdAtMs || Date.now()),
    [page.updatedAtMs, page.createdAtMs]
  );

  const syncText =
    syncStatus === 'synced'
      ? 'Synced'
      : syncStatus === 'syncing'
      ? 'Saving…'
      : syncStatus === 'offline-pending'
      ? 'Saved offline (queued)'
      : syncStatus === 'offline-synced'
      ? 'Cached offline'
      : 'Local draft';

  return (
    <div data-page-scroll="true" className={`flex-1 overflow-y-auto ${fontClass}`}>
      {/* Page Cover Banner */}
      {page.cover && (
        <div className="group relative h-36 sm:h-48 w-full overflow-hidden bg-stone-200 dark:bg-stone-800">
          {isGradientCover || imgFailed ? (
            <div
              className="w-full h-full"
              style={{
                background: isGradientCover
                  ? page.cover
                  : 'linear-gradient(135deg, #cbd5e1 0%, #94a3b8 100%)',
              }}
            />
          ) : (
            <img
              src={page.cover}
              alt={`${page.title || 'Page'} cover`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          )}

          <div className="absolute bottom-3 right-4 flex items-center gap-2 opacity-100 lg:opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() => setShowCoverPicker((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-white/90 dark:bg-[#202020]/90 backdrop-blur-xs text-xs font-medium text-stone-800 dark:text-stone-100 border border-stone-200/70 dark:border-stone-700 hover:bg-white cursor-pointer"
            >
              Change cover
            </button>
            <button
              type="button"
              onClick={() => {
                void updatePageAppearance(page.id, { cover: '' });
                setShowCoverPicker(false);
              }}
              aria-label="Remove cover"
              className="p-1.5 rounded-lg bg-white/90 dark:bg-[#202020]/90 backdrop-blur-xs text-stone-700 dark:text-stone-200 border border-stone-200/70 dark:border-stone-700 hover:bg-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Document Sheet */}
      <div className={`${containerWidthClass} ${page.cover ? 'pt-6' : 'pt-10 sm:pt-14'} pb-24`}>
        {/* Page Icon & Quick Strip */}
        <div className="group relative mb-4">
          <div className="flex items-center gap-3 mb-2">
            <button
              type="button"
              aria-label="Change page icon"
              onClick={() => {
                setShowIconPicker((v) => !v);
                setShowCoverPicker(false);
              }}
              className={`${
                page.cover ? '-mt-14 bg-white dark:bg-[#191919] shadow-sm border border-stone-200/60 dark:border-stone-800' : ''
              } w-14 h-14 rounded-2xl flex items-center justify-center text-4xl hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer`}
            >
              {page.icon || '📄'}
            </button>

            <div className="flex flex-wrap items-center gap-1.5 opacity-100 lg:opacity-0 group-hover:opacity-100 transition-opacity pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowIconPicker((v) => !v);
                  setShowCoverPicker(false);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
              >
                <Smile className="w-3.5 h-3.5" />
                <span>Icon</span>
              </button>
              {!page.cover ? (
                <button
                  type="button"
                  onClick={() => {
                    setImgFailed(false);
                    void updatePageAppearance(page.id, {
                      cover: COVER_PRESETS[0].value,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Add cover</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowCoverPicker((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Covers</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void createPage({ parentId: page.id })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add subpage</span>
              </button>
            </div>
          </div>

          {showIconPicker && (
            <div className="absolute left-0 top-16 z-40 w-72 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#242424] shadow-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-stone-500">Choose icon</span>
                <button
                  type="button"
                  onClick={() => setShowIconPicker(false)}
                  className="text-xs text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
                >
                  Close
                </button>
              </div>
              <div className="grid grid-cols-6 gap-1">
                {PAGE_ICONS.map((icon) => (
                  <button
                    key={icon}
                    type="button"
                    onClick={() => {
                      void updatePageAppearance(page.id, { icon });
                      setShowIconPicker(false);
                    }}
                    className="h-10 rounded-lg text-xl hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center cursor-pointer"
                  >
                    {icon}
                  </button>
                ))}
              </div>
            </div>
          )}

          {showCoverPicker && (
            <div className="absolute left-0 top-16 z-40 w-80 sm:w-96 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#242424] shadow-xl p-3">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-medium text-stone-500">Cover gallery</span>
                <button
                  type="button"
                  onClick={() => setShowCoverPicker(false)}
                  className="text-xs text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
                >
                  Done
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {COVER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setImgFailed(false);
                      void updatePageAppearance(page.id, { cover: preset.value });
                      setShowCoverPicker(false);
                    }}
                    className="group/item relative h-16 rounded-lg overflow-hidden border border-stone-200 dark:border-stone-700 text-left cursor-pointer"
                  >
                    {preset.kind === 'image' ? (
                      <img
                        src={preset.value}
                        alt={preset.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover/item:scale-105 transition-transform"
                      />
                    ) : (
                      <div className="w-full h-full" style={{ background: preset.value }} />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent flex items-end p-1.5">
                      <span className="text-[11px] font-medium text-white truncate">
                        {preset.label}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Editable Page Title */}
        <div
          ref={titleWrapRef}
          className="relative mb-2"
        >
          <input
            ref={titleRef}
            type="text"
            value={page.title}
            maxLength={BLUEPRINT_LIMITS.TITLE_MAX}
            placeholder="Untitled"
            aria-label="Page title"
            onChange={(e) => {
              const val = e.target.value;
              updatePageContent(page.id, { title: val });
              const caret = e.target.selectionStart ?? val.length;
              const m = /(^|\s)@([^\s@]{0,20})$/.exec(val.slice(0, caret));
              setTitleAt(m ? { start: caret - m[2].length - 1, query: m[2] } : null);
            }}
            onBlur={(e) => {
              // Keep the menu open while focus moves into its date picker
              if (!titleWrapRef.current?.contains(e.relatedTarget as Node | null)) setTitleAt(null);
            }}
            onKeyDown={(e) => {
              if (titleAt && ['Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'Escape'].includes(e.key)) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                focusFirstBlockRef.current?.();
              }
            }}
            className="w-full bg-transparent text-3xl sm:text-4xl font-bold tracking-tight text-stone-900 dark:text-stone-100 placeholder:text-stone-300 dark:placeholder:text-stone-600 focus:outline-none"
          />
          {titleAt && (
            <AtMenu
              query={titleAt.query}
              onClose={() => setTitleAt(null)}
              onSelect={(text) => {
                const st = titleAt;
                setTitleAt(null);
                const end = st.start + 1 + st.query.length;
                const next = `${page.title.slice(0, st.start)}${text}${page.title.slice(end)}`.slice(
                  0,
                  BLUEPRINT_LIMITS.TITLE_MAX
                );
                updatePageContent(page.id, { title: next });
                const caret = Math.min(st.start + text.length, next.length);
                requestAnimationFrame(() => {
                  titleRef.current?.focus();
                  titleRef.current?.setSelectionRange(caret, caret);
                });
              }}
            />
          )}
        </div>

        {/* Default Created + Edited Dates & Quiet Unboxed Metadata */}
        <div
          data-testid="page-dates-metadata"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500 dark:text-stone-400 mb-6 tabular-nums"
        >
          <span>Created {createdLabel}</span>
          <span aria-hidden="true">·</span>
          <span>Edited {updatedLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{wordCount} {wordCount === 1 ? 'word' : 'words'}</span>
          <span aria-hidden="true">·</span>
          <span>{syncText}</span>
        </div>

        {/* Nested Subpages Section (always easy to create nested pages inside pages) */}
        {subpages.length > 0 && (
          <div className="mb-6 pb-4 border-b border-stone-200/70 dark:border-stone-800 space-y-1">
            <div className="px-2 pb-1 text-[11px] font-medium text-stone-400 dark:text-stone-500">
              Subpages
            </div>
            {subpages.map((sp) => (
              <button
                key={sp.id}
                type="button"
                onClick={() => setActivePageId(sp.id)}
                className="w-full flex items-center gap-2.5 px-2.5 min-h-[40px] rounded-lg text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800/70 transition-colors text-left cursor-pointer"
              >
                <span className="text-base leading-none shrink-0">{sp.icon || '📄'}</span>
                <span className="underline decoration-stone-300 dark:decoration-stone-700 underline-offset-4 truncate">
                  {sp.title || 'Untitled'}
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => void createPage({ parentId: page.id })}
              className="inline-flex items-center gap-2 px-2.5 min-h-[36px] rounded-lg text-xs text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800/60 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New subpage inside</span>
            </button>
          </div>
        )}

        {/* Block Editor */}
        <BlockEditor
          pageId={page.id}
          blocks={page.blocks}
          onChange={(nextBlocks) => updatePageContent(page.id, { blocks: nextBlocks })}
          registerFocusFirst={(fn) => {
            focusFirstBlockRef.current = fn;
          }}
        />
      </div>
    </div>
  );
};

export const EmptyWorkspaceState: React.FC = () => {
  const { createPage } = useWorkspace();

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-sm text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#222] flex items-center justify-center mx-auto text-stone-500">
          <FileText className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
            No active page selected
          </h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Create a new note or choose a page from your sidebar to start writing offline or online.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void createPage()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New Page</span>
        </button>
      </div>
    </div>
  );
};
