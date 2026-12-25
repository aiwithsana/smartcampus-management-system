import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import type {
  CustomFieldsMap,
  DynamicFieldDefinition,
  DynamicFieldType,
  TableSchemaKey,
} from '../types/academy';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import {
  DYNAMIC_FIELD_TYPE_LABELS,
  buildDefaultCustomFieldValues,
  coerceCustomFieldValue,
  formatDynamicFieldValue,
  normalizeFieldDefinition,
} from '../utils/dynamicFields';
import { SmartInput, SmartSelect, SmartTextarea } from './SmartFields';

export interface TableFieldsManagerButtonProps {
  tableKey: TableSchemaKey;
  tableLabel: string;
  compact?: boolean;
  className?: string;
}

export const TableFieldsManagerButton: React.FC<TableFieldsManagerButtonProps> = ({
  tableKey,
  tableLabel,
  compact = false,
  className = '',
}) => {
  const ctx = useDynamicSchemaOptional();
  const [open, setOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [type, setType] = useState<DynamicFieldType>('text');
  const [optionsText, setOptionsText] = useState('');
  const [defaultValue, setDefaultValue] = useState('');
  const [placeholder, setPlaceholder] = useState('');
  const [required, setRequired] = useState(false);
  const [showInForm, setShowInForm] = useState(true);
  const [showInTable, setShowInTable] = useState(true);

  if (!ctx) return null;

  const fields = ctx.getFieldsForTable(tableKey);

  const resetBuilder = () => {
    setEditingKey(null);
    setLabel('');
    setType('text');
    setOptionsText('');
    setDefaultValue('');
    setPlaceholder('');
    setRequired(false);
    setShowInForm(true);
    setShowInTable(true);
  };

  const startEdit = (f: DynamicFieldDefinition) => {
    setEditingKey(f.key);
    setLabel(f.label);
    setType(f.type);
    setOptionsText((f.options || []).join(', '));
    setDefaultValue(f.defaultValue || '');
    setPlaceholder(f.placeholder || '');
    setRequired(Boolean(f.required));
    setShowInForm(f.showInForm !== false);
    setShowInTable(f.showInTable !== false);
  };

  const handleSaveField = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    const def = normalizeFieldDefinition(
      {
        key: editingKey || undefined,
        label: label.trim(),
        type,
        options:
          type === 'select'
            ? optionsText
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean)
            : undefined,
        defaultValue: defaultValue.trim(),
        placeholder: placeholder.trim(),
        required,
        showInForm,
        showInTable,
      },
      fields.map((f) => f.key)
    );
    ctx.saveFieldForTable(tableKey, def);
    resetBuilder();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 ${className}`}
        title={`Add or manage custom fields for ${tableLabel}`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        <span>{compact ? 'Fields' : '+ Add / Manage Fields'}</span>
        {fields.length > 0 && (
          <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
            {fields.length}
          </span>
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
            <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
              <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Dynamic Custom Fields — {tableLabel}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Add fields of any type to forms, tables, printouts, Excel exports, and cloud sync.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    resetBuilder();
                    setOpen(false);
                  }}
                  aria-label="Close custom fields manager"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSaveField} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Field Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      placeholder="e.g., Blood Group, Bus Fee, Father CNIC"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Field Type
                    </label>
                    <select
                      value={type}
                      onChange={(e) => setType(e.target.value as DynamicFieldType)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    >
                      {(Object.keys(DYNAMIC_FIELD_TYPE_LABELS) as DynamicFieldType[]).map((ft) => (
                        <option key={ft} value={ft}>
                          {DYNAMIC_FIELD_TYPE_LABELS[ft]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {type === 'select' && (
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Dropdown Options (comma-separated — users can also add more later)
                      </label>
                      <input
                        type="text"
                        value={optionsText}
                        onChange={(e) => setOptionsText(e.target.value)}
                        placeholder="e.g., A+, A-, B+, B-, O+, O-, AB+, AB-"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Auto Default / Formula (optional)
                    </label>
                    <input
                      type="text"
                      value={defaultValue}
                      onChange={(e) => setDefaultValue(e.target.value)}
                      placeholder="e.g., {{today}}, {{className}}, {{name}}, 500"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Supports {'{{today}}'}, {'{{year}}'}, {'{{name}}'}, {'{{className}}'}, {'{{rollNo}}'}
                    </p>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Hint / Placeholder
                    </label>
                    <input
                      type="text"
                      value={placeholder}
                      onChange={(e) => setPlaceholder(e.target.value)}
                      placeholder="Optional input hint"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-700">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={required}
                      onChange={(e) => setRequired(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Required field
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={showInForm}
                      onChange={(e) => setShowInForm(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Show in Form
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={showInTable}
                      onChange={(e) => setShowInTable(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Show Column in Table
                  </label>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {editingKey ? 'Update Field' : 'Add Field to Table'}
                  </button>
                  {editingKey && (
                    <button
                      type="button"
                      onClick={resetBuilder}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>
              </form>

              <div className="mt-4">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Configured Custom Fields ({fields.length})
                </h4>
                {fields.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                    No custom fields added to {tableLabel} yet. Create one above and it will automatically appear in the form and table.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {fields.map((f) => (
                      <div
                        key={f.key}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900">
                            {f.label}{' '}
                            <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                              {f.type}
                            </span>
                            {f.required && (
                              <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                Required
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Key: <code className="text-slate-700">{f.key}</code>
                            {f.defaultValue ? ` · Default: ${f.defaultValue}` : ''}
                            {f.options?.length ? ` · Options: ${f.options.join(', ')}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEdit(f)}
                            aria-label={`Edit ${f.label}`}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-blue-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => ctx.deleteFieldForTable(tableKey, f.key)}
                            aria-label={`Delete ${f.label}`}
                            className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export interface DynamicFormFieldsProps {
  tableKey: TableSchemaKey;
  values: CustomFieldsMap;
  onChange: (next: CustomFieldsMap) => void;
  context?: Record<string, string | number | boolean | undefined>;
  columns?: 2 | 3 | 4;
}

export const DynamicFormFields: React.FC<DynamicFormFieldsProps> = ({
  tableKey,
  values,
  onChange,
  context = {},
  columns = 3,
}) => {
  const ctx = useDynamicSchemaOptional();
  const schema = ctx?.getFieldsForTable(tableKey).filter((f) => f.showInForm !== false) || [];

  const contextSig = JSON.stringify(context);
  const schemaSig = JSON.stringify(schema.map((s) => `${s.key}:${s.defaultValue || ''}:${s.type}`));

  useEffect(() => {
    if (!schema.length) return;
    const populated = buildDefaultCustomFieldValues(schema, values, context);
    const changed = Object.keys(populated).some((k) => populated[k] !== values[k]);
    if (changed) {
      onChange(populated);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schemaSig, contextSig]);

  if (!ctx || schema.length === 0) return null;

  const setField = (def: DynamicFieldDefinition, raw: unknown) => {
    const next = { ...(values || {}) };
    const coerced = coerceCustomFieldValue(def, raw);
    if (coerced === undefined) {
      delete next[def.key];
    } else {
      next[def.key] = coerced;
    }
    onChange(next);
  };

  const gridClass =
    columns === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : columns === 4
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  return (
    <div className={`grid gap-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 ${gridClass}`}>
      {schema.map((def) => {
        const cur = values?.[def.key];
        const fieldId = `cf_${tableKey}_${def.key}`;
        return (
          <div key={def.key} className={def.type === 'textarea' ? 'sm:col-span-2' : ''}>
            <label htmlFor={fieldId} className="mb-1 block text-xs font-semibold text-slate-700">
              {def.label}
              {def.required ? ' *' : ''}
            </label>
            {def.type === 'select' ? (
              <SmartSelect
                id={fieldId}
                listKey={`cf_${tableKey}_${def.key}`}
                value={cur !== undefined ? String(cur) : ''}
                required={def.required}
                onChange={(e) => setField(def, e.target.value)}
                onCustomOptionAdded={(newVal) => {
                  const existingOpts = def.options || [];
                  if (!existingOpts.some((o) => o.toLowerCase() === newVal.toLowerCase())) {
                    ctx.saveFieldForTable(tableKey, {
                      ...def,
                      options: [...existingOpts, newVal],
                    });
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              >
                <option value="">Select {def.label}</option>
                {(def.options || []).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </SmartSelect>
            ) : def.type === 'checkbox' ? (
              <label className="flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800">
                <input
                  id={fieldId}
                  type="checkbox"
                  checked={Boolean(cur)}
                  onChange={(e) => setField(def, e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <span>{Boolean(cur) ? 'Yes' : 'No'}</span>
              </label>
            ) : def.type === 'textarea' ? (
              <SmartTextarea
                id={fieldId}
                rows={2}
                required={def.required}
                value={cur !== undefined ? String(cur) : ''}
                onChange={(e) => setField(def, e.target.value)}
                placeholder={def.placeholder || def.label}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            ) : (
              <SmartInput
                id={fieldId}
                type={def.type === 'currency' ? 'number' : def.type}
                step={def.type === 'currency' || def.type === 'number' ? 'any' : undefined}
                required={def.required}
                value={cur !== undefined ? String(cur) : ''}
                onChange={(e) => setField(def, e.target.value)}
                placeholder={def.placeholder || def.label}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            )}
          </div>
        );
      })}
    </div>
  );
};

export const DynamicTableHeaders: React.FC<{
  tableKey: TableSchemaKey;
  thClassName?: string;
}> = ({ tableKey, thClassName = 'px-3 py-2 text-left text-xs font-semibold text-slate-600' }) => {
  const ctx = useDynamicSchemaOptional();
  const cols = ctx?.getFieldsForTable(tableKey).filter((f) => f.showInTable !== false) || [];
  if (cols.length === 0) return null;
  return (
    <>
      {cols.map((col) => (
        <th key={col.key} className={thClassName}>
          {col.label}
        </th>
      ))}
    </>
  );
};

export const DynamicTableCells: React.FC<{
  tableKey: TableSchemaKey;
  customFields?: CustomFieldsMap;
  tdClassName?: string;
}> = ({ tableKey, customFields, tdClassName = 'px-3 py-2 text-xs text-slate-700' }) => {
  const ctx = useDynamicSchemaOptional();
  const cols = ctx?.getFieldsForTable(tableKey).filter((f) => f.showInTable !== false) || [];
  if (cols.length === 0) return null;
  return (
    <>
      {cols.map((col) => (
        <td key={col.key} className={tdClassName}>
          {formatDynamicFieldValue(col, customFields?.[col.key])}
        </td>
      ))}
    </>
  );
};
