import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { toast } from './toast';
import { BLUEPRINT_LIMITS, createSafeId } from '../types/workspace';

export type AttachmentKind = 'image' | 'audio' | 'pdf';

export interface StoredAttachmentResult {
  attachmentId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  objectUrl: string;
}

interface LocalIdbRecord {
  id: string;
  kind: AttachmentKind;
  fileName: string;
  mimeType: string;
  size: number;
  blob: Blob;
  createdAtMs: number;
}

const memoryUrlCache = new Map<string, string>();

const IDB_NAME = 'folio_attachments_db';
const IDB_STORE = 'attachments';
const CHUNK_CHAR_SIZE = 480000; // ~360 KB binary per Firestore chunk doc

function openAttachmentDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(IDB_STORE)) {
        database.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

async function putLocalBlob(record: LocalIdbRecord): Promise<void> {
  try {
    const database = await openAttachmentDb();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-fatal if IndexedDB is restricted
  }
}

export async function getLocalBlobRecord(id: string): Promise<LocalIdbRecord | null> {
  try {
    const database = await openAttachmentDb();
    return await new Promise<LocalIdbRecord | null>((resolve, reject) => {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve((req.result as LocalIdbRecord) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function deleteLocalBlobRecord(id: string): Promise<void> {
  try {
    const database = await openAttachmentDb();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function compressImageIfNeeded(file: File | Blob, fileName: string): Promise<{
  blob: Blob;
  mimeType: string;
  fileName: string;
}> {
  const mime = file.type || 'image/png';
  // Keep small images, SVG, and GIF untouched
  if (file.size <= 220 * 1024 || mime === 'image/svg+xml' || mime === 'image/gif') {
    return { blob: file, mimeType: mime, fileName };
  }

  try {
    const bitmapUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = bitmapUrl;
    });
    URL.revokeObjectURL(bitmapUrl);

    const maxDim = 1600;
    let { width, height } = img;
    if (width > maxDim || height > maxDim) {
      const scale = Math.min(maxDim / width, maxDim / height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { blob: file, mimeType: mime, fileName };
    ctx.drawImage(img, 0, 0, width, height);

    const outMime = 'image/jpeg';
    const compressed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), outMime, 0.84)
    );
    if (compressed && compressed.size < file.size) {
      return { blob: compressed, mimeType: outMime, fileName };
    }
  } catch {
    // Fallback to original blob
  }

  return { blob: file, mimeType: mime, fileName };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function saveAttachment(params: {
  uid: string | null;
  pageId: string;
  kind: AttachmentKind;
  file: File | Blob;
  fileName: string;
}): Promise<StoredAttachmentResult> {
  const { uid, pageId, kind } = params;
  let workingBlob: Blob = params.file;
  let mimeType = params.file.type || (kind === 'pdf' ? 'application/pdf' : kind === 'audio' ? 'audio/webm' : 'image/png');
  let fileName = (params.fileName || `attachment_${Date.now()}`).slice(0, BLUEPRINT_LIMITS.FILE_NAME_MAX);

  if (kind === 'image') {
    const optimized = await compressImageIfNeeded(params.file, fileName);
    workingBlob = optimized.blob;
    mimeType = optimized.mimeType;
    fileName = optimized.fileName;
  }

  if (workingBlob.size > BLUEPRINT_LIMITS.MAX_ATTACHMENT_BYTES) {
    throw new Error('File is larger than 6.5 MB. Please choose a smaller file.');
  }

  const attachmentId = createSafeId('att');
  await putLocalBlob({
    id: attachmentId,
    kind,
    fileName,
    mimeType,
    size: workingBlob.size,
    blob: workingBlob,
    createdAtMs: Date.now(),
  });

  const objectUrl = URL.createObjectURL(workingBlob);
  memoryUrlCache.set(attachmentId, objectUrl);

  if (uid) {
    queueCloudUpload({ uid, pageId, attachmentId, kind, fileName, mimeType }, workingBlob);
  }

  return {
    attachmentId,
    fileName,
    mimeType,
    fileSize: workingBlob.size,
    objectUrl,
  };
}

// ---------------------------------------------------------------------------
// Background cloud upload (never blocks the editor; survives app restarts)
// ---------------------------------------------------------------------------

interface PendingUpload {
  uid: string;
  pageId: string;
  attachmentId: string;
  kind: AttachmentKind;
  fileName: string;
  mimeType: string;
}

const PENDING_KEY = 'folio_pending_uploads_v1';

function readPending(): PendingUpload[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePending(list: PendingUpload[]) {
  try {
    if (list.length === 0) localStorage.removeItem(PENDING_KEY);
    else localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {
    // Ignore
  }
}

const inFlightUploads = new Set<string>();

function queueCloudUpload(item: PendingUpload, blob?: Blob) {
  const list = readPending().filter((p) => p.attachmentId !== item.attachmentId);
  list.push(item);
  writePending(list);
  void runUpload(item, blob);
}

async function runUpload(item: PendingUpload, inMemoryBlob?: Blob): Promise<void> {
  if (inFlightUploads.has(item.attachmentId)) return;
  inFlightUploads.add(item.attachmentId);
  try {
    const rec = await getLocalBlobRecord(item.attachmentId);
    const blob = rec?.blob || inMemoryBlob;
    if (!blob) {
      writePending(readPending().filter((p) => p.attachmentId !== item.attachmentId));
      return;
    }
    await uploadBlobToFirestore({
      uid: item.uid,
      pageId: item.pageId,
      attachmentId: item.attachmentId,
      kind: item.kind,
      fileName: rec?.fileName || item.fileName,
      mimeType: rec?.mimeType || item.mimeType,
      blob,
      onQueued: () => {
        writePending(readPending().filter((p) => p.attachmentId !== item.attachmentId));
      },
    });
  } catch (error) {
    console.warn('Attachment upload failed', error);
    toast.error(`Couldn't upload "${item.fileName}" to the cloud. It is still saved on this device.`);
  } finally {
    inFlightUploads.delete(item.attachmentId);
  }
}

/** Re-starts uploads that were interrupted (e.g. the app was closed mid-upload). */
export function resumePendingUploads(uid: string) {
  for (const item of readPending()) {
    if (item.uid === uid) void runUpload(item);
  }
}

export async function uploadBlobToFirestore(params: {
  uid: string;
  pageId: string;
  attachmentId: string;
  kind: AttachmentKind;
  fileName: string;
  mimeType: string;
  blob: Blob;
  /** Called once all writes are queued locally (they survive restarts from then on). */
  onQueued?: () => void;
}): Promise<void> {
  const { uid, pageId, attachmentId, kind, fileName, mimeType, blob } = params;
  const base64 = await blobToBase64(blob);
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += CHUNK_CHAR_SIZE) {
    chunks.push(base64.slice(i, i + CHUNK_CHAR_SIZE));
  }
  if (chunks.length === 0) chunks.push('');
  if (chunks.length > 20) {
    throw new Error('File is too large to sync.');
  }

  // Firestore limits one request to 10 MiB, so write the chunks in several batches.
  const CHUNKS_PER_BATCH = 8;
  const commits: Promise<void>[] = [];
  for (let start = 0; start < chunks.length; start += CHUNKS_PER_BATCH) {
    const batch = writeBatch(db);
    if (start === 0) {
      batch.set(doc(db, 'users', uid, 'attachments', attachmentId), {
        id: attachmentId,
        ownerId: uid,
        pageId,
        kind,
        fileName: (fileName || 'attachment').slice(0, BLUEPRINT_LIMITS.FILE_NAME_MAX),
        mimeType: (mimeType || 'application/octet-stream').slice(0, BLUEPRINT_LIMITS.MIME_TYPE_MAX),
        size: blob.size,
        chunkCount: chunks.length,
        createdAt: serverTimestamp(),
      });
    }
    chunks.slice(start, start + CHUNKS_PER_BATCH).forEach((chunkData, offset) => {
      const index = start + offset;
      const chunkId = `chunk_${index}`;
      batch.set(doc(db, 'users', uid, 'attachments', attachmentId, 'chunks', chunkId), {
        id: chunkId,
        ownerId: uid,
        attachmentId,
        index,
        data: chunkData,
        createdAt: serverTimestamp(),
      });
    });
    commits.push(batch.commit());
  }
  params.onQueued?.();
  await Promise.all(commits);
}

export async function loadAttachmentUrl(params: {
  uid: string | null;
  attachmentId: string;
  fallbackMimeType?: string;
}): Promise<{ url: string; fileName?: string; mimeType?: string } | null> {
  const { uid, attachmentId, fallbackMimeType } = params;
  const cachedMem = memoryUrlCache.get(attachmentId);
  if (cachedMem) {
    return { url: cachedMem };
  }

  const localRecord = await getLocalBlobRecord(attachmentId);
  if (localRecord) {
    const url = URL.createObjectURL(localRecord.blob);
    memoryUrlCache.set(attachmentId, url);
    return { url, fileName: localRecord.fileName, mimeType: localRecord.mimeType };
  }

  if (!uid) return null;

  const attPath = `users/${uid}/attachments/${attachmentId}`;
  try {
    const metaSnap = await getDoc(doc(db, 'users', uid, 'attachments', attachmentId));
    if (!metaSnap.exists()) return null;
    const meta = metaSnap.data();

    const chunksSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'attachments', attachmentId, 'chunks'),
        orderBy('index', 'asc'),
        limit(20)
      )
    );

    const parts: string[] = [];
    chunksSnap.forEach((c) => {
      const d = c.data();
      if (typeof d.data === 'string') parts.push(d.data);
    });

    const fullBase64 = parts.join('');
    const mimeType = String(meta.mimeType || fallbackMimeType || 'application/octet-stream');
    const fileName = String(meta.fileName || 'attachment');
    const blob = base64ToBlob(fullBase64, mimeType);

    await putLocalBlob({
      id: attachmentId,
      kind: (meta.kind as AttachmentKind) || 'image',
      fileName,
      mimeType,
      size: blob.size,
      blob,
      createdAtMs: Date.now(),
    });

    const url = URL.createObjectURL(blob);
    memoryUrlCache.set(attachmentId, url);
    return { url, fileName, mimeType };
  } catch (error) {
    console.warn(`Could not load attachment ${attPath}`, error);
    return null;
  }
}

export async function removeAttachment(uid: string | null, attachmentId: string): Promise<void> {
  const existingUrl = memoryUrlCache.get(attachmentId);
  if (existingUrl) {
    URL.revokeObjectURL(existingUrl);
    memoryUrlCache.delete(attachmentId);
  }
  await deleteLocalBlobRecord(attachmentId);

  if (!uid) return;
  const attPath = `users/${uid}/attachments/${attachmentId}`;
  try {
    const chunksSnap = await getDocs(
      query(collection(db, 'users', uid, 'attachments', attachmentId, 'chunks'), limit(20))
    );
    const batch = writeBatch(db);
    chunksSnap.forEach((c) => batch.delete(c.ref));
    batch.delete(doc(db, 'users', uid, 'attachments', attachmentId));
    await batch.commit();
  } catch {
    // Fallback single doc delete
    try {
      await deleteDoc(doc(db, 'users', uid, 'attachments', attachmentId));
    } catch (error) {
      console.warn(`Could not delete attachment ${attPath}`, error);
    }
  }
}
