/**
 * IndexedDB storage for device-only data: guest-mode notes/folders and local
 * version history. Every function degrades gracefully (never throws).
 */
const DB_NAME = 'folio_local_db';
const DB_VERSION = 1;
const KV = 'kv';
const VERSIONS = 'versions';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
      if (!db.objectStoreNames.contains(VERSIONS)) {
        const store = db.createObjectStore(VERSIONS, { keyPath: 'id' });
        store.createIndex('pageId', 'pageId', { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('Failed to open local database'));
    req.onblocked = () => reject(new Error('Local database blocked'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await openDb();
    const tx = db.transaction(KV, 'readonly');
    return (await requestToPromise(tx.objectStore(KV).get(key))) as T | undefined;
  } catch {
    try {
      const raw = localStorage.getItem(`folio_kv_${key}`);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined;
    }
  }
}

/** Returns true when the value was persisted. */
export async function kvSet<T>(key: string, value: T): Promise<boolean> {
  try {
    const db = await openDb();
    const tx = db.transaction(KV, 'readwrite');
    tx.objectStore(KV).put(value, key);
    await txDone(tx);
    return true;
  } catch {
    try {
      localStorage.setItem(`folio_kv_${key}`, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
}

export interface VersionRecord {
  id: string;
  pageId: string;
  ts: number;
  title: string;
  html: string;
  reason: string;
}

export async function versionsForPage(pageId: string): Promise<VersionRecord[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(VERSIONS, 'readonly');
    const list = (await requestToPromise(tx.objectStore(VERSIONS).index('pageId').getAll(pageId))) as VersionRecord[];
    return list.sort((a, b) => b.ts - a.ts);
  } catch {
    return [];
  }
}

export async function putVersion(record: VersionRecord, keepPerPage: number): Promise<void> {
  try {
    const db = await openDb();
    const existing = await versionsForPage(record.pageId);
    const tx = db.transaction(VERSIONS, 'readwrite');
    const store = tx.objectStore(VERSIONS);
    store.put(record);
    const all = [record, ...existing].sort((a, b) => b.ts - a.ts);
    for (const old of all.slice(keepPerPage)) store.delete(old.id);
    await txDone(tx);
  } catch {
    // Version history is best-effort.
  }
}

export async function deleteVersionsForPage(pageId: string): Promise<void> {
  try {
    const db = await openDb();
    const existing = await versionsForPage(pageId);
    const tx = db.transaction(VERSIONS, 'readwrite');
    for (const v of existing) tx.objectStore(VERSIONS).delete(v.id);
    await txDone(tx);
  } catch {
    // Ignore
  }
}

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {
    // Ignore
  }
  return false;
}
