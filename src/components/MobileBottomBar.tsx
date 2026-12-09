import React from 'react';
import { CalendarDays, FilePlus2, FolderOpen, Search } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

interface MobileBottomBarProps {
  hidden: boolean;
  onOpenPages: () => void;
  onOpenSearch: () => void;
}

/** Phone navigation. Hidden while typing so the keyboard has room. */
export const MobileBottomBar: React.FC<MobileBottomBarProps> = ({ hidden, onOpenPages, onOpenSearch }) => {
  const { createPage, openTodayJournal } = useWorkspace();
  if (hidden) return null;
  const btn = 'min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-stone-600 dark:text-stone-300 active:scale-95 transition-transform';
  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden shrink-0 border-t border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-[#1e1e1e]/95 backdrop-blur-md pb-safe"
    >
      <div className="grid grid-cols-4 h-14 items-center">
        <button type="button" onClick={onOpenPages} className={btn}>
          <FolderOpen className="w-5 h-5" />
          <span className="text-[11px] font-medium">Pages</span>
        </button>
        <button type="button" onClick={onOpenSearch} className={btn}>
          <Search className="w-5 h-5" />
          <span className="text-[11px] font-medium">Search</span>
        </button>
        <button type="button" onClick={openTodayJournal} className={btn}>
          <CalendarDays className="w-5 h-5" />
          <span className="text-[11px] font-medium">Today</span>
        </button>
        <button type="button" onClick={() => createPage()} className={`${btn} text-stone-900 dark:text-stone-100`}>
          <FilePlus2 className="w-5 h-5" />
          <span className="text-[11px] font-semibold">New</span>
        </button>
      </div>
    </nav>
  );
};
