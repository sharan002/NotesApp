import React from 'react';
import { FilePlus2, FolderOpen, LayoutTemplate, Search } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

interface MobileBottomBarProps {
  onOpenPages: () => void;
  onOpenSearch: () => void;
  onOpenTemplates: () => void;
}

export const MobileBottomBar: React.FC<MobileBottomBarProps> = ({
  onOpenPages,
  onOpenSearch,
  onOpenTemplates,
}) => {
  const { createPage } = useWorkspace();

  return (
    <nav
      aria-label="Mobile workspace tabs"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-[#1e1e1e]/95 backdrop-blur-md pb-safe"
    >
      <div className="grid grid-cols-4 h-16 items-center">
        <button
          type="button"
          onClick={onOpenPages}
          className="min-h-[44px] flex flex-col items-center justify-center gap-1 text-stone-600 dark:text-stone-300 active:scale-95 transition-transform"
        >
          <FolderOpen className="w-5 h-5" />
          <span className="text-[11px] font-medium tracking-tight">Pages</span>
        </button>

        <button
          type="button"
          onClick={onOpenSearch}
          className="min-h-[44px] flex flex-col items-center justify-center gap-1 text-stone-600 dark:text-stone-300 active:scale-95 transition-transform"
        >
          <Search className="w-5 h-5" />
          <span className="text-[11px] font-medium tracking-tight">Search</span>
        </button>

        <button
          type="button"
          onClick={() => void createPage()}
          className="min-h-[44px] flex flex-col items-center justify-center gap-1 text-stone-900 dark:text-stone-100 active:scale-95 transition-transform"
        >
          <FilePlus2 className="w-5 h-5" />
          <span className="text-[11px] font-semibold tracking-tight">New Note</span>
        </button>

        <button
          type="button"
          onClick={onOpenTemplates}
          className="min-h-[44px] flex flex-col items-center justify-center gap-1 text-stone-600 dark:text-stone-300 active:scale-95 transition-transform"
        >
          <LayoutTemplate className="w-5 h-5" />
          <span className="text-[11px] font-medium tracking-tight">Templates</span>
        </button>
      </div>
    </nav>
  );
};
