import React, { useMemo, useState } from 'react';
import type {
  AcademyDB,
  CustomFieldsMap,
  InstitutionLevel,
  Notice,
  StaffAttendanceRecord,
  StaffAttendanceStatus,
  StaffMember,
  StaffRoleType,
  TimetableDay,
  TimetableEntry,
  TimetableSlotType,
  UserAccount,
} from '../types/academy';
import {
  buildCSV,
  canUser,
  findTimetableConflict,
  formatDateLabel,
  formatMoney,
  getEducationLevelFeatures,
  getInstitutionDescriptor,
  getTimetablePeriods,
  PERIOD_TIME_WINDOWS,
  pickRandomTimetableSlot,
  resolveTimetablePeriodSelection,
  TIMETABLE_SLOT_TYPE_META,
  todayISO,
  uid,
} from '../utils/academyLogic';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import { sanitizeCustomFieldsForRecord, validateRequiredCustomFields } from '../utils/dynamicFields';
import { DynamicFormFields, DynamicTableCells, DynamicTableHeaders, TableFieldsManagerButton } from './DynamicFieldsBar';
import { SmartInput, SmartSelect, SmartTextarea } from './SmartFields';

const STAFF_ROLES: StaffRoleType[] = ['Teacher', 'Class IV', 'Security Guard', 'Office Staff', 'Driver', 'Other'];
const STAFF_SHIFTS: StaffMember['shift'][] = ['Morning', 'Evening', 'Full day', 'Night'];
const TIMETABLE_DAYS: TimetableDay[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]) {
  const blob = new Blob([buildCSV(headers, rows)], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ============================================================
   STAFF DIRECTORY & DAILY STAFF ATTENDANCE
   ============================================================ */
interface StaffSectionProps {
  db: AcademyDB;
  user: UserAccount;
  onSaveStaff: (member: StaffMember, isEdit: boolean) => void;
  onDeleteStaff: (id: string) => void;
  onSaveStaffAttendanceBulk: (records: StaffAttendanceRecord[]) => void;
  onPrintTable: (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const StaffSection: React.FC<StaffSectionProps> = ({
  db,
  user,
  onSaveStaff,
  onDeleteStaff,
  onSaveStaffAttendanceBulk,
  onPrintTable,
  onToast,
}) => {
  const canManage = canUser(user, 'manageStaff');
  const canEditExisting = canUser(user, 'editExisting', db.securityConfig);
  const canDelete = canUser(user, 'delete');
  const dynamicCtx = useDynamicSchemaOptional();

  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState<StaffRoleType>('Teacher');
  const [phone, setPhone] = useState('');
  const [cnic, setCnic] = useState('');
  const [joinDate, setJoinDate] = useState(todayISO());
  const [shift, setShift] = useState<StaffMember['shift']>('Morning');
  const [duty, setDuty] = useState('');
  const [subjects, setSubjects] = useState('');
  const [salary, setSalary] = useState('');
  const [status, setStatus] = useState<StaffMember['status']>('Active');
  const [address, setAddress] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [shiftFilter, setShiftFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [attDate, setAttDate] = useState(todayISO());

  const resetForm = () => {
    setEditId(null);
    setName('');
    setRole('Teacher');
    setPhone('');
    setCnic('');
    setJoinDate(todayISO());
    setShift('Morning');
    setDuty('');
    setSubjects('');
    setSalary('');
    setStatus('Active');
    setAddress('');
    setCustomFields({});
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (editId && !canEditExisting) {
      onToast('Editing existing records requires Director approval.', 'error');
      return;
    }
    if (!name.trim()) {
      onToast('Staff member full name is required.', 'error');
      return;
    }
    const cfError = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('staff') || [],
      customFields
    );
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }
    const cleanCf = sanitizeCustomFieldsForRecord(customFields);
    const rec: StaffMember = {
      id: editId || uid('STF'),
      name: name.trim(),
      role,
      phone: phone.trim(),
      cnic: cnic.trim(),
      joinDate: joinDate || todayISO(),
      shift,
      duty: duty.trim(),
      subjects: subjects.trim(),
      salary: Math.max(0, Number(salary) || 0),
      status,
      address: address.trim(),
      ...(cleanCf ? { customFields: cleanCf } : {}),
    };
    onSaveStaff(rec, Boolean(editId));
    resetForm();
  };

  const handleEdit = (m: StaffMember) => {
    if (!canEditExisting) {
      onToast('Editing existing records requires Director permission.', 'error');
      return;
    }
    setEditId(m.id);
    setName(m.name);
    setRole(m.role);
    setPhone(m.phone);
    setCnic(m.cnic);
    setJoinDate(m.joinDate);
    setShift(m.shift);
    setDuty(m.duty);
    setSubjects(m.subjects);
    setSalary(String(m.salary || ''));
    setStatus(m.status);
    setAddress(m.address);
    setCustomFields(m.customFields ? { ...m.customFields } : {});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (db.staff || []).filter((m) => {
      if (roleFilter !== 'All' && m.role !== roleFilter) return false;
      if (shiftFilter !== 'All' && m.shift !== shiftFilter) return false;
      if (statusFilter !== 'All' && m.status !== statusFilter) return false;
      if (
        q &&
        !`${m.name} ${m.id} ${m.role} ${m.duty} ${m.subjects} ${m.phone}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [db.staff, roleFilter, shiftFilter, statusFilter, search]);

  const attMapForDate = useMemo(() => {
    const map = new Map<string, StaffAttendanceRecord>();
    for (const r of db.staffAttendance || []) {
      if (r.date === attDate) map.set(r.staffId, r);
    }
    return map;
  }, [db.staffAttendance, attDate]);

  const setSingleStaffAttendance = (staffId: string, st: StaffAttendanceStatus) => {
    const existing = attMapForDate.get(staffId);
    onSaveStaffAttendanceBulk([
      {
        id: existing?.id || uid('SAT'),
        staffId,
        date: attDate,
        status: st,
      },
    ]);
  };

  const markAllPresent = () => {
    const activeStaff = (db.staff || []).filter((s) => s.status === 'Active');
    if (!activeStaff.length) return;
    onSaveStaffAttendanceBulk(
      activeStaff.map((s) => ({
        id: attMapForDate.get(s.id)?.id || uid('SAT'),
        staffId: s.id,
        date: attDate,
        status: 'Present' as const,
      }))
    );
  };

  const monthlyPayrollTotal = useMemo(
    () => (db.staff || []).filter((s) => s.status === 'Active').reduce((n, s) => n + Number(s.salary || 0), 0),
    [db.staff]
  );

  const presentTodayCount = useMemo(
    () => Array.from(attMapForDate.values()).filter((a) => a.status === 'Present').length,
    [attMapForDate]
  );

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Total Staff Members</div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-slate-900">{(db.staff || []).length}</div>
          <div className="mt-1 text-xs text-slate-500">
            {(db.staff || []).filter((s) => s.status === 'Active').length} active
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Staff Attendance ({formatDateLabel(attDate)})</div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-emerald-700">{presentTodayCount} Present</div>
          <div className="mt-1 text-xs text-slate-500">{attMapForDate.size} marked on date</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Monthly Staff Payroll</div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-indigo-700">{formatMoney(monthlyPayrollTotal)}</div>
          <div className="mt-1 text-xs text-slate-500">Active staff salaries combined</div>
        </div>
      </div>

      {/* Add / Edit Staff Form */}
      {canManage && (
        <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {editId ? `Edit Staff Member (${editId})` : 'Add Staff Member'}
              </h3>
              <p className="text-xs text-slate-500">
                Register teachers, Class IV support staff, security guards, office personnel & drivers
              </p>
            </div>
            <TableFieldsManagerButton tableKey="staff" tableLabel="Staff Directory" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Full Name *</label>
              <SmartInput
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="e.g. Prof. Usman Ali"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Staff Role</label>
              <SmartSelect
                listKey="staff_role"
                value={role}
                onChange={(e) => setRole(e.target.value as StaffRoleType)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {STAFF_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Phone</label>
              <SmartInput
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0301-1122334"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">CNIC / National ID</label>
              <SmartInput
                value={cnic}
                onChange={(e) => setCnic(e.target.value)}
                placeholder="15602-XXXXXXX-X"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Shift</label>
              <SmartSelect
                listKey="staff_shift"
                value={shift}
                onChange={(e) => setShift(e.target.value as StaffMember['shift'])}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {STAFF_SHIFTS.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh}
                  </option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Monthly Salary (Rs.)</label>
              <SmartInput
                type="number"
                min={0}
                value={salary}
                onChange={(e) => setSalary(e.target.value)}
                placeholder="45000"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Subjects / Skills</label>
              <SmartInput
                value={subjects}
                onChange={(e) => setSubjects(e.target.value)}
                placeholder="Mathematics, Physics"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Duty / Post Assignment</label>
              <SmartInput
                value={duty}
                onChange={(e) => setDuty(e.target.value)}
                placeholder="Main Gate #1 / Class 5 Wing"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Join Date</label>
              <SmartInput
                type="date"
                value={joinDate}
                onChange={(e) => setJoinDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Status</label>
              <SmartSelect
                listKey="staff_status"
                value={status}
                onChange={(e) => setStatus(e.target.value as StaffMember['status'])}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </SmartSelect>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Address</label>
              <SmartInput
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, City"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="mt-4">
            <DynamicFormFields
              tableKey="staff"
              values={customFields}
              onChange={setCustomFields}
              context={{ name, role, shift, date: joinDate }}
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <button
              type="submit"
              className="whitespace-nowrap shrink-0 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              {editId ? 'Update Staff Record' : 'Save Staff Member'}
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {editId ? 'Cancel Edit' : 'Reset Form'}
            </button>
          </div>
        </form>
      )}

      {/* Daily Staff Attendance Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Daily Staff Attendance</h3>
            <p className="text-xs text-slate-500">Mark Present, Absent, Leave, or Late for any date</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SmartInput
              type="date"
              value={attDate}
              onChange={(e) => setAttDate(e.target.value || todayISO())}
              aria-label="Staff attendance date"
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(db.staff || []).map((m) => {
            const rec = attMapForDate.get(m.id);
            const curStatus = rec?.status;
            return (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-slate-900">{m.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {m.role} · {m.shift}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {(['Present', 'Absent', 'Leave', 'Late'] as StaffAttendanceStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={!canManage}
                      onClick={() => setSingleStaffAttendance(m.id, st)}
                      title={st}
                      className={`whitespace-nowrap shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                        curStatus === st
                          ? st === 'Present'
                            ? 'bg-emerald-600 text-white'
                            : st === 'Absent'
                            ? 'bg-rose-600 text-white'
                            : st === 'Leave'
                            ? 'bg-amber-500 text-white'
                            : 'bg-indigo-600 text-white'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {st[0]}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {canManage && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={markAllPresent}
              className="whitespace-nowrap shrink-0 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Mark All Active Present
            </button>
            <button
              type="button"
              onClick={() => setAttDate(todayISO())}
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Reset to Today
            </button>
          </div>
        )}
      </div>

      {/* Staff Directory Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900">Staff Directory ({filtered.length})</h3>
          <div className="flex flex-wrap items-center gap-2">
            <SmartInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search staff, role, duty..."
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
            />
            <SmartSelect
              listKey="staff_role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
            >
              <option value="All">All Roles</option>
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </SmartSelect>
            <SmartSelect
              listKey="staff_shift"
              value={shiftFilter}
              onChange={(e) => setShiftFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
            >
              <option value="All">All Shifts</option>
              {STAFF_SHIFTS.map((sh) => (
                <option key={sh} value={sh}>
                  {sh}
                </option>
              ))}
            </SmartSelect>
            <SmartSelect
              listKey="staff_status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
            >
              <option value="All">All Status</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </SmartSelect>
            {(search || roleFilter !== 'All' || shiftFilter !== 'All' || statusFilter !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setRoleFilter('All');
                  setShiftFilter('All');
                  setStatusFilter('All');
                }}
                className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Clear Filters
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onPrintTable(
                  'Staff Directory Report',
                  ['ID', 'Name', 'Role', 'Shift', 'Phone', 'Duty / Subjects', 'Salary', 'Status'],
                  filtered.map((m) => [
                    m.id,
                    m.name,
                    m.role,
                    m.shift,
                    m.phone || '—',
                    m.subjects || m.duty || '—',
                    formatMoney(m.salary),
                    m.status,
                  ]),
                  true
                )
              }
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Print Table
            </button>
            <button
              type="button"
              onClick={() =>
                downloadCSV(
                  `bfa-staff-${todayISO()}.csv`,
                  ['ID', 'Name', 'Role', 'Phone', 'CNIC', 'Shift', 'Duty', 'Subjects', 'Salary', 'Status'],
                  filtered.map((m) => [
                    m.id,
                    m.name,
                    m.role,
                    m.phone,
                    m.cnic,
                    m.shift,
                    m.duty,
                    m.subjects,
                    m.salary,
                    m.status,
                  ])
                )
              }
              className="whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Export CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Staff Member</th>
                <th className="py-2 pr-3">Role / Shift</th>
                <th className="py-2 pr-3">Phone &amp; CNIC</th>
                <th className="py-2 pr-3">Duty / Subjects</th>
                <th className="py-2 pr-3">Salary</th>
                <th className="py-2 pr-3">Status</th>
                <DynamicTableHeaders tableKey="staff" thClassName="py-2 pr-3 font-semibold" />
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50">
                  <td className="py-2.5 pr-3 font-mono-num text-[11px] text-slate-500">{m.id}</td>
                  <td className="py-2.5 pr-3 font-semibold text-slate-900">{m.name}</td>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-slate-700">{m.role}</div>
                    <div className="text-[11px] text-slate-500">{m.shift}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <div>{m.phone || '—'}</div>
                    <div className="text-[11px] text-slate-400">{m.cnic || '—'}</div>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600">{m.subjects || m.duty || '—'}</td>
                  <td className="py-2.5 pr-3 font-mono-num font-semibold text-slate-900">{formatMoney(m.salary)}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        m.status === 'Active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {m.status}
                    </span>
                  </td>
                  <DynamicTableCells tableKey="staff" customFields={m.customFields} tdClassName="py-2.5 pr-3 text-xs text-slate-700" />
                  <td className="py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      {canManage && canEditExisting && (
                        <button
                          type="button"
                          onClick={() => handleEdit(m)}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => onDeleteStaff(m.id)}
                          className="rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No matching staff records found.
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

/* ============================================================
   TIMETABLE SECTION (WEEKLY GRID + CLASH GUARD)
   ============================================================ */
interface TimetableSectionProps {
  db: AcademyDB;
  user: UserAccount;
  onSaveTimetableEntry: (entry: TimetableEntry, isEdit: boolean) => void;
  onDeleteTimetableEntry: (id: string) => void;
  onPrintTable: (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const TimetableSection: React.FC<TimetableSectionProps> = ({
  db,
  user,
  onSaveTimetableEntry,
  onDeleteTimetableEntry,
  onPrintTable,
  onToast,
}) => {
  const canManage = canUser(user, 'manageTimetable');
  const canEditExisting = canUser(user, 'editExisting', db.securityConfig);
  const canDelete = canUser(user, 'delete');
  const dynamicCtx = useDynamicSchemaOptional();

  const periodsList = useMemo(
    () => getTimetablePeriods(db),
    [db.timetablePeriods, db.timetable]
  );

  const studentSelf = useMemo(
    () => (user.role === 'student' ? db.students.find((s) => s.id === user.studentId) : undefined),
    [db.students, user]
  );

  const teacherList = useMemo(() => {
    const names = new Map<string, { id: string; name: string }>();
    for (const s of db.staff || []) {
      if (s.role === 'Teacher' && s.status === 'Active') {
        names.set(s.id, { id: s.id, name: s.name });
      }
    }
    for (const u of db.users || []) {
      if (u.role === 'teacher' && u.active && !Array.from(names.values()).some((t) => t.name === u.name)) {
        names.set(u.id, { id: u.id, name: u.name });
      }
    }
    return Array.from(names.values());
  }, [db.staff, db.users]);

  const [editId, setEditId] = useState<string | null>(null);
  const [day, setDay] = useState<TimetableDay>('Monday');
  const [period, setPeriod] = useState(1);
  const [periodKey, setPeriodKey] = useState('1');
  const [entryType, setEntryType] = useState<TimetableSlotType>('class');
  const [className, setClassName] = useState(db.classes[0] || 'Class 5');
  const [subject, setSubject] = useState('');
  const [teacherName, setTeacherName] = useState(teacherList[0]?.name || '');
  const [teacherId, setTeacherId] = useState(teacherList[0]?.id || '');
  const [start, setStart] = useState('08:00');
  const [end, setEnd] = useState('08:45');
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});

  const [classFilter, setClassFilter] = useState<string>(
    studentSelf?.className || (user.role === 'teacher' && user.classes?.length ? user.classes[0] : 'All')
  );
  const [teacherFilter, setTeacherFilter] = useState<string>(user.role === 'teacher' ? user.name : 'All');

  const resetForm = () => {
    setEditId(null);
    setDay('Monday');
    setPeriod(1);
    setPeriodKey(periodsList[0]?.key || '1');
    setEntryType('class');
    setClassName(db.classes[0] || 'Class 5');
    setSubject('');
    setTeacherName(teacherList[0]?.name || '');
    setTeacherId(teacherList[0]?.id || '');
    setStart(periodsList[0]?.start || '08:00');
    setEnd(periodsList[0]?.end || '08:45');
    setNotes('');
    setCustomFields({});
  };

  const applySlotTypePreset = (nextType: TimetableSlotType) => {
    setEntryType(nextType);
    const prevDefaults = Object.values(TIMETABLE_SLOT_TYPE_META).map((m) => m.defaultTitle);
    const shouldAutofillTitle = !subject.trim() || prevDefaults.includes(subject.trim());
    if (nextType === 'break') {
      if (shouldAutofillTitle) setSubject(TIMETABLE_SLOT_TYPE_META.break.defaultTitle);
      setClassName('All Classes');
      setTeacherName('Campus-Wide');
      setTeacherId('');
      if (!editId) {
        const breakPeriod = periodsList.find((p) => p.defaultType === 'break' || /break/i.test(p.label));
        if (breakPeriod) {
          setPeriod(breakPeriod.order);
          setPeriodKey(breakPeriod.key);
          if (breakPeriod.start) setStart(breakPeriod.start);
          if (breakPeriod.end) setEnd(breakPeriod.end);
        } else {
          setPeriod(4);
          setPeriodKey('4');
          setStart(PERIOD_TIME_WINDOWS[4].start);
          setEnd(PERIOD_TIME_WINDOWS[4].end);
        }
      }
      if (!notes.trim()) setNotes('Mid-day break & refreshment interval');
    } else if (nextType === 'assembly') {
      if (shouldAutofillTitle) setSubject(TIMETABLE_SLOT_TYPE_META.assembly.defaultTitle);
      setClassName('All Classes');
      setTeacherName('Campus-Wide');
      setTeacherId('');
      if (!editId) {
        setPeriod(1);
        setPeriodKey('1');
        setStart(PERIOD_TIME_WINDOWS[1].start);
        setEnd(PERIOD_TIME_WINDOWS[1].end);
      }
    } else if (nextType === 'activity' || nextType === 'other') {
      if (shouldAutofillTitle) setSubject(TIMETABLE_SLOT_TYPE_META[nextType].defaultTitle);
      if (!teacherName || teacherName === 'Campus-Wide') {
        setTeacherName('Visiting Faculty');
        setTeacherId('');
      }
    } else {
      if (prevDefaults.includes(subject.trim())) setSubject('');
      if (className === 'All Classes') {
        setClassName(db.classes[0] || 'Class 5');
      }
      if (teacherName === 'Campus-Wide' || teacherName === 'No Teacher / Self-Study') {
        setTeacherName(teacherList[0]?.name || 'Visiting Faculty');
        setTeacherId(teacherList[0]?.id || '');
      }
    }
  };

  const handleSuggestRandom = () => {
    const draft = pickRandomTimetableSlot(db, db.timetable || []);
    if (!draft) {
      onToast('No open random slot found across Monday–Saturday.', 'error');
      return;
    }
    setEditId(null);
    setDay(draft.day);
    setPeriod(draft.period);
    setPeriodKey(draft.periodKey || String(draft.period));
    setEntryType(draft.entryType || 'other');
    setClassName(draft.className);
    setSubject(draft.subject);
    setTeacherName(draft.teacherName);
    setTeacherId(draft.teacherId || '');
    setStart(draft.start || '09:00');
    setEnd(draft.end || '09:45');
    setNotes(draft.notes || '');
    onToast(`Suggested: ${draft.subject} (${draft.day} ${draft.periodLabel || `Period ${draft.period}`}). Review or click Add.`);
  };

  const handleQuickAddRandom = () => {
    if (!canManage) return;
    const draft = pickRandomTimetableSlot(db, db.timetable || []);
    if (!draft) {
      onToast('All timetable periods are currently full.', 'error');
      return;
    }
    onSaveTimetableEntry({ id: uid('TT'), ...draft }, false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (editId && !canEditExisting) {
      onToast('Editing existing timetable entries requires Director permission.', 'error');
      return;
    }
    if (!subject.trim() || !className) {
      onToast('Class and subject / activity title are required.', 'error');
      return;
    }
    const cfError = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('timetable') || [],
      customFields
    );
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }
    const cleanCf = sanitizeCustomFieldsForRecord(customFields);

    const activePeriodDef =
      periodsList.find((p) => p.key === periodKey || String(p.order) === periodKey) ||
      resolveTimetablePeriodSelection(periodsList, periodKey || String(period));

    const candidate: TimetableEntry = {
      id: editId || uid('TT'),
      day,
      period: Math.min(24, Math.max(1, Number(activePeriodDef.order || period) || 1)),
      periodKey: activePeriodDef.key,
      periodLabel: activePeriodDef.label,
      className,
      subject: subject.trim(),
      entryType,
      teacherId: teacherId || undefined,
      teacherName: teacherName.trim() || (entryType === 'break' ? 'Campus-Wide' : 'TBA'),
      start: start.trim(),
      end: end.trim(),
      notes: notes.trim() || undefined,
      ...(cleanCf ? { customFields: cleanCf } : {}),
    };

    const conflict = findTimetableConflict(db.timetable || [], candidate, editId || undefined);
    if (conflict) {
      const slotDesc = activePeriodDef.label || `Period ${candidate.period}`;
      const msg =
        conflict.reason === 'class'
          ? `Schedule clash: ${candidate.className} already has ${conflict.existing.subject} on ${candidate.day} (${slotDesc}).`
          : `Teacher clash: ${candidate.teacherName} is already teaching ${conflict.existing.className} (${conflict.existing.subject}) on ${candidate.day} (${slotDesc}).`;
      onToast(msg, 'error');
      return;
    }

    onSaveTimetableEntry(candidate, Boolean(editId));
    resetForm();
  };

  const visibleEntries = useMemo(() => {
    return (db.timetable || []).filter((entry) => {
      const isCampusWide = entry.className === 'All Classes' || entry.entryType === 'break' || entry.entryType === 'assembly';
      if (user.role === 'student' && studentSelf) {
        if (entry.className !== studentSelf.className && entry.className !== 'All Classes') return false;
      } else {
        if (classFilter !== 'All' && entry.className !== classFilter && entry.className !== 'All Classes') return false;
        if (teacherFilter !== 'All' && entry.teacherName !== teacherFilter && !isCampusWide) return false;
      }
      return true;
    });
  }, [db.timetable, user.role, studentSelf, classFilter, teacherFilter]);

  return (
    <div className="space-y-6">
      {canManage && (
        <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {editId ? 'Edit Timetable Slot' : 'Schedule Period, Break Time & Custom Activities'}
              </h3>
              <p className="text-xs text-slate-500">
                Add lectures, campus-wide Break Time / Recess, Assemblies, Labs, or add custom periods right inside the Period list.
              </p>
            </div>
            <TableFieldsManagerButton tableKey="timetable" tableLabel="Timetable" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="ttSlotType" className="mb-1 block text-xs font-semibold text-slate-600">Slot Type</label>
              <SmartSelect
                id="ttSlotType"
                listKey="timetable_slot_type"
                value={entryType}
                onChange={(e) => applySlotTypePreset(e.target.value as TimetableSlotType)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {(Object.keys(TIMETABLE_SLOT_TYPE_META) as TimetableSlotType[]).map((t) => (
                  <option key={t} value={t}>
                    {TIMETABLE_SLOT_TYPE_META[t].label}
                  </option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="ttDay" className="mb-1 block text-xs font-semibold text-slate-600">Day</label>
              <SmartSelect
                id="ttDay"
                value={day}
                onChange={(e) => setDay(e.target.value as TimetableDay)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {TIMETABLE_DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="ttPeriod" className="mb-1 block text-xs font-semibold text-slate-600">
                Period / Break Slot
              </label>
              <SmartSelect
                id="ttPeriod"
                listKey="timetable_periods"
                value={periodKey}
                onChange={(e) => {
                  const sel = resolveTimetablePeriodSelection(periodsList, e.target.value);
                  setPeriodKey(sel.key);
                  setPeriod(sel.order);
                  if (!editId && sel.start) setStart(sel.start);
                  if (!editId && sel.end) setEnd(sel.end);
                  if (!editId && sel.defaultType && sel.defaultType !== 'class') {
                    setEntryType(sel.defaultType);
                    if (!subject.trim()) setSubject(sel.label);
                    if (sel.defaultType === 'break' || sel.defaultType === 'assembly') {
                      setClassName('All Classes');
                      setTeacherName('Campus-Wide');
                      setTeacherId('');
                    }
                  }
                }}
                onCustomOptionAdded={(newLabel) => {
                  const added = dynamicCtx
                    ? dynamicCtx.addTimetablePeriod(newLabel)
                    : resolveTimetablePeriodSelection(periodsList, newLabel);
                  setPeriodKey(added.key);
                  setPeriod(added.order);
                  if (added.start) setStart(added.start);
                  if (added.end) setEnd(added.end);
                  if (added.defaultType && added.defaultType !== 'class') {
                    setEntryType(added.defaultType);
                    if (!subject.trim()) setSubject(added.label);
                    if (added.defaultType === 'break' || added.defaultType === 'assembly') {
                      setClassName('All Classes');
                      setTeacherName('Campus-Wide');
                      setTeacherId('');
                    }
                  }
                  onToast(`Added "${added.label}" to Period list.`);
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                {periodsList.map((pDef) => (
                  <option key={pDef.key} value={pDef.key}>
                    {pDef.label}
                  </option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="ttClass" className="mb-1 block text-xs font-semibold text-slate-600">Class / Scope</label>
              <SmartSelect
                id="ttClass"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="All Classes">All Classes (Campus-Wide)</option>
                {db.classes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="ttSubject" className="mb-1 block text-xs font-semibold text-slate-600">
                {entryType === 'class' ? 'Subject *' : 'Activity / Break Title *'}
              </label>
              <SmartInput
                id="ttSubject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
                placeholder={TIMETABLE_SLOT_TYPE_META[entryType].defaultTitle}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="ttTeacher" className="mb-1 block text-xs font-semibold text-slate-600">Supervisor / Teacher</label>
              <SmartSelect
                id="ttTeacher"
                listKey="timetable_supervisors"
                value={teacherName}
                onChange={(e) => {
                  const selName = e.target.value;
                  setTeacherName(selName);
                  const found = teacherList.find((t) => t.name === selName);
                  setTeacherId(found?.id || '');
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="Campus-Wide">Campus-Wide (No clash lock)</option>
                <option value="No Teacher / Self-Study">No Teacher / Self-Study</option>
                {teacherList.map((t) => (
                  <option key={t.id} value={t.name}>
                    {t.name}
                  </option>
                ))}
                <option value="Visiting Faculty">Visiting Faculty</option>
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="ttStart" className="mb-1 block text-xs font-semibold text-slate-600">Start Time</label>
              <SmartInput
                id="ttStart"
                type="time"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="ttEnd" className="mb-1 block text-xs font-semibold text-slate-600">End Time</label>
              <SmartInput
                id="ttEnd"
                type="time"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <label htmlFor="ttNotes" className="mb-1 block text-xs font-semibold text-slate-600">Notes / Room / Details (Optional)</label>
              <SmartInput
                id="ttNotes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Room 4, Science Lab, Canteen Break, Guest Lecture..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="mt-4">
            <DynamicFormFields
              tableKey="timetable"
              values={customFields}
              onChange={setCustomFields}
              context={{ className, name: subject, day }}
            />
          </div>

          {/* All Timetable Action Buttons Below Form */}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <button
              type="submit"
              className="whitespace-nowrap shrink-0 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              {editId ? 'Update Slot' : 'Add to Timetable'}
            </button>
            <button
              type="button"
              onClick={() => {
                const breakDef = dynamicCtx
                  ? dynamicCtx.addTimetablePeriod({
                      key: 'break_time',
                      order: 4,
                      label: 'Break Time',
                      start: '10:15',
                      end: '10:45',
                      defaultType: 'break',
                    })
                  : resolveTimetablePeriodSelection(periodsList, 'Break Time');
                setPeriodKey(breakDef.key);
                setPeriod(breakDef.order);
                applySlotTypePreset('break');
              }}
              className="whitespace-nowrap shrink-0 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              + Break Time Preset
            </button>
            <button
              type="button"
              onClick={handleSuggestRandom}
              className="whitespace-nowrap shrink-0 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              Fill Random Activity
            </button>
            <button
              type="button"
              onClick={handleQuickAddRandom}
              className="whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Quick Add Random
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              {editId ? 'Cancel Edit' : 'Clear Form'}
            </button>
          </div>
        </form>
      )}

      {/* Weekly Matrix Grid */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Weekly Timetable Grid {studentSelf ? `(${studentSelf.className})` : ''}
            </h3>
            <p className="text-xs text-slate-500">{visibleEntries.length} scheduled slot(s)</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {user.role !== 'student' && (
              <>
                <SmartSelect
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                >
                  <option value="All">All Classes</option>
                  <option value="All Classes">Campus-Wide Breaks &amp; Events</option>
                  {db.classes.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </SmartSelect>
                <SmartSelect
                  value={teacherFilter}
                  onChange={(e) => setTeacherFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                >
                  <option value="All">All Teachers</option>
                  {teacherList.map((t) => (
                    <option key={t.id} value={t.name}>
                      {t.name}
                    </option>
                  ))}
                </SmartSelect>
                {(classFilter !== 'All' || teacherFilter !== 'All') && (
                  <button
                    type="button"
                    onClick={() => {
                      setClassFilter('All');
                      setTeacherFilter('All');
                    }}
                    className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Clear Filters
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() =>
                onPrintTable(
                  'Weekly Timetable',
                  ['Day', 'Period', 'Type', 'Time', 'Class / Scope', 'Subject / Activity', 'Teacher', 'Notes'],
                  visibleEntries
                    .slice()
                    .sort((a, b) => TIMETABLE_DAYS.indexOf(a.day) - TIMETABLE_DAYS.indexOf(b.day) || a.period - b.period)
                    .map((e) => [
                      e.day,
                      e.periodLabel || `Period ${e.period}`,
                      TIMETABLE_SLOT_TYPE_META[e.entryType || 'class'].label,
                      `${e.start || ''} - ${e.end || ''}`,
                      e.className,
                      e.subject,
                      e.teacherName,
                      e.notes || '',
                    ]),
                  true
                )
              }
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Print Timetable
            </button>
            <button
              type="button"
              onClick={() =>
                downloadCSV(
                  `timetable-${todayISO()}.csv`,
                  ['ID', 'Day', 'Period', 'Type', 'Start', 'End', 'Class', 'Subject', 'Teacher', 'Notes'],
                  visibleEntries.map((e) => [
                    e.id,
                    e.day,
                    e.periodLabel || e.period,
                    e.entryType || 'class',
                    e.start || '',
                    e.end || '',
                    e.className,
                    e.subject,
                    e.teacherName,
                    e.notes || '',
                  ])
                )
              }
              className="whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Export CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="p-2.5 font-bold">Period</th>
                {TIMETABLE_DAYS.map((d) => (
                  <th key={d} className="min-w-[140px] p-2.5 font-bold">
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {periodsList.map((pDef) => (
                <tr key={pDef.key} className="align-top">
                  <td className="p-2.5 font-mono-num font-bold text-slate-700">
                    <div>{pDef.label}</div>
                    {(pDef.start || pDef.end) && (
                      <div className="text-[10px] font-normal text-slate-400">
                        {pDef.start || '—'} – {pDef.end || '—'}
                      </div>
                    )}
                  </td>
                  {TIMETABLE_DAYS.map((d) => {
                    const slotItems = visibleEntries.filter(
                      (e) => e.day === d && String(e.periodKey || e.period) === String(pDef.key)
                    );
                    return (
                      <td key={d} className="p-2">
                        {slotItems.length > 0 ? (
                          <div className="space-y-1.5">
                            {slotItems.map((item) => {
                              const stype = item.entryType || 'class';
                              const meta = TIMETABLE_SLOT_TYPE_META[stype] || TIMETABLE_SLOT_TYPE_META.other;
                              return (
                                <div
                                  key={item.id}
                                  className={`rounded-xl border p-2 text-[11px] ${meta.cardClass}`}
                                >
                                  {stype !== 'class' && (
                                    <span className={`mb-1 inline-block rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${meta.badgeClass}`}>
                                      {meta.label}
                                    </span>
                                  )}
                                  <div className="font-bold text-slate-900">{item.subject}</div>
                                  <div className="font-semibold text-blue-700">{item.className}</div>
                                  <div className="text-slate-600">{item.teacherName}</div>
                                  {item.notes && (
                                    <div className="mt-0.5 text-[10px] italic text-slate-500">{item.notes}</div>
                                  )}
                                  {item.customFields &&
                                    Object.entries(item.customFields).map(([ck, cv]) => (
                                      <div key={ck} className="mt-0.5 text-[10px] text-indigo-700">
                                        {ck}: {String(cv)}
                                      </div>
                                    ))}
                                  {(item.start || item.end) && (
                                    <div className="font-mono-num text-[10px] text-slate-400">
                                      {item.start || '—'} – {item.end || '—'}
                                    </div>
                                  )}
                                  {canManage && (
                                    <div className="mt-1 flex gap-1">
                                      {canEditExisting && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditId(item.id);
                                            setDay(item.day);
                                            setPeriod(item.period);
                                            setPeriodKey(item.periodKey || String(item.period));
                                            setEntryType(item.entryType || 'class');
                                            setClassName(item.className);
                                            setSubject(item.subject);
                                            setTeacherName(item.teacherName);
                                            setTeacherId(item.teacherId || '');
                                            setStart(item.start || '');
                                            setEnd(item.end || '');
                                            setNotes(item.notes || '');
                                            setCustomFields(item.customFields ? { ...item.customFields } : {});
                                            window.scrollTo({ top: 0, behavior: 'smooth' });
                                          }}
                                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700"
                                        >
                                          Edit
                                        </button>
                                      )}
                                      {canDelete && (
                                        <button
                                          type="button"
                                          onClick={() => onDeleteTimetableEntry(item.id)}
                                          className="rounded border border-rose-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-rose-700"
                                        >
                                          Del
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-300">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/* ============================================================
   NOTICE BOARD SECTION
   ============================================================ */
interface NoticesSectionProps {
  db: AcademyDB;
  user: UserAccount;
  institutionScope?: InstitutionLevel;
  onSaveNotice: (notice: Notice, isEdit: boolean) => void;
  onDeleteNotice: (id: string) => void;
  onPrintTable: (title: string, headers: string[], rows: (string | number)[][]) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const NoticesSection: React.FC<NoticesSectionProps> = ({
  db,
  user,
  institutionScope,
  onSaveNotice,
  onDeleteNotice,
  onPrintTable,
  onToast,
}) => {
  const canManage = canUser(user, 'manageNotices');
  const canEditExisting = canUser(user, 'editExisting', db.securityConfig);
  const canDelete = canUser(user, 'delete');
  const dynamicCtx = useDynamicSchemaOptional();
  const effectiveLevel = institutionScope || db.securityConfig?.institutionLevel || 'all';
  const levelFeatures = useMemo(() => getEducationLevelFeatures(effectiveLevel), [effectiveLevel]);

  const [editId, setEditId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState<string>('all');
  const [message, setMessage] = useState('');
  const [date, setDate] = useState(todayISO());
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});

  const [search, setSearch] = useState('');
  const [audFilter, setAudFilter] = useState('All');

  const studentSelf = useMemo(
    () => (user.role === 'student' ? db.students.find((s) => s.id === user.studentId) : undefined),
    [db.students, user]
  );

  const visibleNotices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (db.notices || []).filter((n) => {
      if (!canManage) {
        const matchesUser =
          n.target === 'all' ||
          n.target === user.role ||
          (n.target === 'staff' && ['teacher', 'operator', 'class4', 'bodyguard'].includes(user.role)) ||
          Boolean(studentSelf && n.target === studentSelf.className) ||
          Boolean(user.role === 'teacher' && (user.classes || []).includes(n.target));
        if (!matchesUser) return false;
      }
      if (audFilter !== 'All' && n.target !== audFilter) return false;
      if (q && !`${n.title} ${n.message} ${n.author} ${n.target}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [db.notices, canManage, user, studentSelf, audFilter, search]);

  const resetForm = () => {
    setEditId(null);
    setTitle('');
    setTarget('all');
    setMessage('');
    setDate(todayISO());
    setCustomFields({});
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (editId && !canEditExisting) {
      onToast('Editing existing notices requires Director permission.', 'error');
      return;
    }
    if (!title.trim() || !message.trim()) {
      onToast('Notice title and message are required.', 'error');
      return;
    }
    const cfError = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('notices') || [],
      customFields
    );
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }
    const cleanCf = sanitizeCustomFieldsForRecord(customFields);
    onSaveNotice(
      {
        id: editId || uid('NTC'),
        title: title.trim(),
        target,
        message: message.trim(),
        date: date || todayISO(),
        author: user.name,
        ...(cleanCf ? { customFields: cleanCf } : {}),
      },
      Boolean(editId)
    );
    resetForm();
  };

  const instDesc = getInstitutionDescriptor(db.securityConfig?.academyName, db.securityConfig?.institutionLevel);
  const instName = db.securityConfig?.academyName || 'SmartCampus';

  const audienceLabel = (t: string) => {
    if (t === 'all') return `All ${instDesc}`;
    if (t === 'teacher') return 'Teachers';
    if (t === 'student') return 'All Students';
    if (t === 'staff') return 'All Staff';
    if (t === 'class4') return 'Class IV Staff';
    if (t === 'bodyguard') return 'Security Guards';
    return t;
  };

  return (
    <div className="space-y-6">
      {canManage && (
        <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {editId ? `Edit ${instDesc} Notice` : `Post ${instName} Announcement`}
              </h3>
              <p className="text-xs text-slate-500">
                Targeted notices automatically appear inside the recipient portal &amp; bell alerts
              </p>
            </div>
            <TableFieldsManagerButton tableKey="notices" tableLabel="Notices" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Title *</label>
              <SmartInput
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder={levelFeatures.noticePlaceholder}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Target Audience</label>
              <SmartSelect
                listKey="notice_target"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="all">All {instDesc}</option>
                <option value="teacher">Teachers Only</option>
                <option value="student">All Students</option>
                <option value="staff">All Staff</option>
                <option value="class4">Class IV Staff</option>
                <option value="bodyguard">Security Guards</option>
                {db.classes.map((c) => (
                  <option key={c} value={c}>
                    Class: {c}
                  </option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Publish Date</label>
              <SmartInput
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Announcement Details *</label>
              <SmartTextarea
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
                placeholder="Write the notice details..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="mt-4">
            <DynamicFormFields
              tableKey="notices"
              values={customFields}
              onChange={setCustomFields}
              context={{ name: title, date }}
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <button
              type="submit"
              className="whitespace-nowrap shrink-0 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              {editId ? 'Update Notice' : 'Publish Notice'}
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {editId ? 'Cancel Edit' : 'Clear Form'}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900">{instName} Notice Board ({visibleNotices.length})</h3>
          <div className="flex flex-wrap items-center gap-2">
            <SmartInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notices..."
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
            />
            <SmartSelect
              value={audFilter}
              onChange={(e) => setAudFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
            >
              <option value="All">All Audiences</option>
              <option value="all">All {instDesc}</option>
              <option value="teacher">Teachers</option>
              <option value="student">Students</option>
              <option value="staff">Staff</option>
              {db.classes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SmartSelect>
            {(search || audFilter !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setAudFilter('All');
                }}
                className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600"
              >
                Clear Filters
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onPrintTable(
                  'Notice Board Archive',
                  ['Date', 'Audience', 'Title', 'Message', 'Posted By'],
                  visibleNotices.map((n) => [formatDateLabel(n.date), audienceLabel(n.target), n.title, n.message, n.author])
                )
              }
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Print Notices
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {visibleNotices.map((n) => (
            <div key={n.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900">{n.title}</div>
                  <div className="mt-0.5 text-[11px] font-semibold text-slate-500">
                    Audience: <span className="text-blue-700">{audienceLabel(n.target)}</span> · {formatDateLabel(n.date)} · By{' '}
                    {n.author}
                  </div>
                </div>
                {canManage && (
                  <div className="flex items-center gap-1">
                    {canEditExisting && (
                      <button
                        type="button"
                          onClick={() => {
                            setEditId(n.id);
                            setTitle(n.title);
                            setTarget(n.target);
                            setMessage(n.message);
                            setDate(n.date);
                            setCustomFields(n.customFields ? { ...n.customFields } : {});
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => onDeleteNotice(n.id)}
                          className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-slate-700">{n.message}</p>
                {n.customFields && Object.keys(n.customFields).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {Object.entries(n.customFields).map(([ck, cv]) => (
                      <span key={ck} className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
                        {ck}: {String(cv)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          {!visibleNotices.length && (
            <div className="py-8 text-center text-xs text-slate-400">No announcements matching your filter.</div>
          )}
        </div>
      </div>
    </div>
  );
};
