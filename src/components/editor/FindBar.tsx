import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { CaseSensitive, ChevronDown, ChevronUp, Replace, X } from 'lucide-react';
import { toast } from '../../lib/toast';
import { getSearchState, replaceAll, replaceCurrent, setSearch, stepMatch } from './searchReplace';

interface FindBarProps {
  editor: Editor;
  showReplace: boolean;
  readOnly: boolean;
  onClose: () => void;
  onToggleReplace: () => void;
}

export const FindBar: React.FC<FindBarProps> = ({ editor, showReplace, readOnly, onClose, onToggleReplace }) => {
  const [term, setTerm] = useState(() => {
    const { from, to, empty } = editor.state.selection;
    if (empty) return getSearchState(editor.state)?.term || '';
    const text = editor.state.doc.textBetween(from, to, ' ');
    return text.length <= 100 ? text : '';
  });
  const [replacement, setReplacement] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const info = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const st = e ? getSearchState(e.state) : undefined;
      return { count: st?.matches.length ?? 0, index: st?.index ?? 0 };
    },
  });

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setSearch(editor, { term, caseSensitive, index: 0 }, false), 120);
    return () => clearTimeout(t);
  }, [editor, term, caseSensitive]);

  useEffect(
    () => () => {
      if (!editor.isDestroyed) setSearch(editor, { term: '' });
    },
    [editor]
  );

  const count = info?.count ?? 0;
  const index = info?.index ?? 0;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      editor.commands.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      stepMatch(editor, e.shiftKey ? -1 : 1);
    }
  };

  return (
    <div className="shrink-0 border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#1f1f1f] px-2 py-1.5 flex flex-wrap items-center gap-1.5">
      <div className="flex items-center gap-1 flex-1 min-w-[220px]">
        <input
          ref={inputRef}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={onKey}
          placeholder="Find in page"
          aria-label="Find in page"
          className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-sm outline-none focus:border-blue-500"
        />
        <span className="text-xs text-stone-500 tabular-nums w-16 text-center shrink-0">
          {term ? (count ? `${index + 1} of ${count}` : 'No results') : ''}
        </span>
        <IconBtn title="Match case" active={caseSensitive} onClick={() => setCaseSensitive((v) => !v)}>
          <CaseSensitive className="w-4 h-4" />
        </IconBtn>
        <IconBtn title="Previous (Shift+Enter)" onClick={() => stepMatch(editor, -1)} disabled={!count}>
          <ChevronUp className="w-4 h-4" />
        </IconBtn>
        <IconBtn title="Next (Enter)" onClick={() => stepMatch(editor, 1)} disabled={!count}>
          <ChevronDown className="w-4 h-4" />
        </IconBtn>
        {!readOnly && (
          <IconBtn title="Replace (Ctrl+H)" active={showReplace} onClick={onToggleReplace}>
            <Replace className="w-4 h-4" />
          </IconBtn>
        )}
        <IconBtn title="Close (Esc)" onClick={onClose}>
          <X className="w-4 h-4" />
        </IconBtn>
      </div>
      {showReplace && !readOnly && (
        <div className="flex items-center gap-1 basis-full sm:basis-auto flex-1 min-w-[220px]">
          <input
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                replaceCurrent(editor, replacement);
              } else if (e.key === 'Escape') onClose();
            }}
            placeholder="Replace with"
            aria-label="Replace with"
            className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-sm outline-none focus:border-blue-500"
          />
          <button
            type="button"
            disabled={!count}
            onClick={() => replaceCurrent(editor, replacement)}
            className="h-8 px-2.5 rounded-md text-xs font-medium border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-40"
          >
            Replace
          </button>
          <button
            type="button"
            disabled={!count}
            onClick={() => {
              const n = replaceAll(editor, replacement);
              if (n) toast.success(`Replaced ${n} match${n === 1 ? '' : 'es'}`);
            }}
            className="h-8 px-2.5 rounded-md text-xs font-medium bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:opacity-90 disabled:opacity-40"
          >
            Replace all
          </button>
        </div>
      )}
    </div>
  );
};

const IconBtn: React.FC<{
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ title, active, disabled, onClick, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    disabled={disabled}
    onClick={onClick}
    className={`h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-md disabled:opacity-35 ${
      active ? 'bg-stone-200 dark:bg-stone-700' : 'hover:bg-stone-100 dark:hover:bg-stone-800'
    }`}
  >
    {children}
  </button>
);
