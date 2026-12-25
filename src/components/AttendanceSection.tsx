import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, MessageCircle, Printer, Save, Trash2 } from 'lucide-react';
import type { AcademyDB, AttendanceRecord, AttendanceStatus, CustomFieldsMap, UserAccount } from '../types/academy';
import { canUser, todayISO, uid, visibleStudentsForUser } from '../utils/academyLogic';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import { sanitizeCustomFieldsForRecord, validateRequiredCustomFields } from '../utils/dynamicFields';
import { DynamicFormFields, DynamicTableCells, DynamicTableHeaders, TableFieldsManagerButton } from './DynamicFieldsBar';
import { SmartInput, SmartSelect } from './SmartFields';

interface AttendanceSectionProps {
  db: AcademyDB;
  user: UserAccount;
  onSaveBulkAttendance: (records: AttendanceRecord[]) => void;
  onDeleteAttendance: (id: string) => void;
  onOpenWhatsAppAbsent: (date: string) => void;
  onOpenStudent360: (studentId: string) => void;
  onPrintTable?: (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => void;
}

export const AttendanceSection: React.FC<AttendanceSectionProps> = ({
  db,
  user,
  onSaveBulkAttendance,
  onDeleteAttendance,
  onOpenWhatsAppAbsent,
  onOpenStudent360,
  onPrintTable,
}) => {
  const canMark = canUser(user, 'markAttendance');
  const canDel = canUser(user, 'delete');
  const isTeacher = user.role === 'teacher';
  const availableClasses = isTeacher ? user.classes || [] : db.classes;
  const dynamicCtx = useDynamicSchemaOptional();

  const [date, setDate] = useState(todayISO());
  const [classFilter, setClassFilter] = useState('');
  const [search, setSearch] = useState('');
  const [draftMap, setDraftMap] = useState<Record<string, AttendanceStatus>>({});
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});
  const [formError, setFormError] = useState('');

  const [histDate, setHistDate] = useState('');
  const [histStatus, setHistStatus] = useState('');
  const [histSearch, setHistSearch] = useState('');

  const visStudents = useMemo(() => visibleStudentsForUser(db, user), [db, user]);
  const visIds = useMemo(() => new Set(visStudents.map((s) => s.id)), [visStudents]);

  const studentsToMark = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visStudents.filter(
      (s) =>
        s.status !== 'Inactive' &&
        (!classFilter || s.className === classFilter) &&
        (!q || [s.id, s.name, s.className, s.phone, s.rollNo].join(' ').toLowerCase().includes(q))
    );
  }, [visStudents, classFilter, search]);

  // Sync draft with saved attendance when date changes
  useEffect(() => {
    const map: Record<string, AttendanceStatus> = {};
    for (const a of db.attendance) {
      if (a.date === date) map[a.studentId] = a.status;
    }
    setDraftMap(map);
  }, [date, db.attendance]);

  const getStatus = (studentId: string): AttendanceStatus => draftMap[studentId] || 'Present';

  const presentCount = studentsToMark.filter((s) => getStatus(s.id) === 'Present').length;
  const absentCount = studentsToMark.filter((s) => getStatus(s.id) === 'Absent').length;

  const overallAttPct = (studentId: string) => {
    const recs = db.attendance.filter((a) => a.studentId === studentId);
    if (!recs.length) return '—';
    return `${Math.round((recs.filter((a) => a.status === 'Present').length / recs.length) * 100)}%`;
  };

  const handleMarkAllPresent = () => {
    const next = { ...draftMap };
    studentsToMark.forEach((s) => {
      next[s.id] = 'Present';
    });
    setDraftMap(next);
  };

  const handleSave = () => {
    setFormError('');
    const schema = dynamicCtx?.getFieldsForTable('attendance') || [];
    const cfError = validateRequiredCustomFields(schema, customFields);
    if (cfError) {
      setFormError(cfError);
      return;
    }
    const cleanCf = sanitizeCustomFieldsForRecord(customFields);
    const records: AttendanceRecord[] = studentsToMark.map((s) => ({
      id: uid('ATT'),
      studentId: s.id,
      className: s.className,
      date,
      status: getStatus(s.id),
      ...(cleanCf ? { customFields: cleanCf } : {}),
    }));
    onSaveBulkAttendance(records);
  };

  const history = useMemo(() => {
    const q = histSearch.trim().toLowerCase();
    return [...db.attendance]
      .filter((a) => visIds.has(a.studentId))
      .sort((a, b) => b.date.localeCompare(a.date))
      .filter((a) => {
        const st = db.students.find((s) => s.id === a.studentId);
        return (
          (!histDate || a.date === histDate) &&
          (!histStatus || a.status === histStatus) &&
          (!q || [a.date, st?.name, st?.rollNo, a.className, a.status].join(' ').toLowerCase().includes(q))
        );
      });
  }, [db.attendance, db.students, visIds, histDate, histStatus, histSearch]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Daily Attendance</h1>
          <p className="text-xs text-slate-500">
            Mark Present, Absent, Leave, or custom status for {isTeacher ? 'your assigned classes' : 'any class'} with live student stats &amp; guardian contact.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <TableFieldsManagerButton tableKey="attendance" tableLabel="Attendance" />
        </div>
      </div>

      {/* Attendance Form & KPIs */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canMark) handleSave();
        }}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="attDate" className="mb-1 block text-xs font-semibold text-slate-700">
              Attendance Date
            </label>
            <SmartInput
              id="attDate"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="attClass" className="mb-1 block text-xs font-semibold text-slate-700">
              Class / Grade
            </label>
            <SmartSelect
              id="attClass"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">All authorized classes</option>
              {availableClasses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SmartSelect>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium text-slate-500">Present</div>
            <div className="font-mono-num text-xl font-bold text-emerald-700">{presentCount}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium text-slate-500">Absent</div>
            <div className="font-mono-num text-xl font-bold text-red-600">{absentCount}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium text-slate-500">Students Shown</div>
            <div className="font-mono-num text-xl font-bold text-slate-900">{studentsToMark.length}</div>
          </div>
        </div>

        <DynamicFormFields
          tableKey="attendance"
          values={customFields}
          onChange={(next) => {
            setCustomFields(next);
            if (formError) setFormError('');
          }}
          context={{ className: classFilter || 'All Classes', date }}
        />

        {formError && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
            {formError}
          </div>
        )}

        {/* All Attendance Action Buttons Below Form */}
        <div
          data-testid="attendance-form-actions"
          className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4"
        >
          {canMark && (
            <>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Save className="h-3.5 w-3.5" />
                Save Attendance
              </button>
              <button
                type="button"
                onClick={handleMarkAllPresent}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Mark All Present
              </button>
            </>
          )}
          {canUser(user, 'whatsapp') && (
            <button
              type="button"
              onClick={() => onOpenWhatsAppAbsent(date)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              WhatsApp Absent Parents
            </button>
          )}
          {onPrintTable && (
            <button
              type="button"
              onClick={() =>
                onPrintTable(
                  `Attendance Sheet (${date})`,
                  ['Student ID', 'Roll', 'Student', 'Class', 'Guardian Phone', 'Overall %', 'Status'],
                  studentsToMark.map((s) => [
                    s.id,
                    s.rollNo || '—',
                    s.name,
                    s.className,
                    s.phone || '—',
                    overallAttPct(s.id),
                    getStatus(s.id),
                  ]),
                  true
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Sheet
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setDate(todayISO());
              setClassFilter('');
              setSearch('');
              setCustomFields({});
              setFormError('');
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            Reset Filters
          </button>
        </div>
      </form>

      {/* Mark Students Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Mark Students</h2>
          <div className="flex flex-wrap items-center gap-2">
            <SmartInput
              type="search"
              aria-label="Search students to mark attendance"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, roll, phone..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            {(search || classFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setClassFilter('');
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 whitespace-nowrap"
              >
                Clear Filters
              </button>
            )}
            {onPrintTable && (
              <button
                type="button"
                onClick={() =>
                  onPrintTable(
                    `Attendance Sheet (${date})`,
                    ['Student ID', 'Roll', 'Student', 'Class', 'Guardian Phone', 'Overall %', 'Status'],
                    studentsToMark.map((s) => [
                      s.id,
                      s.rollNo || '—',
                      s.name,
                      s.className,
                      s.phone || '—',
                      overallAttPct(s.id),
                      getStatus(s.id),
                    ]),
                    true
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Sheet
              </button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Student</th>
                <th className="px-3 py-2 font-semibold">Roll</th>
                <th className="px-3 py-2 font-semibold">Class</th>
                <th className="px-3 py-2 font-semibold">Guardian Phone</th>
                <th className="px-3 py-2 text-right font-semibold">Overall %</th>
                <th className="px-3 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {studentsToMark.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onOpenStudent360(s.id)}
                      className="flex items-center gap-2 text-left group"
                    >
                      {s.photo ? (
                        <img src={s.photo} alt={s.name} className="h-7 w-7 rounded-md object-cover border border-slate-200" />
                      ) : (
                        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-50 text-[11px] font-bold text-blue-700 border border-blue-200">
                          {s.name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div className="font-semibold text-slate-900 group-hover:text-blue-700 group-hover:underline">{s.name}</div>
                        <div className="font-mono-num text-[10px] text-slate-400">{s.id}</div>
                      </div>
                    </button>
                  </td>
                  <td className="px-3 py-2 font-mono-num">{s.rollNo || '—'}</td>
                  <td className="px-3 py-2">{s.className}</td>
                  <td className="px-3 py-2 font-mono-num text-slate-600">{s.phone || '—'}</td>
                  <td className="px-3 py-2 text-right font-mono-num font-semibold text-slate-700">
                    {overallAttPct(s.id)}
                  </td>
                  <td className="px-3 py-2">
                    <SmartSelect
                      listKey="attendance_status"
                      aria-label={`Attendance status for ${s.name}`}
                      value={getStatus(s.id)}
                      disabled={!canMark}
                      onChange={(e) =>
                        setDraftMap((prev) => ({ ...prev, [s.id]: e.target.value as AttendanceStatus }))
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
                    >
                      <option value="Present">Present</option>
                      <option value="Absent">Absent</option>
                      <option value="Leave">Leave</option>
                    </SmartSelect>
                  </td>
                </tr>
              ))}
              {studentsToMark.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                    No active students match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {canMark && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Save className="h-3.5 w-3.5" />
              Save Marked Attendance
            </button>
            <button
              type="button"
              onClick={handleMarkAllPresent}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Mark All Present
            </button>
            {canUser(user, 'whatsapp') && (
              <button
                type="button"
                onClick={() => onOpenWhatsAppAbsent(date)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp Absent Parents
              </button>
            )}
          </div>
        )}
      </div>

      {/* Attendance History */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Attendance History</h2>
          <div className="flex flex-wrap items-center gap-2">
            <SmartInput
              type="date"
              aria-label="Filter history by date"
              value={histDate}
              onChange={(e) => setHistDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
            />
            <SmartSelect
              listKey="attendance_status"
              aria-label="Filter history by status"
              value={histStatus}
              onChange={(e) => setHistStatus(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value="">All statuses</option>
              <option value="Present">Present</option>
              <option value="Absent">Absent</option>
              <option value="Leave">Leave</option>
            </SmartSelect>
            <SmartInput
              type="search"
              aria-label="Search attendance history"
              value={histSearch}
              onChange={(e) => setHistSearch(e.target.value)}
              placeholder="Search student or class..."
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
            />
            {(histDate || histStatus || histSearch) && (
              <button
                type="button"
                onClick={() => {
                  setHistDate('');
                  setHistStatus('');
                  setHistSearch('');
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 whitespace-nowrap"
              >
                Clear Filters
              </button>
            )}
            {onPrintTable && (
              <button
                type="button"
                onClick={() =>
                  onPrintTable(
                    'Attendance History Report',
                    ['Date', 'Student', 'Roll', 'Class', 'Guardian Phone', 'Status'],
                    history.slice(0, 120).map((a) => {
                      const st = db.students.find((s) => s.id === a.studentId);
                      return [a.date, st?.name || 'Unknown', st?.rollNo || '—', a.className, st?.phone || '—', a.status];
                    }),
                    true
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Table
              </button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Date</th>
                <th className="px-3 py-2 font-semibold">Student</th>
                <th className="px-3 py-2 font-semibold">Roll</th>
                <th className="px-3 py-2 font-semibold">Class</th>
                <th className="px-3 py-2 font-semibold">Guardian Phone</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <DynamicTableHeaders tableKey="attendance" thClassName="px-3 py-2 font-semibold" />
                {canDel && <th className="px-3 py-2 font-semibold">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.slice(0, 60).map((a) => {
                const st = db.students.find((s) => s.id === a.studentId);
                return (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono-num">{a.date}</td>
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
                    <td className="px-3 py-2 font-mono-num">{st?.rollNo || '—'}</td>
                    <td className="px-3 py-2">{a.className}</td>
                    <td className="px-3 py-2 font-mono-num text-slate-600">{st?.phone || '—'}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`font-semibold ${
                          a.status === 'Present'
                            ? 'text-emerald-700'
                            : a.status === 'Absent'
                            ? 'text-red-600'
                            : 'text-amber-700'
                        }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <DynamicTableCells tableKey="attendance" customFields={a.customFields} />
                    {canDel && (
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => onDeleteAttendance(a.id)}
                          aria-label={`Delete attendance record ${a.id}`}
                          className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
                        >
                          <Trash2 className="inline h-3 w-3" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {history.length === 0 && (
                <tr>
                  <td colSpan={canDel ? 7 : 6} className="px-3 py-8 text-center text-slate-500">
                    No attendance history matches.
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
