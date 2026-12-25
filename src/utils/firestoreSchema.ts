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
  StaffAttendanceRecord,
  StaffMember,
  StaffTask,
  Student,
  SubjectRecord,
  TeacherSalaryRecord,
  TimetableEntry,
  UserRole,
} from '../types/academy';

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
export const BLUEPRINT_ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const BLUEPRINT_DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const BLUEPRINT_EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const BLUEPRINT_MAX_LENGTHS = {
  id: 128,
  schoolId: 128,
  rollNo: 40,
  name: 140,
  academyName: 160,
  guardian: 140,
  className: 80,
  phone: 32,
  cnic: 32,
  dob: 20,
  date: 10,
  gender: 24,
  address: 300,
  photoUrl: 512,
  email: 160,
  username: 64,
  subject: 120,
  teacherName: 140,
  receiptNo: 64,
  feeType: 80,
  method: 60,
  notes: 500,
  noticeTitle: 160,
  noticeMessage: 1200,
  action: 240,
  target: 160,
  timestamp: 64,
  grade: 16,
  year: 20,
  periods: 400,
  designation: 120,
  shift: 80,
  gate: 80,
  purpose: 240,
  duty: 240,
  subjects: 300,
  note400: 400,
  time: 32,
  area: 120,
  credentialId: 256,
  templateHash: 256,
  roleLabel: 80,
  category: 80,
  vendor: 140,
} as const;

export const VALID_ROLES: UserRole[] = [
  'admin',
  'director',
  'teacher',
  'accountant',
  'receptionist',
  'operator',
  'student',
  'class4',
  'bodyguard',
];

export const FREE_TIER_DAILY_LIMITS = {
  reads: 50000,
  writes: 20000,
  realtimeUpdates: 50000,
} as const;

const QUOTA_STORAGE_KEY = 'bfaFirestoreQuotaTelemetry_v1';

export function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const s = String(val ?? '').trim();
  if (!s) return fallback;
  return s.slice(0, maxLen);
}

export function normalizeBlueprintId(raw: unknown, prefix = 'DOC'): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, BLUEPRINT_MAX_LENGTHS.id);
  if (cleaned && BLUEPRINT_ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeBlueprintDate(raw: unknown, fallback = '2026-01-01'): string {
  const s = String(raw ?? '').trim().slice(0, 10);
  if (BLUEPRINT_DATE_PATTERN.test(s)) return s;
  const iso = new Date().toISOString().slice(0, 10);
  return BLUEPRINT_DATE_PATTERN.test(iso) ? iso : fallback;
}

export function buildAttendanceDocId(date: string, studentId: string): string {
  const safeDate = normalizeBlueprintDate(date);
  const safeStudent = normalizeBlueprintId(studentId, 'STU');
  return normalizeBlueprintId(`ATT_${safeDate}_${safeStudent}`, 'ATT');
}

export function buildRollLockKey(rollNo: string): string {
  const clean = String(rollNo || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  return normalizeBlueprintId(`ROLL_${clean || 'unknown'}`, 'ROLL');
}

export function findDuplicateStudentRoll(
  students: Pick<Student, 'id' | 'rollNo'>[],
  rollNo: string,
  excludeId?: string
): Pick<Student, 'id' | 'rollNo'> | null {
  const norm = String(rollNo || '').trim().toLowerCase();
  if (!norm) return null;
  return (
    students.find(
      (s) => s.id !== excludeId && String(s.rollNo || '').trim().toLowerCase() === norm
    ) || null
  );
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

export function sanitizeCustomFields(
  raw: Record<string, unknown> | undefined
): Record<string, string | number | boolean> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const [rawKey, val] of Object.entries(raw)) {
    if (count >= 40) break;
    const key = clampString(rawKey, 64).replace(/[^a-zA-Z0-9_\-]/g, '_');
    if (!key) continue;
    if (typeof val === 'boolean') {
      out[key] = val;
      count++;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      out[key] = val;
      count++;
    } else if (val !== undefined && val !== null) {
      out[key] = clampString(val, 400);
      count++;
    }
  }
  return count > 0 ? out : undefined;
}

export function sanitizeStudentPayload(
  s: Student,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  const safeId = normalizeBlueprintId(s.id, 'STU');
  const safePhoto =
    s.photo && s.photo.length <= BLUEPRINT_MAX_LENGTHS.photoUrl && !s.photo.startsWith('data:image/')
      ? clampString(s.photo, BLUEPRINT_MAX_LENGTHS.photoUrl)
      : undefined;
  return stripUndefined({
    id: safeId,
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    rollNo: clampString(s.rollNo, BLUEPRINT_MAX_LENGTHS.rollNo, safeId.slice(-6)),
    name: clampString(s.name, BLUEPRINT_MAX_LENGTHS.name, 'Student'),
    guardian: clampString(s.guardian, BLUEPRINT_MAX_LENGTHS.guardian, 'Guardian'),
    className: clampString(s.className, BLUEPRINT_MAX_LENGTHS.className, 'General'),
    phone: clampString(s.phone, BLUEPRINT_MAX_LENGTHS.phone),
    dob: clampString(s.dob, BLUEPRINT_MAX_LENGTHS.dob),
    date: normalizeBlueprintDate(s.date),
    gender: clampString(s.gender, BLUEPRINT_MAX_LENGTHS.gender),
    status: s.status === 'Inactive' ? 'Inactive' : 'Active',
    address: clampString(s.address, BLUEPRINT_MAX_LENGTHS.address),
    photoUrl: safePhoto,
    customFields: sanitizeCustomFields(s.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeGuardianPayload(
  g: GuardianRecord,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  const safeId = normalizeBlueprintId(g.id, 'GRD');
  return stripUndefined({
    id: safeId,
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    name: clampString(g.name, BLUEPRINT_MAX_LENGTHS.name, 'Guardian'),
    relation: clampString(g.relation, 60, 'Parent'),
    phone: clampString(g.phone, BLUEPRINT_MAX_LENGTHS.phone),
    cnic: clampString(g.cnic, BLUEPRINT_MAX_LENGTHS.cnic),
    address: clampString(g.address, BLUEPRINT_MAX_LENGTHS.address),
    studentIds: (Array.isArray(g.studentIds) ? g.studentIds : [])
      .slice(0, 20)
      .map((id) => normalizeBlueprintId(id, 'STU')),
    customFields: sanitizeCustomFields(g.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeAdmissionPayload(
  a: Admission,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  return stripUndefined({
    id: normalizeBlueprintId(a.id, 'ADM'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    studentId: normalizeBlueprintId(a.studentId, 'STU'),
    date: normalizeBlueprintDate(a.date),
    className: clampString(a.className, BLUEPRINT_MAX_LENGTHS.className, 'General'),
    year: clampString(a.year, BLUEPRINT_MAX_LENGTHS.year, String(new Date().getFullYear())),
    fee: Math.max(0, Number(a.fee) || 0),
    totalFee: Math.max(0, Number(a.totalFee) || 0),
    status: clampString(a.status, 40, 'Enrolled'),
    auto: Boolean(a.auto),
    customFields: sanitizeCustomFields(a.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeSubjectPayload(
  sub: SubjectRecord,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  return stripUndefined({
    id: normalizeBlueprintId(sub.id, 'SUB'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    name: clampString(sub.name, BLUEPRINT_MAX_LENGTHS.subject, 'Subject'),
    code: clampString(sub.code, 32),
    className: clampString(sub.className, BLUEPRINT_MAX_LENGTHS.className, 'General'),
    teacherId: clampString(sub.teacherId, BLUEPRINT_MAX_LENGTHS.id),
    maxMarks: Math.max(0, Math.min(10000, Number(sub.maxMarks) || 100)),
    customFields: sanitizeCustomFields(sub.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeAttendancePayload(
  a: AttendanceRecord,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  const safeId = normalizeBlueprintId(a.id || buildAttendanceDocId(a.date, a.studentId), 'ATT');
  return stripUndefined({
    id: safeId,
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    studentId: normalizeBlueprintId(a.studentId, 'STU'),
    className: clampString(a.className, BLUEPRINT_MAX_LENGTHS.className, 'General'),
    date: normalizeBlueprintDate(a.date),
    status: clampString(a.status, 40, 'Present'),
    customFields: sanitizeCustomFields(a.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeFeePayload(
  f: FeePayment,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string },
  resolvedClassName = ''
) {
  return stripUndefined({
    id: normalizeBlueprintId(f.id, 'FEE'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    receiptNo: clampString(f.receiptNo, BLUEPRINT_MAX_LENGTHS.receiptNo, `RCP-${Date.now().toString(36)}`),
    studentId: normalizeBlueprintId(f.studentId, 'STU'),
    className: clampString(resolvedClassName, BLUEPRINT_MAX_LENGTHS.className) || undefined,
    type: clampString(f.type, BLUEPRINT_MAX_LENGTHS.feeType, 'Tuition Fee'),
    totalFee: f.totalFee === '' || f.totalFee === undefined ? undefined : Math.max(0, Number(f.totalFee) || 0),
    amount: Math.max(0, Number(f.amount) || 0),
    date: normalizeBlueprintDate(f.date),
    method: clampString(f.method, BLUEPRINT_MAX_LENGTHS.method, 'Cash'),
    status: clampString(f.status, 40, 'Paid'),
    notes: clampString(f.notes, BLUEPRINT_MAX_LENGTHS.notes),
    customFields: sanitizeCustomFields(f.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeExpensePayload(
  e: ExpenseRecord,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  return stripUndefined({
    id: normalizeBlueprintId(e.id, 'EXP'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    title: clampString(e.title, BLUEPRINT_MAX_LENGTHS.academyName, 'Expense'),
    category: clampString(e.category, BLUEPRINT_MAX_LENGTHS.category, 'Operations'),
    amount: Math.max(0, Number(e.amount) || 0),
    date: normalizeBlueprintDate(e.date),
    method: clampString(e.method, BLUEPRINT_MAX_LENGTHS.method, 'Cash'),
    vendor: clampString(e.vendor, BLUEPRINT_MAX_LENGTHS.vendor),
    notes: clampString(e.notes, BLUEPRINT_MAX_LENGTHS.notes),
    status: clampString(e.status, 40, 'Approved'),
    customFields: sanitizeCustomFields(e.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeExamPayload(
  ex: Exam,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  const subjects = (Array.isArray(ex.subjects) ? ex.subjects : []).slice(0, 25).map((sub) => ({
    subject: clampString(sub.subject, BLUEPRINT_MAX_LENGTHS.subject, 'Subject'),
    marks: Math.max(0, Number(sub.marks) || 0),
  }));
  return stripUndefined({
    id: normalizeBlueprintId(ex.id, 'EXM'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    name: clampString(ex.name, BLUEPRINT_MAX_LENGTHS.name, 'Exam'),
    className: clampString(ex.className, BLUEPRINT_MAX_LENGTHS.className, 'General'),
    subject: clampString(ex.subject, BLUEPRINT_MAX_LENGTHS.subject, subjects[0]?.subject || 'General'),
    subjects,
    date: normalizeBlueprintDate(ex.date),
    totalMarks: Math.max(0, Number(ex.totalMarks) || 0),
    status: clampString(ex.status, 40, 'Scheduled'),
    customFields: sanitizeCustomFields(ex.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeResultPayload(
  r: ResultRecord,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string },
  resolvedClassName = 'General'
) {
  const subjectMarks = (Array.isArray(r.subjectMarks) ? r.subjectMarks : []).slice(0, 25).map((sm) => ({
    subject: clampString(sm.subject, BLUEPRINT_MAX_LENGTHS.subject, 'Subject'),
    maxMarks: Math.max(0, Number(sm.maxMarks) || 0),
    marks: Math.max(0, Number(sm.marks) || 0),
  }));
  return stripUndefined({
    id: normalizeBlueprintId(r.id, 'RES'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    studentId: normalizeBlueprintId(r.studentId, 'STU'),
    className: clampString(resolvedClassName, BLUEPRINT_MAX_LENGTHS.className, 'General'),
    examId: normalizeBlueprintId(r.examId, 'EXM'),
    subjectMarks,
    marks: Math.max(0, Number(r.marks) || 0),
    totalMarks: Math.max(0, Number(r.totalMarks) || 0),
    grade: clampString(r.grade, BLUEPRINT_MAX_LENGTHS.grade),
    date: normalizeBlueprintDate(r.date),
    customFields: sanitizeCustomFields(r.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeStaffPayload(
  st: StaffMember,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  return stripUndefined({
    id: normalizeBlueprintId(st.id, 'STF'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    name: clampString(st.name, BLUEPRINT_MAX_LENGTHS.name, 'Staff Member'),
    role: clampString(st.role, 60, 'Other'),
    phone: clampString(st.phone, BLUEPRINT_MAX_LENGTHS.phone),
    cnic: clampString(st.cnic, BLUEPRINT_MAX_LENGTHS.cnic),
    joinDate: normalizeBlueprintDate(st.joinDate),
    shift: clampString(st.shift, 60, 'Morning'),
    duty: clampString(st.duty, BLUEPRINT_MAX_LENGTHS.duty),
    subjects: clampString(st.subjects, BLUEPRINT_MAX_LENGTHS.subjects),
    salary: Math.max(0, Number(st.salary) || 0),
    status: clampString(st.status, 40, 'Active'),
    address: clampString(st.address, BLUEPRINT_MAX_LENGTHS.address),
    customFields: sanitizeCustomFields(st.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeStaffAttendancePayload(
  sa: StaffAttendanceRecord,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  return stripUndefined({
    id: normalizeBlueprintId(sa.id, 'SAT'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    staffId: normalizeBlueprintId(sa.staffId, 'STF'),
    date: normalizeBlueprintDate(sa.date),
    status: clampString(sa.status, 40, 'Present'),
    note: clampString(sa.note, BLUEPRINT_MAX_LENGTHS.note400),
    customFields: sanitizeCustomFields(sa.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeTimetablePayload(
  tt: TimetableEntry,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  const validDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
  return stripUndefined({
    id: normalizeBlueprintId(tt.id, 'TT'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    day: validDays.includes(tt.day) ? tt.day : 'Monday',
    period: Math.min(24, Math.max(1, Math.round(Number(tt.period) || 1))),
    periodKey: tt.periodKey ? clampString(tt.periodKey, 64) : undefined,
    periodLabel: tt.periodLabel ? clampString(tt.periodLabel, 80) : undefined,
    className: clampString(tt.className, BLUEPRINT_MAX_LENGTHS.className, 'All Classes'),
    subject: clampString(tt.subject, BLUEPRINT_MAX_LENGTHS.subject, 'Period'),
    entryType: clampString(tt.entryType, 40, 'class'),
    teacherId: clampString(tt.teacherId, BLUEPRINT_MAX_LENGTHS.id),
    teacherName: clampString(tt.teacherName, BLUEPRINT_MAX_LENGTHS.teacherName, ''),
    start: clampString(tt.start, 24),
    end: clampString(tt.end, 24),
    notes: clampString(tt.notes, BLUEPRINT_MAX_LENGTHS.note400),
    customFields: sanitizeCustomFields(tt.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeNoticePayload(
  n: Notice,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  return stripUndefined({
    id: normalizeBlueprintId(n.id, 'NTC'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    title: clampString(n.title, BLUEPRINT_MAX_LENGTHS.noticeTitle, 'Notice'),
    target: clampString(n.target, 64, 'all'),
    message: clampString(n.message, BLUEPRINT_MAX_LENGTHS.noticeMessage, 'Announcement'),
    date: normalizeBlueprintDate(n.date),
    author: clampString(n.author, BLUEPRINT_MAX_LENGTHS.name, 'Administration'),
    customFields: sanitizeCustomFields(n.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeTaskPayload(
  t: StaffTask,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  return stripUndefined({
    id: normalizeBlueprintId(t.id, 'TSK'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    assignedToId: normalizeBlueprintId(t.assignedToId, 'USR'),
    title: clampString(t.title, BLUEPRINT_MAX_LENGTHS.noticeTitle, 'Task'),
    area: clampString(t.area, BLUEPRINT_MAX_LENGTHS.area, 'Campus'),
    dueDate: normalizeBlueprintDate(t.dueDate),
    status: clampString(t.status, 40, 'Pending'),
    notes: clampString(t.notes, BLUEPRINT_MAX_LENGTHS.notes),
    customFields: sanitizeCustomFields(t.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeGateLogPayload(
  g: GateLog,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  return stripUndefined({
    id: normalizeBlueprintId(g.id, 'GATE'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    guardId: normalizeBlueprintId(g.guardId, 'USR'),
    guardName: clampString(g.guardName, BLUEPRINT_MAX_LENGTHS.name, 'Guard'),
    visitorName: clampString(g.visitorName, BLUEPRINT_MAX_LENGTHS.name, 'Visitor'),
    phone: clampString(g.phone, BLUEPRINT_MAX_LENGTHS.phone),
    purpose: clampString(g.purpose, BLUEPRINT_MAX_LENGTHS.purpose, 'Visit'),
    gate: clampString(g.gate, BLUEPRINT_MAX_LENGTHS.gate, 'Main Gate'),
    date: normalizeBlueprintDate(g.date),
    timeIn: clampString(g.timeIn, BLUEPRINT_MAX_LENGTHS.time, '08:00 AM'),
    timeOut: clampString(g.timeOut, BLUEPRINT_MAX_LENGTHS.time),
    status: clampString(g.status, 40, 'Inside'),
    customFields: sanitizeCustomFields(g.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeBiometricProfilePayload(
  p: BiometricProfile,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  return stripUndefined({
    id: normalizeBlueprintId(p.id, 'BIO'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    entityType: p.entityType === 'director' || p.entityType === 'student' ? p.entityType : 'staff',
    entityId: normalizeBlueprintId(p.entityId, 'ENT'),
    userId: p.userId ? clampString(p.userId, BLUEPRINT_MAX_LENGTHS.id) : undefined,
    displayName: clampString(p.displayName, BLUEPRINT_MAX_LENGTHS.name, 'User'),
    roleLabel: clampString(p.roleLabel, BLUEPRINT_MAX_LENGTHS.roleLabel, 'Staff'),
    credentialId: clampString(p.credentialId, BLUEPRINT_MAX_LENGTHS.credentialId, 'cred'),
    templateHash: clampString(p.templateHash, BLUEPRINT_MAX_LENGTHS.templateHash, 'hash'),
    method: p.method === 'fingerprint-pad' ? 'fingerprint-pad' : 'webauthn',
    enrolledAt: clampString(p.enrolledAt, BLUEPRINT_MAX_LENGTHS.time, normalizeBlueprintDate(undefined)),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeBiometricLogPayload(
  l: BiometricLog,
  schoolId: string,
  actorUid: string,
  createdAt: unknown
) {
  return {
    id: normalizeBlueprintId(l.id, 'BLOG'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    profileId: normalizeBlueprintId(l.profileId, 'BIO'),
    entityType: l.entityType === 'director' || l.entityType === 'student' ? l.entityType : 'staff',
    entityId: normalizeBlueprintId(l.entityId, 'ENT'),
    displayName: clampString(l.displayName, BLUEPRINT_MAX_LENGTHS.name, 'User'),
    roleLabel: clampString(l.roleLabel, BLUEPRINT_MAX_LENGTHS.roleLabel, 'Staff'),
    date: normalizeBlueprintDate(l.date),
    time: clampString(l.time, BLUEPRINT_MAX_LENGTHS.time, '08:00 AM'),
    action: l.action === 'Check Out' || l.action === 'Portal Login' ? l.action : 'Check In',
    method: l.method === 'fingerprint-pad' ? 'fingerprint-pad' : 'webauthn',
    status: l.status === 'Rejected' ? 'Rejected' : 'Verified',
    createdBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt,
  };
}

export function sanitizeSalaryPayload(
  sr: TeacherSalaryRecord,
  schoolId: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  return stripUndefined({
    id: normalizeBlueprintId(sr.id, 'SAL'),
    schoolId: normalizeBlueprintId(schoolId, 'SCH'),
    userId: sr.userId ? clampString(sr.userId, BLUEPRINT_MAX_LENGTHS.id) : undefined,
    staffName: clampString(sr.staffName, BLUEPRINT_MAX_LENGTHS.name, 'Staff'),
    roleLabel: clampString(sr.roleLabel, BLUEPRINT_MAX_LENGTHS.roleLabel, 'Teacher'),
    baseSalary: Math.max(0, Number(sr.baseSalary) || 0),
    incrementPct: Number.isFinite(Number(sr.incrementPct)) ? Number(sr.incrementPct) : 0,
    incrementAmount: Number.isFinite(Number(sr.incrementAmount)) ? Number(sr.incrementAmount) : 0,
    newSalary: Math.max(0, Number(sr.newSalary) || 0),
    effectiveDate: normalizeBlueprintDate(sr.effectiveDate),
    notes: clampString(sr.notes, BLUEPRINT_MAX_LENGTHS.note400),
    customFields: sanitizeCustomFields(sr.customFields),
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function sanitizeSchoolSettingsPayload(
  db: AcademyDB,
  schoolId: string,
  ownerUid: string,
  actorUid: string,
  timestamps: { createdAt: unknown; updatedAt: unknown; createdBy?: string }
) {
  const level: InstitutionLevel = db.securityConfig?.institutionLevel || 'all';
  const timetablePeriods = Array.isArray(db.timetablePeriods)
    ? db.timetablePeriods.slice(0, 40).map((p, idx) => ({
        key: clampString(p.key, 64, `p_${idx + 1}`),
        order: Math.max(1, Math.min(40, Number(p.order) || idx + 1)),
        label: clampString(p.label, 80, `Period ${idx + 1}`),
        start: clampString(p.start, 24),
        end: clampString(p.end, 24),
        defaultType: clampString(p.defaultType, 40, 'class'),
      }))
    : undefined;
  return stripUndefined({
    id: normalizeBlueprintId(schoolId, 'SCH'),
    academyName: clampString(db.securityConfig?.academyName, BLUEPRINT_MAX_LENGTHS.academyName, 'SmartCampus'),
    institutionLevel: ['school', 'college', 'university', 'all'].includes(level) ? level : 'all',
    ownerUid: normalizeBlueprintId(ownerUid, 'USR'),
    classes: (Array.isArray(db.classes) ? db.classes : []).slice(0, 80).map((c) => clampString(c, 80)),
    feeTypes: (Array.isArray(db.feeTypes) ? db.feeTypes : []).slice(0, 40).map((ft) => clampString(ft, 80)),
    feeStructureColumns: (Array.isArray(db.feeStructureColumns) ? db.feeStructureColumns : []).slice(0, 30),
    feeStructures: (Array.isArray(db.feeStructures) ? db.feeStructures : []).slice(0, 80),
    dmcConfig: {
      ...(db.dmcConfig || {}),
      customHeaderImage: '',
      customWatermarkImage: '',
    },
    autoSettings: db.autoSettings || {},
    securityConfigPublic: {
      academyName: clampString(db.securityConfig?.academyName, BLUEPRINT_MAX_LENGTHS.academyName, 'SmartCampus'),
      institutionLevel: level,
      autoLockMinutes: db.securityConfig?.autoLockMinutes ?? 15,
      opEdit: Boolean(db.securityConfig?.opEdit),
      hiddenSections: Array.isArray(db.securityConfig?.hiddenSections)
        ? db.securityConfig.hiddenSections.slice(0, 25)
        : [],
    },
    timetablePeriods,
    customFieldSchemas:
      db.customFieldSchemas && typeof db.customFieldSchemas === 'object' ? db.customFieldSchemas : undefined,
    customListOptions:
      db.customListOptions && typeof db.customListOptions === 'object' ? db.customListOptions : undefined,
    createdBy: normalizeBlueprintId(timestamps.createdBy || actorUid, 'USR'),
    updatedBy: normalizeBlueprintId(actorUid, 'USR'),
    createdAt: timestamps.createdAt,
    updatedAt: timestamps.updatedAt,
  });
}

export function diffCollectionRecords<T extends { id: string }>(
  prev: T[] = [],
  next: T[] = []
): { upserts: T[]; deletes: string[] } {
  const prevMap = new Map<string, string>();
  for (const item of prev) {
    if (item && item.id) {
      prevMap.set(item.id, JSON.stringify(item));
    }
  }
  const nextIds = new Set<string>();
  const upserts: T[] = [];
  for (const item of next) {
    if (!item || !item.id) continue;
    nextIds.add(item.id);
    const serialized = JSON.stringify(item);
    if (prevMap.get(item.id) !== serialized) {
      upserts.push(item);
    }
  }
  const deletes: string[] = [];
  for (const id of prevMap.keys()) {
    if (!nextIds.has(id)) deletes.push(id);
  }
  return { upserts, deletes };
}

export interface DailyQuotaSnapshot {
  dayKey: string;
  reads: number;
  writes: number;
  realtimeUpdates: number;
  limits: {
    reads: number;
    writes: number;
    realtimeUpdates: number;
  };
  readsPct: number;
  writesPct: number;
  realtimePct: number;
  maxPct: number;
  nearLimit: boolean;
}

function currentPacificDayKey(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function recordQuotaOperation(
  kind: 'reads' | 'writes' | 'realtimeUpdates',
  units = 1
): DailyQuotaSnapshot {
  const dayKey = currentPacificDayKey();
  const base = { dayKey, reads: 0, writes: 0, realtimeUpdates: 0 };
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(QUOTA_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.dayKey === dayKey) {
        base.reads = Number(parsed.reads) || 0;
        base.writes = Number(parsed.writes) || 0;
        base.realtimeUpdates = Number(parsed.realtimeUpdates) || 0;
      }
    }
  } catch {
    // ignore storage parse failure
  }
  base[kind] += Math.max(0, units);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(QUOTA_STORAGE_KEY, JSON.stringify(base));
    }
  } catch {
    // ignore
  }
  return computeQuotaSnapshot(base);
}

export function getDailyQuotaSnapshot(): DailyQuotaSnapshot {
  const dayKey = currentPacificDayKey();
  const base = { dayKey, reads: 0, writes: 0, realtimeUpdates: 0 };
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(QUOTA_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.dayKey === dayKey) {
        base.reads = Number(parsed.reads) || 0;
        base.writes = Number(parsed.writes) || 0;
        base.realtimeUpdates = Number(parsed.realtimeUpdates) || 0;
      }
    }
  } catch {
    // ignore
  }
  return computeQuotaSnapshot(base);
}

export function computeQuotaSnapshot(counts: {
  dayKey: string;
  reads: number;
  writes: number;
  realtimeUpdates: number;
}): DailyQuotaSnapshot {
  const readsPct = Math.round((counts.reads / FREE_TIER_DAILY_LIMITS.reads) * 100);
  const writesPct = Math.round((counts.writes / FREE_TIER_DAILY_LIMITS.writes) * 100);
  const realtimePct = Math.round((counts.realtimeUpdates / FREE_TIER_DAILY_LIMITS.realtimeUpdates) * 100);
  const maxPct = Math.max(readsPct, writesPct, realtimePct);
  return {
    ...counts,
    limits: { ...FREE_TIER_DAILY_LIMITS },
    readsPct,
    writesPct,
    realtimePct,
    maxPct,
    nearLimit: maxPct >= 75,
  };
}
