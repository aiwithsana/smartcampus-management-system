import React, { useMemo, useState } from 'react';
import { CreditCard, Download, FileText, Printer, Trash2 } from 'lucide-react';
import type { AcademyDB, Admission, CustomFieldsMap, UserAccount } from '../types/academy';
import {
  academicYear,
  buildCSV,
  calculateFeeSummary,
  calculateStructTotal,
  canUser,
  formatMoney,
  getFeeColumnMode,
  todayISO,
  uid,
} from '../utils/academyLogic';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import { sanitizeCustomFieldsForRecord, validateRequiredCustomFields } from '../utils/dynamicFields';
import { DynamicFormFields, DynamicTableCells, DynamicTableHeaders, TableFieldsManagerButton } from './DynamicFieldsBar';
import { SmartInput, SmartSelect } from './SmartFields';

interface AdmissionsSectionProps {
  db: AcademyDB;
  user: UserAccount;
  onSaveAdmission: (admission: Admission, isEdit: boolean) => void;
  onDeleteAdmission: (id: string) => void;
  onOpenStudent360: (studentId: string) => void;
  onJumpToFees: (studentId: string) => void;
  onPrintTable: (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => void;
  onDownloadPdf?: (admission: Admission) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const AdmissionsSection: React.FC<AdmissionsSectionProps> = ({
  db,
  user,
  onSaveAdmission,
  onDeleteAdmission,
  onOpenStudent360,
  onJumpToFees,
  onPrintTable,
  onDownloadPdf,
  onToast,
}) => {
  const canEdit = canUser(user, 'admissions');
  const canEditExisting = canUser(user, 'editExisting', db.securityConfig);
  const canDel = canUser(user, 'delete');
  const dynamicCtx = useDynamicSchemaOptional();

  const [editingId, setEditingId] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [studentId, setStudentId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [className, setClassName] = useState('');
  const [year, setYear] = useState(academicYear());
  const [fee, setFee] = useState('0');
  const [totalFee, setTotalFee] = useState('0');
  const [selectedOptionalKeys, setSelectedOptionalKeys] = useState<string[]>([]);
  const [status, setStatus] = useState<Admission['status']>('Enrolled');
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const optionalCols = useMemo(
    () => (db.feeStructureColumns || []).filter((c) => getFeeColumnMode(c) === 'optional'),
    [db.feeStructureColumns]
  );

  const matchingStudents = useMemo(() => {
    if (!className) return [];
    const q = studentQuery.trim().toLowerCase();
    return db.students.filter((s) => {
      if (s.className !== className) return false;
      if (!q) return true;
      return [s.name, s.className, s.guardian, s.phone, s.id, s.rollNo].some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
    });
  }, [db.students, className, studentQuery]);

  const recalcFee = (cls: string, optKeys: string[]) => {
    const calc = calculateStructTotal(db, cls, optKeys);
    if (calc > 0) setTotalFee(String(calc));
  };

  const duplicateAdmission = useMemo(() => {
    if (!studentId || !className || editingId) return null;
    return db.admissions.find(
      (a) => a.studentId === studentId && a.className === className && a.year === (year || academicYear())
    );
  }, [db.admissions, studentId, className, year, editingId]);

  const selectedStructRow = useMemo(
    () => db.feeStructures.find((r) => r.name === className),
    [db.feeStructures, className]
  );
  const selectedStuSummary = useMemo(
    () => (studentId ? calculateFeeSummary(db, studentId) : null),
    [db, studentId]
  );

  const clearForm = () => {
    setEditingId('');
    setStudentId('');
    setDate(todayISO());
    setClassName('');
    setYear(academicYear());
    setFee('0');
    setTotalFee('0');
    setSelectedOptionalKeys([]);
    setStatus('Enrolled');
    setCustomFields({});
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (editingId && !canEditExisting) {
      onToast('Editing existing admissions requires Director permission.', 'error');
      return;
    }
    if (!studentId || !className || !date) {
      onToast('Please choose a student, class, and admission date.', 'error');
      return;
    }
    const cfError = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('admissions') || [],
      customFields
    );
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }
    const cleanCf = sanitizeCustomFieldsForRecord(customFields);
    const rec: Admission = {
      id: editingId || uid('ADM'),
      studentId,
      date,
      className,
      year: year || academicYear(),
      fee: Number(fee) || 0,
      totalFee: Number(totalFee) || 0,
      status,
      auto: false,
      ...(cleanCf ? { customFields: cleanCf } : {}),
    };
    onSaveAdmission(rec, Boolean(editingId));
    clearForm();
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.admissions.filter((a) => {
      const stu = db.students.find((s) => s.id === a.studentId);
      const matchQ =
        !q ||
        [a.id, stu?.name, stu?.guardian, a.className, a.year]
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchC = !classFilter || a.className === classFilter;
      const matchS = !statusFilter || a.status === statusFilter;
      return matchQ && matchC && matchS;
    });
  }, [db.admissions, db.students, search, classFilter, statusFilter]);

  const handleExport = () => {
    const csv = buildCSV(
      ['Admission ID', 'Student', 'Class', 'Date', 'Year', 'Admission Fee', 'Total Fee', 'Status'],
      filtered.map((a) => [
        a.id,
        db.students.find((s) => s.id === a.studentId)?.name || 'Unknown',
        a.className,
        a.date,
        a.year,
        a.fee,
        a.totalFee,
        a.status,
      ])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `bfa-admissions-${todayISO()}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Admissions</h1>
          <p className="text-xs text-slate-500">
            Selecting a student automatically fills class, fee structure breakdown, and live payment balance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TableFieldsManagerButton tableKey="admissions" tableLabel="Admissions" />
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {canEdit && (
        <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              {editingId ? 'Edit Admission' : 'New Admission'}
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="admClass" className="mb-1 block text-xs font-semibold text-slate-700">
                1. Grade / Class First *
              </label>
              <SmartSelect
                id="admClass"
                value={className}
                onChange={(e) => {
                  const nextCls = e.target.value;
                  setClassName(nextCls);
                  recalcFee(nextCls, selectedOptionalKeys);
                  if (studentId) {
                    const currentStu = db.students.find((s) => s.id === studentId);
                    if (!currentStu || (nextCls && currentStu.className !== nextCls)) {
                      setStudentId('');
                    }
                  }
                }}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
              >
                <option value="">Select Grade / Class first</option>
                {db.classes.map((c) => {
                  const count = db.students.filter((s) => s.className === c).length;
                  return (
                    <option key={c} value={c}>
                      {c} ({count} student{count === 1 ? '' : 's'})
                    </option>
                  );
                })}
              </SmartSelect>
            </div>

            <div>
              <label htmlFor="admStuSearch" className="mb-1 block text-xs font-semibold text-slate-700">
                2. Student {className ? `(${className} only)` : '*'}
              </label>
              <SmartInput
                id="admStuSearch"
                type="search"
                value={studentQuery}
                onChange={(e) => setStudentQuery(e.target.value)}
                placeholder={className ? `Filter ${className} students...` : 'Select a class first or search...'}
                className="mb-1.5 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <SmartSelect
                aria-label="Select student for admission"
                value={studentId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setStudentId(sid);
                  const st = db.students.find((s) => s.id === sid);
                  if (st && st.className && !className) {
                    setClassName(st.className);
                    recalcFee(st.className, selectedOptionalKeys);
                  }
                  const existingAdm = db.admissions.find((a) => a.studentId === sid);
                  if (existingAdm && !editingId && Number(existingAdm.fee) > 0) {
                    setFee(String(existingAdm.fee));
                  }
                }}
                required
                disabled={!className && matchingStudents.length === 0}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
              >
                <option value="">
                  {!className
                    ? 'Select a Grade / Class first'
                    : matchingStudents.length === 0
                    ? `No students in ${className}`
                    : `Select ${className} student (${matchingStudents.length})`}
                </option>
                {matchingStudents.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (Roll {s.rollNo} · {s.className})
                  </option>
                ))}
              </SmartSelect>
            </div>

            <div>
              <label htmlFor="admDate" className="mb-1 block text-xs font-semibold text-slate-700">
                Admission Date *
              </label>
              <SmartInput
                id="admDate"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="admYear" className="mb-1 block text-xs font-semibold text-slate-700">
                Academic Year
              </label>
              <SmartInput
                id="admYear"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="admFee" className="mb-1 block text-xs font-semibold text-slate-700">
                Admission Fee (Rs.)
              </label>
              <SmartInput
                id="admFee"
                type="number"
                min="0"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
              />
            </div>

            <div>
              <label htmlFor="admTotalFee" className="mb-1 block text-xs font-semibold text-slate-700">
                Total Fee for Year (Rs.)
              </label>
              <SmartInput
                id="admTotalFee"
                type="number"
                min="0"
                value={totalFee}
                onChange={(e) => setTotalFee(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center gap-3 pt-2">
              {optionalCols.map((col) => {
                const checked = selectedOptionalKeys.includes(col.key);
                return (
                  <label key={col.key} className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const nextKeys = e.target.checked
                          ? [...selectedOptionalKeys, col.key]
                          : selectedOptionalKeys.filter((k) => k !== col.key);
                        setSelectedOptionalKeys(nextKeys);
                        if (className) recalcFee(className, nextKeys);
                      }}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    Include {col.label.replace(/\s*\(Rs\.\)/i, '')}
                  </label>
                );
              })}
            </div>

            <div>
              <label htmlFor="admStatus" className="mb-1 block text-xs font-semibold text-slate-700">
                Status
              </label>
              <SmartSelect
                id="admStatus"
                listKey="admission_status"
                value={status}
                onChange={(e) => setStatus(e.target.value as Admission['status'])}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Enrolled">Enrolled</option>
                <option value="Pending">Pending</option>
                <option value="Withdrawn">Withdrawn</option>
              </SmartSelect>
            </div>
          </div>

          <div className="mt-4">
            <DynamicFormFields
              tableKey="admissions"
              values={customFields}
              onChange={setCustomFields}
              context={{
                className,
                date,
                year,
                name: db.students.find((s) => s.id === studentId)?.name,
              }}
            />
          </div>

          {duplicateAdmission && (
            <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
              Note: This student already has an admission record ({duplicateAdmission.id}) for {className} in {year}. Saving will add an additional entry unless you edit the existing one.
            </div>
          )}

          {(selectedStructRow || selectedStuSummary) && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2">
              {selectedStructRow && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-800">{className} Structure:</span>
                  {db.feeStructureColumns.map((col) => (
                    <span key={col.key} className="rounded border border-slate-200 bg-white px-2 py-1">
                      {col.label.replace(/\s*\(Rs\.\)/i, '')}:{' '}
                      <strong className="font-mono-num">{formatMoney(Number(selectedStructRow[col.key]) || 0)}</strong>
                    </span>
                  ))}
                </div>
              )}
              {selectedStuSummary && (
                <div className="font-mono-num text-slate-700">
                  Existing Student Balance: Paid <strong className="text-emerald-700">{formatMoney(selectedStuSummary.paid)}</strong> · Remaining{' '}
                  <strong className="text-red-600">{formatMoney(selectedStuSummary.due)}</strong>
                </div>
              )}
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              {editingId ? 'Update Admission' : 'Save Admission'}
            </button>
            {className && (
              <button
                type="button"
                onClick={() => recalcFee(className, selectedOptionalKeys)}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
              >
                Auto-Calculate Class Fee
              </button>
            )}
            <button
              type="button"
              onClick={clearForm}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Clear Form
            </button>
          </div>
        </form>
      )}

      {/* History */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-bold text-slate-900">
            Admission History <span className="font-mono-num text-xs font-normal text-slate-500">· {filtered.length}</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            <SmartInput
              type="search"
              aria-label="Search admissions"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student or ID..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <SmartSelect
              aria-label="Filter admissions by class"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All classes</option>
              {db.classes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SmartSelect>
            <SmartSelect
              listKey="admission_status"
              aria-label="Filter admissions by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All statuses</option>
              <option value="Enrolled">Enrolled</option>
              <option value="Pending">Pending</option>
              <option value="Withdrawn">Withdrawn</option>
            </SmartSelect>
            {(search || classFilter || statusFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setClassFilter('');
                  setStatusFilter('');
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 whitespace-nowrap"
              >
                Clear Filters
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onPrintTable(
                  'Admissions History',
                  ['ID', 'Student', 'Class', 'Date', 'Year', 'Total Fee', 'Paid', 'Remaining', 'Status'],
                  filtered.map((a) => {
                    const st = db.students.find((s) => s.id === a.studentId);
                    const fs = calculateFeeSummary(db, a.studentId);
                    return [
                      a.id,
                      st?.name || 'Unknown',
                      a.className,
                      a.date,
                      a.year,
                      formatMoney(fs.total),
                      formatMoney(fs.paid),
                      formatMoney(fs.due),
                      a.status,
                    ];
                  }),
                  true
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Table
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">ID</th>
                <th className="px-3 py-2 font-semibold">Student</th>
                <th className="px-3 py-2 font-semibold">Class</th>
                <th className="px-3 py-2 font-semibold">Date</th>
                <th className="px-3 py-2 font-semibold">Year</th>
                <th className="px-3 py-2 text-right font-semibold">Total Fee</th>
                <th className="px-3 py-2 text-right font-semibold">Paid</th>
                <th className="px-3 py-2 text-right font-semibold">Remaining</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <DynamicTableHeaders tableKey="admissions" thClassName="px-3 py-2 font-semibold" />
                <th className="px-3 py-2 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((a) => {
                const st = db.students.find((s) => s.id === a.studentId);
                const fs = calculateFeeSummary(db, a.studentId);
                return (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono-num text-slate-600">{a.id}</td>
                    <td className="px-3 py-2">
                      {st ? (
                        <button
                          type="button"
                          onClick={() => onOpenStudent360(st.id)}
                          className="font-semibold text-slate-900 hover:text-blue-700 hover:underline text-left"
                        >
                          {st.name}
                        </button>
                      ) : (
                        <span className="text-slate-500">Unknown</span>
                      )}
                    </td>
                    <td className="px-3 py-2">{a.className}</td>
                    <td className="px-3 py-2 font-mono-num">{a.date}</td>
                    <td className="px-3 py-2 font-mono-num">{a.year}</td>
                    <td className="px-3 py-2 text-right font-mono-num">{formatMoney(fs.total)}</td>
                    <td className="px-3 py-2 text-right font-mono-num text-emerald-700">{formatMoney(fs.paid)}</td>
                    <td className="px-3 py-2 text-right font-mono-num text-red-600">{formatMoney(fs.due)}</td>
                    <td className="px-3 py-2 font-semibold">{a.status}</td>
                    <DynamicTableCells tableKey="admissions" customFields={a.customFields} />
                    <td className="px-3 py-2">
                      <div className="flex gap-1.5">
                        {st && (
                          <button
                            type="button"
                            onClick={() => onJumpToFees(st.id)}
                            title="Record fee payment for student"
                            className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            <CreditCard className="h-3 w-3" /> Fee
                          </button>
                        )}
                        {onDownloadPdf && (
                          <button
                            type="button"
                            onClick={() => onDownloadPdf(a)}
                            aria-label={`Download PDF admission ${a.id}`}
                            title="Download PDF"
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <FileText className="inline h-3 w-3" />
                          </button>
                        )}
                        {canEdit && canEditExisting && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(a.id);
                              setStudentId(a.studentId);
                              setDate(a.date);
                              setClassName(a.className);
                              setYear(a.year);
                              setFee(String(a.fee));
                              setTotalFee(String(a.totalFee));
                              setStatus(a.status);
                              setCustomFields(a.customFields ? { ...a.customFields } : {});
                            }}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold"
                          >
                            Edit
                          </button>
                        )}
                        {canDel && (
                          <button
                            type="button"
                            onClick={() => onDeleteAdmission(a.id)}
                            aria-label={`Delete admission ${a.id}`}
                            className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
                          >
                            <Trash2 className="inline h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-3 py-8 text-center text-slate-500">
                    No admissions found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
