import test from 'node:test';
import assert from 'node:assert/strict';
import { computeClassMeritLeaderboard, computeSyllabusSummary, gpaFromPct } from './academicsExtras.ts';
import type { Exam, ResultRecord, Student, SyllabusUnit } from '../types/academy.ts';

test('gpaFromPct maps percentage thresholds accurately to 4.0 scale', () => {
  assert.equal(gpaFromPct(92), 4.0);
  assert.equal(gpaFromPct(85), 4.0);
  assert.equal(gpaFromPct(81), 3.7);
  assert.equal(gpaFromPct(72), 3.0);
  assert.equal(gpaFromPct(55), 2.0);
  assert.equal(gpaFromPct(42), 1.0);
  assert.equal(gpaFromPct(32), 0.0);
});

test('computeClassMeritLeaderboard sorts scores and assigns tie-aware ranks', () => {
  const students: Student[] = [
    { id: 'S1', rollNo: '101', name: 'Ayesha', guardian: 'Khan', className: 'Class 9', phone: '0300', dob: '', date: '2026-01-01', gender: 'Female', status: 'Active', address: '', photo: '' },
    { id: 'S2', rollNo: '102', name: 'Bilal', guardian: 'Tariq', className: 'Class 9', phone: '0301', dob: '', date: '2026-01-01', gender: 'Male', status: 'Active', address: '', photo: '' },
    { id: 'S3', rollNo: '103', name: 'Hamza', guardian: 'Ali', className: 'Class 9', phone: '0302', dob: '', date: '2026-01-01', gender: 'Male', status: 'Active', address: '', photo: '' },
    { id: 'S4', rollNo: '104', name: 'Zara', guardian: 'Noor', className: 'Class 8', phone: '0303', dob: '', date: '2026-01-01', gender: 'Female', status: 'Active', address: '', photo: '' },
  ];
  const exams: Exam[] = [
    { id: 'EX1', name: 'Mid Term', className: 'Class 9', subject: 'All', date: '2026-05-01', totalMarks: 100, status: 'Completed', subjects: [] },
  ];
  const results: ResultRecord[] = [
    { id: 'R1', studentId: 'S1', examId: 'EX1', date: '2026-05-01', marks: 90, totalMarks: 100, grade: 'A+', subjectMarks: [] },
    { id: 'R2', studentId: 'S2', examId: 'EX1', date: '2026-05-01', marks: 90, totalMarks: 100, grade: 'A+', subjectMarks: [] },
    { id: 'R3', studentId: 'S3', examId: 'EX1', date: '2026-05-01', marks: 35, totalMarks: 100, grade: 'F', subjectMarks: [] },
    { id: 'R4', studentId: 'S4', examId: 'EX1', date: '2026-05-01', marks: 95, totalMarks: 100, grade: 'A+', subjectMarks: [] },
  ];

  const class9Board = computeClassMeritLeaderboard(students, results, exams, { className: 'Class 9' });
  assert.equal(class9Board.length, 3);
  assert.equal(class9Board[0].rank, 1);
  assert.equal(class9Board[1].rank, 1);
  assert.equal(class9Board[2].rank, 3);
  assert.equal(class9Board[0].gpa, 4.0);
  assert.equal(class9Board[2].passed, false);
});

test('computeSyllabusSummary aggregates unit completion across classes', () => {
  const units: SyllabusUnit[] = [
    { id: 'U1', className: 'Class 5', subject: 'Math', unitTitle: 'Fractions', chapters: 'Ch 1-2', targetDate: '2026-06-01', completedPct: 100, status: 'Completed', teacherName: 'Usman', updatedAt: '2026-05-01' },
    { id: 'U2', className: 'Class 5', subject: 'Science', unitTitle: 'Matter', chapters: 'Ch 3', targetDate: '2026-06-15', completedPct: 50, status: 'In Progress', teacherName: 'Usman', updatedAt: '2026-05-01' },
    { id: 'U3', className: 'Class 8', subject: 'Physics', unitTitle: 'Optics', chapters: 'Ch 4', targetDate: '2026-07-01', completedPct: 0, status: 'Not Started', teacherName: 'Sara', updatedAt: '2026-05-01' },
  ];
  const all = computeSyllabusSummary(units);
  assert.equal(all.totalUnits, 3);
  assert.equal(all.completedUnits, 1);
  assert.equal(all.inProgressUnits, 1);
  assert.equal(all.notStartedUnits, 1);
  assert.equal(all.avgCompletionPct, 50);

  const c5 = computeSyllabusSummary(units, 'Class 5');
  assert.equal(c5.totalUnits, 2);
  assert.equal(c5.avgCompletionPct, 75);
});
