import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Filter,
  History,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type { AcademyDB, InstitutionLevel, PromotionHistoryEntry } from '../types/academy';
import { academicYear, formatMoney, isClassInInstitutionLevel } from '../utils/academyLogic';
import {
  applyStudentClassPromotions,
  evaluateStudentPromotionStatus,
  filterPromotionCandidates,
  type HoldReason,
  type PromotionFilterMode,
} from '../utils/promotionEdition';
import { SmartInput, SmartSelect } from './SmartFields';

interface PromotionCenterModalProps {
  db: AcademyDB;
  institutionScope?: InstitutionLevel;
  onApplyPromotionDb: (nextDb: AcademyDB, summaryMsg: string) => void;
  onClose: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const FILTER_TABS: { id: PromotionFilterMode; label: string }[] = [
  { id: 'all', label: 'All Active' },
  { id: 'due_annual', label: 'Due (1+ Year)' },
  { id: 'failed_exam', label: 'Failed in Exam' },
  { id: 'low_attendance', label: 'Low Attendance' },
  { id: 'fee_dues', label: 'Pending Fees' },
  { id: 'manual_hold', label: 'Manual / Other Hold' },
  { id: 'passed_ready', label: 'Passed & Ready' },
];

export const PromotionCenterModal: React.FC<PromotionCenterModalProps> = ({
  db,
  institutionScope = 'all',
  onApplyPromotionDb,
  onClose,
  onToast,
}) => {
  const [filterMode, setFilterMode] = useState<PromotionFilterMode>('all');
  const [classFilter, setClassFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [targetOverrides, setTargetOverrides] = useState<Record<string, string>>({});
  const [customHoldReasons, setCustomHoldReasons] = useState<
    Record<string, { reason: Exclude<HoldReason, 'none'>; note: string }>
  >({});

  const candidates = useMemo(
    () =>
      (db.students || [])
        .filter((s) => s.status === 'Active' && !/graduated|alumni/i.test(s.className || ''))
        .map((s) => evaluateStudentPromotionStatus(db, s, { institutionScope })),
    [db, institutionScope]
  );

  // Default checked: recommendedAction === 'promote'
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const c of candidates) {
      init[c.student.id] = c.recommendedAction === 'promote';
    }
    return init;
  });

  useEffect(() => {
    setCheckedIds((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const c of candidates) {
        if (!(c.student.id in next)) {
          next[c.student.id] = c.recommendedAction === 'promote';
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [candidates]);

  const filteredCandidates = useMemo(
    () => filterPromotionCandidates(candidates, filterMode, classFilter, searchQuery),
    [candidates, filterMode, classFilter, searchQuery]
  );

  const counts = useMemo(() => {
    return {
      total: candidates.length,
      due: candidates.filter((c) => c.dueForAnnualPromotion).length,
      failed: candidates.filter((c) => c.failedExam || c.holdReason === 'failed_exam').length,
      lowAtt: candidates.filter((c) => c.lowAttendance || c.holdReason === 'low_attendance').length,
      ready: candidates.filter((c) => c.recommendedAction === 'promote').length,
    };
  }, [candidates]);

  const selectedPromoteIds = useMemo(
    () => candidates.filter((c) => checkedIds[c.student.id]).map((c) => c.student.id),
    [candidates, checkedIds]
  );

  const selectAllVisible = (checked: boolean) => {
    setCheckedIds((prev) => {
      const next = { ...prev };
      for (const c of filteredCandidates) {
        next[c.student.id] = checked;
      }
      return next;
    });
  };

  const selectOnlyPassing = () => {
    const next: Record<string, boolean> = {};
    for (const c of candidates) {
      next[c.student.id] = !c.failedExam && c.holdReason !== 'manual_hold';
    }
    setCheckedIds(next);
    onToast('Selected passing students only; failed and held students unchecked.');
  };

  const handleApplySelected = (mode: 'auto-1year' | 'manual') => {
    const idsToPromote =
      mode === 'auto-1year'
        ? candidates.filter((c) => c.recommendedAction === 'promote').map((c) => c.student.id)
        : selectedPromoteIds;

    const retainedHolds: Record<string, { reason: Exclude<HoldReason, 'none'>; note?: string }> = {};
    for (const c of candidates) {
      if (!idsToPromote.includes(c.student.id)) {
        const custom = customHoldReasons[c.student.id];
        const fallbackReason: Exclude<HoldReason, 'none'> =
          c.holdReason !== 'none' ? c.holdReason : 'manual_hold';
        retainedHolds[c.student.id] = {
          reason: custom?.reason || fallbackReason,
          note: custom?.note || (c.holdReason !== 'none' ? c.holdReasonLabel : 'Retained during class rollover'),
        };
      }
    }

    if (idsToPromote.length === 0 && Object.keys(retainedHolds).length === 0) {
      onToast('No active students available to promote or hold.', 'error');
      return;
    }

    const res = applyStudentClassPromotions(db, idsToPromote, {
      mode,
      retainedHolds,
      targetClassOverrides: targetOverrides,
      institutionScope,
    });

    const msg =
      res.promotedCount > 0
        ? `Promoted ${res.promotedCount} student(s) to next class (${res.retainedCount} held back / retained).`
        : `Updated holdback status for ${res.retainedCount} student(s).`;

    onApplyPromotionDb(res.db, msg);
    onClose();
  };

  const targetClassOptions = useMemo(() => {
    const set = new Set<string>([...(db.classes || []), 'Graduated / Alumni']);
    candidates.forEach((c) => {
      if (c.nextClass) set.add(c.nextClass);
    });
    return Array.from(set);
  }, [db.classes, candidates]);

  const history: PromotionHistoryEntry[] = db.promotionHistory || [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Annual Class Promotion Center"
      onClick={onClose}
    >
      <div
        data-testid="promotion-center-modal"
        className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
              <Award className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Annual Class Promotion &amp; Holdback Center ({academicYear()})
              </h2>
              <p className="text-xs text-slate-500">
                Automatically advances students after 1 year while filtering out Exam Failures, Low Attendance, or Custom Holds.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <History className="h-3.5 w-3.5" />
              {showHistory ? 'Back to Promotion List' : `History (${history.length})`}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close promotion center"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 gap-3 border-b border-slate-200 bg-white px-6 py-3 sm:grid-cols-5">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Active Cohort</div>
            <div className="font-mono-num text-lg font-bold text-slate-900">{counts.total}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">1-Year Due</div>
            <div className="font-mono-num text-lg font-bold text-blue-700">{counts.due}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Failed in Exam</div>
            <div className="font-mono-num text-lg font-bold text-rose-600">{counts.failed}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Low Attendance</div>
            <div className="font-mono-num text-lg font-bold text-amber-600">{counts.lowAtt}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 col-span-2 sm:col-span-1">
            <div className="text-[11px] font-medium text-slate-500">Selected to Promote</div>
            <div className="font-mono-num text-lg font-bold text-emerald-700">
              {selectedPromoteIds.length}
            </div>
          </div>
        </div>

        {showHistory ? (
          <div className="flex-1 overflow-y-auto p-6">
            <h3 className="mb-3 text-sm font-bold text-slate-900">Class Rollover &amp; Promotion Log</h3>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Date</th>
                    <th className="px-3 py-2 font-semibold">Student</th>
                    <th className="px-3 py-2 font-semibold">Previous Class</th>
                    <th className="px-3 py-2 font-semibold">Promoted To</th>
                    <th className="px-3 py-2 font-semibold">Academic Year</th>
                    <th className="px-3 py-2 font-semibold">Mode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="px-3 py-2 font-mono-num text-slate-600">{h.promotedAt}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">{h.studentName}</td>
                      <td className="px-3 py-2 text-slate-600">{h.fromClass}</td>
                      <td className="px-3 py-2 font-semibold text-emerald-700">{h.toClass}</td>
                      <td className="px-3 py-2 font-mono-num">{h.academicYear}</td>
                      <td className="px-3 py-2 text-slate-600">
                        {h.mode === 'auto-1year' ? 'Auto 1-Year' : 'Director Selected'}
                      </td>
                    </tr>
                  ))}
                  {history.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                        No promotion runs recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <>
            {/* Filter Controls */}
            <div className="space-y-3 border-b border-slate-200 bg-slate-50/70 px-6 py-3.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                  <Filter className="h-3.5 w-3.5" /> Filter:
                </span>
                {FILTER_TABS.map((tab) => {
                  const active = filterMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-testid={`promo-filter-${tab.id}`}
                      onClick={() => setFilterMode(tab.id)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <SmartInput
                      type="search"
                      aria-label="Search promotion students"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search name, roll, or reason..."
                      className="rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs w-60"
                    />
                  </div>
                  <SmartSelect
                    aria-label="Filter promotion list by current class"
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">All Classes</option>
                    {db.classes.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </SmartSelect>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => selectAllVisible(true)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Select Visible ({filteredCandidates.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => selectAllVisible(false)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Unselect Visible
                  </button>
                  <button
                    type="button"
                    onClick={selectOnlyPassing}
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    Auto-Exclude Exam Failures
                  </button>
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="flex-1 overflow-y-auto px-6 py-4">
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Promote</th>
                      <th className="px-3 py-2.5 font-semibold">Student</th>
                      <th className="px-3 py-2.5 font-semibold">Current → Next Class</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Days Enrolled</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Exam Avg</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Attendance</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Fee Due</th>
                      <th className="px-3 py-2.5 font-semibold">Status / Hold Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCandidates.map((c) => {
                      const isChecked = Boolean(checkedIds[c.student.id]);
                      const overrideNext = targetOverrides[c.student.id] || c.nextClass;
                      const customHold = customHoldReasons[c.student.id];
                      return (
                        <tr
                          key={c.student.id}
                          data-testid={`promo-row-${c.student.id}`}
                          className={isChecked ? 'hover:bg-slate-50' : 'bg-amber-50/35 hover:bg-amber-50/60'}
                        >
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              aria-label={`Select ${c.student.name} for promotion`}
                              checked={isChecked}
                              onChange={(e) =>
                                setCheckedIds((prev) => ({ ...prev, [c.student.id]: e.target.checked }))
                              }
                              className="h-4 w-4 rounded border-slate-300 text-blue-600"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-900">{c.student.name}</div>
                            <div className="font-mono-num text-[11px] text-slate-500">
                              Roll #{c.student.rollNo} · {c.student.id}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-slate-700 whitespace-nowrap">
                                {c.currentClass}
                              </span>
                              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              <SmartSelect
                                aria-label={`Next class for ${c.student.name}`}
                                value={overrideNext}
                                onChange={(e) =>
                                  setTargetOverrides((prev) => ({ ...prev, [c.student.id]: e.target.value }))
                                }
                                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-blue-800"
                              >
                                {targetClassOptions.map((clsOpt) => (
                                  <option key={clsOpt} value={clsOpt}>
                                    {clsOpt}
                                  </option>
                                ))}
                              </SmartSelect>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-num">
                            <span className={c.dueForAnnualPromotion ? 'font-bold text-blue-700' : 'text-slate-600'}>
                              {c.daysEnrolled}d
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-num">
                            {c.avgExamPct !== null ? (
                              <span className={c.failedExam ? 'font-bold text-rose-600' : 'font-semibold text-emerald-700'}>
                                {c.avgExamPct}% ({c.latestGrade})
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-num">
                            {c.attendancePct !== null ? (
                              <span className={c.lowAttendance ? 'font-bold text-amber-600' : 'text-slate-700'}>
                                {c.attendancePct}%
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-num">
                            <span className={c.feeDue > 0 ? 'font-semibold text-rose-600' : 'text-emerald-700'}>
                              {formatMoney(c.feeDue)}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            {isChecked ? (
                              <div className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                <span>{c.failedExam ? 'Override: Promote' : 'Promote Ready'}</span>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1 font-semibold text-amber-800">
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                                  <span>{c.holdReasonLabel}</span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <SmartSelect
                                    aria-label={`Hold reason for ${c.student.name}`}
                                    value={
                                      customHold?.reason ||
                                      (c.holdReason !== 'none' ? c.holdReason : 'manual_hold')
                                    }
                                    onChange={(e) =>
                                      setCustomHoldReasons((prev) => ({
                                        ...prev,
                                        [c.student.id]: {
                                          reason: e.target.value as Exclude<HoldReason, 'none'>,
                                          note: prev[c.student.id]?.note || '',
                                        },
                                      }))
                                    }
                                    className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                                  >
                                    <option value="failed_exam">Failed in Exam</option>
                                    <option value="low_attendance">Low Attendance</option>
                                    <option value="fee_dues">Pending Fee Dues</option>
                                    <option value="manual_hold">Other Reason / Manual Hold</option>
                                  </SmartSelect>
                                  <SmartInput
                                    type="text"
                                    placeholder="Hold note..."
                                    value={customHold?.note || ''}
                                    onChange={(e) =>
                                      setCustomHoldReasons((prev) => ({
                                        ...prev,
                                        [c.student.id]: {
                                          reason:
                                            prev[c.student.id]?.reason ||
                                            (c.holdReason !== 'none' ? c.holdReason : 'manual_hold'),
                                          note: e.target.value,
                                        },
                                      }))
                                    }
                                    className="w-28 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                                  />
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredCandidates.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-3 py-10 text-center text-slate-500">
                          No students match this filter criteria.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <div className="text-xs text-slate-600">
                Promoted students automatically update their Class, create next-year Fee Admissions, and preserve full prior records.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleApplySelected('auto-1year')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  Promote Passing Cohort Only ({counts.ready})
                </button>
                <button
                  type="button"
                  data-testid="confirm-promote-selected-btn"
                  onClick={() => handleApplySelected('manual')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Apply Selection ({selectedPromoteIds.length} Promote · {candidates.length - selectedPromoteIds.length} Retain)
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
