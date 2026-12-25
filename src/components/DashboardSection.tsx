import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookMarked,
  Box,
  Briefcase,
  Calendar,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Crown,
  Eye,
  EyeOff,
  FileDown,
  FileSpreadsheet,
  Fingerprint,
  GraduationCap,
  MapPin,
  Megaphone,
  Percent,
  Printer,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import type { AcademyDB, InstitutionLevel, SectionId, UserAccount } from '../types/academy';
import {
  buildCSV,
  buildFeeSummaryMap,
  canAccessSection,
  canUser,
  computeBatchDayStats,
  formatDateLabel,
  formatMoney,
  getEducationLevelFeatures,
  getLowAttendanceStudents,
  getTeacherForClass,
  isSectionVisible,
  todayISO,
  visibleExamsForUser,
  visibleStudentsForUser,
} from '../utils/academyLogic';
import { evaluateStudentPromotionStatus, isPaidEditionActive } from '../utils/promotionEdition';
import { getRoleTheme } from '../utils/roleThemes';
import { SmartInput } from './SmartFields';

interface DashboardSectionProps {
  db: AcademyDB;
  user: UserAccount;
  institutionScope?: InstitutionLevel;
  onNavigate: (sec: SectionId) => void;
  onQuickAction: (action: 'add-student' | 'add-admission' | 'attendance' | 'add-fee') => void;
  onBackupJSON: () => void;
  onExportLiveExcel?: () => void;
  onPrintPage: () => void;
  onPrintTable?: (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => void;
  onOpenFeeCard: (studentId: string) => void;
  onOpenStudent360: (studentId: string) => void;
  onOpenAssistantPrompt?: (prompt: string) => void;
  onOpenPromotionCenter?: () => void;
  onOpenSidebarCustomizer?: () => void;
}

const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function addDaysISO(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + delta);
  return todayISO(dt);
}

function shiftMonthISO(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export const DashboardSection: React.FC<DashboardSectionProps> = ({
  db,
  user,
  institutionScope,
  onNavigate,
  onQuickAction,
  onBackupJSON,
  onExportLiveExcel,
  onPrintPage,
  onPrintTable,
  onOpenFeeCard,
  onOpenStudent360,
  onOpenAssistantPrompt,
  onOpenPromotionCenter,
  onOpenSidebarCustomizer,
}) => {
  const isTeacher = user.role === 'teacher';
  const showFees = canUser(user, 'fees');
  const today = todayISO();
  const currentMonth = today.slice(0, 7);
  const mtdLabel = `1 ${MON3[Number(today.slice(5, 7)) - 1]}–Today`;
  const academyName = db.securityConfig?.academyName || 'SmartCampus';
  const effectiveLevel = institutionScope || db.securityConfig?.institutionLevel || 'all';
  const levelFeatures = useMemo(() => getEducationLevelFeatures(effectiveLevel), [effectiveLevel]);
  const roleTheme = getRoleTheme(user.role);
  const paidUnlocked = isPaidEditionActive(db.editionConfig);
  const hiddenSections = db.securityConfig?.hiddenSections || [];

  const [hideTotals, setHideTotals] = useState(false);
  const [revealedCards, setRevealedCards] = useState<Record<string, boolean>>({});
  const [chartTab, setChartTab] = useState<'fee' | 'pend' | 'exam'>(isTeacher ? 'exam' : 'fee');
  const [rangeMode, setRangeMode] = useState<'today' | 'mtd' | '30' | '90' | '180' | '365' | 'month' | 'custom'>('365');
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [customFrom, setCustomFrom] = useState(`${currentMonth}-01`);
  const [customTo, setCustomTo] = useState(today);
  const [selectedDate, setSelectedDate] = useState(today);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const toggleCardReveal = (key: string) => {
    setRevealedCards((prev) => ({ ...prev, [key]: !prev[key] }));
  };
  const isCardMasked = (key: string) => hideTotals && !revealedCards[key];

  const visStudents = useMemo(() => visibleStudentsForUser(db, user), [db, user]);
  const visIds = useMemo(() => new Set(visStudents.map((s) => s.id)), [visStudents]);
  const visExams = useMemo(() => visibleExamsForUser(db, user), [db, user]);
  const visResults = useMemo(() => db.results.filter((r) => visIds.has(r.studentId)), [db.results, visIds]);
  const visAttendance = useMemo(() => db.attendance.filter((a) => visIds.has(a.studentId)), [db.attendance, visIds]);

  const attToday = visAttendance.filter((a) => a.date === today);
  const presentToday = attToday.filter((a) => a.status === 'Present').length;
  const absentToday = attToday.filter((a) => a.status === 'Absent').length;
  const leaveToday = attToday.filter((a) => a.status === 'Leave').length;
  const markedToday = presentToday + absentToday + leaveToday;
  const attRate = markedToday ? Math.round((presentToday / markedToday) * 100) : 0;

  const feeSummaryMap = useMemo(
    () => (showFees ? buildFeeSummaryMap(db) : new Map<string, { total: number; paid: number; due: number }>()),
    [db, showFees]
  );

  const totalCollected = useMemo(
    () =>
      showFees
        ? db.fees.filter((f) => f.status !== 'Pending').reduce((n, f) => n + Number(f.amount || 0), 0)
        : 0,
    [db.fees, showFees]
  );
  const totalPending = useMemo(() => {
    if (!showFees) return 0;
    let sum = 0;
    for (const s of db.students) {
      sum += feeSummaryMap.get(s.id)?.due || 0;
    }
    return sum;
  }, [db.students, feeSummaryMap, showFees]);
  const feeTotalDenom = totalCollected + totalPending;
  const collectionRatio = feeTotalDenom > 0 ? Math.round((totalCollected / feeTotalDenom) * 100) : 0;

  // Build days list for chart & Day-by-Day Details Table
  const chartDays = useMemo(() => {
    if (rangeMode === 'today') return [today];
    if (rangeMode === 'mtd') {
      const startDay = 1;
      const endDay = Number(today.slice(8)) || 1;
      const arr: string[] = [];
      for (let d = startDay; d <= endDay; d++) {
        arr.push(`${currentMonth}-${String(d).padStart(2, '0')}`);
      }
      return arr;
    }
    if (rangeMode === 'month') {
      const [yy, mm] = selectedMonth.split('-').map(Number);
      const last = new Date(yy, mm, 0).getDate();
      const arr: string[] = [];
      for (let d = 1; d <= last; d++) {
        arr.push(`${yy}-${String(mm).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
      }
      return arr;
    }
    if (rangeMode === 'custom') {
      const a = customFrom <= customTo ? customFrom : customTo;
      const b = customFrom <= customTo ? customTo : customFrom;
      const arr: string[] = [];
      let cur = a;
      let guard = 0;
      while (cur <= b && guard < 370) {
        arr.push(cur);
        cur = addDaysISO(cur, 1);
        guard++;
      }
      return arr.length ? arr : [today];
    }
    const n = Number(rangeMode) || 365;
    const arr: string[] = [];
    for (let i = n - 1; i >= 0; i--) {
      const dt = new Date();
      dt.setDate(dt.getDate() - i);
      arr.push(todayISO(dt));
    }
    return arr;
  }, [rangeMode, selectedMonth, customFrom, customTo, currentMonth, today]);

  const monthlyTargets = useMemo(() => {
    const out: { ym: string; label: string; endDate: string }[] = [];
    for (let k = 11; k >= 0; k--) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - k);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      out.push({
        ym,
        label: `${MON3[d.getMonth()]} ${d.getFullYear()}`,
        endDate: `${ym}-${String(lastDay).padStart(2, '0')}`,
      });
    }
    return out;
  }, []);

  const prevSelectedDate = useMemo(() => addDaysISO(selectedDate, -1), [selectedDate]);

  // Single-pass batch computation for ALL chart dates + selectedDate + prevSelectedDate + 12 month-ends
  const batchDayStats = useMemo(() => {
    const allDates = [
      ...chartDays,
      selectedDate,
      prevSelectedDate,
      ...monthlyTargets.map((m) => m.endDate),
    ];
    return computeBatchDayStats(db, user, allDates);
  }, [db, user, chartDays, selectedDate, prevSelectedDate, monthlyTargets]);

  const chartPoints = useMemo(() => {
    const activeTab = isTeacher ? 'exam' : chartTab;
    return chartDays.map((d) => {
      const st = batchDayStats[d];
      const value =
        activeTab === 'fee' ? st.collected : activeTab === 'pend' ? st.pending : st.avgScore;
      return { date: d, value, stats: st };
    });
  }, [chartDays, chartTab, isTeacher, batchDayStats]);

  const daySnapshot = batchDayStats[selectedDate];
  const prevDaySnapshot = batchDayStats[prevSelectedDate];

  // Day-by-day rows (most recent first or chronological when <= 62 days, capped to last 62 days for 1Y readability unless custom/month)
  const dayDetailRows = useMemo(() => {
    const slice = chartPoints.length > 62 ? chartPoints.slice(-62) : chartPoints;
    return [...slice].reverse();
  }, [chartPoints]);

  const dayTotals = useMemo(() => {
    const totalCol = chartPoints.reduce((n, p) => n + p.stats.collected, 0);
    const totalPay = chartPoints.reduce((n, p) => n + p.stats.payments.length, 0);
    const scored = chartPoints.filter((p) => p.stats.avgScore !== null);
    const avgScore = scored.length
      ? Number((scored.reduce((n, p) => n + (p.stats.avgScore || 0), 0) / scored.length).toFixed(1))
      : null;
    return { totalCol, totalPay, avgScore };
  }, [chartPoints]);

  // Month-by-month summary (last 12 months) using indexed buckets
  const monthlyRows = useMemo(() => {
    const feeByMonth = new Map<string, number>();
    if (showFees) {
      for (const f of db.fees) {
        if (f.status === 'Pending') continue;
        const ym = String(f.date || '').slice(0, 7);
        feeByMonth.set(ym, (feeByMonth.get(ym) || 0) + Number(f.amount || 0));
      }
    }
    const examDateById = new Map(db.exams.map((e) => [e.id, e.date]));
    const resByMonth = new Map<string, { count: number; marks: number; total: number }>();
    for (const r of visResults) {
      const ym = String(r.date || examDateById.get(r.examId) || '').slice(0, 7);
      const cur = resByMonth.get(ym) || { count: 0, marks: 0, total: 0 };
      cur.count += 1;
      cur.marks += Number(r.marks || 0);
      cur.total += Number(r.totalMarks || 0);
      resByMonth.set(ym, cur);
    }

    return monthlyTargets.map(({ ym, label, endDate }) => {
      const col = feeByMonth.get(ym) || 0;
      const pend = showFees ? batchDayStats[endDate]?.pending || 0 : 0;
      const mStat = resByMonth.get(ym);
      return {
        ym,
        label,
        collected: col,
        pending: pend,
        results: mStat?.count || 0,
        avg: mStat && mStat.total > 0 ? `${((mStat.marks / mStat.total) * 100).toFixed(1)}%` : '—',
      };
    });
  }, [db.fees, db.exams, showFees, visResults, monthlyTargets, batchDayStats]);

  // Chart SVG dimensions
  const W = 920;
  const H = 240;
  const L = 58;
  const R = 16;
  const T = 16;
  const B = 32;
  const iw = W - L - R;
  const ih = H - T - B;
  const activeTab = isTeacher ? 'exam' : chartTab;
  const rawMax = Math.max(1, ...chartPoints.map((p) => p.value || 0));
  const niceMax =
    activeTab === 'exam'
      ? 100
      : Math.ceil(rawMax / Math.pow(10, Math.floor(Math.log10(rawMax)))) *
        Math.pow(10, Math.floor(Math.log10(rawMax)));
  const getX = (i: number) => L + iw * (chartPoints.length === 1 ? 0.5 : i / (chartPoints.length - 1));
  const getY = (v: number) => T + ih - (ih * v) / niceMax;
  const barColor = activeTab === 'fee' ? '#10b981' : activeTab === 'pend' ? '#d97706' : '#2563eb';

  const recentStudents = useMemo(() => [...visStudents].slice(-5).reverse(), [visStudents]);
  const lowAttendanceList = useMemo(
    () => getLowAttendanceStudents(db, 75, 2).filter((item) => visIds.has(item.student.id)),
    [db, visIds]
  );
  const classRollupRows = useMemo(() => {
    const classNames = Array.from(
      new Set([
        ...db.classes.filter((c) => !isTeacher || (user.classes || []).includes(c)),
        ...visStudents.map((s) => s.className).filter(Boolean),
      ])
    );
    return classNames
      .map((cls) => {
        const clsStudents = visStudents.filter((s) => s.className === cls);
        const clsIds = new Set(clsStudents.map((s) => s.id));
        const boys = clsStudents.filter((s) => s.gender === 'Male').length;
        const girls = clsStudents.filter((s) => s.gender === 'Female').length;
        const clsAtt = visAttendance.filter((a) => clsIds.has(a.studentId));
        const clsPresent = clsAtt.filter((a) => a.status === 'Present').length;
        const attPct = clsAtt.length > 0 ? Math.round((clsPresent / clsAtt.length) * 100) : null;
        const clsRes = visResults.filter((r) => clsIds.has(r.studentId));
        const gotMarks = clsRes.reduce((n, r) => n + Number(r.marks || 0), 0);
        const maxMarks = clsRes.reduce((n, r) => n + Number(r.totalMarks || 0), 0);
        const examAvgPct = maxMarks > 0 ? Number(((gotMarks / maxMarks) * 100).toFixed(1)) : null;
        const dueSum = showFees
          ? clsStudents.reduce((n, s) => n + (feeSummaryMap.get(s.id)?.due || 0), 0)
          : 0;
        const paidSum = showFees
          ? clsStudents.reduce((n, s) => n + (feeSummaryMap.get(s.id)?.paid || 0), 0)
          : 0;
        return {
          className: cls,
          totalStudents: clsStudents.length,
          boys,
          girls,
          attPct,
          examAvgPct,
          paidSum,
          dueSum,
        };
      })
      .filter((row) => row.totalStudents > 0 || db.classes.includes(row.className))
      .sort((a, b) => b.totalStudents - a.totalStudents);
  }, [db.classes, feeSummaryMap, isTeacher, showFees, user.classes, visAttendance, visResults, visStudents]);

  const feeDeltaPct =
    prevDaySnapshot.collected > 0
      ? Math.round(((daySnapshot.collected - prevDaySnapshot.collected) / prevDaySnapshot.collected) * 100)
      : null;

  const examStanding = useMemo(() => {
    if (visResults.length === 0) return { passPct: 0, passed: 0, failed: 0, avgScore: 0 };
    let passed = 0;
    let failed = 0;
    let gotSum = 0;
    let maxSum = 0;
    for (const r of visResults) {
      const total = Math.max(1, Number(r.totalMarks || 100));
      const pct = (Number(r.marks || 0) / total) * 100;
      gotSum += Number(r.marks || 0);
      maxSum += total;
      if (pct >= 40) passed += 1;
      else failed += 1;
    }
    return {
      passPct: Math.round((passed / visResults.length) * 100),
      passed,
      failed,
      avgScore: maxSum > 0 ? Math.round((gotSum / maxSum) * 100) : 0,
    };
  }, [visResults]);

  const promoSummary = useMemo(() => {
    const active = visStudents.filter((s) => s.status === 'Active' && !/graduated|alumni/i.test(s.className || ''));
    let dueCount = 0;
    let readyCount = 0;
    let heldCount = 0;
    for (const s of active) {
      const ev = evaluateStudentPromotionStatus(db, s);
      if (ev.dueForAnnualPromotion) dueCount += 1;
      if (ev.recommendedAction === 'promote') readyCount += 1;
      else heldCount += 1;
    }
    return { total: active.length, dueCount, readyCount, heldCount };
  }, [db, visStudents]);

  const activeHomeworkCount = (db.homeworkAssignments || []).filter((h) => h.status === 'Active').length;
  const activeBookTitles = (db.libraryBooks || []).length;
  const upcomingEventsCount = (db.academicEvents || []).length;

  return (
    <div className="space-y-6 bfa-view-enter">
      {/* Role-Personalized Atmospheric Hero Banner */}
      <div
        style={{ background: roleTheme.bannerGradient }}
        className="flex flex-col gap-4 rounded-2xl p-6 text-white shadow-lg sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <div className="text-xs font-semibold text-white/80 tracking-wide">
            {academyName} · {roleTheme.atmosphereTitle}
          </div>
          <h1 className="mt-0.5 text-xl sm:text-2xl font-bold tracking-tight text-white">
            Welcome back, {user.name}
          </h1>
          <p className="mt-1 text-xs text-white/85">
            {isTeacher
              ? `Assigned classes: ${(user.classes || []).join(', ') || 'None'} · ${roleTheme.welcomeSubtitle}`
              : roleTheme.welcomeSubtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isSectionVisible(user, 'campus3d', hiddenSections, db.editionConfig) && (
            <button
              type="button"
              onClick={() => onNavigate('campus3d')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25 whitespace-nowrap"
            >
              <Box className="h-3.5 w-3.5" />
              3D Campus
            </button>
          )}
          {isSectionVisible(user, 'campusMap', hiddenSections, db.editionConfig) && (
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
              <Sparkles className="h-3.5 w-3.5" />
              Academy Assistant
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setHideTotals((v) => !v);
              setRevealedCards({});
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 whitespace-nowrap"
          >
            {hideTotals ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {hideTotals ? 'Show Totals' : 'Mask Totals'}
          </button>
          {canUser(user, 'backup') && (
            <button
              type="button"
              onClick={onBackupJSON}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              Backup
            </button>
          )}
          <button
            type="button"
            onClick={onPrintPage}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-sm hover:bg-slate-100 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
        </div>
      </div>

      {/* 4 Primary KPI Cards (individual click-to-reveal when Mask Totals is active) */}
      <div className="bfa-stagger-1 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => (hideTotals ? toggleCardReveal('students') : onNavigate('students'))}
          className="bfa-card-lift rounded-xl border border-slate-200/90 bg-white p-5 text-left shadow-sm hover:border-blue-300"
        >
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-500">Authorized Students</div>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 font-mono-num text-3xl font-bold text-slate-900">
            {isCardMasked('students') ? '•••' : visStudents.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isCardMasked('students')
              ? 'Click card to reveal'
              : isTeacher
              ? `${(user.classes || []).length} assigned classes`
              : `${db.classes.length} active classes`}
          </div>
        </button>

        {showFees ? (
          <button
            type="button"
            onClick={() => (hideTotals ? toggleCardReveal('fees') : onNavigate('fees'))}
            className="bfa-card-lift rounded-xl border border-slate-200/90 bg-white p-5 text-left shadow-sm hover:border-emerald-300"
          >
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-500">Total Fees Collected</div>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                <CreditCard className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="font-mono-num text-2xl font-bold text-emerald-700">
                {isCardMasked('fees') ? 'Rs. •••' : formatMoney(totalCollected)}
              </span>
              <span className="font-mono-num text-xs font-semibold text-emerald-700">
                {isCardMasked('fees') ? '••%' : `${collectionRatio}%`}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500"
                style={{ width: `${isCardMasked('fees') ? 0 : collectionRatio}%` }}
              />
            </div>
            <div className="mt-1.5 font-mono-num text-xs text-amber-700">
              {isCardMasked('fees') ? 'Click card to reveal' : `Pending: ${formatMoney(totalPending)}`}
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => (hideTotals ? toggleCardReveal('exams') : onNavigate('exams'))}
            className="bfa-card-lift rounded-xl border border-slate-200/90 bg-white p-5 text-left shadow-sm hover:border-indigo-300"
          >
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-500">Assigned Exams</div>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                <GraduationCap className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2 font-mono-num text-3xl font-bold text-slate-900">
              {isCardMasked('exams') ? '•••' : visExams.length}
            </div>
            <div className="mt-1 text-xs text-slate-500">{visResults.length} results recorded</div>
          </button>
        )}

        <button
          type="button"
          onClick={() => (hideTotals ? toggleCardReveal('results') : onNavigate('results'))}
          className="bfa-card-lift rounded-xl border border-slate-200/90 bg-white p-5 text-left shadow-sm hover:border-indigo-300"
        >
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-500">{levelFeatures.dashboardExamsCardLabel}</div>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <GraduationCap className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 font-mono-num text-3xl font-bold text-slate-900">
            {isCardMasked('results') ? '•••' : visExams.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isCardMasked('results') ? 'Click card to reveal' : `${visResults.length} result entries`}
          </div>
        </button>

        <button
          type="button"
          onClick={() => (hideTotals ? toggleCardReveal('att') : onNavigate('attendance'))}
          className="bfa-card-lift rounded-xl border border-slate-200/90 bg-white p-5 text-left shadow-sm hover:border-blue-300"
        >
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-500">Attendance Today</div>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
              <CheckSquare className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 font-mono-num text-3xl font-bold text-slate-900">
            {isCardMasked('att') ? '••%' : `${attRate}%`}
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-600 to-indigo-500"
              style={{ width: `${isCardMasked('att') ? 0 : attRate}%` }}
            />
          </div>
          <div className="mt-1.5 font-mono-num text-xs text-slate-500">
            {presentToday} Present · {absentToday} Absent · {leaveToday} Leave
          </div>
        </button>
      </div>

      {/* Interactive Campus Performance Gauges & Promotion / Edition Readiness */}
      <div
        data-testid="campus-analytics-strip"
        className="bfa-stagger-2 grid grid-cols-1 gap-4 lg:grid-cols-2"
      >
        {/* SVG Ring Gauges: Attendance, Exam Pass Rate, Fee Recovery */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Campus Standing Indicators</h2>
              <p className="text-xs text-slate-500">Live attendance, exam pass ratio, and fee collection progress</p>
            </div>
            <span className="font-mono-num text-xs font-semibold text-slate-500">
              {visResults.length} results
            </span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {[
              {
                label: 'Attendance',
                pct: attRate,
                sub: `${presentToday}/${markedToday || visStudents.length}`,
                stroke: '#2563eb',
              },
              {
                label: 'Exam Pass',
                pct: examStanding.passPct,
                sub: `${examStanding.passed} Pass · ${examStanding.failed} Fail`,
                stroke: '#10b981',
              },
              {
                label: showFees ? 'Fee Recovery' : 'Avg Score',
                pct: showFees ? collectionRatio : examStanding.avgScore,
                sub: showFees ? `${collectionRatio}% collected` : `${examStanding.avgScore}% mean`,
                stroke: '#6366f1',
              },
            ].map((ring) => {
              const r = 24;
              const circ = 2 * Math.PI * r;
              const clamped = Math.max(0, Math.min(100, ring.pct));
              const dash = (clamped / 100) * circ;
              return (
                <div
                  key={ring.label}
                  className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-center"
                >
                  <svg viewBox="0 0 64 64" className="h-16 w-16" aria-label={`${ring.label} ${clamped}%`}>
                    <circle cx="32" cy="32" r={r} fill="none" stroke="#e2e8f0" strokeWidth="6" />
                    <circle
                      cx="32"
                      cy="32"
                      r={r}
                      fill="none"
                      stroke={ring.stroke}
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={`${dash} ${circ}`}
                      transform="rotate(-90 32 32)"
                      className="bfa-ring-progress"
                    />
                    <text
                      x="32"
                      y="36"
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="700"
                      fill="currentColor"
                      className="font-mono-num text-slate-900"
                    >
                      {isCardMasked('att') ? '••' : `${clamped}%`}
                    </text>
                  </svg>
                  <div className="mt-1.5 text-xs font-bold text-slate-900">{ring.label}</div>
                  <div className="font-mono-num text-[11px] text-slate-500">{ring.sub}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Annual Promotion Readiness + Free/Paid Suite Summary */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Annual Rollover &amp; Campus Modules</h2>
              <p className="text-xs text-slate-500">
                1-year auto class promotion, LMS &amp; library, and active edition controls
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                paidUnlocked
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {paidUnlocked ? <Crown className="h-3 w-3" /> : null}
              {paidUnlocked ? 'Paid / API Pro Active' : '$0 Free Forever'}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium text-slate-500">1-Year Due</div>
              <div className="mt-1 font-mono-num text-lg font-bold text-blue-700">{promoSummary.dueCount}</div>
              <div className="text-[11px] text-slate-500">{promoSummary.readyCount} pass-ready</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium text-slate-500">Exam Holds</div>
              <div className="mt-1 font-mono-num text-lg font-bold text-amber-700">{promoSummary.heldCount}</div>
              <div className="text-[11px] text-slate-500">Fail / review hold</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium text-slate-500">LMS &amp; Library</div>
              <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                {activeHomeworkCount + activeBookTitles}
              </div>
              <div className="text-[11px] text-slate-500">{upcomingEventsCount} events</div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {canUser(user, 'editStudents') && onOpenPromotionCenter && (
              <button
                type="button"
                data-testid="dashboard-promotion-btn"
                onClick={onOpenPromotionCenter}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Award className="h-3.5 w-3.5" /> Annual Promotion
              </button>
            )}
            {isSectionVisible(user, 'academicsHub', hiddenSections, db.editionConfig) && (
              <button
                type="button"
                onClick={() => onNavigate('academicsHub')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <BookMarked className="h-3.5 w-3.5 text-blue-600" /> LMS &amp; Certs
              </button>
            )}
            {(user.role === 'director' || user.role === 'admin') && onOpenSidebarCustomizer && (
              <button
                type="button"
                onClick={onOpenSidebarCustomizer}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" /> Tables &amp; Plan
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Interactive 3D Virtual Campus Tour Showcase */}
      {isSectionVisible(user, 'campus3d', hiddenSections, db.editionConfig) && (
        <div
          data-testid="dashboard-3d-showcase"
          className="bfa-stagger-2 relative overflow-hidden rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-950 p-5 text-white shadow-lg"
        >
          <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-blue-300">
                <Box className="h-3.5 w-3.5" />
                <span>Interactive Three.js Spatial Twin · $0 Free</span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                Explore {academyName} in Real-Time 3D
              </h2>
              <p className="text-xs leading-relaxed text-slate-200 max-w-2xl">
                Walk through the Heritage Clock Tower, Digital Library Rotunda, Science &amp; Exam Wing, Cosmic Rocket Lab, and STEM Globe Pavilion with Daylight, Sunset, and Night lighting—and click any building to inspect live student, exam, fee, and staff telemetry.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="launch-3d-campus-btn"
                  onClick={() => onNavigate('campus3d')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-500 px-4 py-2 text-xs font-bold text-white shadow-md hover:bg-blue-400 transition-colors"
                >
                  <Box className="h-3.5 w-3.5" /> Launch 3D Campus Tour
                </button>
                <span className="font-mono-num text-[11px] text-slate-300">
                  3 Worlds · Daylight / Sunset / Night · Orbit &amp; Inspect
                </span>
              </div>
            </div>

            {/* Isometric CSS 3D Architectural Preview Tile */}
            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <button
                type="button"
                onClick={() => onNavigate('campus3d')}
                aria-label="Open 3D Campus Explorer"
                className="bfa-iso-stage group relative flex h-40 w-full max-w-sm items-center justify-center rounded-xl border border-white/15 bg-slate-900/75 p-4 pt-7 text-left hover:border-blue-400/60"
              >
                <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between text-[10px] font-semibold text-blue-200">
                  <span>Click to enter 3D Explorer</span>
                  <span className="font-mono-num text-emerald-300">Main · Rocket · Globe</span>
                </div>
                <div className="bfa-iso-campus relative flex items-end justify-center gap-2.5">
                  <div className="h-14 w-10 rounded-t-md border border-blue-300/40 bg-gradient-to-b from-blue-400/35 to-blue-800/75 shadow-md" />
                  <div className="relative h-24 w-16 rounded-t-md border border-amber-300/60 bg-gradient-to-b from-slate-100/90 to-slate-300/80 shadow-xl">
                    <div className="mx-auto mt-1.5 h-3.5 w-3.5 rounded-full border-2 border-amber-500 bg-blue-900" />
                    <div className="mx-2 mt-2 grid grid-cols-3 gap-1">
                      <span className="h-2 rounded-xs bg-blue-700/80" />
                      <span className="h-2 rounded-xs bg-amber-300/90" />
                      <span className="h-2 rounded-xs bg-blue-700/80" />
                      <span className="h-2 rounded-xs bg-blue-700/80" />
                      <span className="h-2 rounded-xs bg-blue-700/80" />
                      <span className="h-2 rounded-xs bg-amber-300/90" />
                    </div>
                    <div className="mx-auto mt-2.5 h-4 w-4 rounded-t-sm bg-blue-900/90" />
                  </div>
                  <div className="h-16 w-12 rounded-t-md border border-emerald-300/45 bg-gradient-to-b from-emerald-400/35 to-emerald-800/75 shadow-md" />
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Actions & Daily Attendance Summary — TOP SECTION RIGHT ABOVE Year & Date at a Glance */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" data-testid="dashboard-quick-actions">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Quick Actions</h2>
            <span className="text-[11px] font-medium text-slate-500">One-click workspace shortcuts</span>
          </div>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {canUser(user, 'editStudents') && (
              <button
                type="button"
                onClick={() => onQuickAction('add-student')}
                className="bfa-card-lift rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-blue-300 hover:bg-blue-50/60"
              >
                <div className="text-xs font-bold text-slate-900">Add Student</div>
                <div className="mt-0.5 text-[11px] text-slate-500">Unique roll + photo</div>
              </button>
            )}
            {canUser(user, 'admissions') && (
              <button
                type="button"
                onClick={() => onQuickAction('add-admission')}
                className="bfa-card-lift rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-blue-300 hover:bg-blue-50/60"
              >
                <div className="text-xs font-bold text-slate-900">New Admission</div>
                <div className="mt-0.5 text-[11px] text-slate-500">Select grade first</div>
              </button>
            )}
            {canUser(user, 'markAttendance') && (
              <button
                type="button"
                onClick={() => onQuickAction('attendance')}
                className="bfa-card-lift rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-blue-300 hover:bg-blue-50/60"
              >
                <div className="text-xs font-bold text-slate-900">Mark Attendance</div>
                <div className="mt-0.5 text-[11px] text-slate-500">Daily roll call</div>
              </button>
            )}
            {showFees && (
              <button
                type="button"
                onClick={() => onQuickAction('add-fee')}
                className="bfa-card-lift rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-blue-300 hover:bg-blue-50/60"
              >
                <div className="text-xs font-bold text-slate-900">Record Fee</div>
                <div className="mt-0.5 text-[11px] text-slate-500">Issue receipt</div>
              </button>
            )}
            {canAccessSection(user, 'staff') && (
              <button
                type="button"
                onClick={() => onNavigate('staff')}
                className="bfa-card-lift rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-blue-300 hover:bg-blue-50/60"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Briefcase className="h-3.5 w-3.5 text-blue-600" />
                  Staff &amp; Att.
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">{(db.staff || []).length} staff members</div>
              </button>
            )}
            {canAccessSection(user, 'timetable') && (
              <button
                type="button"
                onClick={() => onNavigate('timetable')}
                className="bfa-card-lift rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-blue-300 hover:bg-blue-50/60"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <CalendarDays className="h-3.5 w-3.5 text-indigo-600" />
                  Timetable
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">{(db.timetable || []).length} slots scheduled</div>
              </button>
            )}
            {canAccessSection(user, 'notices') && (
              <button
                type="button"
                onClick={() => onNavigate('notices')}
                className="bfa-card-lift rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-amber-300 hover:bg-amber-50/60"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Megaphone className="h-3.5 w-3.5 text-amber-600" />
                  Notice Board
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">{(db.notices || []).length} circular(s)</div>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('biometric')}
              className="bfa-card-lift rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 text-left hover:border-indigo-400 hover:bg-indigo-50"
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                <Fingerprint className="h-3.5 w-3.5 text-indigo-600" />
                Biometric Scan
              </div>
              <div className="mt-0.5 text-[11px] text-indigo-700/80">Director, staff &amp; students</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('payroll')}
              className="bfa-card-lift rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-left hover:border-emerald-400 hover:bg-emerald-50"
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                <Percent className="h-3.5 w-3.5 text-emerald-600" />
                Salary &amp; % Table
              </div>
              <div className="mt-0.5 text-[11px] text-emerald-700/80">Increment &amp; random %</div>
            </button>
            {isSectionVisible(user, 'academicsHub', hiddenSections, db.editionConfig) && (
              <button
                type="button"
                onClick={() => onNavigate('academicsHub')}
                className="bfa-card-lift rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-left hover:border-blue-400 hover:bg-blue-50"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-blue-950">
                  <BookMarked className="h-3.5 w-3.5 text-blue-600" />
                  LMS, Library &amp; Certs
                </div>
                <div className="mt-0.5 text-[11px] text-blue-700/80">Free academic suite</div>
              </button>
            )}
            {canUser(user, 'backup') && onExportLiveExcel && (
              <button
                type="button"
                onClick={onExportLiveExcel}
                className="bfa-card-lift col-span-2 sm:col-span-3 flex items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50/75 px-3.5 py-2.5 text-left hover:border-teal-400 hover:bg-teal-50"
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-600/10 text-teal-700">
                    <FileSpreadsheet className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-xs font-bold text-teal-950">Live Excel Export (.xlsx)</div>
                    <div className="text-[11px] text-teal-700/85">All tables in multi-sheet workbook · auto-synced</div>
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-800">
                  Export Now
                </span>
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">Daily Attendance &amp; Records</h2>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium text-slate-500">Present Today</div>
              <div className="mt-1 font-mono-num text-xl font-bold text-emerald-700">{presentToday}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium text-slate-500">Absent Today</div>
              <div className="mt-1 font-mono-num text-xl font-bold text-red-600">{absentToday}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium text-slate-500">On Leave Today</div>
              <div className="mt-1 font-mono-num text-xl font-bold text-amber-600">{leaveToday}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium text-slate-500">Exam Results</div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">{visResults.length}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Year & Date at a Glance */}
      <div className="rounded-xl border border-slate-200 bg-white p-5" data-testid="year-at-a-glance">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Year &amp; Date at a Glance</h2>
            <p className="text-xs text-slate-500">
              Inspect Today, Month-to-Date, full Month with arrows, or any Custom Date Range below.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Metric Tabs */}
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {showFees && (
                <>
                  <button
                    type="button"
                    onClick={() => setChartTab('fee')}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'fee' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Fee Collected
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartTab('pend')}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'pend' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Pending Fee
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setChartTab('exam')}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'exam' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Exam Results
              </button>
            </div>

            {/* Range Buttons */}
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: 'mtd', label: mtdLabel },
                  { id: '30', label: '30D' },
                  { id: '90', label: '3M' },
                  { id: '180', label: '6M' },
                  { id: '365', label: '1Y' },
                  { id: 'custom', label: 'Custom Range' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setRangeMode(r.id);
                    if (r.id === 'today' || r.id === 'mtd') {
                      setSelectedDate(today);
                      setSelectedMonth(currentMonth);
                    }
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    rangeMode === r.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {/* Month Stepper + Month & Exact Date Picker */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => {
                  const prev = shiftMonthISO(selectedMonth, -1);
                  setSelectedMonth(prev);
                  setRangeMode('month');
                  setSelectedDate(`${prev}-01`);
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <SmartInput
                type="month"
                aria-label="Inspect full month"
                value={selectedMonth}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setSelectedMonth(e.target.value);
                  setRangeMode('month');
                  setSelectedDate(`${e.target.value}-01`);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
              />
              <button
                type="button"
                aria-label="Next month"
                onClick={() => {
                  const nxt = shiftMonthISO(selectedMonth, 1);
                  setSelectedMonth(nxt);
                  setRangeMode('month');
                  setSelectedDate(`${nxt}-01`);
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <SmartInput
                type="date"
                aria-label="Inspect exact date"
                value={selectedDate}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setSelectedDate(e.target.value);
                  setSelectedMonth(e.target.value.slice(0, 7));
                  setRangeMode('month');
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
              />
            </div>

            {rangeMode === 'custom' && (
              <div className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2 py-1 text-xs">
                <span className="font-semibold text-blue-800">From</span>
                <SmartInput
                  type="date"
                  aria-label="Custom range start date"
                  value={customFrom}
                  onChange={(e) => e.target.value && setCustomFrom(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs"
                />
                <span className="font-semibold text-blue-800">to</span>
                <SmartInput
                  type="date"
                  aria-label="Custom range end date"
                  value={customTo}
                  onChange={(e) => e.target.value && setCustomTo(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs"
                />
              </div>
            )}
          </div>
        </div>

        {/* SVG Chart */}
        <div className="relative mt-4 w-full overflow-x-auto">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[600px] h-auto select-none">
            {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
              const v = niceMax * frac;
              const y = getY(v);
              return (
                <g key={idx}>
                  <line x1={L} x2={W - R} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="4 4" />
                  <text x={L - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
                    {activeTab === 'exam' ? `${Math.round(v)}%` : v >= 1000 ? `${(v / 1000).toFixed(0)}k` : Math.round(v)}
                  </text>
                </g>
              );
            })}

            {chartPoints.map((pt, i) => {
              const dd = Number(pt.date.slice(8));
              const mm = Number(pt.date.slice(5, 7));
              const showLbl =
                chartPoints.length === 1 ||
                (rangeMode === 'month' || rangeMode === 'mtd' || rangeMode === 'custom'
                  ? chartPoints.length <= 15 || dd === 1 || dd % 5 === 0 || pt.date === selectedDate
                  : chartPoints.length <= 31
                  ? i % 5 === 0
                  : chartPoints.length <= 100
                  ? dd === 1 || dd === 15
                  : dd === 1);
              const bw = chartPoints.length === 1 ? 56 : Math.max(3, Math.min(22, (iw / chartPoints.length) * 0.7));
              const isSelected = pt.date === selectedDate;
              const val = pt.value || 0;
              const barH = val > 0 ? Math.max(4, (ih * val) / niceMax) : isSelected ? 3 : 0;

              return (
                <g key={pt.date}>
                  {showLbl && (
                    <text
                      x={getX(i)}
                      y={H - 10}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight={isSelected ? 700 : 400}
                      fill={isSelected ? '#1d4ed8' : '#64748b'}
                    >
                      {rangeMode === 'month' || rangeMode === 'mtd' || chartPoints.length <= 100
                        ? `${dd} ${MON3[mm - 1]}`
                        : MON3[mm - 1]}
                    </text>
                  )}
                  {barH > 0 && (
                    <rect
                      x={getX(i) - bw / 2}
                      y={T + ih - barH}
                      width={bw}
                      height={barH}
                      rx={Math.min(3, bw / 2)}
                      fill={isSelected ? '#1d4ed8' : barColor}
                      opacity={hoverIdx === i || isSelected ? 1 : 0.85}
                      className="cursor-pointer transition-opacity"
                      onMouseEnter={() => setHoverIdx(i)}
                      onMouseLeave={() => setHoverIdx(null)}
                      onClick={() => setSelectedDate(pt.date)}
                    />
                  )}
                  <rect
                    x={getX(i) - Math.max(bw / 2, 4)}
                    y={T}
                    width={Math.max(bw, 8)}
                    height={ih}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoverIdx(i)}
                    onMouseLeave={() => setHoverIdx(null)}
                    onClick={() => setSelectedDate(pt.date)}
                  />
                </g>
              );
            })}
          </svg>

          {hoverIdx !== null && chartPoints[hoverIdx] && (
            <div className="mt-1 flex items-center justify-between rounded-lg bg-slate-900 px-3 py-1.5 text-xs text-white">
              <span>{formatDateLabel(chartPoints[hoverIdx].date)}</span>
              <span className="font-mono-num font-semibold">
                {activeTab === 'exam'
                  ? chartPoints[hoverIdx].value !== null
                    ? `Avg: ${chartPoints[hoverIdx].value}%`
                    : 'No results'
                  : formatMoney(chartPoints[hoverIdx].value || 0)}
              </span>
            </div>
          )}
        </div>

        {/* Exact Day Snapshot + Yesterday Delta */}
        <div
          className="mt-4 rounded-xl border border-blue-200 bg-blue-50/50 p-4"
          data-testid="day-snapshot-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-blue-100">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-blue-700" />
              <span className="text-sm font-bold text-slate-900">
                Date Snapshot: {formatDateLabel(daySnapshot.date)}
              </span>
              <span className="text-xs text-slate-500">
                {daySnapshot.date === today ? '(Today)' : `(${daySnapshot.date})`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setRangeMode('today');
                setSelectedDate(today);
                setSelectedMonth(currentMonth);
              }}
              className="rounded-md border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 whitespace-nowrap shrink-0"
            >
              Jump to Today
            </button>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {showFees && (
              <>
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="text-[11px] font-medium text-slate-500">Fee Collected on Date</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-mono-num text-base font-bold text-emerald-700">
                      {formatMoney(daySnapshot.collected)}
                    </span>
                    {feeDeltaPct !== null && (
                      <span
                        className={`font-mono-num text-[11px] font-semibold ${
                          feeDeltaPct >= 0 ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {feeDeltaPct >= 0 ? `▲ +${feeDeltaPct}%` : `▼ ${feeDeltaPct}%`} vs prev day
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">{daySnapshot.payments.length} payment(s)</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="text-[11px] font-medium text-slate-500">Pending Balance on Date</div>
                  <div className="mt-1 font-mono-num text-base font-bold text-amber-700">
                    {formatMoney(daySnapshot.pending)}
                  </div>
                </div>
              </>
            )}
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-[11px] font-medium text-slate-500">Attendance on Date</div>
              <div className="mt-1 font-mono-num text-base font-bold text-slate-900">
                {daySnapshot.present} P · {daySnapshot.absent} A · {daySnapshot.leave} L
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-[11px] font-medium text-slate-500">Exams &amp; Results on Date</div>
              <div className="mt-1 font-mono-num text-base font-bold text-slate-900">
                {daySnapshot.examsCount} Exam(s) · {daySnapshot.avgScore !== null ? `${daySnapshot.avgScore}% Avg` : '—'}
              </div>
            </div>
          </div>

          {showFees && daySnapshot.payments.length > 0 && (
            <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Receipt</th>
                    <th className="px-3 py-2 font-semibold">Student</th>
                    <th className="px-3 py-2 font-semibold">Fee Type</th>
                    <th className="px-3 py-2 font-semibold">Method</th>
                    <th className="px-3 py-2 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {daySnapshot.payments.map((p) => {
                    const st = db.students.find((s) => s.id === p.studentId);
                    return (
                      <tr key={p.id}>
                        <td className="px-3 py-2 font-mono-num">{p.receiptNo || p.id}</td>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {st ? (
                            <button
                              type="button"
                              onClick={() => onOpenStudent360(st.id)}
                              className="hover:text-blue-700 hover:underline"
                            >
                              {st.name}
                            </button>
                          ) : (
                            'Unknown'
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{p.type}</td>
                        <td className="px-3 py-2 text-slate-600">{p.method}</td>
                        <td className="px-3 py-2 text-right font-mono-num font-semibold text-emerald-700">
                          {formatMoney(p.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Day-by-Day Details Table */}
        <div className="mt-5" data-testid="day-by-day-details">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-600">
              Day-by-Day Details ({dayDetailRows.length} day(s) shown · click a date row to inspect)
            </h3>
            <div className="flex items-center gap-2">
              {onPrintTable && (
                <button
                  type="button"
                  onClick={() =>
                    onPrintTable(
                      'Day-by-Day Activity Summary',
                      ['Date', 'Payments', 'Fee Collected', 'Pending Balance', 'Present/Absent/Leave', 'Avg Exam Score'],
                      dayDetailRows.map((p) => [
                        formatDateLabel(p.date),
                        p.stats.payments.length,
                        formatMoney(p.stats.collected),
                        formatMoney(p.stats.pending),
                        `${p.stats.present}P / ${p.stats.absent}A / ${p.stats.leave}L`,
                        p.stats.avgScore !== null ? `${p.stats.avgScore}%` : '—',
                      ]),
                      true
                    )
                  }
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Print Table
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const csv = buildCSV(
                    ['Date', 'Payments', 'Collected', 'Pending', 'Present', 'Absent', 'Leave', 'Avg Score'],
                    dayDetailRows.map((p) => [
                      p.date,
                      p.stats.payments.length,
                      p.stats.collected,
                      p.stats.pending,
                      p.stats.present,
                      p.stats.absent,
                      p.stats.leave,
                      p.stats.avgScore ?? '',
                    ])
                  );
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(blob);
                  a.download = `bfa-day-by-day-${today}.csv`;
                  a.click();
                  URL.revokeObjectURL(a.href);
                }}
                className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Export CSV
              </button>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Date</th>
                  {showFees && (
                    <>
                      <th className="px-3 py-2 text-right font-semibold">Payments</th>
                      <th className="px-3 py-2 text-right font-semibold">Collected</th>
                      <th className="px-3 py-2 text-right font-semibold">Pending Balance</th>
                    </>
                  )}
                  <th className="px-3 py-2 font-semibold">Attendance</th>
                  <th className="px-3 py-2 text-right font-semibold">Exam Avg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dayDetailRows.map((pt) => {
                  const s = pt.stats;
                  return (
                    <tr
                      key={pt.date}
                      onClick={() => setSelectedDate(pt.date)}
                      className={`cursor-pointer hover:bg-blue-50/60 ${
                        pt.date === selectedDate ? 'bg-blue-50 font-semibold' : ''
                      }`}
                    >
                      <td className="px-3 py-2 text-slate-900 whitespace-nowrap">
                        {formatDateLabel(pt.date)}
                      </td>
                      {showFees && (
                        <>
                          <td className="px-3 py-2 text-right font-mono-num text-slate-600">
                            {s.payments.length}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num text-emerald-700">
                            {formatMoney(s.collected)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num text-amber-700">
                            {formatMoney(s.pending)}
                          </td>
                        </>
                      )}
                      <td className="px-3 py-2 font-mono-num text-slate-700">
                        {s.present}P · {s.absent}A · {s.leave}L
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-slate-900">
                        {s.avgScore !== null ? `${s.avgScore}%` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50 font-bold text-slate-800">
                <tr>
                  <td className="px-3 py-2">Range Totals / Avg</td>
                  {showFees && (
                    <>
                      <td className="px-3 py-2 text-right font-mono-num">{dayTotals.totalPay}</td>
                      <td className="px-3 py-2 text-right font-mono-num text-emerald-700">
                        {formatMoney(dayTotals.totalCol)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-slate-400">—</td>
                    </>
                  )}
                  <td className="px-3 py-2 text-slate-500">{chartPoints.length} day(s)</td>
                  <td className="px-3 py-2 text-right font-mono-num">
                    {dayTotals.avgScore !== null ? `${dayTotals.avgScore}%` : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Month-by-Month Summary */}
        <div className="mt-5">
          <h3 className="mb-2 text-xs font-semibold text-slate-600">
            Month-by-Month Summary (click a month to inspect every date)
          </h3>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Month</th>
                  {showFees && (
                    <>
                      <th className="px-3 py-2 text-right font-semibold">Collected</th>
                      <th className="px-3 py-2 text-right font-semibold">Pending (End)</th>
                    </>
                  )}
                  <th className="px-3 py-2 text-right font-semibold">Results</th>
                  <th className="px-3 py-2 text-right font-semibold">Avg Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {monthlyRows.map((row) => (
                  <tr
                    key={row.ym}
                    onClick={() => {
                      setSelectedMonth(row.ym);
                      setRangeMode('month');
                      setSelectedDate(`${row.ym}-01`);
                    }}
                    className={`cursor-pointer hover:bg-blue-50/60 ${
                      selectedMonth === row.ym && rangeMode === 'month' ? 'bg-blue-50' : ''
                    }`}
                  >
                    <td className="px-3 py-2 font-semibold text-slate-900">{row.label}</td>
                    {showFees && (
                      <>
                        <td className="px-3 py-2 text-right font-mono-num text-emerald-700">
                          {formatMoney(row.collected)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num text-amber-700">
                          {formatMoney(row.pending)}
                        </td>
                      </>
                    )}
                    <td className="px-3 py-2 text-right font-mono-num">{row.results}</td>
                    <td className="px-3 py-2 text-right font-mono-num font-semibold">{row.avg}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Low Attendance Risk (<75%) Alert Strip */}
      {lowAttendanceList.length > 0 && (
        <div
          data-testid="low-attendance-risk-strip"
          className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                <AlertTriangle className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-amber-950">
                  Low Attendance Risk (&lt;75%)
                </h2>
                <p className="text-[11px] text-amber-800">
                  {lowAttendanceList.length} active student(s) currently below the 75% attendance threshold
                </p>
              </div>
            </div>
            {canAccessSection(user, 'attendance') && (
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
              >
                Open Attendance →
              </button>
            )}
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {lowAttendanceList.slice(0, 8).map((item) => (
              <button
                key={item.student.id}
                type="button"
                onClick={() => onOpenStudent360(item.student.id)}
                className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-left hover:border-amber-400"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-slate-900">{item.student.name}</div>
                  <div className="truncate text-[11px] text-slate-500">
                    {item.student.className} · {item.present}/{item.total} days
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono-num text-[11px] font-bold text-rose-700">
                  {item.pct}%
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Class-Wise Enrollment, Attendance & Fee Rollup */}
      {classRollupRows.length > 0 && (
        <div
          data-testid="class-rollup-panel"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Class-Wise Enrollment &amp; Performance</h2>
              <p className="text-xs text-slate-500">
                Click any class to inspect its full Class Report in School Assistant.
              </p>
            </div>
            {canAccessSection(user, 'schoolAssistant') && (
              <button
                type="button"
                onClick={() => onNavigate('schoolAssistant')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Open Assistant
              </button>
            )}
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Class / Program</th>
                  <th className="px-3 py-2 text-right font-semibold">Students</th>
                  <th className="px-3 py-2 text-right font-semibold">Boys / Girls</th>
                  <th className="px-3 py-2 text-right font-semibold">Attendance</th>
                  <th className="px-3 py-2 text-right font-semibold">Exam Avg</th>
                  {showFees && <th className="px-3 py-2 text-right font-semibold">Collected</th>}
                  {showFees && <th className="px-3 py-2 text-right font-semibold">Pending Due</th>}
                  {canAccessSection(user, 'schoolAssistant') && onOpenAssistantPrompt && (
                    <th className="px-3 py-2 text-right font-semibold">Report</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classRollupRows.map((row) => (
                  <tr key={row.className} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-semibold text-slate-900">
                      {canAccessSection(user, 'schoolAssistant') && onOpenAssistantPrompt ? (
                        <button
                          type="button"
                          onClick={() => onOpenAssistantPrompt(row.className)}
                          className="text-left text-blue-700 hover:underline"
                        >
                          {row.className}
                        </button>
                      ) : (
                        row.className
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num font-semibold text-slate-900">
                      {row.totalStudents}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num text-slate-600">
                      {row.boys} / {row.girls}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num">
                      {row.attPct !== null ? (
                        <span
                          className={`font-semibold ${
                            row.attPct >= 75 ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {row.attPct}%
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num font-semibold text-slate-900">
                      {row.examAvgPct !== null ? `${row.examAvgPct}%` : '—'}
                    </td>
                    {showFees && (
                      <td className="px-3 py-2 text-right font-mono-num text-emerald-700">
                        {formatMoney(row.paidSum)}
                      </td>
                    )}
                    {showFees && (
                      <td className="px-3 py-2 text-right font-mono-num font-semibold text-amber-700">
                        {formatMoney(row.dueSum)}
                      </td>
                    )}
                    {canAccessSection(user, 'schoolAssistant') && onOpenAssistantPrompt && (
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenAssistantPrompt(row.className)}
                          className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-indigo-300 hover:text-indigo-700 whitespace-nowrap"
                        >
                          Inspect
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recent Students */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">Recent Students (click for 360° profile)</h2>
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700"
          >
            View All Students →
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">ID</th>
                <th className="px-3 py-2 font-semibold">Student</th>
                <th className="px-3 py-2 font-semibold">{levelFeatures.classLabel} &amp; {levelFeatures.level === 'university' ? 'Instructor' : 'Teacher'}</th>
                <th className="px-3 py-2 font-semibold">{levelFeatures.guardianLabel}</th>
                <th className="px-3 py-2 font-semibold">Phone</th>
                {showFees && <th className="px-3 py-2 font-semibold">Fee Card</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentStudents.map((s) => {
                const teachers = getTeacherForClass(db, s.className);
                return (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono-num text-slate-600">{s.id}</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => onOpenStudent360(s.id)}
                        className="flex items-center gap-2.5 text-left group"
                      >
                        {s.photo ? (
                          <img
                            src={s.photo}
                            alt={s.name}
                            className="h-8 w-8 rounded-lg object-cover border border-slate-200"
                          />
                        ) : (
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-xs font-bold text-blue-700 border border-blue-200">
                            {s.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <span className="font-semibold text-slate-900 group-hover:text-blue-700 group-hover:underline">
                          {s.name}
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      <div className="text-slate-700">{s.className}</div>
                      {teachers.length > 0 && (
                        <div className="text-[11px] text-slate-500">{teachers[0].name}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{s.guardian}</td>
                    <td className="px-3 py-2 font-mono-num text-slate-600">{s.phone || '—'}</td>
                    {showFees && (
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => onOpenFeeCard(s.id)}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Fee Card
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {recentStudents.length === 0 && (
                <tr>
                  <td colSpan={showFees ? 6 : 5} className="px-3 py-8 text-center text-slate-500">
                    No students visible for your account.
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
