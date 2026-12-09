import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, FilePlus2, Search } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { getPageText } from '../lib/docStore';
import { getFolderPathLabel } from '../lib/folderTree';
import { makeSnippet } from '../lib/htmlText';
import { SECRET_FOLDER_ID } from '../lib/secretFolder';
import type { PageDoc } from '../types/workspace';
import { isTopDialog } from './Dialog';

interface Result {
  page: PageDoc;
  snippet: string;
  score: number;
}

function highlight(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-yellow-200 dark:bg-yellow-700/60 rounded-sm">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export const SearchModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { pages, folders, setActivePageId, createPage } = useWorkspace();
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const [selected, setSelected] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo<Result[]>(() => {
    const live = pages.filter((p) => !p.isTrashed);
    const q = deferred.trim().toLowerCase();
    if (!q) {
      return [...live]
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
        .slice(0, 12)
        .map((page) => ({ page, snippet: '', score: 0 }));
    }
    const terms = q.split(/\s+/).filter(Boolean);
    const out: Result[] = [];
    for (const page of live) {
      const title = (page.title || 'Untitled').toLowerCase();
      const text = getPageText(page.blocks);
      const lower = text.toLowerCase();
      let score = 0;
      if (title === q) score += 100;
      else if (title.startsWith(q)) score += 60;
      else if (title.includes(q)) score += 40;
      if (lower.includes(q)) score += 20;
      if (score === 0 && terms.length > 1 && terms.every((t) => title.includes(t) || lower.includes(t))) score += 10;
      if (score === 0) continue;
      score += Math.min(5, (page.updatedAtMs || 0) / 1e13);
      const firstTerm = lower.includes(q) ? q : terms.find((t) => lower.includes(t)) || '';
      out.push({ page, score, snippet: firstTerm ? makeSnippet(text, firstTerm, 50) : '' });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, 60);
  }, [pages, deferred]);

  useEffect(() => setSelected(0), [deferred]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const showCreate = query.trim().length > 0;
  const total = results.length + (showCreate ? 1 : 0);

  const choose = (index: number) => {
    if (index < results.length) {
      setActivePageId(results[index].page.id);
      onClose();
    } else if (showCreate) {
      createPage({ title: query.trim() });
      onClose();
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isTopDialog(boxRef.current)) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-black/40 sm:p-4 sm:pt-[12vh]" onMouseDown={onClose}>
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl h-[100dvh] sm:h-auto sm:max-h-[70vh] flex flex-col sm:rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#242424] shadow-2xl overflow-hidden pt-[env(safe-area-inset-top)] sm:pt-0"
      >
        <div className="flex items-center gap-2 px-4 border-b border-stone-100 dark:border-stone-800">
          <Search className="w-4 h-4 text-stone-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (total) setSelected((i) => (i + 1) % total);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (total) setSelected((i) => (i - 1 + total) % total);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                choose(selected);
              }
            }}
            placeholder="Search titles and text…"
            aria-label="Search notes"
            className="flex-1 h-14 bg-transparent outline-none text-base"
          />
          <button type="button" onClick={onClose} className="sm:hidden text-sm text-stone-500 px-2 py-1">
            Cancel
          </button>
        </div>
        <div ref={listRef} className="flex-1 overflow-y-auto py-1">
          {!deferred.trim() && results.length > 0 && (
            <div className="px-4 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-stone-400">Recent</div>
          )}
          {results.map((r, i) => {
            const folderLabel =
              r.page.folderId === SECRET_FOLDER_ID ? 'Secret' : r.page.folderId ? getFolderPathLabel(folders, r.page.folderId) : '';
            return (
              <button
                key={r.page.id}
                type="button"
                data-index={i}
                onMouseEnter={() => setSelected(i)}
                onClick={() => choose(i)}
                className={`w-full flex items-start gap-3 px-4 py-2 text-left ${i === selected ? 'bg-stone-100 dark:bg-stone-800' : ''}`}
              >
                <span className="text-lg leading-6 shrink-0">{r.page.icon || '📄'}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium truncate">{highlight(r.page.title || 'Untitled', deferred)}</span>
                  {r.snippet && <span className="block text-xs text-stone-500 line-clamp-2">{highlight(r.snippet, deferred.trim())}</span>}
                  {folderLabel && <span className="block text-[11px] text-stone-400 truncate">{folderLabel}</span>}
                </span>
                {i === selected && <CornerDownLeft className="w-3.5 h-3.5 text-stone-400 mt-1 hidden sm:block" />}
              </button>
            );
          })}
          {deferred.trim() && results.length === 0 && <div className="px-4 py-3 text-sm text-stone-500">No pages match “{deferred.trim()}”.</div>}
          {showCreate && (
            <button
              type="button"
              data-index={results.length}
              onMouseEnter={() => setSelected(results.length)}
              onClick={() => choose(results.length)}
              className={`w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm border-t border-stone-100 dark:border-stone-800 ${
                selected === results.length ? 'bg-stone-100 dark:bg-stone-800' : ''
              }`}
            >
              <FilePlus2 className="w-4 h-4 text-stone-500" /> Create page “{query.trim()}”
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
