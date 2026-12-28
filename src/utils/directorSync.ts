import type {
  AcademyDB,
  InstitutionLevel,
  WorkspaceSummary,
} from '../types/academy';
import { deduplicateStudentRollNumbers } from './academyLogic';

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

export type LoginPlatformMode = 'desktop-director' | 'mobile-member';

export const DEFAULT_DIRECTOR_FILTER_MODE: DirectorAccountMode = 'online';

export const SYSTEM_GENERATED_OFFLINE_IDS = new Set<string>([
  DEFAULT_OFFLINE_DIR_IDS.north,
  DEFAULT_OFFLINE_DIR_IDS.south,
  'WS-771733-WGY',
  'ws_my06nxzl_lo58',
]);

export function resolveLoginPlatformMode(opts: {
  isDesktopApp?: boolean;
  search?: string;
}): LoginPlatformMode {
  if (opts.isDesktopApp) return 'desktop-director';
  const rawSearch = (opts.search || '').trim();
  if (rawSearch) {
    try {
      const params = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch : `?${rawSearch}`);
      if (params.get('desktop') === '1' || params.get('mode') === 'desktop') {
        return 'desktop-director';
      }
    } catch {
      // ignore malformed query string
    }
  }
  return 'mobile-member';
}

export function formatDirectorDirectorySummary(opts: {
  total: number;
  online: number;
  offline: number;
  activeWorkspaceId?: string;
}): { title: string; badge: string } {
  const title = `App Directory · Online & Offline Directors (${opts.total} · ${opts.online} online · ${opts.offline} offline)`;
  const badge = opts.activeWorkspaceId
    ? `${opts.activeWorkspaceId} · Online + Offline`
    : 'Online + Offline';
  return { title, badge };
}

function isSystemGeneratedFakeOfflineWorkspace(id: string, ws: Partial<AcademyDB> | undefined): boolean {
  if (!SYSTEM_GENERATED_OFFLINE_IDS.has(id)) return false;
  if (!ws) return true;
  const dir = (ws.users || []).find((u) => u.role === 'director');
  const uname = (dir?.username || '').trim().toLowerCase();
  const dirName = (dir?.name || '').trim().toLowerCase();
  const academy = (ws.securityConfig?.academyName || '').trim().toLowerCase();
  if (id === DEFAULT_OFFLINE_DIR_IDS.north || id === DEFAULT_OFFLINE_DIR_IDS.south) {
    if (uname === 'offline_north' || uname === 'offline_south') return true;
    if (academy === 'offline campus north' || academy === 'offline campus south') return true;
  }
  if (id === 'WS-771733-WGY') {
    if ((uname === 'director' && dirName === 'academy director') || academy === 'bfa academy') {
      return true;
    }
  }
  if (id === 'ws_my06nxzl_lo58') {
    if ((uname === 'tariqdir' && dirName === 'tariq director') || academy === 'swat model campus') {
      return true;
    }
  }
  return false;
}

/**
 * Strips unmodified system-generated demo offline directors so only real
 * Director accounts created by the user appear in the Offline list.
 */
export function removeSystemGeneratedOfflineDirectors(
  workspaces: Record<string, AcademyDB>
): { workspaces: Record<string, AcademyDB>; removedCount: number; changed: boolean } {
  const next: Record<string, AcademyDB> = {};
  let removedCount = 0;
  for (const [id, ws] of Object.entries(workspaces || {})) {
    if (isSystemGeneratedFakeOfflineWorkspace(id, ws)) {
      removedCount += 1;
      continue;
    }
    next[id] = ws;
  }
  return { workspaces: next, removedCount, changed: removedCount > 0 };
}

/**
 * Deprecated no-op kept temporarily only for backward compatibility with older callers.
 * Never injects fake system-generated directors into real workspaces.
 */
export function ensureTwoOfflineDirectors(
  workspaces: Record<string, AcademyDB>
): { workspaces: Record<string, AcademyDB>; addedCount: number; changed: boolean } {
  const cleaned = removeSystemGeneratedOfflineDirectors(workspaces);
  return { workspaces: cleaned.workspaces, addedCount: 0, changed: cleaned.changed };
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

export interface ProgrammerDirectoryCampusInput {
  workspaceId: string;
  academyName: string;
  institutionLevel: InstitutionLevel;
  directorName: string;
  directorUsername: string;
  totalStudents: number;
  hasOnlineAccount?: boolean;
  cloudSchoolId?: string;
  accountMode?: 'online' | 'offline';
}

export interface ReconciledProgrammerDirectorStatus<
  T extends ProgrammerDirectoryCampusInput = ProgrammerDirectoryCampusInput,
> {
  campus: T;
  accountMode: 'online' | 'offline';
  publishedInCloudDirectory: boolean;
  cloudSchoolId: string;
}

export interface ReconciledProgrammerDirectory<
  T extends ProgrammerDirectoryCampusInput = ProgrammerDirectoryCampusInput,
> {
  rows: ReconciledProgrammerDirectorStatus<T>[];
  cloudOnlyEntries: OnlineDirectorDirectoryEntry[];
  totalCount: number;
  onlineCount: number;
  offlineCount: number;
  cloudOnlyCount: number;
}

/**
 * Reconciles local desktop campuses against live/cached Cloud App Directory entries
 * so the Programmer Console clearly shows which Directors are Online vs Offline
 * in the App Directory (including cloud-only Online Directors not yet present locally).
 */
export function reconcileProgrammerDirectorDirectory<
  T extends ProgrammerDirectoryCampusInput,
>(params: {
  campuses: T[];
  onlineDirectory: OnlineDirectorDirectoryEntry[];
  filter?: DirectorAccountMode;
  search?: string;
}): ReconciledProgrammerDirectory<T> {
  const campuses = Array.isArray(params.campuses) ? params.campuses : [];
  const onlineDirectory = Array.isArray(params.onlineDirectory) ? params.onlineDirectory : [];
  const filter: DirectorAccountMode = params.filter || 'all';
  const query = (params.search || '').trim().toLowerCase();

  const entryByKey = new Map<string, OnlineDirectorDirectoryEntry>();
  for (const entry of onlineDirectory) {
    if (!entry || !entry.id) continue;
    entryByKey.set(entry.id.trim(), entry);
    if (entry.cloudSchoolId && entry.cloudSchoolId.trim()) {
      entryByKey.set(entry.cloudSchoolId.trim(), entry);
    }
  }

  const matchedEntryIds = new Set<string>();
  const allRows: ReconciledProgrammerDirectorStatus<T>[] = campuses.map((campus) => {
    const wsKey = (campus.workspaceId || '').trim();
    const cloudKey = (campus.cloudSchoolId || '').trim();
    const matched = (wsKey && entryByKey.get(wsKey)) || (cloudKey && entryByKey.get(cloudKey)) || undefined;
    if (matched) {
      matchedEntryIds.add(matched.id);
    }
    const resolvedCloudId =
      matched?.cloudSchoolId?.trim() || cloudKey || '';
    const isOnline = Boolean(
      matched ||
        campus.accountMode === 'online' ||
        campus.hasOnlineAccount === true ||
        cloudKey.length > 0
    );
    return {
      campus,
      accountMode: isOnline ? 'online' : 'offline',
      publishedInCloudDirectory: Boolean(matched),
      cloudSchoolId: resolvedCloudId,
    };
  });

  const seenCloudIds = new Set<string>();
  const allCloudOnlyEntries: OnlineDirectorDirectoryEntry[] = [];
  for (const entry of onlineDirectory) {
    if (!entry || !entry.id) continue;
    if (matchedEntryIds.has(entry.id) || seenCloudIds.has(entry.id)) continue;
    seenCloudIds.add(entry.id);
    allCloudOnlyEntries.push(entry);
  }

  const localOnlineCount = allRows.filter((r) => r.accountMode === 'online').length;
  const offlineCount = allRows.length - localOnlineCount;
  const cloudOnlyCount = allCloudOnlyEntries.length;
  const onlineCount = localOnlineCount + cloudOnlyCount;
  const totalCount = onlineCount + offlineCount;

  const filteredRows = allRows.filter((r) => {
    if (filter !== 'all' && r.accountMode !== filter) return false;
    if (!query) return true;
    return [
      r.campus.academyName,
      r.campus.directorName,
      r.campus.directorUsername,
      r.campus.institutionLevel,
      r.campus.workspaceId,
      r.cloudSchoolId,
      r.accountMode,
    ]
      .join(' ')
      .toLowerCase()
      .includes(query);
  });

  const filteredCloudOnly =
    filter === 'offline'
      ? []
      : allCloudOnlyEntries.filter((entry) => {
          if (!query) return true;
          return [
            entry.academyName,
            entry.directorName,
            entry.directorUsername,
            entry.institutionLevel,
            entry.id,
            entry.cloudSchoolId,
            'online cloud',
          ]
            .join(' ')
            .toLowerCase()
            .includes(query);
        });

  return {
    rows: filteredRows,
    cloudOnlyEntries: filteredCloudOnly,
    totalCount,
    onlineCount,
    offlineCount,
    cloudOnlyCount,
  };
}

