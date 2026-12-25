import type { Exam, ResultRecord, Student, SyllabusUnit } from '../types/academy.ts';
import { gradeFromPct } from './academyLogic.ts';

export interface MeritLeaderboardRow {
  rank: number;
  studentId: string;
  studentName: string;
  rollNo: string;
  className: string;
  examLabel: string;
  examsCount: number;
  obtained: number;
  total: number;
  pct: number;
  grade: string;
  gpa: number;
  passed: boolean;
}

export interface SyllabusSummary {
  totalUnits: number;
  completedUnits: number;
  inProgressUnits: number;
  notStartedUnits: number;
  avgCompletionPct: number;
  byClass: {
    className: string;
    totalUnits: number;
    completedUnits: number;
    avgCompletionPct: number;
  }[];
}

/**
 * Standard 4.0 Academic GPA scale mapped from percentage score.
 */
export function gpaFromPct(pct: number): number {
  const clean = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
  if (clean >= 85) return 4.0;
  if (clean >= 80) return 3.7;
  if (clean >= 75) return 3.3;
  if (clean >= 70) return 3.0;
  if (clean >= 65) return 2.7;
  if (clean >= 60) return 2.3;
  if (clean >= 55) return 2.0;
  if (clean >= 50) return 1.7;
  if (clean >= 40) return 1.0;
  return 0.0;
}

/**
 * Computes tie-aware class/exam merit rank leaderboard with percentage, grade, and 4.0 GPA.
 */
export function computeClassMeritLeaderboard(
  students: Student[],
  results: ResultRecord[],
  exams: Exam[],
  options?: { className?: string; examId?: string }
): MeritLeaderboardRow[] {
  const classFilter = (options?.className || '').trim();
  const examFilter = (options?.examId || '').trim();

  const studentById = new Map<string, Student>();
  for (const s of students) studentById.set(s.id, s);

  const examById = new Map<string, Exam>();
  for (const e of exams) examById.set(e.id, e);

  const filteredResults = results.filter((r) => {
    const stu = studentById.get(r.studentId);
    if (!stu) return false;
    if (classFilter && stu.className !== classFilter) return false;
    if (examFilter && r.examId !== examFilter) return false;
    return true;
  });

  const grouped = new Map<
    string,
    {
      student: Student;
      obtained: number;
      total: number;
      examsCount: number;
      examNames: Set<string>;
      hasFail: boolean;
    }
  >();

  for (const r of filteredResults) {
    const stu = studentById.get(r.studentId);
    if (!stu) continue;
    const ex = examById.get(r.examId);
    const entry = grouped.get(stu.id) || {
      student: stu,
      obtained: 0,
      total: 0,
      examsCount: 0,
      examNames: new Set<string>(),
      hasFail: false,
    };
    const got = Number(r.marks || 0);
    const max = Number(r.totalMarks || 0);
    const pct = max > 0 ? (got / max) * 100 : 0;
    const g = (r.grade || gradeFromPct(pct)).toUpperCase();
    entry.obtained += got;
    entry.total += max;
    entry.examsCount += 1;
    if (ex?.name) entry.examNames.add(ex.name);
    if (g === 'F' || pct < 40) entry.hasFail = true;
    grouped.set(stu.id, entry);
  }

  const rawRows = Array.from(grouped.values()).map((entry) => {
    const pct = entry.total > 0 ? Number(((entry.obtained / entry.total) * 100).toFixed(1)) : 0;
    const grade = gradeFromPct(pct);
    const gpa = gpaFromPct(pct);
    const examList = Array.from(entry.examNames);
    return {
      studentId: entry.student.id,
      studentName: entry.student.name,
      rollNo: entry.student.rollNo || entry.student.id,
      className: entry.student.className,
      examLabel:
        examFilter && examById.get(examFilter)
          ? examById.get(examFilter)!.name
          : examList.length === 1
          ? examList[0]
          : `${entry.examsCount} Exams Combined`,
      examsCount: entry.examsCount,
      obtained: entry.obtained,
      total: entry.total,
      pct,
      grade,
      gpa,
      passed: !entry.hasFail && grade !== 'F' && pct >= 40,
    };
  });

  rawRows.sort((a, b) => {
    if (b.pct !== a.pct) return b.pct - a.pct;
    if (b.obtained !== a.obtained) return b.obtained - a.obtained;
    return a.studentName.localeCompare(b.studentName);
  });

  // Competition tie ranking (1, 1, 3)
  let currentRank = 0;
  let lastPct: number | null = null;
  return rawRows.map((row, idx) => {
    if (lastPct === null || row.pct < lastPct) {
      currentRank = idx + 1;
      lastPct = row.pct;
    }
    return {
      rank: currentRank,
      ...row,
    };
  });
}

export function computeSyllabusSummary(units: SyllabusUnit[], classFilter = ''): SyllabusSummary {
  const cleanClass = classFilter.trim();
  const filtered = cleanClass ? units.filter((u) => u.className === cleanClass) : units;

  const totalUnits = filtered.length;
  const completedUnits = filtered.filter((u) => u.status === 'Completed' || u.completedPct >= 100).length;
  const inProgressUnits = filtered.filter(
    (u) => u.status === 'In Progress' && u.completedPct > 0 && u.completedPct < 100
  ).length;
  const notStartedUnits = Math.max(0, totalUnits - completedUnits - inProgressUnits);
  const avgCompletionPct =
    totalUnits > 0
      ? Math.round(
          filtered.reduce((acc, u) => acc + Math.max(0, Math.min(100, Number(u.completedPct || 0))), 0) /
            totalUnits
        )
      : 0;

  const byClassMap = new Map<string, SyllabusUnit[]>();
  for (const u of filtered) {
    const arr = byClassMap.get(u.className) || [];
    arr.push(u);
    byClassMap.set(u.className, arr);
  }

  const byClass = Array.from(byClassMap.entries()).map(([className, list]) => ({
    className,
    totalUnits: list.length,
    completedUnits: list.filter((u) => u.status === 'Completed' || u.completedPct >= 100).length,
    avgCompletionPct: Math.round(
      list.reduce((acc, u) => acc + Math.max(0, Math.min(100, Number(u.completedPct || 0))), 0) /
        Math.max(1, list.length)
    ),
  }));

  return {
    totalUnits,
    completedUnits,
    inProgressUnits,
    notStartedUnits,
    avgCompletionPct,
    byClass,
  };
}
