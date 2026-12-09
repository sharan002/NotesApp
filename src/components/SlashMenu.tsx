import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  CheckSquare,
  ChevronRight,
  Code2,
  FilePlus2,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  List,
  ListOrdered,
  ListTree,
  MessageSquareQuote,
  Minus,
  Music,
  Pilcrow,
  Quote,
  Table2,
} from 'lucide-react';
import { type BlockType } from '../types/workspace';

export interface SlashCommandOption {
  type: BlockType;
  category: 'Basic blocks' | 'Media & Files' | 'Database & Advanced';
  label: string;
  description: string;
  keywords: string[];
  icon: React.ReactNode;
}

export const SLASH_OPTIONS: SlashCommandOption[] = [
  {
    type: 'paragraph',
    category: 'Basic blocks',
    label: 'Text',
    description: 'Plain paragraph writing',
    keywords: ['text', 'paragraph', 'p', 'plain'],
    icon: <Pilcrow className="w-4 h-4" />,
  },
  {
    type: 'page',
    category: 'Basic blocks',
    label: 'Page',
    description: 'Embed a subpage inside this page',
    keywords: ['page', 'subpage', 'nested', 'child', 'new'],
    icon: <FilePlus2 className="w-4 h-4" />,
  },
  {
    type: 'h1',
    category: 'Basic blocks',
    label: 'Heading 1',
    description: 'Large section heading',
    keywords: ['h1', 'heading', 'title', 'large'],
    icon: <Heading1 className="w-4 h-4" />,
  },
  {
    type: 'h2',
    category: 'Basic blocks',
    label: 'Heading 2',
    description: 'Medium section heading',
    keywords: ['h2', 'heading', 'subtitle', 'medium'],
    icon: <Heading2 className="w-4 h-4" />,
  },
  {
    type: 'h3',
    category: 'Basic blocks',
    label: 'Heading 3',
    description: 'Small section heading',
    keywords: ['h3', 'heading', 'small'],
    icon: <Heading3 className="w-4 h-4" />,
  },
  {
    type: 'todo',
    category: 'Basic blocks',
    label: 'To-do list',
    description: 'Track tasks with a checkbox',
    keywords: ['todo', 'task', 'checkbox', 'check'],
    icon: <CheckSquare className="w-4 h-4" />,
  },
  {
    type: 'bullet',
    category: 'Basic blocks',
    label: 'Bulleted list',
    description: 'Create a simple bulleted list',
    keywords: ['bullet', 'list', 'ul', 'unordered'],
    icon: <List className="w-4 h-4" />,
  },
  {
    type: 'numbered',
    category: 'Basic blocks',
    label: 'Numbered list',
    description: 'Create an ordered list',
    keywords: ['number', 'numbered', 'ol', 'ordered'],
    icon: <ListOrdered className="w-4 h-4" />,
  },
  {
    type: 'toggle',
    category: 'Basic blocks',
    label: 'Toggle list',
    description: 'Collapsible details inside a note',
    keywords: ['toggle', 'collapse', 'accordion', 'details'],
    icon: <ChevronRight className="w-4 h-4" />,
  },
  {
    type: 'callout',
    category: 'Basic blocks',
    label: 'Callout',
    description: 'Stand out an important takeaway',
    keywords: ['callout', 'note', 'info', 'highlight', 'tip'],
    icon: <MessageSquareQuote className="w-4 h-4" />,
  },
  {
    type: 'quote',
    category: 'Basic blocks',
    label: 'Quote',
    description: 'Capture a citation or excerpt',
    keywords: ['quote', 'blockquote', 'citation'],
    icon: <Quote className="w-4 h-4" />,
  },
  {
    type: 'divider',
    category: 'Basic blocks',
    label: 'Divider',
    description: 'Visually separate sections',
    keywords: ['divider', 'hr', 'line', 'separator'],
    icon: <Minus className="w-4 h-4" />,
  },
  {
    type: 'image',
    category: 'Media & Files',
    label: 'Image',
    description: 'Upload or paste an image (offline & cloud)',
    keywords: ['image', 'img', 'photo', 'picture', 'png', 'jpg'],
    icon: <ImageIcon className="w-4 h-4" />,
  },
  {
    type: 'audio',
    category: 'Media & Files',
    label: 'Audio',
    description: 'Attach audio or record a voice note',
    keywords: ['audio', 'voice', 'record', 'sound', 'mp3', 'mic'],
    icon: <Music className="w-4 h-4" />,
  },
  {
    type: 'pdf',
    category: 'Media & Files',
    label: 'PDF',
    description: 'Attach and preview a PDF document',
    keywords: ['pdf', 'file', 'document', 'attachment'],
    icon: <FileText className="w-4 h-4" />,
  },
  {
    type: 'bookmark',
    category: 'Media & Files',
    label: 'Web Bookmark',
    description: 'Save a link as a visual card',
    keywords: ['bookmark', 'link', 'url', 'web'],
    icon: <Bookmark className="w-4 h-4" />,
  },
  {
    type: 'table',
    category: 'Database & Advanced',
    label: 'Table',
    description: 'Add a structured editable table',
    keywords: ['table', 'grid', 'spreadsheet', 'columns', 'rows'],
    icon: <Table2 className="w-4 h-4" />,
  },
  {
    type: 'code',
    category: 'Database & Advanced',
    label: 'Code',
    description: 'Capture a formatted code snippet',
    keywords: ['code', 'snippet', 'pre', 'script'],
    icon: <Code2 className="w-4 h-4" />,
  },
  {
    type: 'toc',
    category: 'Database & Advanced',
    label: 'Table of Contents',
    description: 'Auto-generated outline of page headings',
    keywords: ['toc', 'contents', 'outline', 'headings'],
    icon: <ListTree className="w-4 h-4" />,
  },
];

export function filterSlashOptions(query: string): SlashCommandOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_OPTIONS;
  const compact = q.replace(/[\s-]+/g, '');
  return SLASH_OPTIONS.filter((opt) => {
    const label = opt.label.toLowerCase();
    return (
      label.includes(q) ||
      label.replace(/[\s-]+/g, '').includes(compact) ||
      opt.description.toLowerCase().includes(q) ||
      opt.keywords.some((k) => k.includes(q) || k.replace(/[\s-]+/g, '').includes(compact))
    );
  });
}

interface SlashMenuProps {
  query: string;
  onSelect: (type: BlockType) => void;
  onClose: () => void;
}

export const SlashMenu: React.FC<SlashMenuProps> = ({ query, onSelect, onClose }) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const filtered = useMemo(() => filterSlashOptions(query), [query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [filtered.length, query]);

  useEffect(() => {
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (filtered.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filtered.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const choice = filtered[selectedIndex];
        if (choice) onSelect(choice.type);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [filtered, selectedIndex, onSelect, onClose]);

  const categories = ['Basic blocks', 'Media & Files', 'Database & Advanced'] as const;

  return (
    <div
      role="listbox"
      aria-label="Insert block type"
      onMouseDown={(e) => e.preventDefault()}
      className="absolute left-0 top-full mt-1.5 z-40 w-80 max-w-[calc(100vw-2rem)] max-h-96 overflow-y-auto rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#242424] shadow-xl p-1.5"
    >
      {filtered.length === 0 ? (
        <div className="px-3 py-5 text-xs text-stone-500 text-center">No matching blocks</div>
      ) : (
        categories.map((cat) => {
          const items = filtered.filter((o) => o.category === cat);
          if (items.length === 0) return null;
          return (
            <div key={cat} className="mb-1.5 last:mb-0">
              <div className="px-2.5 py-1 text-[11px] font-medium text-stone-400 dark:text-stone-500">
                {cat}
              </div>
              {items.map((opt) => {
                const flatIdx = filtered.indexOf(opt);
                const active = flatIdx === selectedIndex;
                return (
                  <button
                    key={opt.type}
                    ref={(el) => {
                      itemRefs.current[flatIdx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setSelectedIndex(flatIdx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelect(opt.type);
                    }}
                    className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-stone-100 dark:bg-stone-800 text-stone-900 dark:text-stone-100'
                        : 'text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800/60'
                    }`}
                  >
                    <span className="w-8 h-8 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191919] flex items-center justify-center shrink-0 text-stone-600 dark:text-stone-300">
                      {opt.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium truncate">{opt.label}</span>
                      <span className="block text-xs text-stone-400 dark:text-stone-500 truncate">
                        {opt.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })
      )}
    </div>
  );
};
