/**
 * Folio unit + integration tests (run with: npm test).
 * Uses Node's test runner; the editor schema runs on a lightweight DOM (domino).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import domino from '@mixmark-io/domino';

// ---- Minimal browser globals for modules that touch window/localStorage ----
const win = domino.createWindow('<html><body></body></html>', 'http://localhost/');
const g = globalThis as Record<string, unknown>;
g.window = win;
g.document = win.document;
// domino's DOMTokenList is not iterable; browsers' is (TipTap's code-block parser spreads it).
const tokenListProto = Object.getPrototypeOf(win.document.createElement('div').classList);
if (tokenListProto && !tokenListProto[Symbol.iterator]) {
  tokenListProto[Symbol.iterator] = function* (this: { length: number; item: (i: number) => string }) {
    for (let i = 0; i < this.length; i++) yield this.item(i);
  };
}
const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};

const { getSchema } = await import('@tiptap/core');
const { DOMParser: PMDOMParser, DOMSerializer } = await import('@tiptap/pm/model');
const { EditorState } = await import('@tiptap/pm/state');
const { dirtyDozenCases } = await import('../firestore.rules.test.ts');
const docStore = await import('../src/lib/docStore.ts');
const htmlText = await import('../src/lib/htmlText.ts');
const markdown = await import('../src/lib/markdown.ts');
const tree = await import('../src/lib/folderTree.ts');
const zipIO = await import('../src/lib/folderZipIO.ts');
const outbox = await import('../src/lib/outbox.ts');
const starter = await import('../src/lib/starterPages.ts');
const ws = await import('../src/types/workspace.ts');
const { buildExtensions } = await import('../src/components/editor/extensions.ts');
const { MenuBridge, filterItems } = await import('../src/components/editor/suggestions.ts');
const { findMatches, SearchReplace } = await import('../src/components/editor/searchReplace.ts');
const { atItems, buildSlashItems, slashItems } = await import('../src/components/editor/menuItems.ts');
const { stableNotificationNumericId } = await import('../src/lib/reminderNotifier.ts');

type PageDoc = import('../src/types/workspace.ts').PageDoc;
type FolderDoc = import('../src/types/workspace.ts').FolderDoc;
type BlockItem = import('../src/types/workspace.ts').BlockItem;

// ---- Helpers -----------------------------------------------------------------
const schema = getSchema(
  buildExtensions({
    getUid: () => null,
    bridge: new MenuBridge(),
    sources: () => ({ slashItems: () => [], atItems: () => [] }),
    placeholder: '',
  })
);

function parseHtml(html: string) {
  const div = win.document.createElement('div');
  div.innerHTML = html;
  return PMDOMParser.fromSchema(schema).parse(div);
}
function serialize(doc: ReturnType<typeof parseHtml>): string {
  const div = win.document.createElement('div');
  div.appendChild(DOMSerializer.fromSchema(schema).serializeFragment(doc.content, { document: win.document }));
  return div.innerHTML;
}
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

let n = 0;
function page(partial: Partial<PageDoc> & { html?: string } = {}): PageDoc {
  const { html, ...rest } = partial;
  n++;
  return {
    id: `pg_${n}`,
    ownerId: 'u1',
    parentId: '',
    folderId: '',
    title: `Page ${n}`,
    icon: '📄',
    cover: '',
    fontStyle: 'sans',
    fullWidth: false,
    isFavorite: false,
    isTrashed: false,
    order: n,
    blocks: docStore.buildDocBlocks(html ?? `<p>Body ${n}</p>`, []),
    createdAtMs: 1_700_000_000_000 + n,
    updatedAtMs: 1_700_000_000_000 + n,
    ...rest,
  };
}
function folder(id: string, name: string, parentId = '', order = 0): FolderDoc {
  return { id, ownerId: 'u1', parentId, name, icon: '📁', order };
}
function legacyBlock(type: BlockItem['type'], content: string, extra: Partial<BlockItem> = {}): BlockItem {
  return { ...ws.createEmptyBlock(type, content), ...extra };
}

// =============================================================================
// Data model
// =============================================================================

test('ids and sanitizers respect blueprint limits', () => {
  const id = ws.createSafeId('pg');
  assert.match(id, ws.BLUEPRINT_LIMITS.ID_PATTERN);
  const clean = ws.sanitizePageFields({ title: 'x'.repeat(1000), icon: '📘' });
  assert.ok(clean.title.length <= ws.BLUEPRINT_LIMITS.TITLE_MAX);
  const f = ws.sanitizeFolderFields({ name: '   Work   ', parentId: 'fld_1', order: 3 });
  assert.equal(f.name, 'Work');
  assert.equal(f.parentId, 'fld_1');
  const bad = ws.sanitizeFolderFields({ name: '', parentId: 'bad id!' });
  assert.ok(bad.name.length >= 1, 'empty folder names get a default');
  assert.match(bad.parentId || '', ws.BLUEPRINT_LIMITS.PARENT_ID_PATTERN);
});

test('starter pages are valid documents that the editor can open', () => {
  const pages = starter.buildStarterPages('owner_1');
  assert.equal(pages.length, 2);
  for (const p of pages) {
    assert.match(p.id, ws.BLUEPRINT_LIMITS.ID_PATTERN);
    assert.ok(docStore.isDocFormat(p.blocks));
    const html = docStore.getPageHtml(p.blocks);
    const doc = parseHtml(html);
    assert.ok(doc.content.size > 0);
  }
  assert.ok(docStore.getPageText(pages[0].blocks).includes('Folio'));
});

test('templates produce parseable HTML and journal titles are dated', () => {
  for (const t of starter.PAGE_TEMPLATES) {
    const html = t.html();
    const doc = parseHtml(html);
    assert.ok(doc.childCount >= 1, `template ${t.id} parses`);
  }
  assert.equal(starter.journalTitle(new Date(2026, 0, 5)), new Date(2026, 0, 5).toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }));
});

// =============================================================================
// Document storage
// =============================================================================

test('documents round-trip through storage blocks, including huge pages and emoji at chunk edges', () => {
  const big = `<p>${'😀'.repeat(30000)}</p><p>${'a'.repeat(60000)}</p>`;
  const reminders = [{ id: 'rem_1', at: 1_800_000_000_000, fired: false, label: 'Call mum' }];
  const blocks = docStore.buildDocBlocks(big, reminders);
  assert.ok(blocks.filter((b) => b.color === docStore.DOC_MARK).length > 2, 'split into chunks');
  for (const b of blocks) assert.ok(b.content.length <= ws.BLUEPRINT_LIMITS.BLOCK_CONTENT_MAX);
  // No chunk may start with a lone low surrogate.
  for (const b of blocks.filter((x) => x.color === docStore.DOC_MARK)) {
    const c = b.content.charCodeAt(0);
    assert.ok(!(c >= 0xdc00 && c <= 0xdfff), 'surrogate pair split across chunks');
  }
  // A shuffled copy (Firestore may reorder nothing, but be safe) still rebuilds in order.
  const shuffled = [...blocks].reverse();
  assert.equal(docStore.getPageHtml(shuffled), big);
  assert.deepEqual(docStore.getPageReminders(blocks), reminders);
  assert.equal(docStore.getPageHtml(docStore.withReminders(blocks, [])), big);
  assert.ok(docStore.estimatePageBytes('t', blocks) > big.length);
  assert.equal(docStore.utf8Length('😀a'), 5);
});

test('every legacy block type converts to HTML the editor understands without losing text', () => {
  const legacy: BlockItem[] = [
    legacyBlock('h1', 'Heading one'),
    legacyBlock('paragraph', 'Plain **bold** text'),
    legacyBlock('bullet', 'Bullet A'),
    legacyBlock('bullet', 'Nested bullet', { indent: 1 }),
    legacyBlock('numbered', 'Step one'),
    legacyBlock('todo', 'Buy milk', { checked: true }),
    legacyBlock('todo', 'Walk dog'),
    legacyBlock('quote', 'A quote'),
    legacyBlock('callout', 'Callout text', { calloutIcon: '💡' }),
    legacyBlock('code', 'const x = 1;'),
    legacyBlock('toggle', 'Toggle title', { details: 'Hidden details' }),
    legacyBlock('divider', ''),
    legacyBlock('page', 'Sub page', { refPageId: 'pg_sub' }),
    legacyBlock('bookmark', 'Example', { url: 'https://example.com' }),
    legacyBlock('image', '', { attachmentId: 'att_img', fileName: 'pic.png' }),
    legacyBlock('pdf', '', { attachmentId: 'att_pdf', fileName: 'doc.pdf', mimeType: 'application/pdf', fileSize: 100 }),
    legacyBlock('audio', '', { attachmentId: 'att_aud', fileName: 'memo.webm', mimeType: 'audio/webm' }),
    legacyBlock('table', '', { tableRows: [{ cells: ['Name', 'Qty'] }, { cells: ['Apple', '3'] }] }),
  ];
  const html = docStore.getPageHtml(legacy);
  const doc = parseHtml(html);
  const text = doc.textContent;
  for (const s of ['Heading one', 'bold', 'Bullet A', 'Nested bullet', 'Step one', 'Buy milk', 'Walk dog', 'A quote', 'Callout text', 'const x = 1;', 'Toggle title', 'Hidden details', 'Sub page', 'Apple']) {
    assert.ok(text.includes(s), `lost "${s}"`);
  }
  const types = new Set<string>();
  doc.descendants((node) => {
    types.add(node.type.name);
  });
  for (const t of ['heading', 'bulletList', 'orderedList', 'taskList', 'taskItem', 'blockquote', 'codeBlock', 'horizontalRule', 'image', 'fileAttachment', 'table']) {
    assert.ok(types.has(t), `missing node type ${t}`);
  }
  let checked = 0;
  doc.descendants((node) => {
    if (node.type.name === 'taskItem' && node.attrs.checked) checked++;
  });
  assert.equal(checked, 1);
  const out = serialize(doc);
  assert.ok(out.includes('folio://page/pg_sub'), 'page links survive');
  assert.ok(out.includes('data-attachment-id="att_img"'));
  assert.ok(out.includes('data-attachment-id="att_pdf"'));
  assert.deepEqual(htmlText.extractAttachmentIds(out).sort(), ['att_aud', 'att_img', 'att_pdf']);
});

test('editor HTML is stable: parse → serialize → parse gives the same document', () => {
  const html =
    '<h2 style="text-align: center">Title</h2><p>Some <strong>bold</strong>, <em>italic</em>, <u>under</u>, <s>strike</s>, <code>code</code>, ' +
    '<span style="color: #dc2626; font-size: 20px">red big</span>, <mark data-color="#bbf7d0" style="background-color: #bbf7d0">hl</mark>, ' +
    'H<sub>2</sub>O x<sup>2</sup> <a href="https://example.com">web</a> <a href="folio://page/pg_9">page</a></p>' +
    '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>todo</p><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>nested</p></li></ul></li></ul>' +
    '<ol><li><p>one</p><ol><li><p>one.a</p></li></ol></li></ol><blockquote><p>q</p></blockquote><pre><code>let a = 1;\n\tb</code></pre><hr>' +
    '<img data-attachment-id="att_1" alt="cat" data-width="50%"><p>tab\there</p>';
  const first = serialize(parseHtml(html));
  const second = serialize(parseHtml(first));
  assert.equal(second, first);
  for (const s of ['text-align: center', 'color: #dc2626', 'font-size: 20px', 'data-color="#bbf7d0"', '<sub>2</sub>', '<sup>2</sup>', 'folio://page/pg_9', 'data-width="50%"', 'let a = 1;']) {
    assert.ok(first.includes(s), `lost ${s}`);
  }
});

test('unsafe or bloated pasted content is dropped by the schema', () => {
  const html = '<p onclick="alert(1)">hi</p><img src="data:image/png;base64,AAAA"><a href="javascript:alert(1)">x</a><script>alert(1)</script>';
  const out = serialize(parseHtml(html));
  assert.ok(!out.includes('onclick'));
  assert.ok(!out.includes('data:image'));
  assert.ok(!out.includes('javascript:'));
  assert.ok(!out.includes('<script'));
  assert.ok(out.includes('hi'));
});

// =============================================================================
// Text helpers & Markdown
// =============================================================================

test('html text helpers', () => {
  assert.equal(htmlText.escapeHtml('<a & "b">'), '&lt;a &amp; &quot;b&quot;&gt;');
  const text = htmlText.htmlToPlainText('<h1>Hi</h1><p>one&nbsp;two</p><ul><li><p>x</p></li></ul>');
  assert.ok(text.includes('Hi'));
  assert.ok(text.includes('one two'));
  assert.equal(htmlText.countWords('  hello   big world '), 3);
  assert.equal(htmlText.parsePageLink(htmlText.pageLinkHref('pg_1')), 'pg_1');
  assert.equal(htmlText.parsePageLink('https://x.com'), null);
  const snip = htmlText.makeSnippet('a '.repeat(200) + 'needle ' + 'b '.repeat(200), 'needle', 20);
  assert.ok(snip.includes('needle') && snip.startsWith('…') && snip.endsWith('…'));
  const plain = htmlText.plainTextToHtml('line 1\nline <2>\n\nline 3');
  assert.ok(plain.includes('&lt;2&gt;'));
});

test('markdown converts both ways (headings, lists, checklists, tables, links)', () => {
  const md = '# Title\n\nSome **bold** and *italic* and `code`.\n\n- a\n  - b\n\n1. one\n2. two\n\n- [x] done\n- [ ] todo\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n> quote\n\n[link](https://example.com)\n';
  assert.ok(markdown.looksLikeMarkdown(md));
  assert.ok(!markdown.looksLikeMarkdown('Just a normal sentence, nothing special.'));
  const html = markdown.markdownToHtml(md);
  const doc = parseHtml(html);
  const types = new Set<string>();
  doc.descendants((node) => {
    types.add(node.type.name);
  });
  for (const t of ['heading', 'bold', 'bulletList', 'orderedList', 'taskList', 'table', 'blockquote']) {
    if (t === 'bold') continue;
    assert.ok(types.has(t), `markdown produced no ${t}`);
  }
  const back = markdown.htmlToMarkdown(serialize(doc));
  for (const s of ['# Title', '**bold**', '- a', '1. one', '- [x] done', '- [ ] todo', '| A | B |', '> quote', '[link](https://example.com)']) {
    assert.ok(back.includes(s), `markdown lost ${s}\n${back}`);
  }
  const clip = markdown.htmlToClipboardText('<p>a_b *c*</p><ul><li><p>x</p></li></ul>');
  assert.ok(clip.includes('a_b'), 'clipboard text is not escaped');
  assert.ok(clip.includes('- x'));

  // A list mixing plain bullets and checkbox lines keeps the bullets as bullets.
  const mixed = parseHtml(markdown.markdownToHtml('- one\n- two\n- [ ] task\n- [x] done'));
  const kinds: string[] = [];
  mixed.forEach((node) => kinds.push(`${node.type.name}:${node.childCount}`));
  assert.deepEqual(kinds, ['bulletList:2', 'taskList:2']);
});

// =============================================================================
// Folder tree (nested folders) & page nesting
// =============================================================================

test('nested folders: tree, cycles, moving and deleting', () => {
  const folders = [folder('A', 'A'), folder('B', 'B', 'A'), folder('C', 'C', 'B'), folder('D', 'D')];
  const map = tree.buildFolderChildrenMap(folders);
  assert.deepEqual((map.get('') || []).map((f) => f.id).sort(), ['A', 'D']);
  assert.deepEqual((map.get('A') || []).map((f) => f.id), ['B']);
  assert.deepEqual(tree.getFolderAncestors(folders, 'C').map((f) => f.id), ['A', 'B']);
  assert.equal(tree.getFolderPathLabel(folders, 'C'), 'A / B / C');
  assert.deepEqual([...tree.collectFolderSubtreeIds(folders, 'A')].sort(), ['A', 'B', 'C']);

  assert.ok(tree.canMoveFolder(folders, 'D', 'C'), 'folder into another folder');
  assert.ok(tree.canMoveFolder(folders, 'C', ''), 'folder to top level');
  assert.ok(!tree.canMoveFolder(folders, 'A', 'C'), 'folder into its own descendant');
  assert.ok(!tree.canMoveFolder(folders, 'A', 'A'), 'folder into itself');

  // Corrupt data with a cycle never hangs and puts the folders at the top level.
  const cyclic = [folder('X', 'X', 'Y'), folder('Y', 'Y', 'X')];
  const cmap = tree.buildFolderChildrenMap(cyclic);
  const all = [...cmap.values()].flat().map((f) => f.id).sort();
  assert.deepEqual(all, ['X', 'Y']);
  assert.ok((cmap.get('') || []).length >= 1);

  // Deleting B moves C and B's pages up to A; nothing else changes.
  const pages = [page({ folderId: 'B' }), page({ folderId: 'C' }), page({ folderId: 'A' })];
  const plan = tree.planFolderDelete(folders, pages, 'B');
  assert.equal(plan.newParentId, 'A');
  assert.deepEqual(plan.folderIds, ['C']);
  assert.deepEqual(plan.pageIds, [pages[0].id]);
});

test('page nesting: descendants, cycle prevention, ancestors and sorting', () => {
  const root = page({ title: 'Root' });
  const child = page({ title: 'child', parentId: root.id });
  const grand = page({ title: 'Grand', parentId: child.id });
  const other = page({ title: 'alpha', updatedAtMs: 9e12 });
  const pages = [root, child, grand, other];
  assert.deepEqual(tree.collectPageDescendantIds(pages, root.id).sort(), [child.id, grand.id].sort());
  assert.ok(!tree.canNestPage(pages, root.id, grand.id), 'cannot nest into own descendant');
  assert.ok(!tree.canNestPage(pages, root.id, root.id));
  assert.ok(tree.canNestPage(pages, other.id, grand.id));
  assert.deepEqual(tree.getPageAncestors(pages, grand.id).map((p) => p.id), [root.id, child.id]);
  assert.equal(tree.sortPages(pages, 'alpha')[0].title, 'alpha');
  assert.equal(tree.sortPages(pages, 'edited')[0].id, other.id);
  assert.equal(tree.sortPages(pages, 'manual')[0].id, root.id);

  const moved = zipIO.computeRecursiveFolderMove(pages, child.id, 'F1');
  assert.deepEqual([...moved.movedIds].sort(), [child.id, grand.id].sort());
  assert.ok(moved.clearRootParent, 'moved page leaves its parent in the old folder');
  const movedChild = moved.updatedPages.find((p) => p.id === child.id)!;
  assert.equal(movedChild.folderId, 'F1');
  assert.equal(movedChild.parentId, '');
  assert.equal(moved.updatedPages.find((p) => p.id === grand.id)!.parentId, child.id);
});

// =============================================================================
// Import / export / backup
// =============================================================================

test('import: txt, md, html and zip (zip folders become nested folders)', async () => {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  zip.file('Top note.md', '# Hello\n\n- [ ] task');
  zip.file('Work/Plan.txt', 'Line 1\nLine 2');
  zip.file('Work/Clients/Acme.html', '<h1>Acme</h1><p onclick="x()">Hi</p><script>bad()</script>');
  zip.file('Work/image.png', 'not-a-note');
  const buf = await zip.generateAsync({ type: 'uint8array' });
  const result = await zipIO.importZipBuffer(buf, 'TARGET', 'u1', 100);
  assert.equal(result.pages.length, 3);
  assert.equal(result.folders.length, 2);
  const work = result.folders.find((f) => f.name === 'Work')!;
  const clients = result.folders.find((f) => f.name === 'Clients')!;
  assert.equal(work.parentId, 'TARGET');
  assert.equal(clients.parentId, work.id);
  const acme = result.pages.find((p) => p.title === 'Acme')!;
  assert.equal(acme.folderId, clients.id);
  const acmeHtml = docStore.getPageHtml(acme.blocks);
  assert.ok(!acmeHtml.includes('script') && !acmeHtml.includes('onclick'));
  // A Markdown file's first "# heading" becomes the page title.
  const top = result.pages.find((p) => p.title === 'Hello')!;
  assert.equal(top.folderId, 'TARGET');
  assert.ok(docStore.getPageHtml(top.blocks).includes('taskList'));
  assert.ok(result.skipped.some((s) => s.includes('image.png')));

  const md = zipIO.parseMarkdownFile('# Title\n\ntext');
  assert.equal(md.title, 'Title');
  assert.ok(md.html.includes('text') && !md.html.includes('<h1'));
  const txt = zipIO.parseTextFile('a\nb');
  assert.ok(txt.html.includes('a'));
  assert.ok(zipIO.isImportableName('x.docx') && zipIO.isImportableName('x.MD') && !zipIO.isImportableName('x.exe'));
});

test('folder export zip mirrors nested folders and sub-pages', async () => {
  const folders = [folder('A', 'Projects'), folder('B', 'Clients', 'A')];
  const p1 = page({ title: 'Roadmap', folderId: 'A' });
  const p2 = page({ title: 'Kickoff', folderId: 'A', parentId: p1.id });
  const p3 = page({ title: 'Acme', folderId: 'B' });
  const p4 = page({ title: 'Elsewhere' });
  const { zip, fileCount } = await zipIO.buildFolderZipArchive('Projects', [p1, p2, p3, p4], folders, 'A');
  assert.equal(fileCount, 3);
  const names = Object.keys(zip.files).filter((f) => !zip.files[f].dir).sort();
  assert.deepEqual(names, ['Projects/Clients/Acme.md', 'Projects/Roadmap.md', 'Projects/Roadmap/Kickoff.md']);
  const roadmap = await zip.file('Projects/Roadmap.md')!.async('string');
  assert.ok(roadmap.startsWith('# Roadmap'));
});

test('full backup zip restores every page, folder, attachment and link as fresh copies', async () => {
  const folders = [folder('F1', 'Work'), folder('F2', 'Sub', 'F1')];
  const target = page({ title: 'Target', folderId: 'F2' });
  const withLinks = page({
    title: 'Links',
    folderId: 'F1',
    html: `<p><a href="folio://page/${target.id}">go</a></p><img data-attachment-id="att_1" alt="pic">`,
  });
  const child = page({ title: 'Child', parentId: withLinks.id, folderId: 'F1' });
  const blob = await zipIO.buildBackupZip([target, withLinks, child], folders, async (id) =>
    id === 'att_1' ? { blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), fileName: 'pic.png', mimeType: 'image/png', kind: 'image' } : null
  );
  const buf = new Uint8Array(await blob.arrayBuffer());
  const plan = await zipIO.readBackupZip(buf, 'new_owner', '', 0);
  assert.ok(plan);
  assert.equal(plan!.pages.length, 3);
  assert.equal(plan!.folders.length, 2);
  assert.equal(plan!.attachments.length, 1);
  const ids = new Set([target.id, withLinks.id, child.id]);
  for (const p of plan!.pages) {
    assert.ok(!ids.has(p.id), 'restored pages get new ids');
    assert.equal(p.ownerId, 'new_owner');
  }
  const newTarget = plan!.pages.find((p) => p.title === 'Target')!;
  const newLinks = plan!.pages.find((p) => p.title === 'Links')!;
  const newChild = plan!.pages.find((p) => p.title === 'Child')!;
  const newSub = plan!.folders.find((f) => f.name === 'Sub')!;
  const newWork = plan!.folders.find((f) => f.name === 'Work')!;
  assert.equal(newSub.parentId, newWork.id);
  assert.equal(newTarget.folderId, newSub.id);
  assert.equal(newChild.parentId, newLinks.id);
  const linksHtml = docStore.getPageHtml(newLinks.blocks);
  assert.ok(linksHtml.includes(`folio://page/${newTarget.id}`), 'internal links are remapped');
  assert.ok(linksHtml.includes(`data-attachment-id="${plan!.attachments[0].newId}"`), 'attachment ids are remapped');
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buf);
  assert.ok(Object.keys(zip.files).some((f) => f.endsWith('.md')), 'backup contains readable markdown copies');

  // A normal zip is not mistaken for a backup.
  const plain = new JSZip();
  plain.file('a.md', '# a');
  assert.equal(await zipIO.readBackupZip(await plain.generateAsync({ type: 'uint8array' }), 'u', '', 0), null);
});

// =============================================================================
// Crash safety
// =============================================================================

test('outbox keeps unsynced edits until confirmed and ignores stale confirmations', () => {
  outbox.outboxClear('u1');
  assert.ok(outbox.outboxPut('u1', 'pg_a', { html: '<p>v1</p>' }));
  const first = outbox.readOutbox('u1').pg_a;
  assert.equal(first.html, '<p>v1</p>');
  outbox.outboxPut('u1', 'pg_a', { title: 'T' });
  const merged = outbox.readOutbox('u1').pg_a;
  assert.equal(merged.html, '<p>v1</p>');
  assert.equal(merged.title, 'T');
  // A confirmation for an older write must not drop the newer edit.
  outbox.outboxRemove('u1', 'pg_a', merged.ts - 1);
  assert.ok(outbox.readOutbox('u1').pg_a, 'newer edit kept');
  outbox.outboxRemove('u1', 'pg_a', merged.ts);
  assert.equal(outbox.readOutbox('u1').pg_a, undefined);
  store.set('folio_outbox_v1_broken', '{not json');
  assert.deepEqual(outbox.readOutbox('broken'), {});
});

// =============================================================================
// Editor features
// =============================================================================

test('find & replace finds matches across formatting and is case-aware', () => {
  const doc = parseHtml('<p>Hello <strong>wor</strong>ld, hello World</p><ul><li><p>HELLO again</p></li></ul>');
  const ci = findMatches(doc, 'hello', false);
  assert.equal(ci.length, 3);
  const cs = findMatches(doc, 'hello', true);
  assert.equal(cs.length, 1);
  const across = findMatches(doc, 'world', false);
  assert.equal(across.length, 2, 'matches spanning bold text');
  for (const m of across) assert.equal(doc.textBetween(m.from, m.to).toLowerCase(), 'world');
  assert.deepEqual(findMatches(doc, '', false), []);

  // Replace-all, back to front, keeps positions valid.
  const state = EditorState.create({ doc, schema });
  const tr = state.tr;
  for (const m of [...ci].reverse()) tr.insertText('bye', m.from, m.to);
  assert.equal(findMatches(tr.doc, 'hello', false).length, 0);
  assert.equal(findMatches(tr.doc, 'bye', false).length, 3);
  assert.ok(SearchReplace.name);
});

test('slash and @ menus offer the expected commands and filter well', () => {
  const actions = {
    pickFiles: () => undefined,
    pickDate: () => undefined,
    addReminder: () => undefined,
    createSubpage: () => undefined,
    getPages: () => [page({ title: 'Groceries' }), page({ title: 'Gym plan' }), page({ title: 'Trashed', isTrashed: true })],
    currentPageId: () => 'none',
  };
  const all = buildSlashItems(actions).map((i) => i.id);
  for (const id of ['h1', 'h2', 'h3', 'bullet', 'numbered', 'todo', 'quote', 'code', 'divider', 'table', 'image', 'file', 'subpage', 'date', 'reminder']) {
    assert.ok(all.includes(id), `slash menu has ${id}`);
  }
  assert.equal(slashItems(actions, 'check')[0].id, 'todo');
  assert.equal(slashItems(actions, 'head')[0].id, 'h1');
  assert.ok(slashItems(actions, 'zzzz').length === 0);
  const at = atItems(actions, 'gro');
  assert.ok(at.some((i) => i.label === 'Groceries'));
  assert.ok(!atItems(actions, 'trash').some((i) => i.label === 'Trashed'), 'trashed pages are not linkable');
  assert.ok(atItems(actions, 'tomorrow').some((i) => i.id === 'tomorrow'));
  assert.ok(atItems(actions, '').some((i) => i.id === 'pick'));
  assert.equal(filterItems([{ id: 'a', label: 'Alpha', icon: '', run: () => undefined }], 'alp').length, 1);
});

// =============================================================================
// Security rules & build
// =============================================================================

test('Firestore rules: owner-only access, verified email, nested folder support', () => {
  assert.equal(dirtyDozenCases.length, 12);
  const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  assert.ok(rules.includes('allow read, write: if false;'));
  assert.ok(rules.includes('request.auth.token.email_verified == true'));
  assert.ok(rules.includes('match /folders/{folderId}'));
  assert.ok(rules.includes("'id', 'ownerId', 'parentId', 'name', 'icon', 'order', 'createdAt', 'updatedAt'"), 'folders may have a parentId');
  assert.ok(rules.includes("affectedKeys().hasOnly(['parentId', 'name', 'icon', 'order', 'updatedAt'])"), 'folders can be moved');
  assert.ok(rules.includes('data.parentId != folderId'), 'a folder cannot be its own parent');
});

test('reminder notification ids are stable positive integers', () => {
  const a = stableNotificationNumericId('rem_1');
  assert.equal(a, stableNotificationNumericId('rem_1'));
  assert.ok(a > 0 && Number.isInteger(a));
  assert.notEqual(a, stableNotificationNumericId('rem_2'));
});

test('production build is a complete offline-capable PWA', { skip: !fs.existsSync(path.resolve('dist/index.html')) && 'run npm run build first' }, async () => {
  const distDir = path.resolve('dist');
  for (const rel of ['index.html', 'manifest.webmanifest', 'sw.js', 'icon.svg', 'pwa-192x192.png', 'pwa-512x512.png', 'apple-touch-icon.png', 'src/assets/images/cover_alpine_mist_1796584202459.jpg']) {
    assert.ok(fs.existsSync(path.join(distDir, rel)), `missing ${rel}`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.short_name, 'Folio');
  assert.equal(manifest.display, 'standalone');
  const index = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  assert.ok(index.includes('interactive-widget=resizes-content'), 'keyboard resizes the layout on Android');
  const server = http.createServer((req, res) => {
    const rel = (req.url || '/').split('?')[0].replace(/^\/+/, '') || 'index.html';
    const file = path.join(distDir, rel);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.end(fs.readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  try {
    for (const p of ['/', '/manifest.webmanifest', '/sw.js']) {
      assert.equal((await fetch(`http://127.0.0.1:${port}${p}`)).status, 200);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
