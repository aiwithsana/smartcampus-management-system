import type {
  CustomFieldsMap,
  DynamicFieldDefinition,
  DynamicFieldType,
  DynamicFieldValue,
  TableSchemaKey,
} from '../types/academy';

export const DYNAMIC_FIELD_TYPE_LABELS: Record<DynamicFieldType, string> = {
  text: 'Text',
  number: 'Number',
  currency: 'Currency (Rs.)',
  date: 'Date',
  time: 'Time',
  select: 'Dropdown List (with Add Option)',
  checkbox: 'Yes / No Checkbox',
  textarea: 'Long Text / Notes',
  email: 'Email',
  tel: 'Phone Number',
  url: 'Link / URL',
};

export function slugifyFieldKey(label: string): string {
  const cleaned = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `field_${Date.now()}`;
}

export function normalizeFieldDefinition(
  input: Partial<DynamicFieldDefinition> & { label: string },
  existingKeys: string[] = []
): DynamicFieldDefinition {
  const label = input.label.trim() || 'Custom Field';
  let key = (input.key || slugifyFieldKey(label)).trim();
  if (!key) key = `field_${Date.now()}`;
  const lowerExisting = new Set(existingKeys.map((k) => k.toLowerCase()));
  if (!input.key && lowerExisting.has(key.toLowerCase())) {
    let suffix = 2;
    while (lowerExisting.has(`${key}_${suffix}`.toLowerCase())) {
      suffix += 1;
    }
    key = `${key}_${suffix}`;
  }
  const type: DynamicFieldType = input.type || 'text';
  const options =
    type === 'select'
      ? Array.from(
          new Set(
            (input.options || [])
              .map((o) => String(o).trim())
              .filter(Boolean)
          )
        )
      : undefined;

  return {
    key,
    label,
    type,
    options,
    required: Boolean(input.required),
    defaultValue: input.defaultValue !== undefined ? String(input.defaultValue) : '',
    placeholder: input.placeholder !== undefined ? String(input.placeholder).trim() : '',
    showInForm: input.showInForm !== false,
    showInTable: input.showInTable !== false,
  };
}

export function evaluateFieldTemplate(
  template: string | undefined,
  context: Record<string, string | number | boolean | undefined> = {}
): string {
  if (!template) return '';
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const timeNow = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const builtIn: Record<string, string> = {
    today,
    date: today,
    time: timeNow,
    year: String(now.getFullYear()),
    month: String(now.getMonth() + 1).padStart(2, '0'),
  };

  return String(template).replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, token: string) => {
    if (token in context && context[token] !== undefined && context[token] !== null) {
      return String(context[token]);
    }
    const lowerToken = token.toLowerCase();
    for (const [k, v] of Object.entries(context)) {
      if (k.toLowerCase() === lowerToken && v !== undefined && v !== null) {
        return String(v);
      }
    }
    if (lowerToken in builtIn) {
      return builtIn[lowerToken];
    }
    return '';
  });
}

export function coerceCustomFieldValue(
  def: DynamicFieldDefinition,
  raw: unknown
): DynamicFieldValue | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (def.type === 'checkbox') {
    if (typeof raw === 'boolean') return raw;
    const s = String(raw).trim().toLowerCase();
    return s === 'true' || s === 'yes' || s === '1' || s === 'on';
  }
  if (def.type === 'number' || def.type === 'currency') {
    if (raw === '') return undefined;
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  }
  const str = String(raw);
  return str === '' ? undefined : str;
}

export function buildDefaultCustomFieldValues(
  schema: DynamicFieldDefinition[] = [],
  existing: CustomFieldsMap = {},
  context: Record<string, string | number | boolean | undefined> = {}
): CustomFieldsMap {
  const next: CustomFieldsMap = { ...(existing || {}) };
  for (const def of schema) {
    if (next[def.key] !== undefined && next[def.key] !== '') continue;
    if (def.type === 'checkbox') {
      if (def.defaultValue) {
        const coerced = coerceCustomFieldValue(def, evaluateFieldTemplate(def.defaultValue, context));
        if (coerced !== undefined) next[def.key] = coerced;
      } else {
        next[def.key] = false;
      }
      continue;
    }
    if (def.defaultValue) {
      const resolved = evaluateFieldTemplate(def.defaultValue, context);
      const coerced = coerceCustomFieldValue(def, resolved);
      if (coerced !== undefined) {
        next[def.key] = coerced;
      }
    }
  }
  return next;
}

export function validateRequiredCustomFields(
  schema: DynamicFieldDefinition[] = [],
  values: CustomFieldsMap = {}
): string | null {
  for (const def of schema) {
    if (!def.required || def.showInForm === false) continue;
    const val = values?.[def.key];
    if (def.type === 'checkbox') continue;
    if (val === undefined || val === null || String(val).trim() === '') {
      return `${def.label} is required.`;
    }
  }
  return null;
}

export function formatDynamicFieldValue(
  def: DynamicFieldDefinition,
  value: DynamicFieldValue | undefined
): string {
  if (value === undefined || value === null || value === '') return '—';
  if (def.type === 'checkbox') return value ? 'Yes' : 'No';
  if (def.type === 'currency') {
    const n = Number(value);
    return Number.isFinite(n) ? `Rs. ${n.toLocaleString()}` : String(value);
  }
  return String(value);
}

export function mergeCustomListOptions(
  defaults: string[],
  persisted: string[] = []
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...defaults, ...persisted]) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(trimmed);
  }
  return out;
}

export function upsertTableField(
  schemas: Partial<Record<TableSchemaKey, DynamicFieldDefinition[]>> | undefined,
  tableKey: TableSchemaKey,
  fieldDef: DynamicFieldDefinition
): Partial<Record<TableSchemaKey, DynamicFieldDefinition[]>> {
  const current = schemas?.[tableKey] || [];
  const idx = current.findIndex((f) => f.key === fieldDef.key);
  const nextList =
    idx >= 0
      ? current.map((f, i) => (i === idx ? fieldDef : f))
      : [...current, fieldDef];
  return {
    ...(schemas || {}),
    [tableKey]: nextList,
  };
}

export function removeTableField(
  schemas: Partial<Record<TableSchemaKey, DynamicFieldDefinition[]>> | undefined,
  tableKey: TableSchemaKey,
  fieldKey: string
): Partial<Record<TableSchemaKey, DynamicFieldDefinition[]>> {
  const current = schemas?.[tableKey] || [];
  return {
    ...(schemas || {}),
    [tableKey]: current.filter((f) => f.key !== fieldKey),
  };
}

export function sanitizeCustomFieldsForRecord(
  values: CustomFieldsMap | undefined
): CustomFieldsMap | undefined {
  if (!values || typeof values !== 'object') return undefined;
  const out: CustomFieldsMap = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
