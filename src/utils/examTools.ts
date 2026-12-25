import type { Exam, Student } from '../types/academy';
import { resolveStudentYearKey } from './academyLogic';

export interface ClassNumberLabelItem {
  id: string;
  className: string;
  labelNo: number;
  year: string;
  examTitle: string;
  roomLabel?: string;
}

export interface SeatingCell {
  seatNo: number;
  row: number;
  col: number;
  className: string;
  rollNo: string;
  studentName: string;
  isEmpty: boolean;
}

export interface RoomPlacardItem {
  className: string;
  roomLabel: string;
  examTitle: string;
  subjects: string;
  date: string;
  year: string;
  startNo: number;
  endNo: number;
  count: number;
}

export interface ExamAttendanceSheetRow {
  srNo: number;
  rollNo: string;
  studentId: string;
  name: string;
  guardian: string;
  className: string;
  year: string;
}

/**
 * Generates sequential 1..N exam desk/seat labels for every chosen class.
 * Works both from real student counts AND a custom minimum/fixed count per class,
 * so schools can print exam bench numbers even before every admission is finalized.
 */
export function buildClassNumberLabels(opts: {
  classes: string[];
  students?: Student[];
  countMode: 'per-class-students' | 'fixed';
  fixedCountPerClass?: number;
  extraBufferPerClass?: number;
  year?: string;
  examTitle?: string;
  roomPrefix?: string;
}): ClassNumberLabelItem[] {
  const cleanYear = String(opts.year || new Date().getFullYear()).trim();
  const examTitle = String(opts.examTitle || 'Examination').trim();
  const fixedCount = Math.max(1, Math.min(500, Math.floor(opts.fixedCountPerClass || 30)));
  const extraBuffer = Math.max(0, Math.min(50, Math.floor(opts.extraBufferPerClass || 0)));
  const studentCounts = new Map<string, number>();

  for (const s of opts.students || []) {
    const cls = (s.className || '').trim();
    if (!cls) continue;
    if (opts.year && resolveStudentYearKey(s) !== cleanYear) continue;
    studentCounts.set(cls, (studentCounts.get(cls) || 0) + 1);
  }

  const out: ClassNumberLabelItem[] = [];
  opts.classes.forEach((rawCls, clsIdx) => {
    const className = rawCls.trim();
    if (!className) return;
    const baseCount =
      opts.countMode === 'fixed'
        ? fixedCount
        : Math.max(studentCounts.get(className) || 0, 0);
    const totalForClass = baseCount + (baseCount > 0 || opts.countMode === 'fixed' ? extraBuffer : 0);
    if (totalForClass <= 0) return;
    const roomLabel = opts.roomPrefix ? `${opts.roomPrefix.trim()} ${clsIdx + 1}` : undefined;
    for (let n = 1; n <= totalForClass; n++) {
      out.push({
        id: `${className}::${cleanYear}::${n}`,
        className,
        labelNo: n,
        year: cleanYear,
        examTitle,
        ...(roomLabel ? { roomLabel } : {}),
      });
    }
  });
  return out;
}

/**
 * Arranges selected students into an exam seating grid (rows x cols).
 * When mixClasses is true, interleaves classes round-robin so adjacent desks
 * belong to different classes whenever possible.
 */
export function buildExamSeatingPlan(opts: {
  students: Student[];
  columns: number;
  mixClasses?: boolean;
}): { rows: SeatingCell[][]; totalSeats: number; classesUsed: string[] } {
  const cols = Math.max(2, Math.min(10, Math.floor(opts.columns || 4)));
  const byClass = new Map<string, Student[]>();
  for (const s of opts.students) {
    const key = (s.className || 'General').trim() || 'General';
    if (!byClass.has(key)) byClass.set(key, []);
    byClass.get(key)!.push(s);
  }
  const classNames = Array.from(byClass.keys()).sort((a, b) => a.localeCompare(b));
  for (const key of classNames) {
    byClass.get(key)!.sort((a, b) => {
      const ra = parseInt(String(a.rollNo || ''), 10);
      const rb = parseInt(String(b.rollNo || ''), 10);
      if (Number.isFinite(ra) && Number.isFinite(rb) && ra !== rb) return ra - rb;
      return (a.name || '').localeCompare(b.name || '');
    });
  }

  const ordered: Student[] = [];
  if (opts.mixClasses !== false && classNames.length > 1) {
    const queues = classNames.map((k) => [...byClass.get(k)!]);
    let remaining = true;
    while (remaining) {
      remaining = false;
      for (const q of queues) {
        if (q.length > 0) {
          ordered.push(q.shift()!);
          if (q.length > 0) remaining = true;
        }
      }
    }
  } else {
    for (const k of classNames) {
      ordered.push(...byClass.get(k)!);
    }
  }

  if (ordered.length === 0) {
    return { rows: [], totalSeats: 0, classesUsed: classNames };
  }

  const rowCount = Math.ceil(ordered.length / cols);
  const rows: SeatingCell[][] = [];
  let seatNo = 1;
  for (let r = 0; r < rowCount; r++) {
    const rowCells: SeatingCell[] = [];
    for (let c = 0; c < cols; c++) {
      const st = ordered[seatNo - 1];
      if (st) {
        rowCells.push({
          seatNo,
          row: r + 1,
          col: c + 1,
          className: st.className || 'General',
          rollNo: st.rollNo || st.id,
          studentName: st.name,
          isEmpty: false,
        });
      } else {
        rowCells.push({
          seatNo,
          row: r + 1,
          col: c + 1,
          className: '',
          rollNo: '',
          studentName: '',
          isEmpty: true,
        });
      }
      seatNo++;
    }
    rows.push(rowCells);
  }
  return { rows, totalSeats: ordered.length, classesUsed: classNames };
}

/**
 * Generates bold Exam Room / Hall Door Placards for each selected class.
 */
export function buildExamRoomPlacards(opts: {
  classes: string[];
  students: Student[];
  exams: Exam[];
  examTitle?: string;
  examDate?: string;
  year?: string;
  roomPrefix?: string;
  fallbackCount?: number;
}): RoomPlacardItem[] {
  const cleanYear = String(opts.year || new Date().getFullYear()).trim();
  const roomPrefix = String(opts.roomPrefix || 'Room').trim() || 'Room';
  return opts.classes
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((className, idx) => {
      const clsStudents = opts.students.filter(
        (s) =>
          (s.className || '').trim() === className &&
          (!opts.year || resolveStudentYearKey(s) === cleanYear)
      );
      const clsExam = opts.exams.find((e) => (e.className || '').trim() === className);
      const count = clsStudents.length > 0 ? clsStudents.length : Math.max(0, opts.fallbackCount || 0);
      return {
        className,
        roomLabel: `${roomPrefix} ${idx + 1}`,
        examTitle: opts.examTitle?.trim() || clsExam?.name || 'Annual Examination',
        subjects: clsExam?.subject || 'All Scheduled Subjects',
        date: opts.examDate?.trim() || clsExam?.date || '',
        year: cleanYear,
        startNo: count > 0 ? 1 : 0,
        endNo: count,
        count,
      };
    });
}

/**
 * Builds normalized attendance & blank award list rows starting at #1 per class & year.
 */
export function buildExamAttendanceRows(students: Student[], year?: string): ExamAttendanceSheetRow[] {
  const filtered = students
    .filter((s) => !year || resolveStudentYearKey(s) === year)
    .slice()
    .sort((a, b) => {
      const clsCmp = (a.className || '').localeCompare(b.className || '');
      if (clsCmp !== 0) return clsCmp;
      const ra = parseInt(String(a.rollNo || ''), 10);
      const rb = parseInt(String(b.rollNo || ''), 10);
      if (Number.isFinite(ra) && Number.isFinite(rb) && ra !== rb) return ra - rb;
      return (a.name || '').localeCompare(b.name || '');
    });

  const counters = new Map<string, number>();
  return filtered.map((s) => {
    const yr = resolveStudentYearKey(s);
    const key = `${(s.className || '').trim().toLowerCase()}::${yr}`;
    const srNo = (counters.get(key) || 0) + 1;
    counters.set(key, srNo);
    return {
      srNo,
      rollNo: s.rollNo || String(srNo),
      studentId: s.id,
      name: s.name,
      guardian: s.guardian || '—',
      className: s.className || '—',
      year: yr,
    };
  });
}
