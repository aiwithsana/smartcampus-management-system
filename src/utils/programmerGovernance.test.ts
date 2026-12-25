import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateGlobalAnalytics,
  buildConsolidatedUpdateNotifications,
  createDirectorPasswordChangeTicket,
  DIRECTOR_OTP_VALID_MS,
  evaluateDirectorUpdatePermissionAuth,
  evaluateProgrammerDeviceAccess,
  evaluateUpdateAcceptanceAuth,
  type FailedAttemptTrackState,
  filterAbsentAndLeaveForDate,
  PROGRAMMER_OWNER_EMAIL,
  pruneAndAutoUnlockExpiredTickets,
  recordFailedPasswordAttempt,
  resetFailedPasswordAttempt,
  resolveDirectorOtpTicket,
  resolveSelectiveUpdates,
  verifyBiometricAssertion,
} from './programmerGovernance';
import { createSeedDB } from './academyLogic';

test('3 consecutive wrong password attempts trigger a Programmer alert on the 3rd miss', () => {
  let state: FailedAttemptTrackState = { countByKey: {}, alerts: [] };
  const r1 = recordFailedPasswordAttempt(state, {
    attemptKey: 'director@ws1',
    targetLabel: 'BFA Swat (director)',
    phoneMasked: '+92300***0001',
  });
  state = r1.nextState;
  assert.equal(r1.attempts, 1);
  assert.equal(r1.triggeredAlert, null);

  const r2 = recordFailedPasswordAttempt(state, {
    attemptKey: 'director@ws1',
    targetLabel: 'BFA Swat (director)',
  });
  state = r2.nextState;
  assert.equal(r2.attempts, 2);
  assert.equal(r2.triggeredAlert, null);

  const r3 = recordFailedPasswordAttempt(state, {
    attemptKey: 'director@ws1',
    targetLabel: 'BFA Swat (director)',
    phoneMasked: '+92300***0001',
  });
  assert.equal(r3.attempts, 3);
  assert.ok(r3.triggeredAlert);
  assert.equal(r3.triggeredAlert.kind, 'wrong-password-3x');
  assert.match(r3.triggeredAlert.message, /3 wrong password attempts/i);

  const cleared = resetFailedPasswordAttempt(r3.nextState, 'director@ws1');
  assert.equal(cleared.countByKey['director@ws1'], undefined);
});

test('Owner device auto-unlocks Programmer Console while non-owner device requires email + password', () => {
  const ownerRes = evaluateProgrammerDeviceAccess({
    initialized: true,
    deviceId: 'DEV-OWNER-1',
    authorizedDeviceIds: ['DEV-OWNER-1'],
  });
  assert.equal(ownerRes.unlocked, true);
  assert.equal(ownerRes.mode, 'owner-device');

  const strangerBlocked = evaluateProgrammerDeviceAccess({
    initialized: true,
    deviceId: 'DEV-OTHER-9',
    authorizedDeviceIds: ['DEV-OWNER-1'],
    googleEmail: 'someoneelse@gmail.com',
    googleEmailVerified: true,
    masterPasswordVerified: true,
  });
  assert.equal(strangerBlocked.unlocked, false);
  assert.equal(strangerBlocked.mode, 'locked');

  const emailOnlyBlocked = evaluateProgrammerDeviceAccess({
    initialized: true,
    deviceId: 'DEV-OTHER-9',
    authorizedDeviceIds: ['DEV-OWNER-1'],
    googleEmail: PROGRAMMER_OWNER_EMAIL,
    googleEmailVerified: true,
    masterPasswordVerified: false,
  });
  assert.equal(emailOnlyBlocked.unlocked, false);

  const dualUnlocked = evaluateProgrammerDeviceAccess({
    initialized: true,
    deviceId: 'DEV-OTHER-9',
    authorizedDeviceIds: ['DEV-OWNER-1'],
    googleEmail: PROGRAMMER_OWNER_EMAIL,
    googleEmailVerified: true,
    masterPasswordVerified: true,
  });
  assert.equal(dualUnlocked.unlocked, true);
  assert.equal(dualUnlocked.mode, 'dual-gate-unlocked');

  const globalUnlocked = evaluateProgrammerDeviceAccess({
    initialized: true,
    deviceId: 'DEV-BRAND-NEW-999',
    authorizedDeviceIds: ['DEV-OWNER-1'],
    allowAnyDevicePasswordLogin: true,
  });
  assert.equal(globalUnlocked.unlocked, true);
  assert.equal(globalUnlocked.mode, 'email-verified-global');
});

test('Director 5-day OTP ticket locks account immediately, allows single use, rejects reuse, and auto-unlocks after 5 days', () => {
  const t0 = 1_700_000_000_000;
  const { ticket, lockEntry, alertMessage } = createDirectorPasswordChangeTicket({
    workspaceId: 'ws_bfa',
    academyName: 'BFA Academy',
    directorName: 'Sanaullah',
    directorUsername: 'bfa_dir',
    otpHash: 'hashed-otp',
    otpSalt: 'salt-1',
    now: t0,
  });

  assert.match(alertMessage, /BFA Academy Director .* wants to change his password/i);
  assert.equal(lockEntry.lockedUntil - lockEntry.lockedAt, DIRECTOR_OTP_VALID_MS);

  // Use OTP once within 5 days -> succeeds and expires immediately
  const usedRes = resolveDirectorOtpTicket({
    tickets: [ticket],
    lockedWorkspaces: { ws_bfa: lockEntry },
    ticketId: ticket.id,
    verifyOtp: (h, s) => h === 'hashed-otp' && s === 'salt-1',
    now: t0 + 10_000,
  });
  assert.equal(usedRes.ok, true);
  assert.equal(usedRes.tickets[0].status, 'used');
  assert.equal(usedRes.lockedWorkspaces.ws_bfa, undefined);

  // Reusing the same OTP fails immediately
  const reuseRes = resolveDirectorOtpTicket({
    tickets: usedRes.tickets,
    lockedWorkspaces: usedRes.lockedWorkspaces,
    ticketId: ticket.id,
    verifyOtp: () => true,
    now: t0 + 20_000,
  });
  assert.equal(reuseRes.ok, false);
  assert.match(reuseRes.error || '', /single-use|already been used/i);

  // If unused after 5 days, it expires and unlocks so previous password works again
  const expiredPrune = pruneAndAutoUnlockExpiredTickets({
    tickets: [ticket],
    lockedWorkspaces: { ws_bfa: lockEntry },
    now: t0 + DIRECTOR_OTP_VALID_MS + 1000,
  });
  assert.equal(expiredPrune.tickets[0].status, 'expired');
  assert.equal(expiredPrune.lockedWorkspaces.ws_bfa, undefined);
  assert.deepEqual(expiredPrune.autoUnlockedWorkspaceIds, ['ws_bfa']);
});

test('Global analytics aggregates Total Students, Today Fees, and Full-Year Financials across workspaces', () => {
  const today = '2026-12-13';
  const db1 = createSeedDB(new Date(`${today}T10:00:00Z`), {
    directorRegistered: true,
    academyName: 'Main Campus',
  });
  db1.expenses = [
    { id: 'EXP-1', title: 'Utilities', category: 'Bills', amount: 5000, date: today, status: 'Approved' },
  ];
  const db2 = createSeedDB(new Date(`${today}T10:00:00Z`), {
    directorRegistered: true,
    emptyRecords: true,
    academyName: 'City Campus',
  });
  db2.students = [
    {
      id: 'STU-C2-1',
      rollNo: '101',
      name: 'Nadia Khan',
      guardian: 'Faisal Khan',
      className: 'Class 9',
      phone: '03001112233',
      dob: '2011-01-01',
      date: today,
      gender: 'Female',
      status: 'Active',
      address: 'Mingora',
    },
  ];
  db2.fees = [
    {
      id: 'FEE-C2-1',
      receiptNo: 'RCP-101',
      studentId: 'STU-C2-1',
      type: 'Tuition',
      amount: 8000,
      date: today,
      method: 'Cash',
      status: 'Paid',
      notes: '',
    },
  ];

  const analytics = aggregateGlobalAnalytics({
    workspaces: { ws1: db1, ws2: db2 },
    todayISO: today,
    year: 2026,
  });

  assert.equal(analytics.totalWorkspaces, 2);
  assert.equal(analytics.totalStudents, 5); // 4 in seed + 1 in ws2
  assert.equal(analytics.todayFeesCollected, 12000 + 15000 + 8000);
  assert.equal(analytics.yearlyExpenses, 5000);
  assert.equal(analytics.yearlyFeesCollected, 10500 + 12000 + 15000 + 8000);
  assert.equal(analytics.yearlyNetBalance, 45500 - 5000);
});

test('Selective update acceptance (2 of 5) enables strictly those 2 and preserves Accepted Updates history', () => {
  const releases = [1, 2, 3, 4, 5].map((n) => ({
    id: `UPD-${n}`,
    version: `2.${n}.0`,
    date: `2026-12-0${n}`,
    title: `Feature ${n}`,
    featureKey: `feat_${n}`,
    summary: `Summary ${n}`,
    details: [`Detail ${n}`],
    releasedAt: 1000 + n,
  }));

  const step1 = resolveSelectiveUpdates({
    allUpdates: releases,
    existingAccepted: [],
    selectedUpdateIds: ['UPD-2', 'UPD-4'],
    acceptedAtISO: '2026-12-13T01:00:00Z',
  });

  assert.deepEqual(step1.acceptedIds, ['UPD-2', 'UPD-4']);
  assert.deepEqual(step1.enabledFeatureKeys, ['feat_2', 'feat_4']);
  assert.equal(step1.acceptedHistory.length, 2);

  // Later accept UPD-5; UPD-2 and UPD-4 stay permanently recorded in Accepted Updates
  const step2 = resolveSelectiveUpdates({
    allUpdates: releases,
    existingAccepted: step1.acceptedHistory,
    selectedUpdateIds: ['UPD-5'],
    acceptedAtISO: '2026-12-14T01:00:00Z',
  });
  assert.deepEqual(step2.acceptedIds, ['UPD-2', 'UPD-4', 'UPD-5']);
  assert.deepEqual(step2.enabledFeatureKeys, ['feat_2', 'feat_4', 'feat_5']);
  assert.equal(step2.acceptedHistory.length, 3);
});

test('Date-based parent alert list strictly returns Absent + Leave on selected date and excludes Present', () => {
  const db = createSeedDB(new Date('2026-12-13T09:00:00Z'));
  const todayList = filterAbsentAndLeaveForDate(db, '2026-12-13');
  // On seed today, STU-1003 has status 'Leave' and others 'Present'
  assert.equal(todayList.length, 1);
  assert.equal(todayList[0].studentId, 'STU-1003');
  assert.equal(todayList[0].status, 'Leave');

  const nov1List = filterAbsentAndLeaveForDate(db, `${new Date('2026-12-13T09:00:00Z').getFullYear()}-11-01`);
  assert.equal(nov1List.length, 1);
  assert.equal(nov1List[0].studentId, 'STU-1002');
  assert.equal(nov1List[0].status, 'Absent');
});

test('Strict biometric assertion rejects forged or mismatched fingerprint scans', () => {
  const webAuthnProfile = {
    id: 'BIO-1',
    entityType: 'director' as const,
    entityId: 'USR-DIR-1',
    userId: 'USR-DIR-1',
    displayName: 'Director',
    roleLabel: 'Director',
    credentialId: 'CRED-REAL-999',
    templateHash: 'HASH-REAL-999',
    method: 'webauthn' as const,
    enrolledAt: '2026-12-13',
  };

  assert.equal(verifyBiometricAssertion(webAuthnProfile, null).ok, false);
  assert.equal(
    verifyBiometricAssertion(webAuthnProfile, {
      credentialId: 'CRED-WRONG',
      templateHash: 'HASH-REAL-999',
      method: 'webauthn',
      signature: 'sig_valid_long_enough_123',
    }).ok,
    false
  );
  assert.equal(
    verifyBiometricAssertion(webAuthnProfile, {
      credentialId: 'CRED-REAL-999',
      templateHash: 'HASH-REAL-999',
      method: 'webauthn',
      signature: '',
    }).ok,
    false
  );
  assert.equal(
    verifyBiometricAssertion(webAuthnProfile, {
      credentialId: 'CRED-REAL-999',
      templateHash: 'HASH-REAL-999',
      method: 'webauthn',
      signature: 'REAL_ASSERTION_SIG_BYTES_ABCD1234',
    }).ok,
    true
  );

  const padProfile = { ...webAuthnProfile, method: 'fingerprint-pad' as const };
  assert.equal(
    verifyBiometricAssertion(padProfile, {
      credentialId: 'CRED-REAL-999',
      templateHash: 'HASH-IMPOSTER',
      method: 'fingerprint-pad',
    }).ok,
    false
  );
  assert.equal(
    verifyBiometricAssertion(padProfile, {
      credentialId: 'CRED-REAL-999',
      templateHash: 'HASH-REAL-999',
      method: 'fingerprint-pad',
    }).ok,
    true
  );
});

test('Paid update access is separate from login access and gates passwordless vs Programmer-key acceptance', () => {
  // Director with login allowed (disabled: false) but updates NOT paid (updatesAllowed: false)
  const unpaidNoPw = evaluateUpdateAcceptanceAuth({
    updatesAllowed: false,
    programmerPasswordProvided: false,
    programmerPasswordValid: false,
  });
  assert.equal(unpaidNoPw.allowed, false);
  if (unpaidNoPw.allowed === false) {
    assert.equal(unpaidNoPw.status, 401);
    assert.match(unpaidNoPw.error, /Programmer Password|Paid updates/i);
  }

  const unpaidWrongPw = evaluateUpdateAcceptanceAuth({
    updatesAllowed: false,
    programmerPasswordProvided: true,
    programmerPasswordValid: false,
  });
  assert.equal(unpaidWrongPw.allowed, false);

  const unpaidWithValidKey = evaluateUpdateAcceptanceAuth({
    updatesAllowed: false,
    programmerPasswordProvided: true,
    programmerPasswordValid: true,
  });
  assert.deepEqual(unpaidWithValidKey, { allowed: true, acceptedBy: 'programmer-password' });

  // Director who paid (updatesAllowed: true) can accept updates without Programmer Password
  const paidNoPw = evaluateUpdateAcceptanceAuth({
    updatesAllowed: true,
    programmerPasswordProvided: false,
    programmerPasswordValid: false,
  });
  assert.deepEqual(paidNoPw, { allowed: true, acceptedBy: 'updates-allowed' });

  // Verify analytics reports disabled (login) and updatesAllowed (paid updates) independently
  const wsUnpaid = createSeedDB(new Date('2026-12-20T10:00:00Z'), {
    directorRegistered: true,
    emptyRecords: true,
    academyName: 'Unpaid Campus',
  });
  const wsPaid = createSeedDB(new Date('2026-12-20T10:00:00Z'), {
    directorRegistered: true,
    emptyRecords: true,
    academyName: 'Paid Campus',
  });
  const analytics = aggregateGlobalAnalytics({
    workspaces: { ws_unpaid: wsUnpaid, ws_paid: wsPaid },
    disabledWorkspaceIds: {}, // BOTH allowed to log in!
    updateAllowedWorkspaceIds: { ws_paid: true }, // ONLY ws_paid allowed free updates!
    workspaceAcceptedUpdates: {
      ws_paid: [
        {
          updateId: 'UPD-1',
          version: '2.0',
          title: 'Exam Labels',
          featureKey: 'exam_labels',
          date: '2026-12-20',
          acceptedAt: '2026-12-20T10:00:00Z',
          acceptedBy: 'updates-allowed',
        },
      ],
    },
    todayISO: '2026-12-20',
  });

  const cUnpaid = analytics.campuses.find((c) => c.workspaceId === 'ws_unpaid');
  const cPaid = analytics.campuses.find((c) => c.workspaceId === 'ws_paid');
  assert.equal(cUnpaid?.disabled, false);
  assert.equal(cUnpaid?.updatesAllowed, false);
  assert.equal(cUnpaid?.installedUpdatesCount, 0);
  assert.equal(cPaid?.disabled, false);
  assert.equal(cPaid?.updatesAllowed, true);
  assert.equal(cPaid?.installedUpdatesCount, 1);

  // resolveSelectiveUpdates preserves acceptedBy metadata
  const applied = resolveSelectiveUpdates({
    allUpdates: [
      {
        id: 'UPD-2',
        version: '2.1',
        date: '2026-12-20',
        title: 'Class Filter',
        featureKey: 'class_filter',
        summary: 'Filter results by class',
        details: ['Added class filter dropdown'],
        releasedAt: Date.now(),
      },
    ],
    existingAccepted: [],
    selectedUpdateIds: ['UPD-2'],
    acceptedAtISO: '2026-12-20T11:00:00Z',
    acceptedBy: 'updates-allowed',
  });
  assert.equal(applied.acceptedHistory[0]?.acceptedBy, 'updates-allowed');
});

test('Director permission gating blocks Director password by default and unlocks it only after Programmer Allow', () => {
  // 1. Default locked state: Director password cannot be used -> 403 Permission required message
  const lockedAttempt = evaluateDirectorUpdatePermissionAuth({
    updatesAllowed: false,
    directorPasswordProvided: true,
    directorPasswordValid: true,
  });
  assert.equal(lockedAttempt.allowed, false);
  if (lockedAttempt.allowed === false) {
    assert.equal(lockedAttempt.status, 403);
    assert.match(lockedAttempt.error, /get permission from the Programmer/i);
  }

  // 2. Allowed by Programmer, but Director enters empty or wrong password
  const allowedEmpty = evaluateDirectorUpdatePermissionAuth({
    updatesAllowed: true,
    directorPasswordProvided: false,
    directorPasswordValid: false,
  });
  assert.equal(allowedEmpty.allowed, false);
  if (allowedEmpty.allowed === false) {
    assert.equal(allowedEmpty.status, 401);
    assert.match(allowedEmpty.error, /Director Master Password/i);
  }

  const allowedWrong = evaluateDirectorUpdatePermissionAuth({
    updatesAllowed: true,
    directorPasswordProvided: true,
    directorPasswordValid: false,
  });
  assert.equal(allowedWrong.allowed, false);
  if (allowedWrong.allowed === false) {
    assert.equal(allowedWrong.status, 401);
  }

  // 3. Allowed by Programmer + valid Director password -> acceptedBy: 'director-password'
  const allowedValid = evaluateDirectorUpdatePermissionAuth({
    updatesAllowed: true,
    directorPasswordProvided: true,
    directorPasswordValid: true,
  });
  assert.deepEqual(allowedValid, { allowed: true, acceptedBy: 'director-password' });
});

test('Consolidated update notifications replace dismissed stale previous notice and label New vs Previous missed', () => {
  const relOld = {
    id: 'UPD-OLD',
    version: '1.0.1',
    date: '2026-12-20',
    title: 'Older Release',
    featureKey: 'old_rel',
    summary: 'Older update summary',
    details: ['Old detail A'],
    releasedAt: 1000,
  };
  const relNew = {
    id: 'UPD-NEW',
    version: '1.0.2',
    date: '2026-12-23',
    title: 'Latest AI Studio Changes',
    featureKey: 'new_rel',
    summary: 'Latest update summary',
    details: ['Added footer', 'Added permission gating'],
    releasedAt: 2000,
  };

  // Scenario: Director dismissed old notification when only relOld existed, then relNew arrives
  const consolidated = buildConsolidatedUpdateNotifications({
    allUpdates: [relOld, relNew],
    acceptedIds: [],
    dismissedBannerSig: 'UPD-OLD',
  });

  assert.equal(consolidated.shouldShowBanner, true);
  assert.equal(consolidated.replacedStalePreviousNotification, true);
  assert.equal(consolidated.items.length, 2);
  assert.equal(consolidated.items[0].release.id, 'UPD-NEW');
  assert.equal(consolidated.items[0].badgeLabel, 'New Update');
  assert.equal(consolidated.items[1].release.id, 'UPD-OLD');
  assert.equal(consolidated.items[1].badgeLabel, 'Previous Update (Not Installed)');
  assert.match(consolidated.subline, /previous uninstalled update notification was replaced/i);
});

