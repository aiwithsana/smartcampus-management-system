import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookMarked,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  FileBadge,
  HeartHandshake,
  IdCard,
  ListChecks,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  AcademicEvent,
  AcademyDB,
  BehaviorNote,
  CustomFieldsMap,
  HomeworkAssignment,
  InstitutionLevel,
  IssuedCertificate,
  LibraryBook,
  LibraryIssue,
  SyllabusUnit,
  TableSchemaKey,
  UserAccount,
} from '../types/academy';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import { academicYear, canUser, getEducationLevelFeatures, todayISO, uid, visibleExamsForUser, visibleStudentsForUser } from '../utils/academyLogic';
import { computeSyllabusSummary } from '../utils/academicsExtras';
import {
  formatDynamicFieldValue,
  sanitizeCustomFieldsForRecord,
  validateRequiredCustomFields,
} from '../utils/dynamicFields';
import type { PrintPayload } from './PrintView';
import {
  DynamicFormFields,
  DynamicTableCells,
  DynamicTableHeaders,
  TableFieldsManagerButton,
} from './DynamicFieldsBar';
import { SmartInput, SmartSelect, SmartTextarea } from './SmartFields';

interface AcademicsHubSectionProps {
  db: AcademyDB;
  user: UserAccount;
  institutionScope?: InstitutionLevel;
  onUpdateDb: (updater: (prev: AcademyDB) => AcademyDB) => void;
  onPrintTable: (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => void;
  onPrintPayload?: (payload: PrintPayload) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type HubTab = 'homework' | 'syllabus' | 'cards' | 'library' | 'behavior' | 'certificates' | 'calendar';

export const AcademicsHubSection: React.FC<AcademicsHubSectionProps> = ({
  db,
  user,
  institutionScope,
  onUpdateDb,
  onPrintTable,
  onPrintPayload,
  onToast,
}) => {
  const dynamicCtx = useDynamicSchemaOptional();
  const isStudent = user.role === 'student';
  const canEditAcademics = canUser(user, 'editExamsResults') || user.role === 'director' || user.role === 'admin';
  const canManage = user.role === 'director' || user.role === 'admin' || user.role === 'operator' || user.role === 'teacher';
  const academyName = db.securityConfig?.academyName || 'SmartCampus';
  const effectiveLevel = institutionScope || db.securityConfig?.institutionLevel || 'all';
  const levelFeatures = useMemo(() => getEducationLevelFeatures(effectiveLevel), [effectiveLevel]);

  const [tab, setTab] = useState<HubTab>('homework');
  const visStudents = useMemo(() => visibleStudentsForUser(db, user), [db, user]);
  const visExams = useMemo(() => visibleExamsForUser(db, user), [db, user]);

  // Homework state
  const [hwTitle, setHwTitle] = useState('');
  const [hwClass, setHwClass] = useState(db.classes[0] || '');
  const [hwSubject, setHwSubject] = useState('');
  const [hwDue, setHwDue] = useState(todayISO(new Date(Date.now() + 5 * 86400000)));
  const [hwPoints, setHwPoints] = useState('20');
  const [hwDesc, setHwDesc] = useState('');
  const [hwCustomFields, setHwCustomFields] = useState<CustomFieldsMap>({});

  // Syllabus Tracker state
  const [sylClass, setSylClass] = useState(db.classes[0] || '');
  const [sylFilterClass, setSylFilterClass] = useState('');
  const [sylSubject, setSylSubject] = useState('');
  const [sylTitle, setSylTitle] = useState('');
  const [sylChapters, setSylChapters] = useState('');
  const [sylTargetDate, setSylTargetDate] = useState(todayISO(new Date(Date.now() + 21 * 86400000)));
  const [sylCustomFields, setSylCustomFields] = useState<CustomFieldsMap>({});

  // Photo ID & Admit Cards state
  const [cardTarget, setCardTarget] = useState<'students' | 'staff'>('students');
  const [cardClassFilter, setCardClassFilter] = useState('');
  const [admitExamId, setAdmitExamId] = useState(visExams[0]?.id || '');

  // Library state
  const [bkTitle, setBkTitle] = useState('');
  const [bkAuthor, setBkAuthor] = useState('');
  const [bkIsbn, setBkIsbn] = useState('');
  const [bkCategory, setBkCategory] = useState('Science');
  const [bkCopies, setBkCopies] = useState('5');
  const [bookCustomFields, setBookCustomFields] = useState<CustomFieldsMap>({});
  const [issueBookId, setIssueBookId] = useState('');
  const [issueStudentId, setIssueStudentId] = useState(visStudents[0]?.id || '');
  const [issueDueDate, setIssueDueDate] = useState(todayISO(new Date(Date.now() + 14 * 86400000)));
  const [issueCustomFields, setIssueCustomFields] = useState<CustomFieldsMap>({});

  // Behavior state
  const [bhvStudentId, setBhvStudentId] = useState(visStudents[0]?.id || '');
  const [bhvKind, setBhvKind] = useState<BehaviorNote['kind']>('Merit');
  const [bhvPoints, setBhvPoints] = useState('10');
  const [bhvTitle, setBhvTitle] = useState('');
  const [bhvNotes, setBhvNotes] = useState('');
  const [bhvCustomFields, setBhvCustomFields] = useState<CustomFieldsMap>({});

  // Certificates state
  const [certStudentId, setCertStudentId] = useState(visStudents[0]?.id || '');
  const [certType, setCertType] = useState<IssuedCertificate['certType']>('Character Certificate');
  const [certRemarks, setCertRemarks] = useState(
    'Consistently demonstrated exemplary discipline, regular attendance, and dedication to studies.'
  );
  const [certCustomFields, setCertCustomFields] = useState<CustomFieldsMap>({});

  // Calendar events state
  const [evtTitle, setEvtTitle] = useState('');
  const [evtDate, setEvtDate] = useState(todayISO());
  const [evtCategory, setEvtCategory] = useState<AcademicEvent['category']>(() =>
    levelFeatures.showPtmOption ? 'PTM' : 'Exam'
  );
  const [evtAudience, setEvtAudience] = useState<AcademicEvent['audience']>('All');
  const [evtDesc, setEvtDesc] = useState('');
  const [evtCustomFields, setEvtCustomFields] = useState<CustomFieldsMap>({});

  useEffect(() => {
    if (!levelFeatures.showPtmOption) {
      if (evtCategory === 'PTM') setEvtCategory('Exam');
      if (evtAudience === 'Parents') setEvtAudience('All');
    }
  }, [levelFeatures.showPtmOption, evtCategory, evtAudience]);

  useEffect(() => {
    if (db.classes.length > 0) {
      if (!hwClass || !db.classes.includes(hwClass)) setHwClass(db.classes[0]);
      if (!sylClass || !db.classes.includes(sylClass)) setSylClass(db.classes[0]);
    }
  }, [db.classes, hwClass, sylClass]);

  useEffect(() => {
    if (visExams.length > 0 && !visExams.some((e) => e.id === admitExamId)) {
      setAdmitExamId(visExams[0].id);
    }
  }, [visExams, admitExamId]);

  useEffect(() => {
    if (visStudents.length > 0) {
      if (!visStudents.some((s) => s.id === issueStudentId)) setIssueStudentId(visStudents[0].id);
      if (!visStudents.some((s) => s.id === bhvStudentId)) setBhvStudentId(visStudents[0].id);
      if (!visStudents.some((s) => s.id === certStudentId)) setCertStudentId(visStudents[0].id);
    }
  }, [visStudents, issueStudentId, bhvStudentId, certStudentId]);

  const assignments = db.homeworkAssignments || [];
  const syllabusUnits = db.syllabusUnits || [];
  const books = db.libraryBooks || [];
  const issues = db.libraryIssues || [];
  const behaviors = db.behaviorNotes || [];
  const events = db.academicEvents || [];
  const certificates = db.issuedCertificates || [];

  const syllabusSummary = useMemo(
    () => computeSyllabusSummary(syllabusUnits, sylFilterClass),
    [syllabusUnits, sylFilterClass]
  );

  const cardStudents = useMemo(
    () =>
      cardClassFilter
        ? visStudents.filter((s) => s.className === cardClassFilter)
        : visStudents,
    [visStudents, cardClassFilter]
  );

  const selectedAdmitExam = useMemo(
    () => visExams.find((e) => e.id === admitExamId) || visExams[0] || null,
    [visExams, admitExamId]
  );

  const admitStudents = useMemo(() => {
    if (!selectedAdmitExam) return [];
    const matched = visStudents.filter((s) => s.className === selectedAdmitExam.className);
    return matched.length > 0 ? matched : visStudents;
  }, [visStudents, selectedAdmitExam]);

  const certStudent = useMemo(
    () => visStudents.find((s) => s.id === certStudentId) || visStudents[0] || null,
    [visStudents, certStudentId]
  );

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

  const handleCreateHomework = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hwTitle.trim() || !hwClass || !hwSubject.trim()) {
      onToast('Enter assignment title, class, and subject.', 'error');
      return;
    }
    const cfErr = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('homeworkAssignments') || [],
      hwCustomFields
    );
    if (cfErr) {
      onToast(cfErr, 'error');
      return;
    }
    const item: HomeworkAssignment = {
      id: uid('HW'),
      title: hwTitle.trim(),
      className: hwClass,
      subject: hwSubject.trim(),
      dueDate: hwDue || todayISO(),
      maxPoints: Math.max(1, Number(hwPoints) || 20),
      description: hwDesc.trim(),
      status: 'Active',
      teacherName: user.name,
      submittedStudentIds: [],
      createdAt: todayISO(),
      customFields: sanitizeCustomFieldsForRecord(hwCustomFields),
    };
    onUpdateDb((prev) => ({
      ...prev,
      homeworkAssignments: [item, ...(prev.homeworkAssignments || [])],
    }));
    setHwTitle('');
    setHwSubject('');
    setHwDesc('');
    setHwCustomFields({});
    onToast(`${levelFeatures.homeworkTabLabel} published.`);
  };

  const handleToggleSubmission = (hwId: string, studentId: string) => {
    onUpdateDb((prev) => ({
      ...prev,
      homeworkAssignments: (prev.homeworkAssignments || []).map((hw) => {
        if (hw.id !== hwId) return hw;
        const exists = hw.submittedStudentIds.includes(studentId);
        return {
          ...hw,
          submittedStudentIds: exists
            ? hw.submittedStudentIds.filter((id) => id !== studentId)
            : [...hw.submittedStudentIds, studentId],
        };
      }),
    }));
  };

  const handleAddBook = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bkTitle.trim() || !bkAuthor.trim()) {
      onToast('Enter book title and author.', 'error');
      return;
    }
    const cfErr = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('libraryBooks') || [],
      bookCustomFields
    );
    if (cfErr) {
      onToast(cfErr, 'error');
      return;
    }
    const copies = Math.max(1, Number(bkCopies) || 1);
    const book: LibraryBook = {
      id: uid('BK'),
      isbn: bkIsbn.trim() || 'ISBN-' + Date.now().toString().slice(-6),
      title: bkTitle.trim(),
      author: bkAuthor.trim(),
      category: bkCategory,
      totalCopies: copies,
      availableCopies: copies,
      customFields: sanitizeCustomFieldsForRecord(bookCustomFields),
    };
    onUpdateDb((prev) => ({
      ...prev,
      libraryBooks: [book, ...(prev.libraryBooks || [])],
    }));
    setBkTitle('');
    setBkAuthor('');
    setBkIsbn('');
    setBookCustomFields({});
    onToast('Book added to campus digital library.');
  };

  const handleIssueBook = (e: React.FormEvent) => {
    e.preventDefault();
    const book = books.find((b) => b.id === (issueBookId || books[0]?.id));
    const student = visStudents.find((s) => s.id === (issueStudentId || visStudents[0]?.id));
    if (!book || !student) {
      onToast('Select both an available book and a student.', 'error');
      return;
    }
    if (book.availableCopies <= 0) {
      onToast('No copies of this book are currently available.', 'error');
      return;
    }
    const cfErr = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('libraryIssues') || [],
      issueCustomFields
    );
    if (cfErr) {
      onToast(cfErr, 'error');
      return;
    }
    const rec: LibraryIssue = {
      id: uid('ISS'),
      bookId: book.id,
      bookTitle: book.title,
      studentId: student.id,
      studentName: student.name,
      className: student.className,
      issuedDate: todayISO(),
      dueDate: issueDueDate || todayISO(),
      status: 'Issued',
      customFields: sanitizeCustomFieldsForRecord(issueCustomFields),
    };
    onUpdateDb((prev) => ({
      ...prev,
      libraryBooks: (prev.libraryBooks || []).map((b) =>
        b.id === book.id ? { ...b, availableCopies: Math.max(0, b.availableCopies - 1) } : b
      ),
      libraryIssues: [rec, ...(prev.libraryIssues || [])],
    }));
    setIssueCustomFields({});
    onToast(`Issued "${book.title}" to ${student.name}.`);
  };

  const handleReturnBook = (issueId: string) => {
    const issue = issues.find((i) => i.id === issueId);
    if (!issue || issue.status === 'Returned') return;
    onUpdateDb((prev) => ({
      ...prev,
      libraryIssues: (prev.libraryIssues || []).map((i) =>
        i.id === issueId ? { ...i, status: 'Returned', returnedDate: todayISO() } : i
      ),
      libraryBooks: (prev.libraryBooks || []).map((b) =>
        b.id === issue.bookId
          ? { ...b, availableCopies: Math.min(b.totalCopies, b.availableCopies + 1) }
          : b
      ),
    }));
    onToast('Book marked as returned.');
  };

  const handleAddBehavior = (e: React.FormEvent) => {
    e.preventDefault();
    const stu = visStudents.find((s) => s.id === (bhvStudentId || visStudents[0]?.id));
    if (!stu || !bhvTitle.trim()) {
      onToast('Select a student and enter a title.', 'error');
      return;
    }
    const cfErr = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('behaviorNotes') || [],
      bhvCustomFields
    );
    if (cfErr) {
      onToast(cfErr, 'error');
      return;
    }
    const pts = Math.abs(Number(bhvPoints) || 5);
    const note: BehaviorNote = {
      id: uid('BHV'),
      studentId: stu.id,
      studentName: stu.name,
      className: stu.className,
      date: todayISO(),
      kind: bhvKind,
      points: bhvKind === 'Merit' ? pts : bhvKind === 'Warning' ? -pts : 0,
      title: bhvTitle.trim(),
      notes: bhvNotes.trim(),
      recordedBy: user.name,
      customFields: sanitizeCustomFieldsForRecord(bhvCustomFields),
    };
    onUpdateDb((prev) => ({
      ...prev,
      behaviorNotes: [note, ...(prev.behaviorNotes || [])],
    }));
    setBhvTitle('');
    setBhvNotes('');
    setBhvCustomFields({});
    onToast(`${bhvKind} entry logged for ${stu.name}.`);
  };

  const handleIssueCertificate = () => {
    if (!certStudent) {
      onToast('Select a student first.', 'error');
      return;
    }
    const cfErr = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('issuedCertificates') || [],
      certCustomFields
    );
    if (cfErr) {
      onToast(cfErr, 'error');
      return;
    }
    const cert: IssuedCertificate = {
      id: uid('CERT'),
      studentId: certStudent.id,
      studentName: certStudent.name,
      className: certStudent.className,
      certType,
      issueDate: todayISO(),
      serialNo: `BFA-${academicYear().slice(0, 4)}-${String(certificates.length + 101)}`,
      remarks: certRemarks.trim(),
      customFields: sanitizeCustomFieldsForRecord(certCustomFields),
    };
    onUpdateDb((prev) => ({
      ...prev,
      issuedCertificates: [cert, ...(prev.issuedCertificates || [])],
    }));
    setCertCustomFields({});
    onToast(`${certType} issued for ${certStudent.name} (${cert.serialNo}).`);
  };

  const handleAddEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!evtTitle.trim() || !evtDate) {
      onToast('Enter event title and date.', 'error');
      return;
    }
    const cfErr = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('academicEvents') || [],
      evtCustomFields
    );
    if (cfErr) {
      onToast(cfErr, 'error');
      return;
    }
    const evt: AcademicEvent = {
      id: uid('EVT'),
      title: evtTitle.trim(),
      date: evtDate,
      category: evtCategory,
      audience: evtAudience,
      description: evtDesc.trim(),
      customFields: sanitizeCustomFieldsForRecord(evtCustomFields),
    };
    onUpdateDb((prev) => ({
      ...prev,
      academicEvents: [evt, ...(prev.academicEvents || [])].sort((a, b) => a.date.localeCompare(b.date)),
    }));
    setEvtTitle('');
    setEvtDesc('');
    setEvtCustomFields({});
    onToast('Event added to Academic Calendar.');
  };

  const handleCreateSyllabus = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sylClass || !sylSubject.trim() || !sylTitle.trim()) {
      onToast('Enter class, subject, and unit title.', 'error');
      return;
    }
    const cfErr = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('syllabusUnits') || [],
      sylCustomFields
    );
    if (cfErr) {
      onToast(cfErr, 'error');
      return;
    }
    const unit: SyllabusUnit = {
      id: uid('SYL'),
      className: sylClass,
      subject: sylSubject.trim(),
      unitTitle: sylTitle.trim(),
      chapters: sylChapters.trim() || 'Unit 1',
      targetDate: sylTargetDate || todayISO(),
      completedPct: 0,
      status: 'Not Started',
      teacherName: user.name,
      updatedAt: todayISO(),
      customFields: sanitizeCustomFieldsForRecord(sylCustomFields),
    };
    onUpdateDb((prev) => ({
      ...prev,
      syllabusUnits: [unit, ...(prev.syllabusUnits || [])],
    }));
    setSylSubject('');
    setSylTitle('');
    setSylChapters('');
    setSylCustomFields({});
    onToast('Curriculum unit added to Syllabus Tracker.');
  };

  const handleUpdateSyllabusPct = (unitId: string, pct: number) => {
    const clean = Math.max(0, Math.min(100, Math.round(pct)));
    const nextStatus: SyllabusUnit['status'] =
      clean >= 100 ? 'Completed' : clean > 0 ? 'In Progress' : 'Not Started';
    onUpdateDb((prev) => ({
      ...prev,
      syllabusUnits: (prev.syllabusUnits || []).map((u) =>
        u.id === unitId ? { ...u, completedPct: clean, status: nextStatus, updatedAt: todayISO() } : u
      ),
    }));
  };

  return (
    <div className="space-y-6 bfa-view-enter" data-testid="academics-hub-section">
      {/* Header & Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              {levelFeatures.level === 'university'
                ? 'University Academic Hub'
                : levelFeatures.level === 'college'
                ? 'College Academic Hub'
                : 'Complete Schooling Hub'}{' '}
              · LMS, Syllabus, ID Cards &amp; Library ($0 Free)
            </h1>
            <p className="text-xs text-slate-500">
              All core educational tools included free forever: {levelFeatures.homeworkTabLabel}, Curriculum Syllabus Tracker, Printable Photo ID &amp; {!levelFeatures.showSwatBoardDmc ? 'Semester Exam Permits' : 'Exam Admit Cards'}, Digital Library, Merit Log, Certificates, and Calendar.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono-num text-xs text-slate-600">
            <span>{assignments.length} Assignments</span>
            <span>·</span>
            <span>{syllabusUnits.length} Syllabus Units</span>
            <span>·</span>
            <span>{books.length} Books</span>
            {tab === 'homework' && (
              <TableFieldsManagerButton tableKey="homeworkAssignments" tableLabel={levelFeatures.homeworkTabLabel} />
            )}
            {tab === 'syllabus' && (
              <TableFieldsManagerButton tableKey="syllabusUnits" tableLabel="Syllabus Units" />
            )}
            {tab === 'library' && (
              <>
                <TableFieldsManagerButton tableKey="libraryBooks" tableLabel="Library Books" compact />
                <TableFieldsManagerButton tableKey="libraryIssues" tableLabel="Book Issues" compact />
              </>
            )}
            {tab === 'behavior' && (
              <TableFieldsManagerButton tableKey="behaviorNotes" tableLabel="Merit & Behavior" />
            )}
            {tab === 'certificates' && (
              <TableFieldsManagerButton
                tableKey="issuedCertificates"
                tableLabel={!levelFeatures.showSwatBoardDmc ? 'Certificates & Migration' : 'Certificates & TC'}
              />
            )}
            {tab === 'calendar' && (
              <TableFieldsManagerButton tableKey="academicEvents" tableLabel="Academic Calendar" />
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-4">
          {(
            [
              { id: 'homework', label: levelFeatures.homeworkTabLabel, icon: <ClipboardCheck className="h-3.5 w-3.5" /> },
              { id: 'syllabus', label: !levelFeatures.showSwatBoardDmc ? 'Course Syllabus' : 'Syllabus & Curriculum', icon: <ListChecks className="h-3.5 w-3.5" /> },
              { id: 'cards', label: !levelFeatures.showSwatBoardDmc ? 'ID & Exam Slips' : 'ID & Admit Cards', icon: <IdCard className="h-3.5 w-3.5" /> },
              { id: 'library', label: 'Digital Library', icon: <BookMarked className="h-3.5 w-3.5" /> },
              { id: 'behavior', label: 'Merit & Counseling', icon: <HeartHandshake className="h-3.5 w-3.5" /> },
              { id: 'certificates', label: !levelFeatures.showSwatBoardDmc ? 'Certificates & Migration' : 'Certificates & TC', icon: <FileBadge className="h-3.5 w-3.5" /> },
              { id: 'calendar', label: 'Academic Calendar', icon: <Calendar className="h-3.5 w-3.5" /> },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`hub-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: HOMEWORK & LMS */}
      {tab === 'homework' && (
        <div className="space-y-5">
          {canEditAcademics && (
            <form onSubmit={handleCreateHomework} className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-bold text-slate-900">Assign {levelFeatures.homeworkTabLabel} Task</h2>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="hwTitle" className="mb-1 block text-xs font-semibold text-slate-700">
                    Assignment Title *
                  </label>
                  <SmartInput
                    id="hwTitle"
                    value={hwTitle}
                    onChange={(e) => setHwTitle(e.target.value)}
                    placeholder="e.g. Chapter 5 Exercises"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="hwClass" className="mb-1 block text-xs font-semibold text-slate-700">
                    Class / Course *
                  </label>
                  <SmartSelect
                    id="hwClass"
                    value={hwClass}
                    onChange={(e) => setHwClass(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  >
                    {db.classes.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </SmartSelect>
                </div>
                <div>
                  <label htmlFor="hwSubject" className="mb-1 block text-xs font-semibold text-slate-700">
                    Subject *
                  </label>
                  <SmartInput
                    id="hwSubject"
                    value={hwSubject}
                    onChange={(e) => setHwSubject(e.target.value)}
                    placeholder="Mathematics, English..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="hwDue" className="mb-1 block text-xs font-semibold text-slate-700">
                      Due Date
                    </label>
                    <SmartInput
                      id="hwDue"
                      type="date"
                      value={hwDue}
                      onChange={(e) => setHwDue(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="hwPoints" className="mb-1 block text-xs font-semibold text-slate-700">
                      Points
                    </label>
                    <SmartInput
                      id="hwPoints"
                      type="number"
                      value={hwPoints}
                      onChange={(e) => setHwPoints(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono-num"
                    />
                  </div>
                </div>
              </div>
              <div className="mt-3">
                <label htmlFor="hwDesc" className="mb-1 block text-xs font-semibold text-slate-700">
                  Instructions
                </label>
                <SmartInput
                  id="hwDesc"
                  value={hwDesc}
                  onChange={(e) => setHwDesc(e.target.value)}
                  placeholder="Reading pages, lab work, or submission format..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="mt-3">
                <DynamicFormFields
                  tableKey="homeworkAssignments"
                  values={hwCustomFields}
                  onChange={setHwCustomFields}
                  context={{ name: hwTitle, className: hwClass }}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" /> Publish Assignment
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHwTitle('');
                    setHwSubject('');
                    setHwDesc('');
                    setHwCustomFields({});
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Clear Form
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {assignments.map((hw) => {
              const classStudents = visStudents.filter((s) => s.className === hw.className);
              return (
                <div key={hw.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-slate-900">{hw.title}</div>
                      <div className="text-xs text-slate-500">
                        {hw.className} · {hw.subject} · Due <span className="font-mono-num">{hw.dueDate}</span> ·{' '}
                        <span className="font-mono-num">{hw.maxPoints} pts</span>
                      </div>
                    </div>
                    {canEditAcademics && (
                      <button
                        type="button"
                        aria-label={`Delete assignment ${hw.title}`}
                        onClick={() =>
                          onUpdateDb((prev) => ({
                            ...prev,
                            homeworkAssignments: (prev.homeworkAssignments || []).filter((x) => x.id !== hw.id),
                          }))
                        }
                        className="rounded border border-red-200 bg-red-50 p-1 text-red-600 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {hw.description && <p className="text-xs text-slate-600">{hw.description}</p>}
                  {renderCardCustomBadges('homeworkAssignments', hw.customFields)}
                  <div className="border-t border-slate-100 pt-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                      <span>Submissions ({hw.submittedStudentIds.length}/{classStudents.length})</span>
                      <span>Teacher: {hw.teacherName}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {classStudents.map((stu) => {
                        const done = hw.submittedStudentIds.includes(stu.id);
                        return (
                          <button
                            key={stu.id}
                            type="button"
                            disabled={isStudent && stu.id !== user.studentId}
                            onClick={() => handleToggleSubmission(hw.id, stu.id)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${
                              done
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            {stu.name}
                          </button>
                        );
                      })}
                      {classStudents.length === 0 && (
                        <span className="text-[11px] text-slate-400">No students currently enrolled in {hw.className}.</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            {assignments.length === 0 && (
              <div className="col-span-full rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                No {levelFeatures.homeworkTabLabel.toLowerCase()} published yet.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: CURRICULUM & SYLLABUS TRACKER */}
      {tab === 'syllabus' && (
        <div className="space-y-5" data-testid="hub-syllabus-panel">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-semibold text-slate-500">Total Syllabus Units</div>
              <div className="mt-1 font-mono-num text-2xl font-bold text-slate-900">{syllabusSummary.totalUnits}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-semibold text-slate-500">Completed</div>
              <div className="mt-1 font-mono-num text-2xl font-bold text-emerald-700">{syllabusSummary.completedUnits}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-semibold text-slate-500">In Progress</div>
              <div className="mt-1 font-mono-num text-2xl font-bold text-blue-700">{syllabusSummary.inProgressUnits}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-semibold text-slate-500">Overall Coverage</div>
              <div className="mt-1 font-mono-num text-2xl font-bold text-indigo-700">{syllabusSummary.avgCompletionPct}%</div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-indigo-600"
                  style={{ width: `${syllabusSummary.avgCompletionPct}%` }}
                />
              </div>
            </div>
          </div>

          {canEditAcademics && (
            <form onSubmit={handleCreateSyllabus} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">Add Curriculum / Lesson Plan Unit</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <SmartSelect
                  aria-label="Syllabus class"
                  value={sylClass}
                  onChange={(e) => setSylClass(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  {db.classes.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </SmartSelect>
                <SmartInput
                  aria-label="Syllabus subject"
                  value={sylSubject}
                  onChange={(e) => setSylSubject(e.target.value)}
                  placeholder="Subject (e.g. Physics) *"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <SmartInput
                  aria-label="Syllabus unit title"
                  value={sylTitle}
                  onChange={(e) => setSylTitle(e.target.value)}
                  placeholder="Unit / Topic Title *"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <SmartInput
                  aria-label="Syllabus chapters"
                  value={sylChapters}
                  onChange={(e) => setSylChapters(e.target.value)}
                  placeholder="Chapters (e.g. Ch 1–4)"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <SmartInput
                  aria-label="Target completion date"
                  type="date"
                  value={sylTargetDate}
                  onChange={(e) => setSylTargetDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <DynamicFormFields
                tableKey="syllabusUnits"
                values={sylCustomFields}
                onChange={setSylCustomFields}
                context={{ name: sylTitle, className: sylClass }}
              />
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Syllabus Unit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSylSubject('');
                    setSylTitle('');
                    setSylChapters('');
                    setSylCustomFields({});
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Clear Form
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Class Syllabus &amp; Lesson Progress</h3>
              <div className="flex flex-wrap items-center gap-2">
                <SmartSelect
                  aria-label="Filter syllabus by class"
                  value={sylFilterClass}
                  onChange={(e) => setSylFilterClass(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">All Classes</option>
                  {db.classes.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </SmartSelect>
                <button
                  type="button"
                  onClick={() =>
                    onPrintTable(
                      `Curriculum Syllabus Report${sylFilterClass ? ` — ${sylFilterClass}` : ''}`,
                      ['Class', 'Subject', 'Unit Title', 'Chapters', 'Target Date', 'Completion', 'Status', 'Teacher'],
                      syllabusUnits
                        .filter((u) => !sylFilterClass || u.className === sylFilterClass)
                        .map((u) => [
                          u.className,
                          u.subject,
                          u.unitTitle,
                          u.chapters,
                          u.targetDate,
                          `${u.completedPct}%`,
                          u.status,
                          u.teacherName,
                        ]),
                      true
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" /> Print Syllabus
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {syllabusUnits
                .filter((u) => !sylFilterClass || u.className === sylFilterClass)
                .map((u) => (
                  <div key={u.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          {u.unitTitle}{' '}
                          <span className="font-normal text-slate-500">
                            ({u.className} · {u.subject} · {u.chapters})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Target: <span className="font-mono-num">{u.targetDate}</span> · Teacher: {u.teacherName} ·{' '}
                          <span
                            className={`font-semibold ${
                              u.status === 'Completed'
                                ? 'text-emerald-700'
                                : u.status === 'In Progress'
                                ? 'text-blue-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {u.status}
                          </span>
                        </div>
                        {renderCardCustomBadges('syllabusUnits', u.customFields)}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-xs font-bold text-indigo-700">{u.completedPct}%</span>
                        {canEditAcademics && (
                          <button
                            type="button"
                            aria-label={`Delete syllabus unit ${u.unitTitle}`}
                            onClick={() =>
                              onUpdateDb((prev) => ({
                                ...prev,
                                syllabusUnits: (prev.syllabusUnits || []).filter((x) => x.id !== u.id),
                              }))
                            }
                            className="rounded border border-red-200 bg-red-50 p-1 text-red-600 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full ${
                            u.completedPct >= 100 ? 'bg-emerald-600' : 'bg-blue-600'
                          }`}
                          style={{ width: `${u.completedPct}%` }}
                        />
                      </div>
                      {canEditAcademics && (
                        <div className="flex items-center gap-1">
                          {[0, 25, 50, 75, 100].map((step) => (
                            <button
                              key={step}
                              type="button"
                              onClick={() => handleUpdateSyllabusPct(u.id, step)}
                              className={`rounded border px-1.5 py-0.5 font-mono-num text-[10px] font-semibold ${
                                u.completedPct === step
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {step}%
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              {syllabusUnits.length === 0 && (
                <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                  No syllabus units added yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: PRINTABLE PHOTO ID CARDS & EXAM ADMIT CARDS */}
      {tab === 'cards' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2" data-testid="hub-cards-panel">
          {/* Photo ID Cards Generator */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Printable Photo ID Cards</h2>
                <p className="text-xs text-slate-500">
                  Generate session {academicYear()} ID cards for students or faculty &amp; staff
                </p>
              </div>
              {onPrintPayload && (
                <button
                  type="button"
                  data-testid="print-id-cards-btn"
                  disabled={cardTarget === 'students' ? cardStudents.length === 0 : db.staff.length === 0}
                  onClick={() =>
                    onPrintPayload({
                      kind: 'idCards',
                      cardTarget,
                      students: cardStudents,
                      staff: db.staff,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  <Printer className="h-3.5 w-3.5" /> Print ID Cards (
                  {cardTarget === 'students' ? cardStudents.length : db.staff.length})
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <SmartSelect
                aria-label="ID card target group"
                value={cardTarget}
                onChange={(e) => setCardTarget(e.target.value as 'students' | 'staff')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="students">Student Photo ID Cards</option>
                <option value="staff">Staff &amp; Faculty ID Cards</option>
              </SmartSelect>
              {cardTarget === 'students' && (
                <SmartSelect
                  aria-label="Filter ID cards by class"
                  value={cardClassFilter}
                  onChange={(e) => setCardClassFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="">All Classes ({visStudents.length})</option>
                  {Array.from(new Set(visStudents.map((s) => s.className))).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </SmartSelect>
              )}
            </div>

            <div className="space-y-3">
              {cardTarget === 'students'
                ? cardStudents.slice(0, 3).map((s) => (
                    <div key={s.id} className="overflow-hidden rounded-xl border-2 border-blue-900 bg-white shadow-xs">
                      <div className="flex items-center justify-between bg-blue-900 px-3 py-1.5 text-white">
                        <span className="text-[11px] font-bold uppercase tracking-wide">{academyName}</span>
                        <span className="font-mono-num text-[10px]">ROLL {s.rollNo || s.id}</span>
                      </div>
                      <div className="flex items-center gap-3 p-3">
                        {s.photo ? (
                          <img src={s.photo} alt={s.name} className="h-14 w-12 rounded-md border border-slate-300 object-cover" />
                        ) : (
                          <div className="flex h-14 w-12 items-center justify-center rounded-md border border-slate-300 bg-slate-100 text-sm font-bold text-blue-900">
                            {s.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="text-xs text-slate-700 space-y-0.5">
                          <div className="font-bold text-slate-900">{s.name}</div>
                          <div>{levelFeatures.classLabel}: {s.className} · {levelFeatures.guardianLabel}: {s.guardian || '—'}</div>
                          <div className="font-mono-num text-[11px] text-slate-500">
                            Phone: {s.phone || '—'} · Session {academicYear()}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                : db.staff.slice(0, 3).map((m) => (
                    <div key={m.id} className="overflow-hidden rounded-xl border-2 border-slate-900 bg-white shadow-xs">
                      <div className="flex items-center justify-between bg-slate-900 px-3 py-1.5 text-white">
                        <span className="text-[11px] font-bold uppercase tracking-wide">{academyName}</span>
                        <span className="font-mono-num text-[10px]">STAFF {m.id}</span>
                      </div>
                      <div className="flex items-center gap-3 p-3">
                        <div className="flex h-14 w-12 items-center justify-center rounded-md border border-slate-300 bg-slate-100 text-sm font-bold text-slate-800">
                          {m.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="text-xs text-slate-700 space-y-0.5">
                          <div className="font-bold text-slate-900">{m.name}</div>
                          <div>{m.role} · {m.shift} Shift</div>
                          <div className="font-mono-num text-[11px] text-slate-500">
                            Phone: {m.phone || '—'} · CNIC: {m.cnic || '—'}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
            </div>
          </div>

          {/* Exam Admit Cards / Roll Number Slips */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Exam Admit Cards &amp; Roll Slips</h2>
                <p className="text-xs text-slate-500">
                  Official candidate admit slips with subject timetable &amp; invigilator boxes
                </p>
              </div>
              {onPrintPayload && selectedAdmitExam && admitStudents.length > 0 && (
                <button
                  type="button"
                  data-testid="print-admit-cards-btn"
                  onClick={() =>
                    onPrintPayload({
                      kind: 'admitCards',
                      exam: selectedAdmitExam,
                      students: admitStudents,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Printer className="h-3.5 w-3.5" /> Print Admit Slips ({admitStudents.length})
                </button>
              )}
            </div>

            <SmartSelect
              aria-label="Select exam for admit cards"
              value={selectedAdmitExam?.id || ''}
              onChange={(e) => setAdmitExamId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              {visExams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} — {ex.className} ({ex.date})
                </option>
              ))}
              {visExams.length === 0 && <option value="">No exams scheduled yet</option>}
            </SmartSelect>

            {selectedAdmitExam && admitStudents[0] ? (
              <div className="rounded-xl border-2 border-blue-900 bg-slate-50/70 p-4 space-y-2.5">
                <div className="flex items-start justify-between border-b border-blue-800/30 pb-2">
                  <div>
                    <div className="text-xs font-bold uppercase text-blue-900">{academyName}</div>
                    <div className="text-xs font-bold text-slate-800">
                      Admit Card · {selectedAdmitExam.name}
                    </div>
                  </div>
                  <span className="rounded border border-blue-800 bg-blue-50 px-2 py-0.5 font-mono-num text-[11px] font-bold text-blue-900">
                    ROLL {admitStudents[0].rollNo || admitStudents[0].id}
                  </span>
                </div>
                <div className="text-xs text-slate-700">
                  <strong>Candidate:</strong> {admitStudents[0].name} ({admitStudents[0].className}) ·{' '}
                  <strong>Guardian:</strong> {admitStudents[0].guardian || '—'}
                </div>
                <div className="text-[11px] text-slate-600">
                  <strong>Subjects ({selectedAdmitExam.subjects?.length || 1}):</strong>{' '}
                  {(selectedAdmitExam.subjects?.length
                    ? selectedAdmitExam.subjects.map((sub) => `${sub.subject} (${sub.marks})`)
                    : [`${selectedAdmitExam.subject || 'All Papers'} (${selectedAdmitExam.totalMarks || 100})`]
                  ).join(' · ')}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                Schedule an exam in Exams &amp; Marks to generate candidate Roll Number Admit Cards.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: DIGITAL LIBRARY */}
      {tab === 'library' && (
        <div className="space-y-5">
          {canManage && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <form onSubmit={handleAddBook} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <h2 className="text-sm font-bold text-slate-900">Add Book to Catalog</h2>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <SmartInput
                    aria-label="Book title"
                    value={bkTitle}
                    onChange={(e) => setBkTitle(e.target.value)}
                    placeholder="Book Title *"
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <SmartInput
                    aria-label="Book author"
                    value={bkAuthor}
                    onChange={(e) => setBkAuthor(e.target.value)}
                    placeholder="Author *"
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <SmartInput
                    aria-label="Book ISBN"
                    value={bkIsbn}
                    onChange={(e) => setBkIsbn(e.target.value)}
                    placeholder="ISBN (optional)"
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <SmartSelect
                      aria-label="Book category"
                      listKey="lib_category"
                      value={bkCategory}
                      onChange={(e) => setBkCategory(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="Science">Science</option>
                      <option value="Mathematics">Mathematics</option>
                      <option value="Literature">Literature</option>
                      <option value="History">History</option>
                      <option value="Computer Science">Computer Science</option>
                      <option value="Islamiat">Islamiat</option>
                      <option value="General">General</option>
                    </SmartSelect>
                    <SmartInput
                      aria-label="Book copies"
                      type="number"
                      min={1}
                      value={bkCopies}
                      onChange={(e) => setBkCopies(e.target.value)}
                      placeholder="Copies"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num"
                    />
                  </div>
                </div>
                <DynamicFormFields
                  tableKey="libraryBooks"
                  values={bookCustomFields}
                  onChange={setBookCustomFields}
                  columns={2}
                  context={{ name: bkTitle, className: bkCategory }}
                />
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Book
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBkTitle('');
                      setBkAuthor('');
                      setBkIsbn('');
                      setBookCustomFields({});
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Clear Form
                  </button>
                </div>
              </form>

              <form onSubmit={handleIssueBook} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <h2 className="text-sm font-bold text-slate-900">Issue Book to Student</h2>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <SmartSelect
                    aria-label="Select book to issue"
                    value={issueBookId || books[0]?.id || ''}
                    onChange={(e) => setIssueBookId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {books.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title} ({b.availableCopies}/{b.totalCopies} avail)
                      </option>
                    ))}
                  </SmartSelect>
                  <SmartSelect
                    aria-label="Select student for book issue"
                    value={issueStudentId || visStudents[0]?.id || ''}
                    onChange={(e) => setIssueStudentId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {visStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.className})
                      </option>
                    ))}
                  </SmartSelect>
                  <SmartInput
                    aria-label="Book return due date"
                    type="date"
                    value={issueDueDate}
                    onChange={(e) => setIssueDueDate(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <DynamicFormFields
                  tableKey="libraryIssues"
                  values={issueCustomFields}
                  onChange={setIssueCustomFields}
                  columns={2}
                  context={{
                    name: visStudents.find((s) => s.id === (issueStudentId || visStudents[0]?.id))?.name,
                    className: visStudents.find((s) => s.id === (issueStudentId || visStudents[0]?.id))?.className,
                  }}
                />
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <BookOpen className="h-3.5 w-3.5" /> Issue Book
                  </button>
                  <button
                    type="button"
                    onClick={() => setIssueCustomFields({})}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Clear Form
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-2.5 text-sm font-bold text-slate-900">Library Catalog ({books.length})</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-2.5 py-2 font-semibold">Title &amp; Author</th>
                      <th className="px-2.5 py-2 font-semibold">ISBN</th>
                      <th className="px-2.5 py-2 text-right font-semibold">Available</th>
                      <DynamicTableHeaders tableKey="libraryBooks" thClassName="px-2.5 py-2 font-semibold" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {books.map((b) => (
                      <tr key={b.id}>
                        <td className="px-2.5 py-2">
                          <div className="font-semibold text-slate-900">{b.title}</div>
                          <div className="text-[11px] text-slate-500">{b.author} · {b.category}</div>
                        </td>
                        <td className="px-2.5 py-2 font-mono-num text-slate-600">{b.isbn}</td>
                        <td className="px-2.5 py-2 text-right font-mono-num font-bold">
                          <span className={b.availableCopies > 0 ? 'text-emerald-700' : 'text-rose-600'}>
                            {b.availableCopies}/{b.totalCopies}
                          </span>
                        </td>
                        <DynamicTableCells
                          tableKey="libraryBooks"
                          customFields={b.customFields}
                          tdClassName="px-2.5 py-2 text-slate-700"
                        />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-2.5 text-sm font-bold text-slate-900">Circulation &amp; Returns ({issues.length})</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-2.5 py-2 font-semibold">Book</th>
                      <th className="px-2.5 py-2 font-semibold">Student</th>
                      <th className="px-2.5 py-2 font-semibold">Due</th>
                      <DynamicTableHeaders tableKey="libraryIssues" thClassName="px-2.5 py-2 font-semibold" />
                      <th className="px-2.5 py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {issues.map((i) => (
                      <tr key={i.id}>
                        <td className="px-2.5 py-2 font-medium text-slate-900">{i.bookTitle}</td>
                        <td className="px-2.5 py-2 text-slate-600">{i.studentName}</td>
                        <td className="px-2.5 py-2 font-mono-num">{i.dueDate}</td>
                        <DynamicTableCells
                          tableKey="libraryIssues"
                          customFields={i.customFields}
                          tdClassName="px-2.5 py-2 text-slate-700"
                        />
                        <td className="px-2.5 py-2">
                          {i.status === 'Issued' && canManage ? (
                            <button
                              type="button"
                              onClick={() => handleReturnBook(i.id)}
                              className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                            >
                              <RotateCcw className="h-3 w-3" /> Return
                            </button>
                          ) : (
                            <span className="font-semibold text-emerald-700">
                              {i.status} {i.returnedDate ? `(${i.returnedDate})` : ''}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {issues.length === 0 && (
                      <tr>
                        <td
                          colSpan={
                            4 +
                            (dynamicCtx?.getFieldsForTable('libraryIssues').filter((f) => f.showInTable !== false)
                              .length || 0)
                          }
                          className="px-2.5 py-6 text-center text-slate-400"
                        >
                          No books issued yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BEHAVIOR & MERIT LOG */}
      {tab === 'behavior' && (
        <div className="space-y-5">
          {canManage && (
            <form onSubmit={handleAddBehavior} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">Record Merit Award, Warning, or Counseling Note</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <SmartSelect
                  aria-label="Student for behavior note"
                  value={bhvStudentId || visStudents[0]?.id || ''}
                  onChange={(e) => setBhvStudentId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  {visStudents.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.className})</option>
                  ))}
                </SmartSelect>
                <SmartSelect
                  aria-label="Behavior note kind"
                  listKey="behavior_kind"
                  value={bhvKind}
                  onChange={(e) => setBhvKind(e.target.value as BehaviorNote['kind'])}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="Merit">Merit Award (+Points)</option>
                  <option value="Warning">Discipline Warning (-Points)</option>
                  <option value="Counseling">Counseling Session</option>
                </SmartSelect>
                <SmartInput
                  aria-label="Merit points"
                  type="number"
                  value={bhvPoints}
                  onChange={(e) => setBhvPoints(e.target.value)}
                  placeholder="Points"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
                />
                <SmartInput
                  aria-label="Behavior note title"
                  value={bhvTitle}
                  onChange={(e) => setBhvTitle(e.target.value)}
                  placeholder="Title (e.g. Science Fair Winner) *"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <SmartInput
                  aria-label="Behavior remarks"
                  value={bhvNotes}
                  onChange={(e) => setBhvNotes(e.target.value)}
                  placeholder="Detailed observation or counselor recommendation..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <DynamicFormFields
                tableKey="behaviorNotes"
                values={bhvCustomFields}
                onChange={setBhvCustomFields}
                context={{
                  name: visStudents.find((s) => s.id === (bhvStudentId || visStudents[0]?.id))?.name,
                  className: visStudents.find((s) => s.id === (bhvStudentId || visStudents[0]?.id))?.className,
                }}
              />
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                >
                  <Award className="h-3.5 w-3.5" /> Save Entry
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBhvTitle('');
                    setBhvNotes('');
                    setBhvCustomFields({});
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Clear Form
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-sm font-bold text-slate-900">Student Merit &amp; Discipline Register</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Date</th>
                    <th className="px-3 py-2 font-semibold">Student</th>
                    <th className="px-3 py-2 font-semibold">Type</th>
                    <th className="px-3 py-2 text-right font-semibold">Points</th>
                    <th className="px-3 py-2 font-semibold">Summary</th>
                    <th className="px-3 py-2 font-semibold">Recorded By</th>
                    <DynamicTableHeaders tableKey="behaviorNotes" thClassName="px-3 py-2 font-semibold" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {behaviors.map((b) => (
                    <tr key={b.id}>
                      <td className="px-3 py-2 font-mono-num text-slate-600">{b.date}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {b.studentName} <span className="font-normal text-slate-500">({b.className})</span>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`font-semibold ${
                            b.kind === 'Merit'
                              ? 'text-emerald-700'
                              : b.kind === 'Warning'
                              ? 'text-rose-600'
                              : 'text-blue-700'
                          }`}
                        >
                          {b.kind}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num font-bold">
                        {b.points > 0 ? `+${b.points}` : b.points}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-900">{b.title}</div>
                        {b.notes && <div className="text-[11px] text-slate-500">{b.notes}</div>}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{b.recordedBy}</td>
                      <DynamicTableCells
                        tableKey="behaviorNotes"
                        customFields={b.customFields}
                        tdClassName="px-3 py-2 text-slate-700"
                      />
                    </tr>
                  ))}
                  {behaviors.length === 0 && (
                    <tr>
                      <td
                        colSpan={
                          6 +
                          (dynamicCtx?.getFieldsForTable('behaviorNotes').filter((f) => f.showInTable !== false)
                            .length || 0)
                        }
                        className="px-3 py-6 text-center text-slate-400"
                      >
                        No behavior notes yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: CERTIFICATES & TC */}
      {tab === 'certificates' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              {!levelFeatures.showSwatBoardDmc ? 'Issue Official Certificate / Migration' : 'Issue Official Certificate / TC'}
            </h2>
            <div>
              <label htmlFor="certStudent" className="mb-1 block text-xs font-semibold text-slate-700">
                Select Student
              </label>
              <SmartSelect
                id="certStudent"
                value={certStudent?.id || ''}
                onChange={(e) => setCertStudentId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                {visStudents.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} — {s.className} (Roll {s.rollNo})</option>
                ))}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="certType" className="mb-1 block text-xs font-semibold text-slate-700">
                Certificate Type
              </label>
              <SmartSelect
                id="certType"
                listKey="cert_type"
                value={certType}
                onChange={(e) => setCertType(e.target.value as IssuedCertificate['certType'])}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="Character Certificate">Character Certificate</option>
                <option value="Transfer / Leaving Certificate">Transfer / Leaving Certificate (TC)</option>
                <option value="Honor Roll Certificate">Honor Roll Certificate</option>
                <option value="Bonafide Student Certificate">Bonafide Student Certificate</option>
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="certRemarks" className="mb-1 block text-xs font-semibold text-slate-700">
                Official Remarks
              </label>
              <SmartTextarea
                id="certRemarks"
                rows={3}
                value={certRemarks}
                onChange={(e) => setCertRemarks(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <DynamicFormFields
              tableKey="issuedCertificates"
              values={certCustomFields}
              onChange={setCertCustomFields}
              columns={2}
              context={{
                name: certStudent?.name,
                className: certStudent?.className,
                rollNo: certStudent?.rollNo,
              }}
            />
            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              {canManage && (
                <button
                  type="button"
                  onClick={handleIssueCertificate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <FileBadge className="h-3.5 w-3.5" /> Issue &amp; Save Register
                </button>
              )}
              {certStudent && (
                <button
                  type="button"
                  onClick={() =>
                    onPrintTable(
                      `${academyName} — ${certType}`,
                      ['Field', 'Verified Institutional Record'],
                      [
                        ['Student Name', certStudent.name],
                        ['Father / Guardian', certStudent.guardian],
                        ['Class / Program', certStudent.className],
                        ['Roll Number', certStudent.rollNo],
                        ['Admission Date', certStudent.date],
                        ['Issue Date', todayISO()],
                        ['Certification', certRemarks],
                      ],
                      false
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" /> Print Certificate
                </button>
              )}
              <button
                type="button"
                onClick={() => setCertCustomFields({})}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Clear Form
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-4">
            {/* Live Formal Certificate Preview */}
            {certStudent ? (
              <div className="rounded-xl border-2 border-slate-800 bg-white p-6 text-center shadow-sm">
                <div className="text-[11px] font-bold uppercase tracking-widest text-blue-800">
                  {academyName}
                </div>
                <h3 className="mt-1 text-xl font-bold text-slate-900">{certType}</h3>
                <div className="mx-auto my-3 h-px w-32 bg-slate-300" />
                <p className="mx-auto max-w-lg text-xs leading-relaxed text-slate-700">
                  This is to certify that <strong className="text-slate-900">{certStudent.name}</strong>,
                  son/daughter of <strong className="text-slate-900">{certStudent.guardian}</strong>, bearing
                  Roll No <strong className="font-mono-num">{certStudent.rollNo}</strong> in{' '}
                  <strong className="text-slate-900">{certStudent.className}</strong>, has been a bonafide
                  student of this institution since <span className="font-mono-num">{certStudent.date}</span>.{' '}
                  {certRemarks}
                </p>
                <div className="mt-6 flex items-end justify-between text-[11px] text-slate-600 pt-4">
                  <span className="border-t border-slate-400 pt-1 px-4 font-mono-num">
                    Date: {todayISO()}
                  </span>
                  <span className="border-t border-slate-400 pt-1 px-6 font-semibold">
                    Principal / Director Signature
                  </span>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
                Add at least one student in <strong>Students</strong> to preview and print live personalized {certType} documents.
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h4 className="mb-2 text-xs font-bold text-slate-900">Issued Certificates Log ({certificates.length})</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-2.5 py-1.5 font-semibold">Serial No</th>
                      <th className="px-2.5 py-1.5 font-semibold">Student</th>
                      <th className="px-2.5 py-1.5 font-semibold">Type</th>
                      <th className="px-2.5 py-1.5 font-semibold">Issued</th>
                      <DynamicTableHeaders tableKey="issuedCertificates" thClassName="px-2.5 py-1.5 font-semibold" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {certificates.map((c) => (
                      <tr key={c.id}>
                        <td className="px-2.5 py-1.5 font-mono-num font-semibold text-blue-700">{c.serialNo}</td>
                        <td className="px-2.5 py-1.5 font-medium text-slate-900">{c.studentName}</td>
                        <td className="px-2.5 py-1.5">{c.certType}</td>
                        <td className="px-2.5 py-1.5 font-mono-num text-slate-500">{c.issueDate}</td>
                        <DynamicTableCells
                          tableKey="issuedCertificates"
                          customFields={c.customFields}
                          tdClassName="px-2.5 py-1.5 text-slate-700"
                        />
                      </tr>
                    ))}
                    {certificates.length === 0 && (
                      <tr>
                        <td
                          colSpan={
                            4 +
                            (dynamicCtx?.getFieldsForTable('issuedCertificates').filter((f) => f.showInTable !== false)
                              .length || 0)
                          }
                          className="px-2.5 py-4 text-center text-slate-400"
                        >
                          No certificates issued yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: ACADEMIC CALENDAR & EVENTS */}
      {tab === 'calendar' && (
        <div className="space-y-5">
          {canManage && (
            <form onSubmit={handleAddEvent} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">{levelFeatures.calendarHeading}</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <SmartInput
                  aria-label="Event title"
                  value={evtTitle}
                  onChange={(e) => setEvtTitle(e.target.value)}
                  placeholder="Event Title (e.g. Annual Sports Day) *"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <SmartInput
                  aria-label="Event date"
                  type="date"
                  value={evtDate}
                  onChange={(e) => setEvtDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <SmartSelect
                  aria-label="Event category"
                  listKey="event_category"
                  value={evtCategory}
                  onChange={(e) => setEvtCategory(e.target.value as AcademicEvent['category'])}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  {levelFeatures.showPtmOption && (
                    <option value="PTM">Parent-Teacher Meeting (PTM)</option>
                  )}
                  <option value="Exam">Examination</option>
                  <option value="Holiday">Holiday</option>
                  <option value="Sports">Sports Day</option>
                  <option value="Ceremony">Ceremony / Exhibition</option>
                </SmartSelect>
                <SmartSelect
                  aria-label="Event audience"
                  listKey="event_audience"
                  value={evtAudience}
                  onChange={(e) => setEvtAudience(e.target.value as AcademicEvent['audience'])}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="All">All Campus</option>
                  {levelFeatures.showPtmOption && <option value="Parents">Parents</option>}
                  <option value="Students">Students</option>
                  <option value="Teachers">{!levelFeatures.showSwatBoardDmc ? 'Faculty' : 'Teachers'}</option>
                </SmartSelect>
              </div>
              <div>
                <SmartInput
                  aria-label="Event description"
                  value={evtDesc}
                  onChange={(e) => setEvtDesc(e.target.value)}
                  placeholder="Venue, timing, or agenda..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <DynamicFormFields
                tableKey="academicEvents"
                values={evtCustomFields}
                onChange={setEvtCustomFields}
                context={{ name: evtTitle, className: evtAudience }}
              />
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Event
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEvtTitle('');
                    setEvtDesc('');
                    setEvtCustomFields({});
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Clear Form
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {events.map((ev) => (
              <div key={ev.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono-num text-[11px] font-bold text-blue-700">
                      {ev.date} · {ev.category}
                    </div>
                    <h3 className="mt-0.5 text-sm font-bold text-slate-900">{ev.title}</h3>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      aria-label={`Delete event ${ev.title}`}
                      onClick={() =>
                        onUpdateDb((prev) => ({
                          ...prev,
                          academicEvents: (prev.academicEvents || []).filter((x) => x.id !== ev.id),
                        }))
                      }
                      className="rounded border border-slate-200 p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
                {ev.description && <p className="mt-1.5 text-xs text-slate-600">{ev.description}</p>}
                {renderCardCustomBadges('academicEvents', ev.customFields)}
                <div className="mt-2 text-[11px] font-medium text-slate-500">Audience: {ev.audience}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
