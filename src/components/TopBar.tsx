import React, { useMemo, useState } from 'react';
import {
  BellRing,
  ChevronRight,
  ClipboardCopy,
  Copy,
  Download,
  FileText,
  FolderInput,
  History,
  Lock,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  MoreHorizontal,
  PanelLeftOpen,
  Printer,
  Star,
  Sun,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { copyPage, exportPage, printPage, type ExportFormat } from '../lib/exporters';
import { getFolderAncestors, getPageAncestors } from '../lib/folderTree';
import { setPrefs, toggleInList, usePrefs } from '../lib/prefs';
import { SECRET_FOLDER_ID } from '../lib/secretFolder';
import { describeError, toast } from '../lib/toast';
import type { FontStyle, PageDoc } from '../types/workspace';
import { Popover } from './editor/Toolbar';
import { MoveDialog } from './MoveDialog';
import { PageReminderDialog } from './Reminders';
import { VersionHistoryModal } from './VersionHistoryModal';

interface TopBarProps {
  isCollapsedDesktop: boolean;
  onExpandDesktop: () => void;
  onOpenMobileMenu: () => void;
  saveNow: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ isCollapsedDesktop, onExpandDesktop, onOpenMobileMenu, saveNow }) => {
  const {
    user,
    activePage,
    pages,
    folders,
    syncStatus,
    isOnline,
    saveError,
    resolvedTheme,
    toggleTheme,
    setActivePageId,
    updatePageMeta,
    updatePageAppearance,
    duplicatePage,
    trashPage,
    restorePage,
  } = useWorkspace();
  const prefs = usePrefs();
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<null | 'move' | 'history' | 'reminder'>(null);

  const crumbs = useMemo(() => {
    if (!activePage) return [];
    const list: { key: string; label: string; onClick?: () => void }[] = [];
    const folderId = activePage.folderId || '';
    if (folderId === SECRET_FOLDER_ID) list.push({ key: 'secret', label: '🔒 Secret' });
    else if (folderId && folders.some((f) => f.id === folderId)) {
      for (const f of [...getFolderAncestors(folders, folderId), folders.find((x) => x.id === folderId)!]) {
        list.push({ key: f.id, label: f.name });
      }
    }
    for (const p of getPageAncestors(pages, activePage.id)) {
      list.push({ key: p.id, label: `${p.icon || ''} ${p.title || 'Untitled'}`.trim(), onClick: () => setActivePageId(p.id) });
    }
    return list;
  }, [activePage, pages, folders, setActivePageId]);

  const status = !user
    ? { text: 'On this device', tone: 'text-stone-400' }
    : saveError
    ? { text: 'Not saved to cloud', tone: 'text-red-500' }
    : !isOnline
    ? { text: 'Offline · saved on device', tone: 'text-amber-600' }
    : syncStatus === 'syncing'
    ? { text: 'Saving…', tone: 'text-stone-400' }
    : syncStatus === 'error'
    ? { text: 'Retrying…', tone: 'text-amber-600' }
    : { text: 'Saved', tone: 'text-stone-400' };

  const page = activePage;
  const readOnly = page ? prefs.readOnlyPages.includes(page.id) : false;
  const uid = user?.uid ?? null;
  const closeMenu = () => setMenuAnchor(null);

  const doExport = (p: PageDoc, format: ExportFormat) => {
    closeMenu();
    saveNow();
    exportPage(p, format, uid).catch((e) => toast.error(describeError(e)));
  };
  const doCopy = (p: PageDoc, mode: 'markdown' | 'plain' | 'rich') => {
    closeMenu();
    saveNow();
    copyPage(p, mode, uid)
      .then(() => toast.success('Copied to clipboard'))
      .catch((e) => toast.error(describeError(e)));
  };

  return (
    <header className="h-12 shrink-0 flex items-center gap-1 px-2 sm:px-3 border-b border-stone-200/80 dark:border-stone-800 bg-white dark:bg-[#191919] pt-[env(safe-area-inset-top)] box-content">
      <button type="button" onClick={onOpenMobileMenu} aria-label="Open sidebar" className="lg:hidden p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800">
        <Menu className="w-5 h-5" />
      </button>
      {isCollapsedDesktop && (
        <button type="button" onClick={onExpandDesktop} aria-label="Show sidebar" title="Show sidebar (Ctrl+\)" className="hidden lg:inline-flex p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800">
          <PanelLeftOpen className="w-4 h-4" />
        </button>
      )}

      <nav aria-label="Breadcrumb" className="flex-1 min-w-0 flex items-center gap-1 text-sm overflow-hidden">
        {crumbs.map((c) => (
          <React.Fragment key={c.key}>
            {c.onClick ? (
              <button type="button" onClick={c.onClick} className="hidden sm:inline truncate max-w-[10rem] text-stone-500 hover:text-stone-900 dark:hover:text-stone-100">
                {c.label}
              </button>
            ) : (
              <span className="hidden sm:inline truncate max-w-[10rem] text-stone-500">{c.label}</span>
            )}
            <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-stone-300 shrink-0" />
          </React.Fragment>
        ))}
        {page && (
          <span className="truncate font-medium">
            {page.icon} {page.title || 'Untitled'}
          </span>
        )}
        {page?.isTrashed && <span className="ml-1 text-[11px] px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/50 text-red-700 dark:text-red-300 shrink-0">In Trash</span>}
      </nav>

      <span className={`hidden sm:inline text-xs whitespace-nowrap ${status.tone}`} title={saveError || undefined}>
        {status.text}
      </span>

      {page && (
        <button
          type="button"
          aria-label={page.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          title={page.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          onClick={() => updatePageMeta(page.id, { isFavorite: !page.isFavorite })}
          className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800"
        >
          <Star className={`w-4 h-4 ${page.isFavorite ? 'fill-amber-400 text-amber-400' : ''}`} />
        </button>
      )}
      <button
        type="button"
        onClick={toggleTheme}
        aria-label="Toggle dark mode"
        title="Toggle dark mode"
        className="hidden sm:inline-flex p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800"
      >
        {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>
      {page && (
        <button
          type="button"
          aria-label="Page options"
          onClick={(e) => setMenuAnchor(menuAnchor ? null : e.currentTarget)}
          className="p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800"
        >
          <MoreHorizontal className="w-5 h-5" />
        </button>
      )}

      {menuAnchor && page && (
        <Popover anchor={menuAnchor} onClose={closeMenu} width={260}>
          <div className="max-h-[70vh] overflow-y-auto">
            <Group label="Style">
              <div className="flex gap-1 px-1 pb-1">
                {(['sans', 'serif', 'mono'] as FontStyle[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => updatePageAppearance(page.id, { fontStyle: f })}
                    className={`flex-1 py-1.5 rounded-lg border text-sm ${f === 'serif' ? 'font-doc-serif' : f === 'mono' ? 'font-doc-mono' : 'font-doc-sans'} ${
                      page.fontStyle === f ? 'border-blue-500' : 'border-stone-200 dark:border-stone-700'
                    }`}
                  >
                    Ag
                    <span className="block text-[10px] text-stone-500 capitalize">{f === 'sans' ? 'Default' : f}</span>
                  </button>
                ))}
              </div>
              <Item
                icon={page.fullWidth ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                onClick={() => updatePageAppearance(page.id, { fullWidth: !page.fullWidth })}
              >
                {page.fullWidth ? 'Normal width' : 'Full width'}
              </Item>
              <Item
                icon={<Type className="w-4 h-4" />}
                onClick={() => setPrefs((p) => ({ textScale: p.textScale >= 150 ? 80 : p.textScale + 10 }))}
              >
                Text size: {prefs.textScale}%
              </Item>
              <Item
                icon={readOnly ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                onClick={() => {
                  saveNow();
                  setPrefs((p) => ({ readOnlyPages: toggleInList(p.readOnlyPages, page.id) }));
                  closeMenu();
                }}
              >
                {readOnly ? 'Unlock editing' : 'Lock page (read-only)'}
              </Item>
            </Group>
            <Group label="Page">
              <Item icon={<BellRing className="w-4 h-4" />} onClick={() => { closeMenu(); setDialog('reminder'); }}>
                Reminders…
              </Item>
              <Item icon={<History className="w-4 h-4" />} onClick={() => { closeMenu(); saveNow(); setDialog('history'); }}>
                Version history…
              </Item>
              <Item icon={<FolderInput className="w-4 h-4" />} onClick={() => { closeMenu(); setDialog('move'); }}>
                Move to…
              </Item>
              <Item icon={<Copy className="w-4 h-4" />} onClick={() => { closeMenu(); saveNow(); duplicatePage(page.id); }}>
                Duplicate
              </Item>
            </Group>
            <Group label="Copy">
              <Item icon={<ClipboardCopy className="w-4 h-4" />} onClick={() => doCopy(page, 'rich')}>
                Copy page (formatted)
              </Item>
              <Item icon={<ClipboardCopy className="w-4 h-4" />} onClick={() => doCopy(page, 'plain')}>
                Copy as plain text
              </Item>
              <Item icon={<ClipboardCopy className="w-4 h-4" />} onClick={() => doCopy(page, 'markdown')}>
                Copy as Markdown
              </Item>
            </Group>
            <Group label="Export">
              <Item icon={<Printer className="w-4 h-4" />} onClick={() => { closeMenu(); saveNow(); void printPage(page, uid); }}>
                Print / Save as PDF
              </Item>
              <Item icon={<FileText className="w-4 h-4" />} onClick={() => doExport(page, 'doc')}>
                Word document (.doc)
              </Item>
              <Item icon={<Download className="w-4 h-4" />} onClick={() => doExport(page, 'md')}>
                Markdown (.md)
              </Item>
              <Item icon={<Download className="w-4 h-4" />} onClick={() => doExport(page, 'html')}>
                Web page (.html)
              </Item>
              <Item icon={<Download className="w-4 h-4" />} onClick={() => doExport(page, 'txt')}>
                Plain text (.txt)
              </Item>
            </Group>
            <div className="my-1 h-px bg-stone-100 dark:bg-stone-800" />
            {page.isTrashed ? (
              <Item icon={<Trash2 className="w-4 h-4" />} onClick={() => { closeMenu(); restorePage(page.id); }}>
                Restore from Trash
              </Item>
            ) : (
              <Item danger icon={<Trash2 className="w-4 h-4" />} onClick={() => { closeMenu(); saveNow(); trashPage(page.id); }}>
                Move to Trash
              </Item>
            )}
            <div className="px-2 pt-2 pb-1 text-[11px] text-stone-400">
              Created {new Date(page.createdAtMs || Date.now()).toLocaleString()}
            </div>
          </div>
        </Popover>
      )}

      {dialog === 'move' && page && <MoveDialog subject={{ kind: 'page', id: page.id }} onClose={() => setDialog(null)} />}
      {dialog === 'history' && page && <VersionHistoryModal page={page} beforeRestore={saveNow} onClose={() => setDialog(null)} />}
      {dialog === 'reminder' && page && <PageReminderDialog page={page} onClose={() => setDialog(null)} />}
    </header>
  );
};

const Group: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="py-1">
    <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">{label}</div>
    {children}
  </div>
);

const Item: React.FC<{ icon: React.ReactNode; onClick: () => void; children: React.ReactNode; danger?: boolean }> = ({ icon, onClick, children, danger }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-sm text-left ${
      danger ? 'text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40' : 'hover:bg-stone-100 dark:hover:bg-stone-800'
    }`}
  >
    <span className="text-stone-500">{icon}</span>
    {children}
  </button>
);
