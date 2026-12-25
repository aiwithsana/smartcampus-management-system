import React, { useMemo, useState } from 'react';
import {
  Building2,
  Bus,
  CheckCircle2,
  Copy,
  CreditCard,
  KeyRound,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  AcademyDB,
  CustomFieldsMap,
  FeePayment,
  HostelRoom,
  OnlinePaymentLink,
  TableSchemaKey,
  TransportRoute,
  UserAccount,
} from '../types/academy';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import { calculateFeeSummary, formatMoney, todayISO, uid } from '../utils/academyLogic';
import {
  formatDynamicFieldValue,
  sanitizeCustomFieldsForRecord,
  validateRequiredCustomFields,
} from '../utils/dynamicFields';
import { isPaidEditionActive } from '../utils/promotionEdition';
import {
  DynamicFormFields,
  DynamicTableCells,
  DynamicTableHeaders,
  TableFieldsManagerButton,
} from './DynamicFieldsBar';
import { SmartInput, SmartSelect } from './SmartFields';

interface PaidSuiteSectionProps {
  db: AcademyDB;
  user: UserAccount;
  onUpdateDb: (updater: (prev: AcademyDB) => AcademyDB) => void;
  onOpenCustomizer: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type PaidTab = 'payments' | 'transport' | 'hostel' | 'carrierApi';

export const PaidSuiteSection: React.FC<PaidSuiteSectionProps> = ({
  db,
  user,
  onUpdateDb,
  onOpenCustomizer,
  onToast,
}) => {
  const dynamicCtx = useDynamicSchemaOptional();
  const paidUnlocked = isPaidEditionActive(db.editionConfig);
  const creds = db.editionConfig?.apiCredentials || {};
  const [tab, setTab] = useState<PaidTab>('payments');

  // Online Payment Link form
  const [payStudentId, setPayStudentId] = useState(db.students[0]?.id || '');
  const [payAmount, setPayAmount] = useState('');
  const [payProvider, setPayProvider] = useState<string>(creds.paymentProvider || 'JazzCash');
  const [payCustomFields, setPayCustomFields] = useState<CustomFieldsMap>({});

  // Transport Route form
  const [routeName, setRouteName] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [stops, setStops] = useState('');
  const [routeFee, setRouteFee] = useState('2500');
  const [routeCustomFields, setRouteCustomFields] = useState<CustomFieldsMap>({});
  const [assignStudentByRoute, setAssignStudentByRoute] = useState<Record<string, string>>({});

  // Hostel Room form
  const [blockName, setBlockName] = useState('Iqbal Boys Wing');
  const [roomNo, setRoomNo] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [hostelFee, setHostelFee] = useState('12000');
  const [wardenName, setWardenName] = useState('');
  const [hostelCustomFields, setHostelCustomFields] = useState<CustomFieldsMap>({});
  const [assignStudentByRoom, setAssignStudentByRoom] = useState<Record<string, string>>({});

  // Paid SMS / WhatsApp Carrier Test Broadcast
  const [carrierClass, setCarrierClass] = useState('');
  const [carrierMsg, setCarrierMsg] = useState(
    'Dear Parent, automated campus notice: Please review monthly attendance and fee portal.'
  );

  const routes = db.transportRoutes || [];
  const rooms = db.hostelRooms || [];
  const paymentLinks = db.onlinePaymentLinks || [];
  const activeStudent = useMemo(
    () => db.students.find((s) => s.id === (payStudentId || db.students[0]?.id)) || null,
    [db.students, payStudentId]
  );

  const renderCardCustomBadges = (tableKey: TableSchemaKey, cf?: CustomFieldsMap) => {
    const cols = dynamicCtx?.getFieldsForTable(tableKey).filter((f) => f.showInTable !== false) || [];
    if (!cols.length || !cf) return null;
    const populated = cols.filter((col) => cf[col.key] !== undefined && cf[col.key] !== '');
    if (!populated.length) return null;
    return (
      <div className="flex flex-wrap gap-1.5 pt-1">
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

  if (!paidUnlocked) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center" data-testid="paid-suite-locked">
        <ShieldCheck className="mx-auto h-10 w-10 text-slate-400" />
        <h2 className="mt-3 text-base font-bold text-slate-900">Paid &amp; API Pro Modules Are Hidden in Free Edition</h2>
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
          Your school runs 100% Free of Cost right now. Enable Paid Edition or enter a Paid API Key inside Customize Tables to unlock Online Checkout, Transport GPS Fleet, Hostel Allocation, and Carrier SMS/WhatsApp APIs.
        </p>
        <button
          type="button"
          onClick={onOpenCustomizer}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" /> Open Customize Tables &amp; Edition Switch
        </button>
      </div>
    );
  }

  const handleGeneratePaymentLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStudent) {
      onToast('Select a student first.', 'error');
      return;
    }
    const cfErr = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('onlinePaymentLinks') || [],
      payCustomFields
    );
    if (cfErr) {
      onToast(cfErr, 'error');
      return;
    }
    const due = calculateFeeSummary(db, activeStudent.id).due;
    const amt = Math.max(100, Number(payAmount) || due || 5000);
    const link: OnlinePaymentLink = {
      id: uid('PAY'),
      studentId: activeStudent.id,
      studentName: activeStudent.name,
      className: activeStudent.className,
      amount: amt,
      provider: payProvider,
      referenceCode: `BFA-${Date.now().toString().slice(-6)}`,
      status: 'Pending',
      createdAt: todayISO(),
      customFields: sanitizeCustomFieldsForRecord(payCustomFields),
    };
    onUpdateDb((prev) => ({
      ...prev,
      onlinePaymentLinks: [link, ...(prev.onlinePaymentLinks || [])],
    }));
    setPayAmount('');
    setPayCustomFields({});
    onToast(`Generated ${payProvider} payment link (${formatMoney(amt)}) for ${activeStudent.name}.`);
  };

  const handleMarkLinkSettled = (linkId: string) => {
    const link = paymentLinks.find((l) => l.id === linkId);
    if (!link || link.status === 'Paid') return;
    const feeRec: FeePayment = {
      id: uid('FEE'),
      receiptNo: `ONL-${Date.now().toString().slice(-5)}`,
      studentId: link.studentId,
      type: 'Monthly Tuition',
      amount: link.amount,
      date: todayISO(),
      method: `Online (${link.provider})`,
      status: 'Paid',
      notes: `Gateway Ref: ${link.referenceCode}`,
    };
    onUpdateDb((prev) => ({
      ...prev,
      onlinePaymentLinks: (prev.onlinePaymentLinks || []).map((l) =>
        l.id === linkId ? { ...l, status: 'Paid', paidAt: todayISO() } : l
      ),
      fees: [feeRec, ...prev.fees],
    }));
    onToast(`Settled ${formatMoney(link.amount)} via ${link.provider} into Fee Ledger.`);
  };

  const handleAddRoute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!routeName.trim() || !vehicleNo.trim()) {
      onToast('Enter route name and vehicle plate number.', 'error');
      return;
    }
    const cfErr = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('transportRoutes') || [],
      routeCustomFields
    );
    if (cfErr) {
      onToast(cfErr, 'error');
      return;
    }
    const item: TransportRoute = {
      id: uid('TRN'),
      routeName: routeName.trim(),
      vehicleNo: vehicleNo.trim().toUpperCase(),
      driverName: driverName.trim() || 'Assigned Driver',
      driverPhone: driverPhone.trim(),
      stops: stops.trim() || 'Main Campus Gate',
      monthlyFee: Math.max(0, Number(routeFee) || 2500),
      assignedStudentIds: [],
      gpsStatus: 'At Campus',
      customFields: sanitizeCustomFieldsForRecord(routeCustomFields),
    };
    onUpdateDb((prev) => ({
      ...prev,
      transportRoutes: [item, ...(prev.transportRoutes || [])],
    }));
    setRouteName('');
    setVehicleNo('');
    setDriverName('');
    setDriverPhone('');
    setStops('');
    setRouteCustomFields({});
    onToast('Transport route added to GPS fleet.');
  };

  const handleAddHostelRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomNo.trim()) {
      onToast('Enter room number.', 'error');
      return;
    }
    const cfErr = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('hostelRooms') || [],
      hostelCustomFields
    );
    if (cfErr) {
      onToast(cfErr, 'error');
      return;
    }
    const room: HostelRoom = {
      id: uid('HST'),
      blockName: blockName.trim() || 'Main Block',
      roomNo: roomNo.trim(),
      capacity: Math.max(1, Number(capacity) || 4),
      monthlyFee: Math.max(0, Number(hostelFee) || 12000),
      wardenName: wardenName.trim() || 'Campus Warden',
      occupantStudentIds: [],
      customFields: sanitizeCustomFieldsForRecord(hostelCustomFields),
    };
    onUpdateDb((prev) => ({
      ...prev,
      hostelRooms: [room, ...(prev.hostelRooms || [])],
    }));
    setRoomNo('');
    setHostelCustomFields({});
    onToast(`Added ${room.blockName} — ${room.roomNo}.`);
  };

  return (
    <div className="space-y-6 bfa-view-enter" data-testid="paid-suite-section">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Paid &amp; API Pro Suite (Unlocked)
            </h1>
            <p className="text-xs text-slate-500">
              Commercial enterprise add-ons unlocked via Paid Plan or API Keys: Online Payment Links, GPS Fleet &amp; Bus Billing, Hostel Rooms, and Carrier SMS/WhatsApp Cloud APIs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {tab === 'payments' && (
              <TableFieldsManagerButton tableKey="onlinePaymentLinks" tableLabel="Online Checkout" />
            )}
            {tab === 'transport' && (
              <TableFieldsManagerButton tableKey="transportRoutes" tableLabel="Transport Routes" />
            )}
            {tab === 'hostel' && (
              <TableFieldsManagerButton tableKey="hostelRooms" tableLabel="Hostel Rooms" />
            )}
            {(user.role === 'director' || user.role === 'admin') && (
              <button
                type="button"
                onClick={onOpenCustomizer}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5" /> Manage API Keys &amp; Edition
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-4">
          {(
            [
              { id: 'payments', label: 'Online Fee Checkout', icon: <CreditCard className="h-3.5 w-3.5" /> },
              { id: 'transport', label: 'Transport & GPS Fleet', icon: <Bus className="h-3.5 w-3.5" /> },
              { id: 'hostel', label: 'Hostel & Dormitory', icon: <Building2 className="h-3.5 w-3.5" /> },
              { id: 'carrierApi', label: 'Paid SMS & WA Cloud API', icon: <MessageSquare className="h-3.5 w-3.5" /> },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`paid-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: ONLINE FEE CHECKOUT */}
      {tab === 'payments' && (
        <div className="space-y-4">
          <form onSubmit={handleGeneratePaymentLink} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Generate Online Fee Checkout Link</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <SmartSelect
                aria-label="Student for online checkout link"
                value={activeStudent?.id || ''}
                onChange={(e) => setPayStudentId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                {db.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.className}) · Due: {formatMoney(calculateFeeSummary(db, s.id).due)}
                  </option>
                ))}
              </SmartSelect>
              <SmartSelect
                aria-label="Payment gateway provider"
                listKey="payment_providers"
                value={payProvider}
                onChange={(e) => setPayProvider(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="JazzCash">JazzCash Merchant API</option>
                <option value="EasyPaisa">EasyPaisa Merchant API</option>
                <option value="Stripe">Stripe Checkout</option>
                <option value="Razorpay">Razorpay Gateway</option>
              </SmartSelect>
              <SmartInput
                aria-label="Checkout amount"
                type="number"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder={`Amount (default: ${activeStudent ? calculateFeeSummary(db, activeStudent.id).due || 5000 : 5000})`}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
              />
            </div>
            <DynamicFormFields
              tableKey="onlinePaymentLinks"
              values={payCustomFields}
              onChange={setPayCustomFields}
              context={{
                name: activeStudent?.name,
                className: activeStudent?.className,
                rollNo: activeStudent?.rollNo,
              }}
            />
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" /> Create Checkout Link
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayAmount('');
                  setPayCustomFields({});
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Clear Form
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-2.5 text-sm font-bold text-slate-900">Payment Gateway Invoices ({paymentLinks.length})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Reference</th>
                    <th className="px-3 py-2 font-semibold">Student</th>
                    <th className="px-3 py-2 font-semibold">Gateway</th>
                    <th className="px-3 py-2 text-right font-semibold">Amount</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <DynamicTableHeaders tableKey="onlinePaymentLinks" thClassName="px-3 py-2 font-semibold" />
                    <th className="px-3 py-2 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paymentLinks.map((lnk) => (
                    <tr key={lnk.id}>
                      <td className="px-3 py-2 font-mono-num font-semibold">{lnk.referenceCode}</td>
                      <td className="px-3 py-2">{lnk.studentName} ({lnk.className})</td>
                      <td className="px-3 py-2">{lnk.provider}</td>
                      <td className="px-3 py-2 text-right font-mono-num font-bold">{formatMoney(lnk.amount)}</td>
                      <td className="px-3 py-2 font-semibold">
                        <span className={lnk.status === 'Paid' ? 'text-emerald-700' : 'text-amber-600'}>
                          {lnk.status}
                        </span>
                      </td>
                      <DynamicTableCells
                        tableKey="onlinePaymentLinks"
                        customFields={lnk.customFields}
                        tdClassName="px-3 py-2 text-slate-700"
                      />
                      <td className="px-3 py-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(
                              `${window.location.origin}/pay/${lnk.referenceCode}?amount=${lnk.amount}`
                            );
                            onToast('Payment link copied to clipboard.');
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Copy className="h-3 w-3" /> Copy Link
                        </button>
                        {lnk.status === 'Pending' && (
                          <button
                            type="button"
                            onClick={() => handleMarkLinkSettled(lnk.id)}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Confirm &amp; Post Fee
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {paymentLinks.length === 0 && (
                    <tr>
                      <td
                        colSpan={
                          6 +
                          (dynamicCtx?.getFieldsForTable('onlinePaymentLinks').filter((f) => f.showInTable !== false)
                            .length || 0)
                        }
                        className="px-3 py-6 text-center text-slate-400"
                      >
                        No online invoices generated yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TRANSPORT FLEET */}
      {tab === 'transport' && (
        <div className="space-y-4">
          <form onSubmit={handleAddRoute} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Add School Bus / GPS Route</h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <SmartInput
                aria-label="Route name"
                value={routeName}
                onChange={(e) => setRouteName(e.target.value)}
                placeholder="Route Name (e.g. Route C)"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <SmartInput
                aria-label="Vehicle plate"
                value={vehicleNo}
                onChange={(e) => setVehicleNo(e.target.value)}
                placeholder="Vehicle No (e.g. SWAT-9901)"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
              />
              <SmartInput
                aria-label="Monthly transport fee"
                type="number"
                value={routeFee}
                onChange={(e) => setRouteFee(e.target.value)}
                placeholder="Monthly Fee"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
              />
              <SmartInput
                aria-label="Driver name"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="Driver Name"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <SmartInput
                aria-label="Driver phone"
                value={driverPhone}
                onChange={(e) => setDriverPhone(e.target.value)}
                placeholder="Driver Phone"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
              />
              <SmartInput
                aria-label="Route stops"
                value={stops}
                onChange={(e) => setStops(e.target.value)}
                placeholder="Key Stops (Stop 1 -> Stop 2)"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <DynamicFormFields
              tableKey="transportRoutes"
              values={routeCustomFields}
              onChange={setRouteCustomFields}
              context={{ name: routeName, rollNo: vehicleNo }}
            />
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Bus className="h-3.5 w-3.5" /> Add Route
              </button>
              <button
                type="button"
                onClick={() => {
                  setRouteName('');
                  setVehicleNo('');
                  setDriverName('');
                  setDriverPhone('');
                  setStops('');
                  setRouteFee('2500');
                  setRouteCustomFields({});
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Clear Form
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {routes.map((rt) => (
              <div key={rt.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{rt.routeName}</div>
                    <div className="font-mono-num text-xs text-slate-500">
                      {rt.vehicleNo} · {rt.driverName} ({rt.driverPhone || '—'}) · {formatMoney(rt.monthlyFee)}/mo
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <SmartSelect
                      aria-label={`GPS status for ${rt.routeName}`}
                      listKey="transport_gps_status"
                      value={rt.gpsStatus}
                      onChange={(e) =>
                        onUpdateDb((prev) => ({
                          ...prev,
                          transportRoutes: (prev.transportRoutes || []).map((x) =>
                            x.id === rt.id
                              ? { ...x, gpsStatus: e.target.value as TransportRoute['gpsStatus'] }
                              : x
                          ),
                        }))
                      }
                      className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold"
                    >
                      <option value="At Campus">At Campus</option>
                      <option value="On Route">On Route</option>
                      <option value="Maintenance">Maintenance</option>
                    </SmartSelect>
                    <button
                      type="button"
                      aria-label={`Delete ${rt.routeName}`}
                      onClick={() =>
                        onUpdateDb((prev) => ({
                          ...prev,
                          transportRoutes: (prev.transportRoutes || []).filter((x) => x.id !== rt.id),
                        }))
                      }
                      className="rounded border border-red-200 bg-red-50 p-1 text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="text-xs text-slate-600">{rt.stops}</div>
                {renderCardCustomBadges('transportRoutes', rt.customFields)}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
                  <SmartSelect
                    aria-label={`Assign student to ${rt.routeName}`}
                    value={assignStudentByRoute[rt.id] || db.students[0]?.id || ''}
                    onChange={(e) =>
                      setAssignStudentByRoute((prev) => ({ ...prev, [rt.id]: e.target.value }))
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                  >
                    {db.students.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({s.className})</option>
                    ))}
                  </SmartSelect>
                  <button
                    type="button"
                    onClick={() => {
                      const sid = assignStudentByRoute[rt.id] || db.students[0]?.id;
                      if (!sid || rt.assignedStudentIds.includes(sid)) return;
                      onUpdateDb((prev) => ({
                        ...prev,
                        transportRoutes: (prev.transportRoutes || []).map((x) =>
                          x.id === rt.id
                            ? { ...x, assignedStudentIds: [...x.assignedStudentIds, sid] }
                            : x
                        ),
                      }));
                      onToast('Student assigned to transport route.');
                    }}
                    className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    + Assign Student
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {rt.assignedStudentIds.map((sid) => {
                    const stu = db.students.find((s) => s.id === sid);
                    return (
                      <span key={sid} className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px]">
                        {stu?.name || sid}
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateDb((prev) => ({
                              ...prev,
                              transportRoutes: (prev.transportRoutes || []).map((x) =>
                                x.id === rt.id
                                  ? { ...x, assignedStudentIds: x.assignedStudentIds.filter((id) => id !== sid) }
                                  : x
                              ),
                            }))
                          }
                          className="text-slate-400 hover:text-red-600"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: HOSTEL & DORMITORY */}
      {tab === 'hostel' && (
        <div className="space-y-4">
          <form onSubmit={handleAddHostelRoom} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Add Hostel / Dormitory Room</h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
              <SmartInput
                aria-label="Hostel wing"
                value={blockName}
                onChange={(e) => setBlockName(e.target.value)}
                placeholder="Hostel Wing"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <SmartInput
                aria-label="Room number"
                value={roomNo}
                onChange={(e) => setRoomNo(e.target.value)}
                placeholder="Room No (e.g. Room 105)"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <SmartInput
                aria-label="Room capacity"
                type="number"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                placeholder="Beds"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
              />
              <SmartInput
                aria-label="Hostel monthly fee"
                type="number"
                value={hostelFee}
                onChange={(e) => setHostelFee(e.target.value)}
                placeholder="Monthly Fee"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
              />
              <SmartInput
                aria-label="Warden name"
                value={wardenName}
                onChange={(e) => setWardenName(e.target.value)}
                placeholder="Warden Name"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <DynamicFormFields
              tableKey="hostelRooms"
              values={hostelCustomFields}
              onChange={setHostelCustomFields}
              context={{ name: wardenName, rollNo: roomNo, className: blockName }}
            />
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Building2 className="h-3.5 w-3.5" /> Add Room
              </button>
              <button
                type="button"
                onClick={() => {
                  setRoomNo('');
                  setWardenName('');
                  setHostelCustomFields({});
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Clear Form
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {rooms.map((rm) => (
              <div key={rm.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{rm.blockName} · {rm.roomNo}</div>
                    <div className="font-mono-num text-xs text-slate-500">
                      Occupancy: {rm.occupantStudentIds.length}/{rm.capacity} beds · Warden: {rm.wardenName} · {formatMoney(rm.monthlyFee)}/mo
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete ${rm.roomNo}`}
                    onClick={() =>
                      onUpdateDb((prev) => ({
                        ...prev,
                        hostelRooms: (prev.hostelRooms || []).filter((x) => x.id !== rm.id),
                      }))
                    }
                    className="rounded border border-red-200 bg-red-50 p-1 text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {renderCardCustomBadges('hostelRooms', rm.customFields)}
                <div className="flex items-center gap-2">
                  <SmartSelect
                    aria-label={`Assign occupant to ${rm.roomNo}`}
                    value={assignStudentByRoom[rm.id] || db.students[0]?.id || ''}
                    onChange={(e) => setAssignStudentByRoom((prev) => ({ ...prev, [rm.id]: e.target.value }))}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                  >
                    {db.students.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({s.className})</option>
                    ))}
                  </SmartSelect>
                  <button
                    type="button"
                    onClick={() => {
                      const sid = assignStudentByRoom[rm.id] || db.students[0]?.id;
                      if (!sid || rm.occupantStudentIds.includes(sid)) return;
                      if (rm.occupantStudentIds.length >= rm.capacity) {
                        onToast('Room is already at full capacity.', 'error');
                        return;
                      }
                      onUpdateDb((prev) => ({
                        ...prev,
                        hostelRooms: (prev.hostelRooms || []).map((x) =>
                          x.id === rm.id ? { ...x, occupantStudentIds: [...x.occupantStudentIds, sid] } : x
                        ),
                      }));
                      onToast('Resident assigned to hostel room.');
                    }}
                    className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    + Allocate Bed
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {rm.occupantStudentIds.map((sid) => {
                    const stu = db.students.find((s) => s.id === sid);
                    return (
                      <span key={sid} className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px]">
                        {stu?.name || sid}
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateDb((prev) => ({
                              ...prev,
                              hostelRooms: (prev.hostelRooms || []).map((x) =>
                                x.id === rm.id
                                  ? { ...x, occupantStudentIds: x.occupantStudentIds.filter((id) => id !== sid) }
                                  : x
                              ),
                            }))
                          }
                          className="text-slate-400 hover:text-red-600"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: PAID SMS / WHATSAPP CLOUD API */}
      {tab === 'carrierApi' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Connected Paid SMS &amp; WhatsApp Cloud APIs</h2>
              <p className="text-xs text-slate-500">
                Uses your configured commercial carrier credentials for automated bulk SMS &amp; official WhatsApp Cloud templates.
              </p>
            </div>
            <div className="font-mono-num text-xs text-slate-600">
              SMS API: <strong>{creds.smsGatewayApiKey ? 'Connected' : 'Not Set'}</strong> · WhatsApp Cloud:{' '}
              <strong>{creds.whatsappCloudToken ? 'Connected' : 'Not Set'}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <SmartSelect
              aria-label="Target class for API dispatch"
              value={carrierClass}
              onChange={(e) => setCarrierClass(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              <option value="">All Classes ({db.students.length} students)</option>
              {db.classes.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </SmartSelect>
            <SmartInput
              aria-label="Carrier API broadcast message"
              value={carrierMsg}
              onChange={(e) => setCarrierMsg(e.target.value)}
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              const count = db.students.filter((s) => !carrierClass || s.className === carrierClass).length;
              onToast(`Queued ${count} official API dispatch message(s) via commercial gateway.`);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Send className="h-3.5 w-3.5" /> Queue Automated Carrier Dispatch
          </button>
        </div>
      )}
    </div>
  );
};
