/** Automatic page snapshots ("Version history"), kept on this device. */
import { createSafeId } from '../types/workspace';
import { putVersion, versionsForPage, type VersionRecord } from './localDb';

const SNAPSHOT_INTERVAL_MS = 10 * 60 * 1000;
const KEEP_PER_PAGE = 80;
const lastSnapshot = new Map<string, { ts: number; html: string }>();

export async function snapshotPage(
  pageId: string,
  title: string,
  html: string,
  reason: 'auto' | 'before-restore' | 'manual' | 'before-remote-change' | 'opened',
  force = false
): Promise<void> {
  if (!html || html === '<p></p>') return;
  const now = Date.now();
  let last = lastSnapshot.get(pageId);
  if (!last) {
    const existing = await versionsForPage(pageId);
    if (existing[0]) {
      last = { ts: existing[0].ts, html: existing[0].html };
      lastSnapshot.set(pageId, last);
    }
  }
  if (last && last.html === html) return;
  if (!force && last && now - last.ts < SNAPSHOT_INTERVAL_MS) return;
  const record: VersionRecord = { id: createSafeId('ver'), pageId, ts: now, title, html, reason };
  lastSnapshot.set(pageId, { ts: now, html });
  await putVersion(record, KEEP_PER_PAGE);
}

export { versionsForPage };
export type { VersionRecord };
