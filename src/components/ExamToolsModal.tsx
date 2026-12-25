import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  ClipboardList,
  DoorOpen,
  Grid3X3,
  Hash,
  Printer,
  Square,
  Users,
  X,
} from 'lucide-react';
import type { Exam, Student } from '../types/academy';
import { resolveStudentYearKey, todayISO } from '../utils/academyLogic';
import {
  buildClassNumberLabels,
  buildExamAttendanceRows,
  buildExamRoomPlacards,
  buildExamSeatingPlan,
} from '../utils/examTools';
import type { PrintPayload } from './PrintView';
import { SmartInput, SmartSelect } from './SmartFields';

type ExamToolTab = 'classNumbers' | 'roomPlacards' | 'seatingPlan' | 'sheets';

interface ExamToolsModalProps {
  classes: string[];
  students: Student[];
  exams: Exam[];
  onPrint: (payload: Exclude<PrintPayload, null>) => void;
  onClose: () => void;
}

export const ExamToolsModal: React.FC<ExamToolsModalProps> = ({
  classes,
  students,
  exams,
  onPrint,
  onClose,
}) => {
  const years = useMemo(() => {
    const set = new Set<string>([String(new Date().getFullYear())]);
    for (const s of students) set.add(resolveStudentYearKey(s));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [students]);

  const [tab, setTab] = useState<ExamToolTab>('classNumbers');
  const [selectedClasses, setSelectedClasses] = useState<string[]>(() => classes.slice());
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [examTitle, setExamTitle] = useState(() => exams[0]?.name || 'Annual Examination');
  const [examDate, setExamDate] = useState(() => exams[0]?.date || todayISO());
  const [roomPrefix, setRoomPrefix] = useState('Room');

  // Class number stickers options
  const [countMode, setCountMode] = useState<'fixed' | 'per-class-students'>('fixed');
  const [fixedCountPerClass, setFixedCountPerClass] = useState(30);
  const [extraBufferPerClass, setExtraBufferPerClass] = useState(0);

  // Seating plan options
  const [seatingCols, setSeatingCols] = useState(4);
  const [mixClasses, setMixClasses] = useState(true);

  // Sheet options
  const [sheetMaxMarks, setSheetMaxMarks] = useState(100);

  const selectedSet = useMemo(() => new Set(selectedClasses), [selectedClasses]);

  const classStudentCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of students) {
      if (year && resolveStudentYearKey(s) !== year) continue;
      const cls = (s.className || '').trim();
      if (!cls) continue;
      map.set(cls, (map.get(cls) || 0) + 1);
    }
    return map;
  }, [students, year]);

  const filteredStudents = useMemo(
    () =>
      students.filter(
        (s) =>
          selectedSet.has((s.className || '').trim()) &&
          (!year || resolveStudentYearKey(s) === year)
      ),
    [students, selectedSet, year]
  );

  const labelPreviewCount = useMemo(
    () =>
      buildClassNumberLabels({
        classes: selectedClasses,
        students,
        countMode,
        fixedCountPerClass,
        extraBufferPerClass,
        year,
        examTitle,
        roomPrefix,
      }).length,
    [selectedClasses, students, countMode, fixedCountPerClass, extraBufferPerClass, year, examTitle, roomPrefix]
  );

  const seatingPreview = useMemo(
    () => buildExamSeatingPlan({ students: filteredStudents, columns: seatingCols, mixClasses }),
    [filteredStudents, seatingCols, mixClasses]
  );

  const toggleClass = (cls: string) => {
    setSelectedClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  };

  const handlePrintClassNumbers = () => {
    const items = buildClassNumberLabels({
      classes: selectedClasses,
      students,
      countMode,
      fixedCountPerClass,
      extraBufferPerClass,
      year,
      examTitle,
      roomPrefix,
    });
    if (items.length === 0) return;
    onPrint({
      kind: 'classNumberLabels',
      title: `${examTitle} — Class Desk Numbers (${year})`,
      items,
    });
    onClose();
  };

  const handlePrintPlacards = () => {
    const placards = buildExamRoomPlacards({
      classes: selectedClasses,
      students,
      exams,
      examTitle,
      examDate,
      year,
      roomPrefix,
      fallbackCount: countMode === 'fixed' ? fixedCountPerClass : 30,
    });
    if (placards.length === 0) return;
    onPrint({
      kind: 'roomPlacards',
      title: `${examTitle} — Exam Room Door Labels`,
      placards,
    });
    onClose();
  };

  const handlePrintSeatingPlan = () => {
    if (seatingPreview.totalSeats === 0) return;
    onPrint({
      kind: 'seatingPlan',
      title: `${examTitle} — Seating Plan (${year})`,
      subtitle: `${selectedClasses.length} class(es) · ${seatingPreview.totalSeats} seats · ${seatingCols} columns${mixClasses ? ' · Mixed Anti-Cheating Layout' : ''}`,
      rows: seatingPreview.rows,
    });
    onClose();
  };

  const handlePrintAttendanceSheet = () => {
    const rows = buildExamAttendanceRows(filteredStudents, year);
    if (rows.length === 0) return;
    onPrint({
      kind: 'examAttendanceSheet',
      title: `${examTitle} — Invigilator Attendance & Signature Sheet`,
      subtitle: `Session ${year} · Date: ${examDate} · ${selectedClasses.length} class(es) · ${rows.length} candidate(s)`,
      rows,
    });
    onClose();
  };

  const handlePrintAwardList = () => {
    const rows = buildExamAttendanceRows(filteredStudents, year);
    if (rows.length === 0) return;
    onPrint({
      kind: 'table',
      title: `${examTitle} — Blank Examiner Award List (Max ${sheetMaxMarks})`,
      headers: ['#', 'Class', 'Roll No', 'Student Name', 'Father / Guardian', 'Max Marks', 'Obtained', 'Grade / Remarks'],
      rows: rows.map((r) => [r.srNo, r.className, r.rollNo, r.name, r.guardian, sheetMaxMarks, '________', '__________']),
      landscape: true,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Exam Labels, Seating Plan & Printable Sheets"
      data-testid="exam-tools-modal"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              All-Class Exam Labels, Seating Plan &amp; Printable Sheets
            </h2>
            <p className="text-[11px] text-slate-500">
              Generate class desk number stickers (1–N per class), room door placards, mixed seating plans, invigilator attendance sheets &amp; blank award lists.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close exam tools"
            className="rounded-lg bg-slate-200 p-1.5 text-slate-700 hover:bg-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tool Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50/70 px-5 py-2">
          {(
            [
              { id: 'classNumbers', label: 'Class # Labels (1–N)', icon: <Hash className="h-3.5 w-3.5" /> },
              { id: 'roomPlacards', label: 'Room Door Labels', icon: <DoorOpen className="h-3.5 w-3.5" /> },
              { id: 'seatingPlan', label: 'Seating Plan Grid', icon: <Grid3X3 className="h-3.5 w-3.5" /> },
              { id: 'sheets', label: 'Attendance & Award List', icon: <ClipboardList className="h-3.5 w-3.5" /> },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`exam-tool-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Common Exam Header Settings */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label htmlFor="etTitle" className="mb-1 block font-semibold text-slate-700">
                Exam Title
              </label>
              <SmartInput
                id="etTitle"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                placeholder="e.g. Annual Examination"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="etYear" className="mb-1 block font-semibold text-slate-700">
                Academic Year
              </label>
              <SmartSelect
                id="etYear"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {years.map((yr) => (
                  <option key={yr} value={yr}>
                    Session {yr}
                  </option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="etDate" className="mb-1 block font-semibold text-slate-700">
                Exam Date
              </label>
              <SmartInput
                id="etDate"
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num"
              />
            </div>
          </div>

          {/* Tab-Specific Controls */}
          {tab === 'classNumbers' && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label htmlFor="etCountMode" className="mb-1 block font-semibold text-slate-700">
                  Numbering Source (Resets #1 per Class)
                </label>
                <SmartSelect
                  id="etCountMode"
                  value={countMode}
                  onChange={(e) => setCountMode(e.target.value as 'fixed' | 'per-class-students')}
                  className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="fixed">Fixed Desk Numbers (1 to N for every class)</option>
                  <option value="per-class-students">Match Enrolled Students Count per Class</option>
                </SmartSelect>
              </div>
              {countMode === 'fixed' ? (
                <div>
                  <label htmlFor="etFixedCount" className="mb-1 block font-semibold text-slate-700">
                    Seats / Class (1–N)
                  </label>
                  <SmartInput
                    id="etFixedCount"
                    type="number"
                    min={1}
                    max={500}
                    value={fixedCountPerClass}
                    onChange={(e) => setFixedCountPerClass(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="etRoomPrefix1" className="mb-1 block font-semibold text-slate-700">
                    Room Label Prefix
                  </label>
                  <SmartInput
                    id="etRoomPrefix1"
                    value={roomPrefix}
                    onChange={(e) => setRoomPrefix(e.target.value)}
                    placeholder="Room / Hall"
                    className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              )}
              <div>
                <label htmlFor="etSpare" className="mb-1 block font-semibold text-slate-700">
                  Extra Spare Labels
                </label>
                <SmartInput
                  id="etSpare"
                  type="number"
                  min={0}
                  max={50}
                  value={extraBufferPerClass}
                  onChange={(e) => setExtraBufferPerClass(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
            </div>
          )}

          {tab === 'roomPlacards' && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="etRoomPrefix2" className="mb-1 block font-semibold text-slate-700">
                  Door Label Prefix
                </label>
                <SmartInput
                  id="etRoomPrefix2"
                  value={roomPrefix}
                  onChange={(e) => setRoomPrefix(e.target.value)}
                  placeholder="Room / Hall / Block"
                  className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label htmlFor="etFallbackCount" className="mb-1 block font-semibold text-slate-700">
                  Default Seats (when class has 0 students yet)
                </label>
                <SmartInput
                  id="etFallbackCount"
                  type="number"
                  min={1}
                  max={500}
                  value={fixedCountPerClass}
                  onChange={(e) => setFixedCountPerClass(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
            </div>
          )}

          {tab === 'seatingPlan' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-3.5">
              <div className="flex items-center gap-3">
                <label htmlFor="etCols" className="font-semibold text-slate-700">
                  Columns / Desks per Row:
                </label>
                <SmartSelect
                  id="etCols"
                  value={String(seatingCols)}
                  onChange={(e) => setSeatingCols(Number(e.target.value) || 4)}
                  className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-xs font-mono-num"
                >
                  {[2, 3, 4, 5, 6, 8].map((n) => (
                    <option key={n} value={String(n)}>
                      {n} Columns
                    </option>
                  ))}
                </SmartSelect>
              </div>
              <label className="flex cursor-pointer items-center gap-2 font-semibold text-emerald-950">
                <input
                  type="checkbox"
                  checked={mixClasses}
                  onChange={(e) => setMixClasses(e.target.checked)}
                  className="h-4 w-4 rounded border-emerald-300 text-emerald-600"
                />
                Mix Classes (Anti-Cheating Alternate Desks)
              </label>
            </div>
          )}

          {tab === 'sheets' && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-amber-100 bg-amber-50/60 p-3.5 sm:grid-cols-2">
              <div className="text-[11px] text-amber-950">
                <div className="font-bold">Two Official Examiner Sheets Available</div>
                <p className="mt-0.5 text-amber-900">
                  Print the <strong>Invigilator Attendance &amp; Signature Sheet</strong> (with Answer Sheet serial box + signature) or a <strong>Blank Award List</strong> for manual grading.
                </p>
              </div>
              <div>
                <label htmlFor="etMaxMarks" className="mb-1 block font-semibold text-slate-700">
                  Default Max Marks (Award List)
                </label>
                <SmartInput
                  id="etMaxMarks"
                  type="number"
                  min={10}
                  max={1500}
                  value={sheetMaxMarks}
                  onChange={(e) => setSheetMaxMarks(Math.max(10, Number(e.target.value) || 100))}
                  className="w-full rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
            </div>
          )}

          {/* Multi-Class Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="font-bold text-slate-800">
                Select Classes ({selectedClasses.length}/{classes.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedClasses(classes.slice())}
                  data-testid="exam-tools-select-all"
                  className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-blue-700 hover:bg-blue-100"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedClasses([])}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {classes.map((cls) => {
                const checked = selectedSet.has(cls);
                const count = classStudentCounts.get(cls) || 0;
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => toggleClass(cls)}
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                      checked
                        ? 'border-indigo-500 bg-indigo-50/80 text-indigo-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate font-semibold">
                      {checked ? (
                        <CheckSquare className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                      ) : (
                        <Square className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      )}
                      <span className="truncate">{cls}</span>
                    </span>
                    <span className="ml-1.5 rounded bg-white px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-slate-600 border border-slate-200">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Users className="h-3.5 w-3.5 text-slate-500" />
            {tab === 'classNumbers' && (
              <>Ready: <strong>{labelPreviewCount}</strong> class desk label(s)</>
            )}
            {tab === 'roomPlacards' && (
              <>Ready: <strong>{selectedClasses.length}</strong> room door placard(s)</>
            )}
            {tab === 'seatingPlan' && (
              <>Ready: <strong>{seatingPreview.totalSeats}</strong> seated candidate(s)</>
            )}
            {tab === 'sheets' && (
              <>Ready: <strong>{filteredStudents.length}</strong> enrolled student(s)</>
            )}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Close
            </button>
            {tab === 'classNumbers' && (
              <button
                type="button"
                data-testid="print-class-numbers-btn"
                disabled={labelPreviewCount === 0}
                onClick={handlePrintClassNumbers}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Class # Labels ({labelPreviewCount})
              </button>
            )}
            {tab === 'roomPlacards' && (
              <button
                type="button"
                data-testid="print-room-placards-btn"
                disabled={selectedClasses.length === 0}
                onClick={handlePrintPlacards}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Room Door Labels ({selectedClasses.length})
              </button>
            )}
            {tab === 'seatingPlan' && (
              <button
                type="button"
                data-testid="print-seating-plan-btn"
                disabled={seatingPreview.totalSeats === 0}
                onClick={handlePrintSeatingPlan}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Seating Plan ({seatingPreview.totalSeats})
              </button>
            )}
            {tab === 'sheets' && (
              <>
                <button
                  type="button"
                  data-testid="print-award-list-btn"
                  disabled={filteredStudents.length === 0}
                  onClick={handlePrintAwardList}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-40"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Blank Award List
                </button>
                <button
                  type="button"
                  data-testid="print-attendance-sheet-btn"
                  disabled={filteredStudents.length === 0}
                  onClick={handlePrintAttendanceSheet}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Attendance &amp; Signature Sheet
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
