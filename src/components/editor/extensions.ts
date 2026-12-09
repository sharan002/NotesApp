import { Extension, type AnyExtension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import { TextStyleKit } from '@tiptap/extension-text-style';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { CharacterCount, Placeholder } from '@tiptap/extensions';
import { PAGE_LINK_PREFIX } from '../../lib/htmlText';
import { FileAttachment, FolioImage } from './nodes';
import { SearchReplace } from './searchReplace';
import { createSuggestionExtensions, type MenuBridge, type SuggestionSources } from './suggestions';

/** Tab inserts indentation everywhere (lists and tables keep their own Tab behaviour, which runs first). */
const TabIndent = Extension.create({
  name: 'folioTabIndent',
  priority: 10,
  addKeyboardShortcuts() {
    return {
      Tab: ({ editor }) => {
        if (editor.isActive('codeBlock')) return editor.commands.insertContent('  ');
        if (editor.isActive('listItem') || editor.isActive('taskItem') || editor.isActive('table')) return false;
        return editor.commands.insertContent('\t');
      },
      'Shift-Tab': ({ editor }) => {
        if (editor.isActive('listItem') || editor.isActive('taskItem') || editor.isActive('table')) return false;
        return true; // keep focus inside the editor
      },
    };
  },
});

export interface BuildOptions {
  getUid: () => string | null;
  bridge: MenuBridge;
  sources: () => SuggestionSources;
  placeholder: string;
}

export function buildExtensions(opts: BuildOptions): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] },
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: 'https',
        protocols: ['folio', 'mailto', 'tel'],
        isAllowedUri: (url, ctx) => url.startsWith(PAGE_LINK_PREFIX) || ctx.defaultValidate(url),
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: null },
      },
      dropcursor: { color: '#3b82f6', width: 2 },
      trailingNode: {},
    }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Highlight.configure({ multicolor: true }),
    TextStyleKit.configure({ lineHeight: false }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: true, allowTableNodeSelection: true } }),
    Subscript,
    Superscript,
    CharacterCount,
    Placeholder.configure({
      placeholder: ({ node, pos }) =>
        node.type.name === 'heading' ? 'Heading' : pos === 0 ? opts.placeholder : "Type '/' for commands",
      showOnlyCurrent: true,
      includeChildren: false,
    }),
    FolioImage.configure({ getUid: opts.getUid }),
    FileAttachment.configure({ getUid: opts.getUid }),
    SearchReplace,
    TabIndent,
    ...createSuggestionExtensions(opts.bridge, opts.sources),
  ];
}
