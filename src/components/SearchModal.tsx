import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FilePlus2, Moon, Search, Sun, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({ isOpen, onClose }) => {
  const { pages, setActivePageId, createPage, theme, toggleTheme } = useWorkspace();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const results = useMemo(() => {
    const active = pages.filter((p) => !p.isTrashed);
    const q = query.trim().toLowerCase();
    if (!q) {
      return [...active]
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
        .slice(0, 12)
        .map((p) => ({
          page: p,
          snippet: p.blocks.find((b) => b.content.trim())?.content || '',
        }));
    }

    return active
      .map((p) => {
        const titleMatch = (p.title || 'Untitled').toLowerCase().includes(q);
        const matchedBlock = p.blocks.find((b) => b.content.toLowerCase().includes(q));
        if (!titleMatch && !matchedBlock) return null;
        return {
          page: p,
          snippet: matchedBlock?.content || p.blocks.find((b) => b.content.trim())?.content || '',
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, 15);
  }, [pages, query]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' && results.length > 0) {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % results.length);
      } else if (e.key === 'ArrowUp' && results.length > 0) {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + results.length) % results.length);
      } else if (e.key === 'Enter' && results[selectedIndex]) {
        e.preventDefault();
        setActivePageId(results[selectedIndex].page.id);
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, results, selectedIndex, setActivePageId, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-14 sm:pt-24 bg-black/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick search"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#222222] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-stone-200/80 dark:border-stone-800">
          <Search className="w-4 h-4 text-stone-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search pages and notes..."
            className="flex-1 bg-transparent text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {results.length === 0 ? (
            <div className="py-10 text-center text-sm text-stone-500">
              No matching notes found
            </div>
          ) : (
            results.map(({ page, snippet }, idx) => (
              <button
                key={page.id}
                type="button"
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => {
                  setActivePageId(page.id);
                  onClose();
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                  idx === selectedIndex
                    ? 'bg-stone-100 dark:bg-stone-800'
                    : 'hover:bg-stone-50 dark:hover:bg-stone-800/50'
                }`}
              >
                <span className="text-lg leading-none shrink-0">{page.icon || '📄'}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-stone-900 dark:text-stone-100 truncate">
                    {page.title || 'Untitled'}
                  </div>
                  {snippet && (
                    <div className="text-xs text-stone-400 dark:text-stone-500 truncate mt-0.5">
                      {snippet}
                    </div>
                  )}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-stone-200/80 dark:border-stone-800 bg-stone-50/70 dark:bg-[#1c1c1c] text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void createPage();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-stone-200/70 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>New page</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-stone-200/70 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
          </div>
          <span className="hidden sm:inline text-stone-400">↑↓ Navigate · ↵ Open</span>
        </div>
      </div>
    </div>
  );
};
