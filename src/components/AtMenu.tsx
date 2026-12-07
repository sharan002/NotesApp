import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CalendarDays, CalendarPlus, CalendarRange, Clock } from 'lucide-react';

export type AtInsertion = string;

interface AtMenuProps {
  query: string;
  onSelect: (text: AtInsertion) => void;
  onClose: () => void;
}

const fmtDate = (d: Date) =>
  d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const fmtTime = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

interface AtOption {
  id: string;
  label: string;
  preview: string;
  keywords: string[];
  icon: React.ReactNode;
  text?: string; // undefined => opens the date picker
}

const buildOptions = (): AtOption[] => {
  const now = new Date();
  const day = (offset: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    return d;
  };
  return [
    {
      id: 'today',
      label: 'Today',
      preview: fmtDate(now),
      keywords: ['today', 'date', 'now'],
      icon: <CalendarDays className="w-4 h-4" />,
      text: fmtDate(now),
    },
    {
      id: 'now',
      label: 'Date & time now',
      preview: `${fmtDate(now)}, ${fmtTime(now)}`,
      keywords: ['now', 'time', 'datetime', 'current'],
      icon: <Clock className="w-4 h-4" />,
      text: `${fmtDate(now)}, ${fmtTime(now)}`,
    },
    {
      id: 'tomorrow',
      label: 'Tomorrow',
      preview: fmtDate(day(1)),
      keywords: ['tomorrow', 'date', 'next'],
      icon: <CalendarPlus className="w-4 h-4" />,
      text: fmtDate(day(1)),
    },
    {
      id: 'yesterday',
      label: 'Yesterday',
      preview: fmtDate(day(-1)),
      keywords: ['yesterday', 'date', 'previous'],
      icon: <CalendarRange className="w-4 h-4" />,
      text: fmtDate(day(-1)),
    },
    {
      id: 'pick',
      label: 'Pick a date…',
      preview: 'Choose any date (and time)',
      keywords: ['pick', 'choose', 'date', 'calendar', 'select', 'time'],
      icon: <CalendarClock className="w-4 h-4" />,
    },
  ];
};

export const AtMenu: React.FC<AtMenuProps> = ({ query, onSelect, onClose }) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [picking, setPicking] = useState(false);
  const [dateVal, setDateVal] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [timeVal, setTimeVal] = useState('');

  const options = useMemo(buildOptions, []);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q) || o.keywords.some((k) => k.startsWith(q)));
  }, [options, query]);

  useEffect(() => setSelectedIndex(0), [filtered.length, query]);

  const choose = (opt: AtOption) => {
    if (opt.text === undefined) setPicking(true);
    else onSelect(opt.text);
  };

  const insertPicked = () => {
    if (!dateVal) return;
    const [y, m, d] = dateVal.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    let text = fmtDate(date);
    if (timeVal) {
      const [hh, mm] = timeVal.split(':').map(Number);
      date.setHours(hh, mm);
      text += `, ${fmtTime(date)}`;
    }
    onSelect(text);
  };

  useEffect(() => {
    if (picking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (filtered.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => (i + 1) % filtered.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => (i - 1 + filtered.length) % filtered.length);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const opt = filtered[selectedIndex];
        if (opt) choose(opt);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  if (filtered.length === 0 && !picking) return null;

  const box =
    'absolute left-0 top-full mt-1.5 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#242424] shadow-xl p-1.5';

  if (picking) {
    return (
      <div className={`${box} p-3 space-y-2.5`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="text-[11px] font-medium text-stone-400 dark:text-stone-500">Pick a date</div>
        <input
          type="date"
          autoFocus
          value={dateVal}
          onChange={(e) => setDateVal(e.target.value)}
          className="w-full rounded-lg border border-stone-200 dark:border-stone-700 bg-transparent px-2.5 py-2 text-sm text-stone-800 dark:text-stone-100"
        />
        <input
          type="time"
          value={timeVal}
          onChange={(e) => setTimeVal(e.target.value)}
          aria-label="Time (optional)"
          className="w-full rounded-lg border border-stone-200 dark:border-stone-700 bg-transparent px-2.5 py-2 text-sm text-stone-800 dark:text-stone-100"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!dateVal}
            onClick={insertPicked}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 disabled:opacity-40 cursor-pointer"
          >
            Insert
          </button>
        </div>
      </div>
    );
  }

  return (
    <div role="listbox" aria-label="Insert date or time" className={box}>
      <div className="px-2.5 py-1 text-[11px] font-medium text-stone-400 dark:text-stone-500">Insert</div>
      {filtered.map((opt, i) => (
        <button
          key={opt.id}
          type="button"
          role="option"
          aria-selected={i === selectedIndex}
          onMouseEnter={() => setSelectedIndex(i)}
          onMouseDown={(e) => {
            e.preventDefault();
            choose(opt);
          }}
          className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-left cursor-pointer ${
            i === selectedIndex
              ? 'bg-stone-100 dark:bg-stone-800 text-stone-900 dark:text-stone-100'
              : 'text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800/60'
          }`}
        >
          <span className="w-8 h-8 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191919] flex items-center justify-center shrink-0">
            {opt.icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium truncate">{opt.label}</span>
            <span className="block text-xs text-stone-400 dark:text-stone-500 truncate">{opt.preview}</span>
          </span>
        </button>
      ))}
    </div>
  );
};
