import React from 'react';
import type { AcademyDB, Exam, FeePayment, InstitutionLevel, ResultRecord, StaffMember, Student } from '../types/academy';
import { academicYear, calculateFeeSummary, formatMoney, gradeFromPct, resolveStudentYearKey, todayISO } from '../utils/academyLogic';
import type {
  ClassNumberLabelItem,
  ExamAttendanceSheetRow,
  RoomPlacardItem,
  SeatingCell,
} from '../utils/examTools';
import { FeeCardDocument, type FeeCardDisplayOptions } from './Modals';
import { SwatDmcDocument } from './SwatDmcModal';

export type PrintPayload =
  | { kind: 'feeCards'; students: Student[]; layout: 'apart-one' | 'apart-two'; options?: FeeCardDisplayOptions }
  | { kind: 'studentProfile'; student: Student }
  | { kind: 'idCards'; students: Student[]; staff?: StaffMember[]; cardTarget: 'students' | 'staff' }
  | { kind: 'admitCards'; students: Student[]; exam: Exam }
  | {
      kind: 'examLabels';
      students: Student[];
      title?: string;
      numberingMode?: 'per-class' | 'continuous';
    }
  | { kind: 'classNumberLabels'; title: string; items: ClassNumberLabelItem[] }
  | { kind: 'roomPlacards'; title: string; placards: RoomPlacardItem[] }
  | { kind: 'seatingPlan'; title: string; subtitle: string; rows: SeatingCell[][] }
  | { kind: 'examAttendanceSheet'; title: string; subtitle: string; rows: ExamAttendanceSheetRow[] }
  | { kind: 'receipt'; payment: FeePayment }
  | { kind: 'resultCard'; result: ResultRecord }
  | { kind: 'swatDmc'; result: ResultRecord; institutionScope?: InstitutionLevel }
  | { kind: 'credentials'; rows: { role: string; name: string; username: string; note: string }[] }
  | { kind: 'table'; title: string; headers: string[]; rows: (string | number)[][]; landscape?: boolean }
  | {
      kind: 'assistantReport';
      title: string;
      subtitle: string;
      bodyText?: string;
      metrics?: { label: string; value: string }[];
      sections?: {
        heading: string;
        lines?: string[];
        table?: { headers: string[]; rows: (string | number)[][] };
      }[];
    }
  | null;

export const PrintView: React.FC<{ db: AcademyDB; payload: PrintPayload }> = ({ db, payload }) => {
  if (!payload) return null;
  const academy = db.securityConfig?.academyName || 'SmartCampus';
  const useLandscape =
    (payload.kind === 'table' && (payload.landscape || payload.headers.length > 7)) ||
    payload.kind === 'seatingPlan';

  return (
    <div id="bfa-print-root" className="hidden print:block p-6">
      {useLandscape && (
        <style>{`@page { size: A4 landscape; margin: 10mm; }`}</style>
      )}
      {payload.kind === 'feeCards' && (
        <div>
          {payload.students.map((s) => (
            <FeeCardDocument key={s.id} db={db} student={s} layout={payload.layout} options={payload.options} />
          ))}
        </div>
      )}

      {payload.kind === 'idCards' && (
        <div>
          <div className="mb-3 border-b border-slate-300 pb-2 text-xs text-slate-600 flex justify-between">
            <strong className="text-slate-900">{academy} — Official Identity Cards ({academicYear()})</strong>
            <span>Printed {todayISO()}</span>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {payload.cardTarget === 'students'
              ? payload.students.map((s) => (
                  <div
                    key={s.id}
                    className="fee-card-doc overflow-hidden rounded-xl border-2 border-blue-900 bg-white shadow-xs"
                  >
                    <div className="bg-blue-900 px-3 py-2 text-white flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wide">{academy}</div>
                        <div className="text-[10px] text-blue-200">Student Identity Card · {academicYear()}</div>
                      </div>
                      <span className="font-mono-num text-[10px] font-bold">ROLL {s.rollNo || s.id}</span>
                    </div>
                    <div className="flex gap-3 p-3 items-center">
                      {s.photo ? (
                        <img
                          src={s.photo}
                          alt={s.name}
                          className="h-20 w-16 shrink-0 rounded-lg border border-slate-300 object-cover"
                        />
                      ) : (
                        <div className="flex h-20 w-16 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 text-lg font-bold text-blue-900">
                          {s.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5 text-[11px] text-slate-800">
                        <div className="truncate text-sm font-bold text-slate-900">{s.name}</div>
                        <div><strong>Class:</strong> {s.className}</div>
                        <div><strong>Guardian:</strong> {s.guardian || '—'}</div>
                        <div className="font-mono-num"><strong>Phone:</strong> {s.phone || '—'}</div>
                        <div className="font-mono-num text-[10px] text-slate-500">ID: {s.id}</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-600">
                      <span>Valid Session: {academicYear()}</span>
                      <span className="font-semibold text-blue-900">Principal Sign</span>
                    </div>
                  </div>
                ))
              : (payload.staff || []).map((m) => (
                  <div
                    key={m.id}
                    className="fee-card-doc overflow-hidden rounded-xl border-2 border-slate-900 bg-white shadow-xs"
                  >
                    <div className="bg-slate-900 px-3 py-2 text-white flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wide">{academy}</div>
                        <div className="text-[10px] text-slate-300">Official Staff ID Card · {academicYear()}</div>
                      </div>
                      <span className="font-mono-num text-[10px] font-bold">{m.id}</span>
                    </div>
                    <div className="flex gap-3 p-3 items-center">
                      <div className="flex h-20 w-16 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 text-lg font-bold text-slate-800">
                        {m.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5 text-[11px] text-slate-800">
                        <div className="truncate text-sm font-bold text-slate-900">{m.name}</div>
                        <div><strong>Designation:</strong> {m.role}</div>
                        <div><strong>Shift:</strong> {m.shift} · {m.duty || 'Campus'}</div>
                        <div className="font-mono-num"><strong>Phone:</strong> {m.phone || '—'}</div>
                        <div className="font-mono-num text-[10px] text-slate-500">CNIC: {m.cnic || '—'}</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-600">
                      <span>Status: {m.status}</span>
                      <span className="font-semibold text-slate-900">Director Auth</span>
                    </div>
                  </div>
                ))}
          </div>
        </div>
      )}

      {payload.kind === 'admitCards' && (
        <div className="space-y-4">
          {payload.students.map((s) => {
            const ex = payload.exam;
            const subs = ex.subjects?.length
              ? ex.subjects
              : [{ subject: ex.subject || 'All Papers', marks: ex.totalMarks || 100 }];
            return (
              <div
                key={s.id}
                className="fee-card-doc apart-two rounded-xl border-2 border-blue-900 bg-white p-4"
              >
                <div className="flex items-start justify-between border-b-2 border-blue-800 pb-2 mb-3">
                  <div>
                    <div className="text-base font-bold text-blue-900 uppercase">{academy}</div>
                    <div className="text-xs font-bold text-slate-800">
                      Official Examination Admit Card / Roll Number Slip
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {ex.name} · Class: {ex.className} · Date: {ex.date}
                    </div>
                  </div>
                  <div className="rounded border border-blue-800 bg-blue-50 px-2.5 py-1 text-right font-mono-num">
                    <div className="text-[10px] text-blue-800">ROLL NO</div>
                    <div className="text-sm font-bold text-blue-950">{s.rollNo || s.id}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 mb-3">
                  {s.photo ? (
                    <img src={s.photo} alt={s.name} className="h-16 w-14 rounded border border-slate-300 object-cover" />
                  ) : (
                    <div className="flex h-16 w-14 items-center justify-center rounded border border-slate-300 bg-slate-100 text-sm font-bold text-slate-700">
                      {s.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs flex-1">
                    <div><strong>Candidate:</strong> {s.name}</div>
                    <div><strong>Father / Guardian:</strong> {s.guardian || '—'}</div>
                    <div><strong>Class / Section:</strong> {s.className}</div>
                    <div className="font-mono-num"><strong>Student ID:</strong> {s.id}</div>
                  </div>
                </div>
                <table className="w-full border-collapse border border-slate-300 text-[11px] mb-3">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1 text-left">Subject</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Max Marks</th>
                      <th className="border border-slate-300 px-2 py-1 text-left">Invigilator Initial</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subs.map((sub, idx) => (
                      <tr key={idx}>
                        <td className="border border-slate-300 px-2 py-1">{sub.subject}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono-num">{sub.marks}</td>
                        <td className="border border-slate-300 px-2 py-1">&nbsp;</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex items-end justify-between text-[10px] text-slate-600 pt-2">
                  <span>Note: Bring this slip to the Examination Hall 15 minutes before paper start.</span>
                  <span className="border-t border-slate-400 pt-1 px-4 font-semibold text-slate-800">
                    Controller of Examinations
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {payload.kind === 'studentProfile' && (() => {
        const s = payload.student;
        const fs = calculateFeeSummary(db, s.id);
        return (
          <div className="rounded-xl border-2 border-blue-900 p-6">
            <div className="flex justify-between border-b-2 border-blue-700 pb-3 mb-4">
              <div>
                <h1 className="text-xl font-bold text-blue-800">{academy} — Student Profile</h1>
                <p className="text-xs text-slate-500">Generated {todayISO()}</p>
              </div>
              <div className="font-mono-num text-xs font-bold">{s.id}</div>
            </div>
            <div className="flex gap-4 items-center mb-4">
              {s.photo && <img src={s.photo} alt={s.name} className="h-24 w-24 rounded-xl object-cover border border-slate-300" />}
              <div className="text-sm space-y-1">
                <div><strong>Name:</strong> {s.name}</div>
                <div><strong>Father / Guardian:</strong> {s.guardian}</div>
                <div><strong>Class / Roll:</strong> {s.className} (Roll {s.rollNo || '—'})</div>
                <div><strong>Phone:</strong> {s.phone || '—'} · <strong>DOB:</strong> {s.dob || '—'}</div>
                <div><strong>Address:</strong> {s.address || '—'}</div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 border-t border-slate-200 pt-3 text-xs">
              <div><strong>Total Fee:</strong> {formatMoney(fs.total)}</div>
              <div><strong>Paid:</strong> {formatMoney(fs.paid)}</div>
              <div><strong>Remaining:</strong> {formatMoney(fs.due)}</div>
            </div>
          </div>
        );
      })()}

      {payload.kind === 'receipt' && (() => {
        const p = payload.payment;
        const st = db.students.find((s) => s.id === p.studentId);
        const fs = calculateFeeSummary(db, p.studentId);
        return (
          <div className="rounded-xl border-2 border-slate-900 p-6">
            <div className="flex justify-between border-b border-slate-300 pb-3 mb-4">
              <div>
                <h1 className="text-xl font-bold">{academy} — Fee Receipt</h1>
                <p className="text-xs text-slate-600">Official Payment Receipt</p>
              </div>
              <div className="text-right font-mono-num text-xs">
                <div><strong>Receipt:</strong> {p.receiptNo || p.id}</div>
                <div><strong>Date:</strong> {p.date}</div>
              </div>
            </div>
            <div className="space-y-2 text-sm">
              <div><strong>Student:</strong> {st?.name || 'Unknown'} ({st?.className || '—'})</div>
              <div><strong>Guardian:</strong> {st?.guardian || '—'}</div>
              <div><strong>Fee Type:</strong> {p.type} · <strong>Method:</strong> {p.method}</div>
              <div className="text-lg font-bold pt-2">Amount Paid: {formatMoney(p.amount)}</div>
              <div className="text-xs text-slate-600">Remaining Balance: {formatMoney(fs.due)}</div>
              {p.notes && <div className="text-xs text-slate-600">Notes: {p.notes}</div>}
            </div>
          </div>
        );
      })()}

      {payload.kind === 'resultCard' && (() => {
        const r = payload.result;
        const st = db.students.find((s) => s.id === r.studentId);
        const ex = db.exams.find((e) => e.id === r.examId);
        const pct = r.totalMarks > 0 ? (100 * r.marks) / r.totalMarks : 0;
        const g = r.grade || gradeFromPct(pct);
        return (
          <div className="rounded-xl border-2 border-blue-900 p-6">
            <h1 className="text-xl font-bold text-blue-900 border-b pb-2 mb-4">{academy} — Exam Result Card</h1>
            <div className="text-sm space-y-1 mb-4">
              <div><strong>Student:</strong> {st?.name || 'Unknown'} ({st?.className || '—'})</div>
              <div><strong>Exam:</strong> {ex?.name || r.examId} · <strong>Date:</strong> {r.date}</div>
            </div>
            {r.subjectMarks?.length > 0 && (
              <table className="w-full border border-slate-300 text-xs mb-4">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border p-2 text-left">Subject</th>
                    <th className="border p-2 text-right">Max Marks</th>
                    <th className="border p-2 text-right">Obtained</th>
                  </tr>
                </thead>
                <tbody>
                  {r.subjectMarks.map((sm, i) => (
                    <tr key={i}>
                      <td className="border p-2">{sm.subject}</td>
                      <td className="border p-2 text-right font-mono-num">{sm.maxMarks}</td>
                      <td className="border p-2 text-right font-mono-num">{sm.marks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="text-sm font-bold">
              Total: {r.marks} / {r.totalMarks} · Percentage: {pct.toFixed(1)}% · Grade: {g} ({g === 'F' ? 'Fail' : 'Pass'})
            </div>
          </div>
        );
      })()}

      {payload.kind === 'swatDmc' && (
        <SwatDmcDocument db={db} result={payload.result} institutionScope={payload.institutionScope} />
      )}

      {payload.kind === 'credentials' && (
        <div>
          <h1 className="text-lg font-bold mb-3">{academy} — User Credentials Directory</h1>
          <table className="w-full border border-slate-300 text-xs">
            <thead>
              <tr className="bg-slate-100">
                <th className="border p-2 text-left">Role</th>
                <th className="border p-2 text-left">Name</th>
                <th className="border p-2 text-left">Username</th>
                <th className="border p-2 text-left">Details / Password</th>
              </tr>
            </thead>
            <tbody>
              {payload.rows.map((row, idx) => (
                <tr key={idx}>
                  <td className="border p-2">{row.role}</td>
                  <td className="border p-2 font-semibold">{row.name}</td>
                  <td className="border p-2 font-mono-num">{row.username}</td>
                  <td className="border p-2 font-mono-num">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {payload.kind === 'table' && (
        <div>
          <div className="flex items-end justify-between border-b-2 border-blue-800 pb-3 mb-4">
            <div>
              <h1 className="text-xl font-bold text-blue-900">{academy}</h1>
              <p className="text-sm font-semibold text-slate-700">{payload.title}</p>
            </div>
            <div className="text-right text-xs text-slate-500">
              <div>Printed {new Date().toLocaleString()}</div>
              <div className="font-mono-num">{payload.rows.length} record(s)</div>
            </div>
          </div>
          <table className="w-full border-collapse border border-slate-300 text-[11px]">
            <thead>
              <tr className="bg-slate-100">
                {payload.headers.map((h, i) => (
                  <th key={i} className="border border-slate-300 px-2.5 py-2 text-left font-bold text-slate-800">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {payload.rows.map((row, rIdx) => (
                <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/70' : ''}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="border border-slate-300 px-2.5 py-1.5 text-slate-800">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4 text-[10px] text-slate-500">
            {academy} Management System · Official Table Report
          </div>
        </div>
      )}

      {payload.kind === 'assistantReport' && (
        <div className="space-y-4">
          <div className="flex items-end justify-between border-b-2 border-blue-800 pb-3">
            <div>
              <h1 className="text-xl font-bold text-blue-900">{academy}</h1>
              <p className="text-sm font-bold text-slate-900">{payload.title}</p>
              <p className="text-xs text-slate-600">{payload.subtitle}</p>
            </div>
            <div className="text-right text-xs text-slate-500">
              <div>Printed {new Date().toLocaleString()}</div>
              <div>{todayISO()}</div>
            </div>
          </div>

          {payload.metrics && payload.metrics.length > 0 && (
            <div className="grid grid-cols-4 gap-2.5">
              {payload.metrics.map((m, idx) => (
                <div key={idx} className="rounded-lg border border-slate-300 bg-slate-50 p-2.5">
                  <div className="text-[10px] font-semibold text-slate-500">{m.label}</div>
                  <div className="font-mono-num text-sm font-bold text-slate-900">{m.value}</div>
                </div>
              ))}
            </div>
          )}

          {payload.bodyText && (
            <div className="whitespace-pre-wrap rounded-lg border border-slate-200 p-4 text-xs leading-relaxed text-slate-800">
              {payload.bodyText}
            </div>
          )}

          {payload.sections?.map((sec, idx) => (
            <div key={idx} className="space-y-2">
              <h2 className="text-xs font-bold uppercase tracking-wide text-blue-900 border-b border-slate-200 pb-1">
                {sec.heading}
              </h2>
              {sec.lines && sec.lines.length > 0 && (
                <ul className="space-y-1 text-xs text-slate-700 list-disc pl-5">
                  {sec.lines.map((line, lIdx) => (
                    <li key={lIdx}>{line}</li>
                  ))}
                </ul>
              )}
              {sec.table && sec.table.rows.length > 0 && (
                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead>
                    <tr className="bg-slate-100">
                      {sec.table.headers.map((h, hIdx) => (
                        <th key={hIdx} className="border border-slate-300 px-2 py-1.5 text-left font-bold text-slate-800">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sec.table.rows.map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/70' : ''}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="border border-slate-300 px-2 py-1 text-slate-800">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}

          <div className="pt-2 text-[10px] text-slate-500 border-t border-slate-200">
            {academy} Assistant · Verified Campus Report
          </div>
        </div>
      )}

      {payload.kind === 'examLabels' && (() => {
        const mode = payload.numberingMode || 'per-class';
        const classCounters = new Map<string, number>();
        const labeled = payload.students.map((st, idx) => {
          const yr = resolveStudentYearKey(st);
          const bucket = `${(st.className || '').trim().toLowerCase()}::${yr}`;
          const nextNum = (classCounters.get(bucket) || 0) + 1;
          classCounters.set(bucket, nextNum);
          return {
            st,
            yr,
            labelNo: mode === 'continuous' ? idx + 1 : nextNum,
          };
        });
        return (
          <div className="space-y-3" data-testid="print-exam-labels-root">
            <div className="mb-2 border-b border-slate-300 pb-2 text-xs text-slate-600 flex justify-between items-center">
              <strong className="text-slate-900">
                {academy} — {payload.title || 'Selected Classes Labels'} ({labeled.length} continuous)
              </strong>
              <span>Printed {todayISO()}</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {labeled.map(({ st, yr, labelNo }) => (
                <div
                  key={st.id}
                  data-testid="print-exam-label-card"
                  className="rounded-lg border border-dashed border-slate-500 bg-white p-2.5 text-[11px] leading-snug"
                  style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                >
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1 mb-1">
                    <span className="font-mono-num text-xs font-extrabold text-slate-900">
                      #{labelNo}
                    </span>
                    <span className="font-mono-num text-[10px] font-semibold text-slate-600">
                      Roll: {st.rollNo || '—'} · {yr}
                    </span>
                  </div>
                  <div className="font-bold text-slate-900 truncate">{st.name}</div>
                  <div className="text-slate-700 truncate">
                    <span className="font-semibold">Guardian:</span> {st.guardian || '—'}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-slate-700">
                    <span className="font-semibold truncate">{st.className || '—'}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">
                      {st.gender || 'All'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {payload.kind === 'classNumberLabels' && (
        <div className="space-y-3" data-testid="print-class-number-labels-root">
          <div className="mb-2 border-b border-slate-300 pb-2 text-xs text-slate-600 flex justify-between items-center">
            <strong className="text-slate-900">
              {academy} — {payload.title} ({payload.items.length} desk stickers)
            </strong>
            <span>Printed {todayISO()}</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {payload.items.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border-2 border-dashed border-slate-700 bg-white px-2 py-2.5 text-center"
                style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
              >
                <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  {academy} · {item.year}
                </div>
                <div className="mt-0.5 text-[11px] font-extrabold text-slate-900 truncate">
                  {item.className}
                </div>
                <div className="font-mono-num text-3xl font-black leading-none text-slate-950 my-1">
                  {item.labelNo}
                </div>
                <div className="text-[9px] font-semibold text-slate-600 truncate">
                  {item.roomLabel ? `${item.roomLabel} · ` : ''}{item.examTitle}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {payload.kind === 'roomPlacards' && (
        <div className="space-y-4" data-testid="print-room-placards-root">
          {payload.placards.map((p, idx) => (
            <div
              key={`${p.className}-${idx}`}
              className="rounded-2xl border-4 border-slate-900 bg-white p-8 text-center"
              style={{ breakInside: 'avoid', pageBreakInside: 'avoid', pageBreakAfter: 'always' }}
            >
              <div className="text-lg font-bold uppercase tracking-widest text-slate-600">{academy}</div>
              <div className="mt-2 inline-block rounded-xl bg-slate-900 px-6 py-2 text-2xl font-black uppercase tracking-wider text-white">
                {p.roomLabel}
              </div>
              <div className="mt-6 text-5xl font-black text-slate-950">{p.className}</div>
              <div className="mt-3 text-xl font-bold text-slate-800">{p.examTitle}</div>
              <div className="mt-2 text-sm text-slate-600">{p.subjects}</div>
              <div className="mt-8 grid grid-cols-3 gap-4 border-t-2 border-slate-300 pt-5 text-sm">
                <div className="rounded-lg border border-slate-300 p-3">
                  <div className="text-[11px] font-bold uppercase text-slate-500">Roll Range</div>
                  <div className="mt-1 font-mono-num text-2xl font-black text-slate-900">
                    {p.count > 0 ? `#${p.startNo} – #${p.endNo}` : '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-300 p-3">
                  <div className="text-[11px] font-bold uppercase text-slate-500">Total Seats</div>
                  <div className="mt-1 font-mono-num text-2xl font-black text-slate-900">{p.count}</div>
                </div>
                <div className="rounded-lg border border-slate-300 p-3">
                  <div className="text-[11px] font-bold uppercase text-slate-500">Session / Date</div>
                  <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                    {p.date || p.year}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {payload.kind === 'seatingPlan' && (
        <div className="space-y-3" data-testid="print-seating-plan-root">
          <div className="border-b-2 border-slate-900 pb-2 flex items-end justify-between">
            <div>
              <h1 className="text-lg font-bold text-slate-900">{academy} — {payload.title}</h1>
              <p className="text-xs text-slate-600">{payload.subtitle}</p>
            </div>
            <div className="text-[11px] font-mono-num text-slate-500">Printed {todayISO()}</div>
          </div>
          <div className="mb-2 rounded border border-slate-400 bg-slate-100 py-1.5 text-center text-[11px] font-bold uppercase tracking-widest text-slate-800">
            Front of Exam Hall / Whiteboard / Invigilator Desk
          </div>
          <table className="w-full border-collapse border border-slate-400 text-[10px]">
            <tbody>
              {payload.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell) => (
                    <td
                      key={cell.seatNo}
                      className={`border border-slate-400 p-2 align-top ${cell.isEmpty ? 'bg-slate-50 text-slate-300' : 'bg-white'}`}
                    >
                      {cell.isEmpty ? (
                        <div className="text-center font-mono-num">Seat {cell.seatNo} (Empty)</div>
                      ) : (
                        <div>
                          <div className="flex justify-between font-mono-num font-bold text-slate-900">
                            <span>Seat {cell.seatNo}</span>
                            <span>#{cell.rollNo}</span>
                          </div>
                          <div className="font-bold text-slate-900 truncate">{cell.studentName}</div>
                          <div className="text-[9px] font-semibold text-slate-600 truncate">{cell.className}</div>
                        </div>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {payload.kind === 'examAttendanceSheet' && (
        <div className="space-y-3" data-testid="print-exam-attendance-root">
          <div className="border-b-2 border-slate-900 pb-2 flex items-end justify-between">
            <div>
              <h1 className="text-lg font-bold text-slate-900">{academy} — {payload.title}</h1>
              <p className="text-xs text-slate-600">{payload.subtitle}</p>
            </div>
            <div className="text-right text-[11px] font-mono-num text-slate-600">
              <div>Subject: __________________</div>
              <div>Printed {todayISO()}</div>
            </div>
          </div>
          <table className="w-full border-collapse border border-slate-400 text-[10px]">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="border border-slate-400 px-2 py-1.5 text-center w-8">#</th>
                <th className="border border-slate-400 px-2 py-1.5 text-left">Class</th>
                <th className="border border-slate-400 px-2 py-1.5 text-center w-14">Roll</th>
                <th className="border border-slate-400 px-2 py-1.5 text-left">Candidate Name</th>
                <th className="border border-slate-400 px-2 py-1.5 text-left">Father / Guardian</th>
                <th className="border border-slate-400 px-2 py-1.5 text-center w-24">Answer Sheet #</th>
                <th className="border border-slate-400 px-2 py-1.5 text-center w-12">P / A</th>
                <th className="border border-slate-400 px-2 py-1.5 text-center w-28">Candidate Sign</th>
              </tr>
            </thead>
            <tbody>
              {payload.rows.map((r) => (
                <tr key={r.studentId}>
                  <td className="border border-slate-400 px-2 py-2 text-center font-mono-num">{r.srNo}</td>
                  <td className="border border-slate-400 px-2 py-2">{r.className}</td>
                  <td className="border border-slate-400 px-2 py-2 text-center font-mono-num font-bold">{r.rollNo}</td>
                  <td className="border border-slate-400 px-2 py-2 font-semibold text-slate-900">{r.name}</td>
                  <td className="border border-slate-400 px-2 py-2">{r.guardian}</td>
                  <td className="border border-slate-400 px-2 py-2">&nbsp;</td>
                  <td className="border border-slate-400 px-2 py-2 text-center">☐ P ☐ A</td>
                  <td className="border border-slate-400 px-2 py-2">&nbsp;</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="pt-8 flex justify-between text-xs font-semibold text-slate-800">
            <span className="border-t border-slate-500 pt-1 px-4">Invigilator Name &amp; Signature</span>
            <span className="border-t border-slate-500 pt-1 px-4">Controller of Examinations</span>
          </div>
        </div>
      )}
    </div>
  );
};
