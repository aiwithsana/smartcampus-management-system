import React, { createContext, useCallback, useContext, useMemo } from 'react';
import type {
  AcademyDB,
  DynamicFieldDefinition,
  TableSchemaKey,
  TimetablePeriodDef,
} from '../types/academy';
import {
  DEFAULT_TIMETABLE_PERIODS,
  getTimetablePeriods,
  resolveTimetablePeriodSelection,
} from '../utils/academyLogic';
import {
  mergeCustomListOptions,
  removeTableField,
  upsertTableField,
} from '../utils/dynamicFields';

export interface DynamicSchemaContextValue {
  fieldSchemas: Partial<Record<TableSchemaKey, DynamicFieldDefinition[]>>;
  listOptions: Record<string, string[]>;
  timetablePeriods: TimetablePeriodDef[];
  getFieldsForTable: (tableKey: TableSchemaKey) => DynamicFieldDefinition[];
  saveFieldForTable: (tableKey: TableSchemaKey, fieldDef: DynamicFieldDefinition) => void;
  deleteFieldForTable: (tableKey: TableSchemaKey, fieldKey: string) => void;
  getListOptions: (listKey: string, defaults?: string[]) => string[];
  addListOption: (listKey: string, value: string) => void;
  removeListOption: (listKey: string, value: string) => void;
  addTimetablePeriod: (
    labelOrDef: string | Partial<TimetablePeriodDef>
  ) => TimetablePeriodDef;
  deleteTimetablePeriod: (periodKey: string) => void;
}

const DynamicSchemaContext = createContext<DynamicSchemaContextValue | null>(null);

export interface DynamicSchemaProviderProps {
  db: AcademyDB;
  onUpdateDb: (updater: (prev: AcademyDB) => AcademyDB) => void;
  children: React.ReactNode;
}

export const DynamicSchemaProvider: React.FC<DynamicSchemaProviderProps> = ({
  db,
  onUpdateDb,
  children,
}) => {
  const fieldSchemas = db.customFieldSchemas || {};
  const listOptions = db.customListOptions || {};
  const timetablePeriods = useMemo(() => getTimetablePeriods(db), [db.timetablePeriods, db.timetable]);

  const getFieldsForTable = useCallback(
    (tableKey: TableSchemaKey): DynamicFieldDefinition[] => {
      return fieldSchemas[tableKey] || [];
    },
    [fieldSchemas]
  );

  const saveFieldForTable = useCallback(
    (tableKey: TableSchemaKey, fieldDef: DynamicFieldDefinition) => {
      onUpdateDb((prev) => ({
        ...prev,
        customFieldSchemas: upsertTableField(prev.customFieldSchemas, tableKey, fieldDef),
      }));
    },
    [onUpdateDb]
  );

  const deleteFieldForTable = useCallback(
    (tableKey: TableSchemaKey, fieldKey: string) => {
      onUpdateDb((prev) => ({
        ...prev,
        customFieldSchemas: removeTableField(prev.customFieldSchemas, tableKey, fieldKey),
      }));
    },
    [onUpdateDb]
  );

  const getListOptions = useCallback(
    (listKey: string, defaults: string[] = []): string[] => {
      return mergeCustomListOptions(defaults, listOptions[listKey] || []);
    },
    [listOptions]
  );

  const addListOption = useCallback(
    (listKey: string, value: string) => {
      const clean = String(value || '').trim();
      if (!listKey || !clean) return;
      onUpdateDb((prev) => {
        const currentMap = prev.customListOptions || {};
        const current = currentMap[listKey] || [];
        if (current.some((x) => x.toLowerCase() === clean.toLowerCase())) {
          return prev;
        }
        return {
          ...prev,
          customListOptions: {
            ...currentMap,
            [listKey]: [...current, clean].slice(0, 60),
          },
        };
      });
    },
    [onUpdateDb]
  );

  const removeListOption = useCallback(
    (listKey: string, value: string) => {
      if (!listKey || !value) return;
      onUpdateDb((prev) => {
        const currentMap = prev.customListOptions || {};
        const current = currentMap[listKey] || [];
        return {
          ...prev,
          customListOptions: {
            ...currentMap,
            [listKey]: current.filter((x) => x !== value),
          },
        };
      });
    },
    [onUpdateDb]
  );

  const addTimetablePeriod = useCallback(
    (labelOrDef: string | Partial<TimetablePeriodDef>): TimetablePeriodDef => {
      const basePeriods = getTimetablePeriods(db);
      let resolved: TimetablePeriodDef;
      if (typeof labelOrDef === 'string') {
        resolved = resolveTimetablePeriodSelection(basePeriods, labelOrDef);
      } else {
        const baseResolved = resolveTimetablePeriodSelection(
          basePeriods,
          labelOrDef.label || labelOrDef.key || `Period ${basePeriods.length + 1}`
        );
        resolved = {
          ...baseResolved,
          key: labelOrDef.key || baseResolved.key,
          order:
            labelOrDef.order !== undefined
              ? Math.max(1, Math.min(24, Number(labelOrDef.order) || baseResolved.order))
              : baseResolved.order,
          label: (labelOrDef.label || baseResolved.label).trim(),
          start: labelOrDef.start !== undefined ? labelOrDef.start : baseResolved.start,
          end: labelOrDef.end !== undefined ? labelOrDef.end : baseResolved.end,
          defaultType: labelOrDef.defaultType || baseResolved.defaultType,
        };
      }

      onUpdateDb((prev) => {
        const existing =
          prev.timetablePeriods && prev.timetablePeriods.length > 0
            ? prev.timetablePeriods
            : DEFAULT_TIMETABLE_PERIODS;
        const idx = existing.findIndex(
          (p) => p.key === resolved.key || p.label.toLowerCase() === resolved.label.toLowerCase()
        );
        const nextPeriods =
          idx >= 0
            ? existing.map((p, i) => (i === idx ? resolved : p))
            : [...existing, resolved];
        nextPeriods.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
        return {
          ...prev,
          timetablePeriods: nextPeriods,
        };
      });

      return resolved;
    },
    [db, onUpdateDb]
  );

  const deleteTimetablePeriod = useCallback(
    (periodKey: string) => {
      onUpdateDb((prev) => {
        const existing =
          prev.timetablePeriods && prev.timetablePeriods.length > 0
            ? prev.timetablePeriods
            : DEFAULT_TIMETABLE_PERIODS;
        return {
          ...prev,
          timetablePeriods: existing.filter((p) => p.key !== periodKey),
        };
      });
    },
    [onUpdateDb]
  );

  const value = useMemo<DynamicSchemaContextValue>(
    () => ({
      fieldSchemas,
      listOptions,
      timetablePeriods,
      getFieldsForTable,
      saveFieldForTable,
      deleteFieldForTable,
      getListOptions,
      addListOption,
      removeListOption,
      addTimetablePeriod,
      deleteTimetablePeriod,
    }),
    [
      fieldSchemas,
      listOptions,
      timetablePeriods,
      getFieldsForTable,
      saveFieldForTable,
      deleteFieldForTable,
      getListOptions,
      addListOption,
      removeListOption,
      addTimetablePeriod,
      deleteTimetablePeriod,
    ]
  );

  return (
    <DynamicSchemaContext.Provider value={value}>{children}</DynamicSchemaContext.Provider>
  );
};

export function useDynamicSchemaOptional(): DynamicSchemaContextValue | null {
  return useContext(DynamicSchemaContext);
}
