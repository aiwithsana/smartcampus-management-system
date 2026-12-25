import React, { useEffect, useMemo, useState } from 'react';
import { Award, FileText, Hash, Plus, Printer, Trash2, Trophy } from 'lucide-react';
import type { AcademyDB, CustomFieldsMap, Exam, ExamSubject, InstitutionLevel, ResultRecord, ResultSubjectMark, UserAccount } from '../types/academy';
import {
  canUser,
  getEducationLevelFeatures,
  getTeacherForClass,
  gradeFromPct,
  todayISO,
  uid,
  visibleExamsForUser,
  visibleStudentsForUser,
} from '../utils/academyLogic';
import { computeClassMeritLeaderboard } from '../utils/academicsExtras';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import { sanitizeCustomFieldsForRecord, validateRequiredCustomFields } from '../utils/dynamicFields';
import { DynamicFormFields, DynamicTableCells, DynamicTableHeaders, TableFieldsManagerButton } from './DynamicFieldsBar';
import { SmartInput, SmartSelect } from './SmartFields';
import { ExamToolsModal } from './ExamToolsModal';
import type { PrintPayload } from './PrintView';

interface ExamsSectionProps {
  db: AcademyDB;
  user: UserAccount;
  institutionScope?: InstitutionLevel;
  onSaveExam: (exam: Exam, isEdit: boolean) => void;
  onDeleteExam: (id: string) => void;
  onPrintTable?: (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => void;
  onPrintPayload?: (payload: Exclude<PrintPayload, null>) => void;
  onDownloadPdf?: (exam: Exam) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const ExamsSection: React.FC<ExamsSectionProps> = ({
  db,
  user,
  institutionScope = 'all',
  onSaveExam,
  onDeleteExam,
  onPrintTable,
  onPrintPayload,
  onDownloadPdf,
  onToast,
}) => {
  const canEdit = canUser(user, 'editExamsResults');
  const canEditExisting = canUser(user, 'editExisting', db.securityConfig);
  const canDel = canUser(user, 'delete');
  const availableClasses = user.role === 'teacher' ? user.classes || [] : db.classes;
  const levelFeatures = useMemo(() => getEducationLevelFeatures(institutionScope), [institutionScope]);

  const dynamicCtx = useDynamicSchemaOptional();

  const [editingId, setEditingId] = useState('');
  const [name, setName] = useState('');
  const [className, setClassName] = useState('');
  const [date, setDate] = useState(todayISO());
  const [status, setStatus] = useState<Exam['status']>('Scheduled');
  const [subjects, setSubjects] = useState<ExamSubject[]>([{ subject: '', marks: 100 }]);
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});
  const [search, setSearch] = useState('');
  const [examToolsOpen, setExamToolsOpen] = useState(false);

  const totalMarks = useMemo(
    () => subjects.reduce((sum, s) => sum + (Number(s.marks) || 0), 0),
    [subjects]
  );

  const visExams = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleExamsForUser(db, user).filter(
      (e) => !q || [e.id, e.name, e.className, e.subject].join(' ').toLowerCase().includes(q)
    );
  }, [db, user, search]);

  const resetForm = () => {
    setEditingId('');
    setName('');
    setClassName('');
    setDate(todayISO());
    setStatus('Scheduled');
    setSubjects([{ subject: '', marks: 100 }]);
    setCustomFields({});
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const validSubjects = subjects.filter((s) => s.subject.trim() && Number(s.marks) > 0);
    if (!name.trim() || !className || validSubjects.length === 0) {
      onToast('Enter exam name, class, and at least one subject with marks.', 'error');
      return;
    }
    const schema = dynamicCtx?.getFieldsForTable('exams') || [];
    const cfError = validateRequiredCustomFields(schema, customFields);
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }
    const cleanCf = sanitizeCustomFieldsForRecord(customFields);
    const rec: Exam = {
      id: editingId || uid('EXM'),
      name: name.trim(),
      className,
      subject: validSubjects.map((s) => s.subject.trim()).join(', '),
      subjects: validSubjects.map((s) => ({ subject: s.subject.trim(), marks: Number(s.marks) })),
      date,
      totalMarks: validSubjects.reduce((n, s) => n + Number(s.marks), 0),
      status,
      ...(cleanCf ? { customFields: cleanCf } : {}),
    };
    onSaveExam(rec, Boolean(editingId));
    resetForm();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Exams Schedule</h1>
          <p className="text-xs text-slate-500">
            Create multi-subject exams; total marks, enrolled students, and graded progress sync automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onPrintPayload && (
            <button
              type="button"
              data-testid="open-exam-tools-btn"
              onClick={() => setExamToolsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 whitespace-nowrap"
            >
              <Hash className="h-3.5 w-3.5" />
              Class # Labels, Seating &amp; Sheets
            </button>
          )}
          <TableFieldsManagerButton tableKey="exams" tableLabel="Exams" />
        </div>
      </div>

      {examToolsOpen && onPrintPayload && (
        <ExamToolsModal
          classes={availableClasses}
          students={visibleStudentsForUser(db, user)}
          exams={visExams}
          onPrint={onPrintPayload}
          onClose={() => setExamToolsOpen(false)}
        />
      )}

      {canEdit && (
        <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">{editingId ? 'Edit Exam' : 'Create Exam'}</h2>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              Clear
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="exName" className="mb-1 block text-xs font-semibold text-slate-700">Exam Name *</label>
              <SmartInput
                id="exName"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="e.g. Midterm Exam"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="exClass" className="mb-1 block text-xs font-semibold text-slate-700">{levelFeatures.classLabel} *</label>
              <SmartSelect
                id="exClass"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select class</option>
                {availableClasses.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="exDate" className="mb-1 block text-xs font-semibold text-slate-700">Exam Date *</label>
              <SmartInput
                id="exDate"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="exStatus" className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
              <SmartSelect
                id="exStatus"
                listKey="exam_status"
                value={status}
                onChange={(e) => setStatus(e.target.value as Exam['status'])}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Scheduled">Scheduled</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </SmartSelect>
            </div>
          </div>

          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Subjects &amp; Maximum Marks (Total: <strong className="font-mono-num">{totalMarks}</strong>)
              </span>
              <button
                type="button"
                onClick={() => setSubjects((prev) => [...prev, { subject: '', marks: 100 }])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Plus className="h-3.5 w-3.5" /> Add Subject
              </button>
            </div>
            <div className="space-y-2">
              {subjects.map((sub, idx) => (
                <div key={idx} className="flex gap-2 items-center">
                  <SmartInput
                    aria-label={`Subject ${idx + 1} name`}
                    value={sub.subject}
                    onChange={(e) =>
                      setSubjects((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, subject: e.target.value } : x))
                      )
                    }
                    placeholder="Subject name"
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                  <SmartInput
                    aria-label={`Subject ${idx + 1} max marks`}
                    type="number"
                    min="1"
                    value={sub.marks}
                    onChange={(e) =>
                      setSubjects((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, marks: Number(e.target.value) } : x))
                      )
                    }
                    className="w-28 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono-num"
                  />
                  {subjects.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSubjects((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove subject ${idx + 1}`}
                      className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4">
            <DynamicFormFields
              tableKey="exams"
              values={customFields}
              onChange={setCustomFields}
              context={{ name, className, date }}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              {editingId ? 'Update Exam' : 'Save Exam'}
            </button>
            <button
              type="button"
              onClick={() => setSubjects((prev) => [...prev, { subject: '', marks: 100 }])}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add Subject Row
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {editingId ? 'Cancel Edit' : 'Clear Form'}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Exams List</h2>
          <div className="flex flex-wrap items-center gap-2">
            <SmartInput
              type="search"
              aria-label="Search exams"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search exams..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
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
                    'Exams Schedule',
                    ['ID', 'Exam Name', 'Class', 'Subjects', 'Date', 'Total Marks', 'Status'],
                    visExams.map((e) => [e.id, e.name, e.className, e.subject, e.date, e.totalMarks, e.status]),
                    true
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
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
                <th className="px-3 py-2 font-semibold">ID</th>
                <th className="px-3 py-2 font-semibold">Exam Name</th>
                <th className="px-3 py-2 font-semibold">Class &amp; Teacher</th>
                <th className="px-3 py-2 font-semibold">Subjects</th>
                <th className="px-3 py-2 font-semibold">Date</th>
                <th className="px-3 py-2 text-right font-semibold">Total Marks</th>
                <th className="px-3 py-2 text-right font-semibold">Graded</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <DynamicTableHeaders tableKey="exams" thClassName="px-3 py-2 font-semibold" />
                <th className="px-3 py-2 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visExams.map((e) => {
                const classStudents = db.students.filter((s) => s.className === e.className).length;
                const gradedCount = db.results.filter((r) => r.examId === e.id).length;
                const teachers = getTeacherForClass(db, e.className);
                return (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono-num text-slate-600">{e.id}</td>
                    <td className="px-3 py-2 font-semibold text-slate-900">{e.name}</td>
                    <td className="px-3 py-2">
                      <div>{e.className}</div>
                      {teachers.length > 0 && (
                        <div className="text-[11px] text-slate-500">{teachers.map((t) => t.name).join(', ')}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{e.subject}</td>
                    <td className="px-3 py-2 font-mono-num">{e.date}</td>
                    <td className="px-3 py-2 text-right font-mono-num font-semibold">{e.totalMarks}</td>
                    <td className="px-3 py-2 text-right font-mono-num text-slate-700">
                      {gradedCount} / {classStudents}
                    </td>
                    <td className="px-3 py-2 font-semibold">{e.status}</td>
                    <DynamicTableCells tableKey="exams" customFields={e.customFields} />
                    <td className="px-3 py-2">
                      <div className="flex gap-1.5">
                        {canEdit && canEditExisting && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(e.id);
                              setName(e.name);
                              setClassName(e.className);
                              setDate(e.date);
                              setStatus(e.status);
                              setSubjects(e.subjects?.length ? e.subjects : [{ subject: e.subject, marks: e.totalMarks }]);
                              setCustomFields(e.customFields || {});
                            }}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold"
                          >
                            Edit
                          </button>
                        )}
                        {onDownloadPdf && (
                          <button
                            type="button"
                            onClick={() => onDownloadPdf(e)}
                            aria-label={`Download PDF for ${e.name}`}
                            title="Download Exam PDF"
                            className="rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            <FileText className="inline h-3 w-3" />
                          </button>
                        )}
                        {canDel && (
                          <button
                            type="button"
                            onClick={() => onDeleteExam(e.id)}
                            aria-label={`Delete exam ${e.name}`}
                            className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
                          >
                            <Trash2 className="inline h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {visExams.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-slate-500">No exams found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

interface ResultsSectionProps {
  db: AcademyDB;
  user: UserAccount;
  institutionScope?: InstitutionLevel;
  prefillStudentId?: string;
  onClearPrefill?: () => void;
  onSaveResult: (result: ResultRecord, isEdit: boolean) => void;
  onDeleteResult: (id: string) => void;
  onOpenStudent360: (studentId: string) => void;
  onPrintResultCard: (result: ResultRecord) => void;
  onOpenSwatDmc: (result: ResultRecord) => void;
  onPrintTable?: (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => void;
  onDownloadPdf?: (result: ResultRecord) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const ResultsSection: React.FC<ResultsSectionProps> = ({
  db,
  user,
  institutionScope = 'all',
  prefillStudentId,
  onClearPrefill,
  onSaveResult,
  onDeleteResult,
  onOpenStudent360,
  onPrintResultCard,
  onOpenSwatDmc,
  onPrintTable,
  onDownloadPdf,
  onToast,
}) => {
  const canEdit = canUser(user, 'editExamsResults');
  const canEditExisting = canUser(user, 'editExisting', db.securityConfig);
  const canDel = canUser(user, 'delete');
  const dynamicCtx = useDynamicSchemaOptional();
  const levelFeatures = useMemo(() => getEducationLevelFeatures(institutionScope), [institutionScope]);

  const visStudents = useMemo(() => visibleStudentsForUser(db, user), [db, user]);
  const visIds = useMemo(() => new Set(visStudents.map((s) => s.id)), [visStudents]);
  const visExams = useMemo(() => visibleExamsForUser(db, user), [db, user]);

  const [editingId, setEditingId] = useState('');
  const [entryClassFilter, setEntryClassFilter] = useState('');
  const [registerClassFilter, setRegisterClassFilter] = useState('');
  const [studentId, setStudentId] = useState('');
  const [examId, setExamId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [subjectMarks, setSubjectMarks] = useState<ResultSubjectMark[]>([]);
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});
  const [search, setSearch] = useState('');

  const availableClasses = useMemo(() => {
    const set = new Set<string>(db.classes || []);
    visStudents.forEach((s) => {
      if (s.className) set.add(s.className);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [db.classes, visStudents]);

  const selectedStudent = useMemo(() => visStudents.find((s) => s.id === studentId), [visStudents, studentId]);
  const selectedExam = useMemo(() => visExams.find((e) => e.id === examId), [visExams, examId]);

  // Strict class filter first, then bi-directional student/exam sync
  const filteredStudentOptions = useMemo(() => {
    let list = visStudents;
    if (entryClassFilter) {
      list = list.filter((s) => s.className === entryClassFilter);
    } else if (selectedExam) {
      const sameClass = list.filter((s) => s.className === selectedExam.className);
      if (sameClass.length > 0) list = sameClass;
    }
    return list;
  }, [visStudents, entryClassFilter, selectedExam]);

  const filteredExamOptions = useMemo(() => {
    let list = visExams;
    if (entryClassFilter) {
      list = list.filter((e) => e.className === entryClassFilter);
    } else if (selectedStudent) {
      const sameClass = list.filter((e) => e.className === selectedStudent.className);
      if (sameClass.length > 0) list = sameClass;
    }
    return list;
  }, [visExams, entryClassFilter, selectedStudent]);

  const loadExamSubjects = (eid: string, sid: string) => {
    const exam = db.exams.find((e) => e.id === eid);
    if (!exam) {
      setSubjectMarks([]);
      return;
    }
    if (exam.date) setDate(exam.date);

    // If an existing result already exists for this Student + Exam, auto-load it for editing
    const existing = sid ? db.results.find((r) => r.studentId === sid && r.examId === eid) : undefined;
    if (existing) {
      setEditingId(existing.id);
      setSubjectMarks(existing.subjectMarks || []);
      return;
    }

    const subs = exam.subjects?.length
      ? exam.subjects
      : [{ subject: exam.subject || 'Subject', marks: exam.totalMarks || 100 }];
    setSubjectMarks(subs.map((s) => ({ subject: s.subject, maxMarks: s.marks, marks: 0 })));
  };

  const pickSmartExamForStudent = (sid: string, className: string) => {
    const classExams = visExams
      .filter((e) => e.className === className)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
    if (!classExams.length) return null;
    const ungraded = classExams.find((ex) => !db.results.some((r) => r.studentId === sid && r.examId === ex.id));
    return ungraded || classExams[0];
  };

  useEffect(() => {
    if (prefillStudentId) {
      setStudentId(prefillStudentId);
      const stu = visStudents.find((s) => s.id === prefillStudentId);
      if (stu) {
        const picked = pickSmartExamForStudent(stu.id, stu.className);
        if (picked) {
          setExamId(picked.id);
          loadExamSubjects(picked.id, stu.id);
        }
      }
      onClearPrefill?.();
    }
  }, [prefillStudentId, visStudents, visExams, onClearPrefill]);

  const obtainedTotal = subjectMarks.reduce((n, s) => n + (Number(s.marks) || 0), 0);
  const maxTotal = subjectMarks.reduce((n, s) => n + (Number(s.maxMarks) || 0), 0);
  const livePct = maxTotal > 0 ? (obtainedTotal / maxTotal) * 100 : 0;
  const liveGrade = gradeFromPct(livePct);

  const resetForm = () => {
    setEditingId('');
    setStudentId('');
    setExamId('');
    setDate(todayISO());
    setSubjectMarks([]);
    setCustomFields({});
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!studentId || !examId || maxTotal <= 0) {
      onToast('Select a student and exam first.', 'error');
      return;
    }
    const schema = dynamicCtx?.getFieldsForTable('results') || [];
    const cfError = validateRequiredCustomFields(schema, customFields);
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }
    const cleanCf = sanitizeCustomFieldsForRecord(customFields);
    const pct = (obtainedTotal / maxTotal) * 100;
    const rec: ResultRecord = {
      id: editingId || uid('RES'),
      studentId,
      examId,
      subjectMarks,
      marks: obtainedTotal,
      totalMarks: maxTotal,
      grade: gradeFromPct(pct),
      date,
      ...(cleanCf ? { customFields: cleanCf } : {}),
    };
    onSaveResult(rec, Boolean(editingId));
    resetForm();
  };

  const [meritClassFilter, setMeritClassFilter] = useState('');
  const [meritExamFilter, setMeritExamFilter] = useState('');

  const filteredResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.results
      .filter((r) => visIds.has(r.studentId))
      .filter((r) => {
        const st = db.students.find((s) => s.id === r.studentId);
        const ex = db.exams.find((e) => e.id === r.examId);
        if (registerClassFilter && st?.className !== registerClassFilter) return false;
        return !q || [r.id, st?.name, st?.className, ex?.name].join(' ').toLowerCase().includes(q);
      });
  }, [db.results, db.students, db.exams, visIds, registerClassFilter, search]);

  const meritLeaderboard = useMemo(
    () =>
      computeClassMeritLeaderboard(visStudents, db.results, visExams, {
        className: meritClassFilter,
        examId: meritExamFilter,
      }),
    [visStudents, db.results, visExams, meritClassFilter, meritExamFilter]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">{levelFeatures.resultsPageTitle}</h1>
          <p className="text-xs text-slate-500">
            {levelFeatures.resultsPageSubtitle}
          </p>
        </div>
        <TableFieldsManagerButton tableKey="results" tableLabel="Results" />
      </div>

      {canEdit && (
        <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              {editingId ? 'Edit Result (Linked Record Loaded)' : 'Enter Exam Result'}
            </h2>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              Clear
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="resClassFilter" className="mb-1 block text-xs font-semibold text-slate-700">Class</label>
              <SmartSelect
                id="resClassFilter"
                data-testid="results-entry-class-filter"
                value={entryClassFilter}
                onChange={(e) => {
                  const nextClass = e.target.value;
                  setEntryClassFilter(nextClass);
                  if (nextClass) {
                    const curStu = visStudents.find((s) => s.id === studentId);
                    if (curStu && curStu.className !== nextClass) {
                      setStudentId('');
                    }
                    const curEx = visExams.find((ex) => ex.id === examId);
                    if (curEx && curEx.className !== nextClass) {
                      setExamId('');
                      setSubjectMarks([]);
                    }
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">All classes</option>
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>{cls}</option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="resStu" className="mb-1 block text-xs font-semibold text-slate-700">Student *</label>
              <SmartSelect
                id="resStu"
                value={studentId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setStudentId(sid);
                  const st = visStudents.find((s) => s.id === sid);
                  if (st && !examId) {
                    const picked = pickSmartExamForStudent(sid, st.className);
                    if (picked) {
                      setExamId(picked.id);
                      loadExamSubjects(picked.id, sid);
                      return;
                    }
                  }
                  if (examId) loadExamSubjects(examId, sid);
                }}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select student</option>
                {filteredStudentOptions.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.className})</option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="resExam" className="mb-1 block text-xs font-semibold text-slate-700">Exam *</label>
              <SmartSelect
                id="resExam"
                value={examId}
                onChange={(e) => {
                  const eid = e.target.value;
                  setExamId(eid);
                  setEditingId('');
                  loadExamSubjects(eid, studentId);
                }}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select exam</option>
                {filteredExamOptions.map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.name} — {ex.className}</option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="resDate" className="mb-1 block text-xs font-semibold text-slate-700">Exam Date</label>
              <SmartInput
                id="resDate"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {subjectMarks.length > 0 && (
            <div className="mt-4 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-700 pb-2 border-b border-slate-200">
                <span>
                  Subject Marks (Obtained: <strong className="font-mono-num">{obtainedTotal} / {maxTotal}</strong>)
                </span>
                <span className="font-mono-num">
                  Score: <strong>{livePct.toFixed(1)}%</strong> · Grade: <strong>{liveGrade}</strong> ·{' '}
                  <strong className={liveGrade === 'F' ? 'text-red-600' : 'text-emerald-700'}>
                    {liveGrade === 'F' ? 'Fail' : 'Pass'}
                  </strong>
                </span>
              </div>
              {subjectMarks.map((sm, idx) => (
                <div key={idx} className="grid grid-cols-3 gap-2 items-center text-xs">
                  <span className="font-semibold text-slate-800">{sm.subject}</span>
                  <span className="font-mono-num text-slate-500">Max: {sm.maxMarks}</span>
                  <SmartInput
                    type="number"
                    min="0"
                    max={sm.maxMarks}
                    aria-label={`Marks obtained in ${sm.subject}`}
                    value={sm.marks}
                    onChange={(e) =>
                      setSubjectMarks((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, marks: Number(e.target.value) } : x))
                      )
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num"
                  />
                </div>
              ))}
            </div>
          )}

          <div className="mt-4">
            <DynamicFormFields
              tableKey="results"
              values={customFields}
              onChange={setCustomFields}
              context={{
                name: selectedStudent?.name || '',
                className: selectedStudent?.className || '',
                rollNo: selectedStudent?.rollNo || '',
                date,
              }}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              {editingId ? 'Update Result' : 'Save Result'}
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {editingId ? 'Cancel Edit' : 'Clear Form'}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Result Register</h2>
          <div className="flex flex-wrap items-center gap-2">
            <SmartSelect
              aria-label="Filter results by class"
              data-testid="results-register-class-filter"
              value={registerClassFilter}
              onChange={(e) => setRegisterClassFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="">All classes</option>
              {availableClasses.map((cls) => (
                <option key={cls} value={cls}>{cls}</option>
              ))}
            </SmartSelect>
            <SmartInput
              type="search"
              aria-label="Search results"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student or exam..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            {(search || registerClassFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setRegisterClassFilter('');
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
                    'Exam Results Register',
                    ['ID', 'Student', 'Class', 'Exam', 'Marks', '%', 'Grade', 'Date'],
                    filteredResults.map((r) => {
                      const st = db.students.find((s) => s.id === r.studentId);
                      const ex = db.exams.find((e) => e.id === r.examId);
                      const pct = r.totalMarks > 0 ? ((100 * r.marks) / r.totalMarks).toFixed(1) : '0.0';
                      return [
                        r.id,
                        st?.name || 'Unknown',
                        st?.className || '—',
                        ex?.name || r.examId,
                        `${r.marks} / ${r.totalMarks}`,
                        `${pct}%`,
                        r.grade || gradeFromPct(Number(pct)),
                        r.date || '—',
                      ];
                    }),
                    true
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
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
                <th className="px-3 py-2 font-semibold">ID</th>
                <th className="px-3 py-2 font-semibold">Student</th>
                <th className="px-3 py-2 font-semibold">Exam</th>
                <th className="px-3 py-2 text-right font-semibold">Marks</th>
                <th className="px-3 py-2 text-right font-semibold">%</th>
                <th className="px-3 py-2 font-semibold">Grade</th>
                <th className="px-3 py-2 font-semibold">Result</th>
                <th className="px-3 py-2 font-semibold">Date</th>
                <DynamicTableHeaders tableKey="results" thClassName="px-3 py-2 font-semibold" />
                <th className="px-3 py-2 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredResults.map((r) => {
                const st = db.students.find((s) => s.id === r.studentId);
                const ex = db.exams.find((e) => e.id === r.examId);
                const pct = r.totalMarks > 0 ? (100 * r.marks) / r.totalMarks : 0;
                const g = r.grade || gradeFromPct(pct);
                return (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono-num text-slate-600">{r.id}</td>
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
                    <td className="px-3 py-2">{ex ? `${ex.name} (${ex.className})` : 'Exam'}</td>
                    <td className="px-3 py-2 text-right font-mono-num">{r.marks} / {r.totalMarks}</td>
                    <td className="px-3 py-2 text-right font-mono-num">{pct.toFixed(1)}%</td>
                    <td className="px-3 py-2 font-bold">{g}</td>
                    <td className={`px-3 py-2 font-semibold ${g === 'F' ? 'text-red-600' : 'text-emerald-700'}`}>
                      {g === 'F' ? 'Fail' : 'Pass'}
                    </td>
                    <td className="px-3 py-2 font-mono-num">{r.date || '—'}</td>
                    <DynamicTableCells tableKey="results" customFields={r.customFields} />
                    <td className="px-3 py-2">
                      <div className="flex gap-1.5">
                        {canEdit && canEditExisting && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(r.id);
                              setStudentId(r.studentId);
                              setExamId(r.examId);
                              setDate(r.date || todayISO());
                              setSubjectMarks(r.subjectMarks || []);
                              setCustomFields(r.customFields || {});
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold"
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenSwatDmc(r)}
                          className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                        >
                          <Award className="h-3 w-3" />
                          {levelFeatures.dmcShortLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => onPrintResultCard(r)}
                          aria-label={`Print result card for ${st?.name || r.id}`}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold shrink-0"
                        >
                          <Printer className="inline h-3 w-3" />
                        </button>
                        {onDownloadPdf && (
                          <button
                            type="button"
                            onClick={() => onDownloadPdf(r)}
                            aria-label={`Download PDF for ${st?.name || r.id}`}
                            title="Download Result PDF"
                            className="rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 shrink-0"
                          >
                            <FileText className="inline h-3 w-3" />
                          </button>
                        )}
                        {canDel && (
                          <button
                            type="button"
                            onClick={() => onDeleteResult(r.id)}
                            aria-label={`Delete result ${r.id}`}
                            className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
                          >
                            <Trash2 className="inline h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredResults.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-slate-500">No results recorded.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Merit Leaderboard (4.0 GPA shown only for College / University / All) */}
      <div
        data-testid="results-merit-leaderboard"
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Trophy className="h-4 w-4 text-amber-500" />
              {levelFeatures.meritHeading}
            </h2>
            <p className="text-xs text-slate-500">
              {levelFeatures.meritSubtitle}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SmartSelect
              aria-label="Filter merit leaderboard by class"
              value={meritClassFilter}
              onChange={(e) => setMeritClassFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Classes</option>
              {Array.from(new Set(visStudents.map((s) => s.className))).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </SmartSelect>
            <SmartSelect
              aria-label="Filter merit leaderboard by exam"
              value={meritExamFilter}
              onChange={(e) => setMeritExamFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Exams Combined</option>
              {visExams.map((ex) => (
                <option key={ex.id} value={ex.id}>{ex.name} ({ex.className})</option>
              ))}
            </SmartSelect>
            {onPrintTable && meritLeaderboard.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onPrintTable(
                    `${levelFeatures.meritHeading}${meritClassFilter ? ` — ${meritClassFilter}` : ''}`,
                    levelFeatures.showGpa
                      ? ['Rank', 'Roll No', 'Student', levelFeatures.classLabel, 'Exam', 'Marks', '%', 'Grade', 'GPA (4.0)', 'Result']
                      : ['Rank', 'Roll No', 'Student', levelFeatures.classLabel, 'Exam', 'Marks', '%', 'Grade', 'Result'],
                    meritLeaderboard.map((row) =>
                      levelFeatures.showGpa
                        ? [
                            `#${row.rank}`,
                            row.rollNo,
                            row.studentName,
                            row.className,
                            row.examLabel,
                            `${row.obtained}/${row.total}`,
                            `${row.pct.toFixed(1)}%`,
                            row.grade,
                            row.gpa.toFixed(1),
                            row.passed ? 'Pass' : 'Fail',
                          ]
                        : [
                            `#${row.rank}`,
                            row.rollNo,
                            row.studentName,
                            row.className,
                            row.examLabel,
                            `${row.obtained}/${row.total}`,
                            `${row.pct.toFixed(1)}%`,
                            row.grade,
                            row.passed ? 'Pass' : 'Fail',
                          ]
                    ),
                    true
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" /> Print Merit List
              </button>
            )}
          </div>
        </div>

        {meritLeaderboard.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {meritLeaderboard.slice(0, 3).map((top, idx) => (
              <div
                key={top.studentId}
                className={`rounded-xl border p-3.5 ${
                  idx === 0
                    ? 'border-amber-300 bg-amber-50/70'
                    : idx === 1
                    ? 'border-slate-300 bg-slate-50'
                    : 'border-orange-200 bg-orange-50/50'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono-num font-bold text-slate-900">Position #{top.rank}</span>
                  {levelFeatures.showGpa ? (
                    <span className="font-mono-num font-bold text-blue-700">GPA {top.gpa.toFixed(1)}</span>
                  ) : (
                    <span className="font-mono-num font-bold text-blue-700">{top.pct.toFixed(1)}%</span>
                  )}
                </div>
                <div className="mt-1 truncate text-sm font-bold text-slate-900">{top.studentName}</div>
                <div className="text-[11px] text-slate-600">
                  {top.className} · Roll {top.rollNo}
                </div>
                <div className="mt-1.5 font-mono-num text-xs font-semibold text-emerald-700">
                  {top.obtained}/{top.total} ({top.pct.toFixed(1)}% · Grade {top.grade})
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Rank</th>
                <th className="px-3 py-2 font-semibold">Roll No</th>
                <th className="px-3 py-2 font-semibold">Student</th>
                <th className="px-3 py-2 font-semibold">{levelFeatures.classLabel}</th>
                <th className="px-3 py-2 font-semibold">Scope</th>
                <th className="px-3 py-2 text-right font-semibold">Marks</th>
                <th className="px-3 py-2 text-right font-semibold">%</th>
                <th className="px-3 py-2 font-semibold">Grade</th>
                {levelFeatures.showGpa && (
                  <th className="px-3 py-2 text-right font-semibold">GPA (4.0)</th>
                )}
                <th className="px-3 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {meritLeaderboard.map((row) => (
                <tr key={row.studentId} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-mono-num font-bold text-blue-700">#{row.rank}</td>
                  <td className="px-3 py-2 font-mono-num text-slate-600">{row.rollNo}</td>
                  <td className="px-3 py-2 font-semibold text-slate-900">{row.studentName}</td>
                  <td className="px-3 py-2 text-slate-600">{row.className}</td>
                  <td className="px-3 py-2 text-slate-600">{row.examLabel}</td>
                  <td className="px-3 py-2 text-right font-mono-num">
                    {row.obtained}/{row.total}
                  </td>
                  <td className="px-3 py-2 text-right font-mono-num font-semibold">{row.pct.toFixed(1)}%</td>
                  <td className="px-3 py-2 font-bold">{row.grade}</td>
                  {levelFeatures.showGpa && (
                    <td className="px-3 py-2 text-right font-mono-num font-bold text-indigo-700">
                      {row.gpa.toFixed(1)}
                    </td>
                  )}
                  <td className={`px-3 py-2 font-semibold ${row.passed ? 'text-emerald-700' : 'text-red-600'}`}>
                    {row.passed ? 'Pass' : 'Fail'}
                  </td>
                </tr>
              ))}
              {meritLeaderboard.length === 0 && (
                <tr>
                  <td colSpan={levelFeatures.showGpa ? 10 : 9} className="px-3 py-6 text-center text-slate-500">
                    Record exam results to generate {levelFeatures.showGpa ? 'Merit Rankings & GPA' : 'Class Merit'} standings.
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
