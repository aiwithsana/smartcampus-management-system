import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultCustomFieldValues,
  coerceCustomFieldValue,
  evaluateFieldTemplate,
  formatDynamicFieldValue,
  mergeCustomListOptions,
  normalizeFieldDefinition,
  removeTableField,
  slugifyFieldKey,
  upsertTableField,
  validateRequiredCustomFields,
} from './dynamicFields';

test('slugifyFieldKey & normalizeFieldDefinition handle any field type and duplicate key avoidance', () => {
  assert.equal(slugifyFieldKey('Blood Group (A/B/O)'), 'blood_group_a_b_o');

  const f1 = normalizeFieldDefinition({
    label: 'Blood Group',
    type: 'select',
    options: ['A+', 'O+', 'A+', '  B+ '],
    required: true,
    defaultValue: 'O+',
  });
  assert.equal(f1.key, 'blood_group');
  assert.deepEqual(f1.options, ['A+', 'O+', 'B+']);
  assert.equal(f1.showInForm, true);
  assert.equal(f1.showInTable, true);

  const f2 = normalizeFieldDefinition(
    { label: 'Blood Group', type: 'text' },
    [f1.key]
  );
  assert.equal(f2.key, 'blood_group_2');
});

test('evaluateFieldTemplate & buildDefaultCustomFieldValues automate defaults cleanly', () => {
  const todayMatch = evaluateFieldTemplate('{{today}}');
  assert.match(todayMatch, /^\d{4}-\d{2}-\d{2}$/);

  const tag = evaluateFieldTemplate('{{className}}-{{rollNo}}', {
    className: 'Class 5',
    rollNo: '12',
  });
  assert.equal(tag, 'Class 5-12');

  const schema = [
    normalizeFieldDefinition({ key: 'scholarship', label: 'Scholarship', type: 'currency', defaultValue: '1500' }),
    normalizeFieldDefinition({ key: 'badge', label: 'Smart Tag', type: 'text', defaultValue: '{{className}}-{{name}}' }),
    normalizeFieldDefinition({ key: 'bus_ok', label: 'Bus Active', type: 'checkbox', defaultValue: 'true' }),
  ];

  const vals = buildDefaultCustomFieldValues(schema, {}, { className: 'Class 5', name: 'Ayesha' });
  assert.equal(vals.scholarship, 1500);
  assert.equal(vals.badge, 'Class 5-Ayesha');
  assert.equal(vals.bus_ok, true);
});

test('coerceCustomFieldValue, validation, formatting, list merging, and schema CRUD', () => {
  const numDef = normalizeFieldDefinition({ key: 'fee_extra', label: 'Lab Fee', type: 'currency', required: true });
  assert.equal(coerceCustomFieldValue(numDef, '750'), 750);
  assert.equal(coerceCustomFieldValue(numDef, ''), undefined);
  assert.equal(formatDynamicFieldValue(numDef, 750), 'Rs. 750');
  assert.equal(validateRequiredCustomFields([numDef], {}), 'Lab Fee is required.');
  assert.equal(validateRequiredCustomFields([numDef], { fee_extra: 750 }), null);

  const merged = mergeCustomListOptions(['Present', 'Absent'], ['absent', 'Late', 'Half Day']);
  assert.deepEqual(merged, ['Present', 'Absent', 'Late', 'Half Day']);

  const added = upsertTableField({}, 'students', numDef);
  assert.equal(added.students?.length, 1);
  const removed = removeTableField(added, 'students', 'fee_extra');
  assert.equal(removed.students?.length, 0);
});
