import type {
  AcademyDB,
  AcceptedUpdateRecord,
  BiometricProfile,
  BiometricVerificationProof,
  DirectorOtpTicketPublic,
  GlobalWorkspaceAnalytics,
  GlobalWorkspaceCampusMetric,
  InstitutionLevel,
  ParentAlertBatchRecipient,
  SecurityAlertRecord,
  SoftwareUpdateRelease,
} from '../types/academy';

export const PROGRAMMER_OWNER_EMAIL = 'manymadsanaullah@gmail.com';
export const DIRECTOR_OTP_VALID_MS = 5 * 24 * 60 * 60 * 1000; // 5 days
export const WRONG_PASSWORD_ALERT_THRESHOLD = 3;

export interface FailedAttemptTrackState {
  countByKey: Record<string, number>;
  alerts: SecurityAlertRecord[];
}

export function evaluateProgrammerDeviceAccess(params: {
  initialized: boolean;
  deviceId: string;
  authorizedDeviceIds: string[];
  allowAnyDevicePasswordLogin?: boolean;
  googleEmail?: string;
  googleEmailVerified?: boolean;
  masterPasswordVerified?: boolean;
}): {
  unlocked: boolean;
  mode: 'setup' | 'owner-device' | 'email-verified-global' | 'dual-gate-unlocked' | 'locked';
  reason?: string;
} {
  if (!params.initialized) {
    return { unlocked: true, mode: 'setup' };
  }
  const dev = (params.deviceId || '').trim();
  if (dev && params.authorizedDeviceIds.includes(dev)) {
    return { unlocked: true, mode: 'owner-device' };
  }
  if (params.allowAnyDevicePasswordLogin) {
    return { unlocked: true, mode: 'email-verified-global' };
  }
  const emailMatch =
    (params.googleEmail || '').trim().toLowerCase() === PROGRAMMER_OWNER_EMAIL &&
    Boolean(params.googleEmailVerified);
  if (emailMatch && params.masterPasswordVerified) {
    return { unlocked: true, mode: 'dual-gate-unlocked' };
  }
  return {
    unlocked: false,
    mode: 'locked',
    reason: `Programmer Console requires either an authorized owner device, one-time verified Google (${PROGRAMMER_OWNER_EMAIL}), or verified Google + Programmer Master Password.`,
  };
}

export function recordFailedPasswordAttempt(
  state: FailedAttemptTrackState,
  opts: {
    attemptKey: string;
    targetLabel: string;
    now?: number;
    phoneMasked?: string;
    deliveryChannel?: string;
  }
): {
  nextState: FailedAttemptTrackState;
  attempts: number;
  triggeredAlert: SecurityAlertRecord | null;
} {
  const key = opts.attemptKey.trim().toLowerCase() || 'global';
  const prevCount = state.countByKey[key] || 0;
  const attempts = prevCount + 1;
  const now = opts.now ?? Date.now();
  const nextCounts = { ...state.countByKey, [key]: attempts };

  if (attempts >= WRONG_PASSWORD_ALERT_THRESHOLD && attempts % WRONG_PASSWORD_ALERT_THRESHOLD === 0) {
    const alert: SecurityAlertRecord = {
      id: `ALR-${now.toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      kind: 'wrong-password-3x',
      message: `${attempts} wrong password attempts detected on ${opts.targetLabel}.`,
      targetLabel: opts.targetLabel,
      phoneMasked: opts.phoneMasked,
      deliveryChannel: opts.deliveryChannel || 'Programmer Console + Free Push',
      delivered: true,
      createdAt: now,
    };
    return {
      nextState: {
        countByKey: nextCounts,
        alerts: [alert, ...state.alerts].slice(0, 120),
      },
      attempts,
      triggeredAlert: alert,
    };
  }

  return {
    nextState: {
      countByKey: nextCounts,
      alerts: state.alerts,
    },
    attempts,
    triggeredAlert: null,
  };
}

export function resetFailedPasswordAttempt(
  state: FailedAttemptTrackState,
  attemptKey: string
): FailedAttemptTrackState {
  const key = attemptKey.trim().toLowerCase() || 'global';
  if (!(key in state.countByKey)) return state;
  const nextCounts = { ...state.countByKey };
  delete nextCounts[key];
  return { ...state, countByKey: nextCounts };
}

export interface StoredDirectorOtpTicket extends DirectorOtpTicketPublic {
  otpHash: string;
  otpSalt: string;
}

export interface WorkspaceLockEntry {
  lockedAt: number;
  lockedUntil: number;
  ticketId: string;
  reason: string;
}

export function createDirectorPasswordChangeTicket(params: {
  workspaceId: string;
  academyName: string;
  directorName: string;
  directorUsername: string;
  maskedPhone?: string;
  otpHash: string;
  otpSalt: string;
  otpPreview?: string;
  now?: number;
}): {
  ticket: StoredDirectorOtpTicket;
  lockEntry: WorkspaceLockEntry;
  alertMessage: string;
} {
  const now = params.now ?? Date.now();
  const expiresAt = now + DIRECTOR_OTP_VALID_MS;
  const id = `TKT-${now.toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const academy = params.academyName.trim() || 'Academy';
  const ticket: StoredDirectorOtpTicket = {
    id,
    workspaceId: params.workspaceId,
    academyName: academy,
    directorName: params.directorName.trim() || 'Director',
    directorUsername: params.directorUsername.trim().toLowerCase(),
    maskedPhone: params.maskedPhone,
    status: 'pending',
    createdAt: now,
    expiresAt,
    otpHash: params.otpHash,
    otpSalt: params.otpSalt,
    otpPreview: params.otpPreview,
  };
  const lockEntry: WorkspaceLockEntry = {
    lockedAt: now,
    lockedUntil: expiresAt,
    ticketId: id,
    reason: `${academy} Director requested a password change. Account locked for up to 5 days until Programmer enters OTP and assigns a new password.`,
  };
  return {
    ticket,
    lockEntry,
    alertMessage: `${academy} Director (${params.directorUsername}) wants to change his password. Single-use OTP issued (expires in 5 days).`,
  };
}

export function pruneAndAutoUnlockExpiredTickets(params: {
  tickets: StoredDirectorOtpTicket[];
  lockedWorkspaces: Record<string, WorkspaceLockEntry>;
  now?: number;
}): {
  tickets: StoredDirectorOtpTicket[];
  lockedWorkspaces: Record<string, WorkspaceLockEntry>;
  autoUnlockedWorkspaceIds: string[];
} {
  const now = params.now ?? Date.now();
  const autoUnlockedWorkspaceIds: string[] = [];
  const nextTickets = params.tickets.map((t) => {
    if (t.status === 'pending' && now >= t.expiresAt) {
      return { ...t, status: 'expired' as const };
    }
    return t;
  });

  const nextLocks: Record<string, WorkspaceLockEntry> = {};
  for (const [wsId, lock] of Object.entries(params.lockedWorkspaces || {})) {
    if (now >= lock.lockedUntil) {
      autoUnlockedWorkspaceIds.push(wsId);
    } else {
      nextLocks[wsId] = lock;
    }
  }

  return {
    tickets: nextTickets,
    lockedWorkspaces: nextLocks,
    autoUnlockedWorkspaceIds,
  };
}

export function resolveDirectorOtpTicket(params: {
  tickets: StoredDirectorOtpTicket[];
  lockedWorkspaces: Record<string, WorkspaceLockEntry>;
  ticketId: string;
  verifyOtp: (otpHash: string, otpSalt: string) => boolean;
  now?: number;
}): {
  ok: boolean;
  error?: string;
  ticket?: StoredDirectorOtpTicket;
  tickets: StoredDirectorOtpTicket[];
  lockedWorkspaces: Record<string, WorkspaceLockEntry>;
} {
  const now = params.now ?? Date.now();
  const pruned = pruneAndAutoUnlockExpiredTickets({
    tickets: params.tickets,
    lockedWorkspaces: params.lockedWorkspaces,
    now,
  });

  const target = pruned.tickets.find((t) => t.id === params.ticketId);
  if (!target) {
    return {
      ok: false,
      error: 'OTP request ticket was not found.',
      tickets: pruned.tickets,
      lockedWorkspaces: pruned.lockedWorkspaces,
    };
  }
  if (target.status === 'used') {
    return {
      ok: false,
      error: 'This single-use OTP has already been used and expired immediately.',
      tickets: pruned.tickets,
      lockedWorkspaces: pruned.lockedWorkspaces,
    };
  }
  if (target.status === 'expired' || now >= target.expiresAt) {
    return {
      ok: false,
      error: 'This OTP expired after 5 days. The Director can now log in again using their previous password.',
      tickets: pruned.tickets.map((t) => (t.id === target.id ? { ...t, status: 'expired' as const } : t)),
      lockedWorkspaces: pruned.lockedWorkspaces,
    };
  }
  if (!params.verifyOtp(target.otpHash, target.otpSalt)) {
    return {
      ok: false,
      error: 'Invalid OTP code. Check the Programmer alert on your phone and try again.',
      tickets: pruned.tickets,
      lockedWorkspaces: pruned.lockedWorkspaces,
    };
  }

  const usedTicket: StoredDirectorOtpTicket = {
    ...target,
    status: 'used',
    usedAt: now,
  };
  const nextLocks = { ...pruned.lockedWorkspaces };
  delete nextLocks[target.workspaceId];

  return {
    ok: true,
    ticket: usedTicket,
    tickets: pruned.tickets.map((t) => (t.id === target.id ? usedTicket : t)),
    lockedWorkspaces: nextLocks,
  };
}

export function aggregateGlobalAnalytics(params: {
  workspaces: Record<string, AcademyDB>;
  disabledWorkspaceIds?: Record<string, boolean>;
  updateAllowedWorkspaceIds?: Record<string, boolean>;
  workspaceAcceptedUpdates?: Record<string, AcceptedUpdateRecord[]>;
  lockedWorkspaces?: Record<string, WorkspaceLockEntry>;
  todayISO: string;
  year?: number;
}): GlobalWorkspaceAnalytics {
  const year = params.year ?? Number(params.todayISO.slice(0, 4) || new Date().getFullYear());
  const yearPrefix = `${year}-`;
  const disabledMap = params.disabledWorkspaceIds || {};
  const updatesAllowedMap = params.updateAllowedWorkspaceIds || {};
  const acceptedUpdatesMap = params.workspaceAcceptedUpdates || {};
  const lockedMap = params.lockedWorkspaces || {};

  const campuses: GlobalWorkspaceCampusMetric[] = [];
  let totalStudents = 0;
  let todayFeesCollected = 0;
  let yearlyFeesCollected = 0;
  let yearlyExpenses = 0;
  let totalPendingDues = 0;

  for (const [wsId, db] of Object.entries(params.workspaces || {})) {
    const dir = (db.users || []).find((u) => u.role === 'director');
    const students = db.students || [];
    const activeStudents = students.filter((s) => s.status !== 'Inactive').length;

    const paidFees = (db.fees || []).filter((f) => f.status !== 'Pending');
    const campusTodayFees = paidFees
      .filter((f) => String(f.date || '').slice(0, 10) === params.todayISO)
      .reduce((sum, f) => sum + Number(f.amount || 0), 0);

    const campusYearFees = paidFees
      .filter((f) => String(f.date || '').startsWith(yearPrefix))
      .reduce((sum, f) => sum + Number(f.amount || 0), 0);

    const campusYearExpenses = (db.expenses || [])
      .filter((e) => e.status !== 'Pending' && String(e.date || '').startsWith(yearPrefix))
      .reduce((sum, e) => sum + Number(e.amount || 0), 0);

    // Estimate pending dues safely per student
    const paidByStudent = new Map<string, number>();
    for (const f of paidFees) {
      paidByStudent.set(f.studentId, (paidByStudent.get(f.studentId) || 0) + Number(f.amount || 0));
    }
    const feeRowByClass = new Map<string, number>();
    for (const row of db.feeStructures || []) {
      let rowTotal = 0;
      for (const col of db.feeStructureColumns || []) {
        if ((col.mode || 'total') === 'total') {
          rowTotal += Number(row[col.key] || 0);
        }
      }
      feeRowByClass.set(String(row.name || '').toLowerCase(), rowTotal);
    }

    let campusDue = 0;
    for (const s of students) {
      const adm = [...(db.admissions || [])].reverse().find((a) => a.studentId === s.id);
      const classExpected = feeRowByClass.get(String(s.className || '').toLowerCase()) || 0;
      const expected = Number(adm?.totalFee || 0) > 0 ? Number(adm?.totalFee || 0) : classExpected;
      const paid = paidByStudent.get(s.id) || 0;
      campusDue += Math.max(0, expected - paid);
    }

    totalStudents += students.length;
    todayFeesCollected += campusTodayFees;
    yearlyFeesCollected += campusYearFees;
    yearlyExpenses += campusYearExpenses;
    totalPendingDues += campusDue;

    const cloudSchoolId = typeof db.securityConfig?.cloudSchoolId === 'string' ? db.securityConfig.cloudSchoolId.trim() : '';
    const hasOnlineAccount = Boolean(db.securityConfig?.hasOnlineAccount === true || cloudSchoolId);

    campuses.push({
      workspaceId: wsId,
      academyName: db.securityConfig?.academyName || wsId,
      institutionLevel: (db.securityConfig?.institutionLevel || 'all') as InstitutionLevel,
      directorName: dir?.name || 'Unassigned',
      directorUsername: dir?.username || '—',
      totalStudents: students.length,
      activeStudents,
      todayFeesCollected: campusTodayFees,
      yearlyFeesCollected: campusYearFees,
      yearlyExpenses: campusYearExpenses,
      yearlyNetBalance: campusYearFees - campusYearExpenses,
      pendingDues: campusDue,
      disabled: Boolean(disabledMap[wsId]),
      updatesAllowed: Boolean(updatesAllowedMap[wsId]),
      installedUpdatesCount: (acceptedUpdatesMap[wsId] || []).length,
      locked: Boolean(lockedMap[wsId]),
      hasOnlineAccount,
      ...(cloudSchoolId ? { cloudSchoolId } : {}),
      accountMode: hasOnlineAccount ? 'online' : 'offline',
    });
  }

  return {
    year,
    todayDate: params.todayISO,
    totalWorkspaces: campuses.length,
    totalStudents,
    todayFeesCollected,
    yearlyFeesCollected,
    yearlyExpenses,
    yearlyNetBalance: yearlyFeesCollected - yearlyExpenses,
    totalPendingDues,
    campuses,
  };
}

export function evaluateUpdateAcceptanceAuth(params: {
  updatesAllowed: boolean;
  programmerPasswordProvided: boolean;
  programmerPasswordValid: boolean;
}):
  | { allowed: true; acceptedBy: 'updates-allowed' | 'programmer-password' }
  | { allowed: false; status: number; error: string } {
  if (params.updatesAllowed) {
    return { allowed: true, acceptedBy: 'updates-allowed' };
  }
  if (!params.programmerPasswordProvided) {
    return {
      allowed: false,
      status: 401,
      error:
        'Paid updates are not enabled for this Director yet. Enter the Programmer Password to accept updates, or keep working on your current version.',
    };
  }
  if (!params.programmerPasswordValid) {
    return {
      allowed: false,
      status: 401,
      error:
        'Incorrect Programmer Password. Ask the Programmer to enable Paid Updates for this Director or enter the valid Programmer key.',
    };
  }
  return { allowed: true, acceptedBy: 'programmer-password' };
}

export function evaluateDirectorUpdatePermissionAuth(params: {
  updatesAllowed: boolean;
  directorPasswordProvided: boolean;
  directorPasswordValid: boolean;
  programmerPasswordProvided?: boolean;
  programmerPasswordValid?: boolean;
}):
  | { allowed: true; acceptedBy: 'director-password' | 'programmer-password' }
  | { allowed: false; status: number; error: string } {
  if (params.programmerPasswordProvided) {
    if (params.programmerPasswordValid) {
      return { allowed: true, acceptedBy: 'programmer-password' };
    }
    return {
      allowed: false,
      status: 401,
      error:
        'Incorrect Programmer Password. Ask the Programmer to allow updates for your institution or verify the key.',
    };
  }

  if (!params.updatesAllowed) {
    return {
      allowed: false,
      status: 403,
      error:
        'Permission required: Please get permission from the Programmer to allow your institution for updation before entering your Director password.',
    };
  }

  if (!params.directorPasswordProvided) {
    return {
      allowed: false,
      status: 401,
      error: 'Enter your Director Master Password to verify and install the allowed updates.',
    };
  }

  if (!params.directorPasswordValid) {
    return {
      allowed: false,
      status: 401,
      error: 'Incorrect Director Password. Please enter your own Director Master Password to get updated.',
    };
  }

  return { allowed: true, acceptedBy: 'director-password' };
}

export interface ConsolidatedUpdateNotificationItem {
  release: SoftwareUpdateRelease;
  category: 'new' | 'previous';
  badgeLabel: 'New Update' | 'Previous Update (Not Installed)';
}

export interface ConsolidatedUpdateNotificationState {
  items: ConsolidatedUpdateNotificationItem[];
  latestNew: SoftwareUpdateRelease | null;
  previousMissed: SoftwareUpdateRelease[];
  replacedStalePreviousNotification: boolean;
  signature: string;
  shouldShowBanner: boolean;
  headline: string;
  subline: string;
}

export function buildConsolidatedUpdateNotifications(params: {
  allUpdates: SoftwareUpdateRelease[];
  acceptedIds: Set<string> | string[];
  dismissedBannerSig?: string;
}): ConsolidatedUpdateNotificationState {
  const acceptedSet =
    params.acceptedIds instanceof Set ? params.acceptedIds : new Set(params.acceptedIds || []);
  const pending = [...(params.allUpdates || [])]
    .filter((u) => u && u.id && !acceptedSet.has(u.id))
    .sort((a, b) => Number(b.releasedAt || 0) - Number(a.releasedAt || 0));

  if (pending.length === 0) {
    return {
      items: [],
      latestNew: null,
      previousMissed: [],
      replacedStalePreviousNotification: false,
      signature: '',
      shouldShowBanner: false,
      headline: '',
      subline: '',
    };
  }

  const latestNew = pending[0];
  const previousMissed = pending.slice(1);
  const items: ConsolidatedUpdateNotificationItem[] = pending.map((rel, index) => ({
    release: rel,
    category: index === 0 ? 'new' : 'previous',
    badgeLabel: index === 0 ? 'New Update' : 'Previous Update (Not Installed)',
  }));

  const signature = pending.map((u) => u.id).sort().join(',');
  const previousOnlySig = previousMissed.map((u) => u.id).sort().join(',');
  const replacedStalePreviousNotification = previousMissed.length > 0;
  const isDismissedCurrent = Boolean(params.dismissedBannerSig && params.dismissedBannerSig === signature);
  const staleWasDismissed = Boolean(
    params.dismissedBannerSig && previousOnlySig && params.dismissedBannerSig === previousOnlySig
  );
  const shouldShowBanner = !isDismissedCurrent || staleWasDismissed;

  const headline = replacedStalePreviousNotification
    ? `New Software Update + ${previousMissed.length} Missed Previous Update(s) Available`
    : `New Software Update Available: ${latestNew.title} (v${latestNew.version})`;

  const subline = replacedStalePreviousNotification
    ? `Your previous uninstalled update notification was replaced automatically so both New Update (v${latestNew.version}) and Previous Missed Update(s) appear together below. Click any notification to see what changed.`
    : `${latestNew.summary} — Click this notification to view included changes.`;

  return {
    items,
    latestNew,
    previousMissed,
    replacedStalePreviousNotification,
    signature,
    shouldShowBanner,
    headline,
    subline,
  };
}

export function resolveSelectiveUpdates(params: {
  allUpdates: SoftwareUpdateRelease[];
  existingAccepted: AcceptedUpdateRecord[];
  selectedUpdateIds: string[];
  acceptedAtISO: string;
  acceptedBy?: 'programmer-password' | 'updates-allowed' | 'director-password';
}): {
  acceptedIds: string[];
  acceptedHistory: AcceptedUpdateRecord[];
  newlyAccepted: SoftwareUpdateRelease[];
  enabledFeatureKeys: string[];
} {
  const byId = new Map(params.allUpdates.map((u) => [u.id, u]));
  const historyMap = new Map<string, AcceptedUpdateRecord>();
  for (const rec of params.existingAccepted || []) {
    historyMap.set(rec.updateId, rec);
  }

  const newlyAccepted: SoftwareUpdateRelease[] = [];
  for (const id of params.selectedUpdateIds || []) {
    const rel = byId.get(id);
    if (!rel) continue;
    if (!historyMap.has(id)) {
      newlyAccepted.push(rel);
      historyMap.set(id, {
        updateId: rel.id,
        version: rel.version,
        title: rel.title,
        featureKey: rel.featureKey,
        date: rel.date,
        acceptedAt: params.acceptedAtISO,
        acceptedBy: params.acceptedBy,
      });
    }
  }

  const acceptedHistory = Array.from(historyMap.values());
  const acceptedIds = acceptedHistory.map((h) => h.updateId);
  const enabledFeatureKeys = Array.from(
    new Set(acceptedHistory.map((h) => h.featureKey).filter(Boolean))
  );

  return {
    acceptedIds,
    acceptedHistory,
    newlyAccepted,
    enabledFeatureKeys,
  };
}

export function filterAbsentAndLeaveForDate(
  db: Pick<AcademyDB, 'attendance' | 'students'>,
  dateISO: string,
  classFilter = ''
): ParentAlertBatchRecipient[] {
  const targetDate = String(dateISO || '').slice(0, 10);
  if (!targetDate) return [];
  const normClass = classFilter.trim().toLowerCase();
  const seenStudentIds = new Set<string>();
  const out: ParentAlertBatchRecipient[] = [];

  for (const rec of db.attendance || []) {
    if (String(rec.date || '').slice(0, 10) !== targetDate) continue;
    const alertStatus: 'Absent' | 'Leave' | null =
      rec.status === 'Absent' ? 'Absent' : rec.status === 'Leave' ? 'Leave' : null;
    if (!alertStatus) continue;
    if (seenStudentIds.has(rec.studentId)) continue;
    const stu = (db.students || []).find((s) => s.id === rec.studentId);
    if (!stu) continue;
    if (normClass && stu.className.trim().toLowerCase() !== normClass) continue;
    seenStudentIds.add(stu.id);
    const academyLabel = 'School';
    const message =
      alertStatus === 'Absent'
        ? `Assalam-o-Alaikum, ${stu.guardian || 'Parent'}, your child ${stu.name} (Roll ${stu.rollNo || stu.id}, ${stu.className}) was marked ABSENT on ${targetDate}. Please contact the ${academyLabel} office if unexpected.`
        : `Assalam-o-Alaikum, ${stu.guardian || 'Parent'}, your child ${stu.name} (Roll ${stu.rollNo || stu.id}, ${stu.className}) is recorded on APPROVED LEAVE on ${targetDate}.`;
    out.push({
      studentId: stu.id,
      rollNo: stu.rollNo || stu.id,
      studentName: stu.name,
      guardianName: stu.guardian || 'Parent / Guardian',
      className: stu.className,
      phone: stu.phone || '',
      status: alertStatus,
      message,
    });
  }

  return out;
}

export function verifyBiometricAssertion(
  profile: BiometricProfile | undefined,
  proof: BiometricVerificationProof | null | undefined
): { ok: boolean; error?: string } {
  if (!profile) {
    return { ok: false, error: 'No biometric fingerprint profile is enrolled for this account.' };
  }
  if (!proof) {
    return { ok: false, error: 'Biometric verification proof is missing. Place your finger on the scanner first.' };
  }
  if (proof.method !== profile.method) {
    return {
      ok: false,
      error: `Biometric method mismatch. Expected ${profile.method} verification.`,
    };
  }
  if (profile.method === 'webauthn') {
    if (!proof.credentialId || proof.credentialId !== profile.credentialId) {
      return {
        ok: false,
        error: 'Device fingerprint / WebAuthn credential does not match the enrolled profile.',
      };
    }
    if (!proof.signature || proof.signature.trim().length < 12) {
      return {
        ok: false,
        error: 'Hardware WebAuthn signature missing or rejected.',
      };
    }
    return { ok: true };
  }

  if (!proof.templateHash || proof.templateHash !== profile.templateHash) {
    return {
      ok: false,
      error: 'Scanned fingerprint template does not match this account.',
    };
  }
  return { ok: true };
}
