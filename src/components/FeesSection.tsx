import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileText, IdCard, Plus, Printer, Receipt, Save, Sparkles, Trash2 } from 'lucide-react';
import type { AcademyDB, CustomFieldsMap, ExpenseRecord, FeeColumn, FeeColumnMode, FeePayment, FeeStructureRow, UserAccount } from '../types/academy';
import {
  buildCSV,
  buildFeeSummaryMap,
  calculateFeeSummary,
  canUser,
  filterStudentsByFaculty,
  formatMoney,
  getFacultyOptions,
  getFeeColumnMode,
  getTeacherForClass,
  nextReceiptNumber,
  suggestFeeAmountForType,
  todayISO,
  uid,
} from '../utils/academyLogic';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import { sanitizeCustomFieldsForRecord, validateRequiredCustomFields } from '../utils/dynamicFields';
import { DynamicFormFields, DynamicTableCells, DynamicTableHeaders, TableFieldsManagerButton } from './DynamicFieldsBar';
import { SmartInput, SmartSelect } from './SmartFields';

interface FeesSectionProps {
  db: AcademyDB;
  user: UserAccount;
  prefillStudentId?: string;
  onClearPrefill?: () => void;
  onSavePayment: (payment: FeePayment, isEdit: boolean) => void;
  onDeletePayment: (id: string) => void;
  onSaveExpense?: (expense: ExpenseRecord, isEdit: boolean) => void;
  onDeleteExpense?: (id: string) => void;
  onSaveFeeStructure: (cols: FeeColumn[], rows: FeeStructureRow[]) => void;
  onSaveFeeTypes: (types: string[]) => void;
  onOpenFeeCards: (ids: string[] | null) => void;
  onOpenStudent360: (studentId: string) => void;
  onPrintReceipt: (payment: FeePayment) => void;
  onPrintTable: (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => void;
  onDownloadPdf?: (payment: FeePayment) => void;
  onOpenWhatsAppReceipt: (payment: FeePayment) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const FeesSection: React.FC<FeesSectionProps> = ({
  db,
  user,
  prefillStudentId,
  onClearPrefill,
  onSavePayment,
  onDeletePayment,
  onSaveExpense,
  onDeleteExpense,
  onSaveFeeStructure,
  onSaveFeeTypes,
  onOpenFeeCards,
  onOpenStudent360,
  onPrintReceipt,
  onPrintTable,
  onDownloadPdf,
  onOpenWhatsAppReceipt,
  onToast,
}) => {
  const canDel = canUser(user, 'delete');
  const canEditExisting = canUser(user, 'editExisting', db.securityConfig);
  const canManageExpenses = user.role !== 'teacher' && user.role !== 'student';
  const [activeFinanceTab, setActiveFinanceTab] = useState<'fees' | 'expenses'>('fees');

  const dynamicCtx = useDynamicSchemaOptional();

  // Expense form state
  const [expEditingId, setExpEditingId] = useState('');
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState('Utilities');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(todayISO());
  const [expMethod, setExpMethod] = useState('Cash');
  const [expVendor, setExpVendor] = useState('');
  const [expStatus, setExpStatus] = useState<ExpenseRecord['status']>('Approved');
  const [expNotes, setExpNotes] = useState('');
  const [expCustomFields, setExpCustomFields] = useState<CustomFieldsMap>({});
  const [expSearch, setExpSearch] = useState('');

  // Payment form state
  const [editingId, setEditingId] = useState('');
  const [facultyFilter, setFacultyFilter] = useState('');
  const [studentId, setStudentId] = useState('');
  const [type, setType] = useState('');
  const [totalFeeInput, setTotalFeeInput] = useState('');
  const [amount, setAmount] = useState('');
  const [suggestedNote, setSuggestedNote] = useState('');
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState('Cash');
  const [status, setStatus] = useState<FeePayment['status']>('Paid');
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});

  // Dynamic Fee Structure state
  const [cols, setCols] = useState<FeeColumn[]>(() => db.feeStructureColumns);
  const [rows, setRows] = useState<FeeStructureRow[]>(() =>
    db.classes.map((clsName) => {
      const existing = db.feeStructures.find((r) => r.name === clsName) || { name: clsName };
      const row: FeeStructureRow = { name: clsName };
      db.feeStructureColumns.forEach((c) => {
        row[c.key] = existing[c.key] ?? '';
      });
      return row;
    })
  );
  const [newColLabel, setNewColLabel] = useState('');

  // Custom Fee Types state
  const [feeTypes, setFeeTypes] = useState<string[]>(() => db.feeTypes);
  const [newFeeType, setNewFeeType] = useState('');

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [feePageLimit, setFeePageLimit] = useState<number>(50);
  const [feePage, setFeePage] = useState<number>(1);

  const studentById = useMemo(
    () => new Map(db.students.map((s) => [s.id, s])),
    [db.students]
  );
  const feeSummaryMap = useMemo(() => buildFeeSummaryMap(db), [db]);

  // Handle cross-section prefill jump (e.g. from Student 360° or Admissions)
  useEffect(() => {
    if (prefillStudentId) {
      const targetStu = db.students.find((s) => s.id === prefillStudentId);
      if (targetStu?.className) {
        setFacultyFilter(targetStu.className);
      }
      setStudentId(prefillStudentId);
      const defaultType = db.feeTypes[0] || 'Monthly Tuition';
      setType(defaultType);
      const suggestion = suggestFeeAmountForType(db, prefillStudentId, defaultType);
      if (suggestion.amount > 0) {
        setAmount(String(suggestion.amount));
        setSuggestedNote(suggestion.sourceLabel);
      }
      onClearPrefill?.();
    }
  }, [prefillStudentId, db, onClearPrefill]);

  // Sync rows when classes change externally
  useEffect(() => {
    setCols(db.feeStructureColumns);
    setRows(
      db.classes.map((clsName) => {
        const existing = db.feeStructures.find((r) => r.name === clsName) || { name: clsName };
        const row: FeeStructureRow = { name: clsName };
        db.feeStructureColumns.forEach((c) => {
          row[c.key] = existing[c.key] ?? '';
        });
        return row;
      })
    );
    setFeeTypes(db.feeTypes);
  }, [db.classes, db.feeStructureColumns, db.feeStructures, db.feeTypes]);

  const applyRelationalSuggestion = (sid: string, fType: string) => {
    if (!sid || !fType || editingId) return;
    const suggestion = suggestFeeAmountForType(db, sid, fType);
    if (suggestion.amount > 0) {
      setAmount(String(suggestion.amount));
      setSuggestedNote(suggestion.sourceLabel);
      const fs = calculateFeeSummary(db, sid);
      setStatus(suggestion.amount >= fs.due || fs.due === 0 ? 'Paid' : 'Partial');
    } else {
      setSuggestedNote('');
    }
  };

  const facultyOptions = useMemo(
    () => getFacultyOptions(db.classes, db.students),
    [db.classes, db.students]
  );

  const filteredStudentsForForm = useMemo(
    () => filterStudentsByFaculty(db.students, facultyFilter),
    [db.students, facultyFilter]
  );

  const selectedStudent = useMemo(() => db.students.find((s) => s.id === studentId), [db.students, studentId]);
  const selectedTeachers = useMemo(
    () => (selectedStudent ? getTeacherForClass(db, selectedStudent.className) : []),
    [db, selectedStudent]
  );

  const previewSummary = useMemo(() => {
    const fs = studentId ? calculateFeeSummary(db, studentId) : { total: 0, paid: 0, due: 0 };
    const total = totalFeeInput !== '' ? Math.max(0, Number(totalFeeInput) || 0) : fs.total;
    const payAmt = Number(amount) || 0;
    return {
      total,
      paid: fs.paid,
      due: fs.due,
      remaining: Math.max(0, total - fs.paid - payAmt),
    };
  }, [db, studentId, totalFeeInput, amount]);

  const clearPaymentForm = () => {
    setEditingId('');
    setFacultyFilter('');
    setStudentId('');
    setType('');
    setTotalFeeInput('');
    setAmount('');
    setSuggestedNote('');
    setDate(todayISO());
    setMethod('Cash');
    setStatus('Paid');
    setNotes('');
    setCustomFields({});
  };

  const handlePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !type || Number(amount) <= 0) {
      onToast('Select student, fee type, and a positive payment amount.', 'error');
      return;
    }
    const feeSchema = dynamicCtx?.getFieldsForTable('fees') || [];
    const cfError = validateRequiredCustomFields(feeSchema, customFields);
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }
    const cleanCf = sanitizeCustomFieldsForRecord(customFields);
    const existing = editingId ? db.fees.find((f) => f.id === editingId) : null;
    const rec: FeePayment = {
      id: existing ? existing.id : uid('FEE'),
      receiptNo: existing ? existing.receiptNo : nextReceiptNumber(db.fees),
      studentId,
      type,
      totalFee: totalFeeInput !== '' ? Number(totalFeeInput) : '',
      amount: Number(amount),
      date,
      method,
      status,
      notes: notes.trim(),
      ...(cleanCf ? { customFields: cleanCf } : {}),
    };
    onSavePayment(rec, Boolean(existing));
    clearPaymentForm();
  };

  const handleAddColumn = () => {
    const label = newColLabel.trim();
    if (!label) {
      onToast('Enter a fee column name first.', 'error');
      return;
    }
    if (cols.some((c) => c.label.toLowerCase() === label.toLowerCase())) {
      onToast('Column already exists.', 'error');
      return;
    }
    const key =
      'col_' +
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') +
      '_' +
      Date.now().toString(36).slice(-3);
    const fullLabel = label.includes('(Rs.)') ? label : `${label} (Rs.)`;
    const inferredMode: FeeColumnMode = /transport|bus|hostel/i.test(label) ? 'optional' : 'total';
    const nextCols: FeeColumn[] = [...cols, { key, label: fullLabel, mode: inferredMode }];
    const nextRows = rows.map((r) => ({ ...r, [key]: '' }));
    setCols(nextCols);
    setRows(nextRows);
    setNewColLabel('');
    onSaveFeeStructure(nextCols, nextRows);

    // Keep Payment Fee Types automatically in sync with new Fee Structure columns
    const cleanType = label.replace(/\s*\(Rs\.\)/i, '').trim();
    if (cleanType && !feeTypes.some((ft) => ft.toLowerCase() === cleanType.toLowerCase())) {
      const nextTypes = [...feeTypes, cleanType];
      setFeeTypes(nextTypes);
      onSaveFeeTypes(nextTypes);
    }
  };

  const handleRenameColumn = (idx: number, label: string) => {
    setCols((prev) => prev.map((c, i) => (i === idx ? { ...c, label } : c)));
  };

  const handleColumnModeChange = (idx: number, mode: FeeColumnMode) => {
    const nextCols = cols.map((c, i) => (i === idx ? { ...c, mode } : c));
    setCols(nextCols);
    onSaveFeeStructure(nextCols, rows);
  };

  const handleRemoveColumn = (idx: number) => {
    if (!canDel) {
      onToast('Only Director can remove fee structure columns.', 'error');
      return;
    }
    if (cols.length <= 1) {
      onToast('Keep at least one fee column.', 'error');
      return;
    }
    const target = cols[idx];
    const nextCols = cols.filter((_, i) => i !== idx);
    const nextRows = rows.map((r) => {
      const copy = { ...r };
      delete copy[target.key];
      return copy;
    });
    setCols(nextCols);
    setRows(nextRows);
    onSaveFeeStructure(nextCols, nextRows);
  };

  const handleSaveStructure = () => {
    onSaveFeeStructure(cols, rows);
  };

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.fees.filter((f) => {
      const st = studentById.get(f.studentId);
      const matchQ =
        !q ||
        [f.id, f.receiptNo, st?.name, st?.className, f.type, f.notes]
          .join(' ')
          .toLowerCase()
          .includes(q);
      const matchD = !dateFilter || f.date === dateFilter;
      const matchS = !statusFilter || f.status === statusFilter;
      return matchQ && matchD && matchS;
    });
  }, [db.fees, studentById, search, dateFilter, statusFilter]);

  const totalFeePages = feePageLimit <= 0 ? 1 : Math.max(1, Math.ceil(filteredPayments.length / feePageLimit));
  const safeFeePage = Math.min(feePage, totalFeePages);
  const pagedPayments = useMemo(() => {
    if (feePageLimit <= 0 || filteredPayments.length <= feePageLimit) return filteredPayments;
    const start = (safeFeePage - 1) * feePageLimit;
    return filteredPayments.slice(start, start + feePageLimit);
  }, [filteredPayments, feePageLimit, safeFeePage]);

  const handleExportCSV = () => {
    const csv = buildCSV(
      ['Payment ID', 'Receipt No', 'Student', 'Class', 'Fee Type', 'Amount', 'Date', 'Method', 'Status', 'Notes'],
      filteredPayments.map((f) => {
        const st = studentById.get(f.studentId);
        return [
          f.id,
          f.receiptNo,
          st?.name || 'Unknown',
          st?.className || '—',
          f.type,
          f.amount,
          f.date,
          f.method,
          f.status,
          f.notes,
        ];
      })
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bfa-fees-${todayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const expensesList = useMemo(() => {
    const q = expSearch.trim().toLowerCase();
    return (db.expenses || []).filter(
      (ex) => !q || [ex.title, ex.category, ex.vendor, ex.notes].join(' ').toLowerCase().includes(q)
    );
  }, [db.expenses, expSearch]);

  const totalApprovedExpenses = useMemo(
    () => (db.expenses || []).filter((e) => e.status === 'Approved').reduce((n, e) => n + Number(e.amount || 0), 0),
    [db.expenses]
  );

  const clearExpenseForm = () => {
    setExpEditingId('');
    setExpTitle('');
    setExpAmount('');
    setExpVendor('');
    setExpNotes('');
    setExpStatus('Approved');
    setExpCustomFields({});
  };

  const handleExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveExpense || !canManageExpenses) return;
    const amt = Number(expAmount) || 0;
    if (!expTitle.trim() || amt <= 0) {
      onToast('Enter an expense title and positive amount.', 'error');
      return;
    }
    const expSchema = dynamicCtx?.getFieldsForTable('expenses') || [];
    const cfError = validateRequiredCustomFields(expSchema, expCustomFields);
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }
    const cleanCf = sanitizeCustomFieldsForRecord(expCustomFields);
    onSaveExpense(
      {
        id: expEditingId || uid('EXP'),
        title: expTitle.trim(),
        category: expCategory.trim() || 'Operations',
        amount: amt,
        date: expDate || todayISO(),
        method: expMethod || 'Cash',
        vendor: expVendor.trim(),
        notes: expNotes.trim(),
        status: expStatus,
        ...(cleanCf ? { customFields: cleanCf } : {}),
      },
      Boolean(expEditingId)
    );
    clearExpenseForm();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Fees, Payments &amp; Expenses</h1>
          <p className="text-xs text-slate-500">
            Selecting a Student &amp; Fee Type automatically fetches rates from Class Fee Structure &amp; Admission balance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageExpenses && onSaveExpense && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setActiveFinanceTab('fees')}
                data-testid="finance-tab-fees"
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeFinanceTab === 'fees' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Fee Payments &amp; Structure
              </button>
              <button
                type="button"
                onClick={() => setActiveFinanceTab('expenses')}
                data-testid="finance-tab-expenses"
                className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeFinanceTab === 'expenses' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Receipt className="h-3.5 w-3.5" />
                Expenses Ledger ({(db.expenses || []).length})
              </button>
            </div>
          )}
          <TableFieldsManagerButton
            tableKey={activeFinanceTab === 'expenses' ? 'expenses' : 'fees'}
            tableLabel={activeFinanceTab === 'expenses' ? 'Expenses' : 'Fee Payments'}
          />
          <button
            type="button"
            onClick={() => onOpenFeeCards(null)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 whitespace-nowrap"
          >
            <IdCard className="h-3.5 w-3.5" />
            Print All Fee Cards
          </button>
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

      {activeFinanceTab === 'expenses' && canManageExpenses && onSaveExpense ? (
        <div className="space-y-6" data-testid="expenses-ledger-panel">
          <form onSubmit={handleExpenseSubmit} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {expEditingId ? 'Edit Expense Entry' : 'Record Institutional Expense'}
                </h2>
                <p className="text-xs text-slate-500">
                  Approved Total: <strong className="font-mono-num text-slate-900">{formatMoney(totalApprovedExpenses)}</strong>
                </p>
              </div>
              {expEditingId && (
                <button
                  type="button"
                  onClick={() => {
                    setExpEditingId('');
                    setExpTitle('');
                    setExpAmount('');
                    setExpVendor('');
                    setExpNotes('');
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="expTitle" className="mb-1 block text-xs font-semibold text-slate-700">Expense Title *</label>
                <SmartInput
                  id="expTitle"
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  required
                  placeholder="e.g. Electricity Bill"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="expCat" className="mb-1 block text-xs font-semibold text-slate-700">Category *</label>
                <SmartSelect
                  id="expCat"
                  listKey="expense_categories"
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="Utilities">Utilities</option>
                  <option value="Maintenance">Maintenance</option>
                  <option value="Stationery & Supplies">Stationery &amp; Supplies</option>
                  <option value="Transport & Fuel">Transport &amp; Fuel</option>
                  <option value="Lab & Equipment">Lab &amp; Equipment</option>
                  <option value="Other">Other</option>
                </SmartSelect>
              </div>
              <div>
                <label htmlFor="expAmt" className="mb-1 block text-xs font-semibold text-slate-700">Amount (Rs.) *</label>
                <SmartInput
                  id="expAmt"
                  type="number"
                  min="1"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  required
                  placeholder="e.g. 5000"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="expDate" className="mb-1 block text-xs font-semibold text-slate-700">Date *</label>
                <SmartInput
                  id="expDate"
                  type="date"
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="expMethod" className="mb-1 block text-xs font-semibold text-slate-700">Payment Method</label>
                <SmartSelect
                  id="expMethod"
                  listKey="expense_methods"
                  value={expMethod}
                  onChange={(e) => setExpMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Mobile Wallet">Mobile Wallet</option>
                </SmartSelect>
              </div>
              <div>
                <label htmlFor="expVendor" className="mb-1 block text-xs font-semibold text-slate-700">Vendor / Payee</label>
                <SmartInput
                  id="expVendor"
                  value={expVendor}
                  onChange={(e) => setExpVendor(e.target.value)}
                  placeholder="e.g. WAPDA / Store"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="expStatus" className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
                <SmartSelect
                  id="expStatus"
                  listKey="expense_status"
                  value={expStatus}
                  onChange={(e) => setExpStatus(e.target.value as ExpenseRecord['status'])}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="Approved">Approved</option>
                  <option value="Pending">Pending</option>
                </SmartSelect>
              </div>
              <div>
                <label htmlFor="expNotes" className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
                <SmartInput
                  id="expNotes"
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  placeholder="Voucher or remarks"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="mt-4">
              <DynamicFormFields
                tableKey="expenses"
                values={expCustomFields}
                onChange={setExpCustomFields}
                context={{ name: expTitle, category: expCategory, date: expDate }}
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                {expEditingId ? 'Update Expense' : 'Save Expense Entry'}
              </button>
              <button
                type="button"
                onClick={clearExpenseForm}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {expEditingId ? 'Cancel Edit' : 'Clear Form'}
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Expenses Ledger <span className="font-mono-num text-xs font-normal text-slate-500">· {expensesList.length}</span>
              </h2>
              <div className="flex flex-wrap gap-2">
                <SmartInput
                  type="search"
                  aria-label="Search expenses"
                  value={expSearch}
                  onChange={(e) => setExpSearch(e.target.value)}
                  placeholder="Search expense, category, vendor..."
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    onPrintTable(
                      'Expenses Ledger',
                      ['Title', 'Category', 'Vendor', 'Amount', 'Date', 'Method', 'Status'],
                      expensesList.map((ex) => [
                        ex.title,
                        ex.category,
                        ex.vendor || '—',
                        formatMoney(ex.amount),
                        ex.date,
                        ex.method || 'Cash',
                        ex.status,
                      ]),
                      true
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" /> Print Expenses
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Title</th>
                    <th className="px-3 py-2 font-semibold">Category</th>
                    <th className="px-3 py-2 font-semibold">Vendor</th>
                    <th className="px-3 py-2 text-right font-semibold">Amount</th>
                    <th className="px-3 py-2 font-semibold">Date</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <DynamicTableHeaders tableKey="expenses" thClassName="px-3 py-2 font-semibold" />
                    <th className="px-3 py-2 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expensesList.map((ex) => (
                    <tr key={ex.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-semibold text-slate-900">{ex.title}</td>
                      <td className="px-3 py-2">{ex.category}</td>
                      <td className="px-3 py-2 text-slate-600">{ex.vendor || '—'}</td>
                      <td className="px-3 py-2 text-right font-mono-num font-bold text-slate-900">{formatMoney(ex.amount)}</td>
                      <td className="px-3 py-2 font-mono-num">{ex.date}</td>
                      <td className={`px-3 py-2 font-semibold ${ex.status === 'Approved' ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {ex.status}
                      </td>
                      <DynamicTableCells tableKey="expenses" customFields={ex.customFields} />
                      <td className="px-3 py-2">
                        <div className="flex gap-1.5">
                          {(user.role === 'admin' || ex.status !== 'Approved') && (
                            <button
                              type="button"
                              onClick={() => {
                                setExpEditingId(ex.id);
                                setExpTitle(ex.title);
                                setExpCategory(ex.category);
                                setExpAmount(String(ex.amount));
                                setExpDate(ex.date);
                                setExpMethod(ex.method || 'Cash');
                                setExpVendor(ex.vendor || '');
                                setExpStatus(ex.status);
                                setExpNotes(ex.notes || '');
                                setExpCustomFields(ex.customFields || {});
                              }}
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold"
                            >
                              Edit
                            </button>
                          )}
                          {canDel && onDeleteExpense && (
                            <button
                              type="button"
                              onClick={() => onDeleteExpense(ex.id)}
                              aria-label={`Delete expense ${ex.title}`}
                              className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700"
                            >
                              <Trash2 className="inline h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {expensesList.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-3 py-8 text-center text-slate-500">
                        No expenses recorded yet. Use the form above to record operational expenses.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>

      {/* Record Payment Form */}
      <form onSubmit={handlePaymentSubmit} className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            {editingId ? 'Edit Fee Payment' : 'Record a Fee Payment'}
          </h2>
          <button
            type="button"
            onClick={clearPaymentForm}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            Clear
          </button>
        </div>

        {/* Connected Student Context Banner */}
        {selectedStudent && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/50 px-4 py-2.5 text-xs">
            <div>
              <strong className="text-slate-900">{selectedStudent.name}</strong> ({selectedStudent.className} · Roll{' '}
              {selectedStudent.rollNo || '—'}) · Guardian: {selectedStudent.guardian}
              {selectedTeachers.length > 0 ? ` · Teacher: ${selectedTeachers[0].name}` : ''}
            </div>
            <div className="flex items-center gap-2">
              {previewSummary.due > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAmount(String(previewSummary.due));
                    setSuggestedNote('Full Remaining Balance');
                    setStatus('Paid');
                  }}
                  className="rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                >
                  Fill Full Balance ({formatMoney(previewSummary.due)})
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenStudent360(selectedStudent.id)}
                className="rounded-md border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50"
              >
                Open 360° Profile
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="feeFaculty" className="mb-1 block text-xs font-semibold text-slate-700">
              Select Faculty / Class
            </label>
            <SmartSelect
              id="feeFaculty"
              value={facultyFilter}
              onChange={(e) => {
                const nextFac = e.target.value;
                setFacultyFilter(nextFac);
                if (studentId) {
                  const stu = db.students.find((s) => s.id === studentId);
                  if (nextFac && stu && stu.className.toLowerCase() !== nextFac.toLowerCase()) {
                    setStudentId('');
                    setSuggestedNote('');
                  }
                }
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Faculties / Classes ({db.students.length})</option>
              {facultyOptions.map((fac) => (
                <option key={fac.name} value={fac.name}>
                  {fac.name} ({fac.count})
                </option>
              ))}
            </SmartSelect>
          </div>
          <div>
            <label htmlFor="feeStu" className="mb-1 block text-xs font-semibold text-slate-700">Student *</label>
            <SmartSelect
              id="feeStu"
              value={studentId}
              onChange={(e) => {
                const sid = e.target.value;
                setStudentId(sid);
                applyRelationalSuggestion(sid, type);
              }}
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">
                {filteredStudentsForForm.length === 0 && facultyFilter
                  ? `No students in ${facultyFilter}`
                  : `Select student (${filteredStudentsForForm.length})`}
              </option>
              {filteredStudentsForForm.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({s.className})</option>
              ))}
            </SmartSelect>
          </div>
          <div>
            <label htmlFor="feeType" className="mb-1 block text-xs font-semibold text-slate-700">Fee Type *</label>
            <SmartSelect
              id="feeType"
              listKey="fee_types"
              value={type}
              onChange={(e) => {
                const ft = e.target.value;
                setType(ft);
                applyRelationalSuggestion(studentId, ft);
              }}
              onCustomOptionAdded={(newFt) => {
                if (!feeTypes.some((x) => x.toLowerCase() === newFt.toLowerCase())) {
                  const next = [...feeTypes, newFt];
                  setFeeTypes(next);
                  onSaveFeeTypes(next);
                }
              }}
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Select fee type</option>
              {feeTypes.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </SmartSelect>
          </div>
          <div>
            <label htmlFor="feeTotalOverride" className="mb-1 block text-xs font-semibold text-slate-700">
              Override Total Fee (Optional)
            </label>
            <SmartInput
              id="feeTotalOverride"
              type="number"
              min="0"
              value={totalFeeInput}
              onChange={(e) => setTotalFeeInput(e.target.value)}
              placeholder="Leave blank to use admission total"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between gap-1">
              <label htmlFor="feeAmt" className="text-xs font-semibold text-slate-700">Amount Paid (Rs.) *</label>
              {suggestedNote && (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-700 truncate max-w-[160px]" title={suggestedNote}>
                  <Sparkles className="h-2.5 w-2.5 shrink-0" /> {suggestedNote}
                </span>
              )}
            </div>
            <SmartInput
              id="feeAmt"
              type="number"
              min="1"
              value={amount}
              onChange={(e) => {
                const val = e.target.value;
                setAmount(val);
                setSuggestedNote('');
                const n = Number(val) || 0;
                if (studentId && previewSummary.due > 0 && n > 0) {
                  setStatus(n >= previewSummary.due ? 'Paid' : 'Partial');
                }
              }}
              required
              placeholder="Amount received"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label htmlFor="feeDate" className="mb-1 block text-xs font-semibold text-slate-700">Payment Date *</label>
            <SmartInput
              id="feeDate"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="feeMethod" className="mb-1 block text-xs font-semibold text-slate-700">Payment Method</label>
            <SmartSelect
              id="feeMethod"
              listKey="fee_methods"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Mobile Wallet">Mobile Wallet</option>
              <option value="Cheque">Cheque</option>
              <option value="Other">Other</option>
            </SmartSelect>
          </div>
          <div>
            <label htmlFor="feeStatus" className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
            <SmartSelect
              id="feeStatus"
              listKey="fee_status"
              value={status}
              onChange={(e) => setStatus(e.target.value as FeePayment['status'])}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="Paid">Paid</option>
              <option value="Partial">Partial</option>
              <option value="Pending">Pending</option>
            </SmartSelect>
          </div>
          <div>
            <label htmlFor="feeNotes" className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
            <SmartInput
              id="feeNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Receipt or month note"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="mt-4">
          <DynamicFormFields
            tableKey="fees"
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

        <div className="mt-4 grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
          <div>
            <span className="text-slate-500">Total Fee</span>
            <div className="font-mono-num text-sm font-bold text-slate-900">{formatMoney(previewSummary.total)}</div>
          </div>
          <div>
            <span className="text-slate-500">Paid So Far</span>
            <div className="font-mono-num text-sm font-bold text-emerald-700">{formatMoney(previewSummary.paid)}</div>
          </div>
          <div>
            <span className="text-slate-500">Remaining After Payment</span>
            <div className="font-mono-num text-sm font-bold text-red-600">{formatMoney(previewSummary.remaining)}</div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Save className="h-3.5 w-3.5" />
            {editingId ? 'Update Payment' : 'Save Payment'}
          </button>
          {selectedStudent && previewSummary.due > 0 && (
            <button
              type="button"
              onClick={() => {
                setAmount(String(previewSummary.due));
                setSuggestedNote('Full Remaining Balance');
                setStatus('Paid');
              }}
              className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
            >
              Fill Full Balance ({formatMoney(previewSummary.due)})
            </button>
          )}
          <button
            type="button"
            onClick={clearPaymentForm}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {editingId ? 'Cancel Edit' : 'Clear Form'}
          </button>
        </div>
      </form>

      {/* Dynamic Fee Structure / Rate Setup */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Fee Structure / Rate Setup (Dynamic Columns)</h2>
            <p className="text-xs text-slate-500">
              Adding or updating rates automatically syncs with Admissions, Payment auto-fill, and Custom Fee Types.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onPrintTable(
                  'Class Fee Structure',
                  ['Class / Course', ...cols.map((c) => c.label), 'Base Total', 'Students'],
                  rows.map((r) => {
                    const baseTotal = cols.reduce(
                      (sum, c) => (getFeeColumnMode(c) === 'total' ? sum + (Number(r[c.key]) || 0) : sum),
                      0
                    );
                    const stuCount = db.students.filter((s) => s.className === r.name).length;
                    return [
                      r.name,
                      ...cols.map((c) => formatMoney(Number(r[c.key]) || 0)),
                      formatMoney(baseTotal),
                      stuCount,
                    ];
                  }),
                  true
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Table
            </button>
            <button
              type="button"
              onClick={handleSaveStructure}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              Save Fee Structure
            </button>
          </div>
        </div>

        {/* Dynamic Columns Manager */}
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <SmartInput
              type="text"
              aria-label="New fee structure column name"
              value={newColLabel}
              onChange={(e) => setNewColLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddColumn();
                }
              }}
              placeholder="New column (e.g. Lab Fee, Annual Charges, Books)"
              className="flex-1 min-w-[220px] max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={handleAddColumn}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Column
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {cols.map((col, idx) => (
              <div
                key={col.key}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <SmartInput
                  type="text"
                  aria-label={`Rename column ${col.label}`}
                  value={col.label}
                  onChange={(e) => handleRenameColumn(idx, e.target.value)}
                  className="w-36 border-0 bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
                />
                <SmartSelect
                  aria-label={`Mode for ${col.label}`}
                  value={getFeeColumnMode(col)}
                  onChange={(e) => handleColumnModeChange(idx, e.target.value as FeeColumnMode)}
                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700"
                >
                  <option value="total">Included in total</option>
                  <option value="optional">Optional (checkbox)</option>
                  <option value="info">Info only</option>
                </SmartSelect>
                {canDel && cols.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveColumn(idx)}
                    aria-label={`Remove column ${col.label}`}
                    className="text-red-500 hover:text-red-700 px-1 text-sm font-bold"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Class / Course</th>
                {cols.map((col) => (
                  <th key={col.key} className="px-3 py-2 font-semibold">
                    <div>{col.label}</div>
                    <div className="text-[10px] font-normal text-slate-400">
                      {getFeeColumnMode(col) === 'total'
                        ? 'In total'
                        : getFeeColumnMode(col) === 'optional'
                        ? 'Optional'
                        : 'Info only'}
                    </div>
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-semibold">Base Total</th>
                <th className="px-3 py-2 text-right font-semibold">Students</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, rIdx) => {
                const rowTotal = cols.reduce(
                  (sum, c) => (getFeeColumnMode(c) === 'total' ? sum + (Number(r[c.key]) || 0) : sum),
                  0
                );
                const stuCount = db.students.filter((s) => s.className === r.name).length;
                return (
                  <tr key={r.name} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap">{r.name}</td>
                    {cols.map((col) => (
                      <td key={col.key} className="px-3 py-1.5">
                        <SmartInput
                          type="number"
                          min="0"
                          aria-label={`${r.name} ${col.label}`}
                          value={r[col.key] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRows((prev) =>
                              prev.map((row, idx) => (idx === rIdx ? { ...row, [col.key]: val } : row))
                            );
                          }}
                          placeholder="0"
                          className="w-28 rounded border border-slate-300 px-2 py-1 font-mono-num text-xs"
                        />
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right font-mono-num font-bold text-slate-900">
                      {formatMoney(rowTotal)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num text-slate-600">{stuCount}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={handleSaveStructure}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            Save Fee Structure
          </button>
          <button
            type="button"
            onClick={() =>
              onPrintTable(
                'Class Fee Structure',
                ['Class / Course', ...cols.map((c) => c.label), 'Base Total', 'Students'],
                rows.map((r) => {
                  const baseTotal = cols.reduce(
                    (sum, c) => (getFeeColumnMode(c) === 'total' ? sum + (Number(r[c.key]) || 0) : sum),
                    0
                  );
                  const stuCount = db.students.filter((s) => s.className === r.name).length;
                  return [
                    r.name,
                    ...cols.map((c) => formatMoney(Number(r[c.key]) || 0)),
                    formatMoney(baseTotal),
                    stuCount,
                  ];
                }),
                true
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Fee Structure
          </button>
        </div>

        {/* Custom Fee Types */}
        <div className="mt-6 border-t border-slate-200 pt-5">
          <h3 className="text-sm font-bold text-slate-900">Custom Fee Types (Payment Dropdown)</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            <SmartInput
              type="text"
              aria-label="New fee type"
              value={newFeeType}
              onChange={(e) => setNewFeeType(e.target.value)}
              placeholder="e.g. Uniform Fee"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                const t = newFeeType.trim();
                if (!t) return;
                if (feeTypes.includes(t)) {
                  onToast('Fee type already exists.', 'error');
                  return;
                }
                const next = [...feeTypes, t];
                setFeeTypes(next);
                setNewFeeType('');
                onSaveFeeTypes(next);
              }}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              + Add Fee Type
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {feeTypes.map((ft, idx) => (
              <span
                key={ft}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {ft}
                {canDel && feeTypes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = feeTypes.filter((_, i) => i !== idx);
                      setFeeTypes(next);
                      onSaveFeeTypes(next);
                    }}
                    aria-label={`Remove fee type ${ft}`}
                    className="text-red-500 hover:text-red-700"
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Payment History */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            Payment History <span className="font-mono-num text-xs font-normal text-slate-500">· {filteredPayments.length}</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            <SmartInput
              type="search"
              aria-label="Search payments"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search receipt, student..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <SmartInput
              type="date"
              aria-label="Filter payments by date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <SmartSelect
              aria-label="Filter payments by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All statuses</option>
              <option value="Paid">Paid</option>
              <option value="Partial">Partial</option>
              <option value="Pending">Pending</option>
            </SmartSelect>
            {(search || dateFilter || statusFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setDateFilter('');
                  setStatusFilter('');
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
                  'Fee Payment History',
                  ['Receipt', 'Student', 'Class', 'Fee Type', 'Paid', 'Remaining', 'Date', 'Status'],
                  filteredPayments.map((f) => {
                    const st = studentById.get(f.studentId);
                    const fs = feeSummaryMap.get(f.studentId) || { total: 0, paid: 0, due: 0 };
                    return [
                      f.receiptNo || f.id,
                      st?.name || 'Unknown',
                      st?.className || '—',
                      f.type,
                      formatMoney(f.amount),
                      formatMoney(fs.due),
                      f.date,
                      f.status,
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
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Receipt</th>
                <th className="px-3 py-2 font-semibold">Student</th>
                <th className="px-3 py-2 font-semibold">Class</th>
                <th className="px-3 py-2 font-semibold">Fee Type</th>
                <th className="px-3 py-2 text-right font-semibold">Paid</th>
                <th className="px-3 py-2 text-right font-semibold">Remaining</th>
                <th className="px-3 py-2 font-semibold">Date</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <DynamicTableHeaders tableKey="fees" thClassName="px-3 py-2 font-semibold" />
                <th className="px-3 py-2 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedPayments.map((f) => {
                const st = studentById.get(f.studentId);
                const fs = feeSummaryMap.get(f.studentId) || { total: 0, paid: 0, due: 0 };
                return (
                  <tr key={f.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono-num">{f.receiptNo || f.id}</td>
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
                    <td className="px-3 py-2">{st?.className || '—'}</td>
                    <td className="px-3 py-2">{f.type}</td>
                    <td className="px-3 py-2 text-right font-mono-num font-semibold text-emerald-700">
                      {formatMoney(f.amount)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono-num text-red-600">
                      {formatMoney(fs.due)}
                    </td>
                    <td className="px-3 py-2 font-mono-num">{f.date}</td>
                    <td className="px-3 py-2 font-semibold">{f.status}</td>
                    <DynamicTableCells tableKey="fees" customFields={f.customFields} />
                    <td className="px-3 py-2">
                      <div className="flex gap-1.5">
                        {canEditExisting && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(f.id);
                              setFacultyFilter(st?.className || '');
                              setStudentId(f.studentId);
                              setType(f.type);
                              setTotalFeeInput(f.totalFee !== undefined ? String(f.totalFee) : '');
                              setAmount(String(f.amount));
                              setSuggestedNote('');
                              setDate(f.date);
                              setMethod(f.method);
                              setStatus(f.status);
                              setNotes(f.notes);
                              setCustomFields(f.customFields || {});
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold"
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onPrintReceipt(f)}
                          aria-label={`Print receipt ${f.receiptNo}`}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold"
                        >
                          <Printer className="inline h-3 w-3" />
                        </button>
                        {onDownloadPdf && (
                          <button
                            type="button"
                            onClick={() => onDownloadPdf(f)}
                            aria-label={`Download PDF receipt ${f.receiptNo}`}
                            title="Download PDF"
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <FileText className="inline h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenWhatsAppReceipt(f)}
                          className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700"
                        >
                          WA
                        </button>
                        {canDel && (
                          <button
                            type="button"
                            onClick={() => onDeletePayment(f.id)}
                            aria-label={`Delete payment ${f.receiptNo}`}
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
              {filteredPayments.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-slate-500">No payments recorded.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {filteredPayments.length > 50 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <div>
              Showing <strong className="font-mono-num">{pagedPayments.length}</strong> of{' '}
              <strong className="font-mono-num">{filteredPayments.length}</strong> payments
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Payments per page"
                value={feePageLimit}
                onChange={(e) => {
                  setFeePageLimit(Number(e.target.value));
                  setFeePage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
                <option value={0}>All</option>
              </select>
              {feePageLimit > 0 && totalFeePages > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safeFeePage <= 1}
                    onClick={() => setFeePage((p) => Math.max(1, p - 1))}
                    className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="px-2 font-mono-num">
                    {safeFeePage} / {totalFeePages}
                  </span>
                  <button
                    type="button"
                    disabled={safeFeePage >= totalFeePages}
                    onClick={() => setFeePage((p) => Math.min(totalFeePages, p + 1))}
                    className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
};
