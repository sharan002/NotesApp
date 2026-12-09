# Folio

A notes app for web and phone. It works offline, syncs through Firebase, and has a full rich-text editor, so there are no blocks to manage.

## What it does

**Writing**
- Headings, bold, italic, underline, strikethrough, sub- and superscript, text colour, highlight, font size and alignment.
- Bulleted, numbered and nested lists, and checklists.
- Tables (resizable, merge and split cells), quotes, code blocks and dividers.
- Images, PDFs, audio and other files.
- Links to websites and to other pages.

**Shortcuts and menus**
- Type `/` for the insert menu.
- Type `@` for dates, reminders and links to pages.

**Copy and paste**
- Formatting from Word, Google Docs and web pages is kept.
- Markdown is converted when pasted.
- `Ctrl+Shift+V` pastes plain text.
- Copied text keeps its bullets and checkboxes.

**Editing tools**
- Find and replace (`Ctrl+F` / `Ctrl+H`).
- Word count, version history, read-only lock and print or save as PDF.
- Export to Word (.doc), Markdown, HTML and text.

**Organising**
- Folders inside folders, pages inside pages, favorites and a password-locked Secret folder.
- Drag and drop to nest or reorder, or use **Move to…** on phones.
- Trash with restore.
- Templates and Today's journal.

**Reminders**
- Set reminders on pages, with notifications and snooze.

**Saving and backup**
- Offline-first, with a crash-safe save: every edit is mirrored to device storage until the cloud confirms it.
- Import from .txt, .md, .html, .docx and .zip.
- A full backup and restore in one .zip, attachments included.

## Develop

```bash
npm install
npm run dev          # http://localhost:3000
```

## Test

```bash
npm run lint         # TypeScript
npm run build        # production build (PWA)
npm test             # unit + integration tests (storage, editor schema, markdown, folders, import/export/backup)
npx playwright install chromium   # once
npm run test:e2e     # browser tests (desktop + phone) against the production build
npm run test:all     # everything
```

## Deploy

```bash
firebase deploy --only firestore:rules   # required once for folders-inside-folders
firebase deploy --only hosting
```

## Where data lives

- **Signed in:** pages and folders are stored in Firestore under `users/{uid}`, with an offline cache. Attachments are kept in chunks in Firestore and cached in IndexedDB.
- **Guest:** everything is stored in IndexedDB on the device. Signing in offers to copy these notes to the account.
- **Version history:** snapshots are stored in IndexedDB on each device.
- **Backups:** use *Settings → Download backup* regularly and keep the file somewhere safe.
