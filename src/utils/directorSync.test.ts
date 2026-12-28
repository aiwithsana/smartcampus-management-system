import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedDB, registerDirectorMasterAccount } from './academyLogic';
import {
  buildOnlineDirectoryEntry,
  classifyWorkspaceAccountMode,
  DEFAULT_DIRECTOR_FILTER_MODE,
  DEFAULT_OFFLINE_DIR_IDS,
  ensureTwoOfflineDirectors,
  filterWorkspacesByAccountMode,
  formatDirectorDirectorySummary,
  mergeDirectorDatabases,
  mergeRecordListsById,
  mergeWorkspaceSummariesWithOnlineDirectory,
  reconcileProgrammerDirectorDirectory,
  removeSystemGeneratedOfflineDirectors,
  resolveLoginPlatformMode,
} from './directorSync';

function makeRealDirectorDb(opts: { academyName: string; directorName: string; username: string }) {
  const seed = createSeedDB(new Date('2026-01-10T00:00:00Z'), {
    directorRegistered: true,
    emptyRecords: true,
    academyName: opts.academyName,
  });
  return registerDirectorMasterAccount(seed, {
    academyName: opts.academyName,
    directorName: opts.directorName,
    username: opts.username,
    password: 'password123',
    phone: '0300-1234567',
    institutionLevel: 'school',
  }).db;
}

test('DEFAULT_DIRECTOR_FILTER_MODE defaults to online', () => {
  assert.equal(DEFAULT_DIRECTOR_FILTER_MODE, 'online');
});

test('resolveLoginPlatformMode separates Desktop Director-only vs APK Member-only', () => {
  assert.equal(resolveLoginPlatformMode({ isDesktopApp: true, search: '' }), 'desktop-director');
  assert.equal(resolveLoginPlatformMode({ isDesktopApp: false, search: '' }), 'mobile-member');
  assert.equal(resolveLoginPlatformMode({ isDesktopApp: false, search: '?desktop=1' }), 'desktop-director');
  assert.equal(resolveLoginPlatformMode({ isDesktopApp: false, search: '?mode=desktop' }), 'desktop-director');
  assert.equal(resolveLoginPlatformMode({ isDesktopApp: false, search: '?tab=login' }), 'mobile-member');
});

test('formatDirectorDirectorySummary formats App Directory header and campus badge', () => {
  const meta = formatDirectorDirectorySummary({
    total: 5,
    online: 3,
    offline: 2,
    activeWorkspaceId: 'PIA-1991',
  });
  assert.equal(
    meta.title,
    'App Directory · Online & Offline Directors (5 · 3 online · 2 offline)'
  );
  assert.equal(meta.badge, 'PIA-1991 · Online + Offline');
});

test('classifyWorkspaceAccountMode detects online vs offline accounts accurately', () => {
  const baseDb = makeRealDirectorDb({
    academyName: 'My Real Academy',
    directorName: 'Sanaullah Khan',
    username: 'sanaullah',
  });

  assert.equal(classifyWorkspaceAccountMode(baseDb), 'offline');
  assert.equal(classifyWorkspaceAccountMode(baseDb, 'SCH-CLOUD-1'), 'online');

  const flaggedOnline = {
    ...baseDb,
    securityConfig: { ...baseDb.securityConfig, hasOnlineAccount: true },
  };
  assert.equal(classifyWorkspaceAccountMode(flaggedOnline), 'online');

  const linkedCloudId = {
    ...baseDb,
    securityConfig: { ...baseDb.securityConfig, cloudSchoolId: 'SCH-001' },
  };
  assert.equal(classifyWorkspaceAccountMode(linkedCloudId), 'online');
});

test('filterWorkspacesByAccountMode filters all, online, and offline workspaces', () => {
  const items = [
    { id: '1', accountMode: 'online' as const, hasOnlineAccount: true },
    { id: '2', accountMode: 'offline' as const, hasOnlineAccount: false },
    { id: '3', hasOnlineAccount: false },
    { id: '4', hasOnlineAccount: true },
  ];

  assert.deepEqual(
    filterWorkspacesByAccountMode(items, 'all').map((x) => x.id),
    ['1', '2', '3', '4']
  );
  assert.deepEqual(
    filterWorkspacesByAccountMode(items, 'online').map((x) => x.id),
    ['1', '4']
  );
  assert.deepEqual(
    filterWorkspacesByAccountMode(items, 'offline').map((x) => x.id),
    ['2', '3']
  );
});

test('removeSystemGeneratedOfflineDirectors removes fake demo directors and preserves real user accounts', () => {
  const fakeNorth = makeRealDirectorDb({
    academyName: 'Offline Campus North',
    directorName: 'Tariq Mahmood (Offline)',
    username: 'offline_north',
  });
  const fakeSouth = makeRealDirectorDb({
    academyName: 'Offline Campus South',
    directorName: 'Ayesha Siddiqui (Offline)',
    username: 'offline_south',
  });
  const defaultBfa = makeRealDirectorDb({
    academyName: 'BFA Academy',
    directorName: 'Academy Director',
    username: 'director',
  });
  const defaultSwat = makeRealDirectorDb({
    academyName: 'Swat Model Campus',
    directorName: 'Tariq Director',
    username: 'tariqdir',
  });
  const realCampus = makeRealDirectorDb({
    academyName: 'My Real Offline School',
    directorName: 'Real Director',
    username: 'real_dir',
  });

  const cleaned = removeSystemGeneratedOfflineDirectors({
    [DEFAULT_OFFLINE_DIR_IDS.north]: fakeNorth,
    [DEFAULT_OFFLINE_DIR_IDS.south]: fakeSouth,
    'WS-771733-WGY': defaultBfa,
    ws_my06nxzl_lo58: defaultSwat,
    'PIA-1991': realCampus,
  });

  assert.equal(cleaned.changed, true);
  assert.equal(cleaned.removedCount, 4);
  assert.deepEqual(Object.keys(cleaned.workspaces), ['PIA-1991']);

  // Deprecated ensureTwoOfflineDirectors never injects fake directors anymore
  const afterDeprecated = ensureTwoOfflineDirectors({});
  assert.equal(afterDeprecated.addedCount, 0);
  assert.deepEqual(Object.keys(afterDeprecated.workspaces), []);
});

test('mergeRecordListsById performs fast O(N) union and resolves ties by newer timestamp', () => {
  const offline = [
    { id: 'A', name: 'Offline Only', updatedAt: 1000 },
    { id: 'B', name: 'Edited Offline Newer', updatedAt: 5000 },
    { id: 'C', name: 'Old Offline Copy', updatedAt: 1000 },
  ];
  const online = [
    { id: 'B', name: 'Stale Online Copy', updatedAt: 2000 },
    { id: 'C', name: 'Edited Online Newer', updatedAt: 9000 },
    { id: 'D', name: 'Online Only', updatedAt: 3000 },
  ];

  const merged = mergeRecordListsById(offline, online, 'online');
  const byId = new Map(merged.map((r) => [r.id, r]));

  assert.equal(merged.length, 4);
  assert.equal(byId.get('A')?.name, 'Offline Only');
  assert.equal(byId.get('B')?.name, 'Edited Offline Newer');
  assert.equal(byId.get('C')?.name, 'Edited Online Newer');
  assert.equal(byId.get('D')?.name, 'Online Only');
});

test('mergeDirectorDatabases preserves records added offline when going online and vice versa', () => {
  const offlineDb = {
    ...makeRealDirectorDb({
      academyName: 'My Unified Campus',
      directorName: 'Real Director',
      username: 'real_dir',
    }),
    students: [
      {
        id: 'STU-OFFLINE-1',
        rollNo: 'R-901',
        name: 'Offline Student',
        guardian: 'G1',
        className: 'Class 9',
        phone: '0300-0000001',
        dob: '2011-01-01',
        date: '2026-01-05',
        gender: 'Male',
        status: 'Active' as const,
        address: 'North Wing',
      },
    ],
    fees: [
      {
        id: 'FEE-OFFLINE-1',
        receiptNo: 'REC-901',
        studentId: 'STU-OFFLINE-1',
        type: 'Tuition',
        totalFee: 3500,
        amount: 3500,
        date: '2026-01-05',
        method: 'Cash',
        status: 'Paid' as const,
        notes: 'Entered offline',
      },
    ],
  };

  const onlineDb = {
    ...createSeedDB(new Date('2026-01-10T00:00:00Z'), {
      directorRegistered: true,
      emptyRecords: true,
      academyName: 'My Unified Campus',
    }),
    students: [
      {
        id: 'STU-ONLINE-1',
        rollNo: 'R-902',
        name: 'Online Student',
        guardian: 'G2',
        className: 'Class 10',
        phone: '0300-0000002',
        dob: '2010-05-05',
        date: '2026-01-06',
        gender: 'Female',
        status: 'Active' as const,
        address: 'Cloud Portal',
      },
    ],
    notices: [
      {
        id: 'NOT-ONLINE-1',
        title: 'Holiday Notice',
        target: 'all',
        date: '2026-01-06',
        author: 'Director',
        message: 'Posted online',
      },
    ],
  };

  const mergedForOnline = mergeDirectorDatabases(offlineDb, onlineDb, {
    cloudSchoolId: 'SCH-REAL-CLOUD',
    preferred: 'online',
  });
  assert.equal(mergedForOnline.securityConfig.hasOnlineAccount, true);
  assert.equal(mergedForOnline.securityConfig.cloudSchoolId, 'SCH-REAL-CLOUD');
  assert.equal(mergedForOnline.students.some((s) => s.id === 'STU-OFFLINE-1'), true);
  assert.equal(mergedForOnline.students.some((s) => s.id === 'STU-ONLINE-1'), true);
  assert.equal(mergedForOnline.fees.some((f) => f.id === 'FEE-OFFLINE-1'), true);
  assert.equal(mergedForOnline.notices.some((n) => n.id === 'NOT-ONLINE-1'), true);

  const mergedForOffline = mergeDirectorDatabases(offlineDb, mergedForOnline, {
    preferred: 'offline',
  });
  assert.equal(mergedForOffline.students.some((s) => s.id === 'STU-ONLINE-1'), true);
  assert.equal(mergedForOffline.notices.some((n) => n.id === 'NOT-ONLINE-1'), true);
});

test('mergeWorkspaceSummariesWithOnlineDirectory adds remote online directors without duplicating local IDs', () => {
  const realDb = makeRealDirectorDb({
    academyName: 'Real Cloud School',
    directorName: 'Sanaullah',
    username: 'sanaullah',
  });
  const remoteEntry = buildOnlineDirectoryEntry('SCH-CLOUD-77', realDb, 'SCH-CLOUD-77');

  const localSummaries = [
    {
      id: 'PIA-1991',
      academyName: 'PIA Local Campus',
      directorName: 'Real Offline Director',
      directorUsername: 'pia_dir',
      studentCount: 5,
      hasOnlineAccount: false,
      accountMode: 'offline' as const,
    },
    {
      id: 'SCH-CLOUD-77',
      academyName: 'Local Copy Of Cloud 77',
      directorName: 'Sanaullah',
      directorUsername: 'sanaullah',
      studentCount: 3,
      hasOnlineAccount: true,
      cloudSchoolId: 'SCH-CLOUD-77',
      accountMode: 'online' as const,
    },
  ];

  const remoteExtra = {
    ...remoteEntry,
    id: 'SCH-CLOUD-88',
    academyName: 'Remote Only Online Campus',
    cloudSchoolId: 'SCH-CLOUD-88',
    studentCount: 42,
  };

  const merged = mergeWorkspaceSummariesWithOnlineDirectory(localSummaries, [
    { ...remoteEntry, studentCount: 10 },
    remoteExtra,
  ]);

  assert.equal(merged.length, 3);
  assert.equal(merged.find((x) => x.id === 'SCH-CLOUD-77')?.studentCount, 10);
  assert.equal(merged.find((x) => x.id === 'SCH-CLOUD-88')?.academyName, 'Remote Only Online Campus');
  assert.equal(merged.find((x) => x.id === 'PIA-1991')?.accountMode, 'offline');
});

test('reconcileProgrammerDirectorDirectory classifies online, offline, and cloud-only directors accurately', () => {
  const campuses = [
    {
      workspaceId: 'PIA-1991',
      academyName: 'PIA Local Campus',
      institutionLevel: 'school' as const,
      directorName: 'Offline Director',
      directorUsername: 'pia_dir',
      totalStudents: 15,
      hasOnlineAccount: false,
    },
    {
      workspaceId: 'BFA-2026',
      academyName: 'BFA Online Local',
      institutionLevel: 'college' as const,
      directorName: 'Sanaullah Khan',
      directorUsername: 'sanaullah',
      totalStudents: 40,
      hasOnlineAccount: true,
      cloudSchoolId: 'SCH-BFA-1',
    },
    {
      workspaceId: 'SWAT-LOCAL',
      academyName: 'Swat Linked Pending',
      institutionLevel: 'school' as const,
      directorName: 'Tariq Ali',
      directorUsername: 'tariq',
      totalStudents: 22,
      hasOnlineAccount: true,
      cloudSchoolId: 'SCH-SWAT-PENDING',
    },
  ];

  const onlineDirectory = [
    {
      id: 'SCH-BFA-1',
      academyName: 'BFA Online Local',
      directorName: 'Sanaullah Khan',
      directorUsername: 'sanaullah',
      institutionLevel: 'college' as const,
      studentCount: 40,
      hasOnlineAccount: true as const,
      cloudSchoolId: 'SCH-BFA-1',
      updatedAt: 1000,
    },
    {
      id: 'SCH-CLOUD-ONLY',
      academyName: 'Cloud Only Academy',
      directorName: 'Remote Director',
      directorUsername: 'remote_dir',
      institutionLevel: 'university' as const,
      studentCount: 85,
      hasOnlineAccount: true as const,
      cloudSchoolId: 'SCH-CLOUD-ONLY',
      updatedAt: 2000,
    },
  ];

  const all = reconcileProgrammerDirectorDirectory({
    campuses,
    onlineDirectory,
    filter: 'all',
  });
  assert.equal(all.totalCount, 4);
  assert.equal(all.onlineCount, 3);
  assert.equal(all.offlineCount, 1);
  assert.equal(all.cloudOnlyCount, 1);
  assert.equal(all.rows.find((r) => r.campus.workspaceId === 'PIA-1991')?.accountMode, 'offline');
  assert.equal(all.rows.find((r) => r.campus.workspaceId === 'BFA-2026')?.accountMode, 'online');
  assert.equal(all.rows.find((r) => r.campus.workspaceId === 'BFA-2026')?.publishedInCloudDirectory, true);
  assert.equal(all.rows.find((r) => r.campus.workspaceId === 'SWAT-LOCAL')?.accountMode, 'online');
  assert.equal(all.rows.find((r) => r.campus.workspaceId === 'SWAT-LOCAL')?.publishedInCloudDirectory, false);
  assert.deepEqual(all.cloudOnlyEntries.map((e) => e.id), ['SCH-CLOUD-ONLY']);

  const onlineOnly = reconcileProgrammerDirectorDirectory({
    campuses,
    onlineDirectory,
    filter: 'online',
  });
  assert.deepEqual(onlineOnly.rows.map((r) => r.campus.workspaceId), ['BFA-2026', 'SWAT-LOCAL']);
  assert.deepEqual(onlineOnly.cloudOnlyEntries.map((e) => e.id), ['SCH-CLOUD-ONLY']);

  const offlineOnly = reconcileProgrammerDirectorDirectory({
    campuses,
    onlineDirectory,
    filter: 'offline',
  });
  assert.deepEqual(offlineOnly.rows.map((r) => r.campus.workspaceId), ['PIA-1991']);
  assert.deepEqual(offlineOnly.cloudOnlyEntries, []);

  const searched = reconcileProgrammerDirectorDirectory({
    campuses,
    onlineDirectory,
    filter: 'all',
    search: 'cloud only',
  });
  assert.equal(searched.rows.length, 0);
  assert.deepEqual(searched.cloudOnlyEntries.map((e) => e.id), ['SCH-CLOUD-ONLY']);
  assert.equal(searched.totalCount, 4);
});
