/**
 * Crash-safe outbox. Every unsynced edit is mirrored synchronously into
 * localStorage, and removed only after the server (or local database)
 * confirmed it. If the tab crashes, the phone kills the app, or the battery
 * dies, the edit is recovered on the next launch.
 */
export interface OutboxEntry {
  title?: string;
  html?: string;
  ts: number;
}

type OutboxMap = Record<string, OutboxEntry>;

const PREFIX = 'folio_outbox_v1_';

function key(scope: string) {
  return `${PREFIX}${scope}`;
}

export function readOutbox(scope: string): OutboxMap {
  try {
    const raw = localStorage.getItem(key(scope));
    const parsed = raw ? (JSON.parse(raw) as OutboxMap) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeOutbox(scope: string, map: OutboxMap): boolean {
  try {
    if (Object.keys(map).length === 0) localStorage.removeItem(key(scope));
    else localStorage.setItem(key(scope), JSON.stringify(map));
    return true;
  } catch {
    return false;
  }
}

/** Returns false if the browser refused to store it (storage full). */
export function outboxPut(scope: string, pageId: string, patch: { title?: string; html?: string }): boolean {
  const map = readOutbox(scope);
  const prev = map[pageId];
  map[pageId] = {
    ...prev,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.html !== undefined ? { html: patch.html } : {}),
    ts: Date.now(),
  };
  return writeOutbox(scope, map);
}

/** Removes the entry if it was not modified after `ifNotNewerThan`. */
export function outboxRemove(scope: string, pageId: string, ifNotNewerThan?: number) {
  const map = readOutbox(scope);
  const entry = map[pageId];
  if (!entry) return;
  if (ifNotNewerThan !== undefined && entry.ts > ifNotNewerThan) return;
  delete map[pageId];
  writeOutbox(scope, map);
}

export function outboxClear(scope: string) {
  writeOutbox(scope, {});
}
