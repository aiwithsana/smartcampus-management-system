import React, { useMemo, useRef, useState } from 'react';
import { Camera, Download, FileText, Fingerprint, IdCard, KeyRound, Plus, Printer, RefreshCw, Trash2, Upload } from 'lucide-react';
import type { AcademyDB, BiometricProfile, CustomFieldsMap, InstitutionLevel, Student, UserAccount } from '../types/academy';
import { enrollStrictBiometricProfile } from '../utils/biometricClient';
import {
  buildCSV,
  buildFeeSummaryMap,
  calculateStructTotal,
  canUser,
  formatMoney,
  getEducationLevelFeatures,
  getTeacherForClass,
  isClassInInstitutionLevel,
  isRollNumberTaken,
  nextRollNumber,
  resolveStudentYearKey,
  resolveYearKeyFromDate,
  todayISO,
  uid,
  visibleStudentsForUser,
  WORLD_EDUCATION_GROUPS,
} from '../utils/academyLogic';
import { generateStrongPassword } from '../utils/crypto';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import { sanitizeCustomFieldsForRecord, validateRequiredCustomFields } from '../utils/dynamicFields';
import { DynamicFormFields, DynamicTableCells, DynamicTableHeaders, TableFieldsManagerButton } from './DynamicFieldsBar';
import { PrintLabelsModal } from './PrintLabelsModal';
import { SmartInput, SmartSelect } from './SmartFields';

interface StudentsSectionProps {
  db: AcademyDB;
  user: UserAccount;
  institutionScope?: InstitutionLevel;
  onSaveStudent: (
    student: Student,
    isEdit: boolean,
    portalCreds?: { username: string; password: string }
  ) => void;
  onDeleteStudent: (id: string) => void;
  onAddClass: (name: string) => void;
  onRemoveClass: (name: string) => void;
  onOpenFeeCards: (ids: string[] | null) => void;
  onOpenStudent360: (studentId: string) => void;
  onPrintStudentProfile: (student: Student) => void;
  onPrintTable: (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => void;
  onDownloadPdf?: (student: Student) => void;
  onOpenWhatsAppFee: (student: Student) => void;
  onEnrollStudentBiometric?: (profile: BiometricProfile) => void;
  onOpenPromotionCenter?: () => void;
  onPrintExamLabels?: (
    students: Student[],
    title?: string,
    numberingMode?: 'per-class' | 'continuous'
  ) => void;
  onGenerateAllRollNumbers?: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const StudentsSection: React.FC<StudentsSectionProps> = ({
  db,
  user,
  institutionScope = 'all',
  onSaveStudent,
  onDeleteStudent,
  onAddClass,
  onRemoveClass,
  onOpenFeeCards,
  onOpenStudent360,
  onPrintStudentProfile,
  onPrintTable,
  onDownloadPdf,
  onOpenWhatsAppFee,
  onEnrollStudentBiometric,
  onOpenPromotionCenter,
  onPrintExamLabels,
  onGenerateAllRollNumbers,
  onToast,
}) => {
  const canEdit = canUser(user, 'editStudents');
  const canEditExisting = canUser(user, 'editExisting', db.securityConfig);
  const canDel = canUser(user, 'delete');
  const canClasses = canUser(user, 'manageClasses');
  const isTeacher = user.role === 'teacher';
  const isDirector = user.role === 'director';
  const fileRef = useRef<HTMLInputElement>(null);
  const dynamicCtx = useDynamicSchemaOptional();

  const [editingId, setEditingId] = useState<string>('');
  const [rollNo, setRollNo] = useState('');
  const [name, setName] = useState('');
  const [guardian, setGuardian] = useState('');
  const [className, setClassName] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [date, setDate] = useState(todayISO());
  const [gender, setGender] = useState('');
  const [status, setStatus] = useState<'Active' | 'Inactive'>('Active');
  const [address, setAddress] = useState('');
  const [photo, setPhoto] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});

  // Optional 1-click portal account creation (Director only)
  const [createPortal, setCreatePortal] = useState(false);
  const [portalUser, setPortalUser] = useState('');
  const [portalPass, setPortalPass] = useState('');

  const [newClassName, setNewClassName] = useState('');
  const [presetClassName, setPresetClassName] = useState('');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [labelsModalOpen, setLabelsModalOpen] = useState(false);

  const levelFeatures = useMemo(
    () => getEducationLevelFeatures(institutionScope),
    [institutionScope]
  );

  const visStudents = useMemo(() => visibleStudentsForUser(db, user), [db, user]);
  const availableClasses = isTeacher ? user.classes || [] : db.classes;
  const availableYears = useMemo(() => {
    const s = new Set<string>();
    for (const st of visStudents) s.add(resolveStudentYearKey(st));
    return Array.from(s).sort((a, b) => b.localeCompare(a));
  }, [visStudents]);

  const uniqueGuardians = useMemo(
    () => Array.from(new Set(db.students.map((s) => s.guardian?.trim()).filter(Boolean))),
    [db.students]
  );

  const editingStudent = useMemo(
    () => (editingId ? db.students.find((s) => s.id === editingId) || null : null),
    [editingId, db.students]
  );

  const targetYearKey = useMemo(() => {
    if (editingStudent && editingStudent.date === date && editingStudent.academicYear) {
      return resolveStudentYearKey(editingStudent);
    }
    return resolveYearKeyFromDate(date || todayISO());
  }, [editingStudent, date]);

  // Live relational preview when picking Class / Year
  const selectedClassTeachers = useMemo(() => getTeacherForClass(db, className), [db, className]);
  const selectedClassStruct = useMemo(
    () => db.feeStructures.find((r) => r.name === className),
    [db.feeStructures, className]
  );
  const selectedClassAnnualTotal = useMemo(
    () => (className ? calculateStructTotal(db, className, false) : 0),
    [db, className]
  );
  const previewRollNo = useMemo(() => {
    if (rollNo.trim()) return rollNo.trim();
    if (editingStudent?.rollNo) return editingStudent.rollNo;
    return nextRollNumber(db.students, className, targetYearKey);
  }, [rollNo, editingStudent, db.students, className, targetYearKey]);

  const rollConflict = useMemo(
    () =>
      rollNo.trim()
        ? isRollNumberTaken(
            db.students,
            rollNo.trim(),
            editingId || undefined,
            className || undefined,
            targetYearKey
          )
        : false,
    [db.students, rollNo, editingId, className, targetYearKey]
  );

  const linkedPortalUser = useMemo(
    () =>
      editingId
        ? db.users.find((u) => u.role === 'student' && u.studentId === editingId) || null
        : null,
    [db.users, editingId]
  );

  // Pre-indexed O(1) lookups for fast table rendering (zero per-row linear scans)
  const feeSummaryMap = useMemo(() => buildFeeSummaryMap(db), [db]);

  const attPctMap = useMemo(() => {
    const counts = new Map<string, { present: number; total: number }>();
    for (const a of db.attendance) {
      let c = counts.get(a.studentId);
      if (!c) {
        c = { present: 0, total: 0 };
        counts.set(a.studentId, c);
      }
      c.total++;
      if (a.status === 'Present') c.present++;
    }
    const out = new Map<string, string>();
    for (const [sid, c] of counts.entries()) {
      out.set(sid, `${Math.round((c.present / c.total) * 100)}%`);
    }
    return out;
  }, [db.attendance]);

  const portalByStudentId = useMemo(() => {
    const m = new Map<string, UserAccount>();
    for (const u of db.users) {
      if (u.role === 'student' && u.studentId) m.set(u.studentId, u);
    }
    return m;
  }, [db.users]);

  const biometricStudentIds = useMemo(
    () => new Set((db.biometricProfiles || []).map((p) => p.entityId)),
    [db.biometricProfiles]
  );

  // Per-class & per-year row numbers starting at 1 for EVERY (className, year)
  const perClassYearSerialMap = useMemo(() => {
    const buckets = new Map<string, Student[]>();
    for (const s of visStudents) {
      const key = `${(s.className || '').trim().toLowerCase()}::${resolveStudentYearKey(s)}`;
      let arr = buckets.get(key);
      if (!arr) {
        arr = [];
        buckets.set(key, arr);
      }
      arr.push(s);
    }
    const map = new Map<string, number>();
    for (const group of buckets.values()) {
      group
        .slice()
        .sort((a, b) => {
          const rA = parseInt(String(a.rollNo || ''), 10);
          const rB = parseInt(String(b.rollNo || ''), 10);
          if (Number.isFinite(rA) && Number.isFinite(rB) && rA !== rB) return rA - rB;
          return (a.name || '').localeCompare(b.name || '') || (a.id || '').localeCompare(b.id || '');
        })
        .forEach((s, idx) => map.set(s.id, idx + 1));
    }
    return map;
  }, [visStudents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visStudents.filter((s) => {
      const matchQ =
        !q ||
        [s.id, s.name, s.guardian, s.className, s.phone, s.rollNo, resolveStudentYearKey(s)]
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchC = !classFilter || s.className === classFilter;
      const matchY = !yearFilter || resolveStudentYearKey(s) === yearFilter;
      const matchS = !statusFilter || s.status === statusFilter;
      return matchQ && matchC && matchY && matchS;
    });
  }, [visStudents, search, classFilter, yearFilter, statusFilter]);

  const totalPages = pageSize <= 0 ? 1 : Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedStudents = useMemo(() => {
    if (pageSize <= 0) return filtered;
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, pageSize, safePage]);

  const clearForm = () => {
    setEditingId('');
    setRollNo('');
    setName('');
    setGuardian('');
    setClassName('');
    setPhone('');
    setDob('');
    setDate(todayISO());
    setGender('');
    setStatus('Active');
    setAddress('');
    setPhoto('');
    setCustomFields({});
    setCreatePortal(false);
    setPortalUser('');
    setPortalPass('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const loadForEdit = (s: Student) => {
    setEditingId(s.id);
    setRollNo(s.rollNo || '');
    setName(s.name);
    setGuardian(s.guardian);
    setClassName(s.className);
    setPhone(s.phone);
    setDob(s.dob);
    setDate(s.date || todayISO());
    setGender(s.gender);
    setStatus(s.status);
    setAddress(s.address);
    setPhoto(s.photo || '');
    setCustomFields(s.customFields ? { ...s.customFields } : {});
    setCreatePortal(false);
    setPortalUser('');
    setPortalPass('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 180;
        let w = img.width;
        let h = img.height;
        if (w > h) {
          if (w > max) {
            h = Math.round((h * max) / w);
            w = max;
          }
        } else if (h > max) {
          w = Math.round((w * max) / h);
          h = max;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.76);
        setPhoto(compressed);
        onToast('Student photo attached and optimized.');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!name.trim() || !guardian.trim() || !className) {
      onToast('Please complete Student Name, Guardian, and Class.', 'error');
      return;
    }
    const canCreatePortalNow = isDirector && createPortal && !linkedPortalUser;
    if (canCreatePortalNow) {
      const uname = portalUser.trim().toLowerCase();
      if (!uname || !portalPass) {
        onToast('Enter both Portal Username and Password, or uncheck portal login creation.', 'error');
        return;
      }
      if (db.users.some((u) => u.username.toLowerCase() === uname)) {
        onToast('That portal username is already taken.', 'error');
        return;
      }
    }

    const existing = editingId ? db.students.find((s) => s.id === editingId) : null;
    const yrForSave =
      existing && existing.date === date && existing.academicYear
        ? existing.academicYear
        : resolveYearKeyFromDate(date || todayISO());
    const desiredRoll =
      rollNo.trim() ||
      (existing?.rollNo &&
      !isRollNumberTaken(db.students, existing.rollNo, existing.id, className, yrForSave)
        ? existing.rollNo
        : nextRollNumber(db.students, className, yrForSave));
    if (isRollNumberTaken(db.students, desiredRoll, existing?.id, className, yrForSave)) {
      onToast(
        `Roll No "${desiredRoll}" is already assigned in ${className} (${yrForSave}). Choose another Roll No.`,
        'error'
      );
      return;
    }

    const cfError = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('students') || [],
      customFields
    );
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }
    const cleanCf = sanitizeCustomFieldsForRecord(customFields);

    const record: Student = {
      id: existing ? existing.id : uid('STU'),
      rollNo: desiredRoll,
      name: name.trim(),
      guardian: guardian.trim(),
      className,
      phone: phone.trim(),
      dob,
      date: date || todayISO(),
      academicYear: yrForSave,
      gender,
      status,
      address: address.trim(),
      ...(photo ? { photo } : {}),
      ...(existing?.promotedFromClass ? { promotedFromClass: existing.promotedFromClass } : {}),
      ...(existing?.lastPromotedAt ? { lastPromotedAt: existing.lastPromotedAt } : {}),
      ...(existing?.promotionHold ? { promotionHold: existing.promotionHold } : {}),
      ...(cleanCf ? { customFields: cleanCf } : {}),
    };

    const creds =
      canCreatePortalNow && portalUser.trim() && portalPass
        ? { username: portalUser.trim().toLowerCase(), password: portalPass }
        : undefined;

    onSaveStudent(record, Boolean(existing), creds);
    clearForm();
  };

  const handleExportCSV = () => {
    const csv = buildCSV(
      ['ID', 'Roll No', 'Name', 'Guardian', 'Class', 'Phone', 'DOB', 'Admission Date', 'Gender', 'Status', 'Address'],
      filtered.map((s) => [s.id, s.rollNo, s.name, s.guardian, s.className, s.phone, s.dob, s.date, s.gender, s.status, s.address])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bfa-students-${todayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const attPct = (id: string) => attPctMap.get(id) || '—';

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Students Directory</h1>
          <p className="text-xs text-slate-500">
            Every student automatically connects to Admissions, Fee Structure, Attendance, Results, Class Teachers &amp; Portal Accounts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TableFieldsManagerButton tableKey="students" tableLabel="Students" />
          {canEdit && onOpenPromotionCenter && (
            <button
              type="button"
              data-testid="open-promotion-center-btn"
              onClick={onOpenPromotionCenter}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Annual Class Promotion
            </button>
          )}
          {!isTeacher && (
            <button
              type="button"
              onClick={() => onOpenFeeCards(filtered.map((s) => s.id))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 whitespace-nowrap"
            >
              <IdCard className="h-3.5 w-3.5" />
              Print All Fee Cards
            </button>
          )}
          {onPrintExamLabels && (
            <button
              type="button"
              data-testid="generate-exam-labels-btn"
              onClick={() => {
                if (visStudents.length === 0) {
                  onToast('No students found to print labels.', 'error');
                  return;
                }
                setLabelsModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Print All Labels ({visStudents.length})
            </button>
          )}
          {canEdit && onGenerateAllRollNumbers && (
            <button
              type="button"
              data-testid="generate-all-rollnos-btn"
              onClick={onGenerateAllRollNumbers}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" />
              Generate All Roll Nos
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Registration Form */}
      {canEdit && (
        <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {editingId ? 'Edit Student Record' : 'Register New Student'}
              </h2>
              <p className="text-xs text-slate-500">
                Fields marked * are required. Class selection automatically resolves Roll No, Teacher &amp; Fee Structure.
              </p>
            </div>
            <TableFieldsManagerButton tableKey="students" tableLabel="Students" compact />
          </div>

          {/* Photo Attachment */}
          <div className="mb-4 flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-blue-300 bg-blue-50/40 p-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-400">
              {photo ? (
                <img src={photo} alt="Student preview" className="h-full w-full object-cover" />
              ) : (
                <Camera className="h-6 w-6" />
              )}
            </div>
            <div className="flex-1 min-w-[200px]">
              <label htmlFor="studentPhotoInput" className="block text-xs font-semibold text-slate-700 mb-1">
                Student Photo Attachment (Optional)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="studentPhotoInput"
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-blue-700"
                />
                {photo && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhoto('');
                      if (fileRef.current) fileRef.current.value = '';
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                  >
                    Remove Photo
                  </button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Resized automatically for fast offline storage and displayed on Fee Cards, 360° Profiles &amp; Student Portal.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="stuName" className="mb-1 block text-xs font-semibold text-slate-700">
                Student Name *
              </label>
              <SmartInput
                id="stuName"
                value={name}
                onChange={(e) => {
                  const val = e.target.value;
                  setName(val);
                  if (createPortal && !editingId && !portalUser) {
                    const base = val.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
                    if (base) setPortalUser(`${base}${previewRollNo !== 'Auto' ? previewRollNo : '1'}`);
                  }
                }}
                required
                placeholder="Full name"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="stuGuardian" className="mb-1 block text-xs font-semibold text-slate-700">
                {levelFeatures.guardianLabel} *
              </label>
              <SmartInput
                id="stuGuardian"
                list="guardianList"
                value={guardian}
                onChange={(e) => {
                  const val = e.target.value;
                  setGuardian(val);
                  const matched = db.students.find(
                    (s) => s.guardian.trim().toLowerCase() === val.trim().toLowerCase()
                  );
                  if (matched) {
                    if (!phone.trim() && matched.phone) setPhone(matched.phone);
                    if (!address.trim() && matched.address) setAddress(matched.address);
                  }
                }}
                required
                placeholder="Guardian name"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <datalist id="guardianList">
                {uniqueGuardians.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="stuClass" className="mb-1 block text-xs font-semibold text-slate-700">
                {levelFeatures.classLabel} *
              </label>
              <SmartSelect
                id="stuClass"
                listKey="academy_classes"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                onCustomOptionAdded={(newCls) => {
                  if (newCls && !db.classes.some((c) => c.toLowerCase() === newCls.toLowerCase())) {
                    onAddClass(newCls);
                  }
                }}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select class</option>
                {db.classes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SmartSelect>
            </div>

            <div>
              <label htmlFor="stuPhone" className="mb-1 block text-xs font-semibold text-slate-700">
                Phone Number
              </label>
              <SmartInput
                id="stuPhone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="03xx-xxxxxxx"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="stuDob" className="mb-1 block text-xs font-semibold text-slate-700">
                Date of Birth
              </label>
              <SmartInput
                id="stuDob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="stuAdmDate" className="mb-1 block text-xs font-semibold text-slate-700">
                Admission Date
              </label>
              <SmartInput
                id="stuAdmDate"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="stuGender" className="mb-1 block text-xs font-semibold text-slate-700">
                Gender
              </label>
              <SmartSelect
                id="stuGender"
                listKey="student_gender"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </SmartSelect>
            </div>

            <div>
              <label htmlFor="stuStatus" className="mb-1 block text-xs font-semibold text-slate-700">
                Status
              </label>
              <SmartSelect
                id="stuStatus"
                listKey="student_status"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'Active' | 'Inactive')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </SmartSelect>
            </div>

            <div className="sm:col-span-2 lg:col-span-2">
              <label htmlFor="stuAddress" className="mb-1 block text-xs font-semibold text-slate-700">
                Home Address
              </label>
              <SmartInput
                id="stuAddress"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, sector, city"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-2">
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="stuRollNo" className="text-xs font-semibold text-slate-700">
                  Class &amp; Year Roll No ({targetYearKey}){' '}
                  <span className="font-normal text-slate-400">(auto: {previewRollNo})</span>
                </label>
                {rollConflict && (
                  <span className="text-[11px] font-semibold text-red-600">Already assigned in {className || 'class'}</span>
                )}
              </div>
              <SmartInput
                id="stuRollNo"
                value={rollNo}
                onChange={(e) => setRollNo(e.target.value)}
                placeholder={`Auto-assigns Roll #${nextRollNumber(db.students, className, targetYearKey)} for ${targetYearKey}`}
                className={`w-full rounded-lg border px-3 py-2 text-sm font-mono-num ${
                  rollConflict ? 'border-red-400 bg-red-50' : 'border-slate-300'
                }`}
              />
            </div>
          </div>

          {/* Live Linked Preview from Classes, Teachers & Fee Structure */}
          {className && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <span className="font-bold text-slate-900">
                  Connected Class Details — {className}
                </span>
                <span className="font-mono-num text-slate-600">
                  Next Roll No: <strong className="text-slate-900">{previewRollNo}</strong> · Class Teacher:{' '}
                  <strong className="text-slate-900">
                    {selectedClassTeachers.length > 0 ? selectedClassTeachers.map((t) => t.name).join(', ') : 'Unassigned'}
                  </strong>
                </span>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-3">
                {selectedClassStruct ? (
                  <>
                    {db.feeStructureColumns.map((col) => (
                      <div key={col.key} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                        <span className="text-slate-500">{col.label.replace(/\s*\(Rs\.\)/i, '')}: </span>
                        <span className="font-mono-num font-bold text-slate-900">
                          {formatMoney(Number(selectedClassStruct[col.key]) || 0)}
                        </span>
                      </div>
                    ))}
                    <div className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-mono-num font-bold text-blue-900">
                      Auto-Admission Total: {formatMoney(selectedClassAnnualTotal)}
                    </div>
                  </>
                ) : (
                  <span className="text-slate-500">No Fee Structure rates configured for {className} yet.</span>
                )}
              </div>
            </div>
          )}

          {/* Director-Only 1-Step Portal Login Creation (New or Unlinked Edited Student) */}
          {isDirector && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
              {linkedPortalUser ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-700">
                  <div className="flex items-center gap-2 font-semibold text-slate-800">
                    <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
                    Linked Mobile &amp; Web Student Portal Login:{' '}
                    <span className="font-mono-num text-blue-700">{linkedPortalUser.username}</span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      linkedPortalUser.active
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {linkedPortalUser.active ? 'Active' : 'Disabled'}
                  </span>
                </div>
              ) : (
                <>
                  <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createPortal}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setCreatePortal(checked);
                        if (checked) {
                          if (!portalUser && name.trim()) {
                            const base = name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'stu';
                            setPortalUser(`${base}${previewRollNo !== 'Auto' ? previewRollNo : '1'}`);
                          }
                          if (!portalPass) setPortalPass(generateStrongPassword(10));
                        }
                      }}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    <KeyRound className="h-3.5 w-3.5 text-blue-600" />
                    {editingId
                      ? 'Create Student Portal Login for this student & store password in Director Vault'
                      : 'Also create Student Portal Login & store password in Director Vault'}
                  </label>

                  {createPortal && (
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="stuPortalUser" className="mb-1 block text-[11px] font-semibold text-slate-700">
                          Portal Username *
                        </label>
                        <SmartInput
                          id="stuPortalUser"
                          value={portalUser}
                          onChange={(e) => setPortalUser(e.target.value)}
                          placeholder="e.g. ayesha1"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono-num"
                        />
                      </div>
                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label htmlFor="stuPortalPass" className="text-[11px] font-semibold text-slate-700">
                            Assign Password *
                          </label>
                          <button
                            type="button"
                            onClick={() => setPortalPass(generateStrongPassword(10))}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-800"
                          >
                            <RefreshCw className="h-3 w-3" /> Regenerate
                          </button>
                        </div>
                        <SmartInput
                          id="stuPortalPass"
                          value={portalPass}
                          onChange={(e) => setPortalPass(e.target.value)}
                          placeholder="Assigned password"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono-num"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="mt-4">
            <DynamicFormFields
              tableKey="students"
              values={customFields}
              onChange={setCustomFields}
              context={{
                name,
                className,
                rollNo: previewRollNo,
                guardian,
                phone,
                date,
              }}
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Upload className="h-3.5 w-3.5" />
              {editingId ? 'Update Student' : 'Save Student'}
            </button>
            <button
              type="button"
              onClick={clearForm}
              className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Clear Form
            </button>
          </div>
        </form>
      )}

      {/* Class Manager */}
      {canClasses && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-bold text-slate-900">Manage Classes &amp; Courses</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Changes sync across Student Registration, Admissions, Exams, Teacher Assignments, and Fee Structure.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <SmartInput
              type="text"
              aria-label="New class or course name"
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (newClassName.trim()) {
                    onAddClass(newClassName.trim());
                    setNewClassName('');
                  }
                }
              }}
              placeholder={
                institutionScope === 'school'
                  ? 'e.g. Class 9 (O-Level)'
                  : institutionScope === 'university'
                  ? 'e.g. PhD Computer Science'
                  : 'e.g. BS Data Science or Class 11'
              }
              className="flex-1 min-w-[180px] max-w-xs rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                if (!newClassName.trim()) {
                  onToast('Enter a class or course name.', 'error');
                  return;
                }
                onAddClass(newClassName.trim());
                setNewClassName('');
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Class
            </button>

            <SmartSelect
              aria-label="Add worldwide education level or degree"
              value={presetClassName}
              onChange={(e) => {
                const picked = e.target.value;
                setPresetClassName('');
                if (picked) {
                  onAddClass(picked);
                }
              }}
              className="min-w-[230px] rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-blue-950"
            >
              <option value="">
                {institutionScope === 'school'
                  ? '+ Add Worldwide School Grade (KG, Matric, O-Level...)'
                  : institutionScope === 'college'
                  ? '+ Add Worldwide College / Diploma (FSc, A-Level, DIT, ADP...)'
                  : institutionScope === 'university'
                  ? '+ Add Worldwide University Degree (BS, MS, MPhil, PhD...)'
                  : '+ Add Worldwide Level / Degree (BS, MS, PhD, IB...)'}
              </option>
              {WORLD_EDUCATION_GROUPS.map((grp) => {
                const eligible = grp.levels.filter(
                  (lvl) =>
                    isClassInInstitutionLevel(lvl, institutionScope) &&
                    !db.classes.some((c) => c.toLowerCase() === lvl.toLowerCase())
                );
                if (eligible.length === 0) return null;
                return (
                  <optgroup key={grp.group} label={grp.group}>
                    {eligible.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </SmartSelect>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {db.classes.map((cls) => (
              <span
                key={cls}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {cls}
                {canDel && (
                  <button
                    type="button"
                    onClick={() => onRemoveClass(cls)}
                    aria-label={`Remove ${cls}`}
                    className="text-slate-400 hover:text-red-600"
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Student List Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">Student Register</h2>
            <span className="font-mono-num text-xs text-slate-500">· {filtered.length} records (click student for 360° profile)</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <SmartInput
              type="search"
              aria-label="Search students"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, ID, phone, year..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs min-w-[180px]"
            />
            <SmartSelect
              aria-label="Filter by class"
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All classes</option>
              {availableClasses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SmartSelect>
            {availableYears.length > 0 && (
              <SmartSelect
                aria-label="Filter by academic year"
                value={yearFilter}
                onChange={(e) => {
                  setYearFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">All years</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    Year {yr}
                  </option>
                ))}
              </SmartSelect>
            )}
            <SmartSelect
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </SmartSelect>
            {(search || classFilter || yearFilter || statusFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setClassFilter('');
                  setYearFilter('');
                  setStatusFilter('');
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 whitespace-nowrap"
              >
                Clear Filters
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onPrintTable(
                  'Student Register',
                  ['#', 'ID', 'Roll No', 'Year', 'Student', levelFeatures.guardianLabel, levelFeatures.classLabel, 'Phone', 'Fee Due', 'Status'],
                  filtered.map((s) => [
                    perClassYearSerialMap.get(s.id) ?? 1,
                    s.id,
                    s.rollNo || '—',
                    resolveStudentYearKey(s),
                    s.name,
                    s.guardian,
                    s.className,
                    s.phone || '—',
                    formatMoney((feeSummaryMap.get(s.id) || { due: 0 }).due),
                    s.status,
                  ]),
                  true
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Table
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">#</th>
                <th className="px-3 py-2.5 font-semibold">ID</th>
                <th className="px-3 py-2.5 font-semibold">Student</th>
                <th className="px-3 py-2.5 font-semibold">Roll</th>
                <th className="px-3 py-2.5 font-semibold">{levelFeatures.guardianLabel}</th>
                <th className="px-3 py-2.5 font-semibold">{levelFeatures.classLabel} &amp; Teacher</th>
                <th className="px-3 py-2.5 font-semibold">Phone</th>
                {!isTeacher && <th className="px-3 py-2.5 text-right font-semibold">Fee Due</th>}
                <th className="px-3 py-2.5 text-right font-semibold">Attendance</th>
                <th className="px-3 py-2.5 font-semibold">Portal</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <DynamicTableHeaders tableKey="students" thClassName="px-3 py-2.5 font-semibold" />
                <th className="px-3 py-2.5 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedStudents.map((s) => {
                const fs = feeSummaryMap.get(s.id) || { total: 0, paid: 0, due: 0 };
                const teachers = getTeacherForClass(db, s.className);
                const portalAcct = portalByStudentId.get(s.id);
                const yrKey = resolveStudentYearKey(s);
                const classYearSerial = perClassYearSerialMap.get(s.id) ?? 1;
                return (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono-num font-bold text-indigo-700 whitespace-nowrap">
                      {classYearSerial}
                    </td>
                    <td className="px-3 py-2.5 font-mono-num text-slate-600 whitespace-nowrap">{s.id}</td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenStudent360(s.id)}
                        className="flex items-center gap-2.5 text-left group"
                      >
                        {s.photo ? (
                          <img
                            src={s.photo}
                            alt={s.name}
                            className="h-9 w-9 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-xs font-bold text-blue-700 border border-blue-200">
                            {s.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <span className="font-semibold text-slate-900 group-hover:text-blue-700 group-hover:underline">
                          {s.name}
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2.5 font-mono-num">{s.rollNo || '—'}</td>
                    <td className="px-3 py-2.5 text-slate-700">{s.guardian}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5 font-medium text-slate-800">
                        <span>{s.className}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-slate-600">
                          {yrKey}
                        </span>
                      </div>
                      {teachers.length > 0 && (
                        <div className="text-[11px] text-slate-500">{teachers.map((t) => t.name).join(', ')}</div>
                      )}
                      {s.promotionHold?.held ? (
                        <div className="text-[11px] font-semibold text-amber-700">
                          Retained · {s.promotionHold.reason.replace('_', ' ')}
                        </div>
                      ) : s.promotedFromClass ? (
                        <div className="text-[11px] text-emerald-700">
                          Promoted from {s.promotedFromClass}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 font-mono-num text-slate-600">{s.phone || '—'}</td>
                    {!isTeacher && (
                      <td
                        className={`px-3 py-2.5 text-right font-mono-num font-semibold ${
                          fs.due > 0 ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        {formatMoney(fs.due)}
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-right font-mono-num">{attPct(s.id)}</td>
                    <td className="px-3 py-2.5 font-mono-num text-[11px] text-slate-600">
                      {portalAcct ? portalAcct.username : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`font-semibold ${
                          s.status === 'Active' ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <DynamicTableCells tableKey="students" customFields={s.customFields} />
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {canEdit && canEditExisting && (
                          <button
                            type="button"
                            onClick={() => loadForEdit(s)}
                            aria-label={`Edit ${s.name}`}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Edit
                          </button>
                        )}
                        {!isTeacher && (
                          <button
                            type="button"
                            onClick={() => onOpenFeeCards([s.id])}
                            className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                          >
                            Fee Card
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onPrintStudentProfile(s)}
                          aria-label={`Print profile for ${s.name}`}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Printer className="inline h-3 w-3" />
                        </button>
                        {onDownloadPdf && (
                          <button
                            type="button"
                            onClick={() => onDownloadPdf(s)}
                            aria-label={`Download PDF for ${s.name}`}
                            title="Download Student PDF"
                            className="rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            <FileText className="inline h-3 w-3" />
                          </button>
                        )}
                        {onEnrollStudentBiometric && (
                          <button
                            type="button"
                            onClick={async () => {
                              const enrolled = await enrollStrictBiometricProfile({
                                entityType: 'student',
                                entityId: s.id,
                                userId: portalAcct?.id,
                                displayName: s.name,
                                roleLabel: `Student · ${s.className}`,
                              });
                              onEnrollStudentBiometric(enrolled.profile);
                              onToast(enrolled.message);
                            }}
                            aria-label={`Enroll fingerprint for ${s.name}`}
                            title="Enroll Student Fingerprint (Optional)"
                            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold ${
                              biometricStudentIds.has(s.id)
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                            }`}
                          >
                            <Fingerprint className="h-3 w-3" />
                            {biometricStudentIds.has(s.id) ? 'FP' : '+FP'}
                          </button>
                        )}
                        {canUser(user, 'whatsapp') && (
                          <button
                            type="button"
                            onClick={() => onOpenWhatsAppFee(s)}
                            className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                          >
                            WA
                          </button>
                        )}
                        {canDel && (
                          <button
                            type="button"
                            onClick={() => onDeleteStudent(s.id)}
                            aria-label={`Delete ${s.name}`}
                            className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Trash2 className="inline h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={isTeacher ? 11 : 12} className="px-3 py-8 text-center text-slate-500">
                    No matching students found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {filtered.length > 25 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span>Rows per page:</span>
              <SmartSelect
                aria-label="Students rows per page"
                value={String(pageSize)}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                <option value="50">50</option>
                <option value="100">100</option>
                <option value="0">All ({filtered.length})</option>
              </SmartSelect>
            </div>
            {pageSize > 0 && totalPages > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded border border-slate-200 bg-white px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="font-mono-num">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded border border-slate-200 bg-white px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {labelsModalOpen && onPrintExamLabels && (
        <PrintLabelsModal
          students={visStudents}
          availableClasses={availableClasses}
          onPrintLabels={(selectedStudents, title, numberingMode) =>
            onPrintExamLabels(selectedStudents, title, numberingMode)
          }
          onClose={() => setLabelsModalOpen(false)}
        />
      )}
    </div>
  );
};
