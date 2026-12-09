import React from 'react';
import { Plus, X } from 'lucide-react';
import { type PageDoc } from '../types/workspace';

interface TabBarProps {
  openTabs: PageDoc[];
  activePageId: string | null;
  onSelectTab: (pageId: string) => void;
  onCloseTab: (pageId: string) => void;
  onNewTab: () => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  openTabs,
  activePageId,
  onSelectTab,
  onCloseTab,
  onNewTab,
}) => {
  if (openTabs.length === 0) return null;

  return (
    <div
      role="tablist"
      aria-label="Open notes"
      className="flex items-center gap-0.5 px-2 pt-1.5 bg-stone-100/80 dark:bg-[#141414] border-b border-stone-200/80 dark:border-stone-800 overflow-x-auto no-scrollbar select-none shrink-0"
    >
      {openTabs.map((tab) => {
        const isActive = tab.id === activePageId;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelectTab(tab.id)}
            onMouseDown={(e) => {
              // Middle-click closes tab
              if (e.button === 1) {
                e.preventDefault();
                onCloseTab(tab.id);
              }
            }}
            className={`group flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 max-w-[190px] min-w-[100px] rounded-t-lg text-xs cursor-pointer transition-colors shrink-0 border border-b-0 ${
              isActive
                ? 'bg-white dark:bg-[#191919] text-stone-900 dark:text-stone-100 border-stone-200/80 dark:border-stone-800 font-medium'
                : 'bg-transparent text-stone-500 dark:text-stone-400 border-transparent hover:bg-stone-200/60 dark:hover:bg-stone-800/60 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <span className="shrink-0 text-[13px] leading-none">{tab.icon || '📄'}</span>
            <span className="truncate flex-1">{tab.title || 'Untitled'}</span>
            <button
              type="button"
              aria-label={`Close ${tab.title || 'Untitled'}`}
              onClick={(e) => {
                e.stopPropagation();
                onCloseTab(tab.id);
              }}
              className={`p-0.5 rounded hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 transition-opacity ${
                isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        );
      })}

      <button
        type="button"
        onClick={onNewTab}
        title="New note tab"
        aria-label="New note tab"
        className="p-1.5 ml-0.5 mb-0.5 rounded-md text-stone-500 dark:text-stone-400 hover:bg-stone-200/70 dark:hover:bg-stone-800 hover:text-stone-800 dark:hover:text-stone-200 transition-colors shrink-0 cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
