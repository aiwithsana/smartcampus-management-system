import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, BOOTSTRAP_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../firebase';
import type { SoftwareUpdateRelease } from '../types/academy';

export const CLOUD_UPDATES_COLLECTION = 'softwareUpdates';
const MAX_CLOUD_UPDATES_QUERY = 25;

/**
 * Pure helper: validate and normalize an imported or auto-detected update manifest JSON.
 */
export function validateUpdateManifest(raw: unknown): { ok: true; manifest: SoftwareUpdateRelease } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Update manifest must be a valid JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const title = String(obj.title || '').trim().slice(0, 160);
  const summary = String(obj.summary || '').trim().slice(0, 600);
  const version = String(obj.version || '').trim().slice(0, 40);

  if (!title || !summary || !version) {
    return { ok: false, error: 'Update manifest must include version, title, and summary.' };
  }

  const nowMs = Date.now();
  const releasedAt =
    typeof obj.releasedAt === 'number' && Number.isFinite(obj.releasedAt) && obj.releasedAt > 0
      ? Math.floor(obj.releasedAt)
      : nowMs;

  const dateRaw = String(obj.date || new Date(releasedAt).toISOString().slice(0, 10)).slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : new Date(releasedAt).toISOString().slice(0, 10);

  const rawKey = String(obj.featureKey || title)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 100);
  const featureKey = rawKey || 'software_update';

  const rawDetails = Array.isArray(obj.details)
    ? obj.details.map((d) => String(d || '').trim().slice(0, 260)).filter(Boolean)
    : typeof obj.details === 'string'
    ? obj.details
        .split(/\r?\n/)
        .map((d) => d.replace(/^[-*•]\s*/, '').trim().slice(0, 260))
        .filter(Boolean)
    : [];
  const details = (rawDetails.length > 0 ? rawDetails : [summary]).slice(0, 25);

  const rawId = String(obj.id || `UPD-${releasedAt.toString(36).toUpperCase()}`)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
  const id = rawId || `UPD-${releasedAt.toString(36).toUpperCase()}`;

  const sourceHashRaw = typeof obj.sourceHash === 'string' ? obj.sourceHash.trim() : '';
  const sourceHash = /^[a-fA-F0-9]{6,128}$/.test(sourceHashRaw) ? sourceHashRaw : undefined;

  return {
    ok: true,
    manifest: {
      id,
      version,
      date,
      title,
      featureKey,
      summary,
      details,
      releasedAt,
      ...(sourceHash ? { sourceHash } : {}),
    },
  };
}

/**
 * Pure helper: merge local LAN/server releases with online Firestore cloud releases.
 * Deduplicates by ID (prefers richer entry with sourceHash/details) and sorts newest first.
 */
export function mergeSoftwareUpdates(
  localUpdates: SoftwareUpdateRelease[],
  cloudUpdates: SoftwareUpdateRelease[]
): SoftwareUpdateRelease[] {
  const byId = new Map<string, SoftwareUpdateRelease>();
  for (const item of [...(localUpdates || []), ...(cloudUpdates || [])]) {
    if (!item || !item.id || !item.title) continue;
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      continue;
    }
    byId.set(item.id, {
      ...prev,
      ...item,
      details:
        Array.isArray(item.details) && item.details.length >= (prev.details?.length || 0)
          ? item.details
          : prev.details,
      sourceHash: item.sourceHash || prev.sourceHash,
    });
  }
  return Array.from(byId.values())
    .sort((a, b) => Number(b.releasedAt || 0) - Number(a.releasedAt || 0))
    .slice(0, 50);
}

/**
 * Broadcast an approved software update release online via Firebase Firestore
 * so every other online installed device receives the update notification automatically.
 * Only works when the owner is online and signed in with verified global admin Google account.
 */
export async function publishUpdateToCloud(
  release: SoftwareUpdateRelease
): Promise<{ broadcasted: boolean; reason?: string }> {
  const user = auth.currentUser;
  if (!user) {
    return {
      broadcasted: false,
      reason: `Saved locally. Sign in with Google (${BOOTSTRAP_ADMIN_EMAIL}) while online to auto-send to all other devices.`,
    };
  }
  if (!user.emailVerified) {
    return {
      broadcasted: false,
      reason: 'Saved locally. Verify your Google email before broadcasting updates online.',
    };
  }
  if ((user.email || '').trim().toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    return {
      broadcasted: false,
      reason: `Saved locally. Only ${BOOTSTRAP_ADMIN_EMAIL} can broadcast updates online to all devices.`,
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      broadcasted: false,
      reason: 'Saved locally while offline. Reconnect to internet and broadcast from Programmer Console to notify remote devices.',
    };
  }

  const validated = validateUpdateManifest(release);
  if (validated.ok === false) {
    return { broadcasted: false, reason: validated.error };
  }
  const clean = validated.manifest;
  const docPath = `${CLOUD_UPDATES_COLLECTION}/${clean.id}`;

  try {
    await setDoc(doc(db, CLOUD_UPDATES_COLLECTION, clean.id), {
      id: clean.id,
      version: clean.version,
      date: clean.date,
      title: clean.title,
      featureKey: clean.featureKey,
      summary: clean.summary,
      details: clean.details,
      releasedAt: clean.releasedAt,
      ...(clean.sourceHash ? { sourceHash: clean.sourceHash } : {}),
      active: true,
      publishedBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { broadcasted: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('offline') || msg.toLowerCase().includes('unavailable')) {
      return {
        broadcasted: false,
        reason: 'Internet unavailable right now — saved on this laptop and ready to broadcast once online.',
      };
    }
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

/**
 * Subscribe to online software update notifications from Firestore (bounded query, zero composite index needed).
 * Gate on verified Firebase Auth session to match Zero-Trust Firestore rules and Spark quota limits.
 */
export function subscribeCloudSoftwareUpdates(
  onUpdates: (releases: SoftwareUpdateRelease[]) => void,
  onError?: (error: unknown) => void
): () => void {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return () => {};
  }

  const liveQuery = query(
    collection(db, CLOUD_UPDATES_COLLECTION),
    where('active', '==', true),
    limit(MAX_CLOUD_UPDATES_QUERY)
  );

  return onSnapshot(
    liveQuery,
    (snapshot) => {
      const releases: SoftwareUpdateRelease[] = [];
      snapshot.forEach((docSnap) => {
        const res = validateUpdateManifest({ id: docSnap.id, ...docSnap.data() });
        if (res.ok) {
          releases.push(res.manifest);
        }
      });
      releases.sort((a, b) => b.releasedAt - a.releasedAt);
      onUpdates(releases);
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.toLowerCase().includes('offline') || msg.toLowerCase().includes('unavailable')) {
        return;
      }
      handleFirestoreError(error, OperationType.LIST, CLOUD_UPDATES_COLLECTION);
    }
  );
}
