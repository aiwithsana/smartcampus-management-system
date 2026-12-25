import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bot,
  Box,
  Calendar,
  CheckCircle,
  Clock,
  IdCard,
  MapPin,
  Plus,
  Printer,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  AcademyDB,
  CustomFieldsMap,
  GateLog,
  InstitutionLevel,
  Notice,
  ResultRecord,
  SectionId,
  StaffTask,
  Student,
  TableSchemaKey,
  UserAccount,
} from '../types/academy';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import {
  calculateFeeSummary,
  canAccessSection,
  canUser,
  formatDateLabel,
  formatMoney,
  getEducationLevelFeatures,
  getInstitutionAssistantLabel,
  getInstitutionDescriptor,
  getLowAttendanceStudents,
  getTeacherForClass,
  gradeFromPct,
  ROLE_LABELS,
  TIMETABLE_SLOT_TYPE_META,
  todayISO,
  uid,
  visibleExamsForUser,
} from '../utils/academyLogic';
import {
  formatDynamicFieldValue,
  sanitizeCustomFieldsForRecord,
  validateRequiredCustomFields,
} from '../utils/dynamicFields';
import { getRoleTheme } from '../utils/roleThemes';
import {
  DynamicFormFields,
  DynamicTableCells,
  DynamicTableHeaders,
  TableFieldsManagerButton,
} from './DynamicFieldsBar';
import { SmartInput, SmartSelect } from './SmartFields';

interface StudentPortalProps {
  db: AcademyDB;
  user: UserAccount;
  institutionScope?: InstitutionLevel;
  onNavigate?: (sec: SectionId) => void;
  onPrintFeeCard: (studentId: string) => void;
  onPrintProfile: (student: Student) => void;
  onOpenSwatDmc: (result: ResultRecord) => void;
}

export const StudentPortalSection: React.FC<StudentPortalProps> = ({
  db,
  user,
  institutionScope,
  onNavigate,
  onPrintFeeCard,
  onPrintProfile,
  onOpenSwatDmc,
}) => {
  const s = db.students.find((x) => x.id === user.studentId);
  const roleTheme = getRoleTheme(user.role);

  const academyName = db.securityConfig?.academyName || 'SmartCampus';
  const effectiveLevel = institutionScope || db.securityConfig?.institutionLevel || 'all';
  const instDesc = getInstitutionDescriptor(academyName, effectiveLevel);
  const levelFeatures = getEducationLevelFeatures(effectiveLevel);

  if (!s) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Your account is not linked to a student record yet. Please contact the {instDesc} Director.
      </div>
    );
  }

  const fs = calculateFeeSummary(db, s.id);
  const att = db.attendance.filter((a) => a.studentId === s.id).sort((a, b) => b.date.localeCompare(a.date));
  const attPctNum = att.length ? Math.round((att.filter((a) => a.status === 'Present').length / att.length) * 100) : 0;
  const attRate = att.length ? `${attPctNum}%` : '—';
  const feePaidPct = fs.total > 0 ? Math.min(100, Math.round((fs.paid / fs.total) * 100)) : 0;
  const pays = db.fees.filter((f) => f.studentId === s.id).sort((a, b) => b.date.localeCompare(a.date));
  const res = db.results.filter((r) => r.studentId === s.id);
  const teachers = getTeacherForClass(db, s.className);
  const notices = db.notices
    .filter((n) => n.target === 'all' || n.target === 'student' || n.target === s.className)
    .slice()
    .reverse();
  const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const myTimetable = (db.timetable || [])
    .filter((t) => t.className === s.className || t.className === 'All Classes')
    .slice()
    .sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || a.period - b.period);

  return (
    <div className="space-y-6">
      <div
        style={{ background: roleTheme.bannerGradient }}
        className="flex flex-col gap-4 rounded-2xl p-6 text-white shadow-lg sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-center gap-4">
          {s.photo ? (
            <img src={s.photo} alt={s.name} className="h-16 w-16 rounded-2xl object-cover border-2 border-white/40 shadow" />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/20 text-xl font-bold text-white border border-white/30">
              {s.name.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <div className="text-[11px] font-semibold text-white/80">{roleTheme.atmosphereTitle}</div>
            <h1 className="text-xl font-bold text-white">{s.name}</h1>
            <p className="text-xs text-white/85">
              {s.id} · Roll No {s.rollNo || '—'} · {s.className} · Guardian: {s.guardian}
            </p>
            {teachers.length > 0 && (
              <p className="mt-0.5 text-xs font-medium text-amber-200">
                Class Teacher: {teachers.map((t) => t.name).join(', ')}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {onNavigate && canAccessSection(user, 'campus3d') && (
            <button
              type="button"
              onClick={() => onNavigate('campus3d')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25 whitespace-nowrap"
            >
              <Box className="h-3.5 w-3.5" />
              3D Space Observatory
            </button>
          )}
          {onNavigate && canAccessSection(user, 'schoolAssistant') && (
            <button
              type="button"
              onClick={() => onNavigate('schoolAssistant')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25 whitespace-nowrap"
            >
              <Bot className="h-3.5 w-3.5" />
              Voice Study Buddy
            </button>
          )}
          {onNavigate && canAccessSection(user, 'campusMap') && (
            <button
              type="button"
              onClick={() => onNavigate('campusMap')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25 whitespace-nowrap"
            >
              <MapPin className="h-3.5 w-3.5" />
              Campus &amp; Bus Map
            </button>
          )}
          <button
            type="button"
            onClick={() => onPrintFeeCard(s.id)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-600 whitespace-nowrap"
          >
            <IdCard className="h-3.5 w-3.5" />
            Print My Fee Card
          </button>
          <button
            type="button"
            onClick={() => onPrintProfile(s)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-100 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Profile
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Attendance Rate</div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-slate-900">{attRate}</div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-blue-600" style={{ width: `${attPctNum}%` }} />
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Fee Paid</div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-emerald-700">{formatMoney(fs.paid)}</div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${feePaidPct}%` }} />
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Remaining Balance</div>
          <div className={`mt-1 font-mono-num text-2xl font-bold ${fs.due > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
            {formatMoney(fs.due)}
          </div>
          <div className="mt-1 text-[11px] font-mono-num text-slate-500">of {formatMoney(fs.total)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Exam Results</div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-slate-900">{res.length}</div>
          <div className="mt-1 text-[11px] text-slate-500">{s.className}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-bold text-slate-900">My Exam Results</h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Exam</th>
                <th className="px-3 py-2 text-right font-semibold">Marks</th>
                <th className="px-3 py-2 text-right font-semibold">%</th>
                <th className="px-3 py-2 font-semibold">Grade</th>
                <th className="px-3 py-2 font-semibold">DMC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {res.map((r) => {
                const ex = db.exams.find((e) => e.id === r.examId);
                const p = r.totalMarks > 0 ? (100 * r.marks) / r.totalMarks : 0;
                return (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-semibold text-slate-900">{ex?.name || r.examId}</td>
                    <td className="px-3 py-2 text-right font-mono-num">{r.marks} / {r.totalMarks}</td>
                    <td className="px-3 py-2 text-right font-mono-num">{p.toFixed(1)}%</td>
                    <td className="px-3 py-2 font-bold">{r.grade || gradeFromPct(p)}</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => onOpenSwatDmc(r)}
                        className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                      >
                        <Award className="h-3 w-3" />
                        {levelFeatures.dmcShortLabel}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {res.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-500">No exam results yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-bold text-slate-900">{academyName} Notices</h2>
          <div className="space-y-2.5">
            {notices.map((n) => (
              <div key={n.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-xs font-bold text-slate-900">{n.title}</div>
                <p className="mt-1 text-xs text-slate-600">{n.message}</p>
                <div className="mt-1.5 text-[11px] text-slate-400">{n.date} · {n.author}</div>
              </div>
            ))}
            {notices.length === 0 && <p className="text-xs text-slate-500">No notices right now.</p>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-bold text-slate-900">My Fee Payments</h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Receipt</th>
                <th className="px-3 py-2 font-semibold">Date</th>
                <th className="px-3 py-2 font-semibold">Type</th>
                <th className="px-3 py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pays.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2 font-mono-num">{p.receiptNo || p.id}</td>
                  <td className="px-3 py-2 font-mono-num">{p.date}</td>
                  <td className="px-3 py-2">{p.type}</td>
                  <td className="px-3 py-2 text-right font-mono-num font-semibold text-emerald-700">{formatMoney(p.amount)}</td>
                </tr>
              ))}
              {pays.length === 0 && (
                <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-500">No payments recorded.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-bold text-slate-900">My Attendance History</h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Date</th>
                <th className="px-3 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {att.slice(0, 20).map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2 font-mono-num">{a.date}</td>
                  <td className={`px-3 py-2 font-semibold ${a.status === 'Present' ? 'text-emerald-700' : a.status === 'Absent' ? 'text-red-600' : 'text-amber-700'}`}>
                    {a.status}
                  </td>
                </tr>
              ))}
              {att.length === 0 && (
                <tr><td colSpan={2} className="px-3 py-6 text-center text-slate-500">No attendance records yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* My Class Timetable */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-blue-600" />
            <h2 className="text-base font-bold text-slate-900">My Weekly Timetable ({s.className})</h2>
          </div>
          {onNavigate && canAccessSection(user, 'timetable') && (
            <button
              type="button"
              onClick={() => onNavigate('timetable')}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Open Full Grid
            </button>
          )}
        </div>
        {myTimetable.length > 0 ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {myTimetable.map((slot) => {
              const meta = TIMETABLE_SLOT_TYPE_META[slot.entryType || 'class'];
              return (
                <div key={slot.id} className={`rounded-xl border p-3 text-xs ${meta.cardClass}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-blue-800">{slot.day}</span>
                    <span className="font-mono-num text-[11px] font-semibold text-slate-600">Period {slot.period}</span>
                  </div>
                  {(slot.entryType && slot.entryType !== 'class') && (
                    <span className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${meta.badgeClass}`}>
                      {meta.label}
                    </span>
                  )}
                  <div className="mt-1 text-sm font-bold text-slate-900">{slot.subject}</div>
                  <div className="mt-0.5 text-[11px] text-slate-600">
                    {slot.teacherName}
                    {(slot.start || slot.end) ? ` · ${slot.start || ''} – ${slot.end || ''}` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500">No timetable periods scheduled yet for {s.className}.</p>
        )}
      </div>
    </div>
  );
};

interface StaffPortalProps {
  db: AcademyDB;
  user: UserAccount;
  onNavigate?: (sec: SectionId) => void;
  onAddNotice: (notice: Notice) => void;
  onDeleteNotice: (id: string) => void;
  onAddTask: (task: StaffTask) => void;
  onUpdateTaskStatus: (id: string, status: StaffTask['status']) => void;
  onAddGateLog: (log: GateLog) => void;
  onCheckOutGateLog: (id: string) => void;
}

export const StaffPortalSection: React.FC<StaffPortalProps> = ({
  db,
  user,
  onNavigate,
  onAddNotice,
  onDeleteNotice,
  onAddTask,
  onUpdateTaskStatus,
  onAddGateLog,
  onCheckOutGateLog,
}) => {
  const dynamicCtx = useDynamicSchemaOptional();
  const r = user.role;
  const canDel = canUser(user, 'delete');
  const roleTheme = getRoleTheme(user.role);
  const academyName = db.securityConfig?.academyName || 'SmartCampus';
  const assistantLabel = getInstitutionAssistantLabel(academyName, db.securityConfig?.institutionLevel);

  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeTarget, setNoticeTarget] = useState<Notice['target']>('all');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [noticeCustomFields, setNoticeCustomFields] = useState<CustomFieldsMap>({});
  const [noticeErr, setNoticeErr] = useState('');

  const [taskAssignee, setTaskAssignee] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskArea, setTaskArea] = useState('');
  const [taskDue] = useState(todayISO());
  const [taskCustomFields, setTaskCustomFields] = useState<CustomFieldsMap>({});
  const [taskErr, setTaskErr] = useState('');

  const [linkedStudentId, setLinkedStudentId] = useState('');
  const [visitorName, setVisitorName] = useState('');
  const [visitorPhone, setVisitorPhone] = useState('');
  const [visitorPurpose, setVisitorPurpose] = useState('');
  const [visitorGate, setVisitorGate] = useState(user.designation || 'Main Gate #1');
  const [gateCustomFields, setGateCustomFields] = useState<CustomFieldsMap>({});
  const [gateErr, setGateErr] = useState('');

  const renderCardCustomBadges = (tableKey: TableSchemaKey, cf?: CustomFieldsMap) => {
    const cols = dynamicCtx?.getFieldsForTable(tableKey).filter((f) => f.showInTable !== false) || [];
    if (!cols.length || !cf) return null;
    const populated = cols.filter((col) => cf[col.key] !== undefined && cf[col.key] !== '');
    if (!populated.length) return null;
    return (
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {populated.map((col) => (
          <span
            key={col.key}
            className="rounded border border-indigo-100 bg-indigo-50/70 px-2 py-0.5 text-[10px] font-medium text-indigo-900"
          >
            {col.label}: <strong>{formatDynamicFieldValue(col, cf[col.key])}</strong>
          </span>
        ))}
      </div>
    );
  };

  const notices = db.notices
    .filter((n) => {
      if (r === 'director' || r === 'operator') return true;
      if (n.target === 'all' || n.target === r) return true;
      if (n.target === 'staff' && ['teacher', 'class4', 'bodyguard'].includes(r)) return true;
      if (r === 'teacher' && (user.classes || []).includes(n.target)) return true;
      return false;
    })
    .slice()
    .reverse();

  const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const myTimetable = (db.timetable || [])
    .filter((t) =>
      r === 'director' ||
      r === 'operator' ||
      t.teacherName.toLowerCase() === user.name.toLowerCase() ||
      (r === 'teacher' && (user.classes || []).includes(t.className))
    )
    .slice()
    .sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || a.period - b.period);

  const lowAttendance =
    r === 'director' || r === 'operator' || r === 'teacher'
      ? getLowAttendanceStudents(db, 75, 3, r === 'teacher' ? user.classes || [] : undefined)
      : [];

  const upcomingExams =
    r === 'director' || r === 'operator' || r === 'teacher'
      ? visibleExamsForUser(db, user).filter((e) => e.status === 'Scheduled')
      : [];

  const myTasks =
    r === 'director' || r === 'operator'
      ? db.staffTasks
      : db.staffTasks.filter((t) => t.assignedToId === user.id);

  const myGateLogs =
    r === 'director' || r === 'operator'
      ? db.gateLogs
      : db.gateLogs.filter((g) => g.guardId === user.id);

  const class4Staff = db.users.filter((u) => u.role === 'class4');

  return (
    <div className="space-y-6">
      <div
        style={{ background: roleTheme.bannerGradient }}
        className="flex flex-col gap-4 rounded-2xl p-6 text-white shadow-lg sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/20 text-lg font-bold text-white border border-white/25">
            {user.name.charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="text-[11px] font-semibold text-white/80">{roleTheme.atmosphereTitle}</div>
            <h1 className="text-lg font-bold text-white">{user.name}</h1>
            <p className="text-xs text-white/85">
              {ROLE_LABELS[r]}
              {user.designation ? ` · Area/Post: ${user.designation}` : ''}
              {user.shift ? ` · Shift: ${user.shift}` : ''}
            </p>
            {r === 'teacher' && (
              <p className="mt-1 text-xs font-medium text-amber-200">
                Assigned Classes: {(user.classes || []).join(', ') || 'None'}
                {user.periods ? ` · Periods: ${user.periods}` : ''}
              </p>
            )}
          </div>
        </div>
        {onNavigate && (
          <div className="flex flex-wrap gap-2">
            {canAccessSection(user, 'campus3d') && (
              <button
                type="button"
                onClick={() => onNavigate('campus3d')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25 whitespace-nowrap"
              >
                <Box className="h-3.5 w-3.5" />
                3D Campus
              </button>
            )}
            {canAccessSection(user, 'campusMap') && (
              <button
                type="button"
                onClick={() => onNavigate('campusMap')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25 whitespace-nowrap"
              >
                <MapPin className="h-3.5 w-3.5" />
                Campus Map
              </button>
            )}
            {canAccessSection(user, 'schoolAssistant') && (
              <button
                type="button"
                onClick={() => onNavigate('schoolAssistant')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25 whitespace-nowrap"
              >
                <Bot className="h-3.5 w-3.5" />
                {assistantLabel}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Institution Notices */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">{academyName} Notices &amp; Instructions</h2>
          {r === 'director' && (
            <TableFieldsManagerButton tableKey="notices" tableLabel="Notices & Instructions" compact />
          )}
        </div>
        {r === 'director' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!noticeTitle.trim() || !noticeMsg.trim()) return;
              const cfErr = validateRequiredCustomFields(
                dynamicCtx?.getFieldsForTable('notices') || [],
                noticeCustomFields
              );
              if (cfErr) {
                setNoticeErr(cfErr);
                return;
              }
              setNoticeErr('');
              onAddNotice({
                id: uid('NTC'),
                title: noticeTitle.trim(),
                target: noticeTarget,
                message: noticeMsg.trim(),
                date: todayISO(),
                author: user.name,
                customFields: sanitizeCustomFieldsForRecord(noticeCustomFields),
              });
              setNoticeTitle('');
              setNoticeMsg('');
              setNoticeCustomFields({});
            }}
            className="mb-4 space-y-3 border-b border-slate-100 pb-4"
          >
            {noticeErr && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700" role="alert">
                {noticeErr}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SmartInput
                aria-label="Notice title"
                value={noticeTitle}
                onChange={(e) => setNoticeTitle(e.target.value)}
                required
                placeholder="Notice title"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <SmartSelect
                aria-label="Notice audience"
                listKey="notice_target"
                value={noticeTarget}
                onChange={(e) => setNoticeTarget(e.target.value as Notice['target'])}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="all">Everyone</option>
                <option value="teacher">Teachers Only</option>
                <option value="student">Students Only</option>
                <option value="class4">Class 4 Staff Only</option>
                <option value="bodyguard">Bodyguards / Security Only</option>
              </SmartSelect>
              <SmartInput
                aria-label="Notice message"
                value={noticeMsg}
                onChange={(e) => setNoticeMsg(e.target.value)}
                required
                placeholder="Notice details..."
                className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <DynamicFormFields
              tableKey="notices"
              values={noticeCustomFields}
              onChange={(next) => {
                setNoticeErr('');
                setNoticeCustomFields(next);
              }}
              context={{ name: noticeTitle, className: noticeTarget }}
            />
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" /> Post Notice
              </button>
              <button
                type="button"
                onClick={() => {
                  setNoticeTitle('');
                  setNoticeMsg('');
                  setNoticeErr('');
                  setNoticeCustomFields({});
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Clear Form
              </button>
            </div>
          </form>
        )}
        <div className="space-y-2.5">
          {notices.map((n) => (
            <div key={n.id} className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  {n.title} <span className="font-normal text-slate-500">· Audience: {n.target}</span>
                </div>
                <p className="mt-1 text-xs text-slate-700">{n.message}</p>
                {renderCardCustomBadges('notices', n.customFields)}
                <div className="mt-1 text-[11px] text-slate-400">{n.date} · {n.author}</div>
              </div>
              {canDel && (
                <button
                  type="button"
                  onClick={() => onDeleteNotice(n.id)}
                  aria-label={`Delete notice ${n.title}`}
                  className="rounded border border-red-200 bg-white px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
          {notices.length === 0 && <p className="text-xs text-slate-500">No notices available.</p>}
        </div>
      </div>

      {/* Teacher / Academic Operational Panels */}
      {(r === 'teacher' || r === 'director' || r === 'operator') && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Weekly Timetable Slots */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">
                  {r === 'teacher' ? 'My Teaching Periods' : 'Weekly Timetable Snapshot'}
                </h2>
              </div>
              {onNavigate && canAccessSection(user, 'timetable') && (
                <button
                  type="button"
                  onClick={() => onNavigate('timetable')}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Open Timetable
                </button>
              )}
            </div>
            {myTimetable.length > 0 ? (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {myTimetable.slice(0, 8).map((slot) => (
                  <div key={slot.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                    <div>
                      <span className="font-bold text-slate-900">{slot.subject}</span> ·{' '}
                      <span className="font-semibold text-blue-700">{slot.className}</span>
                      <div className="text-[11px] text-slate-500">{slot.teacherName}</div>
                    </div>
                    <div className="text-right font-mono-num">
                      <div className="font-semibold text-slate-800">{slot.day} · P{slot.period}</div>
                      {(slot.start || slot.end) && (
                        <div className="text-[10px] text-slate-400">{slot.start} – {slot.end}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">No periods assigned yet.</p>
            )}
          </div>

          {/* Low-Attendance & Upcoming Exams */}
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-2 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <h2 className="text-sm font-bold text-slate-900">Low-Attendance Alert (&lt;75%)</h2>
              </div>
              {lowAttendance.length > 0 ? (
                <div className="space-y-1.5 text-xs">
                  {lowAttendance.slice(0, 5).map((item) => (
                    <div key={item.student.id} className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5">
                      <div>
                        <span className="font-semibold text-slate-900">{item.student.name}</span>{' '}
                        <span className="text-slate-500">({item.student.className})</span>
                      </div>
                      <span className="font-mono-num font-bold text-amber-800">
                        {item.pct}% ({item.present}/{item.total})
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No students below 75% (min. 3 marked days).</p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-2 flex items-center gap-2">
                <Calendar className="h-4 w-4 text-indigo-600" />
                <h2 className="text-sm font-bold text-slate-900">Upcoming Scheduled Exams</h2>
              </div>
              {upcomingExams.length > 0 ? (
                <div className="space-y-1.5 text-xs">
                  {upcomingExams.slice(0, 4).map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
                      <div>
                        <span className="font-semibold text-slate-900">{ex.name}</span>{' '}
                        <span className="text-slate-500">({ex.className})</span>
                      </div>
                      <span className="font-mono-num text-[11px] font-semibold text-indigo-700">
                        {formatDateLabel(ex.date)} · {ex.totalMarks}m
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No upcoming scheduled exams.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Class 4 Duty Checklist */}
      {(r === 'class4' || r === 'director') && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Class 4 Duty Checklist</h2>
            {r === 'director' && (
              <TableFieldsManagerButton tableKey="staffTasks" tableLabel="Class 4 Duty Tasks" compact />
            )}
          </div>
          {r === 'director' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!taskAssignee || !taskTitle.trim()) return;
                const cfErr = validateRequiredCustomFields(
                  dynamicCtx?.getFieldsForTable('staffTasks') || [],
                  taskCustomFields
                );
                if (cfErr) {
                  setTaskErr(cfErr);
                  return;
                }
                setTaskErr('');
                onAddTask({
                  id: uid('TSK'),
                  assignedToId: taskAssignee,
                  title: taskTitle.trim(),
                  area: taskArea.trim() || 'Campus',
                  dueDate: taskDue,
                  status: 'Pending',
                  customFields: sanitizeCustomFieldsForRecord(taskCustomFields),
                });
                setTaskTitle('');
                setTaskArea('');
                setTaskCustomFields({});
              }}
              className="mb-4 space-y-3 border-b border-slate-100 pb-4"
            >
              {taskErr && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700" role="alert">
                  {taskErr}
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <SmartSelect
                  aria-label="Assign task to Class 4 staff"
                  value={taskAssignee}
                  onChange={(e) => setTaskAssignee(e.target.value)}
                  required
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">Select Class 4 staff</option>
                  {class4Staff.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </SmartSelect>
                <SmartInput
                  aria-label="Duty description"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  required
                  placeholder="Duty / task description"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <SmartInput
                  aria-label="Duty area"
                  value={taskArea}
                  onChange={(e) => setTaskArea(e.target.value)}
                  placeholder="Area (e.g. Ground Floor)"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <DynamicFormFields
                tableKey="staffTasks"
                values={taskCustomFields}
                onChange={(next) => {
                  setTaskErr('');
                  setTaskCustomFields(next);
                }}
                context={{ name: taskTitle, className: taskArea }}
              />
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  + Assign Duty
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTaskTitle('');
                    setTaskArea('');
                    setTaskErr('');
                    setTaskCustomFields({});
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Clear Form
                </button>
              </div>
            </form>
          )}
          <div className="space-y-2">
            {myTasks.map((t) => {
              const assignee = db.users.find((u) => u.id === t.assignedToId);
              return (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{t.title}</div>
                    <div className="text-[11px] text-slate-500">
                      Area: {t.area} · Due: {t.dueDate}
                      {r === 'director' && assignee ? ` · Staff: ${assignee.name}` : ''}
                    </div>
                    {renderCardCustomBadges('staffTasks', t.customFields)}
                  </div>
                  <SmartSelect
                    aria-label={`Status for ${t.title}`}
                    listKey="task_status"
                    value={t.status}
                    onChange={(e) => onUpdateTaskStatus(t.id, e.target.value as StaffTask['status'])}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
                  >
                    <option value="Pending">Pending</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Completed">Completed</option>
                  </SmartSelect>
                </div>
              );
            })}
            {myTasks.length === 0 && <p className="text-xs text-slate-500">No duties assigned yet.</p>}
          </div>
        </div>
      )}

      {/* Bodyguard / Security Gate & Visitor Log */}
      {(r === 'bodyguard' || r === 'director') && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              <h2 className="text-base font-bold text-slate-900">Gate Security &amp; Visitor Log</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <TableFieldsManagerButton tableKey="gateLogs" tableLabel="Gate Visitor Logs" compact />
              <SmartSelect
                aria-label="Auto-fill parent from enrolled student"
                value={linkedStudentId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setLinkedStudentId(sid);
                  const st = db.students.find((s) => s.id === sid);
                  if (st) {
                    setVisitorName(`${st.guardian} (Parent of ${st.name} · ${st.className})`);
                    if (st.phone) setVisitorPhone(st.phone);
                    if (!visitorPurpose) setVisitorPurpose('Parent / Guardian campus visit');
                  }
                }}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700"
              >
                <option value="">Auto-fill Parent of Student (Optional)...</option>
                {db.students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.guardian} — Parent of {st.name} ({st.className})
                  </option>
                ))}
              </SmartSelect>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!visitorName.trim() || !visitorPurpose.trim()) return;
              const cfErr = validateRequiredCustomFields(
                dynamicCtx?.getFieldsForTable('gateLogs') || [],
                gateCustomFields
              );
              if (cfErr) {
                setGateErr(cfErr);
                return;
              }
              setGateErr('');
              const now = new Date();
              const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
              onAddGateLog({
                id: uid('GATE'),
                guardId: user.id,
                guardName: user.name,
                visitorName: visitorName.trim(),
                phone: visitorPhone.trim(),
                purpose: visitorPurpose.trim(),
                gate: visitorGate.trim() || 'Main Gate',
                date: todayISO(),
                timeIn: timeStr,
                status: 'Inside',
                customFields: sanitizeCustomFieldsForRecord(gateCustomFields),
              });
              setLinkedStudentId('');
              setVisitorName('');
              setVisitorPhone('');
              setVisitorPurpose('');
              setGateCustomFields({});
            }}
            className="mb-4 space-y-3 border-b border-slate-100 pb-4"
          >
            {gateErr && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700" role="alert">
                {gateErr}
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <SmartInput
                aria-label="Visitor name"
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                required
                placeholder="Visitor / Parent Name"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <SmartInput
                aria-label="Visitor phone"
                value={visitorPhone}
                onChange={(e) => setVisitorPhone(e.target.value)}
                placeholder="Phone"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <SmartInput
                aria-label="Purpose of visit"
                value={visitorPurpose}
                onChange={(e) => setVisitorPurpose(e.target.value)}
                required
                placeholder="Purpose of visit"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <SmartInput
                aria-label="Security gate"
                value={visitorGate}
                onChange={(e) => setVisitorGate(e.target.value)}
                placeholder="Gate / Post"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <DynamicFormFields
              tableKey="gateLogs"
              values={gateCustomFields}
              onChange={(next) => {
                setGateErr('');
                setGateCustomFields(next);
              }}
              context={{ name: visitorName, className: visitorGate }}
            />
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                + Log Entry
              </button>
              <button
                type="button"
                onClick={() => {
                  setLinkedStudentId('');
                  setVisitorName('');
                  setVisitorPhone('');
                  setVisitorPurpose('');
                  setGateErr('');
                  setGateCustomFields({});
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Clear Form
              </button>
            </div>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Date</th>
                  <th className="px-3 py-2 font-semibold">Visitor</th>
                  <th className="px-3 py-2 font-semibold">Purpose</th>
                  <th className="px-3 py-2 font-semibold">Gate</th>
                  <th className="px-3 py-2 font-semibold">In / Out</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <DynamicTableHeaders tableKey="gateLogs" thClassName="px-3 py-2 font-semibold" />
                  <th className="px-3 py-2 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {myGateLogs.slice().reverse().map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono-num">{g.date}</td>
                    <td className="px-3 py-2 font-semibold text-slate-900">
                      {g.visitorName}
                      {g.phone && <div className="font-mono-num text-[11px] font-normal text-slate-500">{g.phone}</div>}
                    </td>
                    <td className="px-3 py-2">{g.purpose}</td>
                    <td className="px-3 py-2">{g.gate}</td>
                    <td className="px-3 py-2 font-mono-num">{g.timeIn} {g.timeOut ? `→ ${g.timeOut}` : ''}</td>
                    <td className={`px-3 py-2 font-semibold ${g.status === 'Inside' ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {g.status}
                    </td>
                    <DynamicTableCells
                      tableKey="gateLogs"
                      customFields={g.customFields}
                      tdClassName="px-3 py-2 text-slate-700"
                    />
                    <td className="px-3 py-2">
                      {g.status === 'Inside' ? (
                        <button
                          type="button"
                          onClick={() => onCheckOutGateLog(g.id)}
                          className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700"
                        >
                          <CheckCircle className="h-3 w-3" /> Check Out
                        </button>
                      ) : (
                        <span className="text-slate-400">Done</span>
                      )}
                    </td>
                  </tr>
                ))}
                {myGateLogs.length === 0 && (
                  <tr>
                    <td
                      colSpan={
                        7 +
                        (dynamicCtx?.getFieldsForTable('gateLogs').filter((f) => f.showInTable !== false).length || 0)
                      }
                      className="px-3 py-6 text-center text-slate-500"
                    >
                      No gate entries logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
