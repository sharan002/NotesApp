import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { describeError, toast } from './toast';

// Use the current hosting domain as authDomain so the redirect sign-in flow is
// same-origin (needed on mobile / installed PWA where third-party storage is blocked).
const host = typeof window !== 'undefined' ? window.location.hostname : '';
const authDomain =
  host.endsWith('.web.app') || host.endsWith('.firebaseapp.com')
    ? host
    : firebaseConfig.authDomain;

const app = getApps().length
  ? getApp()
  : initializeApp({ ...firebaseConfig, authDomain });

let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = firestoreInstance;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

/**
 * Logs a Firestore failure and tells the user, without throwing. Background sync
 * errors must never crash the app; the local copy of the note is kept.
 */
export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): void {
  const code = (error as { code?: string } | null)?.code || '';
  console.error('Firestore error', { operationType, path, code, error });
  if (code.includes('unavailable') || code.includes('cancelled')) return;
  toast.error(describeError(error));
}
