import test from 'node:test';
import assert from 'node:assert/strict';
import type { AcademyDB } from '../types/academy.ts';
import {
  assignSequentialRollNumbersAllClasses,
  attachRecoveryKeyToConfig,
  buildCSV,
  buildDefaultFeeRowForClass,
  buildFeeSummaryMap,
  buildSwatDmcData,
  calculateFeeSummary,
  calculatePercentageBreakdown,
  calculateSalaryIncrement,
  calculateStructTotal,
  canAccessSection,
  canManageDirectorInEnvironment,
  canUser,
  checkCampusGeofence,
  compactDbForStorage,
  computeBatchDayStats,
  computeDayStats,
  createBiometricHash,
  createSeedDB,
  createUserRecord,
  decryptRoleConnectionPassword,
  deduplicateStudentRollNumbers,
  filterDatabaseByInstitutionLevel,
  filterStudentsByFaculty,
  findTimetableConflict,
  formatTime12h,
  generateAllRoleConnectionPasswords,
  generateDirectorRecoveryKey,
  getBellAlerts,
  getDefaultClassesForInstitutionLevel,
  getEducationLevelFeatures,
  getFacultyOptions,
  getFeeColumnMode,
  getInstitutionAssistantLabel,
  getInstitutionDescriptor,
  getLowAttendanceStudents,
  getStudentConnectedProfile,
  getTeacherAllowedClasses,
  getTeacherForClass,
  getTimetablePeriods,
  haversineDistanceMeters,
  isClassInInstitutionLevel,
  isRemoteLanClientHost,
  isRollNumberTaken,
  isSectionVisible,
  nextRollNumber,
  normalizePhoneDigits,
  numberToWords,
  pickRandomTimetableSlot,
  registerDirectorMasterAccount,
  removeDirectorWorkspace,
  resolveEffectiveInstitutionLevel,
  resolveTimetablePeriodSelection,
  rotateDirectorPassword,
  setRoleConnectionPassword,
  SIDEBAR_SECTION_META,
  suggestFeeAmountForType,
  todayISO,
  verifyDirectorRecoveryKey,
  verifyRoleConnectionPassword,
  verifyUserCredentials,
  visibleStudentsForUser,
  answerAssistantQuestion,
  queryLocalAssistant,
  buildAssistantCloudContext,
  normalizeVoiceSessionError,
  buildOfflineVoiceSpokenSummary,
} from './academyLogic';
import { getNextClassForPromotion } from './promotionEdition';
import { generateOfflineQrSvg } from './qrCode';
import {
  decryptFromVault,
  deriveVaultKey,
  encryptForVault,
  evaluatePasswordStrength,
  generateStrongPassword,
  hashPassword,
  sha256,
  verifyPassword,
} from './crypto';

test('sha256 + stretched hash verification + vault encryption/decryption', () => {
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const h = hashPassword('MyPass!99', 'salt123', 200);
  assert.equal(verifyPassword('MyPass!99', 'salt123', h, 200), true);
  assert.equal(verifyPassword('WrongPass', 'salt123', h, 200), false);

  const vaultKey = deriveVaultKey('MasterDir#2026', 'vsalt-1');
  const wrongKey = deriveVaultKey('OtherPass#2026', 'vsalt-1');
  const cipher = encryptForVault('TeacherSecret@42', vaultKey);
  assert.ok(cipher.startsWith('v1:'));
  assert.equal(decryptFromVault(cipher, vaultKey), 'TeacherSecret@42');
  assert.equal(decryptFromVault(cipher, wrongKey), null);
  assert.equal(decryptFromVault(cipher, null), null);
});

test('Director first-time setup, password assignment, and Director-only vault visibility', () => {
  const initialDb = createSeedDB(new Date('2026-11-16T10:00:00'));
  assert.equal(initialDb.securityConfig.directorRegistered, false);
  assert.equal(initialDb.users.some((u) => u.role === 'director'), false);

  const { db: dbAfterSetup, director, vaultKey } = registerDirectorMasterAccount(initialDb, {
    academyName: 'BFA Flagship Campus',
    directorName: 'Sanaullah Khan',
    username: 'chiefdir',
    password: 'DirMaster!2026',
  });

  assert.equal(dbAfterSetup.securityConfig.directorRegistered, true);
  assert.equal(dbAfterSetup.securityConfig.academyName, 'BFA Flagship Campus');
  assert.equal(verifyUserCredentials(director, 'DirMaster!2026'), true);

  // Director creates a teacher & assigns a password encrypted for Director's eyes only
  const teacher = createUserRecord({
    username: 'mr.tariq',
    password: 'Teach@Pass2026',
    role: 'teacher',
    name: 'Tariq Mehmood',
    classes: ['Class 5'],
    directorVaultKey: vaultKey,
  });
  assert.ok(teacher.vaultCipher);
  assert.equal(decryptFromVault(teacher.vaultCipher, vaultKey), 'Teach@Pass2026');
  // Non-director has null vault key -> cannot decrypt
  assert.equal(decryptFromVault(teacher.vaultCipher, null), null);

  // Rotating Director password re-encrypts all assigned passwords transparently
  const dbWithTeacher = { ...dbAfterSetup, users: [...dbAfterSetup.users, teacher] };
  const { db: rotatedDb, newVaultKey } = rotateDirectorPassword(
    dbWithTeacher,
    director.id,
    vaultKey,
    'NewMaster!999'
  );
  const updatedTeacher = rotatedDb.users.find((u) => u.username === 'mr.tariq')!;
  assert.equal(decryptFromVault(updatedTeacher.vaultCipher, newVaultKey), 'Teach@Pass2026');
  assert.equal(decryptFromVault(updatedTeacher.vaultCipher, vaultKey), null);
});

test('password strength & strong generator always satisfy strong criteria', () => {
  assert.equal(evaluatePasswordStrength('123').score, 0);
  const pw = generateStrongPassword(14);
  assert.equal(pw.length, 14);
  assert.equal(evaluatePasswordStrength(pw).score, 4);
});

test('dynamic fee structure columns calculate row totals and suggest relational fees', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  db.feeStructureColumns = [
    ...db.feeStructureColumns,
    { key: 'col_lab', label: 'Computer Lab Fee (Rs.)' },
  ];
  db.feeStructures = db.feeStructures.map((row) =>
    row.name === 'Class 5' ? { ...row, col_lab: 750 } : row
  );

  assert.equal(calculateStructTotal(db, 'Class 5', false), 18750);
  assert.equal(calculateStructTotal(db, 'Class 5', true), 20250);

  const labSuggested = suggestFeeAmountForType(db, 'STU-1001', 'Computer Lab Fee');
  assert.equal(labSuggested.amount, 750);

  const tuitionSuggested = suggestFeeAmountForType(db, 'STU-1001', 'Monthly Tuition');
  assert.equal(tuitionSuggested.amount, 16000);
});

test('student connected profile joins admissions, fees, teachers, attendance, results & login', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const profile = getStudentConnectedProfile(db, 'STU-1001');
  assert.ok(profile);
  assert.equal(profile.student.name, 'Ayesha Khan');
  assert.equal(profile.feeSummary.total, 18000);
  assert.equal(profile.feeSummary.paid, 10500);
  assert.equal(profile.feeSummary.due, 7500);
  assert.equal(profile.attendancePct, 100);
  assert.equal(profile.results.length, 1);
  assert.equal(profile.avgExamPct, 90);
  assert.equal(profile.classTeachers[0]?.username, 'teacher1');
  assert.equal(profile.userAccount?.username, 'ayesha');
  assert.equal(getTeacherForClass(db, 'Class 5')[0]?.name, 'Prof. Usman Ali');
});

test('computeDayStats inspects exact dates such as 1 November', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const director = db.users.find((u) => u.role === 'director')!;
  const nov1 = `${new Date().getFullYear()}-11-01`;
  const stats = computeDayStats(db, director, nov1);

  assert.equal(stats.collected, 10500);
  assert.equal(stats.present, 1);
  assert.equal(stats.absent, 1);
  assert.equal(stats.examsCount, 1);
  assert.equal(stats.resultsCount, 1);
  assert.equal(stats.avgScore, 90);
});

test('role-based isolation and 12-hour AM/PM clock formatting', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const director = db.users.find((u) => u.role === 'director')!;
  const operator = db.users.find((u) => u.role === 'operator')!;
  const teacher = db.users.find((u) => u.role === 'teacher')!;
  const student = db.users.find((u) => u.role === 'student')!;
  const class4 = db.users.find((u) => u.role === 'class4')!;
  const guard = db.users.find((u) => u.role === 'bodyguard')!;

  assert.equal(canUser(director, 'delete'), true);
  assert.equal(canUser(operator, 'delete'), false);
  assert.equal(canUser(operator, 'fees'), true);
  assert.equal(canUser(teacher, 'fees'), false);
  assert.equal(canUser(teacher, 'markAttendance'), true);
  assert.equal(canAccessSection(director, 'biometric'), true);
  assert.equal(canAccessSection(director, 'payroll'), true);
  assert.equal(canAccessSection(student, 'biometric'), true);
  assert.equal(visibleStudentsForUser(db, teacher).length, 3);
  assert.equal(visibleStudentsForUser(db, student).length, 1);
  assert.equal(visibleStudentsForUser(db, class4).length, 0);
  assert.equal(visibleStudentsForUser(db, guard).length, 0);

  const fs = calculateFeeSummary(db, 'STU-1001');
  assert.equal(fs.due, 7500);

  const amClock = formatTime12h(new Date(2026, 10, 1, 9, 5, 3));
  const pmClock = formatTime12h(new Date(2026, 10, 1, 13, 40, 5));
  assert.ok(amClock.includes('09:05:03 AM'));
  assert.ok(pmClock.includes('01:40:05 PM'));
});

test('student roll numbers start at 1 per class & per year and auto-deduplicate within each class+year', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  // Each seed class starts at rollNo '1'
  assert.deepEqual(db.students.map((s) => s.rollNo), ['1', '1', '1', '1']);
  // Next roll in Class 5 (which already has Roll 1 in 2026) is '2', while a new class Class 6 starts at '1'
  assert.equal(nextRollNumber(db.students, 'Class 5', '2026'), '2');
  assert.equal(nextRollNumber(db.students, 'Class 6', '2026'), '1');
  // Previous year 2025 in Class 5 is a separate yearly cohort so it also starts at '1'
  assert.equal(nextRollNumber(db.students, 'Class 5', '2025'), '1');

  assert.equal(isRollNumberTaken(db.students, '1', undefined, 'Class 5', '2026'), true);
  assert.equal(isRollNumberTaken(db.students, '1', 'STU-1001', 'Class 5', '2026'), false);
  assert.equal(isRollNumberTaken(db.students, '1', undefined, 'Class 6', '2026'), false);
  assert.equal(isRollNumberTaken(db.students, '1', undefined, 'Class 5', '2025'), false);

  // Two students in the SAME class & SAME year colliding on roll '1' -> repaired to '1', '2'
  const sameClassCollided = [
    { ...db.students[0], id: 'A1', className: 'Class 5', date: '2026-04-01', academicYear: '2026', rollNo: '1' },
    { ...db.students[1], id: 'A2', className: 'Class 5', date: '2026-04-05', academicYear: '2026', rollNo: '1' },
    { ...db.students[2], id: 'B1', className: 'Class 5', date: '2025-04-05', academicYear: '2025', rollNo: '1' },
  ];
  const repaired = deduplicateStudentRollNumbers(sameClassCollided);
  assert.deepEqual(repaired.map((s) => s.rollNo), ['1', '2', '1']);
});

test('salary increment calculator & percentage matrix compute accurate values', () => {
  const inc = calculateSalaryIncrement(45000, 10);
  assert.equal(inc.incrementAmount, 4500);
  assert.equal(inc.newSalary, 49500);

  const custom = calculateSalaryIncrement(32500, 12.5);
  assert.equal(custom.incrementAmount, 4062.5);
  assert.equal(custom.newSalary, 36562.5);

  const rows = calculatePercentageBreakdown(2000, 18);
  const ten = rows.find((r) => r.pct === 10)!;
  const eighteen = rows.find((r) => r.pct === 18)!;
  assert.equal(ten.amountOfBase, 200);
  assert.equal(ten.increasedTotal, 2200);
  assert.equal(ten.decreasedTotal, 1800);
  assert.equal(eighteen.amountOfBase, 360);
});

test('Swat Board DMC builder formats marks in words, grades, and biometric token hash', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  assert.equal(numberToWords(180), 'One Hundred Eighty Only');
  assert.equal(numberToWords(1045), 'One Thousand Forty Five Only');

  const dmc = buildSwatDmcData(db, db.results[0]);
  assert.equal(dmc.student?.name, 'Ayesha Khan');
  assert.equal(dmc.totalObtained, 180);
  assert.equal(dmc.totalMax, 200);
  assert.equal(dmc.percentage, 90);
  assert.equal(dmc.grade, 'A1');
  assert.equal(dmc.resultDeclared, 'PASSED');
  assert.equal(dmc.marksInWords, 'One Hundred Eighty Only');

  const bioHash = createBiometricHash('student', 'STU-1001', 'seed');
  assert.ok(bioHash.startsWith('BIO-'));
  assert.equal(bioHash, createBiometricHash('student', 'STU-1001', 'seed'));
});

test('FeeColumnMode handles total, optional, and info-only columns', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  db.feeStructureColumns = [
    ...db.feeStructureColumns,
    { key: 'col_info', label: 'Bus Route Note', mode: 'info' },
  ];
  db.feeStructures = db.feeStructures.map((row) =>
    row.name === 'Class 5' ? { ...row, col_info: 9999 } : row
  );

  assert.equal(getFeeColumnMode({ key: 'exam', label: 'Exam', mode: 'total' }), 'total');
  assert.equal(getFeeColumnMode({ key: 'col_info', label: 'Bus Route Note', mode: 'info' }), 'info');
  // 'info' column never enters mandatory or optional fee totals
  assert.equal(calculateStructTotal(db, 'Class 5', false), 18000);
  assert.equal(calculateStructTotal(db, 'Class 5', true), 19500);
});

test('timetable conflict detector catches class clashes and teacher clashes', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  // Seed TT-1001 is Monday Period 1 Class 5 Prof. Usman Ali (STF-1001)
  const classClash = findTimetableConflict(db.timetable, {
    day: 'Monday',
    period: 1,
    className: 'Class 5',
    teacherId: 'STF-OTHER',
    teacherName: 'Another Teacher',
  });
  assert.equal(classClash?.reason, 'class');

  const teacherClash = findTimetableConflict(db.timetable, {
    day: 'Monday',
    period: 1,
    className: 'Class 10',
    teacherId: 'STF-1001',
    teacherName: 'Prof. Usman Ali',
  });
  assert.equal(teacherClash?.reason, 'teacher');

  // Updating the same slot should not conflict with itself
  const selfEdit = findTimetableConflict(
    db.timetable,
    {
      day: 'Monday',
      period: 1,
      className: 'Class 5',
      teacherId: 'STF-1001',
      teacherName: 'Prof. Usman Ali',
    },
    'TT-1001'
  );
  assert.equal(selfEdit, null);
});

test('low-attendance detector, bell alerts, recovery key verification, and opEdit permission', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const director = db.users.find((u) => u.role === 'director')!;
  const operator = db.users.find((u) => u.role === 'operator')!;

  assert.equal(canUser(operator, 'editExisting', { ...db.securityConfig, opEdit: false }), false);
  assert.equal(canUser(operator, 'editExisting', { ...db.securityConfig, opEdit: true }), true);
  assert.equal(canUser(director, 'editExisting', { ...db.securityConfig, opEdit: false }), true);

  // Add 3 absent records for STU-1001 so it drops below 75%
  db.attendance.push(
    { id: 'ATT-A1', studentId: 'STU-1001', date: '2026-11-02', className: 'Class 5', status: 'Absent' },
    { id: 'ATT-A2', studentId: 'STU-1001', date: '2026-11-03', className: 'Class 5', status: 'Absent' },
    { id: 'ATT-A3', studentId: 'STU-1001', date: '2026-11-04', className: 'Class 5', status: 'Absent' }
  );
  const low = getLowAttendanceStudents(db, 75, 3);
  assert.ok(low.some((item) => item.student.id === 'STU-1001' && item.pct < 75));

  const alerts = getBellAlerts(db, director);
  assert.ok(alerts.some((a) => a.id === 'low-attendance'));

  const key = generateDirectorRecoveryKey();
  assert.ok(key.startsWith('BFA-'));
  const nextSec = attachRecoveryKeyToConfig(db.securityConfig, key);
  assert.equal(verifyDirectorRecoveryKey(nextSec, key), true);
  assert.equal(verifyDirectorRecoveryKey(nextSec, key.toLowerCase()), true);
  assert.equal(verifyDirectorRecoveryKey(nextSec, 'BFA-WRONG-0000-0000'), false);

  assert.equal(normalizePhoneDigits('0300-1234567', '92'), '923001234567');
});

test('isRemoteLanClientHost flags LAN web clients while exempting Desktop App and localhost', () => {
  assert.equal(isRemoteLanClientHost('192.168.1.5', false), true);
  assert.equal(isRemoteLanClientHost('10.0.0.12', false), true);
  assert.equal(isRemoteLanClientHost('172.16.4.20', false), true);
  assert.equal(isRemoteLanClientHost('director-pc.local', false), true);
  assert.equal(isRemoteLanClientHost('192.168.1.5', true), false);
  assert.equal(isRemoteLanClientHost('localhost', false), false);
  assert.equal(isRemoteLanClientHost('127.0.0.1', false), false);
  assert.equal(isRemoteLanClientHost('ais-pre-example.run.app', false), false);
});

test('createSeedDB emptyRecords creates isolated clean Director workspace and isSectionVisible toggles sidebar items', () => {
  const emptyBase = createSeedDB(new Date('2026-11-16T10:00:00'), {
    directorRegistered: false,
    emptyRecords: true,
    academyName: 'Al-Fajar Campus',
  });
  assert.equal(emptyBase.students.length, 0);
  assert.equal(emptyBase.admissions.length, 0);
  assert.equal(emptyBase.fees.length, 0);
  assert.equal(emptyBase.staff.length, 0);
  assert.equal(emptyBase.users.length, 0);
  assert.ok(emptyBase.classes.length > 0);
  assert.ok(emptyBase.feeStructures.length > 0);

  const reg = registerDirectorMasterAccount(emptyBase, {
    academyName: 'Al-Fajar Campus',
    directorName: 'Sanaullah Khan',
    username: 'dir_alfajar',
    password: 'StrongPassword!99',
    phone: '0300-1112223',
  });
  assert.equal(reg.db.students.length, 0);
  assert.equal(reg.db.users.length, 1);
  assert.equal(reg.db.securityConfig.academyName, 'Al-Fajar Campus');
  assert.equal(reg.db.securityConfig.directorRegistered, true);

  assert.equal(isSectionVisible(reg.director, 'dashboard', []), true);
  assert.equal(isSectionVisible(reg.director, 'dashboard', ['dashboard']), false);
  assert.equal(isSectionVisible(reg.director, 'students', ['dashboard']), true);
  assert.ok(SIDEBAR_SECTION_META.some((m) => m.id === 'dashboard' && m.label === 'Dashboard'));
});

test('global education level classification and Director scope isolation (School up to Class 12 vs College vs University)', () => {
  assert.equal(isClassInInstitutionLevel('Play Group', 'school'), true);
  assert.equal(isClassInInstitutionLevel('Class 5', 'school'), true);
  assert.equal(isClassInInstitutionLevel('Class 12', 'school'), true);
  assert.equal(isClassInInstitutionLevel('BS Computer Science', 'school'), false);
  assert.equal(isClassInInstitutionLevel('MS (Research)', 'school'), false);
  assert.equal(isClassInInstitutionLevel('MPhil', 'school'), false);
  assert.equal(isClassInInstitutionLevel('PhD (Doctorate)', 'school'), false);
  assert.equal(isClassInInstitutionLevel('Post-Doctoral Fellowship (Post-Doc)', 'school'), false);

  assert.equal(isClassInInstitutionLevel('Class 11 (FSc / FA / ICS)', 'college'), true);
  assert.equal(isClassInInstitutionLevel('Associate Degree (ADP)', 'college'), true);
  assert.equal(isClassInInstitutionLevel('BS Computer Science', 'college'), true);
  assert.equal(isClassInInstitutionLevel('PhD (Doctorate)', 'college'), false);

  assert.equal(isClassInInstitutionLevel('BS Computer Science', 'university'), true);
  assert.equal(isClassInInstitutionLevel('Master (MA / MSc / MBA)', 'university'), true);
  assert.equal(isClassInInstitutionLevel('MS (Research)', 'university'), true);
  assert.equal(isClassInInstitutionLevel('MPhil', 'university'), true);
  assert.equal(isClassInInstitutionLevel('PhD (Doctorate)', 'university'), true);
  assert.equal(isClassInInstitutionLevel('Class 5', 'university'), false);

  const univSeed = createSeedDB(new Date('2026-11-16T10:00:00'), {
    directorRegistered: true,
    emptyRecords: true,
    institutionLevel: 'university',
  });
  assert.ok(univSeed.classes.includes('BS Computer Science'));
  assert.ok(univSeed.classes.includes('MS (Research)'));
  assert.ok(univSeed.classes.includes('PhD (Doctorate)'));
  assert.equal(univSeed.classes.includes('Class 5'), false);

  const mixedDb = createSeedDB(new Date('2026-11-16T10:00:00'), {
    directorRegistered: true,
    institutionLevel: 'all',
  });
  const director = mixedDb.users.find((u) => u.role === 'director')!;
  mixedDb.students.push(
    {
      id: 'STU-BS-1',
      rollNo: '101',
      name: 'Zainab BS',
      guardian: 'Tariq',
      className: 'BS Computer Science',
      phone: '0300-1111111',
      dob: '',
      date: '2026-11-16',
      gender: 'Female',
      status: 'Active',
      address: 'University Campus',
    },
    {
      id: 'STU-PHD-1',
      rollNo: '102',
      name: 'Dr. Bilal PhD',
      guardian: 'Rashid',
      className: 'PhD (Doctorate)',
      phone: '0300-2222222',
      dob: '',
      date: '2026-11-16',
      gender: 'Male',
      status: 'Active',
      address: 'Research Block',
    }
  );
  mixedDb.exams.push({
    id: 'EX-PHD-1',
    name: 'PhD Comprehensive',
    className: 'PhD (Doctorate)',
    subject: 'Research Methods',
    subjects: [{ subject: 'Research Methods', marks: 100 }],
    date: '2026-11-20',
    totalMarks: 100,
    status: 'Scheduled',
  });

  const schoolScoped = filterDatabaseByInstitutionLevel(mixedDb, director, 'school');
  assert.equal(schoolScoped.students.some((s) => s.id === 'STU-1001'), true);
  assert.equal(schoolScoped.students.some((s) => s.id === 'STU-BS-1'), false);
  assert.equal(schoolScoped.students.some((s) => s.id === 'STU-PHD-1'), false);
  assert.equal(schoolScoped.classes.some((c) => /phd|ms|mphil|bs/i.test(c)), false);
  assert.equal(schoolScoped.exams.some((e) => e.id === 'EX-PHD-1'), false);

  const uniScoped = filterDatabaseByInstitutionLevel(mixedDb, director, 'university');
  assert.equal(uniScoped.students.some((s) => s.id === 'STU-1001'), false);
  assert.equal(uniScoped.students.some((s) => s.id === 'STU-BS-1'), true);
  assert.equal(uniScoped.students.some((s) => s.id === 'STU-PHD-1'), true);
  assert.equal(uniScoped.exams.some((e) => e.id === 'EX-PHD-1'), true);

  const allScoped = filterDatabaseByInstitutionLevel(mixedDb, director, 'all');
  assert.equal(allScoped.students.length, mixedDb.students.length);
  assert.ok(getDefaultClassesForInstitutionLevel('school').includes('Class 12'));
});

test('buildDefaultFeeRowForClass assigns sensible defaults for worldwide education levels and fallback scope', () => {
  assert.equal(buildDefaultFeeRowForClass('PhD (Doctorate)').tuitionFee, 85000);
  assert.equal(buildDefaultFeeRowForClass('MS (Research)').tuitionFee, 65000);
  assert.equal(buildDefaultFeeRowForClass('BS Artificial Intelligence').tuitionFee, 50000);
  assert.equal(buildDefaultFeeRowForClass('DAE (3-Year Engineering Diploma)').tuitionFee, 38000);
  assert.equal(buildDefaultFeeRowForClass('Class 9').tuitionFee, 15000);

  // Older school-only workspace viewed as University Director still gets preset university fee rows
  const schoolOnlyDb = createSeedDB(new Date('2026-11-16T10:00:00'), {
    directorRegistered: true,
    institutionLevel: 'school',
  });
  const director = schoolOnlyDb.users.find((u) => u.role === 'director')!;
  const uniScoped = filterDatabaseByInstitutionLevel(schoolOnlyDb, director, 'university');
  assert.ok(uniScoped.classes.includes('PhD (Doctorate)'));
  assert.ok(uniScoped.feeStructures.some((fs) => fs.name === 'PhD (Doctorate)' && Number(fs.tuitionFee) === 85000));
});

test('timetable break slots, campus-wide clash rules, and random activity generator', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const breakSlot = {
    id: 'TT-BRK-1',
    day: 'Monday' as const,
    period: 4,
    className: 'All Classes',
    subject: 'Break Time / Lunch Recess',
    entryType: 'break' as const,
    teacherName: 'Campus-Wide',
    start: '10:15',
    end: '10:45',
  };
  assert.equal(findTimetableConflict(db.timetable, breakSlot), null);

  const withBreak = [...db.timetable, breakSlot];
  // A class cannot schedule Period 4 on Monday when All Classes has a Break there
  const blockedDuringBreak = findTimetableConflict(withBreak, {
    day: 'Monday',
    period: 4,
    className: 'Class 5',
    teacherName: 'Prof. Usman Ali',
    entryType: 'class',
  });
  assert.equal(blockedDuringBreak?.reason, 'class');

  // Campus-Wide Break does not block another Break on a different day using same Campus-Wide teacher label
  assert.equal(
    findTimetableConflict(withBreak, {
      day: 'Tuesday',
      period: 4,
      className: 'All Classes',
      teacherName: 'Campus-Wide',
      entryType: 'break',
    }),
    null
  );

  // Random slot generator returns a valid non-conflicting entry
  const randomDraft = pickRandomTimetableSlot(db, withBreak, { preferredType: 'activity', randomSeed: 0.25 });
  assert.ok(randomDraft);
  assert.equal(randomDraft?.entryType, 'activity');
  assert.equal(findTimetableConflict(withBreak, randomDraft!), null);
});

test('fee payment faculty/class filter helpers and dynamic institution branding descriptors', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const options = getFacultyOptions(db.classes, db.students);
  assert.ok(options.some((o) => o.name === 'Class 5' && o.count >= 1));

  const class5Students = filterStudentsByFaculty(db.students, 'Class 5');
  assert.ok(class5Students.length >= 1);
  assert.ok(class5Students.every((s) => s.className === 'Class 5'));
  assert.equal(filterStudentsByFaculty(db.students, '').length, db.students.length);

  assert.equal(getInstitutionDescriptor('Swat Science College', 'all'), 'College');
  assert.equal(getInstitutionDescriptor('Al-Fajar University', 'school'), 'University');
  assert.equal(getInstitutionDescriptor('Green Valley High School', 'all'), 'School');
  assert.equal(getInstitutionDescriptor('Custom Hub', 'university'), 'University');
  assert.equal(getInstitutionAssistantLabel('Swat Science College', 'college'), 'College Assistant');

  const renamedDb = {
    ...db,
    securityConfig: { ...db.securityConfig, academyName: 'Swat Science College', institutionLevel: 'college' as const },
  };
  const director = renamedDb.users.find((u) => u.role === 'director')!;
  const summary = answerAssistantQuestion(renamedDb, director, 'overview help');
  assert.equal(summary.title, 'Authorized College Summary');
});

test('removeDirectorWorkspace verifies Master Password and removes only the targeted Director workspace', () => {
  const ws1Base = createSeedDB(new Date('2026-11-16T10:00:00'), {
    directorRegistered: false,
    emptyRecords: true,
    academyName: 'School One',
  });
  const ws1 = registerDirectorMasterAccount(ws1Base, {
    academyName: 'School One',
    directorName: 'Director One',
    username: 'dir1',
    password: 'PasswordOne#1',
  }).db;

  const ws2Base = createSeedDB(new Date('2026-11-16T10:00:00'), {
    directorRegistered: false,
    emptyRecords: true,
    academyName: 'College Two',
  });
  const ws2 = registerDirectorMasterAccount(ws2Base, {
    academyName: 'College Two',
    directorName: 'Director Two',
    username: 'dir2',
    password: 'PasswordTwo#2',
  }).db;

  const map = { 'ws-1': ws1, 'ws-2': ws2 };

  // Wrong password must fail without deleting either workspace
  const failed = removeDirectorWorkspace(map, 'ws-1', 'WrongPass!');
  assert.ok(failed.error);
  assert.equal(Object.keys(failed.workspaces).length, 2);

  // Correct password removes ws-1 while preserving ws-2
  const removedOne = removeDirectorWorkspace(map, 'ws-1', 'PasswordOne#1');
  assert.equal(removedOne.error, undefined);
  assert.equal(removedOne.removedAcademyName, 'School One');
  assert.equal(Object.keys(removedOne.workspaces).length, 1);
  assert.equal(removedOne.nextActiveId, 'ws-2');
  assert.equal(removedOne.nextDb.securityConfig.academyName, 'College Two');

  // Removing the last remaining workspace falls back to clean unregistered empty seed
  const removedLast = removeDirectorWorkspace(removedOne.workspaces, 'ws-2', 'PasswordTwo#2');
  assert.equal(removedLast.error, undefined);
  assert.equal(Object.keys(removedLast.workspaces).length, 0);
  assert.equal(removedLast.nextActiveId, '');
  assert.equal(removedLast.nextDb.securityConfig.directorRegistered, false);
});

test('role connection passwords are shared per role, enforce cross-role separation, and survive master password rotation', () => {
  const base = createSeedDB(new Date('2026-11-16T10:00:00'), {
    directorRegistered: false,
    emptyRecords: true,
    academyName: 'Swat LAN Academy',
  });
  const reg = registerDirectorMasterAccount(base, {
    academyName: 'Swat LAN Academy',
    directorName: 'Director One',
    username: 'dir1',
    password: 'MasterPass#1',
  });

  // Generate shared role connection passwords
  const cfg = generateAllRoleConnectionPasswords(reg.db.securityConfig, reg.vaultKey);
  assert.equal(cfg.requireConnectionPassword, true);

  const teacherCode = decryptRoleConnectionPassword(cfg, 'teacher', reg.vaultKey);
  const studentCode = decryptRoleConnectionPassword(cfg, 'student', reg.vaultKey);
  assert.ok(teacherCode && teacherCode.startsWith('TCH-'));
  assert.ok(studentCode && studentCode.startsWith('STU-'));
  assert.notEqual(teacherCode, studentCode);

  // Two different teachers share the exact same Teacher Connection Password; Student code is rejected for teachers
  assert.equal(verifyRoleConnectionPassword(cfg, 'teacher', teacherCode!).ok, true);
  assert.equal(verifyRoleConnectionPassword(cfg, 'teacher', studentCode!).ok, false);
  assert.equal(verifyRoleConnectionPassword(cfg, 'teacher', '').ok, false);

  // Students pass with Student Connection Password and fail with Teacher Connection Password
  assert.equal(verifyRoleConnectionPassword(cfg, 'student', studentCode!).ok, true);
  assert.equal(verifyRoleConnectionPassword(cfg, 'student', teacherCode!).ok, false);

  // Rotating Director Master Password keeps role connection passwords readable with new vaultKey
  const customCfg = setRoleConnectionPassword(cfg, 'teacher', 'TEACH-SHARED-77', reg.vaultKey);
  const rotated = rotateDirectorPassword(
    { ...reg.db, securityConfig: customCfg },
    reg.director.id,
    reg.vaultKey,
    'MasterPass#2'
  );
  assert.equal(
    decryptRoleConnectionPassword(rotated.db.securityConfig, 'teacher', rotated.newVaultKey),
    'TEACH-SHARED-77'
  );
  assert.equal(verifyRoleConnectionPassword(rotated.db.securityConfig, 'teacher', 'TEACH-SHARED-77').ok, true);
});

test('teacher receives students by timetable period + assigned classes and student sees strictly self-only data', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  // Create a teacher assigned explicitly to Class 5, plus a timetable period in Class 9
  const teacher = createUserRecord({
    id: 'USR-TCH-TEST',
    username: 'tariq_t',
    password: 'Password#1',
    role: 'teacher',
    name: 'Ustad Tariq',
    classes: ['Class 5'],
  });
  const dbWithPeriod = {
    ...db,
    users: [...db.users, teacher],
    students: [
      ...db.students,
      {
        id: 'STU-C9',
        rollNo: '901',
        name: 'Bilal Class9',
        guardian: 'Khan',
        className: 'Class 9',
        phone: '0300-1111111',
        dob: '2010-01-01',
        date: '2026-01-01',
        gender: 'Male',
        status: 'Active' as const,
        address: 'Mingora',
      },
      {
        id: 'STU-C10',
        rollNo: '1001',
        name: 'Other Class10',
        guardian: 'Ali',
        className: 'Class 10',
        phone: '0300-2222222',
        dob: '2009-01-01',
        date: '2026-01-01',
        gender: 'Male',
        status: 'Active' as const,
        address: 'Saidu',
      },
    ],
    timetable: [
      ...(db.timetable || []),
      {
        id: 'TT-P9',
        day: 'Monday' as const,
        period: 2,
        className: 'Class 9',
        subject: 'Physics',
        teacherId: 'USR-TCH-TEST',
        teacherName: 'Ustad Tariq',
      },
    ],
  };

  const allowedClasses = getTeacherAllowedClasses(dbWithPeriod, teacher);
  assert.deepEqual(allowedClasses.sort(), ['Class 5', 'Class 9']);

  const teacherScoped = filterDatabaseByInstitutionLevel(dbWithPeriod, teacher, 'all');
  assert.ok(teacherScoped.students.some((s) => s.id === 'STU-C9'));
  assert.equal(teacherScoped.students.some((s) => s.id === 'STU-C10'), false);
  assert.equal(teacherScoped.fees.length, 0);

  // Student sees strictly their own 1 record and zero other students
  const stuUser = createUserRecord({
    id: 'USR-STU-C9',
    username: 'bilal9',
    password: 'Password#1',
    role: 'student',
    name: 'Bilal Class9',
    studentId: 'STU-C9',
  });
  const studentScoped = filterDatabaseByInstitutionLevel(dbWithPeriod, stuUser, 'all');
  assert.equal(studentScoped.students.length, 1);
  assert.equal(studentScoped.students[0].id, 'STU-C9');
  assert.equal(visibleStudentsForUser(dbWithPeriod, stuUser).length, 1);
});

test('canManageDirectorInEnvironment restricts Director accounts to Desktop Software and allows Haversine geofence + offline QR generation', async () => {
  assert.equal(canManageDirectorInEnvironment(true), true);
  assert.equal(canManageDirectorInEnvironment(false), false);

  const samePoint = haversineDistanceMeters(34.7717, 72.3602, 34.7717, 72.3602);
  assert.equal(samePoint, 0);

  const lock = { enabled: true, lat: 34.7717, lng: 72.3602, radiusMeters: 250, label: 'Mingora Campus' };
  assert.equal(checkCampusGeofence(lock, { lat: 34.7720, lng: 72.3605 }).ok, true);
  assert.equal(checkCampusGeofence(lock, { lat: 34.7900, lng: 72.3900 }).ok, false);
  assert.equal(checkCampusGeofence(lock, null).ok, false);
  assert.equal(checkCampusGeofence({ ...lock, enabled: false }, null).ok, true);

  const svg = await generateOfflineQrSvg('http://192.168.137.1:3000');
  assert.ok(svg.includes('<svg') && svg.includes('</svg>'));
});

test('queryLocalAssistant resolves full Student Profile, Roll No, Class Report (DIT & grade), Roman Urdu & disambiguation', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const director = db.users.find((u) => u.role === 'director')!;
  const today = todayISO();

  // Add a DIT class + two students sharing surname/first token to exercise disambiguation & DIT alias
  db.classes = Array.from(new Set([...db.classes, 'DIT First Year']));
  db.feeStructures = [
    ...db.feeStructures.filter((r) => r.name.toLowerCase() !== 'dit first year'),
    { id: 'FS-DIT1', name: 'DIT First Year', tuitionFee: 22000, transportFee: 1500, examFee: 2000, libraryFee: 500 },
  ];
  db.students.push(
    {
      id: 'STU-DIT-1',
      rollNo: '77',
      name: 'Hamza Khan',
      guardian: 'Rashid Khan',
      className: 'DIT First Year',
      phone: '0300-7777771',
      dob: '2006-02-10',
      date: '2026-09-01',
      gender: 'Male',
      status: 'Active',
      address: 'Mingora',
    },
    {
      id: 'STU-C5-ABS',
      rollNo: '55',
      name: 'Zara Khan',
      guardian: 'Nadeem Khan',
      className: 'Class 5',
      phone: '0300-5555551',
      dob: '2014-05-12',
      date: '2026-04-01',
      gender: 'Female',
      status: 'Active',
      address: 'Saidu Sharif',
    }
  );
  db.attendance.push({
    id: 'ATT-ZARA-TODAY',
    studentId: 'STU-C5-ABS',
    date: today,
    className: 'Class 5',
    status: 'Absent',
  });

  // 1. Exact student name -> full connected profile card
  const ayeshaProf = queryLocalAssistant(db, director, 'Ayesha Khan');
  assert.equal(ayeshaProf.mode, 'student-profile');
  assert.equal(ayeshaProf.studentProfiles.length, 1);
  assert.equal(ayeshaProf.studentProfiles[0].student.id, 'STU-1001');
  assert.equal(ayeshaProf.studentProfiles[0].feeSummary?.due, 7500);
  assert.ok(ayeshaProf.studentProfiles[0].payments.length >= 1);
  assert.ok(ayeshaProf.studentProfiles[0].results.length >= 1);

  // 2. Roll number lookup
  const byRoll = queryLocalAssistant(db, director, 'Roll 77');
  assert.equal(byRoll.mode, 'student-profile');
  assert.equal(byRoll.studentProfiles[0].student.name, 'Hamza Khan');

  // 3. Class normalization ("grade 5" / "5th" -> "Class 5") + absent student names
  const class5 = queryLocalAssistant(db, director, 'show 5th grade report');
  assert.equal(class5.mode, 'class-report');
  assert.equal(class5.classReport?.className, 'Class 5');
  assert.ok(class5.classReport?.todayAttendance.absentNames.includes('Zara Khan'));
  assert.ok((class5.classReport?.students.length || 0) >= 2);

  // 4. DIT alias ("DIT 1st Year" -> "DIT First Year") + fee rates
  const ditReport = queryLocalAssistant(db, director, 'DIT 1st year kitni fee hai');
  assert.equal(ditReport.mode, 'class-report');
  assert.equal(ditReport.classReport?.className, 'DIT First Year');
  assert.ok(ditReport.bullets.some((b) => b.includes('22,000') || b.includes('22000')));

  // 5. Partial disambiguation on "Khan"
  const multiKhan = queryLocalAssistant(db, director, 'Khan');
  assert.equal(multiKhan.mode, 'disambiguation');
  assert.ok(multiKhan.disambiguation.length >= 2);

  // 6. Roman Urdu attendance + greeting
  const urAtt = queryLocalAssistant(db, director, 'aaj kitne hazir hain');
  assert.equal(urAtt.mode, 'summary');
  assert.ok(urAtt.title.includes("Today's Attendance"));

  const salam = queryLocalAssistant(db, director, 'Assalam o Alaikum');
  assert.ok(salam.title.includes('Wa alaikum assalam'));
});

test('queryLocalAssistant and buildAssistantCloudContext strictly isolate Student self data and Teacher class/no-fee scope', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const studentUser = db.users.find((u) => u.role === 'student')!; // linked to STU-1001 Ayesha Khan
  const teacherUser = db.users.find((u) => u.role === 'teacher')!;

  // Student asking about another student's name or roll cannot see them
  const stuQueryOther = queryLocalAssistant(db, studentUser, 'STU-1002');
  assert.equal(stuQueryOther.studentProfiles.length, 0);
  assert.equal(stuQueryOther.matchedStudents.every((s) => s.id === 'STU-1001'), true);

  const stuCtx = buildAssistantCloudContext(db, studentUser, 'My results');
  assert.ok(stuCtx.includes('Ayesha Khan'));
  assert.equal(stuCtx.includes('STU-1002'), false);
  assert.equal(stuCtx.includes('Top Pending Balances'), false);

  // Teacher asking about fees is restricted & cloud context hides fees
  const teacherFeeQuery = queryLocalAssistant(db, teacherUser, 'pending fees baqaya');
  assert.equal(teacherFeeQuery.mode, 'restricted');
  const teacherCtx = buildAssistantCloudContext(db, teacherUser, 'Class 5');
  assert.ok(teacherCtx.includes('Restricted for this role'));
  assert.equal(teacherCtx.includes('PendingDue='), false);
});

test('normalizeVoiceSessionError eliminates truncated Unexpected server response strings and buildOfflineVoiceSpokenSummary respects role privacy', () => {
  const blankErr = normalizeVoiceSessionError('');
  assert.ok(blankErr.includes('100% Free Offline Voice Search'));

  const truncatedErr = normalizeVoiceSessionError('Unexpected server response:');
  assert.equal(truncatedErr.endsWith(':'), false);
  assert.ok(truncatedErr.includes('100% Free Offline Voice Search'));

  const http403 = normalizeVoiceSessionError('Unexpected server response: 403');
  assert.ok(http403.includes('HTTP 403'));

  const http503 = normalizeVoiceSessionError('Unexpected server response: 503');
  assert.ok(http503.includes('HTTP 503'));

  const passthrough = normalizeVoiceSessionError('Microphone permission denied by browser.');
  assert.equal(passthrough, 'Microphone permission denied by browser.');

  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const director = db.users.find((u) => u.role === 'director')!;
  const teacher = db.users.find((u) => u.role === 'teacher')!;

  const dirProf = queryLocalAssistant(db, director, 'Ayesha Khan');
  const dirSpoken = buildOfflineVoiceSpokenSummary(dirProf);
  assert.ok(dirSpoken.includes('Ayesha Khan'));
  assert.ok(dirSpoken.includes('Remaining fee'));

  const tchProf = queryLocalAssistant(db, teacher, 'Ayesha Khan');
  const tchSpoken = buildOfflineVoiceSpokenSummary(tchProf);
  assert.ok(tchSpoken.includes('Ayesha Khan'));
  assert.equal(tchSpoken.includes('Remaining fee'), false);
});

test('multi-user cloud roles (admin, accountant, receptionist, and teacher explicit fees permission) enforce strict permissions and data scope', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const admin = createUserRecord({
    id: 'USR-ADM-1',
    username: 'sysadmin',
    password: 'StrongPassword!99',
    role: 'admin',
    name: 'System Admin',
  });
  const accountant = createUserRecord({
    id: 'USR-ACC-1',
    username: 'acc1',
    password: 'StrongPassword!99',
    role: 'accountant',
    name: 'Campus Accountant',
  });
  const receptionist = createUserRecord({
    id: 'USR-REC-1',
    username: 'rec1',
    password: 'StrongPassword!99',
    role: 'receptionist',
    name: 'Front Desk Receptionist',
  });
  const teacherWithFees = createUserRecord({
    id: 'USR-TCH-FEE',
    username: 't_fees',
    password: 'StrongPassword!99',
    role: 'teacher',
    name: 'Prof. Usman Ali',
    classes: ['Class 5'],
    permissions: ['fees'],
  });

  assert.equal(canUser(admin, 'users'), true);
  assert.equal(canUser(admin, 'dataSettings'), true);
  assert.equal(canUser(admin, 'delete'), true);

  assert.equal(canUser(accountant, 'fees'), true);
  assert.equal(canUser(accountant, 'payroll'), true);
  assert.equal(canUser(accountant, 'delete'), false);
  assert.equal(canUser(accountant, 'users'), false);
  assert.equal(canAccessSection(accountant, 'fees'), true);
  assert.equal(canAccessSection(accountant, 'dataSettings'), false);

  assert.equal(canUser(receptionist, 'admissions'), true);
  assert.equal(canUser(receptionist, 'editStudents'), true);
  assert.equal(canUser(receptionist, 'markAttendance'), true);
  assert.equal(canUser(receptionist, 'fees'), false);
  assert.equal(canUser(receptionist, 'delete'), false);
  assert.equal(canAccessSection(receptionist, 'fees'), false);

  const receptionistScoped = filterDatabaseByInstitutionLevel(db, receptionist, 'all');
  assert.equal(receptionistScoped.fees.length, 0);
  assert.equal(receptionistScoped.salaryRecords.length, 0);
  assert.equal(visibleStudentsForUser(db, receptionist).length, db.students.length);

  assert.equal(canUser(teacherWithFees, 'fees'), true);
  assert.equal(canUser(teacherWithFees, 'payroll'), false);
  assert.equal(canAccessSection(teacherWithFees, 'fees'), true);
  const teacherScoped = filterDatabaseByInstitutionLevel(db, teacherWithFees, 'all');
  assert.ok(teacherScoped.fees.length >= 1);
  assert.ok(teacherScoped.fees.every((f) => teacherScoped.students.some((s) => s.id === f.studentId)));
});

test('strict School workspace isolation locks level, excludes FSc/DIT/BS/PhD seeds and hubs, and keeps promotions inside school', () => {
  assert.equal(resolveEffectiveInstitutionLevel('school', 'university', 'college'), 'school');
  assert.equal(resolveEffectiveInstitutionLevel('college', 'school', 'all'), 'college');
  assert.equal(resolveEffectiveInstitutionLevel('university', 'school', 'school'), 'university');
  assert.equal(resolveEffectiveInstitutionLevel('all', 'college', 'school'), 'college');
  assert.equal(resolveEffectiveInstitutionLevel('all', null, 'school'), 'school');

  assert.equal(isClassInInstitutionLevel('Class 10', 'school'), true);
  assert.equal(isClassInInstitutionLevel('Class 11', 'school'), true);
  assert.equal(isClassInInstitutionLevel('Class 11 (FSc / FA / ICS / ICom)', 'school'), false);
  assert.equal(isClassInInstitutionLevel('A-Level (AS / A2)', 'school'), false);
  assert.equal(isClassInInstitutionLevel('DIT First Year', 'school'), false);
  assert.equal(isClassInInstitutionLevel('BS Computer Science', 'school'), false);
  assert.equal(isClassInInstitutionLevel('PhD (Doctorate)', 'school'), false);

  const schoolSeed = createSeedDB(new Date('2026-11-16T10:00:00'), {
    directorRegistered: true,
    institutionLevel: 'school',
  });
  assert.equal(schoolSeed.students.some((s) => /dit|fsc|bs|phd/i.test(s.className)), false);
  assert.equal(schoolSeed.admissions.some((a) => /dit|fsc|bs|phd/i.test(a.className)), false);

  const director = schoolSeed.users.find((u) => u.role === 'director')!;
  const hubDb: AcademyDB = {
    ...schoolSeed,
    homeworkAssignments: [
      {
        id: 'HW-1',
        title: 'Math',
        className: 'Class 5',
        subject: 'Math',
        dueDate: '2026-11-20',
        maxPoints: 20,
        description: '',
        status: 'Active',
        teacherName: 'Dir',
        submittedStudentIds: [],
        createdAt: '2026-11-16',
      },
      {
        id: 'HW-2',
        title: 'Algo',
        className: 'BS Computer Science',
        subject: 'CS',
        dueDate: '2026-11-20',
        maxPoints: 20,
        description: '',
        status: 'Active',
        teacherName: 'Dir',
        submittedStudentIds: [],
        createdAt: '2026-11-16',
      },
    ],
    syllabusUnits: [
      {
        id: 'SYL-1',
        className: 'Class 8',
        subject: 'Science',
        unitTitle: 'Unit 1',
        chapters: 'Ch 1-5',
        targetDate: '2026-12-01',
        completedPct: 40,
        status: 'In Progress',
        teacherName: 'Dir',
        updatedAt: '2026-11-16',
      },
      {
        id: 'SYL-2',
        className: 'DIT First Year',
        subject: 'IT',
        unitTitle: 'Unit 1',
        chapters: 'Ch 1-5',
        targetDate: '2026-12-01',
        completedPct: 40,
        status: 'In Progress',
        teacherName: 'Dir',
        updatedAt: '2026-11-16',
      },
    ],
    issuedCertificates: [
      {
        id: 'CRT-1',
        studentId: 'STU-1001',
        studentName: 'Ayesha',
        className: 'Class 5',
        certType: 'Character Certificate',
        issueDate: '2026-11-16',
        serialNo: 'BFA-1',
        remarks: '',
      },
      {
        id: 'CRT-2',
        studentId: 'STU-PHD',
        studentName: 'Zain',
        className: 'PhD (Doctorate)',
        certType: 'Character Certificate',
        issueDate: '2026-11-16',
        serialNo: 'BFA-2',
        remarks: '',
      },
    ],
    promotionHistory: [
      { id: 'PRM-1', studentId: 'STU-1001', studentName: 'Ayesha', fromClass: 'Class 4', toClass: 'Class 5', academicYear: '2026-2027', promotedAt: '2026-04-01', mode: 'manual' },
      { id: 'PRM-2', studentId: 'STU-BS', studentName: 'Ali', fromClass: 'BS Semester 1', toClass: 'BS Semester 2', academicYear: '2026-2027', promotedAt: '2026-04-01', mode: 'manual' },
    ],
  };

  const filtered = filterDatabaseByInstitutionLevel(hubDb, director, 'school');
  assert.deepEqual((filtered.homeworkAssignments ?? []).map((h) => h.id), ['HW-1']);
  assert.deepEqual((filtered.syllabusUnits ?? []).map((u) => u.id), ['SYL-1']);
  assert.deepEqual((filtered.issuedCertificates ?? []).map((c) => c.id), ['CRT-1']);
  assert.deepEqual((filtered.promotionHistory ?? []).map((p) => p.id), ['PRM-1']);

  assert.equal(getNextClassForPromotion('Class 10 (Matric / O-Level II)', schoolSeed.classes, 'school'), 'Class 11');
  assert.equal(getNextClassForPromotion('Class 10', schoolSeed.classes, 'school'), 'Class 11');
  assert.equal(getNextClassForPromotion('Class 12', schoolSeed.classes, 'school'), 'Graduated / Alumni');
});

test('custom timetable periods such as Break Time persist, sort, and do not clash with Period 1', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const initialPeriods = getTimetablePeriods(db);
  assert.equal(initialPeriods.length, 8);

  const breakDef = resolveTimetablePeriodSelection(initialPeriods, 'Break Time');
  assert.equal(breakDef.key, 'break_time');
  assert.equal(breakDef.label, 'Break Time');
  assert.equal(breakDef.defaultType, 'break');
  assert.equal(breakDef.order, 9);

  // Conflict detector uses periodKey || String(period), so Break Time on Monday for Class 5 does NOT clash with Period 1
  const breakEntry = {
    day: 'Monday' as const,
    period: breakDef.order,
    periodKey: breakDef.key,
    periodLabel: breakDef.label,
    className: 'Class 5',
    teacherId: 'STF-1001',
    teacherName: 'Prof. Usman Ali',
    entryType: 'break' as const,
  };
  assert.equal(findTimetableConflict(db.timetable, breakEntry), null);

  const dbWithBreak = {
    ...db,
    timetablePeriods: [...initialPeriods, breakDef],
    timetable: [...db.timetable, { id: 'TT-BRK', subject: 'Break', ...breakEntry }],
  };
  const mergedPeriods = getTimetablePeriods(dbWithBreak);
  assert.ok(mergedPeriods.some((p) => p.key === 'break_time' && p.label === 'Break Time'));
});

test('assignSequentialRollNumbersAllClasses restarts from 1 per class AND per academic year (2025 -> 2026)', () => {
  const classes = ['Class 1', 'Class 5', 'Class 9', 'BS CS'];
  const sample = Array.from({ length: 80 }, (_, i) => {
    const year = i < 40 ? '2025' : '2026';
    return {
      id: `STU-${String(i + 1).padStart(3, '0')}`,
      rollNo: i % 5 === 0 ? '' : '99',
      name: `Student ${String(i + 1).padStart(3, '0')}`,
      guardian: `Father ${i + 1}`,
      className: classes[i % 4],
      phone: '0300-0000000',
      dob: '2012-01-01',
      date: `${year}-04-01`,
      academicYear: year,
      gender: i % 2 === 0 ? 'Male' : 'Female',
      status: 'Active' as const,
      address: 'Campus',
    };
  });
  const updated = assignSequentialRollNumbersAllClasses(sample, 1);
  assert.equal(updated.length, 80);

  // Each (className, year) has 10 students and MUST be numbered strictly 1..10
  for (const year of ['2025', '2026']) {
    for (const cls of classes) {
      const cohortRolls = updated
        .filter((s) => s.className === cls && s.academicYear === year)
        .map((s) => Number(s.rollNo))
        .sort((a, b) => a - b);
      assert.deepEqual(cohortRolls, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    }
  }
});

test('getEducationLevelFeatures isolates School, College, and University capabilities cleanly', () => {
  const school = getEducationLevelFeatures('school');
  assert.equal(school.showGpa, false);
  assert.equal(school.showSwatBoardDmc, true);
  assert.equal(school.showPtmOption, true);
  assert.equal(school.showHomeworkTerm, true);

  const college = getEducationLevelFeatures('college');
  assert.equal(college.showGpa, true);
  assert.equal(college.showSwatBoardDmc, true);
  assert.equal(college.showPtmOption, false);

  const university = getEducationLevelFeatures('university');
  assert.equal(university.showGpa, true);
  assert.equal(university.showSwatBoardDmc, false);
  assert.equal(university.dmcShortLabel, 'Transcript');
  assert.equal(university.showPtmOption, false);
});

test('computeBatchDayStats and buildFeeSummaryMap match computeDayStats and compactDbForStorage trims bloat', () => {
  const now = new Date('2026-11-16T10:00:00');
  const db = createSeedDB(now, { directorRegistered: true });
  const director = db.users.find((u) => u.role === 'director')!;
  const dates = ['2026-10-15', '2026-11-01', todayISO(now), '2026-12-01'];

  const batch = computeBatchDayStats(db, director, dates);
  for (const d of dates) {
    assert.deepEqual(batch[d], computeDayStats(db, director, d));
  }

  const feeMap = buildFeeSummaryMap(db);
  for (const s of db.students) {
    assert.deepEqual(feeMap.get(s.id), calculateFeeSummary(db, s.id));
  }

  const bloated: AcademyDB = {
    ...db,
    students: db.students.map((s) => ({ ...s, photo: '', customFields: {} })),
    securityLogs: Array.from({ length: 120 }, (_, i) => ({
      id: `L-${i}`,
      timestamp: '2026-11-01',
      actor: 'Admin',
      role: 'director' as const,
      action: 'Check',
      status: 'success' as const,
    })),
    restorePoints: Array.from({ length: 12 }, (_, i) => ({
      id: `RP-${i}`,
      label: `Snap ${i}`,
      createdAt: 1730000000000 + i,
      snapshot: '{}',
    })),
  };
  const compacted = compactDbForStorage(bloated);
  assert.equal(compacted.securityLogs.length, 60);
  assert.equal(compacted.restorePoints.length, 5);
  assert.equal('photo' in compacted.students[0], false);
  assert.equal('customFields' in compacted.students[0], false);
});











