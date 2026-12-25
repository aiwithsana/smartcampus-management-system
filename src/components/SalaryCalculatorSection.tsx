import React, { useMemo, useState } from 'react';
import { Calculator, Percent, Plus, Save, Shuffle, Trash2, TrendingUp } from 'lucide-react';
import type { AcademyDB, CustomFieldsMap, TeacherSalaryRecord, UserAccount } from '../types/academy';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import {
  calculatePercentageBreakdown,
  calculateSalaryIncrement,
  canUser,
  formatMoney,
  ROLE_LABELS,
  todayISO,
  uid,
} from '../utils/academyLogic';
import {
  sanitizeCustomFieldsForRecord,
  validateRequiredCustomFields,
} from '../utils/dynamicFields';
import {
  DynamicFormFields,
  DynamicTableCells,
  DynamicTableHeaders,
  TableFieldsManagerButton,
} from './DynamicFieldsBar';
import { SmartInput, SmartSelect } from './SmartFields';

interface SalaryCalculatorSectionProps {
  db: AcademyDB;
  user: UserAccount;
  onSaveSalaryRecord: (record: TeacherSalaryRecord, isEdit: boolean) => void;
  onDeleteSalaryRecord: (id: string) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const SalaryCalculatorSection: React.FC<SalaryCalculatorSectionProps> = ({
  db,
  user,
  onSaveSalaryRecord,
  onDeleteSalaryRecord,
  onToast,
}) => {
  const dynamicCtx = useDynamicSchemaOptional();
  const canEditPayroll = canUser(user, 'payroll');
  const canDel = canUser(user, 'delete');

  const staffOptions = useMemo(
    () => db.users.filter((u) => u.role === 'teacher' || u.role === 'operator' || u.role === 'class4' || u.role === 'bodyguard'),
    [db.users]
  );

  // Teacher Salary Increment Calculator state
  const [editingId, setEditingId] = useState('');
  const [selectedUserId, setSelectedUserId] = useState(() => staffOptions[0]?.id || '');
  const [staffName, setStaffName] = useState(() => staffOptions[0]?.name || '');
  const [roleLabel, setRoleLabel] = useState(() => (staffOptions[0] ? ROLE_LABELS[staffOptions[0].role] : 'Teacher'));
  const [baseSalaryInput, setBaseSalaryInput] = useState('45000');
  const [incrementPctInput, setIncrementPctInput] = useState('10');
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});

  const resetSalaryForm = () => {
    setEditingId('');
    setNotes('');
    setCustomFields({});
  };

  const liveIncrement = useMemo(
    () => calculateSalaryIncrement(Number(baseSalaryInput) || 0, Number(incrementPctInput) || 0),
    [baseSalaryInput, incrementPctInput]
  );

  // Random & General Percentage Finder Table state
  const [randomBase, setRandomBase] = useState('25000');
  const [customPct, setCustomPct] = useState('10');
  const [savedRandomRows, setSavedRandomRows] = useState<
    { id: string; label: string; base: number; pct: number; part: number; added: number }[]
  >([
    { id: 'RND-1', label: 'Sample Tuition Discount / Hike', base: 16000, pct: 10, part: 1600, added: 17600 },
    { id: 'RND-2', label: 'Lab Equipment Budget', base: 48500, pct: 15, part: 7275, added: 55775 },
  ]);
  const [randomLabel, setRandomLabel] = useState('');

  const breakdownRows = useMemo(
    () => calculatePercentageBreakdown(Number(randomBase) || 0, Number(customPct) || 0),
    [randomBase, customPct]
  );

  const visibleSalaryRecords = useMemo(() => {
    if (canEditPayroll) return db.salaryRecords || [];
    return (db.salaryRecords || []).filter(
      (r) => r.userId === user.id || r.staffName.toLowerCase() === user.name.toLowerCase()
    );
  }, [db.salaryRecords, canEditPayroll, user]);

  const handleSaveSalary = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditPayroll) return;
    if (!staffName.trim() || liveIncrement.baseSalary <= 0) {
      onToast('Enter staff name and a valid positive base salary.', 'error');
      return;
    }
    const cfError = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('salaryRecords') || [],
      customFields
    );
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }
    const rec: TeacherSalaryRecord = {
      id: editingId || uid('SAL'),
      userId: selectedUserId || undefined,
      staffName: staffName.trim(),
      roleLabel: roleLabel || 'Teacher',
      baseSalary: liveIncrement.baseSalary,
      incrementPct: liveIncrement.incrementPct,
      incrementAmount: liveIncrement.incrementAmount,
      newSalary: liveIncrement.newSalary,
      effectiveDate: todayISO(),
      notes: notes.trim(),
      customFields: sanitizeCustomFieldsForRecord(customFields),
    };
    onSaveSalaryRecord(rec, Boolean(editingId));
    resetSalaryForm();
  };

  const pickRandomNumber = () => {
    const samples = [1250, 4800, 12500, 18750, 27400, 35000, 47800, 62500, 84000, 125000];
    const randomVal = samples[Math.floor(Math.random() * samples.length)];
    const randomPcts = [5, 10, 12, 15, 18, 20, 25];
    const randomPct = randomPcts[Math.floor(Math.random() * randomPcts.length)];
    setRandomBase(String(randomVal));
    setCustomPct(String(randomPct));
  };

  return (
    <div className="space-y-6 bfa-view-enter">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200/80 bg-gradient-to-r from-slate-900 via-indigo-900 to-blue-800 p-5 text-white shadow-md sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
            <TrendingUp className="h-4 w-4" />
            Teacher Salary Increment &amp; Percentage Analytics
          </div>
          <h1 className="mt-1 text-xl font-bold tracking-tight">
            Salary Increment Calculator &amp; Random Percentage Table
          </h1>
          <p className="mt-0.5 text-xs text-blue-100/90">
            Enter a teacher&apos;s salary to preview the exact increased salary right beside it, or compute 10% and any random percentage across any amount.
          </p>
        </div>
        <div className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 font-mono-num text-xs backdrop-blur shrink-0">
          <div className="text-[10px] text-blue-200">Saved Payroll Records</div>
          <div className="text-lg font-bold text-white">{visibleSalaryRecords.length}</div>
        </div>
      </div>

      {/* 1. Teacher Salary Increment Calculator (Shows New Increased Salary Right Beside Entered Salary) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-blue-700" />
            <h2 className="text-base font-bold text-slate-900">
              Teacher &amp; Staff Salary Increment Calculator
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <TableFieldsManagerButton
              tableKey="salaryRecords"
              tableLabel="Payroll & Salary"
              compact
            />
            <div className="flex flex-wrap gap-1.5">
              {[5, 10, 12, 15, 20, 25].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setIncrementPctInput(String(p))}
                  className={`rounded-lg border px-2.5 py-1 font-mono-num text-xs font-semibold transition-colors ${
                    Number(incrementPctInput) === p
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  +{p}%
                </button>
              ))}
            </div>
          </div>
        </div>

        <form onSubmit={handleSaveSalary} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5 items-end">
            <div>
              <label htmlFor="salStaffSelect" className="mb-1 block text-xs font-semibold text-slate-700">
                Teacher / Staff Member
              </label>
              <SmartSelect
                id="salStaffSelect"
                value={selectedUserId}
                onChange={(e) => {
                  const uidVal = e.target.value;
                  setSelectedUserId(uidVal);
                  const found = staffOptions.find((u) => u.id === uidVal);
                  if (found) {
                    setStaffName(found.name);
                    setRoleLabel(ROLE_LABELS[found.role]);
                  }
                }}
                disabled={!canEditPayroll}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
              >
                <option value="">Custom Name</option>
                {staffOptions.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({ROLE_LABELS[u.role]})
                  </option>
                ))}
              </SmartSelect>
            </div>

            <div>
              <label htmlFor="salBaseInput" className="mb-1 block text-xs font-semibold text-slate-700">
                Entered Base Salary (Rs.) *
              </label>
              <SmartInput
                id="salBaseInput"
                type="number"
                min="0"
                step="any"
                value={baseSalaryInput}
                onChange={(e) => setBaseSalaryInput(e.target.value)}
                required
                placeholder="e.g. 45000"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num font-bold text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label htmlFor="salPctInput" className="mb-1 block text-xs font-semibold text-slate-700">
                Increment Percentage (%) *
              </label>
              <SmartInput
                id="salPctInput"
                type="number"
                step="any"
                value={incrementPctInput}
                onChange={(e) => setIncrementPctInput(e.target.value)}
                required
                placeholder="e.g. 10"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num font-bold text-blue-700 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            {/* Live Increased Salary Output right in front of / alongside the entered salary */}
            <div
              className="sm:col-span-2 rounded-xl border-2 border-emerald-300 bg-gradient-to-r from-emerald-50 to-teal-50 px-4 py-2.5"
              data-testid="live-increased-salary-box"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-800">
                <span>New Salary After +{liveIncrement.incrementPct}% Increment</span>
                <span className="font-mono-num">+{formatMoney(liveIncrement.incrementAmount)}</span>
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2">
                <span className="font-mono-num text-xs text-slate-500 line-through">
                  {formatMoney(liveIncrement.baseSalary)}
                </span>
                <span className="font-mono-num text-xl font-extrabold text-emerald-800">
                  {formatMoney(liveIncrement.newSalary)}
                </span>
              </div>
            </div>
          </div>

          {canEditPayroll && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end border-t border-slate-100 pt-3">
                <div>
                  <label htmlFor="salCustomName" className="mb-1 block text-xs font-semibold text-slate-700">
                    Staff Name on Register *
                  </label>
                  <SmartInput
                    id="salCustomName"
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    required
                    placeholder="Teacher / Staff name"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="salRoleLabel" className="mb-1 block text-xs font-semibold text-slate-700">
                    Role / Designation
                  </label>
                  <SmartSelect
                    id="salRoleLabel"
                    listKey="salary_roles"
                    value={roleLabel}
                    onChange={(e) => setRoleLabel(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="Teacher">Teacher</option>
                    <option value="Principal">Principal</option>
                    <option value="Admin">Admin</option>
                    <option value="Accountant">Accountant</option>
                    <option value="Data Entry Operator">Data Entry Operator</option>
                    <option value="Class IV">Class IV</option>
                    <option value="Bodyguard">Bodyguard</option>
                  </SmartSelect>
                </div>
                <div>
                  <label htmlFor="salNotes" className="mb-1 block text-xs font-semibold text-slate-700">
                    Increment Note
                  </label>
                  <SmartInput
                    id="salNotes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Annual increment 10%"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>

              <DynamicFormFields
                tableKey="salaryRecords"
                values={customFields}
                onChange={setCustomFields}
                context={{ name: staffName, className: roleLabel }}
              />

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={resetSalaryForm}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {editingId ? 'Cancel Edit' : 'Clear Form'}
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Save className="h-3.5 w-3.5" />
                  {editingId ? 'Update Salary Record' : 'Apply & Save Salary'}
                </button>
              </div>
            </>
          )}
        </form>

        {/* Teacher Salary Ledger */}
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Staff / Teacher</th>
                <th className="px-3 py-2 font-semibold">Role</th>
                <th className="px-3 py-2 text-right font-semibold">Base Salary</th>
                <th className="px-3 py-2 text-right font-semibold">Increment %</th>
                <th className="px-3 py-2 text-right font-semibold">Increment (+)</th>
                <th className="px-3 py-2 text-right font-semibold">New Increased Salary</th>
                <th className="px-3 py-2 font-semibold">Effective Date</th>
                <DynamicTableHeaders tableKey="salaryRecords" thClassName="px-3 py-2 font-semibold" />
                {canEditPayroll && <th className="px-3 py-2 font-semibold">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleSalaryRecords.map((rec) => (
                <tr key={rec.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-semibold text-slate-900">
                    {rec.staffName}
                    {rec.notes && <div className="text-[11px] font-normal text-slate-500">{rec.notes}</div>}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{rec.roleLabel}</td>
                  <td className="px-3 py-2 text-right font-mono-num">{formatMoney(rec.baseSalary)}</td>
                  <td className="px-3 py-2 text-right font-mono-num font-bold text-blue-700">+{rec.incrementPct}%</td>
                  <td className="px-3 py-2 text-right font-mono-num text-emerald-700">+{formatMoney(rec.incrementAmount)}</td>
                  <td className="px-3 py-2 text-right font-mono-num text-sm font-extrabold text-emerald-800">
                    {formatMoney(rec.newSalary)}
                  </td>
                  <td className="px-3 py-2 font-mono-num text-slate-500">{rec.effectiveDate}</td>
                  <DynamicTableCells tableKey="salaryRecords" customFields={rec.customFields} tdClassName="px-3 py-2 text-slate-700" />
                  {canEditPayroll && (
                    <td className="px-3 py-2">
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(rec.id);
                            setSelectedUserId(rec.userId || '');
                            setStaffName(rec.staffName);
                            setRoleLabel(rec.roleLabel);
                            setBaseSalaryInput(String(rec.baseSalary));
                            setIncrementPctInput(String(rec.incrementPct));
                            setNotes(rec.notes || '');
                            setCustomFields(rec.customFields ? { ...rec.customFields } : {});
                          }}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold"
                        >
                          Edit
                        </button>
                        {canDel && (
                          <button
                            type="button"
                            onClick={() => onDeleteSalaryRecord(rec.id)}
                            aria-label={`Delete salary record for ${rec.staffName}`}
                            className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] text-red-700"
                          >
                            <Trash2 className="inline h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {visibleSalaryRecords.length === 0 && (
                <tr>
                  <td
                    colSpan={
                      (canEditPayroll ? 8 : 7) +
                      (dynamicCtx?.getFieldsForTable('salaryRecords').filter((f) => f.showInTable !== false).length || 0)
                    }
                    className="px-3 py-6 text-center text-slate-500"
                  >
                    No salary increment records saved yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. Random & Custom Percentage Breakdown Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Percent className="h-4 w-4 text-indigo-700" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Random &amp; Custom Percentage Table (Find 10% or Any % Instantly)
              </h2>
              <p className="text-xs text-slate-500">
                Enter any value or generate a random amount to instantly view 10%, 15%, 20%, and custom percentages side by side.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={pickRandomNumber}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
          >
            <Shuffle className="h-3.5 w-3.5" />
            Random Amount &amp; %
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4 items-end mb-4">
          <div>
            <label htmlFor="rndAmountInput" className="mb-1 block text-xs font-semibold text-slate-700">
              Any Base Amount / Number
            </label>
            <SmartInput
              id="rndAmountInput"
              type="number"
              min="0"
              step="any"
              value={randomBase}
              onChange={(e) => setRandomBase(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num font-bold"
            />
          </div>
          <div>
            <label htmlFor="rndCustomPct" className="mb-1 block text-xs font-semibold text-slate-700">
              Custom % to Highlight
            </label>
            <SmartInput
              id="rndCustomPct"
              type="number"
              step="any"
              value={customPct}
              onChange={(e) => setCustomPct(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num font-bold text-indigo-700"
            />
          </div>
          <div>
            <label htmlFor="rndLabelInput" className="mb-1 block text-xs font-semibold text-slate-700">
              Pin Label (Optional)
            </label>
            <SmartInput
              id="rndLabelInput"
              value={randomLabel}
              onChange={(e) => setRandomLabel(e.target.value)}
              placeholder="e.g. 10% Bonus Check"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const baseVal = Number(randomBase) || 0;
              const pctVal = Number(customPct) || 0;
              const calc = calculateSalaryIncrement(baseVal, pctVal);
              setSavedRandomRows((prev) => [
                {
                  id: uid('RND'),
                  label: randomLabel.trim() || `${pctVal}% of ${baseVal.toLocaleString()}`,
                  base: baseVal,
                  pct: pctVal,
                  part: calc.incrementAmount,
                  added: calc.newSalary,
                },
                ...prev,
              ]);
              setRandomLabel('');
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" /> Pin to Custom Table
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Percentage</th>
                  <th className="px-3 py-2 text-right font-semibold">% of {Number(randomBase || 0).toLocaleString()}</th>
                  <th className="px-3 py-2 text-right font-semibold">Increased (+%)</th>
                  <th className="px-3 py-2 text-right font-semibold">Decreased (-%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {breakdownRows.map((row) => {
                  const isFocus = row.pct === (Number(customPct) || 0) || row.pct === 10;
                  return (
                    <tr key={row.pct} className={isFocus ? 'bg-blue-50/70' : 'hover:bg-slate-50'}>
                      <td className="px-3 py-2 font-mono-num font-bold text-slate-900">
                        {row.pct}% {row.pct === Number(customPct) ? '(Selected)' : ''}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num font-bold text-blue-700">
                        {row.amountOfBase.toLocaleString('en-PK')}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num font-semibold text-emerald-700">
                        {row.increasedTotal.toLocaleString('en-PK')}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-slate-600">
                        {row.decreasedTotal.toLocaleString('en-PK')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <h3 className="mb-2.5 text-xs font-bold text-slate-900">Pinned Percentage Calculations</h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {savedRandomRows.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{item.label}</div>
                    <div className="font-mono-num text-[11px] text-slate-500">
                      {item.pct}% of {item.base.toLocaleString()} = <strong className="text-blue-700">{item.part.toLocaleString()}</strong> · +%: <strong className="text-emerald-700">{item.added.toLocaleString()}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSavedRandomRows((prev) => prev.filter((x) => x.id !== item.id))}
                    aria-label={`Remove ${item.label}`}
                    className="text-slate-400 hover:text-red-600 px-1"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
