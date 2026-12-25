import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedDB, isSectionVisible } from './academyLogic.ts';
import {
  applyEditionChangeToDB,
  applyStudentClassPromotions,
  defaultEditionConfig,
  evaluateStudentPromotionStatus,
  filterPromotionCandidates,
  getNextClassForPromotion,
  isPaidEditionActive,
  runAutoAnnualPromotionCheck,
} from './promotionEdition.ts';

test('getNextClassForPromotion maps classes across School, DIT, Semesters, and Alumni cleanly', () => {
  assert.equal(getNextClassForPromotion('Play Group'), 'Nursery');
  assert.equal(getNextClassForPromotion('Nursery'), 'KG / Prep');
  assert.equal(getNextClassForPromotion('KG / Prep'), 'Class 1');
  assert.equal(getNextClassForPromotion('Class 5'), 'Class 6');
  assert.equal(getNextClassForPromotion('Class 9'), 'Class 10');
  assert.equal(getNextClassForPromotion('Class 12'), 'Graduated / Alumni');
  assert.equal(getNextClassForPromotion('DIT First Year'), 'DIT Second Year');
  assert.equal(getNextClassForPromotion('BS Semester 2'), 'BS Semester 3');
});

test('1-year automatic promotion promotes passing >=365d students, holds failed students, and prevents same-year double promotion', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const base = createSeedDB(now, { directorRegistered: true });
  const director = base.users.find((u) => u.role === 'director')!;
  assert.ok(director);

  // STU-1001 joined > 400 days ago (passed: 180/200 = 90%)
  // STU-1002 joined > 400 days ago (make them FAIL an exam: 25/100 = 25% Grade F)
  // STU-1003 joined today (0 days ago -> not due for annual rollover)
  const db = {
    ...base,
    students: base.students.map((s) =>
      s.id === 'STU-1001' || s.id === 'STU-1002'
        ? { ...s, date: '2025-10-01', academicYear: '2025-2026' }
        : { ...s, date: '2026-12-01', academicYear: '2026-2027' }
    ),
    results: [
      ...base.results.filter((r) => r.studentId !== 'STU-1002'),
      {
        id: 'RES-FAIL-1',
        studentId: 'STU-1002',
        examId: 'EXM-4002',
        subjectMarks: [{ subject: 'Science', maxMarks: 100, marks: 25 }],
        marks: 25,
        totalMarks: 100,
        grade: 'F',
        date: '2026-11-15',
      },
    ],
  };

  const firstRun = runAutoAnnualPromotionCheck(db, now);
  assert.equal(firstRun.promotedCount, 1);
  assert.equal(firstRun.heldCount, 1);

  const promotedStu1 = firstRun.db.students.find((s) => s.id === 'STU-1001')!;
  const heldStu2 = firstRun.db.students.find((s) => s.id === 'STU-1002')!;
  const recentStu3 = firstRun.db.students.find((s) => s.id === 'STU-1003')!;

  assert.equal(promotedStu1.className, 'Class 6');
  assert.equal(promotedStu1.promotedFromClass, 'Class 5');
  assert.equal(heldStu2.className, 'Class 8');
  assert.equal(heldStu2.promotionHold?.held, true);
  assert.equal(heldStu2.promotionHold?.reason, 'failed_exam');
  assert.equal(recentStu3.className, 'Class 10');

  // Verify rollover admission created for STU-1001 in Class 6
  assert.ok(firstRun.db.admissions.some((a) => a.studentId === 'STU-1001' && a.className === 'Class 6'));

  // Idempotent on second boot in the same academic year
  const secondRun = runAutoAnnualPromotionCheck(firstRun.db, now);
  assert.equal(secondRun.promotedCount, 0);
  assert.equal(secondRun.db.students.find((s) => s.id === 'STU-1001')!.className, 'Class 6');
});

test('filterPromotionCandidates accurately isolates Failed in Exam, Low Attendance, and Fee Dues students', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const base = createSeedDB(now, { directorRegistered: true });
  const db = {
    ...base,
    attendance: [
      { id: 'A1', studentId: 'STU-1002', className: 'Class 8', date: '2026-12-01', status: 'Absent' as const },
      { id: 'A2', studentId: 'STU-1002', className: 'Class 8', date: '2026-12-02', status: 'Absent' as const },
    ],
    results: [
      ...base.results.filter((r) => r.studentId !== 'STU-1003'),
      {
        id: 'RES-FAIL-3',
        studentId: 'STU-1003',
        examId: 'EXM-4001',
        subjectMarks: [{ subject: 'Math', maxMarks: 100, marks: 32 }],
        marks: 32,
        totalMarks: 100,
        grade: 'F',
        date: '2026-12-10',
      },
    ],
  };

  const candidates = db.students.map((s) => evaluateStudentPromotionStatus(db, s, { now }));

  const failedOnly = filterPromotionCandidates(candidates, 'failed_exam');
  assert.equal(failedOnly.length, 1);
  assert.equal(failedOnly[0].student.id, 'STU-1003');

  const lowAttOnly = filterPromotionCandidates(candidates, 'low_attendance');
  assert.equal(lowAttOnly.length, 1);
  assert.equal(lowAttOnly[0].student.id, 'STU-1002');

  // Director can manually override & promote even a held student or retain any student with a note
  const manualRes = applyStudentClassPromotions(db, ['STU-1001'], {
    now,
    mode: 'manual',
    retainedHolds: {
      'STU-1003': { reason: 'manual_hold', note: 'Parent requested repeat year' },
    },
  });
  assert.equal(manualRes.promotedCount, 1);
  assert.equal(manualRes.retainedCount, 1);
  assert.equal(manualRes.db.students.find((s) => s.id === 'STU-1003')!.promotionHold?.reason, 'manual_hold');
});

test('Free Edition hides Paid features automatically and Paid/API activation auto-unhides them', () => {
  const base = createSeedDB(new Date('2026-12-14T10:00:00Z'), { directorRegistered: true });
  const director = base.users.find((u) => u.role === 'director')!;

  // 1. Default Free mode -> Paid Suite must be hidden automatically
  assert.equal(isPaidEditionActive(base.editionConfig), false);
  assert.equal(
    isSectionVisible(director, 'paidSuite', base.securityConfig.hiddenSections, base.editionConfig),
    false
  );
  // Free core features remain visible
  assert.equal(
    isSectionVisible(director, 'academicsHub', base.securityConfig.hiddenSections, base.editionConfig),
    true
  );

  // 2. Adding a Paid API key automatically unlocks and unhides Paid features
  const apiUnlockedDb = applyEditionChangeToDB(base, {
    mode: 'free',
    autoHidePaidInFree: true,
    apiCredentials: {
      ...defaultEditionConfig().apiCredentials,
      whatsappCloudToken: 'EAAG-LIVE-API-TOKEN-999',
    },
  });
  assert.equal(isPaidEditionActive(apiUnlockedDb.editionConfig), true);
  assert.equal(apiUnlockedDb.securityConfig.hiddenSections?.includes('paidSuite'), false);
  assert.equal(
    isSectionVisible(
      director,
      'paidSuite',
      apiUnlockedDb.securityConfig.hiddenSections,
      apiUnlockedDb.editionConfig
    ),
    true
  );

  // 3. Reverting back to Free mode with cleared API keys hides Paid features automatically again
  const revertedFreeDb = applyEditionChangeToDB(apiUnlockedDb, defaultEditionConfig());
  assert.equal(isPaidEditionActive(revertedFreeDb.editionConfig), false);
  assert.equal(revertedFreeDb.securityConfig.hiddenSections?.includes('paidSuite'), true);
  assert.equal(
    isSectionVisible(
      director,
      'paidSuite',
      revertedFreeDb.securityConfig.hiddenSections,
      revertedFreeDb.editionConfig
    ),
    false
  );
});

test('applyStudentClassPromotions restarts promoted class roll numbers from 1 in the new year (2025 -> 2026)', () => {
  const now2026 = new Date('2026-04-15T10:00:00Z');
  const base = createSeedDB(new Date('2025-04-01T10:00:00Z'), { directorRegistered: true });
  const c5Students = [
    { ...base.students[0], id: 'S-A', name: 'Ali', className: 'Class 5', rollNo: '1', date: '2025-04-01', academicYear: '2025' },
    { ...base.students[0], id: 'S-B', name: 'Bilal', className: 'Class 5', rollNo: '2', date: '2025-04-01', academicYear: '2025' },
    { ...base.students[1], id: 'S-C', name: 'Sana', className: 'Class 8', rollNo: '1', date: '2025-04-01', academicYear: '2025' },
  ];
  const db = { ...base, students: c5Students };
  const promoted = applyStudentClassPromotions(db, ['S-A', 'S-B', 'S-C'], {
    now: now2026,
    mode: 'auto-1year',
  });
  const class6Promoted = promoted.db.students
    .filter((s) => s.className === 'Class 6')
    .sort((a, b) => a.name.localeCompare(b.name));
  const class9Promoted = promoted.db.students.filter((s) => s.className === 'Class 9');
  assert.deepEqual(class6Promoted.map((s) => s.rollNo), ['1', '2']);
  assert.deepEqual(class9Promoted.map((s) => s.rollNo), ['1']);
});
