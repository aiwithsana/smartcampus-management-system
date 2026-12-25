import type {
  AcademyDB,
  CampusAreaLockConfig,
  DayStats,
  DmcTemplateConfig,
  EditionConfig,
  Exam,
  FeeCardTemplateConfig,
  FeeColumn,
  FeeColumnMode,
  FeeStructureRow,
  FeeSummary,
  InstitutionLevel,
  PaidApiCredentials,
  ResultRecord,
  RoleConnectionCredential,
  SectionId,
  SecurityConfig,
  SecurityEvent,
  StaffAttendanceRecord,
  StaffMember,
  Student,
  StudentConnectedProfile,
  TeacherSalaryRecord,
  TimetableDay,
  TimetableEntry,
  TimetablePeriodDef,
  TimetableSlotType,
  UserAccount,
  UserRole,
} from '../types/academy.ts';
import {
  createSalt,
  decryptFromVault,
  DEFAULT_HASH_ITERATIONS,
  deriveVaultKey,
  encryptForVault,
  hashPassword,
  sha256,
  verifyPassword,
} from './crypto.ts';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  director: 'Director',
  accountant: 'Accountant',
  receptionist: 'Receptionist',
  operator: 'Data Entry',
  teacher: 'Teacher',
  student: 'Student',
  class4: 'Class 4 Staff',
  bodyguard: 'Bodyguard',
};

export const ROLE_HOME: Record<UserRole, SectionId> = {
  admin: 'dashboard',
  director: 'dashboard',
  accountant: 'fees',
  receptionist: 'admissions',
  operator: 'dashboard',
  teacher: 'dashboard',
  student: 'studentPortal',
  class4: 'staffPortal',
  bodyguard: 'staffPortal',
};

export const ROLE_SECTIONS: Record<UserRole, SectionId[]> = {
  admin: [
    'dashboard',
    'students',
    'admissions',
    'attendance',
    'biometric',
    'exams',
    'results',
    'fees',
    'staff',
    'timetable',
    'notices',
    'academicsHub',
    'payroll',
    'staffPortal',
    'campus3d',
    'campusMap',
    'paidSuite',
    'userManagement',
    'schoolAssistant',
    'dataSettings',
  ],
  director: [
    'dashboard',
    'students',
    'admissions',
    'attendance',
    'biometric',
    'exams',
    'results',
    'fees',
    'staff',
    'timetable',
    'notices',
    'academicsHub',
    'payroll',
    'staffPortal',
    'campus3d',
    'campusMap',
    'paidSuite',
    'userManagement',
    'schoolAssistant',
    'dataSettings',
  ],
  accountant: [
    'dashboard',
    'students',
    'admissions',
    'fees',
    'payroll',
    'notices',
    'paidSuite',
    'staffPortal',
    'campus3d',
    'campusMap',
    'schoolAssistant',
  ],
  receptionist: [
    'dashboard',
    'students',
    'admissions',
    'attendance',
    'timetable',
    'notices',
    'academicsHub',
    'staffPortal',
    'campus3d',
    'campusMap',
    'schoolAssistant',
  ],
  operator: [
    'dashboard',
    'students',
    'admissions',
    'attendance',
    'biometric',
    'exams',
    'results',
    'fees',
    'staff',
    'timetable',
    'notices',
    'academicsHub',
    'payroll',
    'paidSuite',
    'staffPortal',
    'campus3d',
    'campusMap',
    'schoolAssistant',
  ],
  teacher: [
    'dashboard',
    'students',
    'attendance',
    'biometric',
    'exams',
    'results',
    'timetable',
    'notices',
    'academicsHub',
    'payroll',
    'staffPortal',
    'campus3d',
    'campusMap',
    'schoolAssistant',
  ],
  student: ['studentPortal', 'academicsHub', 'timetable', 'notices', 'campus3d', 'campusMap', 'biometric', 'schoolAssistant'],
  class4: ['staffPortal', 'notices', 'campusMap', 'campus3d', 'biometric'],
  bodyguard: ['staffPortal', 'notices', 'campusMap', 'campus3d', 'biometric'],
};

export type Permission =
  | 'delete'
  | 'fees'
  | 'payroll'
  | 'admissions'
  | 'editStudents'
  | 'markAttendance'
  | 'editExamsResults'
  | 'manageClasses'
  | 'manageStaff'
  | 'manageTimetable'
  | 'manageNotices'
  | 'editExisting'
  | 'backup'
  | 'whatsapp'
  | 'users'
  | 'dataSettings';

export function isRemoteLanClientHost(hostname: string, isDesktopApp: boolean): boolean {
  if (isDesktopApp) return false;
  const h = (hostname || '').trim().toLowerCase();
  if (!h || h === 'localhost' || h === '127.0.0.1' || h === '::1') return false;
  if (/^192\.168\.\d+\.\d+$/.test(h)) return true;
  if (/^10\.\d+\.\d+\.\d+$/.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)) return true;
  if (h.endsWith('.local')) return true;
  return false;
}

/**
 * Director workspace creation and Master Director authentication are strictly restricted
 * to the SmartCampus Desktop Software (`window.bfaDesktop?.isDesktop === true`).
 * Web browsers (mobile phones, tablets, PC browsers) only access Student, Teacher & Staff portals.
 */
export function canManageDirectorInEnvironment(isDesktopApp: boolean): boolean {
  return Boolean(isDesktopApp);
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function checkCampusGeofence(
  lock: CampusAreaLockConfig | undefined,
  coords: { lat: number; lng: number } | null
): { ok: boolean; distanceMeters?: number; error?: string } {
  if (!lock || !lock.enabled) return { ok: true };
  if (
    !Number.isFinite(lock.lat) ||
    !Number.isFinite(lock.lng) ||
    !Number.isFinite(lock.radiusMeters) ||
    lock.radiusMeters <= 0
  ) {
    return { ok: true };
  }
  if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) {
    return {
      ok: false,
      error: `Campus Area Lock is active (${lock.radiusMeters}m radius). Allow Location / GPS permission in your browser to verify you are inside the campus area.`,
    };
  }
  const distanceMeters = haversineDistanceMeters(lock.lat, lock.lng, coords.lat, coords.lng);
  if (distanceMeters > lock.radiusMeters) {
    return {
      ok: false,
      distanceMeters,
      error: `Access blocked outside Campus Area (${distanceMeters}m away; allowed radius is ${lock.radiusMeters}m${lock.label ? ` around ${lock.label}` : ''}).`,
    };
  }
  return { ok: true, distanceMeters };
}

export function canUser(
  user: UserAccount | null,
  perm: Permission,
  securityConfig?: Pick<SecurityConfig, 'opEdit'> | null
): boolean {
  if (!user) return false;
  const r = user.role;
  const explicitPerms = Array.isArray(user.permissions) ? user.permissions : [];
  if (r === 'admin' || r === 'director') return true;
  if (perm === 'delete' || perm === 'users' || perm === 'dataSettings') return false;
  if (perm === 'editExisting') {
    if (r === 'teacher' || r === 'accountant' || r === 'receptionist') return true;
    if (r === 'operator') return Boolean(securityConfig?.opEdit);
    return false;
  }
  if (perm === 'fees' || perm === 'payroll') {
    if (r === 'teacher' && explicitPerms.includes('fees')) return perm === 'fees';
    return r === 'operator' || r === 'accountant';
  }
  if (perm === 'admissions' || perm === 'editStudents' || perm === 'manageClasses') {
    return r === 'operator' || r === 'receptionist';
  }
  if (perm === 'backup') {
    return r === 'operator' || r === 'accountant';
  }
  if (perm === 'whatsapp') {
    return r === 'operator' || r === 'accountant' || r === 'receptionist';
  }
  if (perm === 'manageStaff' || perm === 'manageTimetable' || perm === 'manageNotices') {
    return r === 'operator';
  }
  if (perm === 'markAttendance') {
    return r === 'operator' || r === 'teacher' || r === 'receptionist';
  }
  if (perm === 'editExamsResults') {
    return r === 'operator' || r === 'teacher';
  }
  return false;
}

export const PAID_MODULE_SECTION_IDS: SectionId[] = ['paidSuite'];

export function hasActivePaidApiKeys(creds?: PaidApiCredentials | null): boolean {
  if (!creds) return false;
  return Boolean(
    creds.licenseKey?.trim() ||
      creds.paymentGatewayKey?.trim() ||
      creds.smsGatewayApiKey?.trim() ||
      creds.whatsappCloudToken?.trim() ||
      creds.customApiEndpoint?.trim()
  );
}

export function isPaidEditionUnlocked(config?: EditionConfig | null): boolean {
  if (!config) return false;
  return config.mode === 'paid' || hasActivePaidApiKeys(config.apiCredentials);
}

export const SIDEBAR_SECTION_META: {
  id: SectionId;
  label: string;
  group: 'Workspace' | 'Administration';
  paidOnly?: boolean;
}[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Workspace' },
  { id: 'studentPortal', label: 'My Student Portal', group: 'Workspace' },
  { id: 'staffPortal', label: 'Staff & Duty Portal', group: 'Workspace' },
  { id: 'students', label: 'Students & Promotion', group: 'Workspace' },
  { id: 'admissions', label: 'Admissions', group: 'Workspace' },
  { id: 'attendance', label: 'Attendance', group: 'Workspace' },
  { id: 'exams', label: 'Exams', group: 'Workspace' },
  { id: 'results', label: 'Results', group: 'Workspace' },
  { id: 'fees', label: 'Fees & Payments', group: 'Workspace' },
  { id: 'academicsHub', label: 'LMS, Library & Certs', group: 'Workspace' },
  { id: 'staff', label: 'Staff & Attendance', group: 'Workspace' },
  { id: 'timetable', label: 'Timetable', group: 'Workspace' },
  { id: 'notices', label: 'Notice Board', group: 'Workspace' },
  { id: 'biometric', label: 'Biometric System', group: 'Workspace' },
  { id: 'payroll', label: 'Salary & % Tools', group: 'Workspace' },
  { id: 'campus3d', label: '3D Campus', group: 'Workspace' },
  { id: 'campusMap', label: 'Campus Map', group: 'Workspace' },
  { id: 'schoolAssistant', label: 'Campus Assistant', group: 'Workspace' },
  { id: 'paidSuite', label: 'Paid & API Pro Suite', group: 'Workspace', paidOnly: true },
  { id: 'userManagement', label: 'Users & Access', group: 'Administration' },
  { id: 'dataSettings', label: 'Data Settings', group: 'Administration' },
];

export function getInstitutionDescriptor(academyName?: string, level?: InstitutionLevel): string {
  const n = (academyName || '').toLowerCase();
  if (/\buniversity\b|\bvarsity\b/.test(n)) return 'University';
  if (/\bcollege\b|\bpolytechnic\b/.test(n)) return 'College';
  if (/\bschool\b|\bhigh\b|\bmontessori\b|\bkindergarten\b/.test(n)) return 'School';
  if (/\binstitute\b|\bseminary\b|\bmadrasa\b/.test(n)) return 'Institute';
  if (/\bacademy\b/.test(n)) return 'Academy';
  if (level === 'university') return 'University';
  if (level === 'college') return 'College';
  if (level === 'school') return 'School';
  return 'Academy';
}

export function getInstitutionAssistantLabel(academyName?: string, level?: InstitutionLevel): string {
  return `${getInstitutionDescriptor(academyName, level)} Assistant`;
}

export function getFacultyOptions(
  classes: string[],
  students: Pick<Student, 'className'>[]
): { name: string; count: number }[] {
  const order: string[] = [];
  const counts = new Map<string, number>();
  for (const c of classes || []) {
    const clean = (c || '').trim();
    if (!clean) continue;
    if (!counts.has(clean)) {
      counts.set(clean, 0);
      order.push(clean);
    }
  }
  for (const s of students || []) {
    const clean = (s.className || '').trim();
    if (!clean) continue;
    if (!counts.has(clean)) {
      counts.set(clean, 1);
      order.push(clean);
    } else {
      counts.set(clean, (counts.get(clean) || 0) + 1);
    }
  }
  return order.map((name) => ({ name, count: counts.get(name) || 0 }));
}

export function filterStudentsByFaculty<T extends Pick<Student, 'className'>>(
  students: T[],
  faculty: string
): T[] {
  const target = (faculty || '').trim().toLowerCase();
  if (!target || target === 'all') return students;
  return students.filter((s) => (s.className || '').trim().toLowerCase() === target);
}

export function canAccessSection(user: UserAccount | null, section: SectionId): boolean {
  if (!user) return false;
  if (
    section === 'fees' &&
    user.role === 'teacher' &&
    Array.isArray(user.permissions) &&
    user.permissions.includes('fees')
  ) {
    return true;
  }
  return ROLE_SECTIONS[user.role]?.includes(section) ?? false;
}

export function isSectionVisible(
  user: UserAccount | null,
  section: SectionId,
  hiddenSections?: SectionId[],
  editionConfig?: EditionConfig | null
): boolean {
  if (!canAccessSection(user, section)) return false;
  if (
    PAID_MODULE_SECTION_IDS.includes(section) &&
    (editionConfig?.autoHidePaidInFree ?? true) &&
    !isPaidEditionUnlocked(editionConfig)
  ) {
    return false;
  }
  if (!hiddenSections || hiddenSections.length === 0) return true;
  return !hiddenSections.includes(section);
}

export function todayISO(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatTime12h(now = new Date()): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayName = days[now.getDay()];
  const monthName = months[now.getMonth()];
  const day = now.getDate();
  const year = now.getFullYear();
  let hours = now.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  const hh = String(hours).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${dayName}, ${monthName} ${day}, ${year} · ${hh}:${mm}:${ss} ${ampm}`;
}

export function formatMoney(n: number | string | undefined): string {
  return 'Rs. ' + Number(n || 0).toLocaleString('en-PK');
}

export function formatDateLabel(dateStr: string): string {
  if (!dateStr || !dateStr.includes('-')) return dateStr || '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [y, m, d] = dateStr.split('-');
  const mi = Number(m) - 1;
  return `${Number(d)} ${months[mi] || m} ${y}`;
}

export function academicYear(now = new Date()): string {
  const y = now.getFullYear();
  return now.getMonth() >= 3 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}

export function gradeFromPct(pct: number): string {
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B';
  if (pct >= 60) return 'C';
  if (pct >= 50) return 'D';
  return 'F';
}

export const INSTITUTION_LEVEL_META: Record<
  InstitutionLevel,
  { id: InstitutionLevel; label: string; shortLabel: string; description: string }
> = {
  school: {
    id: 'school',
    label: 'School Director',
    shortLabel: 'School (Up to Class 12)',
    description: 'Pre-School, Primary, Middle, Matric / O-Level & Intermediate / Class 11–12',
  },
  college: {
    id: 'college',
    label: 'College Director',
    shortLabel: 'College (Inter, Associate & BS)',
    description: 'Class 11–12 (FSc/FA/ICS/A-Level), DAE / Diplomas, Associate & Bachelor Programs',
  },
  university: {
    id: 'university',
    label: 'University Director',
    shortLabel: 'University (BS, MS/MPhil & PhD)',
    description: 'BS / Bachelor, Master (MA/MSc/MBA), MS / MPhil, PhD Doctorate & Post-Doc',
  },
  all: {
    id: 'all',
    label: 'All Levels Director',
    shortLabel: 'All Levels Worldwide (Pre-K to PhD)',
    description: 'Unified School, College, University, Vocational & Post-Doctoral Management',
  },
};

export interface EducationLevelFeatures {
  level: InstitutionLevel;
  showGpa: boolean;
  showSwatBoardDmc: boolean;
  showHomeworkTerm: boolean;
  showPtmOption: boolean;
  dmcShortLabel: string;
  dmcTitle: string;
  dmcAuthorityLabel: string;
  classLabel: string;
  guardianLabel: string;
  resultsPageTitle: string;
  resultsPageSubtitle: string;
  meritHeading: string;
  meritSubtitle: string;
  dashboardExamsCardLabel: string;
  homeworkTabLabel: string;
  calendarMeetingValue: string;
  calendarMeetingLabel: string;
  calendarHeading: string;
  noticePlaceholder: string;
  classPlaceholder: string;
  mapLandmarkLabel: string;
  assistantPlaceholder: string;
}

export function getEducationLevelFeatures(level: InstitutionLevel = 'all'): EducationLevelFeatures {
  if (level === 'school') {
    return {
      level: 'school',
      showGpa: false,
      showSwatBoardDmc: true,
      showHomeworkTerm: true,
      showPtmOption: true,
      dmcShortLabel: 'Swat DMC',
      dmcTitle: 'Automatic Detailed Marks Certificate (BISE Swat Style)',
      dmcAuthorityLabel: 'BISE Swat Board Style',
      classLabel: 'Class',
      guardianLabel: 'Father / Guardian',
      resultsPageTitle: 'Exam Results & Class Merit Rankings',
      resultsPageSubtitle:
        'Student and Exam lists filter each other by class automatically; marks, percentages, grades, and class merit ranks compute live.',
      meritHeading: 'Class Merit Rank & Honor Roll',
      meritSubtitle: 'Automatic position holders, percentages, and printable honor roll per class or examination',
      dashboardExamsCardLabel: 'Exams & Swat DMCs',
      homeworkTabLabel: 'Homework & Tasks',
      calendarMeetingValue: 'Parent-Teacher Meeting (PTM)',
      calendarMeetingLabel: 'Parent-Teacher Meeting (PTM)',
      calendarHeading: 'Schedule School Event / PTM / Holiday',
      noticePlaceholder: 'e.g. Parent-Teacher Meeting or Winter Timing',
      classPlaceholder: 'e.g. Class 9 (O-Level)',
      mapLandmarkLabel: 'BISE Swat',
      assistantPlaceholder: 'Ask about school attendance, class marks, BISE Swat exams, or timetable...',
    };
  }
  if (level === 'college') {
    return {
      level: 'college',
      showGpa: true,
      showSwatBoardDmc: true,
      showHomeworkTerm: false,
      showPtmOption: false,
      dmcShortLabel: 'Board / College DMC',
      dmcTitle: 'Official Detailed Marks Certificate (College / Board)',
      dmcAuthorityLabel: 'College / Board Style',
      classLabel: 'Class / Program',
      guardianLabel: 'Father / Guardian',
      resultsPageTitle: 'Exam Results, GPA & Program Merit Rankings',
      resultsPageSubtitle:
        'Class and Exam filters stay linked; percentages, grades, 4.0 GPA, and college merit ranks compute live.',
      meritHeading: 'Program Merit Rank & 4.0 GPA Leaderboard',
      meritSubtitle: 'Automatic position holders, 4.0 GPA computation, and printable honor roll per program',
      dashboardExamsCardLabel: 'Exams & College DMCs',
      homeworkTabLabel: 'Coursework & Tasks',
      calendarMeetingValue: 'Faculty & Guardian Briefing',
      calendarMeetingLabel: 'Faculty & Guardian Briefing',
      calendarHeading: 'Schedule College Event / Practical / Briefing',
      noticePlaceholder: 'e.g. FSc Practical Schedule or Seminar Notice',
      classPlaceholder: 'e.g. Class 11 (FSc) or ADP',
      mapLandmarkLabel: 'Board Office',
      assistantPlaceholder: 'Ask about FSc/ADP schedules, GPA calculations, practical exams, or college fees...',
    };
  }
  if (level === 'university') {
    return {
      level: 'university',
      showGpa: true,
      showSwatBoardDmc: false,
      showHomeworkTerm: false,
      showPtmOption: false,
      dmcShortLabel: 'Transcript',
      dmcTitle: 'Official University Semester Transcript',
      dmcAuthorityLabel: 'University Transcript Style',
      classLabel: 'Degree / Semester',
      guardianLabel: 'Guardian / Emergency Contact',
      resultsPageTitle: 'Semester Results, GPA & Dean’s Merit List',
      resultsPageSubtitle:
        'Degree and Exam filters stay linked; percentages, letter grades, 4.0 GPA, and department merit standings compute live.',
      meritHeading: 'Department Merit Rank & 4.0 GPA Leaderboard',
      meritSubtitle: 'Automatic position holders, 4.0 GPA computation, and printable Dean’s honor roll per program',
      dashboardExamsCardLabel: 'Exams & Transcripts',
      homeworkTabLabel: 'Coursework & Research',
      calendarMeetingValue: 'Academic Advising / Senate',
      calendarMeetingLabel: 'Academic Advising / Senate Meeting',
      calendarHeading: 'Schedule University Seminar / Convocation / Academic Event',
      noticePlaceholder: 'e.g. Semester Registration Deadline or Thesis Defense',
      classPlaceholder: 'e.g. BS Data Science or PhD Computer Science',
      mapLandmarkLabel: 'Exam Cell',
      assistantPlaceholder: 'Ask about semester GPA, department schedules, research coursework, or transcripts...',
    };
  }
  return {
    level: 'all',
    showGpa: true,
    showSwatBoardDmc: true,
    showHomeworkTerm: true,
    showPtmOption: true,
    dmcShortLabel: 'Swat DMC',
    dmcTitle: 'Automatic Detailed Marks Certificate (BISE Swat Style)',
    dmcAuthorityLabel: 'Official BISE Swat Board Style',
    classLabel: 'Class / Program',
    guardianLabel: 'Father / Guardian',
    resultsPageTitle: 'Exam Results, GPA & Class Merit Rankings',
    resultsPageSubtitle:
      'Student and Exam lists filter each other by class automatically; percentages, grades, 4.0 GPA, and class merit ranks compute live.',
    meritHeading: 'Class Merit Rank & 4.0 GPA Leaderboard',
    meritSubtitle: 'Automatic position holders, GPA computation, and printable honor roll per class or examination',
    dashboardExamsCardLabel: 'Exams & Swat DMCs',
    homeworkTabLabel: 'Homework & Coursework',
    calendarMeetingValue: 'Parent-Teacher Meeting (PTM)',
    calendarMeetingLabel: 'Parent-Teacher Meeting (PTM)',
    calendarHeading: 'Schedule Academic Event / PTM / Holiday',
    noticePlaceholder: 'e.g. Parent-Teacher Meeting or Semester Schedule',
    classPlaceholder: 'e.g. BS Data Science or Class 11',
    mapLandmarkLabel: 'BISE Swat',
    assistantPlaceholder: 'Ask about exam schedules, marks, GPA, attendance, or curriculum topics...',
  };
}

export const WORLD_EDUCATION_GROUPS: { group: string; levels: string[] }[] = [
  {
    group: 'Early Childhood & Primary (School)',
    levels: [
      'Play Group / Pre-K',
      'Montessori',
      'Nursery',
      'KG / Prep',
      'Class 1',
      'Class 2',
      'Class 3',
      'Class 4',
      'Class 5',
    ],
  },
  {
    group: 'Middle & Secondary (Class 6–10 / O-Level / GCSE)',
    levels: [
      'Class 6',
      'Class 7',
      'Class 8',
      'Class 9 (Matric / O-Level I)',
      'Class 10 (Matric / O-Level II)',
      'IGCSE / GCSE',
    ],
  },
  {
    group: 'Higher Secondary (Class 11–12 / Inter / A-Level / IB)',
    levels: [
      'Class 11 (FSc / FA / ICS / ICom)',
      'Class 12 (FSc / FA / ICS / ICom)',
      'A-Level (AS / A2)',
      'IB Diploma (Grades 11–12)',
    ],
  },
  {
    group: 'Vocational, Technical & Associate (College)',
    levels: [
      'Certificate / Vocational Trade',
      'DIT First Year',
      'DIT Second Year',
      'DAE (3-Year Engineering Diploma)',
      'Associate Degree (ADP / ADA / ADS / ADC)',
      'HND (Higher National Diploma)',
    ],
  },
  {
    group: "Undergraduate / Bachelor's (College & University)",
    levels: [
      'BS Computer Science',
      'BS Software Engineering',
      'BS Artificial Intelligence',
      'BS Data Science',
      'BS (4-Year Honors)',
      'BBA (Hons)',
      'BA / BSc / BCom',
      'BE / BTech Engineering',
      'BEd (Bachelor of Education)',
      'LLB (Law)',
      'MBBS / BDS (Medical)',
      'Pharm-D (Doctor of Pharmacy)',
      'BArch (Architecture)',
    ],
  },
  {
    group: "Graduate / Master's & Research (University)",
    levels: [
      'MA / MSc (Master)',
      'MBA (Master of Business Admin)',
      'MCom / MPA',
      'MEd (Master of Education)',
      'LLM (Master of Laws)',
      'MS (Research)',
      'MPhil (Master of Philosophy)',
    ],
  },
  {
    group: 'Doctorate & Post-Doctoral (University)',
    levels: [
      'PhD (Doctor of Philosophy)',
      'EdD / DPhil (Doctorate)',
      'MD / DSc (Doctorate)',
      'Post-Doctoral Fellowship (Post-Doc)',
    ],
  },
];

export function getDefaultClassesForInstitutionLevel(level: InstitutionLevel): string[] {
  if (level === 'school') {
    return [
      'Play Group',
      'Nursery',
      'KG / Prep',
      ...Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`),
    ];
  }
  if (level === 'college') {
    return [
      'Class 11 (FSc / FA / ICS)',
      'Class 12 (FSc / FA / ICS)',
      'DIT First Year',
      'DAE (3-Year Engineering Diploma)',
      'Associate Degree (ADP)',
      'BS Computer Science',
      'BBA (Hons)',
      'BA / BSc / BCom',
    ];
  }
  if (level === 'university') {
    return [
      'BS Computer Science',
      'BS Software Engineering',
      'BBA (Hons)',
      'BE / BTech Engineering',
      'LLB / MBBS',
      'Master (MA / MSc / MBA)',
      'MS (Research)',
      'MPhil',
      'PhD (Doctorate)',
      'Post-Doctoral Fellowship (Post-Doc)',
    ];
  }
  return [
    'Play Group',
    'Nursery',
    'KG / Prep',
    ...Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`),
    'DIT First Year',
    'DAE (3-Year Engineering Diploma)',
    'Associate Degree (ADP)',
    'BS Computer Science',
    'BS Software Engineering',
    'BBA (Hons)',
    'Master (MA / MSc / MBA)',
    'MS (Research)',
    'MPhil',
    'PhD (Doctorate)',
    'Post-Doctoral Fellowship (Post-Doc)',
  ];
}

const UNIV_GRAD_DOC_RE =
  /\b(phd|ph\.d|dphil|d\.phil|edd|ed\.d|md|dsc|doctorate|doctoral|post-?doc|postdoctoral|mphil|m\.phil|ms|m\.s|ma|m\.a|msc|m\.sc|mba|mcom|m\.com|mpa|med|m\.ed|llm|master'?s?|masters|postgraduate|graduate\s+research)\b/i;

const UNDERGRAD_ASSOC_DIPLOMA_RE =
  /\b(bs|b\.s|ba|b\.a|bsc|b\.sc|bba|bcom|b\.com|be|b\.e|btech|b\.tech|bed|b\.ed|barch|llb|mbbs|bds|pharm-?d|bachelor'?s?|bachelors|undergraduate|associate|adp|ada|ads|adc|hnd|dae|dit|diploma|vocational|polytechnic|certificate)\b/i;

const COLLEGE_BRIDGE_RE =
  /\b(hssc|intermediate|fsc|fa|ics|icom|a-?level|ib\s+diploma)\b/i;

export function resolveEffectiveInstitutionLevel(
  registeredLevel: InstitutionLevel | undefined,
  requestedLevel?: InstitutionLevel | null,
  savedLevel?: InstitutionLevel | null
): InstitutionLevel {
  if (registeredLevel === 'school' || registeredLevel === 'college' || registeredLevel === 'university') {
    return registeredLevel;
  }
  return requestedLevel || savedLevel || 'all';
}

export function isClassInInstitutionLevel(className: string, level: InstitutionLevel): boolean {
  if (level === 'all') return true;
  const raw = String(className || '').trim();
  if (!raw) return false;
  const c = raw.toLowerCase();

  const isGradOrDoc = UNIV_GRAD_DOC_RE.test(c);
  const isUndergradOrDiploma = UNDERGRAD_ASSOC_DIPLOMA_RE.test(c);
  const isCollegeBridge = COLLEGE_BRIDGE_RE.test(c);
  const gradeMatch = c.match(/(?:class|grade|std|year|level)\s*(\d{1,2})\b/i);
  const gradeNum = gradeMatch ? Number(gradeMatch[1]) : null;

  if (level === 'school') {
    if (isGradOrDoc || isUndergradOrDiploma || isCollegeBridge) return false;
    if (gradeNum !== null && gradeNum > 12) return false;
    return true;
  }

  if (level === 'college') {
    if (isGradOrDoc) return false;
    if (gradeNum !== null && (gradeNum === 11 || gradeNum === 12)) return true;
    if (COLLEGE_BRIDGE_RE.test(c) || isUndergradOrDiploma) return true;
    if (/\bcollege\b/i.test(c)) return true;
    return false;
  }

  // 'university': BS / Bachelor's, Master's, MS / MPhil, PhD / Doctorate, Post-Doc
  if (isGradOrDoc) return true;
  if (
    /\b(bs|b\.s|ba|b\.a|bsc|b\.sc|bba|bcom|b\.com|be|b\.e|btech|b\.tech|bed|b\.ed|barch|llb|mbbs|bds|pharm-?d|bachelor'?s?|bachelors|undergraduate|university)\b/i.test(
      c
    )
  ) {
    return true;
  }
  return false;
}

export function defaultClassList(): string[] {
  return [
    'Play Group',
    'Nursery',
    'Prep',
    ...Array.from({ length: 12 }, (_, i) => `Class ${i + 1}`),
    'DIT First Semester',
    'DIT Second Semester',
    'DIT First Year',
    'DIT Second Year',
  ];
}

export function getFeeColumnMode(col: Pick<FeeColumn, 'key' | 'label' | 'mode'>): FeeColumnMode {
  if (col.mode) return col.mode;
  if (/transport/i.test(`${col.label} ${col.key}`)) return 'optional';
  return 'total';
}

export function defaultFeeColumns(): FeeColumn[] {
  return [
    { key: 'tuitionFee', label: 'Tuition Fee (Rs.)', mode: 'total' },
    { key: 'examFee', label: 'Exam Fee (Rs.)', mode: 'total' },
    { key: 'transportFee', label: 'Transport Fee (Rs.)', mode: 'optional' },
  ];
}

export function defaultFeeTypes(): string[] {
  return ['Monthly Tuition', 'Admission Fee', 'Exam Fee', 'Transport Fee', 'Annual Charges', 'Books', 'Other'];
}

export function buildDefaultFeeRowForClass(name: string): FeeStructureRow {
  const clean = String(name || '').trim();
  if (clean === 'Class 5') return { name: clean, tuitionFee: 16000, examFee: 2000, transportFee: 1500 };
  if (clean === 'Class 8') return { name: clean, tuitionFee: 22000, examFee: 2000, transportFee: 1500 };
  if (clean === 'Class 10') return { name: clean, tuitionFee: 27000, examFee: 3000, transportFee: 1500 };
  if (clean === 'DIT First Year') return { name: clean, tuitionFee: 36000, examFee: 4000, transportFee: 0 };
  if (/\b(phd|ph\.d|dphil|edd|md|dsc|post-?doc|postdoctoral|doctorate)\b/i.test(clean)) {
    return { name: clean, tuitionFee: 85000, examFee: 10000, transportFee: 0 };
  }
  if (/\b(ms|m\.s|mphil|m\.phil|mba|ma|m\.a|msc|m\.sc|mcom|mpa|med|llm|master'?s?)\b/i.test(clean)) {
    return { name: clean, tuitionFee: 65000, examFee: 8000, transportFee: 0 };
  }
  if (/\b(bs|b\.s|bba|ba|b\.a|bsc|b\.sc|bcom|be|b\.e|btech|b\.tech|bed|b\.ed|barch|llb|mbbs|bds|pharm-?d|bachelor'?s?)\b/i.test(clean)) {
    return { name: clean, tuitionFee: 50000, examFee: 6000, transportFee: 0 };
  }
  if (/\b(associate|adp|ada|ads|adc|dae|hnd|dit|diploma|vocational|certificate)\b/i.test(clean)) {
    return { name: clean, tuitionFee: 38000, examFee: 4500, transportFee: 0 };
  }
  return { name: clean, tuitionFee: 15000, examFee: 2000, transportFee: 1200 };
}

export function calculateStructTotal(
  db: Pick<AcademyDB, 'feeStructures' | 'feeStructureColumns'>,
  className: string,
  includeOptionalOrKeys: boolean | string[] = false
): number {
  const row = (db.feeStructures || []).find((r) => r.name === className);
  if (!row) return 0;
  const cols = db.feeStructureColumns || defaultFeeColumns();
  return cols.reduce((sum, col) => {
    const mode = getFeeColumnMode(col);
    if (mode === 'info') return sum;
    if (mode === 'optional') {
      if (includeOptionalOrKeys === false) return sum;
      if (Array.isArray(includeOptionalOrKeys) && !includeOptionalOrKeys.includes(col.key)) {
        return sum;
      }
    }
    return sum + (Number(row[col.key]) || 0);
  }, 0);
}

export function buildFeeSummaryMap(
  db: Pick<AcademyDB, 'students' | 'admissions' | 'fees'>
): Map<string, FeeSummary> {
  const admByStudent = new Map<string, { totalFee?: number; fee?: number }[]>();
  for (const a of db.admissions || []) {
    let list = admByStudent.get(a.studentId);
    if (!list) {
      list = [];
      admByStudent.set(a.studentId, list);
    }
    list.push(a);
  }

  const paidByStudent = new Map<string, number>();
  const manualTotalByStudent = new Map<string, number>();
  for (const f of db.fees || []) {
    if (f.status !== 'Pending') {
      paidByStudent.set(f.studentId, (paidByStudent.get(f.studentId) || 0) + Number(f.amount || 0));
    }
    if (f.totalFee !== undefined && f.totalFee !== '' && Number.isFinite(Number(f.totalFee))) {
      manualTotalByStudent.set(f.studentId, Number(f.totalFee));
    }
  }

  const out = new Map<string, FeeSummary>();
  for (const s of db.students || []) {
    let total = 0;
    if (manualTotalByStudent.has(s.id)) {
      total = Math.max(0, manualTotalByStudent.get(s.id) || 0);
    } else {
      const adms = admByStudent.get(s.id);
      if (adms && adms.length > 0) {
        let picked: { totalFee?: number; fee?: number } | undefined;
        for (let i = adms.length - 1; i >= 0; i--) {
          if (adms[i].totalFee !== undefined && Number(adms[i].totalFee) >= 0) {
            picked = adms[i];
            break;
          }
        }
        if (!picked) {
          for (let i = adms.length - 1; i >= 0; i--) {
            if (Number(adms[i].fee || 0) > 0) {
              picked = adms[i];
              break;
            }
          }
        }
        if (!picked) picked = adms[adms.length - 1];
        total = Math.max(0, Number(picked?.totalFee ?? picked?.fee ?? 0) || 0);
      }
    }
    const paid = paidByStudent.get(s.id) || 0;
    out.set(s.id, { total, paid, due: Math.max(0, total - paid) });
  }
  return out;
}

export function calculateFeeSummary(
  db: Pick<AcademyDB, 'admissions' | 'fees'>,
  studentId: string
): FeeSummary {
  const admissions = db.admissions.filter((a) => a.studentId === studentId);
  const admission =
    [...admissions].reverse().find((a) => a.totalFee !== undefined && Number(a.totalFee) >= 0) ||
    [...admissions].reverse().find((a) => Number(a.fee || 0) > 0) ||
    admissions[admissions.length - 1];

  const manualFee = [...db.fees]
    .reverse()
    .find(
      (f) =>
        f.studentId === studentId &&
        f.totalFee !== undefined &&
        f.totalFee !== '' &&
        Number.isFinite(Number(f.totalFee))
    );

  const total = manualFee
    ? Math.max(0, Number(manualFee.totalFee) || 0)
    : Math.max(0, Number(admission?.totalFee ?? admission?.fee ?? 0) || 0);

  const paid = db.fees
    .filter((f) => f.studentId === studentId && f.status !== 'Pending')
    .reduce((sum, f) => sum + Number(f.amount || 0), 0);

  return { total, paid, due: Math.max(0, total - paid) };
}

export function suggestFeeAmountForType(
  db: Pick<AcademyDB, 'students' | 'admissions' | 'fees' | 'feeStructures' | 'feeStructureColumns'>,
  studentId: string,
  feeType: string
): { amount: number; sourceLabel: string } {
  const st = db.students.find((s) => s.id === studentId);
  const fs = calculateFeeSummary(db, studentId);
  if (!st || !feeType) {
    return { amount: fs.due > 0 ? fs.due : 0, sourceLabel: fs.due > 0 ? 'Remaining Balance' : '' };
  }

  const row = (db.feeStructures || []).find((r) => r.name === st.className);
  const cols = db.feeStructureColumns || defaultFeeColumns();
  const ftNorm = feeType.toLowerCase().replace(/\(rs\.\)/g, '').trim();

  if (row) {
    // 1. Direct or keyword match against Fee Structure columns
    const matchedCol = cols.find((col) => {
      const colClean = col.label.toLowerCase().replace(/\(rs\.\)/g, '').trim();
      if (colClean === ftNorm || colClean.includes(ftNorm) || ftNorm.includes(colClean)) return true;
      const colWords = colClean.split(/\s+/).filter((w) => w.length > 2 && w !== 'fee');
      return colWords.some((w) => ftNorm.includes(w));
    });
    if (matchedCol) {
      const amt = Number(row[matchedCol.key]) || 0;
      if (amt > 0) {
        return { amount: amt, sourceLabel: `${st.className} · ${matchedCol.label}` };
      }
    }
  }

  // 2. Admission fee from student's admission record
  if (ftNorm.includes('admission')) {
    const adm = [...db.admissions].reverse().find((a) => a.studentId === studentId);
    if (adm && Number(adm.fee) > 0) {
      return { amount: Number(adm.fee), sourceLabel: 'Admission Fee Record' };
    }
  }

  // 3. Fallback to remaining balance
  if (fs.due > 0) {
    return { amount: fs.due, sourceLabel: 'Remaining Student Balance' };
  }
  return { amount: 0, sourceLabel: '' };
}

export function getTeacherForClass(db: Pick<AcademyDB, 'users'>, className: string): UserAccount[] {
  if (!className) return [];
  return db.users.filter((u) => u.active && u.role === 'teacher' && (u.classes || []).includes(className));
}

export function getStudentConnectedProfile(db: AcademyDB, studentId: string): StudentConnectedProfile | null {
  const student = db.students.find((s) => s.id === studentId);
  if (!student) return null;

  const admission = [...db.admissions].reverse().find((a) => a.studentId === student.id);
  const feeSummary = calculateFeeSummary(db, student.id);
  const classStructureRow = db.feeStructures.find((r) => r.name === student.className);
  const classTeachers = getTeacherForClass(db, student.className);

  const attendanceRecords = db.attendance
    .filter((a) => a.studentId === student.id)
    .sort((a, b) => b.date.localeCompare(a.date));
  const presentCount = attendanceRecords.filter((a) => a.status === 'Present').length;
  const absentCount = attendanceRecords.filter((a) => a.status === 'Absent').length;
  const leaveCount = attendanceRecords.filter((a) => a.status === 'Leave').length;
  const attendancePct = attendanceRecords.length
    ? Math.round((presentCount / attendanceRecords.length) * 100)
    : null;

  const results = db.results
    .filter((r) => r.studentId === student.id)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const sumObtained = results.reduce((n, r) => n + Number(r.marks || 0), 0);
  const sumMax = results.reduce((n, r) => n + Number(r.totalMarks || 0), 0);
  const avgExamPct = sumMax > 0 ? Number(((sumObtained / sumMax) * 100).toFixed(1)) : null;

  const payments = db.fees
    .filter((f) => f.studentId === student.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  const userAccount = db.users.find((u) => u.role === 'student' && u.studentId === student.id);

  return {
    student,
    admission,
    feeSummary,
    classStructureRow,
    classTeachers,
    attendanceRecords,
    attendancePct,
    presentCount,
    absentCount,
    leaveCount,
    results,
    avgExamPct,
    payments,
    userAccount,
  };
}

export function getTeacherAllowedClasses(
  db: Partial<Pick<AcademyDB, 'timetable' | 'staff'>>,
  user: UserAccount | null
): string[] {
  if (!user || user.role !== 'teacher') return [];
  const allowed = new Set<string>(
    (user.classes || []).map((c) => c.trim()).filter(Boolean)
  );
  const unameLower = user.name.trim().toLowerCase();
  const linkedStaff = user.linkedStaffId
    ? (db.staff || []).find((s) => s.id === user.linkedStaffId)
    : (db.staff || []).find((s) => s.name.trim().toLowerCase() === unameLower);
  const linkedStaffNameLower = linkedStaff?.name?.trim().toLowerCase() || '';

  for (const tt of db.timetable || []) {
    if (!tt.className || tt.className === 'All Classes') continue;
    const tNameLower = (tt.teacherName || '').trim().toLowerCase();
    const matchesTeacher =
      tt.teacherId === user.id ||
      (user.linkedStaffId && tt.teacherId === user.linkedStaffId) ||
      (unameLower && tNameLower === unameLower) ||
      (linkedStaffNameLower && tNameLower === linkedStaffNameLower);
    if (matchesTeacher) {
      allowed.add(tt.className);
    }
  }
  return Array.from(allowed);
}

export function visibleStudentsForUser(
  db: Pick<AcademyDB, 'students'> & Partial<Pick<AcademyDB, 'timetable' | 'staff'>>,
  user: UserAccount | null
): Student[] {
  if (!user) return [];
  if (
    user.role === 'admin' ||
    user.role === 'director' ||
    user.role === 'operator' ||
    user.role === 'accountant' ||
    user.role === 'receptionist'
  ) {
    return db.students;
  }
  if (user.role === 'teacher') {
    const cls = getTeacherAllowedClasses(db, user);
    return db.students.filter((s) => cls.includes(s.className));
  }
  if (user.role === 'student') {
    return db.students.filter((s) => s.id === user.studentId);
  }
  return [];
}

export function filterDatabaseByInstitutionLevel(
  db: AcademyDB,
  user: UserAccount | null,
  scope: InstitutionLevel
): AcademyDB {
  if (!user) return db;

  // Strict Student isolation: student only ever sees their own record, fees, attendance, results & class schedule
  if (user.role === 'student') {
    const myStudents = db.students.filter((s) => s.id === user.studentId);
    const myStudentIds = new Set(myStudents.map((s) => s.id));
    const myClass = myStudents[0]?.className || '';
    const myExams = myClass ? db.exams.filter((e) => e.className === myClass) : [];
    const myExamIds = new Set(myExams.map((e) => e.id));
    return {
      ...db,
      classes: myClass ? [myClass] : [],
      students: myStudents,
      admissions: db.admissions.filter((a) => myStudentIds.has(a.studentId)),
      attendance: db.attendance.filter((a) => myStudentIds.has(a.studentId)),
      exams: myExams,
      results: db.results.filter(
        (r) => myStudentIds.has(r.studentId) && (!myExamIds.size || myExamIds.has(r.examId))
      ),
      fees: db.fees.filter((f) => myStudentIds.has(f.studentId)),
      expenses: [],
      salaryRecords: [],
      timetable: (db.timetable || []).filter(
        (t) => t.className === 'All Classes' || (myClass && t.className === myClass)
      ),
      notices: (db.notices || []).filter(
        (n) => n.target === 'all' || n.target === 'student'
      ),
      biometricProfiles: (db.biometricProfiles || []).filter(
        (p) => p.userId === user.id || (user.studentId && p.entityId === user.studentId)
      ),
      biometricLogs: (db.biometricLogs || []).filter(
        (l) => user.studentId && l.entityId === user.studentId
      ),
    };
  }

  // Strict Teacher isolation: teacher only sees students & academic records in assigned or timetabled period classes
  // Financial fees remain hidden unless Admin explicitly grants 'fees' permission
  if (user.role === 'teacher') {
    const allowedClasses = getTeacherAllowedClasses(db, user);
    const allowedClassSet = new Set(allowedClasses);
    const allowedStudents = db.students.filter((s) => allowedClassSet.has(s.className));
    const allowedStudentIds = new Set(allowedStudents.map((s) => s.id));
    const allowedExams = db.exams.filter((e) => allowedClassSet.has(e.className));
    const allowedExamIds = new Set(allowedExams.map((e) => e.id));
    const hasFeePerm = Array.isArray(user.permissions) && user.permissions.includes('fees');
    return {
      ...db,
      classes: allowedClasses,
      students: allowedStudents,
      admissions: db.admissions.filter(
        (a) => allowedStudentIds.has(a.studentId) || allowedClassSet.has(a.className)
      ),
      attendance: db.attendance.filter(
        (a) => allowedStudentIds.has(a.studentId) || allowedClassSet.has(a.className)
      ),
      exams: allowedExams,
      results: db.results.filter(
        (r) => allowedStudentIds.has(r.studentId) || allowedExamIds.has(r.examId)
      ),
      fees: hasFeePerm ? db.fees.filter((f) => allowedStudentIds.has(f.studentId)) : [],
      expenses: [],
      timetable: (db.timetable || []).filter(
        (t) => t.className === 'All Classes' || allowedClassSet.has(t.className)
      ),
      notices: (db.notices || []).filter(
        (n) => n.target === 'all' || n.target === 'teacher' || n.target === 'staff'
      ),
    };
  }

  // Receptionist manages students/admissions/attendance without fee or salary totals
  if (user.role === 'receptionist') {
    return {
      ...db,
      fees: [],
      expenses: [],
      salaryRecords: [],
    };
  }

  // Support staff & bodyguards never receive student PII or financial ledgers
  if (user.role === 'class4' || user.role === 'bodyguard') {
    return {
      ...db,
      students: [],
      admissions: [],
      attendance: [],
      exams: [],
      results: [],
      fees: [],
      expenses: [],
      salaryRecords: [],
    };
  }

  if ((user.role !== 'director' && user.role !== 'admin') || scope === 'all') {
    return db;
  }

  const existingInScope = (db.classes || []).filter((c) => isClassInInstitutionLevel(c, scope));
  const presetForScope = getDefaultClassesForInstitutionLevel(scope);
  const scopedClasses = existingInScope.length > 0 ? existingInScope : presetForScope;

  const scopedStudents = db.students.filter((s) => isClassInInstitutionLevel(s.className, scope));
  const allowedStudentIds = new Set(scopedStudents.map((s) => s.id));

  const scopedExams = db.exams.filter((e) => isClassInInstitutionLevel(e.className, scope));
  const allowedExamIds = new Set(scopedExams.map((e) => e.id));

  const scopedFeeStructures = (db.feeStructures || []).filter((fs) => isClassInInstitutionLevel(fs.name, scope));
  const mergedFeeStructures =
    existingInScope.length > 0 || scopedFeeStructures.length > 0
      ? scopedFeeStructures
      : presetForScope.map((cls) => buildDefaultFeeRowForClass(cls));

  return {
    ...db,
    classes: scopedClasses,
    students: scopedStudents,
    admissions: db.admissions.filter(
      (a) => allowedStudentIds.has(a.studentId) || isClassInInstitutionLevel(a.className, scope)
    ),
    attendance: db.attendance.filter(
      (a) => allowedStudentIds.has(a.studentId) || isClassInInstitutionLevel(a.className, scope)
    ),
    exams: scopedExams,
    results: db.results.filter(
      (r) => allowedStudentIds.has(r.studentId) || allowedExamIds.has(r.examId)
    ),
    fees: db.fees.filter((f) => allowedStudentIds.has(f.studentId)),
    timetable: (db.timetable || []).filter((t) => isClassInInstitutionLevel(t.className, scope)),
    subjects: (db.subjects || []).filter((sub) => !sub.className || isClassInInstitutionLevel(sub.className, scope)),
    homeworkAssignments: (db.homeworkAssignments || []).filter((hw) => isClassInInstitutionLevel(hw.className, scope)),
    syllabusUnits: (db.syllabusUnits || []).filter((su) => isClassInInstitutionLevel(su.className, scope)),
    libraryIssues: (db.libraryIssues || []).filter(
      (li) => allowedStudentIds.has(li.studentId) || !li.className || isClassInInstitutionLevel(li.className, scope)
    ),
    behaviorNotes: (db.behaviorNotes || []).filter(
      (bn) => allowedStudentIds.has(bn.studentId) || !bn.className || isClassInInstitutionLevel(bn.className, scope)
    ),
    issuedCertificates: (db.issuedCertificates || []).filter(
      (ic) => allowedStudentIds.has(ic.studentId) || isClassInInstitutionLevel(ic.className, scope)
    ),
    promotionHistory: (db.promotionHistory || []).filter(
      (ph) =>
        allowedStudentIds.has(ph.studentId) ||
        isClassInInstitutionLevel(ph.fromClass, scope) ||
        isClassInInstitutionLevel(ph.toClass, scope)
    ),
    feeStructures: mergedFeeStructures,
  };
}

export function visibleExamsForUser(
  db: Pick<AcademyDB, 'exams' | 'students'> & Partial<Pick<AcademyDB, 'timetable' | 'staff'>>,
  user: UserAccount | null
): Exam[] {
  if (!user) return [];
  if (user.role === 'admin' || user.role === 'director' || user.role === 'operator') return db.exams;
  if (user.role === 'teacher') {
    const cls = getTeacherAllowedClasses(db, user);
    return db.exams.filter((e) => cls.includes(e.className));
  }
  if (user.role === 'student') {
    const me = db.students.find((s) => s.id === user.studentId);
    return me ? db.exams.filter((e) => e.className === me.className) : [];
  }
  return [];
}

export function computeBatchDayStats(
  db: AcademyDB,
  user: UserAccount | null,
  dates: string[]
): Record<string, DayStats> {
  const visStudents = visibleStudentsForUser(db, user);
  const visIds = new Set(visStudents.map((s) => s.id));
  const showFees = canUser(user, 'fees');
  const uniqueDates = Array.from(new Set(dates));
  const sortedDates = uniqueDates.slice().sort();

  const paymentsByDate = new Map<string, AcademyDB['fees']>();
  const collectedByDate = new Map<string, number>();
  const feeChrono: { date: string; studentId: string; amount: number }[] = [];

  if (showFees) {
    for (const f of db.fees || []) {
      if (f.status === 'Pending') continue;
      const d = String(f.date || '').slice(0, 10);
      const amt = Number(f.amount || 0);
      let list = paymentsByDate.get(d);
      if (!list) {
        list = [];
        paymentsByDate.set(d, list);
      }
      list.push(f);
      collectedByDate.set(d, (collectedByDate.get(d) || 0) + amt);
      feeChrono.push({ date: d, studentId: f.studentId, amount: amt });
    }
    feeChrono.sort((a, b) => a.date.localeCompare(b.date));
  }

  // Pre-compute each student's fee summary + earliest admission start date
  const feeSummaryById = showFees ? buildFeeSummaryMap(db) : new Map<string, FeeSummary>();
  const earliestAdmDateById = new Map<string, string>();
  if (showFees) {
    for (const a of db.admissions || []) {
      if (!a.date) continue;
      const prev = earliestAdmDateById.get(a.studentId);
      if (!prev || a.date < prev) earliestAdmDateById.set(a.studentId, a.date);
    }
  }

  interface StuFeeTrack {
    id: string;
    total: number;
    start: string;
    paidTill: number;
  }
  const activeTracks: StuFeeTrack[] = [];
  const trackByStudent = new Map<string, StuFeeTrack>();
  if (showFees) {
    for (const s of db.students || []) {
      const fs = feeSummaryById.get(s.id);
      if (!fs || !fs.total) continue;
      const start = earliestAdmDateById.get(s.id) || s.date || '0000-00-00';
      const tr: StuFeeTrack = { id: s.id, total: fs.total, start, paidTill: 0 };
      activeTracks.push(tr);
      trackByStudent.set(s.id, tr);
    }
  }

  // Sweep sorted dates & sorted fees in O(sortedDates + feeChrono + students * dates) or better:
  // Sort activeTracks by start date so we only add active total once a student starts!
  const tracksByStart = activeTracks.slice().sort((a, b) => a.start.localeCompare(b.start));
  const pendingByDate = new Map<string, number>();
  if (showFees) {
    let fIdx = 0;
    let tIdx = 0;
    const startedTracks: StuFeeTrack[] = [];
    for (const d of sortedDates) {
      while (tIdx < tracksByStart.length && tracksByStart[tIdx].start <= d) {
        startedTracks.push(tracksByStart[tIdx]);
        tIdx++;
      }
      while (fIdx < feeChrono.length && feeChrono[fIdx].date <= d) {
        const tr = trackByStudent.get(feeChrono[fIdx].studentId);
        if (tr) tr.paidTill += feeChrono[fIdx].amount;
        fIdx++;
      }
      let pend = 0;
      for (let i = 0; i < startedTracks.length; i++) {
        const tr = startedTracks[i];
        if (tr.total > tr.paidTill) pend += tr.total - tr.paidTill;
      }
      pendingByDate.set(d, pend);
    }
  }

  const attCountsByDate = new Map<string, { present: number; absent: number; leave: number }>();
  for (const a of db.attendance || []) {
    if (!visIds.has(a.studentId)) continue;
    let c = attCountsByDate.get(a.date);
    if (!c) {
      c = { present: 0, absent: 0, leave: 0 };
      attCountsByDate.set(a.date, c);
    }
    if (a.status === 'Present') c.present++;
    else if (a.status === 'Absent') c.absent++;
    else if (a.status === 'Leave') c.leave++;
  }

  const examDateById = new Map<string, string>();
  for (const e of db.exams || []) examDateById.set(e.id, e.date);

  const resAggByDate = new Map<string, { count: number; m: number; t: number }>();
  for (const r of db.results || []) {
    if (!visIds.has(r.studentId)) continue;
    const rDate = String(r.date || examDateById.get(r.examId) || '').slice(0, 10);
    let ag = resAggByDate.get(rDate);
    if (!ag) {
      ag = { count: 0, m: 0, t: 0 };
      resAggByDate.set(rDate, ag);
    }
    ag.count++;
    ag.m += Number(r.marks || 0);
    ag.t += Number(r.totalMarks || 0);
  }

  const examsByDate = new Map<string, number>();
  for (const e of visibleExamsForUser(db, user)) {
    examsByDate.set(e.date, (examsByDate.get(e.date) || 0) + 1);
  }

  const out: Record<string, DayStats> = {};
  for (const d of uniqueDates) {
    const att = attCountsByDate.get(d);
    const res = resAggByDate.get(d);
    const avgScore = res && res.t > 0 ? Number(((res.m / res.t) * 100).toFixed(1)) : null;
    out[d] = {
      date: d,
      payments: paymentsByDate.get(d) || [],
      collected: collectedByDate.get(d) || 0,
      pending: pendingByDate.get(d) || 0,
      present: att?.present || 0,
      absent: att?.absent || 0,
      leave: att?.leave || 0,
      examsCount: examsByDate.get(d) || 0,
      resultsCount: res?.count || 0,
      avgScore,
    };
  }
  return out;
}

export function computeDayStats(db: AcademyDB, user: UserAccount | null, dateStr: string): DayStats {
  return computeBatchDayStats(db, user, [dateStr])[dateStr];
}

export function resolveYearKeyFromDate(
  dateOrYear?: string,
  explicitYear?: string,
  fallbackYear = new Date().getFullYear()
): string {
  const fromExplicit = String(explicitYear || '').match(/\b((?:19|20)\d{2})\b/);
  if (fromExplicit) return fromExplicit[1];
  const fromDate = String(dateOrYear || '').match(/\b((?:19|20)\d{2})\b/);
  if (fromDate) return fromDate[1];
  return String(fallbackYear);
}

export function resolveStudentYearKey(
  student: Pick<Student, 'academicYear' | 'lastPromotedAt' | 'date'>,
  fallbackYear = new Date().getFullYear()
): string {
  return resolveYearKeyFromDate(student.lastPromotedAt || student.date, student.academicYear, fallbackYear);
}

export function isRollNumberTaken(
  students: Student[],
  rollNo: string,
  excludeStudentId?: string,
  className?: string,
  targetYear?: string
): boolean {
  const norm = String(rollNo || '').trim().toLowerCase();
  if (!norm) return false;
  const clsNorm = className ? String(className).trim().toLowerCase() : '';
  const yrKey = targetYear ? resolveYearKeyFromDate(targetYear, targetYear) : '';
  return students.some((s) => {
    if (s.id === excludeStudentId) return false;
    if (clsNorm && String(s.className || '').trim().toLowerCase() !== clsNorm) return false;
    if (clsNorm && yrKey && resolveStudentYearKey(s) !== yrKey) return false;
    return String(s.rollNo || '').trim().toLowerCase() === norm;
  });
}

export function nextRollNumber(
  students: Student[],
  className?: string,
  targetYear?: string
): string {
  const clsNorm = className ? String(className).trim().toLowerCase() : '';
  const yrKey = targetYear ? resolveYearKeyFromDate(targetYear, targetYear) : '';
  const scoped = clsNorm
    ? students.filter((s) => {
        if (String(s.className || '').trim().toLowerCase() !== clsNorm) return false;
        if (yrKey && resolveStudentYearKey(s) !== yrKey) return false;
        return true;
      })
    : students;
  const used = new Set(
    scoped
      .map((s) => parseInt(String(s.rollNo || '').trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0)
  );
  let candidate = 1;
  while (used.has(candidate)) {
    candidate += 1;
  }
  return String(candidate);
}

export function deduplicateStudentRollNumbers(students: Student[]): Student[] {
  const seenByBucket = new Map<string, Set<string>>();
  const fixed: Student[] = [];
  for (const s of students) {
    const clsNorm = String(s.className || '').trim().toLowerCase();
    const yrKey = resolveStudentYearKey(s);
    const bucketKey = `${clsNorm}::${yrKey}`;
    let seen = seenByBucket.get(bucketKey);
    if (!seen) {
      seen = new Set<string>();
      seenByBucket.set(bucketKey, seen);
    }
    const raw = String(s.rollNo || '').trim();
    const key = raw.toLowerCase();
    if (!raw || seen.has(key)) {
      const next = nextRollNumber(fixed, s.className, yrKey);
      seen.add(next.toLowerCase());
      fixed.push({ ...s, rollNo: next });
    } else {
      seen.add(key);
      fixed.push({ ...s, rollNo: raw });
    }
  }
  return fixed;
}

/**
 * Generates clean sequential roll numbers starting from `startAt` (default 1)
 * independently for EVERY (className, academicYear) cohort, sorted deterministically by name.
 */
export function assignSequentialRollNumbersAllClasses(
  students: Student[],
  startAt = 1
): Student[] {
  const buckets = new Map<string, Student[]>();
  for (const s of students) {
    const clsNorm = String(s.className || '').trim().toLowerCase();
    const yrKey = resolveStudentYearKey(s);
    const key = `${clsNorm}::${yrKey}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(s);
  }
  const map = new Map<string, string>();
  for (const group of buckets.values()) {
    const ordered = group
      .slice()
      .sort(
        (a, b) =>
          (a.name || '').localeCompare(b.name || '') ||
          (a.id || '').localeCompare(b.id || '')
      );
    ordered.forEach((s, idx) => {
      map.set(s.id, String(startAt + idx));
    });
  }
  return students.map((s) => ({
    ...s,
    rollNo: map.get(s.id) || s.rollNo,
  }));
}

export function compactDbForStorage(db: AcademyDB): AcademyDB {
  const compactStudents = (db.students || []).map((s) => {
    const copy: Student = { ...s };
    if (!copy.photo) delete copy.photo;
    if (!copy.lastPromotedAt) delete copy.lastPromotedAt;
    if (!copy.academicYear) delete copy.academicYear;
    if (!copy.promotedFromClass) delete copy.promotedFromClass;
    if (!copy.promotionHold?.held) delete copy.promotionHold;
    if (copy.customFields && Object.keys(copy.customFields).length === 0) delete copy.customFields;
    return copy;
  });
  return {
    ...db,
    students: compactStudents,
    securityLogs: (db.securityLogs || []).slice(0, 60),
    biometricLogs: (db.biometricLogs || []).slice(-150),
    restorePoints: (db.restorePoints || []).slice(0, 5),
    promotionHistory: (db.promotionHistory || []).slice(0, 300),
  };
}

export function calculateSalaryIncrement(
  baseSalary: number,
  incrementPct: number
): { baseSalary: number; incrementPct: number; incrementAmount: number; newSalary: number } {
  const base = Math.max(0, Number(baseSalary) || 0);
  const pct = Number.isFinite(Number(incrementPct)) ? Number(incrementPct) : 0;
  const incrementAmount = Math.round(base * (pct / 100) * 100) / 100;
  const newSalary = Math.round((base + incrementAmount) * 100) / 100;
  return { baseSalary: base, incrementPct: pct, incrementAmount, newSalary };
}

export interface PercentBreakdownRow {
  pct: number;
  amountOfBase: number;
  increasedTotal: number;
  decreasedTotal: number;
}

export function calculatePercentageBreakdown(
  baseAmount: number,
  customPct = 10,
  standardPcts = [5, 10, 12, 15, 20, 25, 30, 50]
): PercentBreakdownRow[] {
  const base = Math.max(0, Number(baseSalarySafe(baseAmount)));
  const uniquePcts = Array.from(new Set([...standardPcts, Number(customPct) || 0])).sort((a, b) => a - b);
  return uniquePcts.map((pct) => {
    const part = Math.round(base * (pct / 100) * 100) / 100;
    return {
      pct,
      amountOfBase: part,
      increasedTotal: Math.round((base + part) * 100) / 100,
      decreasedTotal: Math.max(0, Math.round((base - part) * 100) / 100),
    };
  });
}

function baseSalarySafe(n: number): number {
  return Number.isFinite(Number(n)) ? Number(n) : 0;
}

export function numberToWords(num: number): string {
  const n = Math.floor(Math.max(0, Number(num) || 0));
  if (n === 0) return 'Zero Only';
  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const convertBelowThousand = (val: number): string => {
    if (val === 0) return '';
    if (val < 20) return ones[val];
    if (val < 100) {
      return `${tens[Math.floor(val / 10)]}${val % 10 ? ' ' + ones[val % 10] : ''}`;
    }
    return `${ones[Math.floor(val / 100)]} Hundred${val % 100 ? ' ' + convertBelowThousand(val % 100) : ''}`;
  };

  if (n < 1000) return `${convertBelowThousand(n)} Only`;
  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;
  return `${convertBelowThousand(thousands)} Thousand${rest ? ' ' + convertBelowThousand(rest) : ''} Only`;
}

export function swatBoardGrade(pct: number): { grade: string; remarks: string; division: string } {
  if (pct >= 80) return { grade: 'A1', remarks: 'Outstanding', division: '1st Division' };
  if (pct >= 70) return { grade: 'A', remarks: 'Excellent', division: '1st Division' };
  if (pct >= 60) return { grade: 'B', remarks: 'Very Good', division: '1st Division' };
  if (pct >= 50) return { grade: 'C', remarks: 'Good', division: '2nd Division' };
  if (pct >= 40) return { grade: 'D', remarks: 'Fair', division: '2nd Division' };
  if (pct >= 33) return { grade: 'E', remarks: 'Satisfactory', division: '3rd Division' };
  return { grade: 'F', remarks: 'Fail / Reappear', division: 'Reappear' };
}

export function defaultDmcConfig(): DmcTemplateConfig {
  return {
    styleMode: 'swat-board',
    boardTitle: 'BOARD OF INTERMEDIATE & SECONDARY EDUCATION, SWAT',
    boardSubtitle: 'Detailed Marks Certificate (DMC) · Affiliated Examination Wing',
    sessionLabel: `Annual Session ${academicYear()}`,
    examControllerTitle: 'Controller of Examinations',
    principalTitle: 'Principal / Academy Director',
    accentColor: '#14532d',
    showWatermark: true,
    customHeaderImage: '',
    customBackgroundImage: '',
    customWatermarkImage: '',
    customSignatureImage: '',
    customCssNote: '',
  };
}

export function defaultFeeCardConfig(academyName = 'SmartCampus'): FeeCardTemplateConfig {
  return {
    styleMode: 'classic-card',
    headerTitle: academyName || 'SmartCampus',
    subtitle: 'Official Student Fee Card & Ledger Record',
    accentColor: '#1d4ed8',
    showWatermark: true,
    customHeaderImage: '',
    customBackgroundImage: '',
    customWatermarkImage: '',
    customSignatureImage: '',
    footerNote: 'Computer generated record — keep this Fee Card safe for monthly verification.',
  };
}

export function getEffectiveDmcConfig(db: Pick<AcademyDB, 'dmcConfig' | 'savedDocTemplates' | 'activeDmcTemplateId'>): DmcTemplateConfig {
  const activeTpl = (db.savedDocTemplates || []).find(
    (t) => t.kind === 'dmc' && t.id === db.activeDmcTemplateId
  );
  return activeTpl?.dmcConfig || db.dmcConfig || defaultDmcConfig();
}

export function getEffectiveFeeCardConfig(
  db: Pick<AcademyDB, 'feeCardConfig' | 'savedDocTemplates' | 'activeFeeCardTemplateId' | 'securityConfig'>
): FeeCardTemplateConfig {
  const activeTpl = (db.savedDocTemplates || []).find(
    (t) => t.kind === 'feeCard' && t.id === db.activeFeeCardTemplateId
  );
  return (
    activeTpl?.feeCardConfig ||
    db.feeCardConfig ||
    defaultFeeCardConfig(db.securityConfig?.academyName || 'SmartCampus')
  );
}

export interface SwatDmcSubjectRow {
  sno: number;
  subject: string;
  maxMarks: number;
  passMarks: number;
  obtainedMarks: number;
  pct: number;
  status: 'Pass' | 'Fail';
}

export interface SwatDmcData {
  result: ResultRecord;
  student: Student | undefined;
  exam: Exam | undefined;
  subjects: SwatDmcSubjectRow[];
  totalMax: number;
  totalObtained: number;
  percentage: number;
  grade: string;
  remarks: string;
  division: string;
  resultDeclared: 'PASSED' | 'REAPPEAR';
  marksInWords: string;
  config: DmcTemplateConfig;
}

export function buildSwatDmcData(db: AcademyDB, result: ResultRecord): SwatDmcData {
  const student = db.students.find((s) => s.id === result.studentId);
  const exam = db.exams.find((e) => e.id === result.examId);
  const rawSubs = result.subjectMarks?.length
    ? result.subjectMarks
    : [{ subject: exam?.subject || 'General Assessment', maxMarks: result.totalMarks || 100, marks: result.marks }];

  const subjects: SwatDmcSubjectRow[] = rawSubs.map((sm, idx) => {
    const maxMarks = Math.max(1, Number(sm.maxMarks) || 100);
    const obtainedMarks = Math.max(0, Number(sm.marks) || 0);
    const passMarks = Math.ceil(maxMarks * 0.33);
    const pct = Number(((obtainedMarks / maxMarks) * 100).toFixed(1));
    return {
      sno: idx + 1,
      subject: sm.subject,
      maxMarks,
      passMarks,
      obtainedMarks,
      pct,
      status: obtainedMarks >= passMarks ? 'Pass' : 'Fail',
    };
  });

  const totalMax = subjects.reduce((n, r) => n + r.maxMarks, 0) || result.totalMarks || 100;
  const totalObtained = subjects.reduce((n, r) => n + r.obtainedMarks, 0);
  const percentage = totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(2)) : 0;
  const boardEval = swatBoardGrade(percentage);
  const anyFail = subjects.some((s) => s.status === 'Fail');
  const resultDeclared = percentage >= 33 && !anyFail ? 'PASSED' : 'REAPPEAR';

  return {
    result,
    student,
    exam,
    subjects,
    totalMax,
    totalObtained,
    percentage,
    grade: boardEval.grade,
    remarks: resultDeclared === 'PASSED' ? boardEval.remarks : 'Compartment / Reappear',
    division: resultDeclared === 'PASSED' ? boardEval.division : 'Reappear',
    resultDeclared,
    marksInWords: numberToWords(totalObtained),
    config: getEffectiveDmcConfig(db),
  };
}

export function createBiometricHash(
  entityType: 'director' | 'staff' | 'student',
  entityId: string,
  salt = ''
): string {
  return `BIO-${sha256(`BFA-BIO|${entityType}|${entityId}|${salt}`).slice(0, 24).toUpperCase()}`;
}

export function nextReceiptNumber(fees: AcademyDB['fees']): string {
  const max = Math.max(
    0,
    ...fees.map((f) => parseInt(String(f.receiptNo || '').replace(/\D/g, ''), 10) || 0)
  );
  return `RCP-${String(max + 1).padStart(4, '0')}`;
}

export function buildCSV(headers: string[], rows: (string | number)[][]): string {
  const q = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [headers.map(q).join(','), ...rows.map((r) => r.map(q).join(','))].join('\n');
}

export function createSecurityEvent(
  actor: string,
  role: UserRole | 'guest',
  action: string,
  status: SecurityEvent['status'],
  target?: string
): SecurityEvent {
  return {
    id: uid('SEC'),
    timestamp: formatTime12h(new Date()),
    actor,
    role,
    action,
    target,
    status,
  };
}

export function createUserRecord(input: {
  id?: string;
  username: string;
  password: string;
  role: UserRole;
  name: string;
  email?: string;
  phone?: string;
  studentId?: string;
  classes?: string[];
  periods?: string;
  designation?: string;
  shift?: string;
  permissions?: string[];
  active?: boolean;
  directorVaultKey?: string | null;
}): UserAccount {
  const salt = createSalt();
  const iterations = DEFAULT_HASH_ITERATIONS;
  const vaultCipher =
    input.directorVaultKey && input.role !== 'director'
      ? encryptForVault(input.password, input.directorVaultKey)
      : undefined;

  return {
    id: input.id || uid('USR'),
    username: input.username.trim().toLowerCase(),
    email: input.email?.trim().toLowerCase(),
    salt,
    passwordHash: hashPassword(input.password, salt, iterations),
    hashIterations: iterations,
    vaultCipher,
    passwordUpdatedAt: todayISO(),
    role: input.role,
    name: input.name.trim(),
    phone: input.phone || '',
    studentId: input.studentId || '',
    classes: input.classes || [],
    periods: input.periods || '',
    designation: input.designation || '',
    shift: input.shift || '',
    permissions: Array.isArray(input.permissions) ? input.permissions : undefined,
    active: input.active !== false,
    createdAt: todayISO(),
  };
}

export function verifyUserCredentials(user: UserAccount, password: string): boolean {
  return verifyPassword(password, user.salt, user.passwordHash, user.hashIterations);
}

/**
 * First-time Director registration: creates/updates the Director Master Account,
 * derives the Director's Vault Key, and locks the system against unauthorized registration.
 */
export function registerDirectorMasterAccount(
  db: AcademyDB,
  input: {
    academyName: string;
    directorName: string;
    username: string;
    password: string;
    phone?: string;
    autoLockMinutes?: number;
    institutionLevel?: InstitutionLevel;
  }
): { db: AcademyDB; director: UserAccount; vaultKey: string } {
  const vaultSalt = createSalt(16);
  const vaultKey = deriveVaultKey(input.password, vaultSalt);
  const uname = input.username.trim().toLowerCase();
  const existingDir = db.users.find((u) => u.role === 'director');

  const director = createUserRecord({
    id: existingDir?.id || 'USR-DIR-1',
    username: uname,
    password: input.password,
    role: 'director',
    name: input.directorName.trim(),
    phone: input.phone || existingDir?.phone || '',
  });

  // Remove any placeholder director if username changed; keep sample non-director accounts untouched or encrypt seed defaults if still unencrypted
  const otherUsers = db.users.filter((u) => u.id !== director.id && u.role !== 'director');
  const seedDefaultPwByUsername: Record<string, string> = {
    operator: 'operator123',
    teacher1: 'teacher123',
    ayesha: 'student123',
    staff1: 'staff123',
    guard1: 'guard123',
  };
  const securedOthers = otherUsers.map((u) => {
    if (!u.vaultCipher && seedDefaultPwByUsername[u.username] && verifyUserCredentials(u, seedDefaultPwByUsername[u.username])) {
      return {
        ...u,
        vaultCipher: encryptForVault(seedDefaultPwByUsername[u.username], vaultKey),
      };
    }
    return u;
  });

  const event = createSecurityEvent(
    director.name,
    'director',
    'Director Master Account & Encrypted Vault initialized',
    'success',
    director.username
  );

  const nextDb: AcademyDB = {
    ...db,
    users: [director, ...securedOthers],
    securityConfig: {
      ...db.securityConfig,
      directorRegistered: true,
      academyName: input.academyName.trim() || db.securityConfig.academyName || 'SmartCampus',
      institutionLevel: input.institutionLevel ?? db.securityConfig.institutionLevel ?? 'all',
      vaultSalt,
      autoLockMinutes: input.autoLockMinutes ?? db.securityConfig.autoLockMinutes ?? 15,
    },
    securityLogs: [event, ...(db.securityLogs || [])].slice(0, 100),
  };

  return { db: nextDb, director, vaultKey };
}

/**
 * Safely removes a single Director account & its isolated workspace after verifying its Master Password,
 * leaving all other Director workspaces intact (or falling back to an empty initial seed if none remain).
 */
export function removeDirectorWorkspace(
  workspaces: Record<string, AcademyDB>,
  targetWorkspaceId: string,
  masterPassword: string,
  now = new Date()
): {
  error?: string;
  workspaces: Record<string, AcademyDB>;
  nextActiveId: string;
  nextDb: AcademyDB;
  removedAcademyName?: string;
} {
  const targetDb = workspaces[targetWorkspaceId];
  if (!targetDb) {
    const firstId = Object.keys(workspaces)[0] || '';
    return {
      error: 'Selected Director workspace was not found.',
      workspaces,
      nextActiveId: firstId,
      nextDb:
        (firstId && workspaces[firstId]) ||
        createSeedDB(now, { directorRegistered: false, emptyRecords: true }),
    };
  }

  const director = targetDb.users.find((u) => u.role === 'director');
  if (director) {
    if (!masterPassword || !verifyUserCredentials(director, masterPassword)) {
      return {
        error: 'Incorrect Director Master Password for this workspace.',
        workspaces,
        nextActiveId: targetWorkspaceId,
        nextDb: targetDb,
      };
    }
  }

  const nextWorkspaces: Record<string, AcademyDB> = { ...workspaces };
  delete nextWorkspaces[targetWorkspaceId];
  const remainingIds = Object.keys(nextWorkspaces);
  const nextActiveId = remainingIds[0] || '';
  const nextDb = nextActiveId
    ? nextWorkspaces[nextActiveId]
    : createSeedDB(now, { directorRegistered: false, emptyRecords: true });

  return {
    workspaces: nextWorkspaces,
    nextActiveId,
    nextDb,
    removedAcademyName: targetDb.securityConfig?.academyName || 'Director Workspace',
  };
}

/**
 * Re-encrypts every user's vaultCipher when the Director rotates their master password,
 * ensuring zero loss of Director-only password visibility.
 */
export function rotateDirectorPassword(
  db: AcademyDB,
  directorId: string,
  oldVaultKey: string | null,
  newPassword: string
): { db: AcademyDB; newVaultKey: string } {
  const newVaultSalt = createSalt(16);
  const newVaultKey = deriveVaultKey(newPassword, newVaultSalt);
  const newDirSalt = createSalt();
  const iterations = DEFAULT_HASH_ITERATIONS;

  const updatedUsers = db.users.map((u) => {
    if (u.id === directorId) {
      return {
        ...u,
        salt: newDirSalt,
        passwordHash: hashPassword(newPassword, newDirSalt, iterations),
        hashIterations: iterations,
        passwordUpdatedAt: todayISO(),
      };
    }
    if (u.vaultCipher && oldVaultKey) {
      const plain = decryptFromVault(u.vaultCipher, oldVaultKey);
      if (plain !== null) {
        return {
          ...u,
          vaultCipher: encryptForVault(plain, newVaultKey),
        };
      }
    }
    return u;
  });

  const dir = updatedUsers.find((u) => u.id === directorId);
  const event = createSecurityEvent(
    dir?.name || 'Director',
    'director',
    'Rotated Master Password & re-encrypted credential vault',
    'success'
  );

  const nextRoleConn: Partial<Record<UserRole, RoleConnectionCredential>> | undefined = db.securityConfig
    ?.roleConnectionPasswords
    ? Object.fromEntries(
        Object.entries(db.securityConfig.roleConnectionPasswords).map(([r, cred]) => {
          if (!cred) return [r, cred];
          if (cred.vaultCipher && oldVaultKey) {
            const plain = decryptFromVault(cred.vaultCipher, oldVaultKey);
            if (plain !== null) {
              return [r, { ...cred, vaultCipher: encryptForVault(plain, newVaultKey) }];
            }
          }
          return [r, cred];
        })
      )
    : undefined;

  return {
    db: {
      ...db,
      users: updatedUsers,
      securityConfig: {
        ...db.securityConfig,
        vaultSalt: newVaultSalt,
        ...(nextRoleConn ? { roleConnectionPasswords: nextRoleConn } : {}),
      },
      securityLogs: [event, ...(db.securityLogs || [])].slice(0, 100),
    },
    newVaultKey,
  };
}

const CONNECTION_PASS_ROLES: UserRole[] = [
  'teacher',
  'student',
  'accountant',
  'receptionist',
  'operator',
  'class4',
  'bodyguard',
];

const ROLE_CONN_PREFIX: Record<UserRole, string> = {
  admin: 'ADM',
  director: 'DIR',
  accountant: 'ACC',
  receptionist: 'REC',
  teacher: 'TCH',
  student: 'STU',
  operator: 'OPR',
  class4: 'STF',
  bodyguard: 'GRD',
};

export function generateRoleConnectionPasscode(role: UserRole): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let tail = '';
  for (let i = 0; i < 6; i++) {
    tail += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${ROLE_CONN_PREFIX[role] || 'LAN'}-${tail.slice(0, 3)}-${tail.slice(3)}`;
}

export function setRoleConnectionPassword(
  config: SecurityConfig,
  role: UserRole,
  passcode: string,
  vaultKey?: string | null
): SecurityConfig {
  const clean = passcode.trim();
  const prevMap = { ...(config.roleConnectionPasswords || {}) };
  if (!clean) {
    delete prevMap[role];
    const hasRemaining = Object.keys(prevMap).length > 0;
    return {
      ...config,
      roleConnectionPasswords: prevMap,
      requireConnectionPassword: hasRemaining ? config.requireConnectionPassword : false,
    };
  }
  const salt = createSalt();
  const hashIterations = DEFAULT_HASH_ITERATIONS;
  const hash = hashPassword(clean, salt, hashIterations);
  const entry: RoleConnectionCredential = {
    salt,
    hash,
    hashIterations,
    vaultCipher: vaultKey ? encryptForVault(clean, vaultKey) : undefined,
    updatedAt: todayISO(),
  };
  return {
    ...config,
    requireConnectionPassword: true,
    roleConnectionPasswords: {
      ...prevMap,
      [role]: entry,
    },
  };
}

export function generateAllRoleConnectionPasswords(
  config: SecurityConfig,
  vaultKey?: string | null
): SecurityConfig {
  let next: SecurityConfig = { ...config, requireConnectionPassword: true };
  for (const role of CONNECTION_PASS_ROLES) {
    next = setRoleConnectionPassword(next, role, generateRoleConnectionPasscode(role), vaultKey);
  }
  return next;
}

export function decryptRoleConnectionPassword(
  config: SecurityConfig | undefined,
  role: UserRole,
  vaultKey: string | null
): string | null {
  const cred = config?.roleConnectionPasswords?.[role];
  if (!cred?.vaultCipher || !vaultKey) return null;
  return decryptFromVault(cred.vaultCipher, vaultKey);
}

export function hasAnyConnectionPasswordConfigured(config?: SecurityConfig): boolean {
  if (!config) return false;
  if (config.requireConnectionPassword) return true;
  return Boolean(
    config.roleConnectionPasswords && Object.keys(config.roleConnectionPasswords).length > 0
  );
}

export function verifyRoleConnectionPassword(
  config: SecurityConfig | undefined,
  role: UserRole,
  enteredPasscode: string
): { ok: boolean; error?: string } {
  if (!config) return { ok: true };
  const cred = config.roleConnectionPasswords?.[role];
  const isRequired = Boolean(config.requireConnectionPassword || cred);
  if (!isRequired) return { ok: true };

  // Director on Host PC stays governed by Master Password unless Director explicitly configured a director connection password
  if (role === 'director' && !cred) {
    return { ok: true };
  }

  const cleanEntered = enteredPasscode.trim();
  if (!cred) {
    return {
      ok: false,
      error: `No Connection Password is generated for ${ROLE_LABELS[role]} access yet. Ask your Director to generate it in Users & Access.`,
    };
  }
  if (!cleanEntered) {
    return {
      ok: false,
      error: `Offline Connection Password is required for ${ROLE_LABELS[role]} access. Ask your Director for the shared ${ROLE_LABELS[role]} Connection Password.`,
    };
  }
  const matched = verifyPassword(cleanEntered, cred.salt, cred.hash, cred.hashIterations);
  if (!matched) {
    return {
      ok: false,
      error: `Invalid Offline Connection Password for ${ROLE_LABELS[role]} access. Enter the exact ${ROLE_LABELS[role]} Connection Password given by your Director.`,
    };
  }
  return { ok: true };
}

export interface AssistantStudentReport {
  student: Student;
  classTeachers: string[];
  feeSummary: FeeSummary | null;
  payments: {
    id: string;
    receiptNo: string;
    date: string;
    type: string;
    amount: number;
    status: string;
    method: string;
  }[];
  attendance: {
    present: number;
    absent: number;
    leave: number;
    total: number;
    pct: string;
    todayStatus: string;
    recent: { date: string; status: string }[];
  };
  admissions: {
    id: string;
    className: string;
    year: string;
    fee: number;
    totalFee: number;
    status: string;
    date: string;
  }[];
  results: {
    id: string;
    examName: string;
    marks: number;
    totalMarks: number;
    pct: string;
    grade: string;
    date: string;
  }[];
}

export interface AssistantClassReport {
  className: string;
  totalStudents: number;
  activeCount: number;
  boysCount: number;
  girlsCount: number;
  feeTotals: FeeSummary | null;
  feeRates: { key: string; label: string; amount: number | null }[];
  avgExamPct: string;
  examsCount: number;
  todayAttendance: {
    date: string;
    presentCount: number;
    absentCount: number;
    leaveCount: number;
    absentNames: string[];
    leaveNames: string[];
    unmarkedCount: number;
  };
  students: {
    id: string;
    rollNo: string;
    name: string;
    guardian: string;
    due: number | null;
    attendancePct: string;
    status: string;
  }[];
}

export interface AssistantLocalResponse {
  mode: 'idle' | 'student-profile' | 'class-report' | 'disambiguation' | 'fee-rates' | 'summary' | 'restricted';
  title: string;
  summary: string;
  matchedStudents: Student[];
  highlights: { label: string; value: string }[];
  studentProfiles: AssistantStudentReport[];
  classReport: AssistantClassReport | null;
  disambiguation: { id: string; name: string; className: string; rollNo: string }[];
  bullets: string[];
  note?: string;
}

function normalizeAssistantText(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAssistantClassQuery(s: string): string {
  const base = normalizeAssistantText(s).replace(/\bgrade\b/g, 'class');
  // Preserve DIT semester/year wording before turning standalone ordinals like "5th" into "class 5"
  return base
    .replace(/\bdit\s+(?:1st|first)\s+semester\b/g, 'dit first semester')
    .replace(/\bdit\s+(?:2nd|second)\s+semester\b/g, 'dit second semester')
    .replace(/\bdit\s+(?:1st|first)\s+year\b/g, 'dit first year')
    .replace(/\bdit\s+(?:2nd|second)\s+year\b/g, 'dit second year')
    .replace(/\bclass\s*(\d+)/g, 'class $1')
    .replace(/\b(\d+)(?:st|nd|rd|th)\b(?!\s*(?:semester|year))/g, 'class $1');
}

function buildStudentAssistantReport(
  db: AcademyDB,
  student: Student,
  showFees: boolean,
  today: string
): AssistantStudentReport {
  const fs = showFees ? calculateFeeSummary(db, student.id) : null;
  const att = db.attendance
    .filter((a) => a.studentId === student.id)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const present = att.filter((a) => a.status === 'Present').length;
  const absent = att.filter((a) => a.status === 'Absent').length;
  const leave = att.filter((a) => a.status === 'Leave').length;
  const pct = att.length ? `${Math.round((present / att.length) * 100)}%` : '—';
  const todayRec = att.find((a) => a.date === today);

  const payments = showFees
    ? db.fees
        .filter((f) => f.studentId === student.id)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
        .slice(0, 10)
        .map((f) => ({
          id: f.id,
          receiptNo: f.receiptNo || f.id,
          date: f.date,
          type: f.type,
          amount: Number(f.amount || 0),
          status: f.status,
          method: f.method,
        }))
    : [];

  const admissions = db.admissions
    .filter((a) => a.studentId === student.id)
    .map((a) => ({
      id: a.id,
      className: a.className,
      year: a.year || '—',
      fee: Number(a.fee || 0),
      totalFee: Number(a.totalFee || 0),
      status: a.status,
      date: a.date,
    }));

  const results = db.results
    .filter((r) => r.studentId === student.id)
    .map((r) => {
      const ex = db.exams.find((e) => e.id === r.examId);
      const pctNum = Number(r.totalMarks) > 0 ? (100 * Number(r.marks)) / Number(r.totalMarks) : 0;
      return {
        id: r.id,
        examName: ex?.name || r.examId,
        marks: Number(r.marks || 0),
        totalMarks: Number(r.totalMarks || 0),
        pct: `${pctNum.toFixed(1)}%`,
        grade: r.grade || gradeFromPct(pctNum),
        date: r.date || ex?.date || '',
      };
    });

  return {
    student,
    classTeachers: getTeacherForClass(db, student.className).map((t) => t.name),
    feeSummary: fs,
    payments,
    attendance: {
      present,
      absent,
      leave,
      total: att.length,
      pct,
      todayStatus: todayRec ? todayRec.status : 'Not marked',
      recent: att.slice(0, 8).map((a) => ({ date: a.date, status: a.status })),
    },
    admissions,
    results,
  };
}

function buildClassAssistantReport(
  db: AcademyDB,
  visStudents: Student[],
  className: string,
  showFees: boolean,
  today: string
): AssistantClassReport {
  const list = visStudents.filter((s) => s.className.toLowerCase() === className.toLowerCase());
  const ids = new Set(list.map((s) => s.id));
  const todayRows = db.attendance.filter((a) => a.date === today && ids.has(a.studentId));
  const feeTotals = showFees
    ? list.reduce(
        (acc, s) => {
          const f = calculateFeeSummary(db, s.id);
          acc.total += f.total;
          acc.paid += f.paid;
          acc.due += f.due;
          return acc;
        },
        { total: 0, paid: 0, due: 0 }
      )
    : null;

  const rateRow = (db.feeStructures || []).find((r) => r.name.toLowerCase() === className.toLowerCase());
  const cols = db.feeStructureColumns || defaultFeeColumns();
  const feeRates = cols.map((col) => {
    const raw = rateRow?.[col.key];
    const hasVal = raw !== undefined && raw !== null && raw !== '';
    return {
      key: col.key,
      label: col.label.replace(/\s*\(Rs\.\)/i, '').trim(),
      amount: hasVal ? Number(raw) : null,
    };
  });

  const ex = db.exams.filter((e) => e.className.toLowerCase() === className.toLowerCase());
  const rs = db.results.filter((r) => ids.has(r.studentId));
  const avgExamPct = rs.length
    ? `${(
        rs.reduce((sum, r) => sum + (Number(r.totalMarks) > 0 ? (100 * Number(r.marks)) / Number(r.totalMarks) : 0), 0) /
        rs.length
      ).toFixed(1)}%`
    : '—';

  const nameOf = (sid: string) => list.find((s) => s.id === sid)?.name || sid;
  const absentNames = todayRows.filter((a) => a.status === 'Absent').map((a) => nameOf(a.studentId));
  const leaveNames = todayRows.filter((a) => a.status === 'Leave').map((a) => nameOf(a.studentId));
  const activeCount = list.filter((s) => s.status !== 'Inactive').length;

  return {
    className,
    totalStudents: list.length,
    activeCount,
    boysCount: list.filter((s) => s.gender === 'Male').length,
    girlsCount: list.filter((s) => s.gender === 'Female').length,
    feeTotals,
    feeRates,
    avgExamPct,
    examsCount: ex.length,
    todayAttendance: {
      date: today,
      presentCount: todayRows.filter((a) => a.status === 'Present').length,
      absentCount: absentNames.length,
      leaveCount: leaveNames.length,
      absentNames,
      leaveNames,
      unmarkedCount: Math.max(0, activeCount - todayRows.length),
    },
    students: list.map((s) => {
      const att = db.attendance.filter((a) => a.studentId === s.id);
      const pct = att.length ? `${Math.round((att.filter((a) => a.status === 'Present').length / att.length) * 100)}%` : '—';
      return {
        id: s.id,
        rollNo: s.rollNo || '—',
        name: s.name,
        guardian: s.guardian || '—',
        due: showFees ? calculateFeeSummary(db, s.id).due : null,
        attendancePct: pct,
        status: s.status,
      };
    }),
  };
}

export function queryLocalAssistant(
  db: AcademyDB,
  user: UserAccount | null,
  question: string
): AssistantLocalResponse {
  const original = String(question || '').trim();
  const visStudents = visibleStudentsForUser(db, user);
  const visIds = new Set(visStudents.map((s) => s.id));
  const showFees = canUser(user, 'fees') || user?.role === 'student';
  const today = todayISO();
  const instDesc = getInstitutionDescriptor(db.securityConfig?.academyName, db.securityConfig?.institutionLevel);

  if (!original) {
    return {
      mode: 'idle',
      title: 'Ready to help',
      summary: 'Enter a student name, class or course, fee question, attendance query, or exam lookup.',
      matchedStudents: [],
      highlights: [],
      studentProfiles: [],
      classReport: null,
      disambiguation: [],
      bullets: [],
    };
  }

  const qNorm = normalizeAssistantText(original);
  const qClassNorm = normalizeAssistantClassQuery(original);
  const pq = ` ${qClassNorm} `;
  const tokens = qClassNorm.split(' ').filter(Boolean);
  const has = (re: RegExp) => re.test(qNorm) || re.test(qClassNorm);

  // Explicit Roll No lookup e.g. "roll 2" or "roll no 1"
  const rollMatch = qNorm.match(/\broll(?:\s+no|\s+number)?\s*#?\s*(\d+)\b/);

  // 1. Exact student name / ID / roll match (strictly scoped to authorized students)
  const fullStudentMatches = visStudents.filter((s) => {
    const sn = normalizeAssistantText(s.name);
    const sid = normalizeAssistantText(s.id);
    if (sn && ` ${qNorm} `.includes(` ${sn} `)) return true;
    if (sid && ` ${qNorm} `.includes(` ${sid} `)) return true;
    if (rollMatch && String(s.rollNo || '').trim().toLowerCase() === rollMatch[1].toLowerCase()) return true;
    return false;
  });

  if (fullStudentMatches.length > 0) {
    const selected = fullStudentMatches.slice(0, 3);
    const reports = selected.map((s) => buildStudentAssistantReport(db, s, showFees, today));
    const first = reports[0];
    const highlights: { label: string; value: string }[] = [
      { label: 'Class & Roll', value: `${first.student.className} (Roll ${first.student.rollNo || '—'})` },
      { label: 'Attendance', value: first.attendance.pct },
      { label: 'Exam Results', value: `${first.results.length} recorded` },
    ];
    if (first.classTeachers.length > 0) {
      highlights.push({ label: 'Class Teacher', value: first.classTeachers.join(', ') });
    }
    if (first.feeSummary) {
      highlights.push({ label: 'Fee Remaining', value: formatMoney(first.feeSummary.due) });
    }
    return {
      mode: 'student-profile',
      title:
        selected.length === 1
          ? `Student Profile: ${first.student.name}`
          : `Student Profiles (${selected.length} matched)`,
      summary: `Complete connected profile for ${selected.map((s) => s.name).join(', ')}. Guardian: ${
        first.student.guardian || '—'
      }, Phone: ${first.student.phone || '—'}.`,
      matchedStudents: selected,
      highlights,
      studentProfiles: reports,
      classReport: null,
      disambiguation: [],
      bullets: [],
    };
  }

  const feeIntent = has(
    /\b(fee|fees|tuition|transport|exam fee|monthly|school charges|kitni fee|fee kitni|kharcha|charges|payment|paid|due|balance|unpaid|owe|baqaya|jama|adigi)\b/
  );
  const attendanceIntent = has(/\b(attendance|absent|present|leave|hazir|ghair hazir|chhutti|aaj kitne|today)\b/);
  const studentIntent = has(/\b(student|students|learner|enrollment|enrolment|registered|register|talib|talaba|kitne bach|total bach)\b/);
  const examIntent = has(/\b(exam|exams|result|results|marks|grade|paper|imtihan|number)\b/);

  // 2. Class / Course detection (also checks DIT aliases & normalized grades)
  const authorizedClasses =
    user?.role === 'teacher'
      ? getTeacherAllowedClasses(db, user)
      : user?.role === 'student'
      ? visStudents.map((s) => s.className).filter(Boolean)
      : Array.from(new Set([...(db.classes || []), ...(db.feeStructures || []).map((r) => r.name)]));

  const sortedClasses = [...authorizedClasses].sort(
    (a, b) => normalizeAssistantClassQuery(b).length - normalizeAssistantClassQuery(a).length
  );
  let matchedClass = sortedClasses.find((c) => {
    const cn = normalizeAssistantClassQuery(c);
    return Boolean(cn) && pq.includes(` ${cn} `);
  });

  if (!matchedClass && has(/\bdit\b/)) {
    const ditAliases: [RegExp, string][] = [
      [/second\s*semester|2nd\s*semester|semester\s*2/, 'dit second semester'],
      [/first\s*semester|1st\s*semester|semester\s*1/, 'dit first semester'],
      [/second\s*year|2nd\s*year/, 'dit second year'],
      [/first\s*year|1st\s*year/, 'dit first year'],
      [/full\s*course|complete\s*dit|whole\s*dit/, 'dit full course'],
    ];
    for (const [re, target] of ditAliases) {
      if (re.test(qClassNorm)) {
        matchedClass = sortedClasses.find((c) => normalizeAssistantClassQuery(c) === target);
        if (matchedClass) break;
      }
    }
    if (!matchedClass) {
      matchedClass = sortedClasses.find((c) => /\bdit\b/i.test(c));
    }
  }

  if (!matchedClass) {
    for (const pre of ['play group', 'playgroup', 'nursery', 'prep', 'kg']) {
      if (pq.includes(` ${pre} `)) {
        matchedClass = sortedClasses.find((c) => normalizeAssistantClassQuery(c).includes(pre.replace(/\s+/g, '')));
        if (matchedClass) break;
      }
    }
  }

  // If fee + class intent and no class matched in fee structures when looking specifically for rates
  if (matchedClass) {
    const classReport = buildClassAssistantReport(db, visStudents, matchedClass, showFees, today);
    const highlights: { label: string; value: string }[] = [
      { label: 'Students', value: `${classReport.totalStudents} (${classReport.activeCount} active)` },
      { label: 'Boys / Girls', value: `${classReport.boysCount} / ${classReport.girlsCount}` },
      { label: 'Avg Result', value: classReport.avgExamPct },
    ];
    if (classReport.feeTotals) {
      highlights.push({ label: 'Remaining Dues', value: formatMoney(classReport.feeTotals.due) });
    }
    const bullets: string[] = [];
    if (feeIntent && showFees) {
      classReport.feeRates.forEach((r) => {
        bullets.push(`${r.label}: ${r.amount !== null ? formatMoney(r.amount) : 'not entered in Fee Structure'}`);
      });
    }
    return {
      mode: 'class-report',
      title: `Class & Course Report: ${classReport.className}`,
      summary: `${classReport.totalStudents} student(s) in scope · ${classReport.todayAttendance.presentCount} Present, ${classReport.todayAttendance.absentCount} Absent, ${classReport.todayAttendance.leaveCount} Leave today.`,
      matchedStudents: visStudents.filter((s) => s.className === matchedClass),
      highlights,
      studentProfiles: [],
      classReport,
      disambiguation: [],
      bullets,
      note:
        user?.role === 'student'
          ? 'Privacy lock active: student portal shows strictly your own record.'
          : undefined,
    };
  }

  // 3. Student count shortcut (when purely asking how many students)
  if (studentIntent && !feeIntent && !attendanceIntent && !examIntent) {
    const active = visStudents.filter((s) => s.status !== 'Inactive');
    const boys = visStudents.filter((s) => s.gender === 'Male').length;
    const girls = visStudents.filter((s) => s.gender === 'Female').length;
    return {
      mode: 'summary',
      title: `${instDesc} Enrollment Overview`,
      summary: `There are ${visStudents.length} authorized student record(s): ${active.length} active and ${visStudents.length - active.length} inactive.`,
      matchedStudents: visStudents.slice(0, 6),
      highlights: [
        { label: 'Total Students', value: String(visStudents.length) },
        { label: 'Active', value: String(active.length) },
        { label: 'Boys', value: String(boys) },
        { label: 'Girls', value: String(girls) },
      ],
      studentProfiles: [],
      classReport: null,
      disambiguation: [],
      bullets: active.slice(0, 8).map((s) => `${s.name} · ${s.className} (Roll ${s.rollNo || '—'})`),
    };
  }

  // 4. Fee overview / defaulters / rate fallback
  if (feeIntent) {
    if (!showFees) {
      return {
        mode: 'restricted',
        title: 'Access Restricted',
        summary: `Your account role does not have permission to view ${instDesc.toLowerCase()}-wide fee records.`,
        matchedStudents: [],
        highlights: [],
        studentProfiles: [],
        classReport: null,
        disambiguation: [],
        bullets: [],
      };
    }
    const owing = visStudents.filter((s) => calculateFeeSummary(db, s.id).due > 0);
    const totalDue = owing.reduce((sum, s) => sum + calculateFeeSummary(db, s.id).due, 0);
    const totalCollected =
      user?.role === 'student'
        ? calculateFeeSummary(db, visStudents[0]?.id || '').paid
        : db.fees.filter((f) => f.status !== 'Pending').reduce((sum, f) => sum + Number(f.amount || 0), 0);
    return {
      mode: 'summary',
      title: 'Fee & Balance Overview',
      summary: `${owing.length} authorized student(s) currently have a pending fee balance.`,
      matchedStudents: owing.slice(0, 8),
      highlights: [
        { label: 'Collected', value: formatMoney(totalCollected) },
        { label: 'Pending Due', value: formatMoney(totalDue) },
        { label: 'Students Owing', value: String(owing.length) },
      ],
      studentProfiles: [],
      classReport: null,
      disambiguation: [],
      bullets: owing.slice(0, 12).map((s) => {
        const fs = calculateFeeSummary(db, s.id);
        return `${s.name} (${s.className}): Paid ${formatMoney(fs.paid)} · Remaining ${formatMoney(fs.due)}`;
      }),
      note: 'For accurate balances, enter each student’s total annual fee in Admissions or Fee Structure.',
    };
  }

  // 5. Attendance today
  if (attendanceIntent) {
    const active = visStudents.filter((s) => s.status !== 'Inactive');
    const attToday = db.attendance.filter((a) => visIds.has(a.studentId) && a.date === today);
    const absentIds = new Set(attToday.filter((a) => a.status === 'Absent').map((a) => a.studentId));
    const absentStudents = visStudents.filter((s) => absentIds.has(s.id));
    const presentCount = attToday.filter((a) => a.status === 'Present').length;
    const leaveCount = attToday.filter((a) => a.status === 'Leave').length;
    const unmarked = Math.max(0, active.length - attToday.length);
    return {
      mode: 'summary',
      title: `Today's Attendance (${formatDateLabel(today)})`,
      summary: `${presentCount} Present, ${absentStudents.length} Absent, ${leaveCount} on Leave.${
        unmarked > 0 ? ` ${unmarked} active student(s) not yet marked today.` : ''
      }`,
      matchedStudents: absentStudents,
      highlights: [
        { label: 'Present Today', value: String(presentCount) },
        { label: 'Absent Today', value: String(absentStudents.length) },
        { label: 'Leave Today', value: String(leaveCount) },
        { label: 'Unmarked Active', value: String(unmarked) },
      ],
      studentProfiles: [],
      classReport: null,
      disambiguation: [],
      bullets: absentStudents.map((s) => `Absent: ${s.name} (${s.className}) · Phone: ${s.phone || '—'}`),
    };
  }

  // 6. Exams & results
  if (examIntent) {
    const ex = visibleExamsForUser(db, user);
    const res = db.results.filter((r) => visIds.has(r.studentId));
    const m = res.reduce((n, r) => n + Number(r.marks || 0), 0);
    const t = res.reduce((n, r) => n + Number(r.totalMarks || 0), 0);
    return {
      mode: 'summary',
      title: 'Exams & Results Summary',
      summary: `Showing ${ex.length} exam(s) and ${res.length} result record(s) within your role scope.`,
      matchedStudents: [],
      highlights: [
        { label: 'Exams', value: String(ex.length) },
        { label: 'Results', value: String(res.length) },
        { label: 'Average Score', value: t > 0 ? `${((m / t) * 100).toFixed(1)}%` : '—' },
      ],
      studentProfiles: [],
      classReport: null,
      disambiguation: [],
      bullets: ex.slice(0, 6).map((e) => `${e.name} · ${e.className} (${formatDateLabel(e.date)}) — ${e.status}`),
    };
  }

  // 7. Admissions / Backup / Help / Greeting / Study guidance (with HTML Roman Urdu support)
  if (has(/\b(admission|admissions|admit|enrol|enroll|dakhla|dakhilay)\b/)) {
    const visAdmissions = db.admissions.filter((a) => visIds.has(a.studentId));
    return {
      mode: 'summary',
      title: 'Admissions Overview',
      summary: `There are ${visAdmissions.length} authorized admission record(s).`,
      matchedStudents: [],
      highlights: [
        { label: 'Admissions', value: String(visAdmissions.length) },
        { label: 'Enrolled', value: String(visAdmissions.filter((a) => a.status === 'Enrolled').length) },
        { label: 'Pending', value: String(visAdmissions.filter((a) => a.status === 'Pending').length) },
      ],
      studentProfiles: [],
      classReport: null,
      disambiguation: [],
      bullets: visAdmissions.slice(0, 8).map((a) => {
        const st = visStudents.find((s) => s.id === a.studentId);
        return `${st?.name || a.studentId} · ${a.className} (${a.year}) — ${a.status}`;
      }),
    };
  }

  if (has(/\b(backup|restore|export|download|csv|excel)\b/)) {
    return {
      mode: 'summary',
      title: 'Offline Backup, Excel & Restore Guide',
      summary: 'Keep offline backups safe and automatically synced in Excel or JSON.',
      matchedStudents: [],
      highlights: [
        { label: 'Restore Points', value: String((db.restorePoints || []).length) },
        { label: 'Auto Excel Sync', value: db.autoSettings?.autoExcelSync === false ? 'Paused' : 'Active' },
      ],
      studentProfiles: [],
      classReport: null,
      disambiguation: [],
      bullets: [
        'Click Backup All Data in the sidebar to download a portable JSON snapshot anytime.',
        'Use Data Settings → Live Excel Export (.xlsx) to inspect all tables in Excel.',
        'Use Restore Data to merge missing records or restore a saved checkpoint safely.',
      ],
    };
  }

  // 8. Partial token disambiguation (matching student names or fields)
  const stopWords = new Set([
    'the', 'and', 'for', 'from', 'what', 'when', 'where', 'which', 'show', 'tell',
    'about', 'find', 'all', 'data', 'info', 'student', 'students', 'fee', 'fees',
    'please', 'mera', 'meri', 'kya', 'hai', 'hain', 'how', 'many', 'today', 'class',
    'report', 'profile', 'details', 'overview', 'help',
  ]);
  const queryTokens = tokens.filter((t) => t.length >= 3 && !stopWords.has(t));
  if (queryTokens.length > 0) {
    const partialMatches = visStudents.filter((s) => {
      const nameParts = normalizeAssistantText(s.name).split(' ');
      if (nameParts.some((np) => np.length >= 3 && queryTokens.includes(np))) return true;
      const hay = normalizeAssistantText([s.name, s.className, s.guardian, s.phone, s.id].join(' '));
      return queryTokens.some((qt) => hay.includes(qt));
    });

    if (partialMatches.length === 1) {
      const rep = buildStudentAssistantReport(db, partialMatches[0], showFees, today);
      return {
        mode: 'student-profile',
        title: `Student Profile: ${rep.student.name}`,
        summary: `Found one matching student: ${rep.student.name} (${rep.student.className}, Roll ${rep.student.rollNo || '—'}).`,
        matchedStudents: [partialMatches[0]],
        highlights: [
          { label: 'Class & Roll', value: `${rep.student.className} (Roll ${rep.student.rollNo || '—'})` },
          { label: 'Attendance', value: rep.attendance.pct },
          { label: 'Exam Results', value: `${rep.results.length} recorded` },
          ...(rep.feeSummary ? [{ label: 'Fee Remaining', value: formatMoney(rep.feeSummary.due) }] : []),
        ],
        studentProfiles: [rep],
        classReport: null,
        disambiguation: [],
        bullets: [],
      };
    }

    if (partialMatches.length > 1) {
      return {
        mode: 'disambiguation',
        title: `Multiple Students Matched (${partialMatches.length})`,
        summary: 'Tap any student name below to open their complete connected Profile Card.',
        matchedStudents: partialMatches.slice(0, 12),
        highlights: [],
        studentProfiles: [],
        classReport: null,
        disambiguation: partialMatches.slice(0, 12).map((s) => ({
          id: s.id,
          name: s.name,
          className: s.className,
          rollNo: s.rollNo || '—',
        })),
        bullets: [],
      };
    }
  }

  if (has(/\b(hello|hi|hey|salam|assalam|asalam|salam alaikum)\b/)) {
    return {
      mode: 'summary',
      title: `Wa alaikum assalam! (${instDesc} Assistant)`,
      summary: 'I can look up complete Student Profiles, Class Reports, fee balances, attendance, admissions, and exam results offline—or switch to Cloud AI Advisor for study plans, notices, and deep analytics.',
      matchedStudents: [],
      highlights: [
        { label: 'Authorized Students', value: String(visStudents.length) },
        { label: 'Role', value: user ? ROLE_LABELS[user.role] : 'Guest' },
      ],
      studentProfiles: [],
      classReport: null,
      disambiguation: [],
      bullets: [
        'Type a student name (e.g. "Ayesha Khan" or "Roll 1") to view fees, receipts, attendance & marks.',
        'Tap or type any class/course (e.g. "Class 5" or "DIT First Year") for a full Class Report.',
        'Ask in English or Roman Urdu ("aaj kitne hazir hain", "kitni fee baqaya hai").',
      ],
    };
  }

  if (has(/\b(study|parhai|exam preparation|time management|routine|focus|how to|kaise|kesay)\b/)) {
    return {
      mode: 'summary',
      title: `${instDesc} Guide & Study Support`,
      summary: `Offline lookup covers all saved ${instDesc.toLowerCase()} records. Use the Cloud AI Advisor tab above for custom multi-turn study schedules, lesson plans, and parent notice drafting.`,
      matchedStudents: [],
      highlights: [
        { label: 'Authorized Students', value: String(visStudents.length) },
        { label: 'Exams', value: String(visibleExamsForUser(db, user).length) },
      ],
      studentProfiles: [],
      classReport: null,
      disambiguation: [],
      bullets: [
        'Search any student name, roll number, or class chip for instant offline reports.',
        'Switch to Cloud AI Advisor for smart Gemini 4 study tips, Roman Urdu replies, and WhatsApp message drafts.',
      ],
    };
  }

  return {
    mode: 'summary',
    title: `Authorized ${instDesc} Summary`,
    summary: `You can view ${visStudents.length} student(s). Try typing a student name, a class/course (e.g. "Class 5"), "pending fees", "today attendance", or "exam results".`,
    matchedStudents: visStudents.slice(0, 4),
    highlights: [
      { label: 'Authorized Students', value: String(visStudents.length) },
      { label: 'Role', value: user ? ROLE_LABELS[user.role] : 'Guest' },
    ],
    studentProfiles: [],
    classReport: null,
    disambiguation: [],
    bullets: [],
  };
}

export function answerAssistantQuestion(
  db: AcademyDB,
  user: UserAccount | null,
  question: string
): { title: string; summary: string; matchedStudents: Student[]; highlights: { label: string; value: string }[] } {
  const res = queryLocalAssistant(db, user, question);
  return {
    title: res.title,
    summary: res.summary,
    matchedStudents: res.matchedStudents,
    highlights: res.highlights,
  };
}

/**
 * Builds a concise, strictly role-scoped campus records snapshot to ground Cloud Gemini AI.
 * Students receive strictly their own profile; teachers receive strictly their assigned/period classes;
 * Directors & Operators receive institutional rollups + relevant matching profiles.
 */
export function buildAssistantCloudContext(
  db: AcademyDB,
  user: UserAccount | null,
  currentQuery = ''
): string {
  if (!user) return '';
  const academyName = db.securityConfig?.academyName || 'SmartCampus';
  const level = db.securityConfig?.institutionLevel || 'all';
  const visStudents = visibleStudentsForUser(db, user);
  const visIds = new Set(visStudents.map((s) => s.id));
  const visExams = visibleExamsForUser(db, user);
  const visResults = db.results.filter((r) => visIds.has(r.studentId));
  const showFees = canUser(user, 'fees') || user.role === 'student';
  const today = todayISO();

  const lines: string[] = [
    `Institution: ${academyName} (Level: ${level}, Descriptor: ${getInstitutionDescriptor(academyName, level)})`,
    `Active User: ${user.name} (Role: ${ROLE_LABELS[user.role]}) | Date: ${today}`,
    `Authorized Students Count: ${visStudents.length}`,
  ];

  // Aggregate Fee & Attendance summary within role permission
  const todayAtt = db.attendance.filter((a) => a.date === today && visIds.has(a.studentId));
  lines.push(
    `Today's Attendance (${today}): Present=${todayAtt.filter((a) => a.status === 'Present').length}, Absent=${todayAtt.filter((a) => a.status === 'Absent').length}, Leave=${todayAtt.filter((a) => a.status === 'Leave').length}`
  );

  if (showFees) {
    const owing = visStudents
      .map((s) => ({ s, fs: calculateFeeSummary(db, s.id) }))
      .filter((x) => x.fs.due > 0)
      .sort((a, b) => b.fs.due - a.fs.due);
    const totalDue = owing.reduce((n, x) => n + x.fs.due, 0);
    const totalPaid =
      user.role === 'student'
        ? visStudents[0]
          ? calculateFeeSummary(db, visStudents[0].id).paid
          : 0
        : db.fees
            .filter((f) => f.status !== 'Pending' && (visIds.size === 0 || visIds.has(f.studentId)))
            .reduce((n, f) => n + Number(f.amount || 0), 0);
    lines.push(`Fee Summary: Collected=${formatMoney(totalPaid)}, PendingDue=${formatMoney(totalDue)}, OwingCount=${owing.length}`);
    if (owing.length > 0 && user.role !== 'student') {
      lines.push(
        `Top Pending Balances: ${owing
          .slice(0, 10)
          .map((x) => `${x.s.name} (${x.s.className}, Roll ${x.s.rollNo}): Due ${formatMoney(x.fs.due)} / Total ${formatMoney(x.fs.total)}`)
          .join('; ')}`
      );
    }
  } else {
    lines.push('Fee Summary: Restricted for this role (do not disclose financial/fee numbers).');
  }

  // Class distribution summary
  const byClass = new Map<string, number>();
  for (const s of visStudents) {
    byClass.set(s.className, (byClass.get(s.className) || 0) + 1);
  }
  if (byClass.size > 0) {
    lines.push(
      `Classes in Scope: ${Array.from(byClass.entries())
        .map(([c, n]) => `${c} (${n})`)
        .join(', ')}`
    );
  }

  // Detailed local match if the user asked about specific students or classes
  if (currentQuery.trim()) {
    const localHit = queryLocalAssistant(db, user, currentQuery);
    if (localHit.studentProfiles.length > 0) {
      lines.push('Matched Student Details:');
      for (const p of localHit.studentProfiles) {
        const resTxt = p.results
          .slice(0, 5)
          .map((r) => `${r.examName}: ${r.marks}/${r.totalMarks} (${r.pct}, ${r.grade})`)
          .join(' | ');
        lines.push(
          `- ${p.student.name} [ID: ${p.student.id}, Roll: ${p.student.rollNo}, Class: ${p.student.className}, Guardian: ${p.student.guardian}, Phone: ${p.student.phone}, Status: ${p.student.status}] | Attendance: ${p.attendance.pct} (${p.attendance.present}P/${p.attendance.absent}A/${p.attendance.leave}L, Today: ${p.attendance.todayStatus})` +
            (p.feeSummary
              ? ` | Fees: Total ${formatMoney(p.feeSummary.total)}, Paid ${formatMoney(p.feeSummary.paid)}, Due ${formatMoney(p.feeSummary.due)}`
              : '') +
            (resTxt ? ` | Results: ${resTxt}` : '')
        );
      }
    } else if (localHit.classReport) {
      const cr = localHit.classReport;
      lines.push(
        `Matched Class Report (${cr.className}): Total=${cr.totalStudents}, Active=${cr.activeCount}, Boys=${cr.boysCount}, Girls=${cr.girlsCount}, AvgExam=${cr.avgExamPct}, TodayAbsent=[${cr.todayAttendance.absentNames.join(', ') || 'None'}]` +
          (cr.feeTotals
            ? `, Fees: Collected ${formatMoney(cr.feeTotals.paid)}, Remaining ${formatMoney(cr.feeTotals.due)}`
            : '')
      );
      lines.push(
        `Roster (${cr.className}): ${cr.students
          .slice(0, 20)
          .map((s) => `${s.name} (Roll ${s.rollNo}, Att ${s.attendancePct}${s.due !== null ? `, Due ${formatMoney(s.due)}` : ''})`)
          .join('; ')}`
      );
    }
  }

  // Upcoming exams & recent notices in scope
  if (visExams.length > 0) {
    lines.push(
      `Exams (${visExams.length}): ${visExams
        .slice(0, 6)
        .map((e) => `${e.name} [${e.className}, ${e.date}, ${e.status}]`)
        .join('; ')}`
    );
  }
  if (visResults.length > 0 && user.role === 'student') {
    lines.push(
      `My Exam Results: ${visResults
        .map((r) => {
          const ex = db.exams.find((e) => e.id === r.examId);
          return `${ex?.name || r.examId}: ${r.marks}/${r.totalMarks} (${r.grade || ''})`;
        })
        .join('; ')}`
    );
  }

  // Timetable excerpt (next up / teacher / student classes)
  const scopedTT = (db.timetable || []).slice(0, 12);
  if (scopedTT.length > 0) {
    lines.push(
      `Timetable Sample: ${scopedTT
        .map((t) => `${t.day} P${t.period} (${t.className}): ${t.subject} [${t.teacherName}]`)
        .join('; ')}`
    );
  }

  // Compact student list (up to 25) for general analytics questions (never exceeds user's authorized scope)
  if (visStudents.length > 0 && user.role !== 'student') {
    lines.push(
      `Authorized Student Directory (first ${Math.min(25, visStudents.length)}): ${visStudents
        .slice(0, 25)
        .map((s) => {
          const att = db.attendance.filter((a) => a.studentId === s.id);
          const pct = att.length ? `${Math.round((att.filter((a) => a.status === 'Present').length / att.length) * 100)}%` : '—';
          const duePart = showFees ? `, Due ${formatMoney(calculateFeeSummary(db, s.id).due)}` : '';
          return `${s.name} [${s.className}, Roll ${s.rollNo}, Att ${pct}${duePart}]`;
        })
        .join(' | ')}`
    );
  }

  return lines.join('\n');
}

/**
 * Converts cryptic WebSocket/Live API handshake errors (including truncated
 * "Unexpected server response:" strings from Node ws) into clear, actionable guidance.
 */
export function normalizeVoiceSessionError(rawMessage: string): string {
  const clean = String(rawMessage || '').replace(/\s+/g, ' ').trim();
  if (!clean || /^unexpected server response\s*:?\s*$/i.test(clean)) {
    return 'Cloud Live Voice could not connect to Gemini Live (requires internet and a valid GEMINI_API_KEY). Use 100% Free Offline Voice Search below — it works without internet or API fees.';
  }
  const codeMatch = clean.match(/unexpected server response\s*:\s*(\d{3})/i);
  if (codeMatch) {
    const code = Number(codeMatch[1]);
    if (code === 401 || code === 403) {
      return `Cloud Live Voice authorization failed (HTTP ${code}). Verify GEMINI_API_KEY, or use 100% Free Offline Voice Search below.`;
    }
    if (code === 404) {
      return 'Cloud Live Voice endpoint was not found (HTTP 404). Use 100% Free Offline Voice Search below anytime.';
    }
    if (code === 429 || code === 503) {
      return `Cloud Live Voice is temporarily busy (HTTP ${code}). Use 100% Free Offline Voice Search below right now.`;
    }
    return `Cloud Live Voice handshake failed (HTTP ${code}). Use 100% Free Offline Voice Search below — it works 100% free without internet.`;
  }
  if (clean.endsWith(':')) {
    return 'Cloud Live Voice could not reach the Gemini Live service (check internet and GEMINI_API_KEY), or use 100% Free Offline Voice Search below.';
  }
  return clean;
}

/**
 * Generates a concise, privacy-safe spoken summary from an offline AssistantLocalResponse
 * so browser text-to-speech reads results cleanly without leaking hidden role fields.
 */
export function buildOfflineVoiceSpokenSummary(res: AssistantLocalResponse): string {
  if (res.mode === 'student-profile' && res.studentProfiles.length > 0) {
    const p = res.studentProfiles[0];
    const parts = [
      `${p.student.name}, ${p.student.className}${p.student.rollNo ? `, Roll ${p.student.rollNo}` : ''}.`,
      `Attendance ${p.attendance.pct === '—' ? 'not yet marked' : p.attendance.pct}.`,
    ];
    if (p.feeSummary) {
      parts.push(`Remaining fee ${formatMoney(p.feeSummary.due)}.`);
    }
    if (p.results.length > 0) {
      const latest = p.results[0];
      parts.push(`Latest exam ${latest.examName}: ${latest.marks} out of ${latest.totalMarks}.`);
    }
    return parts.join(' ');
  }
  if (res.mode === 'class-report' && res.classReport) {
    const cr = res.classReport;
    const parts = [
      `${cr.className} report. ${cr.totalStudents} students in scope.`,
      `Today attendance: ${cr.todayAttendance.presentCount} present, ${cr.todayAttendance.absentCount} absent.`,
    ];
    if (cr.feeTotals) {
      parts.push(`Remaining class dues ${formatMoney(cr.feeTotals.due)}.`);
    }
    return parts.join(' ');
  }
  return `${res.title}. ${res.summary}`;
}

export const TIMETABLE_SLOT_TYPE_META: Record<
  TimetableSlotType,
  { label: string; defaultTitle: string; cardClass: string; badgeClass: string }
> = {
  class: {
    label: 'Class Lecture',
    defaultTitle: 'Mathematics',
    cardClass: 'border-blue-100 bg-blue-50/70',
    badgeClass: 'bg-blue-100 text-blue-800',
  },
  break: {
    label: 'Break Time / Recess',
    defaultTitle: 'Break Time / Lunch Recess',
    cardClass: 'border-amber-200 bg-amber-50/80',
    badgeClass: 'bg-amber-200 text-amber-900',
  },
  assembly: {
    label: 'Morning Assembly',
    defaultTitle: 'Morning Assembly & Prayer',
    cardClass: 'border-emerald-200 bg-emerald-50/80',
    badgeClass: 'bg-emerald-200 text-emerald-900',
  },
  activity: {
    label: 'Lab / Co-Curricular',
    defaultTitle: 'Computer Lab & Sports',
    cardClass: 'border-purple-200 bg-purple-50/80',
    badgeClass: 'bg-purple-200 text-purple-900',
  },
  other: {
    label: 'Custom / Random Event',
    defaultTitle: 'Study Hall / Open Seminar',
    cardClass: 'border-teal-200 bg-teal-50/80',
    badgeClass: 'bg-teal-200 text-teal-900',
  },
};

export const PERIOD_TIME_WINDOWS: Record<number, { start: string; end: string }> = {
  1: { start: '08:00', end: '08:45' },
  2: { start: '08:45', end: '09:30' },
  3: { start: '09:30', end: '10:15' },
  4: { start: '10:15', end: '10:45' },
  5: { start: '10:45', end: '11:30' },
  6: { start: '11:30', end: '12:15' },
  7: { start: '12:15', end: '13:00' },
  8: { start: '13:00', end: '13:45' },
};

export const DEFAULT_TIMETABLE_PERIODS: TimetablePeriodDef[] = [
  { key: '1', order: 1, label: 'Period 1', start: '08:00', end: '08:45', defaultType: 'class' },
  { key: '2', order: 2, label: 'Period 2', start: '08:45', end: '09:30', defaultType: 'class' },
  { key: '3', order: 3, label: 'Period 3', start: '09:30', end: '10:15', defaultType: 'class' },
  { key: '4', order: 4, label: 'Period 4', start: '10:15', end: '10:45', defaultType: 'class' },
  { key: '5', order: 5, label: 'Period 5', start: '10:45', end: '11:30', defaultType: 'class' },
  { key: '6', order: 6, label: 'Period 6', start: '11:30', end: '12:15', defaultType: 'class' },
  { key: '7', order: 7, label: 'Period 7', start: '12:15', end: '13:00', defaultType: 'class' },
  { key: '8', order: 8, label: 'Period 8', start: '13:00', end: '13:45', defaultType: 'class' },
];

export function getTimetablePeriods(
  db?: Pick<AcademyDB, 'timetablePeriods' | 'timetable'> | null
): TimetablePeriodDef[] {
  const base =
    db?.timetablePeriods && db.timetablePeriods.length > 0
      ? db.timetablePeriods
      : DEFAULT_TIMETABLE_PERIODS;
  const byKey = new Map<string, TimetablePeriodDef>();
  for (const p of base) {
    const key = String(p.key || p.order);
    byKey.set(key, {
      key,
      order: Number(p.order) || 1,
      label: p.label || `Period ${p.order}`,
      start: p.start,
      end: p.end,
      defaultType: p.defaultType,
    });
  }
  for (const entry of db?.timetable || []) {
    const key = String(entry.periodKey || entry.period);
    if (!byKey.has(key)) {
      const orderNum = Number(entry.period) || byKey.size + 1;
      const inferredLabel =
        entry.periodLabel ||
        (entry.entryType === 'break'
          ? 'Break Time'
          : entry.entryType === 'assembly'
          ? 'Assembly'
          : `Period ${orderNum}`);
      byKey.set(key, {
        key,
        order: orderNum,
        label: inferredLabel,
        start: entry.start,
        end: entry.end,
        defaultType: entry.entryType,
      });
    }
  }
  return Array.from(byKey.values()).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

export function resolveTimetablePeriodSelection(
  periods: TimetablePeriodDef[],
  value: string
): TimetablePeriodDef {
  const trimmed = String(value || '').trim();
  const byKey = periods.find(
    (p) =>
      p.key === trimmed ||
      p.label.toLowerCase() === trimmed.toLowerCase() ||
      String(p.order) === trimmed
  );
  if (byKey) return byKey;

  const lower = trimmed.toLowerCase();
  const maxOrder = periods.reduce((m, p) => Math.max(m, Number(p.order) || 0), 0);
  const nextOrder = Math.min(24, maxOrder + 1);
  const slug =
    lower.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || `period_${nextOrder}`;
  const isBreak = /break|recess|lunch|tea|prayer/i.test(trimmed);
  const isAssembly = /assembly|dua|morning/i.test(trimmed);
  return {
    key: slug,
    order: nextOrder,
    label: trimmed || `Period ${nextOrder}`,
    start: isBreak ? '10:30' : '13:45',
    end: isBreak ? '11:00' : '14:30',
    defaultType: isBreak ? 'break' : isAssembly ? 'assembly' : 'class',
  };
}

export const RANDOM_TIMETABLE_SUGGESTIONS: {
  entryType: TimetableSlotType;
  subject: string;
  campusWide: boolean;
  notes: string;
  preferredPeriod?: number;
}[] = [
  { entryType: 'break', subject: 'Break Time / Lunch Recess', campusWide: true, notes: 'Mid-day refreshment & canteen break', preferredPeriod: 4 },
  { entryType: 'break', subject: 'Short Tea & Prayer Break', campusWide: true, notes: '15-minute relaxation interval', preferredPeriod: 3 },
  { entryType: 'assembly', subject: 'Morning Assembly & Announcements', campusWide: true, notes: 'Main courtyard briefing', preferredPeriod: 1 },
  { entryType: 'activity', subject: 'Science & Physics Lab Practical', campusWide: false, notes: 'Lab Block A' },
  { entryType: 'activity', subject: 'Computer & Coding Workshop', campusWide: false, notes: 'IT Lab' },
  { entryType: 'activity', subject: 'Sports, Athletics & PT Period', campusWide: false, notes: 'Campus Ground' },
  { entryType: 'other', subject: 'Library Research & Reading Hour', campusWide: false, notes: 'Silent reading room' },
  { entryType: 'other', subject: 'Debate, Quiz & Mentoring Session', campusWide: false, notes: 'Auditorium / Hall' },
  { entryType: 'other', subject: 'Career Counseling & Study Circle', campusWide: false, notes: 'Faculty advisory session' },
  { entryType: 'class', subject: 'Revision & Problem Solving Clinic', campusWide: false, notes: 'Interactive Q&A session' },
];

const NON_BLOCKING_TEACHERS = new Set([
  '',
  'tba',
  'visiting faculty',
  'campus-wide',
  'no teacher / self-study',
  'break supervisor',
]);

export function findTimetableConflict(
  timetable: TimetableEntry[],
  candidate: Pick<
    TimetableEntry,
    'day' | 'period' | 'periodKey' | 'className' | 'teacherId' | 'teacherName' | 'entryType'
  >,
  excludeId?: string
): { reason: 'class' | 'teacher'; existing: TimetableEntry } | null {
  const candPeriodKey = String(candidate.periodKey || candidate.period);
  const sameSlot = (timetable || []).filter(
    (entry) =>
      entry.id !== excludeId &&
      entry.day === candidate.day &&
      String(entry.periodKey || entry.period) === candPeriodKey
  );
  const candClass = candidate.className.trim().toLowerCase();
  const classClash = sameSlot.find((entry) => {
    const existingClass = entry.className.trim().toLowerCase();
    if (existingClass === candClass) return true;
    if (candClass !== 'all classes' && existingClass === 'all classes') return true;
    return false;
  });
  if (classClash) return { reason: 'class', existing: classClash };

  if (candidate.entryType === 'break' || candidate.entryType === 'assembly') {
    return null;
  }

  const candTeacherId = (candidate.teacherId || '').trim();
  const candTeacherName = (candidate.teacherName || '').trim().toLowerCase();
  if (NON_BLOCKING_TEACHERS.has(candTeacherName) && !candTeacherId) {
    return null;
  }

  const teacherClash = sameSlot.find((entry) => {
    if (entry.entryType === 'break' || entry.entryType === 'assembly') return false;
    const existingTeacherName = (entry.teacherName || '').trim().toLowerCase();
    if (NON_BLOCKING_TEACHERS.has(existingTeacherName) && !entry.teacherId) return false;
    if (candTeacherId && entry.teacherId && entry.teacherId === candTeacherId) return true;
    return Boolean(candTeacherName && existingTeacherName === candTeacherName);
  });
  if (teacherClash) return { reason: 'teacher', existing: teacherClash };
  return null;
}

export function pickRandomTimetableSlot(
  db: Pick<AcademyDB, 'classes' | 'staff' | 'users' | 'timetablePeriods' | 'timetable'>,
  existingTimetable: TimetableEntry[],
  options?: {
    className?: string;
    preferredType?: TimetableSlotType;
    randomSeed?: number;
  }
): Omit<TimetableEntry, 'id'> | null {
  const days: TimetableDay[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const periodDefs = getTimetablePeriods(db);
  const teachers = (db.staff || [])
    .filter((s) => s.role === 'Teacher' && s.status === 'Active')
    .map((s) => ({ id: s.id, name: s.name }));

  const rand = options?.randomSeed !== undefined ? options.randomSeed : Math.random();
  const pool = options?.preferredType
    ? RANDOM_TIMETABLE_SUGGESTIONS.filter((s) => s.entryType === options.preferredType)
    : RANDOM_TIMETABLE_SUGGESTIONS;
  const activePool = pool.length > 0 ? pool : RANDOM_TIMETABLE_SUGGESTIONS;
  const suggestion = activePool[Math.floor(rand * activePool.length) % activePool.length];

  const targetClass =
    suggestion.campusWide && !options?.className
      ? 'All Classes'
      : options?.className && options.className !== 'All Classes'
      ? options.className
      : suggestion.campusWide
      ? 'All Classes'
      : db.classes[Math.floor(rand * Math.max(1, db.classes.length))] || 'Class 5';

  // Build shuffled candidate (day, periodDef) pairs preferring suggestion.preferredPeriod first
  const candidates: { day: TimetableDay; pDef: TimetablePeriodDef }[] = [];
  for (const d of days) {
    for (const pDef of periodDefs) {
      candidates.push({ day: d, pDef });
    }
  }
  const offset = Math.floor(rand * Math.max(1, candidates.length));
  const rotated = [...candidates.slice(offset), ...candidates.slice(0, offset)];
  if (suggestion.preferredPeriod) {
    rotated.sort((a, b) => {
      const aMatch = a.pDef.order === suggestion.preferredPeriod ? 0 : 1;
      const bMatch = b.pDef.order === suggestion.preferredPeriod ? 0 : 1;
      return aMatch - bMatch;
    });
  }

  for (const slot of rotated) {
    const win =
      slot.pDef.start && slot.pDef.end
        ? { start: slot.pDef.start, end: slot.pDef.end }
        : PERIOD_TIME_WINDOWS[slot.pDef.order] || { start: '09:00', end: '09:45' };
    const teacher =
      suggestion.entryType === 'break' || suggestion.entryType === 'assembly'
        ? { id: '', name: 'Campus-Wide' }
        : teachers.length > 0
        ? teachers[(slot.pDef.order + offset) % teachers.length]
        : { id: '', name: 'Visiting Faculty' };

    const draft: Omit<TimetableEntry, 'id'> = {
      day: slot.day,
      period: slot.pDef.order,
      periodKey: slot.pDef.key,
      periodLabel: slot.pDef.label,
      className: targetClass,
      subject: suggestion.subject,
      entryType: suggestion.entryType,
      teacherId: teacher.id || undefined,
      teacherName: teacher.name,
      start: win.start,
      end: win.end,
      notes: suggestion.notes,
    };
    if (!findTimetableConflict(existingTimetable, draft)) {
      return draft;
    }
  }
  return null;
}

export interface LowAttendanceStudent {
  student: Student;
  present: number;
  total: number;
  pct: number;
}

export function getLowAttendanceStudents(
  db: Pick<AcademyDB, 'students' | 'attendance'>,
  thresholdPct = 75,
  minRecords = 3,
  allowedClasses?: string[]
): LowAttendanceStudent[] {
  const out: LowAttendanceStudent[] = [];
  for (const s of db.students) {
    if (s.status === 'Inactive') continue;
    if (allowedClasses && !allowedClasses.includes(s.className)) continue;
    const recs = db.attendance.filter((a) => a.studentId === s.id);
    if (recs.length < minRecords) continue;
    const present = recs.filter((a) => a.status === 'Present').length;
    const pct = Math.round((present / recs.length) * 100);
    if (pct < thresholdPct) {
      out.push({ student: s, present, total: recs.length, pct });
    }
  }
  return out.sort((a, b) => a.pct - b.pct);
}

export interface BellAlert {
  id: string;
  title: string;
  desc: string;
  target: SectionId;
  severity: 'warn' | 'info';
}

export function getBellAlerts(db: AcademyDB, user: UserAccount | null, today = todayISO()): BellAlert[] {
  if (!user) return [];
  const alerts: BellAlert[] = [];
  const visStudents = visibleStudentsForUser(db, user);
  const visIds = new Set(visStudents.map((s) => s.id));
  const showFees = canUser(user, 'fees');

  if (showFees) {
    const owing = visStudents.filter((s) => calculateFeeSummary(db, s.id).due > 0);
    const totalDue = owing.reduce((sum, s) => sum + calculateFeeSummary(db, s.id).due, 0);
    if (owing.length > 0) {
      alerts.push({
        id: 'pending-fees',
        title: `${owing.length} student(s) have pending fees`,
        desc: `Total remaining balance: ${formatMoney(totalDue)}`,
        target: 'fees',
        severity: 'warn',
      });
    }
  }

  if (
    user.role === 'admin' ||
    user.role === 'director' ||
    user.role === 'operator' ||
    user.role === 'teacher' ||
    user.role === 'receptionist'
  ) {
    const todayAbsences = db.attendance.filter(
      (a) => a.date === today && a.status === 'Absent' && visIds.has(a.studentId)
    );
    if (todayAbsences.length > 0) {
      alerts.push({
        id: 'today-absences',
        title: `${todayAbsences.length} absent student(s) today`,
        desc: 'Review daily attendance log or message parents',
        target: 'attendance',
        severity: 'warn',
      });
    }

    const lowAtt = getLowAttendanceStudents(
      db,
      75,
      3,
      user.role === 'teacher' ? user.classes || [] : undefined
    );
    if (lowAtt.length > 0) {
      alerts.push({
        id: 'low-attendance',
        title: `${lowAtt.length} student(s) below 75% attendance`,
        desc: `Lowest: ${lowAtt[0].student.name} (${lowAtt[0].pct}%)`,
        target: user.role === 'teacher' ? 'staffPortal' : 'attendance',
        severity: 'warn',
      });
    }

    const upcomingExams = visibleExamsForUser(db, user).filter((e) => e.status === 'Scheduled' && e.date >= today);
    if (upcomingExams.length > 0) {
      alerts.push({
        id: 'upcoming-exams',
        title: `${upcomingExams.length} upcoming exam(s) scheduled`,
        desc: `Next: ${upcomingExams[0].name} (${upcomingExams[0].className}) on ${formatDateLabel(upcomingExams[0].date)}`,
        target: 'exams',
        severity: 'info',
      });
    }
  }

  if (user.role === 'admin' || user.role === 'director' || user.role === 'operator' || user.role === 'accountant') {
    const remindDays = Number(db.autoSettings?.remindDays || 0);
    const lastBackupAt = Number(db.autoSettings?.lastBackupAt || 0);
    if (remindDays > 0 && (!lastBackupAt || Date.now() - lastBackupAt > remindDays * 86400000)) {
      alerts.push({
        id: 'backup-reminder',
        title: 'Backup reminder due',
        desc: lastBackupAt ? `Last backup was over ${remindDays} day(s) ago` : 'No manual backup saved yet',
        target: user.role === 'admin' || user.role === 'director' ? 'dataSettings' : 'dashboard',
        severity: 'warn',
      });
    }
  }

  if (user.role === 'class4') {
    const pendingTasks = (db.staffTasks || []).filter(
      (t) => t.assignedToId === user.id && t.status !== 'Completed'
    );
    if (pendingTasks.length > 0) {
      alerts.push({
        id: 'pending-tasks',
        title: `${pendingTasks.length} duty task(s) open`,
        desc: pendingTasks[0].title,
        target: 'staffPortal',
        severity: 'warn',
      });
    }
  }

  if (user.role === 'bodyguard') {
    const activeVisitors = (db.gateLogs || []).filter((g) => g.status === 'Inside');
    if (activeVisitors.length > 0) {
      alerts.push({
        id: 'visitors-inside',
        title: `${activeVisitors.length} visitor(s) currently inside campus`,
        desc: activeVisitors.map((v) => v.visitorName).slice(0, 2).join(', '),
        target: 'staffPortal',
        severity: 'warn',
      });
    }
  }

  const recentNotices = (db.notices || []).filter((n) => {
    if (n.target === 'all') return true;
    if (n.target === user.role) return true;
    if (n.target === 'staff' && ['teacher', 'operator', 'accountant', 'receptionist', 'class4', 'bodyguard'].includes(user.role)) return true;
    if (user.role === 'student') {
      const me = db.students.find((s) => s.id === user.studentId);
      return Boolean(me && n.target === me.className);
    }
    return false;
  });
  if (recentNotices.length > 0 && canAccessSection(user, 'notices')) {
    alerts.push({
      id: 'recent-notices',
      title: `${recentNotices.length} notice(s) on board`,
      desc: recentNotices[0].title,
      target: 'notices',
      severity: 'info',
    });
  }

  return alerts;
}

export function generateDirectorRecoveryKey(): string {
  const chunk = () => createSalt(2).toUpperCase();
  return `BFA-${chunk()}-${chunk()}-${chunk()}`;
}

export function attachRecoveryKeyToConfig(config: SecurityConfig, recoveryKey: string): SecurityConfig {
  const norm = recoveryKey.trim().toUpperCase();
  const recoveryKeySalt = createSalt(12);
  const recoveryKeyHash = hashPassword(norm, recoveryKeySalt, 600);
  return {
    ...config,
    recoveryKeySalt,
    recoveryKeyHash,
  };
}

export function verifyDirectorRecoveryKey(config: SecurityConfig | undefined, recoveryKey: string): boolean {
  if (!config?.recoveryKeyHash || !config?.recoveryKeySalt) return false;
  const norm = recoveryKey.trim().toUpperCase();
  if (!norm) return false;
  return verifyPassword(norm, config.recoveryKeySalt, config.recoveryKeyHash, 600);
}

export function normalizePhoneDigits(phone: string, cc = '92'): string {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  const cleanCc = String(cc || '92').replace(/\D/g, '') || '92';
  if (d.startsWith('0')) d = cleanCc + d.slice(1);
  else if (d.length === 10 && !d.startsWith(cleanCc)) d = cleanCc + d;
  return d;
}

export function createSeedDB(
  now = new Date(),
  opts?: {
    directorRegistered?: boolean;
    emptyRecords?: boolean;
    academyName?: string;
    institutionLevel?: InstitutionLevel;
  }
): AcademyDB {
  const t = todayISO(now);
  const y = now.getFullYear();
  const nov1 = `${y}-11-01`;
  const classes = opts?.institutionLevel
    ? getDefaultClassesForInstitutionLevel(opts.institutionLevel)
    : defaultClassList();
  const feeCols = defaultFeeColumns();
  const feeStructures = classes.map((name) => buildDefaultFeeRowForClass(name));

  const seedYear = academicYear(now);
  const students: Student[] = [
    {
      id: 'STU-1001',
      rollNo: '1',
      name: 'Ayesha Khan',
      guardian: 'Tariq Khan',
      className: 'Class 5',
      phone: '0300-1234567',
      dob: '2015-04-12',
      date: nov1,
      academicYear: seedYear,
      gender: 'Female',
      status: 'Active',
      address: 'House 14, Model Town',
    },
    {
      id: 'STU-1002',
      rollNo: '1',
      name: 'Hamza Ahmed',
      guardian: 'Saeed Ahmed',
      className: 'Class 8',
      phone: '0321-7654321',
      dob: '2012-08-19',
      date: nov1,
      academicYear: seedYear,
      gender: 'Male',
      status: 'Active',
      address: 'Street 7, Gulberg',
    },
    {
      id: 'STU-1003',
      rollNo: '1',
      name: 'Zainab Fatima',
      guardian: 'Imran Ali',
      className: 'Class 10',
      phone: '0333-9876543',
      dob: '2010-02-25',
      date: t,
      academicYear: seedYear,
      gender: 'Female',
      status: 'Active',
      address: 'Block C, Satellite Town',
    },
    {
      id: 'STU-1004',
      rollNo: '1',
      name: 'Bilal Raza',
      guardian: 'Razaullah Khan',
      className: 'DIT First Year',
      phone: '0345-5551234',
      dob: '2007-11-05',
      date: t,
      academicYear: seedYear,
      gender: 'Male',
      status: 'Active',
      address: 'Main Boulevard, Phase 2',
    },
  ];

  const admissions = [
    { id: 'ADM-2001', studentId: 'STU-1001', date: nov1, className: 'Class 5', year: academicYear(now), fee: 1000, totalFee: 18000, status: 'Enrolled' as const, auto: true },
    { id: 'ADM-2002', studentId: 'STU-1002', date: nov1, className: 'Class 8', year: academicYear(now), fee: 1500, totalFee: 24000, status: 'Enrolled' as const, auto: true },
    { id: 'ADM-2003', studentId: 'STU-1003', date: t, className: 'Class 10', year: academicYear(now), fee: 1500, totalFee: 30000, status: 'Enrolled' as const, auto: true },
    { id: 'ADM-2004', studentId: 'STU-1004', date: t, className: 'DIT First Year', year: academicYear(now), fee: 2000, totalFee: 40000, status: 'Enrolled' as const, auto: true },
  ];

  const attendance = [
    { id: 'ATT-3001', studentId: 'STU-1001', className: 'Class 5', date: nov1, status: 'Present' as const },
    { id: 'ATT-3002', studentId: 'STU-1002', className: 'Class 8', date: nov1, status: 'Absent' as const },
    { id: 'ATT-3003', studentId: 'STU-1001', className: 'Class 5', date: t, status: 'Present' as const },
    { id: 'ATT-3004', studentId: 'STU-1002', className: 'Class 8', date: t, status: 'Present' as const },
    { id: 'ATT-3005', studentId: 'STU-1003', className: 'Class 10', date: t, status: 'Leave' as const },
    { id: 'ATT-3006', studentId: 'STU-1004', className: 'DIT First Year', date: t, status: 'Present' as const },
  ];

  const exams: Exam[] = [
    {
      id: 'EXM-4001',
      name: 'Midterm Assessment',
      className: 'Class 5',
      subject: 'Mathematics, English',
      subjects: [
        { subject: 'Mathematics', marks: 100 },
        { subject: 'English', marks: 100 },
      ],
      date: nov1,
      totalMarks: 200,
      status: 'Completed',
    },
    {
      id: 'EXM-4002',
      name: 'Monthly Unit Test',
      className: 'Class 8',
      subject: 'Science, Computer',
      subjects: [
        { subject: 'Science', marks: 50 },
        { subject: 'Computer', marks: 50 },
      ],
      date: t,
      totalMarks: 100,
      status: 'Completed',
    },
  ];

  const results = [
    {
      id: 'RES-5001',
      studentId: 'STU-1001',
      examId: 'EXM-4001',
      subjectMarks: [
        { subject: 'Mathematics', maxMarks: 100, marks: 92 },
        { subject: 'English', maxMarks: 100, marks: 88 },
      ],
      marks: 180,
      totalMarks: 200,
      grade: 'A+',
      date: nov1,
    },
    {
      id: 'RES-5002',
      studentId: 'STU-1002',
      examId: 'EXM-4002',
      subjectMarks: [
        { subject: 'Science', maxMarks: 50, marks: 41 },
        { subject: 'Computer', maxMarks: 50, marks: 44 },
      ],
      marks: 85,
      totalMarks: 100,
      grade: 'A',
      date: t,
    },
  ];

  const fees = [
    {
      id: 'FEE-6001',
      receiptNo: 'RCP-0001',
      studentId: 'STU-1001',
      type: 'Monthly Tuition',
      amount: 10500,
      date: nov1,
      method: 'Cash',
      status: 'Paid' as const,
      notes: 'Term 1 installment',
    },
    {
      id: 'FEE-6002',
      receiptNo: 'RCP-0002',
      studentId: 'STU-1002',
      type: 'Admission Fee',
      amount: 12000,
      date: t,
      method: 'Bank Transfer',
      status: 'Paid' as const,
      notes: 'Admission + November fee',
    },
    {
      id: 'FEE-6003',
      receiptNo: 'RCP-0003',
      studentId: 'STU-1003',
      type: 'Monthly Tuition',
      amount: 15000,
      date: t,
      method: 'Mobile Wallet',
      status: 'Paid' as const,
      notes: 'Half annual tuition',
    },
  ];

  const targetLevel = opts?.institutionLevel || 'all';
  const filteredSeedStudents =
    targetLevel === 'all' ? students : students.filter((s) => isClassInInstitutionLevel(s.className, targetLevel));
  const seedStudentIds = new Set(filteredSeedStudents.map((s) => s.id));
  const filteredSeedAdmissions =
    targetLevel === 'all'
      ? admissions
      : admissions.filter((a) => seedStudentIds.has(a.studentId) || isClassInInstitutionLevel(a.className, targetLevel));
  const filteredSeedAttendance =
    targetLevel === 'all'
      ? attendance
      : attendance.filter((a) => seedStudentIds.has(a.studentId) || isClassInInstitutionLevel(a.className, targetLevel));
  const filteredSeedExams =
    targetLevel === 'all' ? exams : exams.filter((e) => isClassInInstitutionLevel(e.className, targetLevel));
  const seedExamIds = new Set(filteredSeedExams.map((e) => e.id));
  const filteredSeedResults =
    targetLevel === 'all'
      ? results
      : results.filter((r) => seedStudentIds.has(r.studentId) || seedExamIds.has(r.examId));
  const filteredSeedFees =
    targetLevel === 'all' ? fees : fees.filter((f) => seedStudentIds.has(f.studentId));
  const teacherSeedClasses =
    targetLevel === 'all'
      ? ['Class 5', 'Class 8']
      : ['Class 5', 'Class 8'].filter((c) => isClassInInstitutionLevel(c, targetLevel));

  const vaultSalt = createSalt(16);
  const directorRegistered = opts?.directorRegistered ?? false;
  const seedVaultKey = directorRegistered ? deriveVaultKey('director123', vaultSalt) : null;

  const users: UserAccount[] = [
    ...(directorRegistered
      ? [
          createUserRecord({
            id: 'USR-DIR-1',
            username: 'director',
            password: 'director123',
            role: 'director',
            name: 'Academy Director',
            phone: '0300-0000001',
          }),
        ]
      : []),
    createUserRecord({
      id: 'USR-OP-1',
      username: 'operator',
      password: 'operator123',
      role: 'operator',
      name: 'Data Entry Operator',
      phone: '0300-0000002',
      directorVaultKey: seedVaultKey,
    }),
    createUserRecord({
      id: 'USR-TCH-1',
      username: 'teacher1',
      password: 'teacher123',
      role: 'teacher',
      name: 'Prof. Usman Ali',
      phone: '0301-1122334',
      classes: teacherSeedClasses.length > 0 ? teacherSeedClasses : classes.slice(0, 2),
      periods: 'Mathematics (9:00 AM), Science (10:30 AM)',
      directorVaultKey: seedVaultKey,
    }),
    createUserRecord({
      id: 'USR-STU-1',
      username: 'ayesha',
      password: 'student123',
      role: 'student',
      name: 'Ayesha Khan',
      phone: '0300-1234567',
      studentId: 'STU-1001',
      directorVaultKey: seedVaultKey,
    }),
    createUserRecord({
      id: 'USR-C4-1',
      username: 'staff1',
      password: 'staff123',
      role: 'class4',
      name: 'Rashid Mehmood',
      phone: '0312-4455667',
      designation: 'Ground Floor & Science Lab Block',
      shift: 'Morning 7:30 AM - 3:00 PM',
      directorVaultKey: seedVaultKey,
    }),
    createUserRecord({
      id: 'USR-BG-1',
      username: 'guard1',
      password: 'guard123',
      role: 'bodyguard',
      name: 'Imtiaz Hussain',
      phone: '0331-8899001',
      designation: 'Main Entrance Gate #1',
      shift: 'Day Shift 7:00 AM - 7:00 PM',
      directorVaultKey: seedVaultKey,
    }),
  ];

  const notices = [
    {
      id: 'NTC-7001',
      title: 'Winter Timing & Gate Security Protocol',
      target: 'all' as const,
      message: 'Morning assembly starts at 8:00 AM sharp. All visitors must register at Main Gate #1.',
      date: t,
      author: 'Academy Director',
    },
    {
      id: 'NTC-7002',
      title: 'Midterm Result Verification',
      target: 'teacher' as const,
      message: 'Teachers are requested to finalize subject marks for assigned classes by Friday.',
      date: t,
      author: 'Academy Director',
    },
  ];

  const staffTasks = [
    {
      id: 'TSK-8001',
      assignedToId: 'USR-C4-1',
      title: 'Sanitize & prepare Class 5 and Class 8 rooms before assembly',
      area: 'Ground Floor Wing',
      dueDate: t,
      status: 'In Progress' as const,
    },
    {
      id: 'TSK-8002',
      assignedToId: 'USR-C4-1',
      title: 'Deliver exam papers from Admin Office to Staff Room',
      area: 'Admin Block',
      dueDate: t,
      status: 'Pending' as const,
    },
  ];

  const gateLogs = [
    {
      id: 'GATE-9001',
      guardId: 'USR-BG-1',
      guardName: 'Imtiaz Hussain',
      visitorName: 'Tariq Khan (Parent)',
      phone: '0300-1234567',
      purpose: 'Fee submission & progress inquiry',
      gate: 'Main Gate #1',
      date: t,
      timeIn: '09:15 AM',
      timeOut: '09:42 AM',
      status: 'Checked Out' as const,
    },
  ];

  const initialInc = calculateSalaryIncrement(45000, 10);
  const salaryRecords: TeacherSalaryRecord[] = [
    {
      id: 'SAL-1001',
      userId: 'USR-TCH-1',
      staffName: 'Prof. Usman Ali',
      roleLabel: 'Teacher',
      baseSalary: initialInc.baseSalary,
      incrementPct: initialInc.incrementPct,
      incrementAmount: initialInc.incrementAmount,
      newSalary: initialInc.newSalary,
      effectiveDate: t,
      notes: 'Annual 10% performance increment',
    },
  ];

  const staff: StaffMember[] = [
    {
      id: 'STF-1001',
      name: 'Prof. Usman Ali',
      role: 'Teacher',
      phone: '0301-1122334',
      cnic: '15602-4411223-1',
      joinDate: nov1,
      shift: 'Morning',
      duty: 'Class 5 & Class 8 Coordinator',
      subjects: 'Mathematics, Science',
      salary: 45000,
      status: 'Active',
      address: 'College Road, Mingora',
    },
    {
      id: 'STF-1002',
      name: 'Rashid Mehmood',
      role: 'Class IV',
      phone: '0312-4455667',
      cnic: '15602-7722119-3',
      joinDate: nov1,
      shift: 'Morning',
      duty: 'Ground Floor & Science Lab Block',
      subjects: '',
      salary: 26000,
      status: 'Active',
      address: 'Green Chowk, Mingora',
    },
    {
      id: 'STF-1003',
      name: 'Imtiaz Hussain',
      role: 'Security Guard',
      phone: '0331-8899001',
      cnic: '15602-9988112-5',
      joinDate: nov1,
      shift: 'Full day',
      duty: 'Main Entrance Gate #1',
      subjects: '',
      salary: 30000,
      status: 'Active',
      address: 'Saidu Sharif Road',
    },
  ];

  const staffAttendance: StaffAttendanceRecord[] = [
    { id: 'SAT-1001', staffId: 'STF-1001', date: t, status: 'Present' },
    { id: 'SAT-1002', staffId: 'STF-1002', date: t, status: 'Present' },
    { id: 'SAT-1003', staffId: 'STF-1003', date: t, status: 'Present' },
  ];

  const timetable: TimetableEntry[] = [
    {
      id: 'TT-1001',
      day: 'Monday',
      period: 1,
      className: 'Class 5',
      subject: 'Mathematics',
      teacherId: 'STF-1001',
      teacherName: 'Prof. Usman Ali',
      start: '08:15',
      end: '09:00',
    },
    {
      id: 'TT-1002',
      day: 'Monday',
      period: 2,
      className: 'Class 8',
      subject: 'Science',
      teacherId: 'STF-1001',
      teacherName: 'Prof. Usman Ali',
      start: '09:00',
      end: '09:45',
    },
    {
      id: 'TT-1003',
      day: 'Tuesday',
      period: 1,
      className: 'Class 5',
      subject: 'English',
      teacherId: 'STF-1001',
      teacherName: 'Prof. Usman Ali',
      start: '08:15',
      end: '09:00',
    },
    {
      id: 'TT-1004',
      day: 'Wednesday',
      period: 3,
      className: 'Class 10',
      subject: 'Mathematics',
      teacherId: 'STF-1001',
      teacherName: 'Prof. Usman Ali',
      start: '09:45',
      end: '10:30',
    },
  ];

  const filteredSeedTimetable =
    targetLevel === 'all' ? timetable : timetable.filter((tt) => isClassInInstitutionLevel(tt.className, targetLevel));

  const empty = Boolean(opts?.emptyRecords);

  return {
    students: empty ? [] : filteredSeedStudents,
    admissions: empty ? [] : filteredSeedAdmissions,
    attendance: empty ? [] : filteredSeedAttendance,
    exams: empty ? [] : filteredSeedExams,
    results: empty ? [] : filteredSeedResults,
    fees: empty ? [] : filteredSeedFees,
    expenses: [],
    guardians: [],
    subjects: [],
    staff: empty ? [] : staff,
    staffAttendance: empty ? [] : staffAttendance,
    timetable: empty ? [] : filteredSeedTimetable,
    classes,
    feeStructureColumns: feeCols,
    feeStructures,
    feeTypes: defaultFeeTypes(),
    users: empty ? [] : users,
    notices: empty ? [] : notices,
    staffTasks: empty ? [] : staffTasks,
    gateLogs: empty ? [] : gateLogs,
    restorePoints: [],
    autoSettings: {
      admit: true,
      sync: true,
      cc: '92',
      lang: 'rur',
      remindDays: 3,
      autoSnapHours: 6,
      autoExcelSync: true,
    },
    securityConfig: {
      directorRegistered,
      academyName: opts?.academyName?.trim() || 'SmartCampus',
      institutionLevel: opts?.institutionLevel || 'all',
      vaultSalt,
      autoLockMinutes: 15,
      maxFailedAttempts: 5,
      opEdit: false,
      directorDesktopOnly: false,
      hiddenSections: ['paidSuite', 'campus3d', 'campusMap'],
      displayDefaultsV2Applied: true,
    },
    securityLogs: [],
    biometricProfiles: [],
    biometricLogs: [],
    salaryRecords: empty ? [] : salaryRecords,
    dmcConfig: defaultDmcConfig(),
    feeCardConfig: defaultFeeCardConfig(opts?.academyName?.trim() || 'SmartCampus'),
    savedDocTemplates: [],
    acceptedUpdateIds: [],
    acceptedUpdateHistory: [],
    editionConfig: {
      mode: 'free',
      autoHidePaidInFree: true,
      apiCredentials: {
        licenseKey: '',
        paymentGatewayKey: '',
        paymentProvider: '',
        smsGatewayApiKey: '',
        whatsappCloudToken: '',
        customApiEndpoint: '',
      },
    },
    promotionHistory: [],
    homeworkAssignments: [],
    libraryBooks: [],
    libraryIssues: [],
    behaviorNotes: [],
    academicEvents: [],
    issuedCertificates: [],
    transportRoutes: [],
    hostelRooms: [],
    onlinePaymentLinks: [],
    timetablePeriods: DEFAULT_TIMETABLE_PERIODS.map((p) => ({ ...p })),
    customFieldSchemas: {},
    customListOptions: {},
  };
}
