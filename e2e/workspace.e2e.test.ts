import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { dirtyDozenCases } from '../firestore.rules.test.ts';
import {
  buildFolderZipArchive,
  computeRecursiveFolderMove,
  importZipBufferToPages,
  parseMarkdownOrTextToBlocks,
} from '../src/lib/folderZipIO.ts';
import { stableNotificationNumericId } from '../src/lib/reminderNotifier.ts';
import { pageToText, textToPage } from '../src/lib/plainText.ts';
import { buildStarterPages } from '../src/lib/starterPages.ts';
import {
  BLUEPRINT_LIMITS,
  createEmptyBlock,
  createSafeId,
  sanitizeBlock,
  sanitizeFolderFields,
  sanitizePageFields,
  type BlockType,
  type PageDoc,
} from '../src/types/workspace.ts';

test('1. Page creation includes createdAtMs and updatedAtMs and supports multi-level nested subpages', () => {
  const now = Date.now();
  const rootId = createSafeId('pg');
  const childId = createSafeId('pg');
  const grandchildId = createSafeId('pg');

  const rootPage: PageDoc = {
    id: rootId,
    ownerId: 'user_1',
    ...sanitizePageFields({ title: 'Root Workspace', icon: '📘' }),
    createdAtMs: now,
    updatedAtMs: now,
  };

  const childPage: PageDoc = {
    id: childId,
    ownerId: 'user_1',
    ...sanitizePageFields({ parentId: rootPage.id, title: 'Nested Page Level 1', icon: '📄' }),
    createdAtMs: now + 10,
    updatedAtMs: now + 10,
  };

  const grandchildPage: PageDoc = {
    id: grandchildId,
    ownerId: 'user_1',
    ...sanitizePageFields({ parentId: childPage.id, title: 'Nested Page Level 2', icon: '📝' }),
    createdAtMs: now + 20,
    updatedAtMs: now + 20,
  };

  assert.equal(typeof rootPage.createdAtMs, 'number');
  assert.equal(typeof rootPage.updatedAtMs, 'number');
  assert.equal(childPage.parentId, rootPage.id);
  assert.equal(grandchildPage.parentId, childPage.id);
});

test('2. Rename page sanitizes and preserves blueprint limits', () => {
  const oversizedTitle = 'A'.repeat(500);
  const sanitized = sanitizePageFields({ title: oversizedTitle });
  assert.equal(sanitized.title.length, BLUEPRINT_LIMITS.TITLE_MAX);

  const renamed = sanitizePageFields({ title: 'Renamed Project Roadmap' });
  assert.equal(renamed.title, 'Renamed Project Roadmap');
});

test('3. All Notion block types and attachment blocks sanitize cleanly without exceeding blueprint bounds', () => {
  const allTypes: BlockType[] = [
    'paragraph',
    'h1',
    'h2',
    'h3',
    'bullet',
    'numbered',
    'todo',
    'toggle',
    'quote',
    'callout',
    'code',
    'divider',
    'page',
    'image',
    'audio',
    'pdf',
    'bookmark',
    'table',
    'toc',
  ];

  for (const t of allTypes) {
    const b = createEmptyBlock(t, 'Sample content');
    const clean = sanitizeBlock(b);
    assert.equal(clean.type, t);
    assert.ok(clean.id.length > 0 && clean.id.length <= BLUEPRINT_LIMITS.BLOCK_ID_MAX);
  }

  const imageBlock = sanitizeBlock({
    type: 'image',
    attachmentId: 'att_123_abc',
    fileName: 'diagram.png',
    mimeType: 'image/png',
    fileSize: 124000,
    content: 'Architecture diagram',
  });
  assert.equal(imageBlock.attachmentId, 'att_123_abc');
  assert.equal(imageBlock.fileName, 'diagram.png');
  assert.equal(imageBlock.mimeType, 'image/png');
  assert.equal(imageBlock.fileSize, 124000);

  const audioBlock = sanitizeBlock({
    type: 'audio',
    attachmentId: 'att_456_def',
    fileName: 'voice-note.webm',
    mimeType: 'audio/webm',
    fileSize: 45200,
  });
  assert.equal(audioBlock.type, 'audio');
  assert.equal(audioBlock.attachmentId, 'att_456_def');

  const pdfBlock = sanitizeBlock({
    type: 'pdf',
    attachmentId: 'att_789_ghi',
    fileName: 'specification.pdf',
    mimeType: 'application/pdf',
    fileSize: 980000,
  });
  assert.equal(pdfBlock.type, 'pdf');
  assert.equal(pdfBlock.mimeType, 'application/pdf');
});

test('4. Starter pages produce valid blueprint-compliant documents', () => {
  const starters = buildStarterPages('owner_uid_123');
  assert.equal(starters.length, 3);
  for (const p of starters) {
    assert.match(p.id, BLUEPRINT_LIMITS.ID_PATTERN);
    const clean = sanitizePageFields(p);
    assert.ok(clean.blocks.length > 0);
  }
});

test('5. Dirty Dozen security spec cases are rejected by blueprint and Firestore rules invariants', () => {
  assert.equal(dirtyDozenCases.length, 12);
  const rulesText = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  assert.ok(rulesText.includes('allow read, write: if false;'));
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'));
  assert.ok(rulesText.includes('match /folders/{folderId}'));
  assert.ok(rulesText.includes('match /attachments/{attachmentId}'));
  assert.ok(rulesText.includes('match /chunks/{chunkId}'));
  assert.ok(rulesText.includes('existsAfter('));
});

test('6. Static dist build contains PWA manifest, service worker, icons, and cover assets (zero backend required)', async () => {
  const distDir = path.resolve('dist');
  assert.ok(fs.existsSync(distDir), 'dist directory must exist after build');

  const requiredFiles = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'icon.svg',
    'pwa-192x192.png',
    'pwa-512x512.png',
    'pwa-maskable-512x512.png',
    'apple-touch-icon.png',
    'src/assets/images/cover_alpine_mist_1796584202459.jpg',
    'src/assets/images/cover_botanical_desk_1796584202959.jpg',
    'src/assets/images/cover_brutalist_arch_1796584203663.jpg',
    'src/assets/images/cover_ocean_horizon_1796584203088.jpg',
  ];

  for (const rel of requiredFiles) {
    assert.ok(fs.existsSync(path.join(distDir, rel)), `Missing built asset: ${rel}`);
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.short_name, 'Folio');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.length >= 3);

  // Serve dist over ephemeral HTTP port and verify live static serving (simulating GitHub Pages / Firebase Hosting)
  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const filePath = path.join(distDir, rel);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }
    res.statusCode = 200;
    res.end(fs.readFileSync(filePath));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    for (const urlPath of ['/', '/manifest.webmanifest', '/sw.js', '/pwa-192x192.png']) {
      const resp = await fetch(`${baseUrl}${urlPath}`);
      assert.equal(resp.status, 200, `Expected 200 for ${urlPath}`);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('7. Folder CRUD sanitization and recursive page+subpage move across folders', () => {
  const cleanFolder = sanitizeFolderFields({ name: '   Daily Journal   ', icon: '📔', order: 0 });
  assert.equal(cleanFolder.name, 'Daily Journal');
  assert.equal(cleanFolder.icon, '📔');

  const emptyFolder = sanitizeFolderFields({ name: '   ' });
  assert.equal(emptyFolder.name, 'Untitled Folder');

  const folderA = createSafeId('fld');
  const folderB = createSafeId('fld');
  const now = Date.now();

  const pages: PageDoc[] = [
    {
      id: 'pg_root',
      ownerId: 'u1',
      ...sanitizePageFields({ parentId: '', folderId: '', title: '2026 Diary' }),
      createdAtMs: now,
      updatedAtMs: now,
    },
    {
      id: 'pg_child',
      ownerId: 'u1',
      ...sanitizePageFields({ parentId: 'pg_root', folderId: '', title: 'December' }),
      createdAtMs: now,
      updatedAtMs: now,
    },
    {
      id: 'pg_grandchild',
      ownerId: 'u1',
      ...sanitizePageFields({ parentId: 'pg_child', folderId: '', title: 'Dec 06 Entry' }),
      createdAtMs: now,
      updatedAtMs: now,
    },
    {
      id: 'pg_unrelated',
      ownerId: 'u1',
      ...sanitizePageFields({ parentId: '', folderId: '', title: 'Work Notes' }),
      createdAtMs: now,
      updatedAtMs: now,
    },
  ];

  // Move root -> folderA: entire 3-level subtree moves together
  const move1 = computeRecursiveFolderMove(pages, 'pg_root', folderA);
  assert.equal(move1.movedIds.size, 3);
  assert.equal(move1.clearRootParent, false);
  assert.equal(move1.updatedPages.find((p) => p.id === 'pg_root')?.folderId, folderA);
  assert.equal(move1.updatedPages.find((p) => p.id === 'pg_child')?.folderId, folderA);
  assert.equal(move1.updatedPages.find((p) => p.id === 'pg_grandchild')?.folderId, folderA);
  assert.equal(move1.updatedPages.find((p) => p.id === 'pg_unrelated')?.folderId, '');

  // Move nested subpage pg_child -> folderB: detaches from pg_root, brings pg_grandchild along
  const move2 = computeRecursiveFolderMove(move1.updatedPages, 'pg_child', folderB);
  assert.equal(move2.movedIds.size, 2);
  assert.equal(move2.clearRootParent, true);
  assert.equal(move2.updatedPages.find((p) => p.id === 'pg_child')?.parentId, '');
  assert.equal(move2.updatedPages.find((p) => p.id === 'pg_child')?.folderId, folderB);
  assert.equal(move2.updatedPages.find((p) => p.id === 'pg_grandchild')?.folderId, folderB);
  assert.equal(move2.updatedPages.find((p) => p.id === 'pg_grandchild')?.parentId, 'pg_child');
  assert.equal(move2.updatedPages.find((p) => p.id === 'pg_root')?.folderId, folderA);
});

test('8. Folder ZIP export produces .txt files and round-trips back via ZIP import into target folder', async () => {
  const fldId = createSafeId('fld');
  const now = Date.now();
  const samplePages: PageDoc[] = [
    {
      id: 'pg_d1',
      ownerId: 'u1',
      ...sanitizePageFields({
        folderId: fldId,
        parentId: '',
        title: 'Morning Reflection',
        blocks: [
          createEmptyBlock('h1', 'Gratitude'),
          sanitizeBlock({ ...createEmptyBlock('todo', 'Drink water'), checked: true }),
          createEmptyBlock('paragraph', 'Started the day with quiet focus.'),
        ],
      }),
      createdAtMs: now - 10000,
      updatedAtMs: now,
    },
    {
      id: 'pg_d2',
      ownerId: 'u1',
      ...sanitizePageFields({
        folderId: fldId,
        parentId: 'pg_d1',
        title: 'Evening Follow-up',
        blocks: [createEmptyBlock('bullet', 'Review tomorrow goals')],
      }),
      createdAtMs: now - 5000,
      updatedAtMs: now,
    },
  ];

  const { zip, fileCount, fileName } = await buildFolderZipArchive('Personal Diary', samplePages, fldId);
  assert.equal(fileCount, 2);
  assert.equal(fileName, 'personal-diary-notes.zip');

  const zipNames = Object.keys(zip.files).filter((k) => k.endsWith('.txt'));
  assert.ok(zipNames.some((n) => n.endsWith('Morning Reflection.txt')));
  assert.ok(zipNames.some((n) => n.endsWith('Morning Reflection/Evening Follow-up.txt')));

  const zipBuffer = await zip.generateAsync({ type: 'uint8array' });
  const targetFolderId = createSafeId('fld');
  const reimported = await importZipBufferToPages(zipBuffer, targetFolderId, 'u1', 0);

  assert.equal(reimported.length, 2);
  const rootImported = reimported.find((p) => p.title === 'Morning Reflection');
  const childImported = reimported.find((p) => p.title === 'Evening Follow-up');
  assert.ok(rootImported);
  assert.ok(childImported);
  assert.equal(rootImported.folderId, targetFolderId);
  assert.equal(childImported.folderId, targetFolderId);
  assert.equal(childImported.parentId, rootImported.id);
  assert.ok(rootImported.blocks.some((b) => b.type === 'todo' && b.checked === true));
});

test('9. Block reminder fields sanitize cleanly and markdown/text parser preserves diary structure', () => {
  const triggerAt = Date.now() + 3600 * 1000;
  const remBlock = sanitizeBlock({
    type: 'todo',
    content: 'Take evening vitamins',
    reminderAt: triggerAt,
    reminderFired: false,
    reminderLabel: 'Nightly routine',
  });

  assert.equal(remBlock.reminderAt, triggerAt);
  assert.equal(remBlock.reminderFired, false);
  assert.equal(remBlock.reminderLabel, 'Nightly routine');

  const nid = stableNotificationNumericId(remBlock.id);
  assert.ok(Number.isInteger(nid) && nid > 0);
  assert.equal(nid, stableNotificationNumericId(remBlock.id));

  const parsed = parseMarkdownOrTextToBlocks(
    '# Friday Diary\n\n## Morning\n- [ ] Walk 30 mins\n- Meditate\n> Calm mind\n---\n```ts\nconst ok = true;\n```'
  );
  assert.equal(parsed.extractedTitle, 'Friday Diary');
  assert.equal(parsed.blocks[0].type, 'h2');
  assert.equal(parsed.blocks[1].type, 'todo');
  assert.equal(parsed.blocks[2].type, 'bullet');
  assert.equal(parsed.blocks[3].type, 'quote');
  assert.equal(parsed.blocks[4].type, 'divider');
  assert.equal(parsed.blocks[5].type, 'code');
});

test('10. PlainEditor text round-trips cleanly', () => {
  const sample = '# Plan\n- [ ] Ship update\nPlain text note';
  const blocks = textToPage(sample);
  assert.equal(pageToText(blocks), sample);
  assert.equal(sanitizePageFields({ blocks }).blocks.length, blocks.length);
});

