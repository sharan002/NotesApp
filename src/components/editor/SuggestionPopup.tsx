import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { MenuBridge, MenuItem } from './suggestions';

export const SuggestionPopup: React.FC<{ bridge: MenuBridge }> = ({ bridge }) => {
  const state = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot, bridge.getSnapshot);
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);

  const items = state?.items ?? [];
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  useEffect(() => setSelected(0), [state?.query, state?.kind]);

  useEffect(() => {
    bridge.keyHandler = (e: KeyboardEvent) => {
      const list = itemsRef.current;
      if (!bridge.state) return false;
      if (e.key === 'ArrowDown') {
        if (list.length) setSelected((i) => (i + 1) % list.length);
        return true;
      }
      if (e.key === 'ArrowUp') {
        if (list.length) setSelected((i) => (i - 1 + list.length) % list.length);
        return true;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        const item = list[selectedRef.current];
        if (!item) return false;
        bridge.state.command(item);
        return true;
      }
      return false;
    };
    return () => {
      bridge.keyHandler = null;
    };
  }, [bridge]);

  useLayoutEffect(() => {
    const rect = state?.rect;
    if (!rect) {
      setPos(null);
      return;
    }
    const vv = window.visualViewport;
    const viewH = vv ? vv.height + vv.offsetTop : window.innerHeight;
    const width = Math.min(300, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const below = viewH - rect.bottom - 12;
    const above = rect.top - 12;
    if (below >= 220 || below >= above) {
      setPos({ top: rect.bottom + 6, left, maxHeight: Math.max(120, Math.min(340, below)) });
    } else {
      const maxHeight = Math.max(120, Math.min(340, above));
      setPos({ top: rect.top - 6 - maxHeight, left, maxHeight });
    }
  }, [state?.rect, state?.items.length]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  if (!state || !pos) return null;

  let lastSection = '';
  return (
    <div
      ref={listRef}
      role="listbox"
      aria-label={state.kind === 'slash' ? 'Insert block' : 'Insert date or link'}
      onMouseDown={(e) => e.preventDefault()}
      style={{ top: pos.top, left: pos.left, maxHeight: pos.maxHeight, width: Math.min(300, window.innerWidth - 16) }}
      className="fixed z-[90] overflow-y-auto rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#252525] shadow-xl py-1"
    >
      {items.length === 0 ? (
        <div className="px-3 py-2 text-sm text-stone-500">No matches</div>
      ) : (
        items.map((item: MenuItem, i) => {
          const header = item.section && item.section !== lastSection ? item.section : '';
          lastSection = item.section || lastSection;
          return (
            <React.Fragment key={item.id}>
              {header && (
                <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                  {header}
                </div>
              )}
              <button
                type="button"
                role="option"
                aria-selected={i === selected}
                data-index={i}
                onMouseEnter={() => setSelected(i)}
                onClick={() => state.command(item)}
                className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left ${
                  i === selected ? 'bg-stone-100 dark:bg-stone-800' : ''
                }`}
              >
                <span className="w-7 h-7 shrink-0 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 flex items-center justify-center text-xs font-semibold">
                  {item.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm truncate">{item.label}</span>
                  {item.hint && <span className="block text-[11px] text-stone-500 truncate">{item.hint}</span>}
                </span>
              </button>
            </React.Fragment>
          );
        })
      )}
    </div>
  );
};
