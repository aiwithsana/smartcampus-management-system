import { type FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  type Auth,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  initializeAuth,
} from 'firebase/auth';
import {
  doc,
  type Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const BOOTSTRAP_ADMIN_EMAIL = 'manymadsanaullah@gmail.com';
export const FIREBASE_CONSOLE_AUTH_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;
export const FIREBASE_CONSOLE_AUTH_SETTINGS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;
export const FIREBASE_CONSOLE_DB_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

const app: FirebaseApp = getApps().find((a) => a.name === '[DEFAULT]') || initializeApp(firebaseConfig);

const FIRESTORE_TRANSPORT_SETTINGS = {
  experimentalForceLongPolling: true,
  experimentalLongPollingOptions: { timeoutSeconds: 25 },
} as const;

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        ...FIRESTORE_TRANSPORT_SETTINGS,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      // Fallback for restricted/private mobile browsers or iframes where IndexedDB is unavailable
      return initializeFirestore(
        app,
        {
          ...FIRESTORE_TRANSPORT_SETTINGS,
          localCache: memoryLocalCache(),
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

// CRITICAL: Explicit firestoreDatabaseId always passed so we never connect to unprovisioned (default).
export const db: Firestore = createFirestoreClient();
export const auth: Auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function getSecondaryAuth(): Auth {
  const existing = getApps().find((a) => a.name === 'bfa-staff-provisioner');
  const secApp = existing || initializeApp(firebaseConfig, 'bfa-staff-provisioner');
  try {
    return initializeAuth(secApp, { persistence: inMemoryPersistence });
  } catch {
    return getAuth(secApp);
  }
}

export type FirebaseConnectionState = 'checking' | 'connected' | 'offline';

function isOfflineConnectivityError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    msg.includes('the client is offline') ||
    msg.includes('network-request-failed') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror')
  );
}

export async function testConnection(): Promise<FirebaseConnectionState> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'offline';
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return 'connected';
  } catch (error) {
    if (isOfflineConnectivityError(error)) {
      // Retry once after brief cold-start settle window before falling back to offline cache mode
      await new Promise((resolve) => setTimeout(resolve, 1200));
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
        return 'connected';
      } catch (retryError) {
        if (isOfflineConnectivityError(retryError)) {
          console.warn('Firestore server unreachable — running in local/offline cache mode.');
          return 'offline';
        }
        return 'connected';
      }
    }
    return 'connected';
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    msg.includes('Quota exceeded') ||
    msg.includes('Free daily') ||
    msg.includes('resource-exhausted')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const msg = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: isQuotaExceededError(error)
      ? `${msg} (Free tier daily quota resets at midnight Pacific Time. Upgrade info only if needed: ${FIREBASE_CONSOLE_DB_URL})`
      : msg,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
