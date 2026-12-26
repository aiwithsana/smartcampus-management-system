import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedDB } from './academyLogic';
import {
  buildDefaultOfflineDirectors,
  buildOnlineDirectoryEntry,
  classifyWorkspaceAccountMode,
  DEFAULT_OFFLINE_DIR_IDS,
  ensureTwoOfflineDirectors,
  filterWorkspacesByAccountMode,
  mergeDirectorDatabases,
  mergeRecordListsById,
  mergeWorkspaceSummariesWithOnlineDirectory,
} from './directorSync';

test('classifyWorkspaceAccountMode detects online vs offline accounts accurately', () => {
  const baseDb = createSeedDB(new Date('2026-01-10T00:00:00Z'), {
    directorRegistered: true,
    emptyRecords: true,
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

test('ensureTwoOfflineDirectors seeds exactly two default offline directors idempotently', () => {
  const res1 = ensureTwoOfflineDirectors({}, new Date('2026-01-10T00:00:00Z'));
  assert.equal(res1.changed, true);
  assert.equal(res1.addedCount, 2);
  assert.ok(res1.workspaces[DEFAULT_OFFLINE_DIR_IDS.north]);
  assert.ok(res1.workspaces[DEFAULT_OFFLINE_DIR_IDS.south]);
  assert.equal(classifyWorkspaceAccountMode(res1.workspaces[DEFAULT_OFFLINE_DIR_IDS.north]), 'offline');
  assert.equal(classifyWorkspaceAccountMode(res1.workspaces[DEFAULT_OFFLINE_DIR_IDS.south]), 'offline');

  // Re-running does not overwrite or duplicate
  const res2 = ensureTwoOfflineDirectors(res1.workspaces, new Date('2026-01-10T00:00:00Z'));
  assert.equal(res2.changed, false);
  assert.equal(res2.addedCount, 0);

  // Preserves existing online director while topping up offline directors to 2
  const onlineDb = createSeedDB(new Date('2026-01-10T00:00:00Z'), {
    directorRegistered: true,
    emptyRecords: true,
    academyName: 'Cloud Campus A',
  });
  onlineDb.securityConfig.hasOnlineAccount = true;
  onlineDb.securityConfig.cloudSchoolId = 'SCH-CLOUD-A';

  const resWithOnline = ensureTwoOfflineDirectors({ 'SCH-CLOUD-A': onlineDb });
  assert.equal(resWithOnline.changed, true);
  assert.equal(resWithOnline.addedCount, 2);
  assert.equal(classifyWorkspaceAccountMode(resWithOnline.workspaces['SCH-CLOUD-A']), 'online');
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
  const defaults = buildDefaultOfflineDirectors(new Date('2026-01-10T00:00:00Z'));
  const offlineDb = {
    ...defaults[DEFAULT_OFFLINE_DIR_IDS.north],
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
      academyName: 'North Unified Campus',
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

  // Opening online keeps offline records AND keeps online records
  const mergedForOnline = mergeDirectorDatabases(offlineDb, onlineDb, {
    cloudSchoolId: 'SCH-NORTH-CLOUD',
    preferred: 'online',
  });
  assert.equal(mergedForOnline.securityConfig.hasOnlineAccount, true);
  assert.equal(mergedForOnline.securityConfig.cloudSchoolId, 'SCH-NORTH-CLOUD');
  assert.equal(mergedForOnline.students.some((s) => s.id === 'STU-OFFLINE-1'), true);
  assert.equal(mergedForOnline.students.some((s) => s.id === 'STU-ONLINE-1'), true);
  assert.equal(mergedForOnline.fees.some((f) => f.id === 'FEE-OFFLINE-1'), true);
  assert.equal(mergedForOnline.notices.some((n) => n.id === 'NOT-ONLINE-1'), true);

  // Turning back to offline also preserves online records
  const mergedForOffline = mergeDirectorDatabases(offlineDb, mergedForOnline, {
    preferred: 'offline',
  });
  assert.equal(mergedForOffline.students.some((s) => s.id === 'STU-ONLINE-1'), true);
  assert.equal(mergedForOffline.notices.some((n) => n.id === 'NOT-ONLINE-1'), true);
});

test('mergeWorkspaceSummariesWithOnlineDirectory adds remote online directors without duplicating local IDs', () => {
  const defaults = buildDefaultOfflineDirectors(new Date('2026-01-10T00:00:00Z'));
  const onlineDb = defaults[DEFAULT_OFFLINE_DIR_IDS.north];
  const remoteEntry = buildOnlineDirectoryEntry('SCH-CLOUD-77', onlineDb, 'SCH-CLOUD-77');

  const localSummaries = [
    {
      id: DEFAULT_OFFLINE_DIR_IDS.south,
      academyName: 'Offline Campus South',
      directorName: 'Ayesha',
      directorUsername: 'offline_south',
      studentCount: 5,
      hasOnlineAccount: false,
      accountMode: 'offline' as const,
    },
    {
      id: 'SCH-CLOUD-77',
      academyName: 'Local Copy Of Cloud 77',
      directorName: 'Tariq',
      directorUsername: 'tariq',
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
  const c77 = merged.find((x) => x.id === 'SCH-CLOUD-77');
  const c88 = merged.find((x) => x.id === 'SCH-CLOUD-88');
  const south = merged.find((x) => x.id === DEFAULT_OFFLINE_DIR_IDS.south);

  assert.equal(c77?.accountMode, 'online');
  assert.equal(c77?.studentCount, 10);
  assert.equal(c88?.accountMode, 'online');
  assert.equal(c88?.academyName, 'Remote Only Online Campus');
  assert.equal(south?.accountMode, 'offline');
});
