import React, { useMemo, useState } from 'react';
import { CheckSquare, Printer, Square, X } from 'lucide-react';
import type { Student } from '../types/academy';
import { resolveStudentYearKey } from '../utils/academyLogic';
import { SmartSelect } from './SmartFields';

interface PrintLabelsModalProps {
  students: Student[];
  availableClasses: string[];
  onPrintLabels: (
    selectedStudents: Student[],
    title: string,
    numberingMode: 'per-class' | 'continuous'
  ) => void;
  onClose: () => void;
}

export const PrintLabelsModal: React.FC<PrintLabelsModalProps> = ({
  students,
  availableClasses,
  onPrintLabels,
  onClose,
}) => {
  const years = useMemo(() => {
    const set = new Set<string>();
    for (const s of students) set.add(resolveStudentYearKey(s));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [students]);

  const [yearFilter, setYearFilter] = useState('');
  const [numberingMode, setNumberingMode] = useState<'per-class' | 'continuous'>('per-class');

  const classListWithCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of students) {
      if (yearFilter && resolveStudentYearKey(s) !== yearFilter) continue;
      const cls = (s.className || '').trim();
      if (!cls) continue;
      counts.set(cls, (counts.get(cls) || 0) + 1);
    }
    const ordered: string[] = [];
    for (const c of availableClasses) {
      if (counts.has(c) && !ordered.includes(c)) ordered.push(c);
    }
    for (const c of counts.keys()) {
      if (!ordered.includes(c)) ordered.push(c);
    }
    return ordered.map((cls) => ({ name: cls, count: counts.get(cls) || 0 }));
  }, [students, availableClasses, yearFilter]);

  const [selectedClasses, setSelectedClasses] = useState<string[]>(() =>
    classListWithCounts.map((c) => c.name)
  );

  const selectedSet = useMemo(() => new Set(selectedClasses), [selectedClasses]);

  const matchingStudents = useMemo(() => {
    return students
      .filter((s) => {
        if (yearFilter && resolveStudentYearKey(s) !== yearFilter) return false;
        return selectedSet.has((s.className || '').trim());
      })
      .slice()
      .sort((a, b) => {
        const clsCmp = (a.className || '').localeCompare(b.className || '');
        if (clsCmp !== 0) return clsCmp;
        const yrCmp = resolveStudentYearKey(a).localeCompare(resolveStudentYearKey(b));
        if (yrCmp !== 0) return yrCmp;
        const rA = parseInt(String(a.rollNo || ''), 10);
        const rB = parseInt(String(b.rollNo || ''), 10);
        if (Number.isFinite(rA) && Number.isFinite(rB) && rA !== rB) return rA - rB;
        return (a.name || '').localeCompare(b.name || '');
      });
  }, [students, selectedSet, yearFilter]);

  const toggleClass = (cls: string) => {
    setSelectedClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  };

  const titleLabel =
    selectedClasses.length === 1
      ? `${selectedClasses[0]} Labels${yearFilter ? ` (${yearFilter})` : ''}`
      : selectedClasses.length === classListWithCounts.length
      ? `All Classes Labels${yearFilter ? ` (${yearFilter})` : ''}`
      : `${selectedClasses.length} Selected Classes Labels${yearFilter ? ` (${yearFilter})` : ''}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Print All Labels Multi-Class Selector"
      data-testid="print-labels-modal"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Print All Labels — Continuous Multi-Class Print</h2>
            <p className="text-[11px] text-slate-500">
              Select one or multiple classes; all chosen labels print continuously without blank gaps.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close label selector"
            className="rounded-lg bg-slate-200 p-1.5 text-slate-700 hover:bg-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="lblYearFilter" className="mb-1 block font-semibold text-slate-700">
                Academic Year
              </label>
              <SmartSelect
                id="lblYearFilter"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All Years ({students.length})</option>
                {years.map((yr) => (
                  <option key={yr} value={yr}>
                    Session {yr}
                  </option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="lblNumberingMode" className="mb-1 block font-semibold text-slate-700">
                Label Numbering
              </label>
              <SmartSelect
                id="lblNumberingMode"
                value={numberingMode}
                onChange={(e) => setNumberingMode(e.target.value as 'per-class' | 'continuous')}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="per-class">Start #1 per Class (Continuous Flow)</option>
                <option value="continuous">Continuous #1–Total ({matchingStudents.length})</option>
              </SmartSelect>
            </div>
          </div>

          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <span className="font-bold text-slate-800">
              Select Classes ({selectedClasses.length}/{classListWithCounts.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="labels-select-all-btn"
                onClick={() => setSelectedClasses(classListWithCounts.map((c) => c.name))}
                className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-blue-700 hover:bg-blue-100"
              >
                Select All
              </button>
              <button
                type="button"
                data-testid="labels-clear-all-btn"
                onClick={() => setSelectedClasses([])}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-100"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {classListWithCounts.map((cls) => {
              const checked = selectedSet.has(cls.name);
              return (
                <button
                  key={cls.name}
                  type="button"
                  data-testid={`label-class-toggle-${cls.name}`}
                  onClick={() => toggleClass(cls.name)}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                    checked
                      ? 'border-emerald-500 bg-emerald-50/80 text-emerald-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2 font-semibold truncate">
                    {checked ? (
                      <CheckSquare className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Square className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <span className="truncate">{cls.name}</span>
                  </span>
                  <span className="ml-2 shrink-0 rounded-md bg-white px-2 py-0.5 font-mono-num text-[11px] font-bold text-slate-700 border border-slate-200">
                    {cls.count}
                  </span>
                </button>
              );
            })}
            {classListWithCounts.length === 0 && (
              <div className="col-span-full rounded-xl border border-dashed border-slate-300 p-6 text-center text-slate-500">
                No students available for label printing in this filter.
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <span className="text-xs font-semibold text-slate-700" data-testid="labels-summary-count">
            Ready: <strong>{matchingStudents.length}</strong> label{matchingStudents.length === 1 ? '' : 's'} across{' '}
            <strong>{selectedClasses.length}</strong> class{selectedClasses.length === 1 ? '' : 'es'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="confirm-print-labels-btn"
              disabled={matchingStudents.length === 0}
              onClick={() => {
                onPrintLabels(matchingStudents, titleLabel, numberingMode);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Continuously ({matchingStudents.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
