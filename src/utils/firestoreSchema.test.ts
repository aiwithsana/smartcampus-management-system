import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLUEPRINT_MAX_LENGTHS,
  buildAttendanceDocId,
  buildRollLockKey,
  computeQuotaSnapshot,
  diffCollectionRecords,
  findDuplicateStudentRoll,
  normalizeBlueprintDate,
  normalizeBlueprintId,
  sanitizeExpensePayload,
  sanitizeFeePayload,
  sanitizeStudentPayload,
} from './firestoreSchema';

test('normalizeBlueprintId rejects path traversal and enforces length + pattern', () => {
  const safe = normalizeBlueprintId('../../evil/student?foo=bar', 'STU');
  assert.match(safe, /^[a-zA-Z0-9_\-]+$/);
  assert.ok(safe.length <= BLUEPRINT_MAX_LENGTHS.id);
});

test('sanitizeStudentPayload clamps strings, drops data-URI photos blobs, and keeps server timestamps', () => {
  const longName = 'A'.repeat(300);
  const doc = sanitizeStudentPayload(
    {
      id: 'STU-101',
      rollNo: '101',
      name: longName,
      guardian: 'Tariq Khan',
      className: 'Class 9',
      phone: '0300-1234567',
      dob: '2010-05-01',
      date: '2026-09-01',
      gender: 'Male',
      status: 'Active',
      address: 'Mingora Swat',
      photo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
    },
    'SCH-MAIN',
    'USR-ADMIN',
    { createdAt: 'TS_SERVER', updatedAt: 'TS_SERVER' }
  );

  assert.equal(doc.id, 'STU-101');
  assert.equal(doc.name.length, BLUEPRINT_MAX_LENGTHS.name);
  assert.equal(doc.photoUrl, undefined);
  assert.equal(doc.createdAt, 'TS_SERVER');
  assert.equal(doc.updatedBy, 'USR-ADMIN');
});

test('buildAttendanceDocId and buildRollLockKey create deterministic conflict-free keys', () => {
  assert.equal(buildAttendanceDocId('2026-12-09', 'STU-01'), 'ATT_2026-12-09_STU-01');
  assert.equal(buildRollLockKey(' 009/A '), 'ROLL_009_a');
  assert.equal(normalizeBlueprintDate('bad-date').length, 10);
});

test('findDuplicateStudentRoll detects duplicate roll numbers case-insensitively', () => {
  const list = [
    { id: 'STU-1', rollNo: 'A-12' },
    { id: 'STU-2', rollNo: 'B-05' },
  ];
  assert.equal(findDuplicateStudentRoll(list, ' a-12 ')?.id, 'STU-1');
  assert.equal(findDuplicateStudentRoll(list, 'a-12', 'STU-1'), null);
});

test('sanitizeFeePayload and sanitizeExpensePayload enforce non-negative amounts and valid enums', () => {
  const fee = sanitizeFeePayload(
    {
      id: 'FEE-1',
      receiptNo: 'R-900',
      studentId: 'STU-1',
      type: 'Tuition',
      amount: -500,
      date: '2026-12-01',
      method: 'Cash',
      status: 'Paid',
      notes: 'Cleared',
    },
    'SCH-MAIN',
    'USR-ACC',
    { createdAt: 'TS', updatedAt: 'TS' },
    'Class 9'
  );
  assert.equal(fee.amount, 0);
  assert.equal(fee.className, 'Class 9');

  const exp = sanitizeExpensePayload(
    {
      id: 'EXP-1',
      title: 'Electricity Bill',
      category: 'Utilities',
      amount: 14500,
      date: '2026-12-01',
      status: 'Approved',
    },
    'SCH-MAIN',
    'USR-ACC',
    { createdAt: 'TS', updatedAt: 'TS' }
  );
  assert.equal(exp.amount, 14500);
  assert.equal(exp.status, 'Approved');
});

test('diffCollectionRecords returns only modified/new/deleted docs to conserve Firestore writes', () => {
  const prev = [
    { id: '1', val: 'a' },
    { id: '2', val: 'b' },
    { id: '3', val: 'c' },
  ];
  const next = [
    { id: '1', val: 'a' },
    { id: '2', val: 'b-edited' },
    { id: '4', val: 'd' },
  ];
  const diff = diffCollectionRecords(prev, next);
  assert.deepEqual(diff.upserts, [
    { id: '2', val: 'b-edited' },
    { id: '4', val: 'd' },
  ]);
  assert.deepEqual(diff.deletes, ['3']);
});

test('computeQuotaSnapshot flags nearLimit at >= 75% of free daily allowance', () => {
  const safe = computeQuotaSnapshot({ dayKey: '2026-12-09', reads: 1000, writes: 500, realtimeUpdates: 500 });
  assert.equal(safe.nearLimit, false);

  const warn = computeQuotaSnapshot({ dayKey: '2026-12-09', reads: 38000, writes: 100, realtimeUpdates: 100 });
  assert.equal(warn.nearLimit, true);
  assert.ok(warn.maxPct >= 75);

  const writeWarn = computeQuotaSnapshot({ dayKey: '2026-12-09', reads: 500, writes: 16000, realtimeUpdates: 100 });
  assert.equal(writeWarn.nearLimit, true);
  assert.equal(writeWarn.writesPct, 80);
});
