/** Find & replace for the TipTap editor: highlights matches with decorations. */
import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

export interface SearchMatch {
  from: number;
  to: number;
}

export interface SearchState {
  term: string;
  caseSensitive: boolean;
  matches: SearchMatch[];
  index: number;
  decorations: DecorationSet;
}

export const searchKey = new PluginKey<SearchState>('folioSearch');

const MAX_MATCHES = 2000;

export function findMatches(doc: PMNode, term: string, caseSensitive: boolean): SearchMatch[] {
  if (!term) return [];
  const needle = caseSensitive ? term : term.toLowerCase();
  const out: SearchMatch[] = [];
  doc.descendants((node, pos) => {
    if (out.length >= MAX_MATCHES) return false;
    if (!node.isTextblock) return true;
    // Build the textblock's text with a position map (inline atoms become one placeholder char).
    let text = '';
    const map: number[] = [];
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText) {
        const t = child.text || '';
        for (let i = 0; i < t.length; i++) map.push(start + i);
        text += t;
      } else {
        map.push(start);
        text += '￼';
      }
    });
    const hay = caseSensitive ? text : text.toLowerCase();
    let i = hay.indexOf(needle);
    while (i !== -1 && out.length < MAX_MATCHES) {
      out.push({ from: map[i], to: map[i + needle.length - 1] + 1 });
      i = hay.indexOf(needle, i + Math.max(1, needle.length));
    }
    return false;
  });
  return out;
}

function buildDecorations(doc: PMNode, matches: SearchMatch[], index: number): DecorationSet {
  if (matches.length === 0) return DecorationSet.empty;
  return DecorationSet.create(
    doc,
    matches.map((m, i) =>
      Decoration.inline(m.from, m.to, { class: i === index ? 'search-match search-match-current' : 'search-match' })
    )
  );
}

function compute(doc: PMNode, term: string, caseSensitive: boolean, index: number): SearchState {
  const matches = findMatches(doc, term, caseSensitive);
  const safeIndex = matches.length === 0 ? 0 : Math.min(Math.max(0, index), matches.length - 1);
  return { term, caseSensitive, matches, index: safeIndex, decorations: buildDecorations(doc, matches, safeIndex) };
}

type Meta = { term?: string; caseSensitive?: boolean; index?: number };

export const SearchReplace = Extension.create({
  name: 'folioSearchReplace',
  addProseMirrorPlugins() {
    return [
      new Plugin<SearchState>({
        key: searchKey,
        state: {
          init: () => ({ term: '', caseSensitive: false, matches: [], index: 0, decorations: DecorationSet.empty }),
          apply(tr, prev) {
            const meta = tr.getMeta(searchKey) as Meta | undefined;
            if (meta) {
              return compute(
                tr.doc,
                meta.term ?? prev.term,
                meta.caseSensitive ?? prev.caseSensitive,
                meta.index ?? prev.index
              );
            }
            if (tr.docChanged && prev.term) return compute(tr.doc, prev.term, prev.caseSensitive, prev.index);
            return prev;
          },
        },
        props: {
          decorations(state) {
            return searchKey.getState(state)?.decorations ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

export function getSearchState(state: EditorState): SearchState | undefined {
  return searchKey.getState(state);
}

function scrollToCurrent(editor: Editor) {
  const s = getSearchState(editor.state);
  const m = s?.matches[s.index];
  if (!m) return;
  const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, m.from, m.to)).scrollIntoView();
  editor.view.dispatch(tr);
}

export function setSearch(editor: Editor, meta: Meta, select = false) {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(searchKey, meta));
  if (select) scrollToCurrent(editor);
}

export function stepMatch(editor: Editor, delta: 1 | -1) {
  const s = getSearchState(editor.state);
  if (!s || s.matches.length === 0) return;
  // Pick the match nearest to the cursor when moving for the first time after typing.
  const next = (s.index + delta + s.matches.length) % s.matches.length;
  setSearch(editor, { index: next }, true);
}

export function replaceCurrent(editor: Editor, replacement: string) {
  const s = getSearchState(editor.state);
  const m = s?.matches[s.index];
  if (!s || !m || !editor.isEditable) return;
  const tr = editor.state.tr;
  if (replacement) tr.insertText(replacement, m.from, m.to);
  else tr.delete(m.from, m.to);
  editor.view.dispatch(tr);
  setSearch(editor, { index: s.index }, true);
}

export function replaceAll(editor: Editor, replacement: string): number {
  const s = getSearchState(editor.state);
  if (!s || s.matches.length === 0 || !editor.isEditable) return 0;
  const tr = editor.state.tr;
  // Replace back-to-front so earlier positions stay valid.
  for (let i = s.matches.length - 1; i >= 0; i--) {
    const m = s.matches[i];
    if (replacement) tr.insertText(replacement, m.from, m.to);
    else tr.delete(m.from, m.to);
  }
  editor.view.dispatch(tr);
  return s.matches.length;
}
