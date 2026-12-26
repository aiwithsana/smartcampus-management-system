import type { InstitutionLevel } from '../types/academy';

export const DEFAULT_AI_STUDIO_SOURCE_URL =
  'https://ais-pre-hn5f6jctfwmvx57ixn6jvm-81351217523.asia-southeast1.run.app';

export const AI_STUDIO_SOURCE_URLS_STORAGE_KEY = 'bfa_aistudio_source_urls_v1';

/**
 * Normalizes a list or delimiter-separated string of AI Studio chat URLs.
 * Deduplicates by canonical origin + pathname and keeps only http/https URLs.
 */
export function normalizeAiStudioSourceUrls(
  input: string[] | string | null | undefined,
  fallbackOrigin?: string
): string[] {
  const rawList: string[] = [];
  if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === 'string') {
        rawList.push(...item.split(/[\r\n,;]+/));
      }
    }
  } else if (typeof input === 'string') {
    rawList.push(...input.split(/[\r\n,;]+/));
  }
  if (fallbackOrigin && typeof fallbackOrigin === 'string') {
    rawList.push(fallbackOrigin);
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of rawList) {
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
      // Strip query/hash so the base app URL polls /api/updates/latest-source-changes cleanly
      const canonical = `${parsed.origin}${parsed.pathname === '/' ? '' : parsed.pathname}`.replace(/\/+$/, '');
      const key = canonical.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(canonical);
      }
    } catch {
      // Ignore malformed URLs
    }
  }
  return result;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host === '0.0.0.0' || host === '::1' || host.endsWith('.localhost')) {
    return true;
  }
  // IPv6 private/link-local ranges
  if (host.includes(':')) {
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:') || host === '::') {
      return true;
    }
    const v4Mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (v4Mapped) {
      return isPrivateOrLoopbackHost(v4Mapped[1]);
    }
    return false;
  }
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b, c, d] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true;
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

/**
 * Validates that a remote update URL is a safe public http/https endpoint
 * (blocks loopback, link-local, and private network addresses).
 */
export function isSafeRemoteUpdateUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(String(urlStr || '').trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function compareSemver(a: string | undefined, b: string | undefined): number {
  const parse = (v: string | undefined): [number, number, number] => {
    const m = String(v || '0.0.0').trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
    if (!m) return [0, 0, 0];
    return [Number(m[1] || 0), Number(m[2] || 0), Number(m[3] || 0)];
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export interface RemoteUpdateCandidate<T extends { releasedAt?: number; version?: string; sourceHash?: string }> {
  sourceUrl: string;
  manifest: T;
  changedFiles?: string[];
  alreadyPackaged?: boolean;
}

/**
 * Picks the newest update package across multiple AI Studio chat URLs.
 * Prefers newer releasedAt timestamps, breaking ties with higher semver version.
 */
export function selectNewestRemoteCandidate<
  T extends { releasedAt?: number; version?: string; sourceHash?: string }
>(candidates: Array<RemoteUpdateCandidate<T>>): RemoteUpdateCandidate<T> | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  let best = candidates[0];
  for (let i = 1; i < candidates.length; i += 1) {
    const curr = candidates[i];
    const verCmp = compareSemver(curr.manifest?.version, best.manifest?.version);
    const currTime = Number(curr.manifest?.releasedAt || 0);
    const bestTime = Number(best.manifest?.releasedAt || 0);
    if (currTime > bestTime || (currTime === bestTime && verCmp > 0)) {
      best = curr;
    }
  }
  return best;
}

/**
 * Strict per-workspace Director lookup for update password verification.
 * NEVER falls back to mainDb or any other workspace, so a Director from one
 * institution can never unlock updates using another Director's password.
 */
export function findStrictWorkspaceDirector<U extends { role?: string }>(
  workspaces: Record<string, { users?: U[] } | undefined> | null | undefined,
  requestedWorkspaceId: string | null | undefined
): { workspaceKey: string; director: U } | null {
  const wsId = String(requestedWorkspaceId || '').trim();
  if (!wsId || !workspaces || typeof workspaces !== 'object') return null;
  if (!Object.prototype.hasOwnProperty.call(workspaces, wsId)) return null;
  const targetDb = workspaces[wsId];
  if (!targetDb || !Array.isArray(targetDb.users)) return null;
  const director = targetDb.users.find((u) => u && u.role === 'director');
  if (!director) return null;
  return { workspaceKey: wsId, director };
}

export interface LoginWorkspaceLike {
  id: string;
  academyName: string;
  directorName: string;
  directorUsername: string;
  studentCount: number;
  institutionLevel?: InstitutionLevel;
  disabled?: boolean;
  locked?: boolean;
  hasOnlineAccount?: boolean;
  cloudSchoolId?: string;
  accountMode?: 'online' | 'offline';
}

/**
 * Filters login workspace accounts by the chosen Education Level and optional search text.
 * When level is 'all', all Director accounts are returned (subject to search query).
 * When level is 'school' | 'college' | 'university', only matching Directors are returned.
 */
export function filterWorkspacesByLevelAndQuery<T extends LoginWorkspaceLike>(
  workspaces: T[],
  level: InstitutionLevel,
  query: string
): T[] {
  const list = Array.isArray(workspaces) ? workspaces : [];
  const levelFiltered =
    level === 'all'
      ? list
      : list.filter((ws) => (ws.institutionLevel || 'all') === level);
  const q = String(query || '').trim().toLowerCase();
  if (!q) return levelFiltered;
  return levelFiltered.filter((ws) =>
    [ws.academyName, ws.directorName, ws.directorUsername, ws.institutionLevel || '']
      .join(' ')
      .toLowerCase()
      .includes(q)
  );
}
