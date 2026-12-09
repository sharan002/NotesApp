import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  FilePlus2,
  Folder,
  FolderInput,
  Menu,
  Moon,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  RefreshCw,
  Star,
  Sun,
  Trash2,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { pageToText } from '../lib/plainText';
import { type FontStyle, type PageDoc } from '../types/workspace';

interface TopBarProps {
  isCollapsedDesktop: boolean;
  onExpandDesktop: () => void;
  onOpenMobileMenu: () => void;
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function exportPageAsText(page: PageDoc) {
  const title = page.title || 'Untitled';
  const body = pageToText(page.blocks);
  const content = body ? `${title}\n\n${body}` : title;
  const slug = (page.title || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  downloadBlob(content, `${slug}.txt`, 'text/plain;charset=utf-8');
}

function exportPageAsMarkdown(page: PageDoc) {
  const lines: string[] = [`# ${page.title || 'Untitled'}`, ''];
  for (const b of page.blocks) {
    switch (b.type) {
      case 'h1':
        lines.push(`# ${b.content}`, '');
        break;
      case 'h2':
        lines.push(`## ${b.content}`, '');
        break;
      case 'h3':
        lines.push(`### ${b.content}`, '');
        break;
      case 'bullet':
        lines.push(`${'  '.repeat(b.indent)}- ${b.content}`);
        break;
      case 'numbered':
        lines.push(`${'  '.repeat(b.indent)}1. ${b.content}`);
        break;
      case 'todo':
        lines.push(`${'  '.repeat(b.indent)}- [${b.checked ? 'x' : ' '}] ${b.content}`);
        break;
      case 'quote':
        lines.push(`> ${b.content}`, '');
        break;
      case 'callout':
        lines.push(`> ${b.calloutIcon || '💡'} ${b.content}`, '');
        break;
      case 'code':
        lines.push(`\`\`\`${b.language || ''}`, b.content, '```', '');
        break;
      case 'toggle':
        lines.push(`### ${b.content}`, b.details, '');
        break;
      case 'bookmark':
        lines.push(`[${b.content || b.url || 'Bookmark'}](${b.url || ''})`, '');
        break;
      case 'image':
        lines.push(`![${b.fileName || 'Image'}](${b.content || b.fileName || ''})`, '');
        break;
      case 'audio':
        lines.push(`🔊 Audio attachment: ${b.fileName || 'Audio'}`, '');
        break;
      case 'pdf':
        lines.push(`📕 PDF attachment: ${b.fileName || 'Document.pdf'}`, '');
        break;
      case 'page':
        lines.push(`📄 Subpage: ${b.content || 'Untitled'}`, '');
        break;
      case 'table':
        if (b.tableRows && b.tableRows.length > 0) {
          const [header, ...body] = b.tableRows;
          lines.push(`| ${header.cells.join(' | ')} |`);
          lines.push(`| ${header.cells.map(() => '---').join(' | ')} |`);
          body.forEach((r) => lines.push(`| ${r.cells.join(' | ')} |`));
          lines.push('');
        }
        break;
      case 'divider':
        lines.push('---', '');
        break;
      default:
        lines.push(b.content, '');
        break;
    }
  }

  const slug = (page.title || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  downloadBlob(lines.join('\n'), `${slug}.md`, 'text/markdown;charset=utf-8');
}

export const TopBar: React.FC<TopBarProps> = ({
  isCollapsedDesktop,
  onExpandDesktop,
  onOpenMobileMenu,
}) => {
  const {
    pages,
    folders,
    activePage,
    setActivePageId,
    createPage,
    renamePage,
    movePageToFolder,
    syncStatus,
    theme,
    toggleTheme,
    updatePageAppearance,
    updatePageMeta,
    trashPage,
  } = useWorkspace();

  const [menuOpen, setMenuOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => {
      setMenuOpen(false);
      setMoveOpen(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuOpen]);

  useEffect(() => {
    if (renaming && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renaming]);

  const activeFolder = useMemo(
    () => (activePage?.folderId ? folders.find((f) => f.id === activePage.folderId) || null : null),
    [activePage, folders]
  );

  const breadcrumbs = useMemo(() => {
    if (!activePage) return [];
    const trail: PageDoc[] = [activePage];
    let curr: PageDoc | undefined = activePage;
    let guard = 0;
    while (curr?.parentId && guard < 15) {
      const parent = pages.find((p) => p.id === curr?.parentId && !p.isTrashed);
      if (!parent) break;
      trail.unshift(parent);
      curr = parent;
      guard++;
    }
    return trail;
  }, [activePage, pages]);

  const syncBadge = useMemo(() => {
    switch (syncStatus) {
      case 'synced':
        return {
          icon: <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />,
          label: 'Synced',
        };
      case 'syncing':
        return {
          icon: <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 animate-spin" />,
          label: 'Syncing',
        };
      case 'offline-pending':
        return {
          icon: <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />,
          label: 'Queued',
        };
      case 'offline-synced':
        return {
          icon: <CloudOff className="w-3.5 h-3.5 text-stone-400" />,
          label: 'Offline',
        };
      default:
        return {
          icon: <CloudOff className="w-3.5 h-3.5 text-stone-400" />,
          label: 'Local',
        };
    }
  }, [syncStatus]);

  return (
    <header className="sticky top-0 z-20 h-13 lg:h-11 px-3 lg:px-4 flex items-center justify-between gap-4 border-b border-stone-200/70 dark:border-stone-800/80 bg-white/90 dark:bg-[#191919]/90 backdrop-blur-md">
      {/* Left: Sidebar Trigger & Breadcrumbs */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open pages menu"
          className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        {isCollapsedDesktop && (
          <button
            type="button"
            onClick={onExpandDesktop}
            title="Expand sidebar"
            aria-label="Expand sidebar"
            className="hidden lg:flex w-7 h-7 items-center justify-center rounded-md text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 shrink-0 cursor-pointer"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        )}

        <nav aria-label="Breadcrumb" className="flex items-center gap-1 min-w-0 text-sm overflow-x-auto">
          {activeFolder && (
            <>
              <span className="inline-flex items-center gap-1 px-1.5 py-1 text-stone-500 dark:text-stone-400 shrink-0 truncate max-w-[120px]">
                <Folder className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="truncate">{activeFolder.name}</span>
              </span>
              <span aria-hidden="true" className="text-stone-300 dark:text-stone-600 shrink-0">
                /
              </span>
            </>
          )}

          {breadcrumbs.length === 0 ? (
            <span className="font-medium text-stone-900 dark:text-stone-100">Folio</span>
          ) : (
            breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <React.Fragment key={crumb.id}>
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-stone-300 dark:text-stone-600 shrink-0">
                      /
                    </span>
                  )}
                  {isLast && renaming ? (
                    <input
                      ref={renameInputRef}
                      type="text"
                      value={renameDraft}
                      maxLength={300}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => {
                        setRenaming(false);
                        void renamePage(crumb.id, renameDraft);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setRenaming(false);
                          void renamePage(crumb.id, renameDraft);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setRenaming(false);
                        }
                      }}
                      className="px-2 py-0.5 rounded border border-blue-500 bg-white dark:bg-[#242424] text-sm text-stone-900 dark:text-stone-100 focus:outline-none w-44"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActivePageId(crumb.id)}
                      onDoubleClick={() => {
                        if (isLast) {
                          setRenameDraft(crumb.title || '');
                          setRenaming(true);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-1.5 py-1 rounded-md truncate max-w-[140px] sm:max-w-[220px] transition-colors cursor-pointer shrink-0 ${
                        isLast
                          ? 'text-stone-900 dark:text-stone-100 font-medium'
                          : 'text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800'
                      }`}
                    >
                      <span className="text-sm leading-none shrink-0">{crumb.icon || '📄'}</span>
                      <span className="truncate">{crumb.title || 'Untitled'}</span>
                    </button>
                  )}
                </React.Fragment>
              );
            })
          )}
        </nav>
      </div>

      {/* Right: Real Sync State, Theme, Favorite & Page Options */}
      <div className="flex items-center gap-1.5 shrink-0 relative">
        <div
          className="hidden sm:flex items-center gap-1.5 px-2 py-1 text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap shrink-0"
          title="Firebase sync status"
        >
          {syncBadge.icon}
          <span>{syncBadge.label}</span>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle color theme"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="min-w-[40px] min-h-[40px] lg:min-w-[30px] lg:min-h-[30px] flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {activePage && (
          <>
            <button
              type="button"
              aria-label={activePage.isFavorite ? 'Remove favorite' : 'Favorite page'}
              onClick={() =>
                void updatePageMeta(activePage.id, { isFavorite: !activePage.isFavorite })
              }
              className="min-w-[40px] min-h-[40px] lg:min-w-[30px] lg:min-h-[30px] flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
            >
              <Star
                className={`w-4 h-4 ${
                  activePage.isFavorite ? 'fill-amber-400 text-amber-400' : ''
                }`}
              />
            </button>

            <button
              type="button"
              aria-label="Page style and actions"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((v) => !v);
              }}
              className="min-w-[40px] min-h-[40px] lg:min-w-[30px] lg:min-h-[30px] flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-11 z-50 w-64 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#242424] shadow-xl p-2 text-xs space-y-2"
              >
                <div>
                  <div className="px-2 py-1 text-[11px] font-medium text-stone-400">
                    Typography
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['sans', 'serif', 'mono'] as FontStyle[]).map((style) => (
                      <button
                        key={style}
                        type="button"
                        onClick={() =>
                          void updatePageAppearance(activePage.id, { fontStyle: style })
                        }
                        className={`py-2 rounded-lg text-center capitalize transition-colors cursor-pointer ${
                          activePage.fontStyle === style
                            ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900 font-medium'
                            : 'hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200'
                        }`}
                      >
                        <span
                          className={
                            style === 'serif'
                              ? 'font-doc-serif'
                              : style === 'mono'
                              ? 'font-doc-mono'
                              : 'font-doc-sans'
                          }
                        >
                          {style}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-stone-100 dark:border-stone-800 pt-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRenameDraft(activePage.title || '');
                      setRenaming(true);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Rename page</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void createPage({ parentId: activePage.id });
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>Add page inside</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMoveOpen((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <FolderInput className="w-3.5 h-3.5" />
                      <span>Move to folder</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-stone-400" />
                  </button>

                  {moveOpen && (
                    <div className="mx-1 my-1 rounded-lg border border-stone-200/80 dark:border-stone-700 bg-stone-50 dark:bg-[#1c1c1c] p-1 space-y-0.5 max-h-36 overflow-y-auto">
                      <button
                        type="button"
                        onClick={() => {
                          void movePageToFolder(activePage.id, '');
                          setMoveOpen(false);
                          setMenuOpen(false);
                        }}
                        className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-stone-200/70 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                      >
                        <span className="truncate">Private (No folder)</span>
                        {!(activePage.folderId || '') && <Check className="w-3 h-3 text-blue-500" />}
                      </button>
                      {folders.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            void movePageToFolder(activePage.id, f.id);
                            setMoveOpen(false);
                            setMenuOpen(false);
                          }}
                          className="w-full flex items-center justify-between gap-1 px-2 py-1.5 rounded hover:bg-stone-200/70 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                        >
                          <span className="truncate">
                            {f.icon} {f.name}
                          </span>
                          {activePage.folderId === f.id && (
                            <Check className="w-3 h-3 text-blue-500 shrink-0" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      void updatePageAppearance(activePage.id, {
                        fullWidth: !activePage.fullWidth,
                      });
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 cursor-pointer"
                  >
                    <span>Full width</span>
                    <span className="text-[11px] text-stone-400">
                      {activePage.fullWidth ? 'On' : 'Off'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      exportPageAsMarkdown(activePage);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export as Markdown (.md)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      exportPageAsText(activePage);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export as Plain Text (.txt)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void trashPage(activePage.id);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Move to Trash</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </header>
  );
};
