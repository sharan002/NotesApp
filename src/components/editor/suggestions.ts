/** "/" commands and "@" date / page-link menus, bridged to a React popup through a tiny store. */
import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';

export interface MenuItem {
  id: string;
  label: string;
  hint?: string;
  icon: string;
  keywords?: string;
  section?: string;
  run: (editor: Editor, range: Range) => void;
}

export interface MenuState {
  kind: 'slash' | 'at';
  items: MenuItem[];
  query: string;
  rect: DOMRect | null;
  command: (item: MenuItem) => void;
}

/** External store connecting the ProseMirror suggestion plugin with the React popup. */
export class MenuBridge {
  state: MenuState | null = null;
  keyHandler: ((e: KeyboardEvent) => boolean) | null = null;
  private listeners = new Set<() => void>();
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getSnapshot = () => this.state;
  set(state: MenuState | null) {
    this.state = state;
    for (const l of this.listeners) l();
  }
}

export interface SuggestionSources {
  slashItems: (query: string) => MenuItem[];
  atItems: (query: string) => MenuItem[];
}

function makeRender(bridge: MenuBridge, kind: 'slash' | 'at') {
  return () => {
    const push = (props: SuggestionProps<MenuItem, MenuItem>) => {
      bridge.set({
        kind,
        items: props.items,
        query: props.query,
        rect: props.clientRect?.() ?? null,
        command: (item) => props.command(item),
      });
    };
    return {
      onStart: push,
      onUpdate: push,
      onKeyDown: (props: SuggestionKeyDownProps) => {
        if (props.event.key === 'Escape') {
          bridge.set(null);
          return true;
        }
        return bridge.keyHandler ? bridge.keyHandler(props.event) : false;
      },
      onExit: () => bridge.set(null),
    };
  };
}

export function createSuggestionExtensions(bridge: MenuBridge, sources: () => SuggestionSources) {
  const Slash = Extension.create({
    name: 'folioSlash',
    addProseMirrorPlugins() {
      return [
        Suggestion<MenuItem, MenuItem>({
          editor: this.editor,
          pluginKey: new PluginKey('folioSlashMenu'),
          char: '/',
          allowSpaces: false,
          items: ({ query }) => sources().slashItems(query),
          command: ({ editor, range, props }) => props.run(editor, range),
          allow: ({ state, range }) => {
            const $from = state.doc.resolve(range.from);
            return !$from.parent.type.spec.code;
          },
          render: makeRender(bridge, 'slash'),
        }),
      ];
    },
  });
  const At = Extension.create({
    name: 'folioAt',
    addProseMirrorPlugins() {
      return [
        Suggestion<MenuItem, MenuItem>({
          editor: this.editor,
          pluginKey: new PluginKey('folioAtMenu'),
          char: '@',
          allowSpaces: true,
          items: ({ query }) => (query.length > 40 ? [] : sources().atItems(query)),
          command: ({ editor, range, props }) => props.run(editor, range),
          allow: ({ state, range }) => {
            const $from = state.doc.resolve(range.from);
            return !$from.parent.type.spec.code;
          },
          render: makeRender(bridge, 'at'),
        }),
      ];
    },
  });
  return [Slash, At];
}

export function filterItems(items: MenuItem[], query: string, limit = 50): MenuItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.slice(0, limit);
  const scored = items
    .map((item) => {
      const label = item.label.toLowerCase();
      const keys = `${label} ${(item.keywords || '').toLowerCase()}`;
      let score = -1;
      if (label.startsWith(q)) score = 3;
      else if (label.includes(q)) score = 2;
      else if (keys.includes(q)) score = 1;
      else if (q.split(/\s+/).every((part) => keys.includes(part))) score = 0.5;
      return { item, score };
    })
    .filter((x) => x.score >= 0);
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.item);
}
