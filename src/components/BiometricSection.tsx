import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Fingerprint,
  LogIn,
  LogOut,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type { AcademyDB, BiometricLog, BiometricProfile, UserAccount } from '../types/academy';
import { canUser, ROLE_LABELS, todayISO, uid } from '../utils/academyLogic';
import { type BiometricDeviceMode, enrollStrictBiometricProfile, verifyStrictBiometricScan } from '../utils/biometricClient';
import { SmartSelect } from './SmartFields';

interface BiometricSectionProps {
  db: AcademyDB;
  user: UserAccount;
  onEnrollBiometric: (profile: BiometricProfile) => void;
  onRemoveBiometric: (profileId: string) => void;
  onRecordBiometricPunch: (log: BiometricLog, markStudentPresent?: { studentId: string; className: string }) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type EntityFilter = 'director' | 'staff' | 'student';

export const BiometricSection: React.FC<BiometricSectionProps> = ({
  db,
  user,
  onEnrollBiometric,
  onRemoveBiometric,
  onRecordBiometricPunch,
  onToast,
}) => {
  const isAdmin = user.role === 'director' || user.role === 'operator';
  const canDel = canUser(user, 'delete');
  const today = todayISO();

  const [entityType, setEntityType] = useState<EntityFilter>(() => {
    if (user.role === 'student') return 'student';
    if (user.role === 'director') return 'director';
    return 'staff';
  });
  const [selectedEntityId, setSelectedEntityId] = useState<string>(() => {
    if (user.role === 'student' && user.studentId) return user.studentId;
    return user.id;
  });
  const [punchAction, setPunchAction] = useState<'Check In' | 'Check Out'>('Check In');
  const [deviceMode, setDeviceMode] = useState<BiometricDeviceMode>('auto');
  const [scanning, setScanning] = useState(false);
  const [lastVerified, setLastVerified] = useState<{ name: string; action: string; time: string; method: string } | null>(
    null
  );
  const [filterRole, setFilterRole] = useState<'all' | EntityFilter>('all');

  const selectableEntities = useMemo(() => {
    if (!isAdmin) {
      if (user.role === 'student') {
        const st = db.students.find((s) => s.id === user.studentId);
        return st
          ? [
              {
                entityType: 'student' as const,
                entityId: st.id,
                userId: user.id,
                displayName: st.name,
                roleLabel: `Student · ${st.className}`,
                sub: `Roll ${st.rollNo}`,
                className: st.className,
              },
            ]
          : [];
      }
      return [
        {
          entityType: 'staff' as const,
          entityId: user.id,
          userId: user.id,
          displayName: user.name,
          roleLabel: ROLE_LABELS[user.role],
          sub: user.username,
          className: '',
        },
      ];
    }

    if (entityType === 'director') {
      return db.users
        .filter((u) => u.role === 'director')
        .map((u) => ({
          entityType: 'director' as const,
          entityId: u.id,
          userId: u.id,
          displayName: u.name,
          roleLabel: 'Director',
          sub: u.username,
          className: '',
        }));
    }

    if (entityType === 'staff') {
      return db.users
        .filter((u) => u.role !== 'director' && u.role !== 'student')
        .map((u) => ({
          entityType: 'staff' as const,
          entityId: u.id,
          userId: u.id,
          displayName: u.name,
          roleLabel: ROLE_LABELS[u.role],
          sub: u.username,
          className: '',
        }));
    }

    return db.students.map((st) => {
      const linked = db.users.find((u) => u.role === 'student' && u.studentId === st.id);
      return {
        entityType: 'student' as const,
        entityId: st.id,
        userId: linked?.id,
        displayName: st.name,
        roleLabel: `Student · ${st.className}`,
        sub: `Roll ${st.rollNo} · ${st.id}`,
        className: st.className,
      };
    });
  }, [db.users, db.students, entityType, isAdmin, user]);

  const activeTarget = useMemo(
    () => selectableEntities.find((e) => e.entityId === selectedEntityId) || selectableEntities[0] || null,
    [selectableEntities, selectedEntityId]
  );

  const existingProfile = useMemo(
    () =>
      activeTarget
        ? (db.biometricProfiles || []).find(
            (p) => p.entityId === activeTarget.entityId && p.entityType === activeTarget.entityType
          )
        : undefined,
    [db.biometricProfiles, activeTarget]
  );

  const handleEnrollAndScan = async (autoVerifyAfter = false) => {
    if (!activeTarget) {
      onToast('Select a Director, Staff member, or Student first.', 'error');
      return;
    }
    setScanning(true);
    try {
      let profile = existingProfile;
      if (!profile) {
        const enrolled = await enrollStrictBiometricProfile({
          entityType: activeTarget.entityType,
          entityId: activeTarget.entityId,
          userId: activeTarget.userId,
          displayName: activeTarget.displayName,
          roleLabel: activeTarget.roleLabel,
          deviceMode,
        });
        profile = enrolled.profile;
        onEnrollBiometric(profile);
        if (!autoVerifyAfter) {
          onToast(enrolled.message);
        }
      }

      if (autoVerifyAfter && profile) {
        const verification = await verifyStrictBiometricScan(profile, {
          entityType: activeTarget.entityType,
          entityId: activeTarget.entityId,
        });
        if (!verification.ok) {
          onToast(verification.error || 'Fingerprint verification rejected.', 'error');
          return;
        }
        const timeStr = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        });
        const log: BiometricLog = {
          id: uid('BLOG'),
          profileId: profile.id,
          entityType: profile.entityType,
          entityId: profile.entityId,
          displayName: profile.displayName,
          roleLabel: profile.roleLabel,
          date: today,
          time: timeStr,
          action: punchAction,
          method: profile.method,
          status: 'Verified',
        };
        onRecordBiometricPunch(
          log,
          profile.entityType === 'student' && punchAction === 'Check In' && activeTarget.className
            ? { studentId: profile.entityId, className: activeTarget.className }
            : undefined
        );
        setLastVerified({
          name: profile.displayName,
          action: punchAction,
          time: timeStr,
          method: profile.method === 'webauthn' ? 'Device Passkey' : 'Fingerprint Pad',
        });
      }
    } finally {
      setScanning(false);
    }
  };

  const profiles = db.biometricProfiles || [];
  const logs = useMemo(() => {
    const all = (db.biometricLogs || []).slice().reverse();
    if (!isAdmin) {
      const myEntityId = user.role === 'student' && user.studentId ? user.studentId : user.id;
      return all.filter((l) => l.entityId === myEntityId);
    }
    return filterRole === 'all' ? all : all.filter((l) => l.entityType === filterRole);
  }, [db.biometricLogs, isAdmin, user, filterRole]);

  const todayPunches = (db.biometricLogs || []).filter((l) => l.date === today);

  return (
    <div className="space-y-6 bfa-view-enter">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-950 via-blue-900 to-indigo-800 p-5 text-white shadow-md sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-200">
            <Fingerprint className="h-4 w-4" />
            Biometric Security &amp; Attendance System
          </div>
          <h1 className="mt-1 text-xl font-bold tracking-tight">
            Director, Staff &amp; Student Biometric Console
          </h1>
          <p className="mt-0.5 text-xs text-blue-100/90">
            Enroll biometric templates, scan instant Check-In / Check-Out punches (syncing Student Attendance automatically), and enable 1-Tap Biometric Sign-In.
          </p>
        </div>
        <div className="flex items-center gap-3 font-mono-num text-xs shrink-0">
          <div className="rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 backdrop-blur">
            <div className="text-[10px] text-blue-200">Enrolled Profiles</div>
            <div className="text-lg font-bold text-white">{profiles.length}</div>
          </div>
          <div className="rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 backdrop-blur">
            <div className="text-[10px] text-blue-200">Punches Today</div>
            <div className="text-lg font-bold text-emerald-300">{todayPunches.length}</div>
          </div>
        </div>
      </div>

      {/* Scanner + Enrollment Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Target Selector & Controls */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">1. Select Person &amp; Biometric Action</h2>
              <p className="text-xs text-slate-500">Works for Director, Teachers/Staff, and Students.</p>
            </div>
            {existingProfile ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Enrolled
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-amber-700">Not enrolled yet</span>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="text-[11px] font-bold text-slate-700">
              Fingerprint Device Mode (Mobile, Laptop or External USB Reader)
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {(
                [
                  { id: 'auto', label: 'Auto Detect', hint: 'Phone, Laptop or USB' },
                  { id: 'platform', label: 'On-Device Sensor', hint: 'Touch ID / Hello / Android' },
                  { id: 'external', label: 'External USB Scanner', hint: 'USB / Roaming Key' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`bio-mode-${m.id}`}
                  onClick={() => setDeviceMode(m.id)}
                  className={`rounded-lg border px-2.5 py-2 text-left transition-all ${
                    deviceMode === m.id
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="text-[11px] font-bold leading-tight">{m.label}</div>
                  <div className={`text-[10px] leading-tight mt-0.5 ${deviceMode === m.id ? 'text-indigo-100' : 'text-slate-500'}`}>
                    {m.hint}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {isAdmin && (
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'director', label: 'Director' },
                  { id: 'staff', label: 'Teachers & Staff' },
                  { id: 'student', label: 'Students' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setEntityType(tab.id);
                    setSelectedEntityId('');
                  }}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                    entityType === tab.id
                      ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="bioPersonSelect" className="mb-1 block text-xs font-semibold text-slate-700">
                Select Person *
              </label>
              <SmartSelect
                id="bioPersonSelect"
                value={activeTarget?.entityId || ''}
                onChange={(e) => setSelectedEntityId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {selectableEntities.map((ent) => {
                  const isEnrolled = profiles.some(
                    (p) => p.entityId === ent.entityId && p.entityType === ent.entityType
                  );
                  return (
                    <option key={`${ent.entityType}-${ent.entityId}`} value={ent.entityId}>
                      {ent.displayName} ({ent.roleLabel}) {isEnrolled ? '· Enrolled' : ''}
                    </option>
                  );
                })}
              </SmartSelect>
            </div>

            <div>
              <label htmlFor="bioActionSelect" className="mb-1 block text-xs font-semibold text-slate-700">
                Punch Action
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPunchAction('Check In')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                    punchAction === 'Check In'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <LogIn className="h-3.5 w-3.5" /> Check In
                </button>
                <button
                  type="button"
                  onClick={() => setPunchAction('Check Out')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                    punchAction === 'Check Out'
                      ? 'border-amber-600 bg-amber-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <LogOut className="h-3.5 w-3.5" /> Check Out
                </button>
              </div>
            </div>
          </div>

          {activeTarget && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900">{activeTarget.displayName}</span>
                <span className="font-mono-num text-[11px] text-slate-500">{activeTarget.sub}</span>
              </div>
              <div className="text-slate-600">
                Role: <strong>{activeTarget.roleLabel}</strong>
                {existingProfile && (
                  <>
                    {' '}
                    · Token: <code className="font-mono-num text-blue-700">{existingProfile.templateHash}</code>
                  </>
                )}
              </div>
              {activeTarget.entityType === 'student' && punchAction === 'Check In' && (
                <div className="text-[11px] font-medium text-emerald-700">
                  Biometric Check-In automatically marks this student Present in Daily Attendance for {today}.
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            {!existingProfile && (
              <button
                type="button"
                disabled={scanning || !activeTarget}
                onClick={() => handleEnrollAndScan(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
              >
                <UserCheck className="h-3.5 w-3.5" /> Enroll Biometric Only
              </button>
            )}
            <button
              type="button"
              disabled={scanning || !activeTarget}
              onClick={() => handleEnrollAndScan(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Fingerprint className="h-4 w-4" />
              {scanning ? 'Scanning Biometric...' : existingProfile ? `Verify & Record ${punchAction}` : `Enroll & Record ${punchAction}`}
            </button>
          </div>
        </div>

        {/* Right: Interactive Animated Fingerprint Scanner Pad */}
        <div className="lg:col-span-5 flex flex-col items-center justify-center rounded-2xl border border-indigo-200 bg-gradient-to-br from-slate-950 via-indigo-950 to-blue-950 p-6 text-white shadow-md">
          <div className="text-xs font-semibold text-blue-200 mb-4">Live Optical Biometric Sensor</div>

          <button
            type="button"
            disabled={scanning || !activeTarget}
            onClick={() => handleEnrollAndScan(true)}
            aria-label="Tap biometric scanner pad to scan fingerprint"
            className="group relative flex h-36 w-36 items-center justify-center rounded-full border-2 border-blue-400/60 bg-blue-950/60 shadow-inner transition-transform active:scale-95 focus:outline-none focus:ring-4 focus:ring-blue-400/40"
          >
            {scanning && (
              <>
                <span className="bfa-bio-ring pointer-events-none absolute inset-0 rounded-full border-2 border-emerald-400" />
                <span className="bfa-bio-sweep pointer-events-none absolute left-4 right-4 h-0.5 rounded-full bg-emerald-400 shadow-[0_0_10px_#34d399]" />
              </>
            )}
            <Fingerprint
              className={`h-16 w-16 transition-colors ${
                scanning ? 'text-emerald-400' : 'text-blue-300 group-hover:text-white'
              }`}
            />
          </button>

          <div className="mt-4 text-center">
            <div className="text-sm font-bold text-white">
              {scanning
                ? 'Reading Biometric Pattern...'
                : activeTarget
                ? `Tap Sensor for ${activeTarget.displayName}`
                : 'Select a person'}
            </div>
            <p className="mt-1 text-[11px] text-blue-200/80 max-w-xs">
              Uses browser WebAuthn / Passkey when supported with instant cryptographic fingerprint verification.
            </p>
          </div>

          {lastVerified && (
            <div className="mt-4 w-full rounded-xl border border-emerald-400/40 bg-emerald-950/60 px-3.5 py-2.5 text-xs text-emerald-100">
              <div className="flex items-center justify-between font-bold text-emerald-300">
                <span>Verified: {lastVerified.name}</span>
                <span className="font-mono-num">{lastVerified.time}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-emerald-200/90">
                {lastVerified.action} · {lastVerified.method}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Enrolled Profiles & Audit Logs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-blue-700" />
              <h2 className="text-base font-bold text-slate-900">Enrolled Biometrics ({profiles.length})</h2>
            </div>
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
            {profiles.map((p) => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">{p.displayName}</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {p.roleLabel} · <span className="font-mono-num">{p.templateHash.slice(0, 14)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono-num text-[10px] font-semibold text-emerald-700">{p.enrolledAt}</span>
                  {(canDel || p.entityId === user.id) && (
                    <button
                      type="button"
                      onClick={() => onRemoveBiometric(p.id)}
                      aria-label={`Remove biometric profile for ${p.displayName}`}
                      className="rounded border border-red-200 bg-red-50 p-1 text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {profiles.length === 0 && (
              <p className="py-8 text-center text-slate-500">
                No biometric templates enrolled yet. Select anyone above and tap the sensor to enroll.
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
              <h2 className="text-base font-bold text-slate-900">Biometric Check-In / Out Log ({logs.length})</h2>
            </div>
            {isAdmin && (
              <SmartSelect
                aria-label="Filter biometric log by role"
                value={filterRole}
                onChange={(e) => setFilterRole(e.target.value as 'all' | EntityFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              >
                <option value="all">All Roles</option>
                <option value="director">Director</option>
                <option value="staff">Staff &amp; Teachers</option>
                <option value="student">Students</option>
              </SmartSelect>
            )}
          </div>

          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 sticky top-0">
                <tr>
                  <th className="px-3 py-2 font-semibold">Person</th>
                  <th className="px-3 py-2 font-semibold">Role</th>
                  <th className="px-3 py-2 font-semibold">Action</th>
                  <th className="px-3 py-2 font-semibold">Date &amp; Time</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-semibold text-slate-900">{l.displayName}</td>
                    <td className="px-3 py-2 text-slate-600">{l.roleLabel}</td>
                    <td className="px-3 py-2 font-medium text-blue-700">{l.action}</td>
                    <td className="px-3 py-2 font-mono-num text-slate-600">
                      {l.date} · {l.time}
                    </td>
                    <td className="px-3 py-2 font-semibold text-emerald-700">{l.status}</td>
                  </tr>
                ))}
                {logs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                      No biometric verification logs recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
