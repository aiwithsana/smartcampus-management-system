import type { User } from 'firebase/auth';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
} from 'firebase/auth';
import {
  collection,
  collectionGroup,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  db as firestoreDb,
  getSecondaryAuth,
  OperationType,
  handleFirestoreError,
} from '../firebase';
import type {
  AcademyDB,
  Admission,
  AttendanceRecord,
  BiometricLog,
  BiometricProfile,
  Exam,
  ExpenseRecord,
  FeePayment,
  GateLog,
  GuardianRecord,
  InstitutionLevel,
  Notice,
  ResultRecord,
  SecurityEvent,
  StaffAttendanceRecord,
  StaffInviteRecord,
  StaffMember,
  StaffTask,
  Student,
  SubjectRecord,
  TeacherSalaryRecord,
  TimetableEntry,
  UserAccount,
  UserRole,
} from '../types/academy';
import {
  BLUEPRINT_EMAIL_PATTERN,
  BLUEPRINT_MAX_LENGTHS,
  buildAttendanceDocId,
  buildRollLockKey,
  clampString,
  diffCollectionRecords,
  normalizeBlueprintDate,
  normalizeBlueprintId,
  recordQuotaOperation,
  sanitizeAdmissionPayload,
  sanitizeAttendancePayload,
  sanitizeBiometricLogPayload,
  sanitizeBiometricProfilePayload,
  sanitizeExamPayload,
  sanitizeExpensePayload,
  sanitizeFeePayload,
  sanitizeGateLogPayload,
  sanitizeGuardianPayload,
  sanitizeNoticePayload,
  sanitizeResultPayload,
  sanitizeSalaryPayload,
  sanitizeSchoolSettingsPayload,
  sanitizeStaffAttendancePayload,
  sanitizeStaffPayload,
  sanitizeStudentPayload,
  sanitizeSubjectPayload,
  sanitizeTaskPayload,
  sanitizeTimetablePayload,
} from './firestoreSchema';
import {
  createSeedDB,
  deduplicateStudentRollNumbers,
  defaultFeeColumns,
  defaultFeeTypes,
  getDefaultClassesForInstitutionLevel,
  buildDefaultFeeRowForClass,
} from './academyLogic';

export interface CloudUserProfile {
  uid: string;
  schoolId: string;
  email: string;
  username?: string;
  name: string;
  phone?: string;
  role: UserRole;
  active: boolean;
}

export interface CloudSchoolMember {
  uid: string;
  schoolId: string;
  email: string;
  username?: string;
  name: string;
  role: UserRole;
  assignedClasses?: string[];
  periods?: string;
  studentId?: string;
  linkedStaffId?: string;
  designation?: string;
  shift?: string;
  permissions?: string[];
  inviteId?: string;
  active: boolean;
}

export interface CloudSchoolSettingsDoc {
  id: string;
  academyName: string;
  institutionLevel: InstitutionLevel;
  ownerUid: string;
  classes?: string[];
  feeTypes?: string[];
  feeStructureColumns?: AcademyDB['feeStructureColumns'];
  feeStructures?: AcademyDB['feeStructures'];
  dmcConfig?: AcademyDB['dmcConfig'];
  autoSettings?: Partial<AcademyDB['autoSettings']>;
  timetablePeriods?: AcademyDB['timetablePeriods'];
  customFieldSchemas?: AcademyDB['customFieldSchemas'];
  customListOptions?: AcademyDB['customListOptions'];
  securityConfigPublic?: {
    academyName?: string;
    institutionLevel?: InstitutionLevel;
    autoLockMinutes?: number;
    opEdit?: boolean;
    hiddenSections?: AcademyDB['securityConfig']['hiddenSections'];
  };
}

export interface CloudUserState {
  profile: CloudUserProfile | null;
  member: CloudSchoolMember | null;
  school: CloudSchoolSettingsDoc | null;
  pendingInvites: StaffInviteRecord[];
}

export type DocMetadataMap = Map<string, { createdAt: unknown; createdBy: string }>;

function metaKey(col: string, id: string): string {
  return `${col}:${id}`;
}

export async function fetchCloudUserState(user: User): Promise<CloudUserState> {
  const uid = user.uid;
  const email = (user.email || '').trim().toLowerCase();

  try {
    const profileSnap = await getDoc(doc(firestoreDb, 'users', uid));
    recordQuotaOperation('reads', 1);

    if (profileSnap.exists()) {
      const profile = profileSnap.data() as CloudUserProfile;
      const schoolId = profile.schoolId;
      const [memberSnap, schoolSnap] = await Promise.all([
        getDoc(doc(firestoreDb, 'schools', schoolId, 'members', uid)),
        getDoc(doc(firestoreDb, 'schools', schoolId)),
      ]);
      recordQuotaOperation('reads', 2);

      const member = memberSnap.exists() ? (memberSnap.data() as CloudSchoolMember) : null;
      const school = schoolSnap.exists() ? (schoolSnap.data() as CloudSchoolSettingsDoc) : null;

      return {
        profile,
        member,
        school,
        pendingInvites: [],
      };
    }

    // Check if the authenticated user owns an existing school doc (e.g. partial bootstrap recovery)
    if (email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
      const ownedSchools = await getDocs(
        query(collection(firestoreDb, 'schools'), where('ownerUid', '==', uid), limit(5))
      );
      recordQuotaOperation('reads', Math.max(1, ownedSchools.size));
      if (!ownedSchools.empty) {
        const sDoc = ownedSchools.docs[0];
        const school = sDoc.data() as CloudSchoolSettingsDoc;
        const memberSnap = await getDoc(doc(firestoreDb, 'schools', school.id, 'members', uid));
        recordQuotaOperation('reads', 1);
        const member = memberSnap.exists() ? (memberSnap.data() as CloudSchoolMember) : null;
        return {
          profile: member
            ? {
                uid,
                schoolId: school.id,
                email: user.email || email,
                name: member.name,
                role: member.role,
                active: member.active,
              }
            : null,
          member,
          school,
          pendingInvites: [],
        };
      }
    }

    // Look up pending staff/student invites across schools matching this verified email
    const pendingInvites: StaffInviteRecord[] = [];
    if (email) {
      const qLower = query(
        collectionGroup(firestoreDb, 'invites'),
        where('email', '==', email),
        where('status', '==', 'pending'),
        limit(10)
      );
      const snap = await getDocs(qLower);
      recordQuotaOperation('reads', Math.max(1, snap.size));
      snap.forEach((d) => {
        pendingInvites.push(d.data() as StaffInviteRecord);
      });
    }

    return {
      profile: null,
      member: null,
      school: null,
      pendingInvites,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }
}

export async function bootstrapCloudSchool(
  user: User,
  opts: {
    academyName: string;
    adminName: string;
    institutionLevel: InstitutionLevel;
    seedFromDb?: AcademyDB | null;
  }
): Promise<{ schoolId: string; school: CloudSchoolSettingsDoc; member: CloudSchoolMember; profile: CloudUserProfile }> {
  const email = (user.email || '').trim().toLowerCase();
  const schoolSlug = opts.academyName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const schoolId = normalizeBlueprintId(
    `SCH_${schoolSlug || 'academy'}_${user.uid.slice(0, 6)}`,
    'SCH'
  );

  const level = opts.institutionLevel || 'all';
  const baseDb: AcademyDB = opts.seedFromDb
    ? opts.seedFromDb
    : createSeedDB(new Date(), {
        directorRegistered: true,
        emptyRecords: true,
        academyName: opts.academyName.trim() || 'SmartCampus',
        institutionLevel: level,
      });

  const classes =
    baseDb.classes && baseDb.classes.length > 0
      ? baseDb.classes
      : getDefaultClassesForInstitutionLevel(level);
  const feeStructureColumns = baseDb.feeStructureColumns || defaultFeeColumns();
  const feeStructures =
    baseDb.feeStructures && baseDb.feeStructures.length > 0
      ? baseDb.feeStructures
      : classes.map((c) => buildDefaultFeeRowForClass(c));
  const feeTypes = baseDb.feeTypes || defaultFeeTypes();

  const normalizedDb: AcademyDB = {
    ...baseDb,
    classes,
    feeTypes,
    feeStructureColumns,
    feeStructures,
    securityConfig: {
      ...baseDb.securityConfig,
      academyName: opts.academyName.trim() || 'SmartCampus',
      institutionLevel: level,
    },
  };

  const ts = serverTimestamp();
  const adminPayload = {
    uid: user.uid,
    email,
    createdAt: ts,
  };
  const schoolPayload = sanitizeSchoolSettingsPayload(normalizedDb, schoolId, user.uid, user.uid, {
    createdAt: ts,
    updatedAt: ts,
    createdBy: user.uid,
  });
  const memberPayload = {
    uid: user.uid,
    schoolId,
    email,
    username: clampString(email.split('@')[0], 64, 'admin'),
    name: clampString(opts.adminName || user.displayName, BLUEPRINT_MAX_LENGTHS.name, 'System Admin'),
    role: 'admin' as const,
    assignedClasses: [] as string[],
    permissions: ['all'],
    active: true,
    createdBy: user.uid,
    updatedBy: user.uid,
    createdAt: ts,
    updatedAt: ts,
  };
  const userPayload = {
    uid: user.uid,
    schoolId,
    email,
    username: memberPayload.username,
    name: memberPayload.name,
    role: 'admin' as const,
    active: true,
    createdAt: ts,
    updatedAt: ts,
  };

  const directoryPayload = {
    id: schoolId,
    academyName: clampString(normalizedDb.securityConfig.academyName, 160, 'SmartCampus Online'),
    directorName: clampString(opts.adminName || user.displayName, 140, 'Director'),
    institutionLevel: level,
    studentCount: Math.max(0, Math.min(1000000, Math.round(normalizedDb.students.length || 0))),
    hasOnlineAccount: true,
    ownerUid: user.uid,
    updatedAt: ts,
  };

  try {
    const batch = writeBatch(firestoreDb);
    batch.set(doc(firestoreDb, 'admins', user.uid), adminPayload);
    batch.set(doc(firestoreDb, 'schools', schoolId), schoolPayload);
    batch.set(doc(firestoreDb, 'schools', schoolId, 'members', user.uid), memberPayload);
    batch.set(doc(firestoreDb, 'users', user.uid), userPayload);
    batch.set(doc(firestoreDb, 'directorDirectory', schoolId), directoryPayload);
    await batch.commit();
    recordQuotaOperation('writes', 5);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `schools/${schoolId}`);
  }

  return {
    schoolId,
    school: schoolPayload as unknown as CloudSchoolSettingsDoc,
    member: memberPayload as unknown as CloudSchoolMember,
    profile: userPayload as unknown as CloudUserProfile,
  };
}

export async function claimStaffInvite(
  user: User,
  invite: StaffInviteRecord
): Promise<{ schoolId: string; member: CloudSchoolMember; profile: CloudUserProfile; school: CloudSchoolSettingsDoc | null }> {
  const uid = user.uid;
  const email = (user.email || '').trim().toLowerCase();
  const ts = serverTimestamp();

  const inviteRef = doc(firestoreDb, 'schools', invite.schoolId, 'invites', invite.id);
  const memberRef = doc(firestoreDb, 'schools', invite.schoolId, 'members', uid);
  const userRef = doc(firestoreDb, 'users', uid);

  const memberPayload = {
    uid,
    schoolId: invite.schoolId,
    email,
    username: clampString(invite.username || email.split('@')[0], 64, 'staff'),
    name: clampString(invite.name || user.displayName, BLUEPRINT_MAX_LENGTHS.name, 'Staff Member'),
    role: invite.role,
    assignedClasses: Array.isArray(invite.assignedClasses) ? invite.assignedClasses.slice(0, 60) : [],
    studentId: invite.studentId || '',
    permissions: Array.isArray(invite.permissions) ? invite.permissions.slice(0, 20) : [],
    inviteId: invite.id,
    active: true,
    createdBy: uid,
    updatedBy: uid,
    createdAt: ts,
    updatedAt: ts,
  };

  const userPayload = {
    uid,
    schoolId: invite.schoolId,
    email,
    username: memberPayload.username,
    name: memberPayload.name,
    role: invite.role,
    active: true,
    createdAt: ts,
    updatedAt: ts,
  };

  try {
    const batch = writeBatch(firestoreDb);
    batch.update(inviteRef, {
      status: 'claimed',
      claimedByUid: uid,
      updatedAt: ts,
      updatedBy: uid,
    });
    batch.set(memberRef, memberPayload);
    batch.set(userRef, userPayload);
    await batch.commit();
    recordQuotaOperation('writes', 3);

    const schoolSnap = await getDoc(doc(firestoreDb, 'schools', invite.schoolId));
    recordQuotaOperation('reads', 1);
    return {
      schoolId: invite.schoolId,
      member: memberPayload as unknown as CloudSchoolMember,
      profile: userPayload as unknown as CloudUserProfile,
      school: schoolSnap.exists() ? (schoolSnap.data() as CloudSchoolSettingsDoc) : null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `schools/${invite.schoolId}/invites/${invite.id}`);
  }
}

export async function createCloudStaffInvite(params: {
  schoolId: string;
  actorUid: string;
  name: string;
  email: string;
  tempPassword?: string;
  role: UserRole;
  assignedClasses?: string[];
  studentId?: string;
  permissions?: string[];
}): Promise<{
  invite: StaffInviteRecord;
  authCreated: boolean;
  needsConsoleEmailProvider: boolean;
  authMessage?: string;
}> {
  const email = params.email.trim().toLowerCase();
  if (!BLUEPRINT_EMAIL_PATTERN.test(email)) {
    throw new Error('Enter a valid email address for staff invitation.');
  }
  const inviteId = normalizeBlueprintId(
    `INV_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    'INV'
  );
  const ts = serverTimestamp();
  const baseInvite: Record<string, unknown> = {
    id: inviteId,
    schoolId: normalizeBlueprintId(params.schoolId, 'SCH'),
    email,
    username: clampString(email.split('@')[0], 64, 'user'),
    name: clampString(params.name, BLUEPRINT_MAX_LENGTHS.name, 'Staff Member'),
    role: params.role,
    assignedClasses: (params.assignedClasses || []).slice(0, 60),
    studentId: clampString(params.studentId, 128),
    permissions: (params.permissions || []).slice(0, 20),
    status: 'pending',
    createdBy: params.actorUid,
    updatedBy: params.actorUid,
    createdAt: ts,
    updatedAt: ts,
  };

  const inviteRef = doc(firestoreDb, 'schools', params.schoolId, 'invites', inviteId);
  try {
    const batch = writeBatch(firestoreDb);
    batch.set(inviteRef, baseInvite);
    await batch.commit();
    recordQuotaOperation('writes', 1);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `schools/${params.schoolId}/invites/${inviteId}`);
  }

  let authCreated = false;
  let needsConsoleEmailProvider = false;
  let authMessage: string | undefined;

  if (params.tempPassword && params.tempPassword.trim().length >= 6) {
    const secAuth = getSecondaryAuth();
    try {
      const cred = await createUserWithEmailAndPassword(secAuth, email, params.tempPassword.trim());
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // Verification email may be retried when the user signs in
      }
      const createdUid = cred.user.uid;
      await signOut(secAuth);

      // Admin pre-activates member + private profile + marks invite claimed atomically
      const b2 = writeBatch(firestoreDb);
      const t2 = serverTimestamp();
      b2.update(inviteRef, {
        status: 'claimed',
        claimedByUid: createdUid,
        updatedAt: t2,
        updatedBy: params.actorUid,
      });
      b2.set(doc(firestoreDb, 'schools', params.schoolId, 'members', createdUid), {
        uid: createdUid,
        schoolId: params.schoolId,
        email,
        username: baseInvite.username,
        name: baseInvite.name,
        role: params.role,
        assignedClasses: baseInvite.assignedClasses,
        studentId: baseInvite.studentId,
        permissions: baseInvite.permissions,
        inviteId,
        active: true,
        createdBy: params.actorUid,
        updatedBy: params.actorUid,
        createdAt: t2,
        updatedAt: t2,
      });
      b2.set(doc(firestoreDb, 'users', createdUid), {
        uid: createdUid,
        schoolId: params.schoolId,
        email,
        username: baseInvite.username,
        name: baseInvite.name,
        role: params.role,
        active: true,
        createdAt: t2,
        updatedAt: t2,
      });
      await b2.commit();
      recordQuotaOperation('writes', 3);
      authCreated = true;
      authMessage = `Account provisioned & verification email sent to ${email}.`;
    } catch (authErr: unknown) {
      try {
        await signOut(secAuth);
      } catch {
        // ignore
      }
      const msg = authErr instanceof Error ? authErr.message : String(authErr);
      if (msg.includes('operation-not-allowed') || msg.includes('admin-restricted-operation')) {
        needsConsoleEmailProvider = true;
        authMessage =
          'Invite saved! Enable Email/Password provider in Firebase Console Authentication to create password logins directly, or ask staff to sign in with Google using this invited email.';
      } else if (msg.includes('email-already-in-use')) {
        authMessage = `Invite saved! ${email} already has a Firebase login and can sign in immediately to claim this role.`;
      } else {
        authMessage = `Invite saved! Auth provisioning note: ${msg}`;
      }
    }
  }

  return {
    invite: {
      ...(baseInvite as unknown as StaffInviteRecord),
      status: authCreated ? 'claimed' : 'pending',
    },
    authCreated,
    needsConsoleEmailProvider,
    authMessage,
  };
}

export async function listSchoolMembersAndInvites(
  schoolId: string
): Promise<{ members: CloudSchoolMember[]; invites: StaffInviteRecord[] }> {
  try {
    const [memSnap, invSnap] = await Promise.all([
      getDocs(query(collection(firestoreDb, 'schools', schoolId, 'members'), limit(300))),
      getDocs(query(collection(firestoreDb, 'schools', schoolId, 'invites'), limit(300))),
    ]);
    recordQuotaOperation('reads', Math.max(1, memSnap.size) + Math.max(1, invSnap.size));
    const members: CloudSchoolMember[] = [];
    const invites: StaffInviteRecord[] = [];
    memSnap.forEach((d) => members.push(d.data() as CloudSchoolMember));
    invSnap.forEach((d) => invites.push(d.data() as StaffInviteRecord));
    return { members, invites };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `schools/${schoolId}/members`);
  }
}

export async function updateCloudMemberAccess(params: {
  schoolId: string;
  actorUid: string;
  member: CloudSchoolMember;
}): Promise<void> {
  const mRef = doc(firestoreDb, 'schools', params.schoolId, 'members', params.member.uid);
  const existing = await getDoc(mRef);
  recordQuotaOperation('reads', 1);
  if (!existing.exists()) {
    throw new Error('Member record not found in Firestore.');
  }
  const prev = existing.data();
  const ts = serverTimestamp();
  const nextMember = {
    uid: params.member.uid,
    schoolId: params.schoolId,
    email: params.member.email,
    username: clampString(params.member.username || prev.username, 64, 'user'),
    name: clampString(params.member.name, BLUEPRINT_MAX_LENGTHS.name, 'User'),
    role: params.member.role,
    assignedClasses: (params.member.assignedClasses || []).slice(0, 60),
    periods: clampString(params.member.periods, 400),
    studentId: clampString(params.member.studentId, 128),
    linkedStaffId: clampString(params.member.linkedStaffId, 128),
    designation: clampString(params.member.designation, 120),
    shift: clampString(params.member.shift, 80),
    permissions: (params.member.permissions || []).slice(0, 20),
    inviteId: prev.inviteId,
    active: Boolean(params.member.active),
    createdBy: prev.createdBy,
    createdAt: prev.createdAt,
    updatedBy: params.actorUid,
    updatedAt: ts,
  };
  const batch = writeBatch(firestoreDb);
  batch.set(mRef, nextMember);
  batch.update(doc(firestoreDb, 'users', params.member.uid), {
    role: params.member.role,
    active: Boolean(params.member.active),
    name: nextMember.name,
    updatedAt: ts,
  });
  await batch.commit();
  recordQuotaOperation('writes', 2);
}

export async function revokeCloudInvite(
  schoolId: string,
  inviteId: string,
  actorUid: string
): Promise<void> {
  const invRef = doc(firestoreDb, 'schools', schoolId, 'invites', inviteId);
  await updateDoc(invRef, {
    status: 'revoked',
    updatedAt: serverTimestamp(),
    updatedBy: actorUid,
  });
  recordQuotaOperation('writes', 1);
}

export interface SubscriptionPatch {
  school?: CloudSchoolSettingsDoc;
  students?: Student[];
  guardians?: GuardianRecord[];
  admissions?: Admission[];
  subjects?: SubjectRecord[];
  attendance?: AttendanceRecord[];
  fees?: FeePayment[];
  expenses?: ExpenseRecord[];
  exams?: Exam[];
  results?: ResultRecord[];
  staff?: StaffMember[];
  staffAttendance?: StaffAttendanceRecord[];
  timetable?: TimetableEntry[];
  notices?: Notice[];
  staffTasks?: StaffTask[];
  gateLogs?: GateLog[];
  biometricProfiles?: BiometricProfile[];
  biometricLogs?: BiometricLog[];
  salaryRecords?: TeacherSalaryRecord[];
  securityLogs?: SecurityEvent[];
  members?: CloudSchoolMember[];
}

export function subscribeToSchoolData(params: {
  schoolId: string;
  member: CloudSchoolMember;
  metaCache: DocMetadataMap;
  onPatch: (patch: SubscriptionPatch, fromServer: boolean) => void;
  onError: (errMsg: string) => void;
}): () => void {
  const { schoolId, member, metaCache, onPatch, onError } = params;
  const unsubs: Unsubscribe[] = [];
  const role = member.role;
  const uid = member.uid;
  const isAdminOrDir = role === 'admin' || role === 'director';
  const isFinance =
    isAdminOrDir ||
    role === 'accountant' ||
    role === 'operator' ||
    (role === 'teacher' && Boolean(member.permissions?.includes('fees')));
  const isReceptionOrAcademicAdmin =
    isAdminOrDir || role === 'receptionist' || role === 'operator';
  const teacherClasses = Array.isArray(member.assignedClasses)
    ? member.assignedClasses.filter(Boolean).slice(0, 30)
    : [];

  const attachQuery = <T>(
    key: keyof SubscriptionPatch,
    colName: string,
    q: Query,
    mapper?: (raw: Record<string, unknown>) => T
  ) => {
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: T[] = [];
        snap.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          if (data.createdAt && data.createdBy) {
            metaCache.set(metaKey(colName, d.id), {
              createdAt: data.createdAt,
              createdBy: String(data.createdBy),
            });
          }
          rows.push(mapper ? mapper(data) : (data as unknown as T));
        });
        recordQuotaOperation('realtimeUpdates', Math.max(1, snap.docChanges().length));
        onPatch({ [key]: rows } as SubscriptionPatch, !snap.metadata.fromCache);
      },
      (err) => {
        console.warn(`Firestore listener error on ${colName}:`, err.message);
        onError(`${colName}: ${err.message}`);
      }
    );
    unsubs.push(unsub);
  };

  // School settings doc listener
  unsubs.push(
    onSnapshot(
      doc(firestoreDb, 'schools', schoolId),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as CloudSchoolSettingsDoc & { createdAt?: unknown; createdBy?: string };
          if (data.createdAt && data.createdBy) {
            metaCache.set(metaKey('schools', schoolId), {
              createdAt: data.createdAt,
              createdBy: String(data.createdBy),
            });
          }
          recordQuotaOperation('realtimeUpdates', 1);
          onPatch({ school: data }, !snap.metadata.fromCache);
        }
      },
      (err) => onError(`school: ${err.message}`)
    )
  );

  // Common read-safe collections for all active school members
  attachQuery<SubjectRecord>(
    'subjects',
    'subjects',
    query(collection(firestoreDb, 'schools', schoolId, 'subjects'), where('schoolId', '==', schoolId), limit(500))
  );
  attachQuery<Exam>(
    'exams',
    'exams',
    query(collection(firestoreDb, 'schools', schoolId, 'exams'), where('schoolId', '==', schoolId), limit(500))
  );
  attachQuery<TimetableEntry>(
    'timetable',
    'timetable',
    query(collection(firestoreDb, 'schools', schoolId, 'timetable'), where('schoolId', '==', schoolId), limit(500))
  );
  attachQuery<Notice>(
    'notices',
    'notices',
    query(collection(firestoreDb, 'schools', schoolId, 'notices'), where('schoolId', '==', schoolId), limit(300))
  );

  // Students
  if (isReceptionOrAcademicAdmin || isFinance) {
    attachQuery<Student>(
      'students',
      'students',
      query(collection(firestoreDb, 'schools', schoolId, 'students'), where('schoolId', '==', schoolId), limit(500)),
      (raw) => ({ ...(raw as unknown as Student), photo: typeof raw.photoUrl === 'string' ? raw.photoUrl : '' })
    );
  } else if (role === 'teacher' && teacherClasses.length > 0) {
    attachQuery<Student>(
      'students',
      'students',
      query(
        collection(firestoreDb, 'schools', schoolId, 'students'),
        where('schoolId', '==', schoolId),
        where('className', 'in', teacherClasses),
        limit(500)
      ),
      (raw) => ({ ...(raw as unknown as Student), photo: typeof raw.photoUrl === 'string' ? raw.photoUrl : '' })
    );
  } else if (role === 'student' && member.studentId) {
    attachQuery<Student>(
      'students',
      'students',
      query(
        collection(firestoreDb, 'schools', schoolId, 'students'),
        where('schoolId', '==', schoolId),
        where('id', '==', member.studentId),
        limit(5)
      ),
      (raw) => ({ ...(raw as unknown as Student), photo: typeof raw.photoUrl === 'string' ? raw.photoUrl : '' })
    );
  }

  // Guardians & Admissions
  if (isReceptionOrAcademicAdmin || isFinance) {
    attachQuery<GuardianRecord>(
      'guardians',
      'guardians',
      query(collection(firestoreDb, 'schools', schoolId, 'guardians'), where('schoolId', '==', schoolId), limit(500))
    );
    attachQuery<Admission>(
      'admissions',
      'admissions',
      query(collection(firestoreDb, 'schools', schoolId, 'admissions'), where('schoolId', '==', schoolId), limit(500))
    );
  } else if (role === 'student' && member.studentId) {
    attachQuery<Admission>(
      'admissions',
      'admissions',
      query(
        collection(firestoreDb, 'schools', schoolId, 'admissions'),
        where('schoolId', '==', schoolId),
        where('studentId', '==', member.studentId),
        limit(50)
      )
    );
  }

  // Attendance & Results
  if (isReceptionOrAcademicAdmin) {
    attachQuery<AttendanceRecord>(
      'attendance',
      'attendance',
      query(collection(firestoreDb, 'schools', schoolId, 'attendance'), where('schoolId', '==', schoolId), limit(500))
    );
    attachQuery<ResultRecord>(
      'results',
      'results',
      query(collection(firestoreDb, 'schools', schoolId, 'results'), where('schoolId', '==', schoolId), limit(500))
    );
  } else if (role === 'teacher' && teacherClasses.length > 0) {
    attachQuery<AttendanceRecord>(
      'attendance',
      'attendance',
      query(
        collection(firestoreDb, 'schools', schoolId, 'attendance'),
        where('schoolId', '==', schoolId),
        where('className', 'in', teacherClasses),
        limit(500)
      )
    );
    attachQuery<ResultRecord>(
      'results',
      'results',
      query(
        collection(firestoreDb, 'schools', schoolId, 'results'),
        where('schoolId', '==', schoolId),
        where('className', 'in', teacherClasses),
        limit(500)
      )
    );
  } else if (role === 'student' && member.studentId) {
    attachQuery<AttendanceRecord>(
      'attendance',
      'attendance',
      query(
        collection(firestoreDb, 'schools', schoolId, 'attendance'),
        where('schoolId', '==', schoolId),
        where('studentId', '==', member.studentId),
        limit(200)
      )
    );
    attachQuery<ResultRecord>(
      'results',
      'results',
      query(
        collection(firestoreDb, 'schools', schoolId, 'results'),
        where('schoolId', '==', schoolId),
        where('studentId', '==', member.studentId),
        limit(200)
      )
    );
  }

  // Fees, Expenses & Salary Records
  if (isFinance) {
    attachQuery<FeePayment>(
      'fees',
      'fees',
      query(collection(firestoreDb, 'schools', schoolId, 'fees'), where('schoolId', '==', schoolId), limit(500))
    );
    attachQuery<ExpenseRecord>(
      'expenses',
      'expenses',
      query(collection(firestoreDb, 'schools', schoolId, 'expenses'), where('schoolId', '==', schoolId), limit(500))
    );
    attachQuery<TeacherSalaryRecord>(
      'salaryRecords',
      'salaryRecords',
      query(collection(firestoreDb, 'schools', schoolId, 'salaryRecords'), where('schoolId', '==', schoolId), limit(300))
    );
  } else if (role === 'student' && member.studentId) {
    attachQuery<FeePayment>(
      'fees',
      'fees',
      query(
        collection(firestoreDb, 'schools', schoolId, 'fees'),
        where('schoolId', '==', schoolId),
        where('studentId', '==', member.studentId),
        limit(200)
      )
    );
  }

  // Staff directory & Staff attendance
  if (isAdminOrDir || isFinance || isReceptionOrAcademicAdmin) {
    attachQuery<StaffMember>(
      'staff',
      'staff',
      query(collection(firestoreDb, 'schools', schoolId, 'staff'), where('schoolId', '==', schoolId), limit(300))
    );
  }
  if (isAdminOrDir) {
    attachQuery<StaffAttendanceRecord>(
      'staffAttendance',
      'staffAttendance',
      query(collection(firestoreDb, 'schools', schoolId, 'staffAttendance'), where('schoolId', '==', schoolId), limit(500))
    );
    attachQuery<SecurityEvent>(
      'securityLogs',
      'auditLogs',
      query(collection(firestoreDb, 'schools', schoolId, 'auditLogs'), where('schoolId', '==', schoolId), limit(200))
    );
    attachQuery<CloudSchoolMember>(
      'members',
      'members',
      query(collection(firestoreDb, 'schools', schoolId, 'members'), where('schoolId', '==', schoolId), limit(300))
    );
    attachQuery<BiometricLog>(
      'biometricLogs',
      'biometricLogs',
      query(collection(firestoreDb, 'schools', schoolId, 'biometricLogs'), where('schoolId', '==', schoolId), limit(300))
    );
  }

  // Staff Tasks
  if (isAdminOrDir) {
    attachQuery<StaffTask>(
      'staffTasks',
      'tasks',
      query(collection(firestoreDb, 'schools', schoolId, 'tasks'), where('schoolId', '==', schoolId), limit(300))
    );
  } else {
    attachQuery<StaffTask>(
      'staffTasks',
      'tasks',
      query(
        collection(firestoreDb, 'schools', schoolId, 'tasks'),
        where('schoolId', '==', schoolId),
        where('assignedToId', '==', uid),
        limit(100)
      )
    );
  }

  // Gate Logs
  if (isAdminOrDir || role === 'bodyguard' || role === 'receptionist') {
    attachQuery<GateLog>(
      'gateLogs',
      'gateLogs',
      query(collection(firestoreDb, 'schools', schoolId, 'gateLogs'), where('schoolId', '==', schoolId), limit(300))
    );
  }

  // Biometric Profiles
  if (isAdminOrDir) {
    attachQuery<BiometricProfile>(
      'biometricProfiles',
      'biometricProfiles',
      query(collection(firestoreDb, 'schools', schoolId, 'biometricProfiles'), where('schoolId', '==', schoolId), limit(300))
    );
  } else {
    attachQuery<BiometricProfile>(
      'biometricProfiles',
      'biometricProfiles',
      query(
        collection(firestoreDb, 'schools', schoolId, 'biometricProfiles'),
        where('schoolId', '==', schoolId),
        where('userId', '==', uid),
        limit(10)
      )
    );
  }

  return () => {
    for (const u of unsubs) {
      try {
        u();
      } catch {
        // ignore unsubscribe cleanup failure
      }
    }
  };
}

export function memberToUserAccount(m: CloudSchoolMember): UserAccount {
  return {
    id: m.uid,
    uid: m.uid,
    email: m.email,
    schoolId: m.schoolId,
    username: m.username || m.email.split('@')[0],
    salt: '',
    passwordHash: '',
    hashIterations: 1,
    role: m.role,
    name: m.name,
    studentId: m.studentId || '',
    linkedStaffId: m.linkedStaffId || '',
    classes: Array.isArray(m.assignedClasses) ? m.assignedClasses : [],
    periods: m.periods || '',
    designation: m.designation || '',
    shift: m.shift || '',
    permissions: Array.isArray(m.permissions) ? m.permissions : [],
    active: m.active !== false,
    createdAt: '',
  };
}

export async function syncDiffToCloud(params: {
  schoolId: string;
  actorUid: string;
  actorName: string;
  role: UserRole;
  ownerUid: string;
  prevDb: AcademyDB;
  nextDb: AcademyDB;
  metaCache: DocMetadataMap;
}): Promise<{ writesCount: number }> {
  const { schoolId, actorUid, ownerUid, role, prevDb, nextDb, metaCache } = params;
  const ts = serverTimestamp();

  const resolveTs = (colName: string, docId: string) => {
    const existing = metaCache.get(metaKey(colName, docId));
    if (existing) {
      return { createdAt: existing.createdAt, updatedAt: ts, createdBy: existing.createdBy };
    }
    return { createdAt: ts, updatedAt: ts, createdBy: actorUid };
  };

  interface PendingOp {
    kind: 'set' | 'delete';
    col: string;
    id: string;
    data?: Record<string, unknown>;
  }

  const ops: PendingOp[] = [];
  const studentClassMap = new Map<string, string>();
  for (const s of nextDb.students) {
    studentClassMap.set(s.id, s.className || 'General');
  }
  const examClassMap = new Map<string, string>();
  for (const ex of nextDb.exams) {
    examClassMap.set(ex.id, ex.className || 'General');
  }

  // Enforce transactional rollLock on newly added/modified student roll numbers in parallel
  const stuDiff = diffCollectionRecords(prevDb.students, nextDb.students);
  let rollLockWrites = 0;
  await Promise.all(
    stuDiff.upserts.map(async (stu) => {
      const prevStu = prevDb.students.find((s) => s.id === stu.id);
      const rollChanged = !prevStu || prevStu.rollNo.trim().toLowerCase() !== stu.rollNo.trim().toLowerCase();
      const stuId = normalizeBlueprintId(stu.id, 'STU');
      if (rollChanged && stu.rollNo.trim()) {
        const rollKey = buildRollLockKey(stu.rollNo);
        await runTransaction(firestoreDb, async (tx) => {
          const lockRef = doc(firestoreDb, 'schools', schoolId, 'rollLocks', rollKey);
          const lockSnap = await tx.get(lockRef);
          if (lockSnap.exists() && lockSnap.data()?.studentId !== stuId) {
            throw new Error(
              `Roll number "${stu.rollNo}" is already assigned to another student in the central database.`
            );
          }
          if (!lockSnap.exists()) {
            tx.set(lockRef, {
              rollKey,
              studentId: stuId,
              schoolId,
              createdAt: serverTimestamp(),
              createdBy: actorUid,
            });
          }
        });
        rollLockWrites += 1;
      }
      const payload = sanitizeStudentPayload({ ...stu, id: stuId }, schoolId, actorUid, resolveTs('students', stuId));
      ops.push({ kind: 'set', col: 'students', id: stuId, data: payload as Record<string, unknown> });
    })
  );
  if (rollLockWrites > 0) {
    recordQuotaOperation('writes', rollLockWrites);
  }
  for (const id of stuDiff.deletes) {
    ops.push({ kind: 'delete', col: 'students', id });
  }

  const queueDiff = <T extends { id: string }>(
    colName: string,
    prevArr: T[] | undefined,
    nextArr: T[] | undefined,
    prefix: string,
    sanitizer: (item: T, tsObj: { createdAt: unknown; updatedAt: unknown; createdBy?: string }) => Record<string, unknown>,
    allowDeletes = true
  ) => {
    const diff = diffCollectionRecords(prevArr || [], nextArr || []);
    for (const item of diff.upserts) {
      const id = normalizeBlueprintId(item.id, prefix);
      const data = sanitizer({ ...item, id }, resolveTs(colName, id));
      ops.push({ kind: 'set', col: colName, id, data });
    }
    if (allowDeletes) {
      for (const delId of diff.deletes) {
        ops.push({ kind: 'delete', col: colName, id: delId });
      }
    }
  };

  queueDiff('guardians', prevDb.guardians, nextDb.guardians, 'GRD', (g, t) =>
    sanitizeGuardianPayload(g, schoolId, actorUid, t)
  );
  queueDiff('admissions', prevDb.admissions, nextDb.admissions, 'ADM', (a, t) =>
    sanitizeAdmissionPayload(a, schoolId, actorUid, t)
  );
  queueDiff('subjects', prevDb.subjects, nextDb.subjects, 'SUB', (s, t) =>
    sanitizeSubjectPayload(s, schoolId, actorUid, t)
  );
  queueDiff('attendance', prevDb.attendance, nextDb.attendance, 'ATT', (a, t) => {
    const deterministicId = normalizeBlueprintId(a.id || buildAttendanceDocId(a.date, a.studentId), 'ATT');
    return sanitizeAttendancePayload({ ...a, id: deterministicId }, schoolId, actorUid, t);
  });
  queueDiff('fees', prevDb.fees, nextDb.fees, 'FEE', (f, t) =>
    sanitizeFeePayload(f, schoolId, actorUid, t, studentClassMap.get(f.studentId) || '')
  );
  queueDiff('expenses', prevDb.expenses, nextDb.expenses, 'EXP', (e, t) =>
    sanitizeExpensePayload(e, schoolId, actorUid, t)
  );
  queueDiff('exams', prevDb.exams, nextDb.exams, 'EXM', (ex, t) =>
    sanitizeExamPayload(ex, schoolId, actorUid, t)
  );
  queueDiff('results', prevDb.results, nextDb.results, 'RES', (r, t) =>
    sanitizeResultPayload(
      r,
      schoolId,
      actorUid,
      t,
      studentClassMap.get(r.studentId) || examClassMap.get(r.examId) || 'General'
    )
  );
  queueDiff('staff', prevDb.staff, nextDb.staff, 'STF', (st, t) =>
    sanitizeStaffPayload(st, schoolId, actorUid, t)
  );
  queueDiff('staffAttendance', prevDb.staffAttendance, nextDb.staffAttendance, 'SAT', (sa, t) =>
    sanitizeStaffAttendancePayload(sa, schoolId, actorUid, t)
  );
  queueDiff('timetable', prevDb.timetable, nextDb.timetable, 'TT', (tt, t) =>
    sanitizeTimetablePayload(tt, schoolId, actorUid, t)
  );
  queueDiff('notices', prevDb.notices, nextDb.notices, 'NTC', (n, t) =>
    sanitizeNoticePayload(n, schoolId, actorUid, t)
  );
  queueDiff('tasks', prevDb.staffTasks, nextDb.staffTasks, 'TSK', (tk, t) =>
    sanitizeTaskPayload(tk, schoolId, actorUid, t)
  );
  queueDiff('gateLogs', prevDb.gateLogs, nextDb.gateLogs, 'GATE', (g, t) =>
    sanitizeGateLogPayload(g, schoolId, actorUid, t)
  );
  queueDiff('biometricProfiles', prevDb.biometricProfiles, nextDb.biometricProfiles, 'BIO', (bp, t) =>
    sanitizeBiometricProfilePayload(bp, schoolId, actorUid, t)
  );
  queueDiff('salaryRecords', prevDb.salaryRecords, nextDb.salaryRecords, 'SAL', (sr, t) =>
    sanitizeSalaryPayload(sr, schoolId, actorUid, t)
  );

  // Append-only collections (biometricLogs & auditLogs: never update/delete existing)
  const prevBioIds = new Set((prevDb.biometricLogs || []).map((l) => l.id));
  for (const log of nextDb.biometricLogs || []) {
    if (!log.id || prevBioIds.has(log.id) || metaCache.has(metaKey('biometricLogs', log.id))) continue;
    const id = normalizeBlueprintId(log.id, 'BLOG');
    ops.push({
      kind: 'set',
      col: 'biometricLogs',
      id,
      data: sanitizeBiometricLogPayload({ ...log, id }, schoolId, actorUid, ts),
    });
  }

  const prevAuditIds = new Set((prevDb.securityLogs || []).map((l) => l.id));
  for (const ev of (nextDb.securityLogs || []).slice(0, 10)) {
    if (!ev.id || prevAuditIds.has(ev.id) || metaCache.has(metaKey('auditLogs', ev.id))) continue;
    const id = normalizeBlueprintId(ev.id, 'LOG');
    ops.push({
      kind: 'set',
      col: 'auditLogs',
      id,
      data: {
        id,
        schoolId,
        timestamp: clampString(ev.timestamp, 64, new Date().toISOString()),
        actor: clampString(ev.actor, BLUEPRINT_MAX_LENGTHS.name, params.actorName || 'User'),
        actorUid,
        role: clampString(ev.role || role, 32, role),
        action: clampString(ev.action, 240, 'Activity'),
        target: clampString(ev.target, 160),
        status: ev.status === 'warning' || ev.status === 'blocked' ? ev.status : 'success',
        createdAt: ts,
      },
    });
  }

  // Check if school-level settings changed and actor is permitted to update them
  const schoolChanged =
    prevDb.securityConfig?.academyName !== nextDb.securityConfig?.academyName ||
    prevDb.securityConfig?.institutionLevel !== nextDb.securityConfig?.institutionLevel ||
    prevDb.securityConfig?.autoLockMinutes !== nextDb.securityConfig?.autoLockMinutes ||
    prevDb.securityConfig?.opEdit !== nextDb.securityConfig?.opEdit ||
    JSON.stringify(prevDb.securityConfig?.hiddenSections || []) !==
      JSON.stringify(nextDb.securityConfig?.hiddenSections || []) ||
    JSON.stringify(prevDb.classes) !== JSON.stringify(nextDb.classes) ||
    JSON.stringify(prevDb.feeTypes) !== JSON.stringify(nextDb.feeTypes) ||
    JSON.stringify(prevDb.feeStructureColumns) !== JSON.stringify(nextDb.feeStructureColumns) ||
    JSON.stringify(prevDb.feeStructures) !== JSON.stringify(nextDb.feeStructures) ||
    JSON.stringify(prevDb.dmcConfig) !== JSON.stringify(nextDb.dmcConfig) ||
    JSON.stringify(prevDb.autoSettings) !== JSON.stringify(nextDb.autoSettings) ||
    JSON.stringify(prevDb.timetablePeriods || []) !== JSON.stringify(nextDb.timetablePeriods || []) ||
    JSON.stringify(prevDb.customFieldSchemas || {}) !== JSON.stringify(nextDb.customFieldSchemas || {}) ||
    JSON.stringify(prevDb.customListOptions || {}) !== JSON.stringify(nextDb.customListOptions || {});

  const canWriteSchool =
    role === 'admin' ||
    role === 'director' ||
    role === 'accountant' ||
    role === 'operator' ||
    role === 'receptionist';

  let totalWrites = 0;

  if (schoolChanged && canWriteSchool) {
    const schoolMeta = metaCache.get(metaKey('schools', schoolId)) || {
      createdAt: ts,
      createdBy: actorUid,
    };
    const fullPayload = sanitizeSchoolSettingsPayload(nextDb, schoolId, ownerUid, actorUid, {
      createdAt: schoolMeta.createdAt,
      updatedAt: ts,
      createdBy: schoolMeta.createdBy,
    });
    const schoolRef = doc(firestoreDb, 'schools', schoolId);
    if (role === 'admin') {
      await updateDoc(schoolRef, fullPayload);
    } else if (role === 'director') {
      const directorPatch: Record<string, unknown> = {
        academyName: fullPayload.academyName,
        institutionLevel: fullPayload.institutionLevel,
        classes: fullPayload.classes,
        dmcConfig: fullPayload.dmcConfig,
        autoSettings: fullPayload.autoSettings,
        updatedAt: ts,
        updatedBy: actorUid,
      };
      if (fullPayload.timetablePeriods !== undefined) directorPatch.timetablePeriods = fullPayload.timetablePeriods;
      if (fullPayload.customFieldSchemas !== undefined) directorPatch.customFieldSchemas = fullPayload.customFieldSchemas;
      if (fullPayload.customListOptions !== undefined) directorPatch.customListOptions = fullPayload.customListOptions;
      await updateDoc(schoolRef, directorPatch);
    } else if (role === 'receptionist' || role === 'operator') {
      const acadPatch: Record<string, unknown> = {
        classes: fullPayload.classes,
        updatedAt: ts,
        updatedBy: actorUid,
      };
      if (fullPayload.timetablePeriods !== undefined) acadPatch.timetablePeriods = fullPayload.timetablePeriods;
      if (fullPayload.customFieldSchemas !== undefined) acadPatch.customFieldSchemas = fullPayload.customFieldSchemas;
      if (fullPayload.customListOptions !== undefined) acadPatch.customListOptions = fullPayload.customListOptions;
      await updateDoc(schoolRef, acadPatch);
    } else {
      const finPatch: Record<string, unknown> = {
        feeTypes: fullPayload.feeTypes,
        feeStructureColumns: fullPayload.feeStructureColumns,
        feeStructures: fullPayload.feeStructures,
        updatedAt: ts,
        updatedBy: actorUid,
      };
      if (fullPayload.customFieldSchemas !== undefined) finPatch.customFieldSchemas = fullPayload.customFieldSchemas;
      if (fullPayload.customListOptions !== undefined) finPatch.customListOptions = fullPayload.customListOptions;
      await updateDoc(schoolRef, finPatch);
    }
    totalWrites += 1;
  }

  // Commit collection batches concurrently (max 420 operations per Firestore batch)
  const CHUNK_SIZE = 420;
  const commitTasks: Promise<void>[] = [];
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const slice = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(firestoreDb);
    for (const op of slice) {
      const ref = doc(firestoreDb, 'schools', schoolId, op.col, op.id);
      if (op.kind === 'delete') {
        batch.delete(ref);
      } else if (op.data) {
        batch.set(ref, op.data);
      }
    }
    commitTasks.push(batch.commit());
    totalWrites += slice.length;
  }
  if (commitTasks.length > 0) {
    await Promise.all(commitTasks);
  }

  if (totalWrites > 0) {
    recordQuotaOperation('writes', totalWrites);
  }
  return { writesCount: totalWrites };
}

export interface MigrationVerificationReport {
  uploadedRecords: number;
  counts: {
    module: string;
    localCount: number;
    cloudCount: number;
    matched: boolean;
  }[];
  allMatched: boolean;
}

export async function migrateLocalWorkspaceToCloud(params: {
  schoolId: string;
  actorUid: string;
  ownerUid: string;
  localDb: AcademyDB;
  onProgress?: (label: string) => void;
}): Promise<MigrationVerificationReport> {
  const { schoolId, actorUid, ownerUid, localDb, onProgress } = params;
  const ts = serverTimestamp();

  onProgress?.('Deduplicating student roll numbers and sanitizing records...');
  const cleanStudents = deduplicateStudentRollNumbers(localDb.students || []);
  const studentClassMap = new Map<string, string>();
  for (const s of cleanStudents) {
    studentClassMap.set(s.id, s.className || 'General');
  }
  const examClassMap = new Map<string, string>();
  for (const e of localDb.exams || []) {
    examClassMap.set(e.id, e.className || 'General');
  }

  // Update school doc settings first if Admin/Director
  const schoolSnap = await getDoc(doc(firestoreDb, 'schools', schoolId));
  recordQuotaOperation('reads', 1);
  const existingSchool = schoolSnap.exists() ? schoolSnap.data() : null;
  const schoolTs = existingSchool
    ? { createdAt: existingSchool.createdAt, updatedAt: ts, createdBy: existingSchool.createdBy }
    : { createdAt: ts, updatedAt: ts, createdBy: actorUid };

  const schoolPayload = sanitizeSchoolSettingsPayload(localDb, schoolId, ownerUid, actorUid, schoolTs);
  await updateDoc(doc(firestoreDb, 'schools', schoolId), schoolPayload);
  recordQuotaOperation('writes', 1);

  interface WriteItem {
    col: string;
    id: string;
    payload: (tsObj: { createdAt: unknown; updatedAt: unknown; createdBy?: string }) => Record<string, unknown>;
    appendOnly?: boolean;
  }
  const items: WriteItem[] = [];

  // Fetch existing rollLocks in a single query instead of sequential per-student roundtrips
  const existingRollLocksSnap = await getDocs(
    query(collection(firestoreDb, 'schools', schoolId, 'rollLocks'), where('schoolId', '==', schoolId), limit(1000))
  );
  recordQuotaOperation('reads', Math.max(1, existingRollLocksSnap.size));
  const existingRollLockKeys = new Set<string>(existingRollLocksSnap.docs.map((d) => d.id));
  const pendingRollLocks: { rollKey: string; studentId: string }[] = [];

  for (const s of cleanStudents) {
    const id = normalizeBlueprintId(s.id, 'STU');
    items.push({
      col: 'students',
      id,
      payload: (t) => sanitizeStudentPayload({ ...s, id }, schoolId, actorUid, t),
    });
    const rollKey = buildRollLockKey(s.rollNo);
    if (!existingRollLockKeys.has(rollKey)) {
      existingRollLockKeys.add(rollKey);
      pendingRollLocks.push({ rollKey, studentId: id });
    }
  }

  if (pendingRollLocks.length > 0) {
    const LOCK_CHUNK = 400;
    const lockBatchPromises: Promise<void>[] = [];
    for (let i = 0; i < pendingRollLocks.length; i += LOCK_CHUNK) {
      const lockSlice = pendingRollLocks.slice(i, i + LOCK_CHUNK);
      const b = writeBatch(firestoreDb);
      for (const lockEntry of lockSlice) {
        b.set(doc(firestoreDb, 'schools', schoolId, 'rollLocks', lockEntry.rollKey), {
          rollKey: lockEntry.rollKey,
          studentId: lockEntry.studentId,
          schoolId,
          createdAt: ts,
          createdBy: actorUid,
        });
      }
      lockBatchPromises.push(b.commit());
    }
    await Promise.all(lockBatchPromises);
    recordQuotaOperation('writes', pendingRollLocks.length);
  }

  for (const g of localDb.guardians || []) {
    const id = normalizeBlueprintId(g.id, 'GRD');
    items.push({ col: 'guardians', id, payload: (t) => sanitizeGuardianPayload({ ...g, id }, schoolId, actorUid, t) });
  }
  for (const a of localDb.admissions || []) {
    const id = normalizeBlueprintId(a.id, 'ADM');
    items.push({ col: 'admissions', id, payload: (t) => sanitizeAdmissionPayload({ ...a, id }, schoolId, actorUid, t) });
  }
  for (const sub of localDb.subjects || []) {
    const id = normalizeBlueprintId(sub.id, 'SUB');
    items.push({ col: 'subjects', id, payload: (t) => sanitizeSubjectPayload({ ...sub, id }, schoolId, actorUid, t) });
  }
  for (const att of localDb.attendance || []) {
    const id = normalizeBlueprintId(att.id || buildAttendanceDocId(att.date, att.studentId), 'ATT');
    items.push({
      col: 'attendance',
      id,
      payload: (t) => sanitizeAttendancePayload({ ...att, id }, schoolId, actorUid, t),
    });
  }
  for (const f of localDb.fees || []) {
    const id = normalizeBlueprintId(f.id, 'FEE');
    items.push({
      col: 'fees',
      id,
      payload: (t) => sanitizeFeePayload({ ...f, id }, schoolId, actorUid, t, studentClassMap.get(f.studentId) || ''),
    });
  }
  for (const e of localDb.expenses || []) {
    const id = normalizeBlueprintId(e.id, 'EXP');
    items.push({ col: 'expenses', id, payload: (t) => sanitizeExpensePayload({ ...e, id }, schoolId, actorUid, t) });
  }
  for (const ex of localDb.exams || []) {
    const id = normalizeBlueprintId(ex.id, 'EXM');
    items.push({ col: 'exams', id, payload: (t) => sanitizeExamPayload({ ...ex, id }, schoolId, actorUid, t) });
  }
  for (const r of localDb.results || []) {
    const id = normalizeBlueprintId(r.id, 'RES');
    items.push({
      col: 'results',
      id,
      payload: (t) =>
        sanitizeResultPayload(
          { ...r, id },
          schoolId,
          actorUid,
          t,
          studentClassMap.get(r.studentId) || examClassMap.get(r.examId) || 'General'
        ),
    });
  }
  for (const st of localDb.staff || []) {
    const id = normalizeBlueprintId(st.id, 'STF');
    items.push({ col: 'staff', id, payload: (t) => sanitizeStaffPayload({ ...st, id }, schoolId, actorUid, t) });
  }
  for (const sa of localDb.staffAttendance || []) {
    const id = normalizeBlueprintId(sa.id, 'SAT');
    items.push({
      col: 'staffAttendance',
      id,
      payload: (t) => sanitizeStaffAttendancePayload({ ...sa, id }, schoolId, actorUid, t),
    });
  }
  for (const tt of localDb.timetable || []) {
    const id = normalizeBlueprintId(tt.id, 'TT');
    items.push({
      col: 'timetable',
      id,
      payload: (t) => sanitizeTimetablePayload({ ...tt, id }, schoolId, actorUid, t),
    });
  }
  for (const n of localDb.notices || []) {
    const id = normalizeBlueprintId(n.id, 'NTC');
    items.push({ col: 'notices', id, payload: (t) => sanitizeNoticePayload({ ...n, id }, schoolId, actorUid, t) });
  }
  for (const tk of localDb.staffTasks || []) {
    const id = normalizeBlueprintId(tk.id, 'TSK');
    items.push({ col: 'tasks', id, payload: (t) => sanitizeTaskPayload({ ...tk, id }, schoolId, actorUid, t) });
  }
  for (const gl of localDb.gateLogs || []) {
    const id = normalizeBlueprintId(gl.id, 'GATE');
    items.push({ col: 'gateLogs', id, payload: (t) => sanitizeGateLogPayload({ ...gl, id }, schoolId, actorUid, t) });
  }
  for (const bp of localDb.biometricProfiles || []) {
    const id = normalizeBlueprintId(bp.id, 'BIO');
    items.push({
      col: 'biometricProfiles',
      id,
      payload: (t) => sanitizeBiometricProfilePayload({ ...bp, id }, schoolId, actorUid, t),
    });
  }
  for (const sr of localDb.salaryRecords || []) {
    const id = normalizeBlueprintId(sr.id, 'SAL');
    items.push({
      col: 'salaryRecords',
      id,
      payload: (t) => sanitizeSalaryPayload({ ...sr, id }, schoolId, actorUid, t),
    });
  }

  onProgress?.(`Uploading ${items.length} records in parallel Firestore batches...`);
  let uploadedRecords = 0;
  const CHUNK = 400;
  const slices: WriteItem[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    slices.push(items.slice(i, i + CHUNK));
  }
  const CONCURRENCY = 3;
  for (let i = 0; i < slices.length; i += CONCURRENCY) {
    const windowSlices = slices.slice(i, i + CONCURRENCY);
    await Promise.all(
      windowSlices.map(async (slice) => {
        const snaps = await Promise.all(
          slice.map((item) => getDoc(doc(firestoreDb, 'schools', schoolId, item.col, item.id)))
        );
        recordQuotaOperation('reads', slice.length);

        const batch = writeBatch(firestoreDb);
        slice.forEach((item, idx) => {
          const snap = snaps[idx];
          const ref = doc(firestoreDb, 'schools', schoolId, item.col, item.id);
          const tObj = snap.exists()
            ? {
                createdAt: snap.data().createdAt,
                createdBy: String(snap.data().createdBy || actorUid),
                updatedAt: ts,
              }
            : { createdAt: ts, createdBy: actorUid, updatedAt: ts };
          batch.set(ref, item.payload(tObj));
        });
        await batch.commit();
        uploadedRecords += slice.length;
        recordQuotaOperation('writes', slice.length);
      })
    );
  }

  onProgress?.('Verifying cloud record counts with getCountFromServer...');
  const checks: { module: string; col: string; localCount: number }[] = [
    { module: 'Students', col: 'students', localCount: cleanStudents.length },
    { module: 'Admissions', col: 'admissions', localCount: (localDb.admissions || []).length },
    { module: 'Attendance', col: 'attendance', localCount: (localDb.attendance || []).length },
    { module: 'Fee Payments', col: 'fees', localCount: (localDb.fees || []).length },
    { module: 'Exams', col: 'exams', localCount: (localDb.exams || []).length },
    { module: 'Results', col: 'results', localCount: (localDb.results || []).length },
  ];

  const counts = await Promise.all(
    checks.map(async (c) => {
      const agg = await getCountFromServer(
        query(collection(firestoreDb, 'schools', schoolId, c.col), where('schoolId', '==', schoolId))
      );
      recordQuotaOperation('reads', 1);
      const cloudCount = agg.data().count;
      return {
        module: c.module,
        localCount: c.localCount,
        cloudCount,
        matched: cloudCount >= c.localCount,
      };
    })
  );

  // Add an immutable migration log
  const logId = normalizeBlueprintId(`LOG_MIG_${Date.now().toString(36)}`, 'LOG');
  const logBatch = writeBatch(firestoreDb);
  logBatch.set(doc(firestoreDb, 'schools', schoolId, 'auditLogs', logId), {
    id: logId,
    schoolId,
    timestamp: normalizeBlueprintDate(undefined),
    actor: clampString(localDb.users[0]?.name, 140, 'Admin'),
    actorUid,
    role: 'admin',
    action: `Verified local-to-cloud workspace migration (${uploadedRecords} records synced)`,
    status: 'success',
    createdAt: ts,
  });
  await logBatch.commit();
  recordQuotaOperation('writes', 1);

  return {
    uploadedRecords,
    counts,
    allMatched: counts.every((c) => c.matched),
  };
}

export interface CloudDirectorDirectoryDoc {
  id: string;
  academyName: string;
  directorName: string;
  institutionLevel: InstitutionLevel;
  studentCount: number;
  hasOnlineAccount: true;
  ownerUid: string;
  updatedAt?: unknown;
}

export async function fetchOnlineDirectorDirectoryWithStatus(
  maxItems = 100
): Promise<{ entries: CloudDirectorDirectoryDoc[]; ok: boolean; error?: string }> {
  try {
    const q = query(
      collection(firestoreDb, 'directorDirectory'),
      where('hasOnlineAccount', '==', true),
      limit(Math.max(1, Math.min(100, maxItems)))
    );
    let snap;
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      try {
        snap = await getDocsFromServer(q);
      } catch (serverErr) {
        const msg = (serverErr instanceof Error ? serverErr.message : String(serverErr || '')).toLowerCase();
        if (
          msg.includes('offline') ||
          msg.includes('unavailable') ||
          msg.includes('network') ||
          msg.includes('failed to fetch')
        ) {
          snap = await getDocs(q);
        } else {
          throw serverErr;
        }
      }
    } else {
      snap = await getDocs(q);
    }
    recordQuotaOperation('reads', Math.max(1, snap.size));
    const list: CloudDirectorDirectoryDoc[] = [];
    snap.forEach((d) => {
      const data = d.data() as Partial<CloudDirectorDirectoryDoc>;
      if (data && data.id && data.academyName) {
        list.push({
          id: data.id,
          academyName: clampString(data.academyName, 160, 'SmartCampus Online'),
          directorName: clampString(data.directorName, 140, 'Director'),
          institutionLevel:
            data.institutionLevel === 'school' ||
            data.institutionLevel === 'college' ||
            data.institutionLevel === 'university'
              ? data.institutionLevel
              : 'all',
          studentCount: Math.max(0, Number(data.studentCount) || 0),
          hasOnlineAccount: true,
          ownerUid: String(data.ownerUid || ''),
          updatedAt: data.updatedAt,
        });
      }
    });
    return { entries: list, ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Online Directors directory.';
    console.warn('Could not fetch directorDirectory:', err);
    return { entries: [], ok: false, error: message };
  }
}

export async function fetchOnlineDirectorDirectory(
  maxItems = 100
): Promise<CloudDirectorDirectoryDoc[]> {
  const res = await fetchOnlineDirectorDirectoryWithStatus(maxItems);
  return res.entries;
}

export async function upsertOnlineDirectorDirectory(params: {
  schoolId: string;
  ownerUid: string;
  authUid?: string;
  academyName: string;
  directorName: string;
  institutionLevel?: InstitutionLevel;
  studentCount: number;
}): Promise<{ ok: boolean; error?: string }> {
  const safeSchoolId = normalizeBlueprintId(params.schoolId, 'SCH');
  const safeAuthUid = normalizeBlueprintId(params.authUid || params.ownerUid, 'USR');
  const level: InstitutionLevel =
    params.institutionLevel === 'school' ||
    params.institutionLevel === 'college' ||
    params.institutionLevel === 'university'
      ? params.institutionLevel
      : 'all';
  const ref = doc(firestoreDb, 'directorDirectory', safeSchoolId);
  const commonFields = {
    academyName: clampString(params.academyName, 160, 'SmartCampus Online'),
    directorName: clampString(params.directorName, 140, 'Director'),
    institutionLevel: level,
    studentCount: Math.max(0, Math.min(1000000, Math.round(Number(params.studentCount) || 0))),
    hasOnlineAccount: true,
    updatedAt: serverTimestamp(),
  };
  try {
    const existingSnap = await getDoc(ref);
    recordQuotaOperation('reads', 1);
    if (existingSnap.exists()) {
      await updateDoc(ref, commonFields);
    } else {
      await setDoc(ref, {
        id: safeSchoolId,
        ...commonFields,
        ownerUid: safeAuthUid,
      });
    }
    recordQuotaOperation('writes', 1);
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not publish online director entry.';
    console.warn('Could not update directorDirectory catalog:', err);
    return { ok: false, error: message };
  }
}

