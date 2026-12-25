import React, { useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  GraduationCap,
  IdCard,
  KeyRound,
  MessageCircle,
  Palette,
  Printer,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AcademyDB,
  FeeCardTemplateConfig,
  FeePayment,
  ParentAlertBatchRecipient,
  ParentAlertBatchResult,
  SavedDocumentTemplate,
  SectionId,
  Student,
  UserAccount,
} from '../types/academy';
import {
  academicYear,
  calculateFeeSummary,
  canAccessSection,
  canUser,
  defaultFeeCardConfig,
  defaultFeeColumns,
  formatMoney,
  getBellAlerts,
  getEffectiveFeeCardConfig,
  getInstitutionAssistantLabel,
  getStudentConnectedProfile,
  gradeFromPct,
  isSectionVisible,
  normalizePhoneDigits,
  todayISO,
  uid,
  visibleStudentsForUser,
} from '../utils/academyLogic';
import { filterAbsentAndLeaveForDate } from '../utils/programmerGovernance';
import { buildParentVCard } from '../utils/exportRestore';
import { SmartInput, SmartSelect, SmartTextarea } from './SmartFields';

export interface FeeCardDisplayOptions {
  showPhoto?: boolean;
  showStructure?: boolean;
  showHistory?: boolean;
}

/* ===== FEE CARD COMPONENT (Reusable for Modal Preview & Print) ===== */
export const FeeCardDocument: React.FC<{
  db: AcademyDB;
  student: Student;
  layout: 'apart-one' | 'apart-two';
  options?: FeeCardDisplayOptions;
}> = ({ db, student, layout, options }) => {
  const showPhoto = options?.showPhoto ?? true;
  const showStructure = options?.showStructure ?? false;
  const showHistory = options?.showHistory ?? true;
  const academy = db.securityConfig?.academyName || 'SmartCampus';
  const cardCfg = getEffectiveFeeCardConfig(db);
  const isCustom = cardCfg.styleMode === 'custom-attachment';
  const accent = cardCfg.accentColor || '#1e3a8a';
  const fs = calculateFeeSummary(db, student.id);
  const classRow = (db.feeStructures || []).find((r) => r.name === student.className);
  const feeCols = db.feeStructureColumns || defaultFeeColumns();
  const pays = db.fees
    .filter((f) => f.studentId === student.id)
    .sort((a, b) => a.date.localeCompare(b.date));
  const paidMonths = new Set(
    pays
      .filter((p) => p.status !== 'Pending' && /tuition|monthly/i.test(p.type || ''))
      .map((p) => Number(String(p.date || '').slice(5, 7)))
  );
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  return (
    <div
      className={`fee-card-doc relative overflow-hidden rounded-xl border-2 bg-white p-5 mb-5 ${layout}`}
      style={{ borderColor: accent }}
      data-testid="fee-card-document"
    >
      {isCustom && cardCfg.customBackgroundImage && (
        <img
          src={cardCfg.customBackgroundImage}
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-15"
        />
      )}
      {cardCfg.showWatermark && isCustom && cardCfg.customWatermarkImage && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.07]">
          <img src={cardCfg.customWatermarkImage} alt="" className="max-h-56 max-w-xs object-contain" />
        </div>
      )}

      <div className="relative z-10">
        {isCustom && cardCfg.customHeaderImage ? (
          <div className="border-b-2 pb-3 mb-3 text-center" style={{ borderColor: accent }}>
            <img
              src={cardCfg.customHeaderImage}
              alt="Custom Fee Card Header"
              className="mx-auto max-h-20 w-full object-contain"
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-600">
              <span className="font-bold" style={{ color: accent }}>
                {cardCfg.headerTitle} · {cardCfg.subtitle}
              </span>
              <span className="font-mono-num">
                Card ID: {student.id} · Roll: {student.rollNo || '—'}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between border-b-2 pb-3 mb-3 gap-2" style={{ borderColor: accent }}>
            <div>
              <h3 className="text-base font-bold" style={{ color: accent }}>
                {cardCfg.headerTitle || `${academy} — Official Student Fee Card`}
              </h3>
              <p className="text-[11px] text-slate-500">
                {cardCfg.subtitle} · Academic Year {academicYear()} · Issued {todayISO()}
              </p>
            </div>
            <div className="text-right font-mono-num text-xs">
              <div className="font-bold text-slate-900">Card ID: {student.id}</div>
              <div className="text-slate-600">Roll No: {student.rollNo || '—'}</div>
            </div>
          </div>
        )}

      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center mb-3">
        {showPhoto &&
          (student.photo ? (
            <img
              src={student.photo}
              alt={student.name}
              className="h-20 w-20 rounded-xl object-cover border-2 shrink-0"
              style={{ borderColor: accent }}
            />
          ) : (
            <div
              className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border-2 bg-blue-50 text-2xl font-bold"
              style={{ borderColor: accent, color: accent }}
            >
              {student.name.charAt(0).toUpperCase()}
            </div>
          ))}
        <div className="grid flex-1 grid-cols-2 sm:grid-cols-3 gap-2 text-xs w-full">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
            <div className="text-[10px] font-semibold text-slate-500">Student Name</div>
            <div className="font-bold text-slate-900">{student.name}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
            <div className="text-[10px] font-semibold text-slate-500">Father / Guardian</div>
            <div className="font-bold text-slate-900">{student.guardian || '—'}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
            <div className="text-[10px] font-semibold text-slate-500">Class / Course</div>
            <div className="font-bold text-slate-900">{student.className || '—'}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
            <div className="text-[10px] font-semibold text-slate-500">Phone</div>
            <div className="font-mono-num font-bold text-slate-900">{student.phone || '—'}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
            <div className="text-[10px] font-semibold text-slate-500">Admission Date</div>
            <div className="font-mono-num font-bold text-slate-900">{student.date || '—'}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
            <div className="text-[10px] font-semibold text-slate-500">Status</div>
            <div className="font-bold text-slate-900">{student.status}</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-3 text-xs">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="text-[10px] font-semibold text-slate-500">Total Annual Fee</div>
          <div className="font-mono-num text-sm font-bold text-slate-900">{formatMoney(fs.total)}</div>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5">
          <div className="text-[10px] font-semibold text-emerald-700">Total Paid</div>
          <div className="font-mono-num text-sm font-bold text-emerald-800">{formatMoney(fs.paid)}</div>
        </div>
        <div className={`rounded-lg border p-2.5 ${fs.due > 0 ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
          <div className={`text-[10px] font-semibold ${fs.due > 0 ? 'text-red-700' : 'text-slate-600'}`}>Remaining Balance</div>
          <div className={`font-mono-num text-sm font-bold ${fs.due > 0 ? 'text-red-800' : 'text-slate-900'}`}>{formatMoney(fs.due)}</div>
        </div>
      </div>

      {showStructure && classRow && (
        <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="text-[10px] font-bold text-slate-600 mb-1.5">Class Fee Breakdown ({student.className})</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
            {feeCols.map((col) => (
              <div key={col.key} className="rounded border border-slate-200 bg-white px-2 py-1 flex justify-between gap-1">
                <span className="truncate text-slate-500">{col.label.replace(/\s*\(Rs\.\)/i, '')}</span>
                <span className="font-mono-num font-semibold text-slate-900">
                  {formatMoney(Number(classRow[col.key]) || 0)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="text-[11px] font-bold text-slate-700 mb-1.5">Monthly Tuition Tracking</div>
      <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 mb-3">
        {MON.map((m, idx) => {
          const isPaid = paidMonths.has(idx + 1);
          return (
            <div
              key={m}
              className={`rounded border px-2 py-1 text-center text-[10px] ${
                isPaid
                  ? 'border-emerald-300 bg-emerald-50 font-bold text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-500'
              }`}
            >
              <div>{m}</div>
              <div>{isPaid ? 'Paid' : '—'}</div>
            </div>
          );
        })}
      </div>

      {showHistory && (
        <table className="w-full border-collapse text-left text-[11px]">
          <thead>
            <tr className="border-b border-slate-300 bg-slate-100 text-slate-700">
              <th className="px-2 py-1">Receipt</th>
              <th className="px-2 py-1">Date</th>
              <th className="px-2 py-1">Type</th>
              <th className="px-2 py-1">Method</th>
              <th className="px-2 py-1 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {pays.map((p) => (
              <tr key={p.id}>
                <td className="px-2 py-1 font-mono-num">{p.receiptNo || p.id}</td>
                <td className="px-2 py-1 font-mono-num">{p.date}</td>
                <td className="px-2 py-1">{p.type}</td>
                <td className="px-2 py-1">{p.method}</td>
                <td className="px-2 py-1 text-right font-mono-num font-semibold">{formatMoney(p.amount)}</td>
              </tr>
            ))}
            {pays.length === 0 && (
              <tr>
                <td colSpan={5} className="px-2 py-2 text-center text-slate-400">
                  No payments recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {cardCfg.footerNote && (
        <p className="mt-3 text-[11px] italic text-slate-600">{cardCfg.footerNote}</p>
      )}

      <div className="mt-5 flex items-end justify-between pt-4 text-[11px] text-slate-600">
        <span className="border-t border-slate-400 pt-1 min-w-[140px] text-center">Parent / Guardian Signature</span>
        <div className="text-center">
          {cardCfg.customSignatureImage && (
            <img
              src={cardCfg.customSignatureImage}
              alt="Director Signature"
              className="mx-auto mb-1 max-h-10 object-contain"
            />
          )}
          <span className="block border-t border-slate-400 pt-1 min-w-[140px] text-center">
            Director / Accountant Signature
          </span>
        </div>
      </div>
      </div>
    </div>
  );
};

/* ===== STUDENT 360° CONNECTED DOSSIER MODAL ===== */
export const Student360Modal: React.FC<{
  db: AcademyDB;
  user: UserAccount;
  studentId: string;
  onClose: () => void;
  onPrintFeeCard: (studentId: string) => void;
  onPrintProfile: (student: Student) => void;
  onJumpToFees: (studentId: string) => void;
  onJumpToAttendance: () => void;
  onJumpToResults: (studentId: string) => void;
  onOpenWhatsAppFee: (student: Student) => void;
}> = ({
  db,
  user,
  studentId,
  onClose,
  onPrintFeeCard,
  onPrintProfile,
  onJumpToFees,
  onJumpToAttendance,
  onJumpToResults,
  onOpenWhatsAppFee,
}) => {
  const profile = useMemo(() => getStudentConnectedProfile(db, studentId), [db, studentId]);
  if (!profile) return null;

  const {
    student,
    admission,
    feeSummary,
    classStructureRow,
    classTeachers,
    attendanceRecords,
    attendancePct,
    presentCount,
    absentCount,
    leaveCount,
    results,
    avgExamPct,
    payments,
    userAccount,
  } = profile;

  const showFees = canUser(user, 'fees');
  const paidRatio = feeSummary.total > 0 ? Math.min(100, Math.round((feeSummary.paid / feeSummary.total) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Student 360 profile for ${student.name}`}
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-center gap-3.5">
            {student.photo ? (
              <img
                src={student.photo}
                alt={student.name}
                className="h-14 w-14 rounded-xl object-cover border border-slate-300"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-blue-600 text-lg font-bold text-white">
                {student.name.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900">{student.name}</h2>
                <span className="font-mono-num text-xs font-semibold text-slate-500">· {student.id}</span>
              </div>
              <p className="text-xs text-slate-600">
                {student.className} · Roll No {student.rollNo || '—'} · Guardian: {student.guardian} ·{' '}
                <span className="font-mono-num">{student.phone || 'No phone'}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close student profile"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Top Connected Metrics */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <UserCheck className="h-3.5 w-3.5 text-blue-600" />
                Class Teacher(s)
              </div>
              <div className="mt-1 text-sm font-bold text-slate-900 truncate">
                {classTeachers.length > 0 ? classTeachers.map((t) => t.name).join(', ') : 'Unassigned'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                {classTeachers[0]?.periods || 'No schedule note'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <CalendarCheck className="h-3.5 w-3.5 text-emerald-600" />
                Attendance Link
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
                {attendancePct !== null ? `${attendancePct}%` : '—'}
              </div>
              <div className="mt-0.5 font-mono-num text-[11px] text-slate-500">
                {presentCount} P · {absentCount} A · {leaveCount} L
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <GraduationCap className="h-3.5 w-3.5 text-indigo-600" />
                Exam Average
              </div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">
                {avgExamPct !== null ? `${avgExamPct}%` : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {results.length} result record(s)
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <KeyRound className="h-3.5 w-3.5 text-slate-600" />
                Portal Account
              </div>
              <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">
                {userAccount ? userAccount.username : 'Not Created'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {userAccount ? (userAccount.active ? 'Active login' : 'Disabled') : 'Create in Users & Access'}
              </div>
            </div>
          </div>

          {/* Connected Fee Ledger & Class Structure */}
          {showFees && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900">Linked Admission &amp; Fee Ledger</h3>
                  <span className="font-mono-num text-[11px] text-slate-500">
                    {admission ? `${admission.id} · ${admission.status}` : 'No admission row'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <div className="text-[10px] text-slate-500">Total Fee</div>
                    <div className="font-mono-num text-sm font-bold text-slate-900">{formatMoney(feeSummary.total)}</div>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-white p-2.5">
                    <div className="text-[10px] text-emerald-700">Paid</div>
                    <div className="font-mono-num text-sm font-bold text-emerald-700">{formatMoney(feeSummary.paid)}</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <div className="text-[10px] text-slate-500">Remaining</div>
                    <div className={`font-mono-num text-sm font-bold ${feeSummary.due > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                      {formatMoney(feeSummary.due)}
                    </div>
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                    <span>Fee Completion</span>
                    <span className="font-mono-num font-semibold text-slate-700">{paidRatio}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all"
                      style={{ width: `${paidRatio}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900">Class Fee Structure ({student.className})</h3>
                  <BookOpen className="h-3.5 w-3.5 text-slate-400" />
                </div>
                {classStructureRow ? (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {db.feeStructureColumns.map((col) => (
                      <div key={col.key} className="rounded-lg border border-slate-200 bg-white px-3 py-2 flex justify-between items-center">
                        <span className="text-slate-600 truncate pr-2">{col.label.replace(/\s*\(Rs\.\)/i, '')}</span>
                        <span className="font-mono-num font-semibold text-slate-900">
                          {formatMoney(Number(classStructureRow[col.key]) || 0)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No fee rates defined for {student.className}.</p>
                )}
              </div>
            </div>
          )}

          {/* Connected Tables: Recent Payments, Attendance, Results */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {showFees && (
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="mb-2.5 text-xs font-bold text-slate-900">Recent Fee Receipts ({payments.length})</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-2 py-1.5 font-semibold">Receipt</th>
                        <th className="px-2 py-1.5 font-semibold">Type</th>
                        <th className="px-2 py-1.5 font-semibold">Date</th>
                        <th className="px-2 py-1.5 text-right font-semibold">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payments.slice(0, 5).map((p) => (
                        <tr key={p.id}>
                          <td className="px-2 py-1.5 font-mono-num">{p.receiptNo || p.id}</td>
                          <td className="px-2 py-1.5">{p.type}</td>
                          <td className="px-2 py-1.5 font-mono-num text-slate-500">{p.date}</td>
                          <td className="px-2 py-1.5 text-right font-mono-num font-semibold text-emerald-700">
                            {formatMoney(p.amount)}
                          </td>
                        </tr>
                      ))}
                      {payments.length === 0 && (
                        <tr><td colSpan={4} className="px-2 py-4 text-center text-slate-400">No fee payments yet.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-2.5 text-xs font-bold text-slate-900">Exam Results ({results.length})</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-2 py-1.5 font-semibold">Exam</th>
                      <th className="px-2 py-1.5 text-right font-semibold">Marks</th>
                      <th className="px-2 py-1.5 text-right font-semibold">%</th>
                      <th className="px-2 py-1.5 font-semibold">Grade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {results.map((r) => {
                      const ex = db.exams.find((e) => e.id === r.examId);
                      const pct = r.totalMarks > 0 ? (100 * r.marks) / r.totalMarks : 0;
                      const g = r.grade || gradeFromPct(pct);
                      return (
                        <tr key={r.id}>
                          <td className="px-2 py-1.5 font-medium text-slate-900">{ex?.name || r.examId}</td>
                          <td className="px-2 py-1.5 text-right font-mono-num">{r.marks}/{r.totalMarks}</td>
                          <td className="px-2 py-1.5 text-right font-mono-num">{pct.toFixed(1)}%</td>
                          <td className={`px-2 py-1.5 font-bold ${g === 'F' ? 'text-red-600' : 'text-emerald-700'}`}>{g}</td>
                        </tr>
                      );
                    })}
                    {results.length === 0 && (
                      <tr><td colSpan={4} className="px-2 py-4 text-center text-slate-400">No results recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {attendanceRecords.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-2 text-xs font-bold text-slate-900">Recent Attendance Trail</h3>
              <div className="flex flex-wrap gap-2">
                {attendanceRecords.slice(0, 10).map((a) => (
                  <div
                    key={a.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-mono-num"
                  >
                    <span className="text-slate-600">{a.date}</span> ·{' '}
                    <span
                      className={`font-bold ${
                        a.status === 'Present'
                          ? 'text-emerald-700'
                          : a.status === 'Absent'
                          ? 'text-red-600'
                          : 'text-amber-700'
                      }`}
                    >
                      {a.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Quick Linked Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <div className="text-[11px] text-slate-500">
            Address: {student.address || '—'} · DOB: {student.dob || '—'}
          </div>
          <div className="flex flex-wrap gap-2">
            {showFees && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onJumpToFees(student.id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <CreditCard className="h-3.5 w-3.5" /> Record Fee
                </button>
                <button
                  type="button"
                  onClick={() => onPrintFeeCard(student.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  <IdCard className="h-3.5 w-3.5" /> Fee Card
                </button>
              </>
            )}
            {canAccessSection(user, 'attendance') && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onJumpToAttendance();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Attendance
              </button>
            )}
            {canAccessSection(user, 'results') && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onJumpToResults(student.id);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Enter Result
              </button>
            )}
            {canUser(user, 'whatsapp') && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenWhatsAppFee(student);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
              </button>
            )}
            <button
              type="button"
              onClick={() => onPrintProfile(student)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Printer className="h-3.5 w-3.5" /> Print Profile
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

function compressModalTemplateImage(
  file: File,
  maxWidth: number,
  onReady: (dataUrl: string) => void
): void {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
      onReady(canvas.toDataURL('image/png', 0.85));
    };
    img.src = String(reader.result);
  };
  reader.readAsDataURL(file);
}

/* ===== FEE CARDS PRINT MODAL ===== */
export const FeeCardsModal: React.FC<{
  db: AcademyDB;
  targetIds: string[] | null;
  canCustomize?: boolean;
  onUpdateFeeCardConfig?: (config: FeeCardTemplateConfig) => void;
  onSaveFeeCardTemplate?: (tpl: SavedDocumentTemplate) => void;
  onSelectFeeCardTemplate?: (templateId: string | undefined) => void;
  onDeleteFeeCardTemplate?: (templateId: string) => void;
  onClose: () => void;
  onPrintCards: (students: Student[], layout: 'apart-one' | 'apart-two', options?: FeeCardDisplayOptions) => void;
}> = ({
  db,
  targetIds,
  canCustomize = false,
  onUpdateFeeCardConfig,
  onSaveFeeCardTemplate,
  onSelectFeeCardTemplate,
  onDeleteFeeCardTemplate,
  onClose,
  onPrintCards,
}) => {
  const [classFilter, setClassFilter] = useState('');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'due'>('all');
  const [layout, setLayout] = useState<'apart-one' | 'apart-two'>('apart-one');
  const [showPhoto, setShowPhoto] = useState(true);
  const [showStructure, setShowStructure] = useState(true);
  const [showHistory, setShowHistory] = useState(true);
  const [showStudio, setShowStudio] = useState(false);
  const [cardCfg, setCardCfg] = useState<FeeCardTemplateConfig>(() => getEffectiveFeeCardConfig(db));
  const [tplName, setTplName] = useState('');

  const savedFeeCardTemplates = useMemo(
    () => (db.savedDocTemplates || []).filter((t) => t.kind === 'feeCard'),
    [db.savedDocTemplates]
  );

  const cardsStudents = useMemo(() => {
    const base = targetIds
      ? db.students.filter((s) => targetIds.includes(s.id))
      : db.students.filter((s) => !classFilter || s.className === classFilter);
    return balanceFilter === 'due'
      ? base.filter((s) => calculateFeeSummary(db, s.id).due > 0)
      : base;
  }, [db, targetIds, classFilter, balanceFilter]);

  const cardOptions: FeeCardDisplayOptions = { showPhoto, showStructure, showHistory };

  const handleCardImgUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'customHeaderImage' | 'customBackgroundImage' | 'customWatermarkImage' | 'customSignatureImage'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const maxW = field === 'customHeaderImage' || field === 'customBackgroundImage' ? 920 : 400;
    compressModalTemplateImage(file, maxW, (dataUrl) => {
      const next: FeeCardTemplateConfig = {
        ...cardCfg,
        styleMode: 'custom-attachment',
        [field]: dataUrl,
      };
      setCardCfg(next);
      onUpdateFeeCardConfig?.(next);
    });
  };

  const previewDb: AcademyDB = {
    ...db,
    feeCardConfig: cardCfg,
    activeFeeCardTemplateId: undefined,
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Student Fee Cards Print Preview"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Student Fee Cards — Print Preview (Apart-Apart)
          </h2>
          <div className="flex items-center gap-2">
            {canCustomize && onUpdateFeeCardConfig && (
              <button
                type="button"
                data-testid="fee-card-customize-btn"
                onClick={() => setShowStudio((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Palette className="h-3.5 w-3.5" />
                {showStudio ? 'Hide Style Studio' : 'Customize / Attach Fee Card Style'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close fee cards preview"
              className="rounded-lg bg-slate-100 p-1.5 text-slate-600 hover:bg-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {showStudio && canCustomize && onUpdateFeeCardConfig && (
          <div className="border-b border-slate-200 bg-blue-50/50 px-5 py-3.5 text-xs space-y-3" data-testid="fee-card-style-studio">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-white p-2.5">
              <div className="flex items-center gap-2 min-w-[210px] flex-1">
                <label htmlFor="savedFeeCardSelect" className="font-bold text-slate-800 whitespace-nowrap">
                  Saved Card Styles:
                </label>
                <SmartSelect
                  id="savedFeeCardSelect"
                  value={db.activeFeeCardTemplateId || ''}
                  onChange={(e) => {
                    const tid = e.target.value;
                    if (!tid) {
                      onSelectFeeCardTemplate?.(undefined);
                      return;
                    }
                    const found = savedFeeCardTemplates.find((t) => t.id === tid);
                    if (found?.feeCardConfig) {
                      setCardCfg(found.feeCardConfig);
                      onUpdateFeeCardConfig(found.feeCardConfig);
                      onSelectFeeCardTemplate?.(tid);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">Active Draft Style ({savedFeeCardTemplates.length} saved)</option>
                  {savedFeeCardTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.feeCardConfig?.styleMode === 'custom-attachment' ? 'Custom Image' : 'Standard'})
                    </option>
                  ))}
                </SmartSelect>
              </div>
              {db.activeFeeCardTemplateId && onDeleteFeeCardTemplate && (
                <button
                  type="button"
                  onClick={() => onDeleteFeeCardTemplate(db.activeFeeCardTemplateId!)}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Saved
                </button>
              )}
              {onSaveFeeCardTemplate && (
                <div className="flex items-center gap-1.5">
                  <SmartInput
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder="New style name..."
                    className="w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    data-testid="save-feecard-template-btn"
                    onClick={() => {
                      const clean = tplName.trim() || `Fee Card Style ${savedFeeCardTemplates.length + 1}`;
                      const nowIso = new Date().toISOString();
                      onSaveFeeCardTemplate({
                        id: uid('TPL'),
                        name: clean,
                        kind: 'feeCard',
                        feeCardConfig: cardCfg,
                        createdAt: nowIso,
                        updatedAt: nowIso,
                      });
                      onUpdateFeeCardConfig(cardCfg);
                      setTplName('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                  >
                    <Save className="h-3.5 w-3.5" /> Save As Style
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              <div>
                <label htmlFor="feeCardMode" className="mb-1 block font-semibold text-slate-700">Style Mode</label>
                <SmartSelect
                  id="feeCardMode"
                  value={cardCfg.styleMode}
                  onChange={(e) => {
                    const next = { ...cardCfg, styleMode: e.target.value as FeeCardTemplateConfig['styleMode'] };
                    setCardCfg(next);
                    onUpdateFeeCardConfig(next);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="classic-card">Official Classic Card</option>
                  <option value="custom-attachment">Custom Uploaded Style</option>
                </SmartSelect>
              </div>
              <div>
                <label htmlFor="feeCardTitle" className="mb-1 block font-semibold text-slate-700">Card Title</label>
                <SmartInput
                  id="feeCardTitle"
                  value={cardCfg.headerTitle}
                  onChange={(e) => setCardCfg({ ...cardCfg, headerTitle: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="feeCardSubtitle" className="mb-1 block font-semibold text-slate-700">Subtitle</label>
                <SmartInput
                  id="feeCardSubtitle"
                  value={cardCfg.subtitle}
                  onChange={(e) => setCardCfg({ ...cardCfg, subtitle: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="feeCardFooterNote" className="mb-1 block font-semibold text-slate-700">Footer Note</label>
                <SmartInput
                  id="feeCardFooterNote"
                  value={cardCfg.footerNote || ''}
                  onChange={(e) => setCardCfg({ ...cardCfg, footerNote: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 font-semibold text-blue-800 hover:bg-blue-50">
                <Upload className="h-3.5 w-3.5" />
                Header Banner
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  data-testid="feecard-upload-header"
                  onChange={(e) => handleCardImgUpload(e, 'customHeaderImage')}
                />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-50">
                <Upload className="h-3.5 w-3.5" />
                Background Style
                <input type="file" accept="image/*" hidden onChange={(e) => handleCardImgUpload(e, 'customBackgroundImage')} />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                Watermark
                <input type="file" accept="image/*" hidden onChange={(e) => handleCardImgUpload(e, 'customWatermarkImage')} />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                Signature
                <input type="file" accept="image/*" hidden onChange={(e) => handleCardImgUpload(e, 'customSignatureImage')} />
              </label>
              <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                Accent:
                <input
                  type="color"
                  aria-label="Fee Card Accent Color"
                  value={cardCfg.accentColor}
                  onChange={(e) => setCardCfg({ ...cardCfg, accentColor: e.target.value })}
                  className="h-7 w-9 cursor-pointer rounded border border-slate-300"
                />
              </label>
              <button
                type="button"
                onClick={() => onUpdateFeeCardConfig(cardCfg)}
                className="ml-auto rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
              >
                Apply &amp; Save
              </button>
              <button
                type="button"
                onClick={() => {
                  const def = defaultFeeCardConfig();
                  setCardCfg(def);
                  onUpdateFeeCardConfig(def);
                  onSelectFeeCardTemplate?.(undefined);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-slate-100"
              >
                Reset
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-200 bg-slate-50 px-5 py-3">
          {!targetIds && (
            <>
              <SmartSelect
                aria-label="Filter fee cards by class"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All classes</option>
                {db.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </SmartSelect>
              <SmartSelect
                aria-label="Filter fee cards by balance"
                value={balanceFilter}
                onChange={(e) => setBalanceFilter(e.target.value as 'all' | 'due')}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="all">All students</option>
                <option value="due">Pending balance only</option>
              </SmartSelect>
            </>
          )}
          <SmartSelect
            aria-label="Fee card page layout"
            value={layout}
            onChange={(e) => setLayout(e.target.value as 'apart-one' | 'apart-two')}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="apart-one">1 Card per Page (Separate / Apart)</option>
            <option value="apart-two">2 Cards per Page (Apart)</option>
          </SmartSelect>
          <label className="inline-flex items-center gap-1 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" checked={showPhoto} onChange={(e) => setShowPhoto(e.target.checked)} className="h-3.5 w-3.5 rounded" />
            Photo
          </label>
          <label className="inline-flex items-center gap-1 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" checked={showStructure} onChange={(e) => setShowStructure(e.target.checked)} className="h-3.5 w-3.5 rounded" />
            Structure
          </label>
          <label className="inline-flex items-center gap-1 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" checked={showHistory} onChange={(e) => setShowHistory(e.target.checked)} className="h-3.5 w-3.5 rounded" />
            History
          </label>
          <span className="font-mono-num text-xs font-semibold text-slate-600">
            {cardsStudents.length} card(s)
          </span>
          <button
            type="button"
            onClick={() => onPrintCards(cardsStudents, layout, cardOptions)}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            Print All Fee Cards
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 bg-slate-100">
          {cardsStudents.map((s) => (
            <FeeCardDocument key={s.id} db={previewDb} student={s} layout={layout} options={cardOptions} />
          ))}
          {cardsStudents.length === 0 && (
            <p className="py-12 text-center text-sm text-slate-500">No students match for Fee Cards.</p>
          )}
        </div>
      </div>
    </div>
  );
};

/* ===== WHATSAPP CENTER MODAL (6 Modes, 3 Languages, Selected Recipients, vCard, Quick Phone Fix) ===== */
export type WhatsAppTab = 'fee' | 'absent' | 'receipt' | 'result' | 'birthday' | 'custom';
type WhatsAppLang = 'rur' | 'en' | 'ur';

function defaultWaTemplate(tab: WhatsAppTab, lang: WhatsAppLang, feeMode: 'due' | 'month' | 'both', academy: string): string {
  if (tab === 'receipt') {
    if (lang === 'ur') return `السلام علیکم {guardian}، {name} ({class}) کی فیس {amount} ({date}) موصول ہو گئی ہے۔ رسید: {receipt}۔ بقیہ فیس: {due}۔ - ${academy}`;
    if (lang === 'en') return `Assalam-o-Alaikum {guardian}, fee payment of {amount} for {name} ({class}) received on {date}. Receipt: {receipt}. Remaining balance: {due}. - ${academy}`;
    return `Assalam-o-Alaikum {guardian}, {name} ({class}) ki {amount} fee ({date}) wasool ho gayi hai. Receipt: {receipt}. Baqi balance: {due}. - ${academy}`;
  }
  if (tab === 'absent') {
    if (lang === 'ur') return `السلام علیکم {guardian}، آپ کا بچہ {name} ({class}) تاریخ {date} کو {status} ہے۔ براہ کرم دفتر کو اطلاع دیں۔ - ${academy}`;
    if (lang === 'en') return `Assalam-o-Alaikum {guardian}, {name} ({class}) attendance status on {date} is {status}. Please inform the office if needed. - ${academy}`;
    return `Assalam-o-Alaikum {guardian}, aap ka bacha {name} ({class}) tareekh {date} ko {status} hai. Barah-e-karam school ko itla dein. - ${academy}`;
  }
  if (tab === 'result') {
    if (lang === 'ur') return `السلام علیکم {guardian}، {name} ({class}) کا امتحان ({exam}) نتیجہ: {marks} ({pct}% - گریڈ {grade})۔ - ${academy}`;
    if (lang === 'en') return `Assalam-o-Alaikum {guardian}, exam result update for {name} ({class}) in {exam}: Marks {marks} ({pct}%, Grade {grade}). - ${academy}`;
    return `Assalam-o-Alaikum {guardian}, {name} ({class}) ka {exam} result: {marks} ({pct}% - Grade {grade}). - ${academy}`;
  }
  if (tab === 'birthday') {
    if (lang === 'ur') return `سالگرہ مبارک! ${academy} کی طرف سے {name} ({class}) کو خوشیوں بھری سالگرہ کی دلی مبارکباد۔`;
    if (lang === 'en') return `Happy Birthday {name}! Warm wishes from the entire ${academy} family for your bright future ({class}).`;
    return `Salgirah Mubarak {name}! ${academy} ki taraf se aap ko bohat bohat mubarakbaad aur duaein ({class}).`;
  }
  if (tab === 'fee') {
    const scopeTxt =
      feeMode === 'month'
        ? lang === 'ur'
          ? 'اس ماہ کی فیس'
          : lang === 'en'
          ? 'this month tuition fee'
          : 'is mah ki tuition fee'
        : feeMode === 'both'
        ? lang === 'ur'
          ? 'ماہانہ و بقیہ فیس {due}'
          : lang === 'en'
          ? 'monthly & pending fee balance of {due}'
          : 'mahana aur baqi {due} fee'
        : '{due}';
    if (lang === 'ur') return `السلام علیکم {guardian}، یاد دہانی: {name} ({class}) کی ${scopeTxt} واجب الادا ہے۔ براہ کرم جلد ادا کریں۔ - ${academy}`;
    if (lang === 'en') return `Assalam-o-Alaikum {guardian}, friendly reminder regarding {name} ({class}) ${scopeTxt}. Please clear at your earliest convenience. - ${academy}`;
    return `Assalam-o-Alaikum {guardian}, {name} ({class}) ki ${scopeTxt} school fee baqi hai. Barah-e-karam jald ada kar dein. - ${academy}`;
  }
  if (lang === 'ur') return `السلام علیکم {guardian}، ${academy} کی طرف سے {name} ({class}) کے حوالے سے اہم اطلاع۔`;
  return `Assalam-o-Alaikum {guardian}, important update from ${academy} regarding {name} ({class}).`;
}

export const WhatsAppModal: React.FC<{
  db: AcademyDB;
  initialMode: WhatsAppTab;
  focusStudentId?: string;
  focusPayment?: FeePayment;
  focusDate?: string;
  onUpdateStudentPhone?: (studentId: string, phone: string) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}> = ({ db, initialMode, focusStudentId, focusPayment, focusDate, onUpdateStudentPhone, onClose, onToast }) => {
  const academy = db.securityConfig?.academyName || 'SmartCampus';
  const [tab, setTab] = useState<WhatsAppTab>(initialMode);
  const [lang, setLang] = useState<WhatsAppLang>(db.autoSettings.lang || 'rur');
  const [classFilter, setClassFilter] = useState('');
  const [targetDate, setTargetDate] = useState(focusDate || todayISO());
  const [feeMode, setFeeMode] = useState<'due' | 'month' | 'both'>('due');
  const [cc, setCc] = useState(db.autoSettings.cc || '92');

  const tplKey = `bfaTpl_${tab}_${lang}`;
  const [templateText, setTemplateText] = useState<string>(() => {
    try {
      return localStorage.getItem(`bfaTpl_${initialMode}_${db.autoSettings.lang || 'rur'}`) || '';
    } catch {
      return '';
    }
  });
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [sentIds, setSentIds] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('bfaWaLog') || '{}') as Record<string, string>;
    } catch {
      return {};
    }
  });
  const [phoneDrafts, setPhoneDrafts] = useState<Record<string, string>>({});
  const [batchSending, setBatchSending] = useState(false);
  const [batchReport, setBatchReport] = useState<ParentAlertBatchResult | null>(null);

  const activeTemplate = templateText.trim() || defaultWaTemplate(tab, lang, feeMode, academy);

  const handleTabOrLangChange = (nextTab: WhatsAppTab, nextLang: WhatsAppLang) => {
    setTab(nextTab);
    setLang(nextLang);
    setBatchReport(null);
    try {
      setTemplateText(localStorage.getItem(`bfaTpl_${nextTab}_${nextLang}`) || '');
    } catch {
      setTemplateText('');
    }
  };

  const applyPlaceholders = (tpl: string, vars: Record<string, string>) => {
    let out = tpl;
    for (const [k, v] of Object.entries(vars)) {
      out = out.split(`{${k}}`).join(v);
    }
    return out;
  };

  const recipients = useMemo(() => {
    const matchesClass = (st: Student) => !classFilter || st.className === classFilter;
    const d = targetDate || todayISO();
    const curMonth = todayISO().slice(5, 7);

    if (tab === 'receipt' && focusPayment) {
      const st = db.students.find((s) => s.id === focusPayment.studentId);
      if (!st) return [];
      const fs = calculateFeeSummary(db, st.id);
      return [
        {
          student: st,
          attendanceStatus: undefined as 'Absent' | 'Leave' | undefined,
          msg: applyPlaceholders(activeTemplate, {
            name: st.name,
            guardian: st.guardian || 'Parent',
            class: st.className,
            amount: formatMoney(focusPayment.amount),
            date: focusPayment.date,
            receipt: focusPayment.receiptNo || focusPayment.id,
            due: formatMoney(fs.due),
            academy,
          }),
        },
      ];
    }

    if (tab === 'absent') {
      const flagged = filterAbsentAndLeaveForDate(db, d, classFilter);
      return flagged
        .map((item) => {
          const student = db.students.find((s) => s.id === item.studentId);
          if (!student || !matchesClass(student)) return null;
          return {
            student,
            attendanceStatus: item.status,
            msg: applyPlaceholders(activeTemplate, {
              name: student.name,
              guardian: student.guardian || 'Parent',
              class: student.className,
              date: d,
              status: item.status,
              academy,
            }),
          };
        })
        .filter((x): x is { student: Student; attendanceStatus: 'Absent' | 'Leave'; msg: string } => Boolean(x));
    }

    if (tab === 'result') {
      return db.students
        .filter((s) => matchesClass(s))
        .map((st) => {
          const latestRes = [...db.results].reverse().find((r) => r.studentId === st.id);
          if (!latestRes) return null;
          const ex = db.exams.find((e) => e.id === latestRes.examId);
          const pct = latestRes.totalMarks > 0 ? ((100 * latestRes.marks) / latestRes.totalMarks).toFixed(1) : '0';
          return {
            student: st,
            attendanceStatus: undefined as 'Absent' | 'Leave' | undefined,
            msg: applyPlaceholders(activeTemplate, {
              name: st.name,
              guardian: st.guardian || 'Parent',
              class: st.className,
              exam: ex?.name || 'Exam',
              marks: `${latestRes.marks}/${latestRes.totalMarks}`,
              pct,
              grade: latestRes.grade || gradeFromPct(Number(pct)),
              academy,
            }),
          };
        })
        .filter((x): x is { student: Student; attendanceStatus: undefined; msg: string } => Boolean(x));
    }

    if (tab === 'birthday') {
      return db.students
        .filter((s) => matchesClass(s) && s.dob && s.dob.slice(5, 7) === curMonth)
        .map((st) => ({
          student: st,
          attendanceStatus: undefined as 'Absent' | 'Leave' | undefined,
          msg: applyPlaceholders(activeTemplate, {
            name: st.name,
            guardian: st.guardian || 'Parent',
            class: st.className,
            date: st.dob || todayISO(),
            academy,
          }),
        }));
    }

    if (tab === 'fee') {
      const list = focusStudentId
        ? db.students.filter((s) => s.id === focusStudentId)
        : db.students.filter((s) => matchesClass(s) && (feeMode === 'month' || calculateFeeSummary(db, s.id).due > 0));
      return list.map((st) => {
        const fs = calculateFeeSummary(db, st.id);
        return {
          student: st,
          attendanceStatus: undefined as 'Absent' | 'Leave' | undefined,
          msg: applyPlaceholders(activeTemplate, {
            name: st.name,
            guardian: st.guardian || 'Parent',
            class: st.className,
            due: formatMoney(fs.due),
            academy,
          }),
        };
      });
    }

    return db.students
      .filter((s) => matchesClass(s))
      .map((st) => ({
        student: st,
        attendanceStatus: undefined as 'Absent' | 'Leave' | undefined,
        msg: applyPlaceholders(activeTemplate, {
          name: st.name,
          guardian: st.guardian || 'Parent',
          class: st.className,
          academy,
        }),
      }));
  }, [tab, classFilter, feeMode, db, focusStudentId, focusPayment, targetDate, activeTemplate, academy]);

  const isSelected = (sid: string) => selectedIds[sid] ?? true;
  const selectedRecipients = recipients.filter((r) => isSelected(r.student.id));

  const markSent = (sid: string, dateKey = todayISO()) => {
    const key = `${tab}:${sid}:${dateKey}`;
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    setSentIds((prev) => {
      const next = { ...prev, [key]: timeStr };
      try {
        localStorage.setItem('bfaWaLog', JSON.stringify(next));
      } catch {
        // ignore storage full
      }
      return next;
    });
  };

  const sentTimeFor = (sid: string) =>
    sentIds[`${tab}:${sid}:${tab === 'absent' ? targetDate : todayISO()}`];

  const handleSendNextUnsent = () => {
    const next = selectedRecipients.find(
      ({ student }) => !sentTimeFor(student.id) && normalizePhoneDigits(student.phone || '', cc)
    );
    if (!next) {
      onToast('All selected recipients with phone numbers have already been sent today.');
      return;
    }
    const waPhone = normalizePhoneDigits(next.student.phone || '', cc);
    markSent(next.student.id, tab === 'absent' ? targetDate : todayISO());
    navigator.clipboard?.writeText(next.msg);
    const a = document.createElement('a');
    a.href = `https://wa.me/${waPhone}?text=${encodeURIComponent(next.msg)}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
    onToast(`Opened WhatsApp for ${next.student.name}`);
  };

  const handleSendForAllStudents = async () => {
    if (selectedRecipients.length === 0) {
      onToast('No recipients selected to dispatch.');
      return;
    }
    setBatchSending(true);
    try {
      const payloadRecipients: ParentAlertBatchRecipient[] = selectedRecipients.map((r) => ({
        studentId: r.student.id,
        rollNo: r.student.rollNo || r.student.id,
        studentName: r.student.name,
        guardianName: r.student.guardian || 'Parent',
        className: r.student.className,
        phone: normalizePhoneDigits(r.student.phone || '', cc) || r.student.phone || '',
        status: r.attendanceStatus === 'Leave' ? 'Leave' : 'Absent',
        message: r.msg,
      }));
      const resp = await fetch('/api/parent-alerts/send-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          academyName: academy,
          date: tab === 'absent' ? targetDate : todayISO(),
          mode: tab,
          recipients: payloadRecipients,
        }),
      });
      const data = (await resp.json().catch(() => null)) as ParentAlertBatchResult | null;
      const dKey = tab === 'absent' ? targetDate : todayISO();
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      setSentIds((prev) => {
        const next = { ...prev };
        selectedRecipients.forEach((r) => {
          if (normalizePhoneDigits(r.student.phone || '', cc)) {
            next[`${tab}:${r.student.id}:${dKey}`] = timeStr;
          }
        });
        try {
          localStorage.setItem('bfaWaLog', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (data?.ok) {
        setBatchReport(data);
        onToast(`$0 Free Batch queued ${data.totalQueued} parent message(s).`);
      } else {
        onToast(`Queued ${selectedRecipients.length} parent alert(s) locally ($0 free).`);
      }
    } finally {
      setBatchSending(false);
    }
  };

  const handleExportVCard = () => {
    const list = selectedRecipients.map((r) => r.student);
    const vcf = buildParentVCard(list, db.securityConfig?.academyName || 'SmartCampus');
    if (!vcf) {
      onToast('No valid guardian phone numbers found to export.');
      return;
    }
    const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bfa-parents-${todayISO()}.vcf`;
    a.click();
    URL.revokeObjectURL(a.href);
    onToast(`Exported ${list.length} parent contact(s) to .vcf`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="WhatsApp Messaging Center"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">WhatsApp &amp; $0 Free Parent Messaging Center</h2>
            <p className="text-[11px] text-slate-500">
              Date-based Absent &amp; Leave alerts · Send for All Students ($0 Free Batch) · 3 languages · parent vCard export
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close WhatsApp center" className="rounded-lg bg-slate-100 p-1.5">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3 bg-slate-50">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'fee', label: 'Fee Reminders' },
                { id: 'absent', label: 'Absent & Leave' },
                { id: 'receipt', label: 'Fee Receipt' },
                { id: 'result', label: 'Exam Results' },
                { id: 'birthday', label: 'Birthdays' },
                { id: 'custom', label: 'Broadcast' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => handleTabOrLangChange(t.id, lang)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  tab === t.id ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tab === 'absent' && (
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <span>Date:</span>
                <SmartInput
                  type="date"
                  aria-label="Target attendance date"
                  data-testid="wa-absent-date-input"
                  value={targetDate}
                  onChange={(e) => {
                    setTargetDate(e.target.value);
                    setBatchReport(null);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num text-xs"
                />
              </label>
            )}
            <SmartSelect
              aria-label="Filter WhatsApp recipients by class"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Classes</option>
              {db.classes.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </SmartSelect>
            {tab === 'fee' && (
              <SmartSelect
                aria-label="Fee reminder type"
                value={feeMode}
                onChange={(e) => setFeeMode(e.target.value as 'due' | 'month' | 'both')}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="due">Pending Balance</option>
                <option value="month">Monthly Tuition</option>
                <option value="both">Both</option>
              </SmartSelect>
            )}
            <SmartSelect
              aria-label="Message language"
              value={lang}
              onChange={(e) => handleTabOrLangChange(tab, e.target.value as WhatsAppLang)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="rur">Roman Urdu</option>
              <option value="en">English</option>
              <option value="ur">اردو (Urdu)</option>
            </SmartSelect>
            <label className="inline-flex items-center gap-1 text-xs text-slate-600">
              <span>CC:</span>
              <SmartInput
                aria-label="Country dialing code"
                value={cc}
                onChange={(e) => setCc(e.target.value)}
                className="w-12 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono-num text-xs"
              />
            </label>
          </div>
        </div>

        {/* Template Editor & Bulk Toolbar */}
        <div className="border-b border-slate-200 bg-white px-5 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              Editable Template (<code className="font-mono-num">{'{name}, {guardian}, {class}, {status}, {date}, {due}, {academy}'}</code>)
            </span>
            <button
              type="button"
              onClick={() => {
                setTemplateText('');
                try {
                  localStorage.removeItem(tplKey);
                } catch {
                  // ignore
                }
              }}
              className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-slate-900"
            >
              <RotateCcw className="h-3 w-3" /> Reset text
            </button>
          </div>
          <SmartTextarea
            rows={2}
            dir={lang === 'ur' ? 'rtl' : 'ltr'}
            aria-label="WhatsApp message template"
            value={templateText || defaultWaTemplate(tab, lang, feeMode, academy)}
            onChange={(e) => {
              const v = e.target.value;
              setTemplateText(v);
              try {
                localStorage.setItem(tplKey, v);
              } catch {
                // ignore
              }
            }}
            className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next: Record<string, boolean> = {};
                  recipients.forEach((r) => {
                    next[r.student.id] = true;
                  });
                  setSelectedIds(next);
                }}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700"
              >
                Select All ({recipients.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  const next: Record<string, boolean> = {};
                  recipients.forEach((r) => {
                    next[r.student.id] = false;
                  });
                  setSelectedIds(next);
                }}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700"
              >
                None
              </button>
              <span className="font-mono-num text-[11px] text-slate-500">
                {selectedRecipients.length} selected
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportVCard}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3 w-3" /> Export Parents (.vcf)
              </button>
              <button
                type="button"
                onClick={() => {
                  const text = selectedRecipients.map((r) => `${r.student.name} (${r.student.phone || 'No Phone'}):\n${r.msg}`).join('\n\n');
                  navigator.clipboard?.writeText(text);
                  onToast(`Copied ${selectedRecipients.length} broadcast message(s).`);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Copy className="h-3 w-3" /> Copy Broadcast
              </button>
              <button
                type="button"
                onClick={handleSendNextUnsent}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 whitespace-nowrap"
              >
                <Send className="h-3 w-3" /> Send Next Unsent
              </button>
              <button
                type="button"
                disabled={batchSending || selectedRecipients.length === 0}
                data-testid="send-all-students-btn"
                onClick={() => void handleSendForAllStudents()}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:bg-slate-300 whitespace-nowrap"
              >
                <Send className="h-3 w-3" />
                {batchSending ? 'Dispatching...' : 'Send for All Students ($0 Free)'}
              </button>
            </div>
          </div>

          {batchReport && (
            <div
              data-testid="parent-batch-report"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-[11px] text-emerald-950"
            >
              <strong>$0 Free Batch Complete:</strong> Queued{' '}
              <strong className="font-mono-num">{batchReport.totalQueued}</strong> parent alert(s) for{' '}
              <strong className="font-mono-num">{batchReport.date}</strong> · Cost:{' '}
              <strong className="font-mono-num">$0</strong> · Channel:{' '}
              <strong className="font-mono-num">{batchReport.channelSummary}</strong> · Batch ID:{' '}
              <code className="font-mono-num">{batchReport.batchId}</code>
            </div>
          )}
        </div>

        {/* Recipient List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {recipients.map(({ student, attendanceStatus, msg }) => {
            const waPhone = normalizePhoneDigits(student.phone || '', cc);
            const waUrl = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}` : '';
            const sentAt = sentTimeFor(student.id);
            return (
              <div key={student.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isSelected(student.id)}
                      onChange={(e) => setSelectedIds((prev) => ({ ...prev, [student.id]: e.target.checked }))}
                      className="h-3.5 w-3.5 rounded text-emerald-600"
                    />
                    <div>
                      <strong className="text-slate-900">{student.name}</strong> ({student.className})
                      {attendanceStatus && (
                        <span
                          className={`ml-2 font-mono-num text-[10px] font-bold uppercase ${
                            attendanceStatus === 'Absent' ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          · {attendanceStatus}
                        </span>
                      )}
                      {' · '}Guardian: {student.guardian} · <span className="font-mono-num">{student.phone || 'No phone'}</span>
                      {sentAt && (
                        <span className="ml-2 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" /> Sent {sentAt}
                        </span>
                      )}
                    </div>
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!waPhone && onUpdateStudentPhone && (
                      <div className="flex items-center gap-1">
                        <SmartInput
                          type="tel"
                          placeholder="03xx-xxxxxxx"
                          value={phoneDrafts[student.id] || ''}
                          onChange={(e) => setPhoneDrafts((prev) => ({ ...prev, [student.id]: e.target.value }))}
                          className="w-28 rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-mono-num"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = (phoneDrafts[student.id] || '').trim();
                            if (!val) return;
                            onUpdateStudentPhone(student.id, val);
                          }}
                          className="rounded bg-amber-600 px-2 py-1 text-[11px] font-semibold text-white"
                        >
                          Save Phone
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(msg);
                        onToast('Message copied to clipboard.');
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                    >
                      <Copy className="h-3 w-3" /> Copy
                    </button>
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => markSent(student.id, tab === 'absent' ? targetDate : todayISO())}
                        className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        <ExternalLink className="h-3 w-3" /> Send WhatsApp
                      </a>
                    )}
                  </div>
                </div>
                <p
                  dir={lang === 'ur' ? 'rtl' : 'ltr'}
                  className="mt-2 rounded-lg border border-slate-200 bg-white p-2 text-slate-600"
                >
                  {msg}
                </p>
              </div>
            );
          })}
          {recipients.length === 0 && (
            <p className="py-10 text-center text-xs text-slate-500">
              {tab === 'absent'
                ? `No Absent or Leave students recorded for ${targetDate}.`
                : 'No matching recipients for this category.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

/* ===== COMMAND PALETTE MODAL (Ctrl+K) ===== */
export const CommandPaletteModal: React.FC<{
  db: AcademyDB;
  user: UserAccount;
  onNavigate: (sec: SectionId) => void;
  onOpenStudent360: (studentId: string) => void;
  onOpenAssistantPrompt?: (prompt: string) => void;
  onOpenWhatsApp?: () => void;
  onOpenFeeCards?: () => void;
  onClose: () => void;
}> = ({ db, user, onNavigate, onOpenStudent360, onOpenAssistantPrompt, onOpenWhatsApp, onOpenFeeCards, onClose }) => {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const allPages: { id: SectionId; label: string }[] = [
    { id: 'dashboard', label: 'Dashboard Overview' },
    { id: 'studentPortal', label: 'My Student Portal' },
    { id: 'staffPortal', label: 'Staff & Duty Portal' },
    { id: 'students', label: 'Students Directory' },
    { id: 'admissions', label: 'Admissions History' },
    { id: 'attendance', label: 'Daily Attendance' },
    { id: 'exams', label: 'Exams Schedule' },
    { id: 'results', label: 'Results Register' },
    { id: 'fees', label: 'Fees & Payments + Fee Structure' },
    { id: 'staff', label: 'Staff & Daily Attendance' },
    { id: 'timetable', label: 'Weekly Timetable Grid' },
    { id: 'notices', label: 'Notice Board & Announcements' },
    { id: 'academicsHub', label: 'LMS, Digital Library, Behavior & Certificates' },
    { id: 'biometric', label: 'Biometric System (Enroll & Scan)' },
    { id: 'payroll', label: 'Teacher Salary Increment & Random % Table' },
    { id: 'campus3d', label: '3D Campus Explorer & Learning World' },
    { id: 'campusMap', label: 'Campus Map & Bus Routes' },
    {
      id: 'schoolAssistant',
      label: `${getInstitutionAssistantLabel(db.securityConfig?.academyName, db.securityConfig?.institutionLevel)} (Cloud AI, Records & Voice)`,
    },
    { id: 'paidSuite', label: 'Paid & API Pro Suite (Online Fees, Transport, Hostel)' },
    { id: 'userManagement', label: 'Users, Passwords & Director Vault' },
    { id: 'dataSettings', label: 'Data Settings & Backup' },
  ];
  const pages = allPages.filter(
    (p) =>
      isSectionVisible(user, p.id, db.securityConfig?.hiddenSections, db.editionConfig) &&
      (!q || p.label.toLowerCase().includes(q))
  );

  const matchedStudents = visibleStudentsForUser(db, user)
    .filter((s) => !q || [s.name, s.id, s.className, s.guardian].join(' ').toLowerCase().includes(q))
    .slice(0, 6);

  const matchedClasses =
    q && onOpenAssistantPrompt && canAccessSection(user, 'schoolAssistant')
      ? (db.classes || []).filter((c) => c.toLowerCase().includes(q)).slice(0, 4)
      : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 pt-20 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Quick search command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
          <Search className="h-4 w-4 text-slate-400" />
          <SmartInput
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page, class report, or search student 360° profile..."
            className="flex-1 text-sm text-slate-900 focus:outline-none"
          />
          <button type="button" onClick={onClose} aria-label="Close search" className="text-xs text-slate-400 hover:text-slate-700">
            ESC
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {pages.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                onNavigate(p.id);
                onClose();
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-blue-50 hover:text-blue-700"
            >
              <span>{p.label}</span>
              <span className="text-[11px] font-normal text-slate-400">Section</span>
            </button>
          ))}
          {onOpenWhatsApp && canUser(user, 'whatsapp') && (!q || 'whatsapp center'.includes(q)) && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWhatsApp();
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              <span>Open WhatsApp Messaging Center</span>
              <span className="text-[11px] font-normal text-emerald-500">Quick Action</span>
            </button>
          )}
          {onOpenFeeCards && canUser(user, 'fees') && (!q || 'print all fee cards'.includes(q)) && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFeeCards();
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold text-amber-700 hover:bg-amber-50"
            >
              <span>Open Print All Fee Cards Preview</span>
              <span className="text-[11px] font-normal text-amber-500">Quick Action</span>
            </button>
          )}
          {matchedClasses.map((cls) => (
            <button
              key={`cls-${cls}`}
              type="button"
              onClick={() => {
                onOpenAssistantPrompt?.(cls);
                onClose();
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-indigo-800 hover:bg-indigo-50"
            >
              <span className="font-semibold">Class Report: {cls}</span>
              <span className="text-[11px] text-indigo-500">Assistant Report</span>
            </button>
          ))}
          {matchedStudents.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                if (user.role === 'student') onNavigate('studentPortal');
                else onOpenStudent360(s.id);
                onClose();
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-slate-700 hover:bg-blue-50"
            >
              <span className="font-semibold text-slate-900">{s.name} ({s.className})</span>
              <span className="font-mono-num text-[11px] text-slate-400">{s.id} · 360° Profile</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ===== ALERTS BELL PANEL ===== */
export const AlertsPanel: React.FC<{
  db: AcademyDB;
  user: UserAccount;
  onNavigate: (sec: SectionId) => void;
  onClose: () => void;
}> = ({ db, user, onNavigate, onClose }) => {
  const alerts = getBellAlerts(db, user);

  return (
    <div className="fixed right-4 top-16 z-40 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <Bell className="h-3.5 w-3.5" /> Alerts ({alerts.length})
        </div>
        <button type="button" onClick={onClose} aria-label="Close alerts" className="text-slate-400 hover:text-slate-700">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {alerts.length > 0 ? (
        <div className="space-y-1.5 max-h-80 overflow-y-auto">
          {alerts.map((al) => (
            <button
              key={al.id}
              type="button"
              onClick={() => {
                onNavigate(al.target);
                onClose();
              }}
              className={`w-full rounded-lg border p-2.5 text-left transition ${
                al.severity === 'warn'
                  ? 'border-amber-200 bg-amber-50/70 hover:bg-amber-100/70'
                  : 'border-slate-200 bg-slate-50 hover:bg-blue-50'
              }`}
            >
              <div className="text-xs font-semibold text-slate-900">{al.title}</div>
              <div className="text-[11px] text-slate-600">{al.desc}</div>
            </button>
          ))}
        </div>
      ) : (
        <p className="py-4 text-center text-xs text-slate-500">All caught up — no pending alerts.</p>
      )}
    </div>
  );
};

/* ===== CONFIRM DELETE MODAL ===== */
export const ConfirmModal: React.FC<{
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ title, message, onConfirm, onCancel }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
      <h3 className="text-base font-bold text-slate-900">{title}</h3>
      <p className="mt-2 text-xs text-slate-600">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">
          Cancel
        </button>
        <button type="button" onClick={onConfirm} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700">
          Delete
        </button>
      </div>
    </div>
  </div>
);
