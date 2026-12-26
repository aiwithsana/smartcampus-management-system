import type {
  AcademyDB,
  InstitutionLevel,
  WorkspaceSummary,
} from '../types/academy';
import {
  createSeedDB,
  deduplicateStudentRollNumbers,
  registerDirectorMasterAccount,
} from './academyLogic';

export type DirectorAccountMode = 'all' | 'online' | 'offline';

export const ONLINE_DIRECTORS_CACHE_KEY = 'bfaOnlineDirectorsDirectory_v1';
export const DEFAULT_OFFLINE_DIR_IDS = {
  north: 'WS-OFFLINE-NORTH',
  south: 'WS-OFFLINE-SOUTH',
} as const;

export interface OnlineDirectorDirectoryEntry {
  id: string;
  academyName: string;
  directorName: string;
  directorUsername: string;
  institutionLevel: InstitutionLevel;
  studentCount: number;
  hasOnlineAccount: true;
  cloudSchoolId: string;
  updatedAt: number;
}

export function classifyWorkspaceAccountMode(
  wsDb: Partial<AcademyDB> | null | undefined,
  explicitCloudSchoolId?: string
): 'online' | 'offline' {
  if (explicitCloudSchoolId && explicitCloudSchoolId.trim()) return 'online';
  const cfg = wsDb?.securityConfig;
  if (cfg?.hasOnlineAccount === true) return 'online';
  if (typeof cfg?.cloudSchoolId === 'string' && cfg.cloudSchoolId.trim().length > 0) {
    return 'online';
  }
  return 'offline';
}

export function filterWorkspacesByAccountMode<T extends { accountMode?: 'online' | 'offline'; hasOnlineAccount?: boolean }>(
  workspaces: T[],
  mode: DirectorAccountMode
): T[] {
  const list = Array.isArray(workspaces) ? workspaces : [];
  if (mode === 'all') return list;
  return list.filter((ws) => {
    const resolved = ws.accountMode || (ws.hasOnlineAccount ? 'online' : 'offline');
    return resolved === mode;
  });
}

function getRecordTimestamp(item: unknown): number {
  if (!item || typeof item !== 'object') return 0;
  const rec = item as Record<string, unknown>;
  const raw = rec.updatedAt ?? rec.createdAt ?? rec.date ?? rec.timestamp;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (raw && typeof raw === 'object' && typeof (raw as { toMillis?: () => number }).toMillis === 'function') {
    try {
      return Number((raw as { toMillis: () => number }).toMillis()) || 0;
    } catch {
      return 0;
    }
  }
  return 0;
}

/**
 * Fast O(N) bidirectional ID-keyed merge between offline and online record lists.
 * - Preserves unique records created in EITHER offline or online mode.
 * - When an ID exists on both sides, picks the newer timestamp (ties favor `preferred` = 'online').
 */
export function mergeRecordListsById<T extends { id: string }>(
  offlineList: T[] | undefined,
  onlineList: T[] | undefined,
  preferred: 'online' | 'offline' = 'online'
): T[] {
  const map = new Map<string, T>();
  const first = preferred === 'online' ? offlineList || [] : onlineList || [];
  const second = preferred === 'online' ? onlineList || [] : offlineList || [];

  for (const item of first) {
    if (item && item.id) {
      map.set(item.id, item);
    }
  }
  for (const item of second) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      continue;
    }
    const existingTs = getRecordTimestamp(existing);
    const incomingTs = getRecordTimestamp(item);
    if (incomingTs >= existingTs) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

/**
 * Lossless fast two-way merge for a Director who has both an offline workspace and an online cloud account.
 * Data entered offline is retained when opening online, and data entered online is retained when turning offline.
 */
export function mergeDirectorDatabases(
  offlineDb: AcademyDB,
  onlineDb: AcademyDB,
  opts?: { cloudSchoolId?: string; preferred?: 'online' | 'offline' }
): AcademyDB {
  const pref = opts?.preferred ?? 'online';
  const base = pref === 'online' ? onlineDb : offlineDb;
  const secondary = pref === 'online' ? offlineDb : onlineDb;

  const mergedStudents = deduplicateStudentRollNumbers(
    mergeRecordListsById(offlineDb.students, onlineDb.students, pref)
  );

  const mergedClasses = Array.from(
    new Set([...(base.classes || []), ...(secondary.classes || [])].filter(Boolean))
  );
  const mergedFeeTypes = Array.from(
    new Set([...(base.feeTypes || []), ...(secondary.feeTypes || [])].filter(Boolean))
  );

  const resolvedSchoolId =
    opts?.cloudSchoolId ||
    onlineDb.securityConfig?.cloudSchoolId ||
    offlineDb.securityConfig?.cloudSchoolId ||
    '';

  const resolvedAcademyName =
    base.securityConfig?.academyName &&
    !/^(smartcampus|smartcampus management system)$/i.test(base.securityConfig.academyName.trim())
      ? base.securityConfig.academyName
      : secondary.securityConfig?.academyName || base.securityConfig?.academyName || 'SmartCampus';

  return {
    ...base,
    students: mergedStudents,
    guardians: mergeRecordListsById(offlineDb.guardians, onlineDb.guardians, pref),
    admissions: mergeRecordListsById(offlineDb.admissions, onlineDb.admissions, pref),
    subjects: mergeRecordListsById(offlineDb.subjects, onlineDb.subjects, pref),
    attendance: mergeRecordListsById(offlineDb.attendance, onlineDb.attendance, pref),
    fees: mergeRecordListsById(offlineDb.fees, onlineDb.fees, pref),
    expenses: mergeRecordListsById(offlineDb.expenses, onlineDb.expenses, pref),
    exams: mergeRecordListsById(offlineDb.exams, onlineDb.exams, pref),
    results: mergeRecordListsById(offlineDb.results, onlineDb.results, pref),
    staff: mergeRecordListsById(offlineDb.staff, onlineDb.staff, pref),
    staffAttendance: mergeRecordListsById(offlineDb.staffAttendance, onlineDb.staffAttendance, pref),
    timetable: mergeRecordListsById(offlineDb.timetable, onlineDb.timetable, pref),
    notices: mergeRecordListsById(offlineDb.notices, onlineDb.notices, pref),
    staffTasks: mergeRecordListsById(offlineDb.staffTasks, onlineDb.staffTasks, pref),
    gateLogs: mergeRecordListsById(offlineDb.gateLogs, onlineDb.gateLogs, pref),
    biometricProfiles: mergeRecordListsById(offlineDb.biometricProfiles, onlineDb.biometricProfiles, pref),
    biometricLogs: mergeRecordListsById(offlineDb.biometricLogs, onlineDb.biometricLogs, pref),
    salaryRecords: mergeRecordListsById(offlineDb.salaryRecords, onlineDb.salaryRecords, pref),
    users: mergeRecordListsById(offlineDb.users, onlineDb.users, pref),
    securityLogs: mergeRecordListsById(offlineDb.securityLogs, onlineDb.securityLogs, pref).slice(0, 120),
    classes: mergedClasses.length > 0 ? mergedClasses : base.classes,
    feeTypes: mergedFeeTypes.length > 0 ? mergedFeeTypes : base.feeTypes,
    feeStructures: mergeRecordListsById(
      (offlineDb.feeStructures || []).map((r, i) => ({
        id: String(r.name || `FS-${i}`),
        row: r,
      })),
      (onlineDb.feeStructures || []).map((r, i) => ({
        id: String(r.name || `FS-${i}`),
        row: r,
      })),
      pref
    ).map((wrapped) => wrapped.row),
    securityConfig: {
      ...base.securityConfig,
      academyName: resolvedAcademyName,
      directorRegistered: true,
      hasOnlineAccount: Boolean(
        resolvedSchoolId ||
          onlineDb.securityConfig?.hasOnlineAccount ||
          offlineDb.securityConfig?.hasOnlineAccount
      ),
      ...(resolvedSchoolId ? { cloudSchoolId: resolvedSchoolId } : {}),
      lastSyncedAt: Date.now(),
    },
  };
}

/**
 * Generates the two default Offline Director workspaces so offline campuses
 * are always available right out of the box without any cloud account.
 */
export function buildDefaultOfflineDirectors(now = new Date()): Record<string, AcademyDB> {
  const northSeed = createSeedDB(now, {
    directorRegistered: true,
    emptyRecords: false,
    academyName: 'Offline Campus North',
    institutionLevel: 'school',
  });
  const northRes = registerDirectorMasterAccount(northSeed, {
    academyName: 'Offline Campus North',
    directorName: 'Tariq Mahmood (Offline)',
    username: 'offline_north',
    password: 'offline123',
    phone: '0300-1100221',
    institutionLevel: 'school',
  });
  northRes.db.securityConfig.hasOnlineAccount = false;
  delete northRes.db.securityConfig.cloudSchoolId;
  northRes.db.securityConfig.directorDesktopOnly = false;

  const southSeed = createSeedDB(now, {
    directorRegistered: true,
    emptyRecords: false,
    academyName: 'Offline Campus South',
    institutionLevel: 'college',
  });
  const southRes = registerDirectorMasterAccount(southSeed, {
    academyName: 'Offline Campus South',
    directorName: 'Ayesha Siddiqui (Offline)',
    username: 'offline_south',
    password: 'offline123',
    phone: '0300-1100222',
    institutionLevel: 'college',
  });
  southRes.db.securityConfig.hasOnlineAccount = false;
  delete southRes.db.securityConfig.cloudSchoolId;
  southRes.db.securityConfig.directorDesktopOnly = false;

  return {
    [DEFAULT_OFFLINE_DIR_IDS.north]: northRes.db,
    [DEFAULT_OFFLINE_DIR_IDS.south]: southRes.db,
  };
}

/**
 * Idempotently guarantees that at least two Offline Director workspaces exist locally
 * without overwriting user edits or any Online Director accounts.
 */
export function ensureTwoOfflineDirectors(
  workspaces: Record<string, AcademyDB>,
  now = new Date()
): { workspaces: Record<string, AcademyDB>; addedCount: number; changed: boolean } {
  const existingEntries = Object.entries(workspaces || {});
  const offlineCount = existingEntries.filter(([, ws]) => classifyWorkspaceAccountMode(ws) === 'offline').length;
  if (offlineCount >= 2) {
    return { workspaces, addedCount: 0, changed: false };
  }

  const defaults = buildDefaultOfflineDirectors(now);
  const next: Record<string, AcademyDB> = { ...workspaces };
  let addedCount = 0;

  for (const [id, db] of Object.entries(defaults)) {
    if (offlineCount + addedCount >= 2) break;
    if (!next[id]) {
      next[id] = db;
      addedCount += 1;
    }
  }

  return { workspaces: next, addedCount, changed: addedCount > 0 };
}

export function buildOnlineDirectoryEntry(
  id: string,
  wsDb: AcademyDB,
  cloudSchoolId: string
): OnlineDirectorDirectoryEntry {
  const dir = (wsDb.users || []).find((u) => u.role === 'director');
  return {
    id,
    academyName: wsDb.securityConfig?.academyName || 'SmartCampus Online',
    directorName: dir?.name || 'Director',
    directorUsername: dir?.username || 'director',
    institutionLevel: wsDb.securityConfig?.institutionLevel || 'all',
    studentCount: Array.isArray(wsDb.students) ? wsDb.students.length : 0,
    hasOnlineAccount: true,
    cloudSchoolId,
    updatedAt: Date.now(),
  };
}

export function loadCachedOnlineDirectory(): OnlineDirectorDirectoryEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(ONLINE_DIRECTORS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is OnlineDirectorDirectoryEntry =>
        Boolean(x && typeof x.id === 'string' && typeof x.academyName === 'string')
    );
  } catch {
    return [];
  }
}

export function saveCachedOnlineDirectory(entries: OnlineDirectorDirectoryEntry[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const clean = entries
      .filter((x) => Boolean(x && x.id))
      .map((x) => ({
        id: x.id,
        academyName: x.academyName,
        directorName: x.directorName,
        directorUsername: x.directorUsername,
        institutionLevel: x.institutionLevel || 'all',
        studentCount: Number(x.studentCount) || 0,
        hasOnlineAccount: true as const,
        cloudSchoolId: x.cloudSchoolId || x.id,
        updatedAt: Number(x.updatedAt) || Date.now(),
      }));
    window.localStorage.setItem(ONLINE_DIRECTORS_CACHE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Merges live workspace summaries with cached/cloud Online Director entries so
 * Online Directors always appear under the Online filter even on mobile/offline startup.
 */
export function mergeWorkspaceSummariesWithOnlineDirectory(
  localSummaries: WorkspaceSummary[],
  onlineDirectory: OnlineDirectorDirectoryEntry[],
  disabledMap?: Record<string, boolean>,
  lockedMap?: Record<string, { lockedUntil: number }>
): WorkspaceSummary[] {
  const byId = new Map<string, WorkspaceSummary>();
  for (const ws of localSummaries) {
    byId.set(ws.id, ws);
  }
  const now = Date.now();
  for (const entry of onlineDirectory) {
    const existing = byId.get(entry.id);
    if (existing) {
      byId.set(entry.id, {
        ...existing,
        hasOnlineAccount: true,
        cloudSchoolId: entry.cloudSchoolId || existing.cloudSchoolId || entry.id,
        accountMode: 'online',
        studentCount: Math.max(existing.studentCount, entry.studentCount || 0),
      });
    } else {
      const govKey = entry.directorUsername
        ? `${entry.id}::${entry.directorUsername.toLowerCase()}`
        : entry.id;
      const disabled = Boolean(disabledMap?.[entry.id] || disabledMap?.[govKey]);
      const lockRec = lockedMap?.[entry.id] || lockedMap?.[govKey];
      const locked = Boolean(lockRec && lockRec.lockedUntil > now);
      byId.set(entry.id, {
        id: entry.id,
        academyName: entry.academyName,
        institutionLevel: entry.institutionLevel || 'all',
        directorName: entry.directorName,
        directorUsername: entry.directorUsername,
        studentCount: entry.studentCount || 0,
        disabled,
        locked,
        hasOnlineAccount: true,
        cloudSchoolId: entry.cloudSchoolId || entry.id,
        accountMode: 'online',
      });
    }
  }
  return Array.from(byId.values());
}
