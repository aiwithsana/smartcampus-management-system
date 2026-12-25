import type {
  AcademicEvent,
  AcademyDB,
  Admission,
  BehaviorNote,
  EditionConfig,
  HomeworkAssignment,
  HostelRoom,
  InstitutionLevel,
  IssuedCertificate,
  LibraryBook,
  LibraryIssue,
  OnlinePaymentLink,
  PaidApiCredentials,
  PromotionHistoryEntry,
  SectionId,
  Student,
  SyllabusUnit,
  TransportRoute,
} from '../types/academy.ts';
import {
  academicYear,
  buildDefaultFeeRowForClass,
  calculateFeeSummary,
  calculateStructTotal,
  gradeFromPct,
  isClassInInstitutionLevel,
  todayISO,
  uid,
} from './academyLogic.ts';

export const PAID_SECTION_IDS: SectionId[] = ['paidSuite'];

export type PromotionFilterMode =
  | 'all'
  | 'due_annual'
  | 'failed_exam'
  | 'low_attendance'
  | 'fee_dues'
  | 'manual_hold'
  | 'passed_ready';

export type HoldReason = 'none' | 'failed_exam' | 'low_attendance' | 'fee_dues' | 'manual_hold';

export interface PromotionCandidate {
  student: Student;
  currentClass: string;
  nextClass: string;
  daysEnrolled: number;
  dueForAnnualPromotion: boolean;
  avgExamPct: number | null;
  latestGrade: string | null;
  failedExam: boolean;
  attendancePct: number | null;
  lowAttendance: boolean;
  feeDue: number;
  holdReason: HoldReason;
  holdReasonLabel: string;
  recommendedAction: 'promote' | 'hold';
}

const ORDERED_SCHOOL_CHAIN = [
  'Play Group',
  'Play Group / Pre-K',
  'Montessori',
  'Nursery',
  'Prep',
  'KG / Prep',
  'Class 1',
  'Class 2',
  'Class 3',
  'Class 4',
  'Class 5',
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
  'Class 11',
  'Class 12',
];

const EXPLICIT_NEXT_MAP: Record<string, string> = {
  'play group': 'Nursery',
  'play group / pre-k': 'Nursery',
  montessori: 'Nursery',
  nursery: 'KG / Prep',
  prep: 'Class 1',
  'kg / prep': 'Class 1',
  kg: 'Class 1',
  'class 1': 'Class 2',
  'class 2': 'Class 3',
  'class 3': 'Class 4',
  'class 4': 'Class 5',
  'class 5': 'Class 6',
  'class 6': 'Class 7',
  'class 7': 'Class 8',
  'class 8': 'Class 9',
  'class 9': 'Class 10',
  'class 9 (matric / o-level i)': 'Class 10 (Matric / O-Level II)',
  'class 10': 'Class 11',
  'class 10 (matric / o-level ii)': 'Class 11 (FSc / FA / ICS / ICom)',
  'class 11': 'Class 12',
  'class 11 (fsc / fa / ics)': 'Class 12 (FSc / FA / ICS)',
  'class 11 (fsc / fa / ics / icom)': 'Class 12 (FSc / FA / ICS / ICom)',
  'class 12': 'Graduated / Alumni',
  'class 12 (fsc / fa / ics)': 'Graduated / Alumni',
  'class 12 (fsc / fa / ics / icom)': 'Graduated / Alumni',
  'dit first semester': 'DIT Second Semester',
  'dit second semester': 'Graduated / Alumni',
  'dit first year': 'DIT Second Year',
  'dit second year': 'Graduated / Alumni',
};

export function getNextClassForPromotion(
  currentClass: string,
  availableClasses: string[] = [],
  scope: InstitutionLevel = 'all'
): string {
  const clean = String(currentClass || '').trim();
  if (!clean) return 'Class 1';
  if (/graduated|alumni/i.test(clean)) return 'Graduated / Alumni';

  const sanitizeTarget = (candidate: string): string => {
    if (candidate === 'Graduated / Alumni') return candidate;
    if (scope !== 'all' && !isClassInInstitutionLevel(candidate, scope)) {
      return 'Graduated / Alumni';
    }
    return candidate;
  };

  const lower = clean.toLowerCase();
  if (lower === 'class 10 (matric / o-level ii)' && scope === 'school') {
    const school11 = availableClasses.find((c) => /^class\s*11$/i.test(c.trim()));
    return school11 || 'Class 11';
  }
  if (EXPLICIT_NEXT_MAP[lower]) {
    const mapped = sanitizeTarget(EXPLICIT_NEXT_MAP[lower]);
    const existingMatch = availableClasses.find((c) => c.toLowerCase() === mapped.toLowerCase());
    if (existingMatch) return sanitizeTarget(existingMatch);
    return mapped;
  }

  // Generic Grade / Class N -> N + 1 (up to 12)
  const classMatch = clean.match(/^(Class|Grade|Std)\s+(\d+)(\b.*)?$/i);
  if (classMatch) {
    const prefix = classMatch[1];
    const num = Number(classMatch[2]);
    const suffix = classMatch[3] || '';
    if (num >= 12) return 'Graduated / Alumni';
    return sanitizeTarget(`${prefix} ${num + 1}${suffix}`);
  }

  // Semester N -> Semester N+1 (up to 8)
  const semMatch = clean.match(/^(.*?)(Semester)\s*(\d+)(.*)$/i);
  if (semMatch) {
    const num = Number(semMatch[3]);
    if (num >= 8) return 'Graduated / Alumni';
    return sanitizeTarget(`${semMatch[1]}${semMatch[2]} ${num + 1}${semMatch[4]}`.trim());
  }

  // Year N -> Year N+1 (up to 4)
  const yearMatch = clean.match(/^(.*?)(Year)\s*(\d+)(.*)$/i);
  if (yearMatch) {
    const num = Number(yearMatch[3]);
    if (num >= 4) return 'Graduated / Alumni';
    return sanitizeTarget(`${yearMatch[1]}${yearMatch[2]} ${num + 1}${yearMatch[4]}`.trim());
  }

  // Try ordered school list lookup, then school's custom class list
  const chainIdx = ORDERED_SCHOOL_CHAIN.findIndex((c) => c.toLowerCase() === lower);
  if (chainIdx >= 0 && chainIdx < ORDERED_SCHOOL_CHAIN.length - 1) {
    return sanitizeTarget(ORDERED_SCHOOL_CHAIN[chainIdx + 1]);
  }
  const idxInClasses = availableClasses.findIndex((c) => c.toLowerCase() === lower);
  if (idxInClasses >= 0 && idxInClasses < availableClasses.length - 1) {
    return sanitizeTarget(availableClasses[idxInClasses + 1]);
  }
  return 'Graduated / Alumni';
}

export function daysSinceDate(dateStr: string | undefined, now = new Date()): number {
  if (!dateStr) return 0;
  const parsed = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return 0;
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diff = todayUtc - parsed.getTime();
  return Math.max(0, Math.floor(diff / (24 * 60 * 60 * 1000)));
}

export function evaluateStudentPromotionStatus(
  db: Pick<AcademyDB, 'students' | 'admissions' | 'attendance' | 'results' | 'fees' | 'classes'>,
  student: Student,
  options?: {
    now?: Date;
    passThresholdPct?: number;
    minAttendancePct?: number;
    annualDays?: number;
    institutionScope?: InstitutionLevel;
  }
): PromotionCandidate {
  const now = options?.now || new Date();
  const passThreshold = options?.passThresholdPct ?? 40;
  const minAttPct = options?.minAttendancePct ?? 75;
  const annualDays = options?.annualDays ?? 365;
  const scope = options?.institutionScope || 'all';

  const refDate = student.lastPromotedAt || student.date;
  const daysEnrolled = daysSinceDate(refDate, now);
  const dueForAnnualPromotion =
    student.status === 'Active' &&
    !/graduated|alumni/i.test(student.className || '') &&
    daysEnrolled >= annualDays &&
    student.academicYear !== academicYear(now);

  const studentResults = (db.results || []).filter((r) => r.studentId === student.id);
  let avgExamPct: number | null = null;
  let latestGrade: string | null = null;
  let failedExam = false;
  if (studentResults.length > 0) {
    const got = studentResults.reduce((n, r) => n + Number(r.marks || 0), 0);
    const max = studentResults.reduce((n, r) => n + Number(r.totalMarks || 0), 0);
    avgExamPct = max > 0 ? Number(((got / max) * 100).toFixed(1)) : 0;
    const latest = studentResults[studentResults.length - 1];
    const latestPct = latest.totalMarks > 0 ? (latest.marks / latest.totalMarks) * 100 : 0;
    latestGrade = latest.grade || gradeFromPct(latestPct);
    failedExam =
      studentResults.some((r) => {
        const pct = r.totalMarks > 0 ? (r.marks / r.totalMarks) * 100 : 0;
        const g = (r.grade || gradeFromPct(pct)).toUpperCase();
        return g === 'F' || pct < passThreshold;
      }) || avgExamPct < passThreshold;
  }

  const stuAtt = (db.attendance || []).filter((a) => a.studentId === student.id);
  const attendancePct =
    stuAtt.length > 0
      ? Math.round((stuAtt.filter((a) => a.status === 'Present').length / stuAtt.length) * 100)
      : null;
  const lowAttendance = attendancePct !== null && stuAtt.length >= 2 && attendancePct < minAttPct;

  const feeDue = calculateFeeSummary(db, student.id).due;

  let holdReason: HoldReason = 'none';
  let holdReasonLabel = 'Eligible · Clear';
  if (student.promotionHold?.held && student.promotionHold.reason) {
    holdReason = student.promotionHold.reason;
  } else if (failedExam) {
    holdReason = 'failed_exam';
  } else if (lowAttendance) {
    holdReason = 'low_attendance';
  } else if (feeDue > 0 && student.promotionHold?.reason === 'fee_dues') {
    holdReason = 'fee_dues';
  }

  if (holdReason === 'failed_exam') {
    holdReasonLabel = student.promotionHold?.note || `Failed Exam (${avgExamPct ?? 0}% · Grade ${latestGrade || 'F'})`;
  } else if (holdReason === 'low_attendance') {
    holdReasonLabel = student.promotionHold?.note || `Low Attendance (${attendancePct ?? 0}%)`;
  } else if (holdReason === 'fee_dues') {
    holdReasonLabel = student.promotionHold?.note || `Pending Fee Dues`;
  } else if (holdReason === 'manual_hold') {
    holdReasonLabel = student.promotionHold?.note || 'Manual Hold / Other Reason';
  }

  const nextClass = getNextClassForPromotion(student.className, db.classes, scope);
  const recommendedAction: 'promote' | 'hold' =
    holdReason === 'failed_exam' || holdReason === 'manual_hold' ? 'hold' : 'promote';

  return {
    student,
    currentClass: student.className,
    nextClass,
    daysEnrolled,
    dueForAnnualPromotion,
    avgExamPct,
    latestGrade,
    failedExam,
    attendancePct,
    lowAttendance,
    feeDue,
    holdReason,
    holdReasonLabel,
    recommendedAction,
  };
}

export function filterPromotionCandidates(
  candidates: PromotionCandidate[],
  filterMode: PromotionFilterMode,
  classFilter = '',
  searchQuery = ''
): PromotionCandidate[] {
  const q = searchQuery.trim().toLowerCase();
  return candidates.filter((c) => {
    if (classFilter && c.currentClass !== classFilter) return false;
    if (q) {
      const hay = `${c.student.name} ${c.student.rollNo} ${c.student.id} ${c.currentClass} ${c.holdReasonLabel}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filterMode === 'due_annual') return c.dueForAnnualPromotion;
    if (filterMode === 'failed_exam') return c.failedExam || c.holdReason === 'failed_exam';
    if (filterMode === 'low_attendance') return c.lowAttendance || c.holdReason === 'low_attendance';
    if (filterMode === 'fee_dues') return c.feeDue > 0 || c.holdReason === 'fee_dues';
    if (filterMode === 'manual_hold') return c.holdReason === 'manual_hold' || Boolean(c.student.promotionHold?.held);
    if (filterMode === 'passed_ready') return !c.failedExam && c.holdReason === 'none';
    return true;
  });
}

export function applyStudentClassPromotions(
  db: AcademyDB,
  selectedPromoteIds: string[],
  options?: {
    now?: Date;
    mode?: 'auto-1year' | 'manual';
    retainedHolds?: Record<string, { reason: Exclude<HoldReason, 'none'>; note?: string }>;
    targetClassOverrides?: Record<string, string>;
    institutionScope?: InstitutionLevel;
  }
): { db: AcademyDB; promotedCount: number; retainedCount: number; entries: PromotionHistoryEntry[] } {
  const now = options?.now || new Date();
  const today = todayISO(now);
  const yearLabel = academicYear(now);
  const mode = options?.mode || 'manual';
  const scope = options?.institutionScope || db.securityConfig?.institutionLevel || 'all';
  const promoteSet = new Set(selectedPromoteIds);
  const retainedMap = options?.retainedHolds || {};

  const nextClasses = [...(db.classes || [])];
  const nextFeeStructures = [...(db.feeStructures || [])];
  const nextAdmissions = [...(db.admissions || [])];
  const newHistory: PromotionHistoryEntry[] = [];
  let promotedCount = 0;
  let retainedCount = 0;

  const updatedStudents = db.students.map((stu) => {
    if (promoteSet.has(stu.id)) {
      const candidateNext =
        options?.targetClassOverrides?.[stu.id]?.trim() ||
        getNextClassForPromotion(stu.className, nextClasses, scope);
      if (!candidateNext || candidateNext === stu.className) return stu;

      if (
        candidateNext !== 'Graduated / Alumni' &&
        !nextClasses.some((c) => c.toLowerCase() === candidateNext.toLowerCase())
      ) {
        nextClasses.push(candidateNext);
        if (!nextFeeStructures.some((r) => r.name.toLowerCase() === candidateNext.toLowerCase())) {
          nextFeeStructures.push(buildDefaultFeeRowForClass(candidateNext));
        }
      }

      if (candidateNext !== 'Graduated / Alumni') {
        const classTotal = calculateStructTotal(
          { feeStructures: nextFeeStructures, feeStructureColumns: db.feeStructureColumns },
          candidateNext,
          false
        );
        const alreadyHasYearAdm = nextAdmissions.some(
          (a) => a.studentId === stu.id && a.className === candidateNext && a.year === yearLabel
        );
        if (!alreadyHasYearAdm) {
          const adm: Admission = {
            id: uid('ADM'),
            studentId: stu.id,
            date: today,
            className: candidateNext,
            year: yearLabel,
            fee: Math.round(classTotal * 0.1),
            totalFee: classTotal,
            status: 'Enrolled',
            auto: true,
          };
          nextAdmissions.push(adm);
        }
      }

      promotedCount += 1;
      newHistory.push({
        id: uid('PRM'),
        studentId: stu.id,
        studentName: stu.name,
        fromClass: stu.className,
        toClass: candidateNext,
        academicYear: yearLabel,
        promotedAt: today,
        mode,
      });

      return {
        ...stu,
        promotedFromClass: stu.className,
        className: candidateNext,
        lastPromotedAt: today,
        academicYear: yearLabel,
        promotionHold: undefined,
      };
    }

    const holdCfg = retainedMap[stu.id];
    if (holdCfg) {
      retainedCount += 1;
      return {
        ...stu,
        promotionHold: {
          held: true,
          reason: holdCfg.reason,
          note: holdCfg.note,
        },
      };
    }

    return stu;
  });

  // Reset / ensure roll numbers start cleanly from 1 for every class in the new yearLabel
  const promotedYearKey = yearLabel.slice(0, 4);
  const affectedBuckets = new Map<string, typeof updatedStudents>();
  for (const s of updatedStudents) {
    if (promoteSet.has(s.id) && s.className !== 'Graduated / Alumni') {
      const yr = String(s.academicYear || s.lastPromotedAt || s.date || '').slice(0, 4);
      if (yr === promotedYearKey) {
        const key = s.className.trim().toLowerCase();
        const arr = affectedBuckets.get(key) || [];
        arr.push(s);
        affectedBuckets.set(key, arr);
      }
    }
  }
  const reassignedRollById = new Map<string, string>();
  for (const [clsLower] of affectedBuckets.entries()) {
    const cohort = updatedStudents
      .filter(
        (s) =>
          String(s.className || '').trim().toLowerCase() === clsLower &&
          String(s.academicYear || s.lastPromotedAt || s.date || '').slice(0, 4) === promotedYearKey
      )
      .sort(
        (a, b) =>
          (a.name || '').localeCompare(b.name || '') ||
          (a.id || '').localeCompare(b.id || '')
      );
    cohort.forEach((s, idx) => {
      reassignedRollById.set(s.id, String(idx + 1));
    });
  }
  const finalStudents =
    reassignedRollById.size > 0
      ? updatedStudents.map((s) =>
          reassignedRollById.has(s.id) ? { ...s, rollNo: reassignedRollById.get(s.id)! } : s
        )
      : updatedStudents;

  return {
    db: {
      ...db,
      students: finalStudents,
      classes: nextClasses,
      feeStructures: nextFeeStructures,
      admissions: nextAdmissions,
      lastAutoPromotionYear: mode === 'auto-1year' ? yearLabel : db.lastAutoPromotionYear,
      promotionHistory: [...newHistory, ...(db.promotionHistory || [])].slice(0, 500),
    },
    promotedCount,
    retainedCount,
    entries: newHistory,
  };
}

export function runAutoAnnualPromotionCheck(
  db: AcademyDB,
  now = new Date()
): { db: AcademyDB; promotedCount: number; heldCount: number } {
  const curYear = academicYear(now);
  if (db.lastAutoPromotionYear === curYear) {
    return { db, promotedCount: 0, heldCount: 0 };
  }

  const activeStudents = (db.students || []).filter(
    (s) => s.status === 'Active' && !/graduated|alumni/i.test(s.className || '')
  );
  const dueCandidates = activeStudents
    .map((s) => evaluateStudentPromotionStatus(db, s, { now }))
    .filter((c) => c.dueForAnnualPromotion);

  if (dueCandidates.length === 0) {
    return { db, promotedCount: 0, heldCount: 0 };
  }

  const promoteIds = dueCandidates
    .filter((c) => c.recommendedAction === 'promote')
    .map((c) => c.student.id);

  const retainedHolds: Record<string, { reason: Exclude<HoldReason, 'none'>; note?: string }> = {};
  for (const c of dueCandidates) {
    if (c.recommendedAction === 'hold' && c.holdReason !== 'none') {
      retainedHolds[c.student.id] = {
        reason: c.holdReason,
        note: c.holdReasonLabel,
      };
    }
  }

  const res = applyStudentClassPromotions(db, promoteIds, {
    now,
    mode: 'auto-1year',
    retainedHolds,
  });

  return {
    db: res.db,
    promotedCount: res.promotedCount,
    heldCount: Object.keys(retainedHolds).length,
  };
}

/* ===== FREE vs. PAID / API EDITION GATING ===== */

export function defaultEditionConfig(): EditionConfig {
  return {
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
  };
}

export function hasActivePaidApiCredentials(creds?: PaidApiCredentials | null): boolean {
  if (!creds) return false;
  return Boolean(
    creds.licenseKey?.trim() ||
      creds.paymentGatewayKey?.trim() ||
      creds.smsGatewayApiKey?.trim() ||
      creds.whatsappCloudToken?.trim() ||
      creds.customApiEndpoint?.trim()
  );
}

export function isPaidEditionActive(config?: EditionConfig | null): boolean {
  if (!config) return false;
  return config.mode === 'paid' || hasActivePaidApiCredentials(config.apiCredentials);
}

export function isSectionGatedAsPaid(section: SectionId, config?: EditionConfig | null): boolean {
  if (!PAID_SECTION_IDS.includes(section)) return false;
  const autoHide = config?.autoHidePaidInFree ?? true;
  if (!autoHide) return false;
  return !isPaidEditionActive(config);
}

export function resolveEffectiveHiddenSections(
  hiddenSections: SectionId[] | undefined,
  editionConfig?: EditionConfig | null
): SectionId[] {
  const base = Array.isArray(hiddenSections) ? [...hiddenSections] : [];
  if (!isPaidEditionActive(editionConfig) && (editionConfig?.autoHidePaidInFree ?? true)) {
    for (const pid of PAID_SECTION_IDS) {
      if (!base.includes(pid)) base.push(pid);
    }
  }
  return base;
}

export function applyEditionChangeToDB(db: AcademyDB, nextEdition: EditionConfig): AcademyDB {
  const unlocked = isPaidEditionActive(nextEdition);
  const currentHidden = db.securityConfig?.hiddenSections || [];
  const nextHidden = unlocked
    ? currentHidden.filter((s) => !PAID_SECTION_IDS.includes(s))
    : Array.from(new Set<SectionId>([...currentHidden, ...PAID_SECTION_IDS]));

  return {
    ...db,
    editionConfig: {
      ...defaultEditionConfig(),
      ...nextEdition,
      mode: unlocked ? 'paid' : nextEdition.mode,
      activatedAt: unlocked ? nextEdition.activatedAt || new Date().toISOString() : undefined,
    },
    securityConfig: {
      ...db.securityConfig,
      hiddenSections: nextHidden,
    },
  };
}

/* ===== DEFAULT WORLD-CLASS SCHOOLING SEED DATA ===== */

export function createDefaultAcademicsData(
  now = new Date(),
  students: Student[] = []
): {
  homeworkAssignments: HomeworkAssignment[];
  libraryBooks: LibraryBook[];
  libraryIssues: LibraryIssue[];
  behaviorNotes: BehaviorNote[];
  academicEvents: AcademicEvent[];
  issuedCertificates: IssuedCertificate[];
  syllabusUnits: SyllabusUnit[];
  transportRoutes: TransportRoute[];
  hostelRooms: HostelRoom[];
  onlinePaymentLinks: OnlinePaymentLink[];
} {
  const t = todayISO(now);
  const dueSoon = todayISO(new Date(now.getTime() + 5 * 86400000));
  const stu1 = students[0];
  const stu2 = students[1];

  const homeworkAssignments: HomeworkAssignment[] = [
    {
      id: 'HW-101',
      title: 'Algebra & Linear Equations Practice Set',
      className: stu1?.className || 'Class 5',
      subject: 'Mathematics',
      dueDate: dueSoon,
      maxPoints: 20,
      description: 'Complete Chapter 4 Exercises 4.1 & 4.2 in your neat notebook.',
      status: 'Active',
      teacherName: 'Prof. Usman Ali',
      submittedStudentIds: stu1 ? [stu1.id] : [],
      createdAt: t,
    },
    {
      id: 'HW-102',
      title: 'Cell Structure & Microscope Lab Report',
      className: stu2?.className || 'Class 8',
      subject: 'Science',
      dueDate: dueSoon,
      maxPoints: 25,
      description: 'Label diagram and summarize observations from Wednesday lab.',
      status: 'Active',
      teacherName: 'Prof. Usman Ali',
      submittedStudentIds: [],
      createdAt: t,
    },
  ];

  const libraryBooks: LibraryBook[] = [
    {
      id: 'BK-201',
      isbn: '978-0-19-940211-3',
      title: 'Oxford New Syllabus Mathematics',
      author: 'Teh Keng Seng',
      category: 'Mathematics',
      totalCopies: 12,
      availableCopies: stu1 ? 11 : 12,
    },
    {
      id: 'BK-202',
      isbn: '978-1-40-289462-6',
      title: 'General Science Encyclopedia',
      author: 'Dr. A. Q. Khan Foundation',
      category: 'Science',
      totalCopies: 8,
      availableCopies: 8,
    },
    {
      id: 'BK-203',
      isbn: '978-0-14-103614-4',
      title: 'Computer Science & Modern Programming',
      author: 'Prof. Tariq Mehmood',
      category: 'Computer Science',
      totalCopies: 10,
      availableCopies: 10,
    },
  ];

  const libraryIssues: LibraryIssue[] = stu1
    ? [
        {
          id: 'ISS-301',
          bookId: 'BK-201',
          bookTitle: 'Oxford New Syllabus Mathematics',
          studentId: stu1.id,
          studentName: stu1.name,
          className: stu1.className,
          issuedDate: t,
          dueDate: dueSoon,
          status: 'Issued',
        },
      ]
    : [];

  const behaviorNotes: BehaviorNote[] = stu1
    ? [
        {
          id: 'BHV-401',
          studentId: stu1.id,
          studentName: stu1.name,
          className: stu1.className,
          date: t,
          kind: 'Merit',
          points: 10,
          title: 'Academic Excellence & Peer Help',
          notes: 'Led morning assembly recitation and helped classmates solve math problems.',
          recordedBy: 'Prof. Usman Ali',
        },
      ]
    : [];

  const academicEvents: AcademicEvent[] = [
    {
      id: 'EVT-501',
      title: 'Parent-Teacher Progress Conference (PTM)',
      date: dueSoon,
      category: 'PTM',
      audience: 'Parents',
      description: 'Review mid-term marks, attendance rates, and annual promotion readiness.',
    },
    {
      id: 'EVT-502',
      title: 'Annual Science & STEM Exhibition',
      date: todayISO(new Date(now.getTime() + 14 * 86400000)),
      category: 'Ceremony',
      audience: 'All',
      description: 'Student robotics, physics, and biology showcase in Main Hall.',
    },
  ];

  const issuedCertificates: IssuedCertificate[] = [];

  const transportRoutes: TransportRoute[] = [
    {
      id: 'TRN-101',
      routeName: 'Route A · Mingora Central & Saidu Sharif',
      vehicleNo: 'SWAT-4410',
      driverName: 'Sher Zaman',
      driverPhone: '0302-9911223',
      stops: 'Green Chowk → Nishat Chowk → Saidu Hospital → Campus Gate',
      monthlyFee: 2500,
      assignedStudentIds: stu1 ? [stu1.id] : [],
      gpsStatus: 'At Campus',
    },
    {
      id: 'TRN-102',
      routeName: 'Route B · Kanju Township & Kabal',
      vehicleNo: 'SWAT-8824',
      driverName: 'Bakhtiar Khan',
      driverPhone: '0345-7722019',
      stops: 'Kanju Chowk → Township Phase 2 → Airport Road → Campus Gate',
      monthlyFee: 3000,
      assignedStudentIds: [],
      gpsStatus: 'On Route',
    },
  ];

  const hostelRooms: HostelRoom[] = [
    {
      id: 'HST-201',
      blockName: 'Iqbal Boys Wing',
      roomNo: 'Room 104',
      capacity: 4,
      monthlyFee: 12000,
      wardenName: 'Mr. Salman Yousafzai',
      occupantStudentIds: stu2 ? [stu2.id] : [],
    },
    {
      id: 'HST-202',
      blockName: 'Fatima Jinnah Girls Wing',
      roomNo: 'Room 202',
      capacity: 4,
      monthlyFee: 12000,
      wardenName: 'Ms. Humaira Bibi',
      occupantStudentIds: [],
    },
  ];

  const onlinePaymentLinks: OnlinePaymentLink[] = [];

  const syllabusUnits: SyllabusUnit[] = [
    {
      id: 'SYL-101',
      className: stu1?.className || 'Class 5',
      subject: 'Mathematics',
      unitTitle: 'Term 1: Number Systems & Linear Algebra',
      chapters: 'Chapters 1 – 4',
      targetDate: dueSoon,
      completedPct: 80,
      status: 'In Progress',
      teacherName: 'Prof. Usman Ali',
      updatedAt: t,
    },
    {
      id: 'SYL-102',
      className: stu2?.className || 'Class 8',
      subject: 'General Science',
      unitTitle: 'Term 1: Cell Biology & Lab Microscopy',
      chapters: 'Chapters 1 – 3',
      targetDate: t,
      completedPct: 100,
      status: 'Completed',
      teacherName: 'Prof. Usman Ali',
      updatedAt: t,
    },
    {
      id: 'SYL-103',
      className: stu1?.className || 'Class 5',
      subject: 'English Grammar',
      unitTitle: 'Composition & Active/Passive Voice',
      chapters: 'Units 1 – 5',
      targetDate: todayISO(new Date(now.getTime() + 18 * 86400000)),
      completedPct: 45,
      status: 'In Progress',
      teacherName: 'Ms. Ayesha Khan',
      updatedAt: t,
    },
  ];

  return {
    homeworkAssignments,
    libraryBooks,
    libraryIssues,
    behaviorNotes,
    academicEvents,
    issuedCertificates,
    syllabusUnits,
    transportRoutes,
    hostelRooms,
    onlinePaymentLinks,
  };
}
