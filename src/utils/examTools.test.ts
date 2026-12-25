import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildClassNumberLabels,
  buildExamAttendanceRows,
  buildExamRoomPlacards,
  buildExamSeatingPlan,
} from './examTools.ts';
import type { Student } from '../types/academy';

function makeStudent(overrides: Partial<Student>): Student {
  return {
    id: overrides.id || 'STU-1',
    name: overrides.name || 'Student',
    guardian: overrides.guardian || 'Guardian',
    className: overrides.className || 'Class 1',
    rollNo: overrides.rollNo || '1',
    gender: overrides.gender || 'Male',
    phone: '',
    address: '',
    dob: '',
    date: overrides.date || '2026-01-10',
    status: 'Active',
    ...overrides,
  };
}

test('buildClassNumberLabels resets to #1 for every class and supports fixed custom counts with spare buffer', () => {
  const labels = buildClassNumberLabels({
    classes: ['Class 1', 'Class 2'],
    countMode: 'fixed',
    fixedCountPerClass: 3,
    extraBufferPerClass: 1,
    year: '2026',
    examTitle: 'Final Term',
    roomPrefix: 'Hall',
  });
  assert.equal(labels.length, 8);
  assert.deepEqual(
    labels.filter((l) => l.className === 'Class 1').map((l) => l.labelNo),
    [1, 2, 3, 4]
  );
  assert.deepEqual(
    labels.filter((l) => l.className === 'Class 2').map((l) => l.labelNo),
    [1, 2, 3, 4]
  );
  assert.equal(labels[0].roomLabel, 'Hall 1');
  assert.equal(labels[4].roomLabel, 'Hall 2');
});

test('buildExamSeatingPlan interleaves multiple classes across rows and columns', () => {
  const students = [
    makeStudent({ id: 'A1', name: 'Ali', className: 'Class 1', rollNo: '1' }),
    makeStudent({ id: 'A2', name: 'Sara', className: 'Class 1', rollNo: '2' }),
    makeStudent({ id: 'B1', name: 'Umar', className: 'Class 2', rollNo: '1' }),
    makeStudent({ id: 'B2', name: 'Hina', className: 'Class 2', rollNo: '2' }),
  ];
  const plan = buildExamSeatingPlan({ students, columns: 2, mixClasses: true });
  assert.equal(plan.totalSeats, 4);
  assert.equal(plan.rows.length, 2);
  assert.equal(plan.rows[0][0].className, 'Class 1');
  assert.equal(plan.rows[0][1].className, 'Class 2');
  assert.equal(plan.rows[1][0].className, 'Class 1');
  assert.equal(plan.rows[1][1].className, 'Class 2');
});

test('buildExamRoomPlacards computes roll range 1-N per class', () => {
  const students = [
    makeStudent({ id: 'S1', className: 'Class 5', date: '2026-03-01' }),
    makeStudent({ id: 'S2', className: 'Class 5', date: '2026-03-02' }),
  ];
  const placards = buildExamRoomPlacards({
    classes: ['Class 5', 'Class 6'],
    students,
    exams: [],
    examTitle: 'Mid Term 2026',
    year: '2026',
    roomPrefix: 'Room',
    fallbackCount: 15,
  });
  assert.equal(placards.length, 2);
  assert.equal(placards[0].startNo, 1);
  assert.equal(placards[0].endNo, 2);
  assert.equal(placards[1].startNo, 1);
  assert.equal(placards[1].endNo, 15);
});

test('buildExamAttendanceRows resets serial number to 1 for each class and year', () => {
  const students = [
    makeStudent({ id: 'S1', className: 'Class 1', date: '2025-05-01', rollNo: '1' }),
    makeStudent({ id: 'S2', className: 'Class 1', date: '2025-05-02', rollNo: '2' }),
    makeStudent({ id: 'S3', className: 'Class 1', date: '2026-05-01', rollNo: '1' }),
    makeStudent({ id: 'S4', className: 'Class 2', date: '2026-05-01', rollNo: '1' }),
  ];
  const rows2026 = buildExamAttendanceRows(students, '2026');
  assert.equal(rows2026.length, 2);
  assert.equal(rows2026[0].srNo, 1);
  assert.equal(rows2026[1].srNo, 1);
});
