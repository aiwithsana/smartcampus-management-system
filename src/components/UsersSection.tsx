import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Briefcase,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Printer,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserPlus,
  Wifi,
  Zap,
} from 'lucide-react';
import type {
  AcademyDB,
  BiometricProfile,
  CampusAreaLockConfig,
  CustomFieldsMap,
  StaffInviteRecord,
  UserAccount,
  UserRole,
} from '../types/academy';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';
import { enrollStrictBiometricProfile } from '../utils/biometricClient';
import { FIREBASE_CONSOLE_AUTH_URL } from '../firebase';
import {
  type CloudSchoolMember,
  createCloudStaffInvite,
  listSchoolMembersAndInvites,
  revokeCloudInvite,
  updateCloudMemberAccess,
} from '../utils/cloudSync';
import {
  createSalt,
  decryptFromVault,
  DEFAULT_HASH_ITERATIONS,
  encryptForVault,
  evaluatePasswordStrength,
  generateStrongPassword,
  hashPassword,
} from '../utils/crypto';
import {
  buildCSV,
  decryptRoleConnectionPassword,
  generateRoleConnectionPasscode,
  ROLE_LABELS,
  todayISO,
  uid,
} from '../utils/academyLogic';
import {
  sanitizeCustomFieldsForRecord,
  validateRequiredCustomFields,
} from '../utils/dynamicFields';
import { generateOfflineQrSvg } from '../utils/qrCode';
import {
  DynamicFormFields,
  DynamicTableCells,
  DynamicTableHeaders,
  TableFieldsManagerButton,
} from './DynamicFieldsBar';
import { SmartInput, SmartSelect } from './SmartFields';

interface UsersSectionProps {
  db: AcademyDB;
  currentUser: UserAccount;
  directorVaultKey: string | null;
  onSaveUser: (account: UserAccount, isEdit: boolean) => void;
  onDeleteUser: (id: string) => void;
  onAutoCreateStudentLogins: () => { created: { username: string; password: string; name: string; className: string }[] };
  onAutoCreateStaffLogins?: () => { created: { username: string; password: string; name: string; role: string }[] };
  onUpdateOpEditPermission?: (opEdit: boolean) => void;
  onUpdateDirectorDesktopOnly?: (desktopOnly: boolean) => void;
  lanUrls?: string[];
  isDesktopApp?: boolean;
  onUpdateCampusAreaLock?: (lock: CampusAreaLockConfig) => void;
  onGenerateRecoveryKey?: () => string;
  onRotateDirectorPassword: (currentPw: string, newPw: string) => string | null;
  onRemoveDirectorWorkspace?: (masterPassword: string) => string | null;
  onGenerateAllConnectionPasswords?: () => void;
  onSetRoleConnectionPassword?: (role: UserRole, passcode: string) => void;
  onToggleRequireConnectionPassword?: (required: boolean) => void;
  onUpdateSecuritySettings: (autoLockMinutes: number, academyName: string) => void;
  onLogSecurityReveal: (targetUsername: string) => void;
  onPrintCredentials: (rows: { role: string; name: string; username: string; note: string }[]) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
  cloudSchoolId?: string;
  cloudActorUid?: string;
  cloudUserEmail?: string;
  activeWorkspaceId?: string;
  onEnrollBiometric?: (profile: BiometricProfile) => void;
  onSyncDirectorPhoneAndOtp?: (
    phone?: string,
    otpMeta?: AcademyDB['securityConfig']['otpMeta']
  ) => void;
}

export const UsersSection: React.FC<UsersSectionProps> = ({
  db,
  currentUser,
  directorVaultKey,
  onSaveUser,
  onDeleteUser,
  onAutoCreateStudentLogins,
  onAutoCreateStaffLogins,
  onUpdateOpEditPermission,
  onUpdateDirectorDesktopOnly,
  lanUrls = [],
  isDesktopApp = false,
  onUpdateCampusAreaLock,
  onGenerateRecoveryKey,
  onRotateDirectorPassword,
  onRemoveDirectorWorkspace,
  onGenerateAllConnectionPasswords,
  onSetRoleConnectionPassword,
  onToggleRequireConnectionPassword,
  onUpdateSecuritySettings,
  onLogSecurityReveal,
  onPrintCredentials,
  onToast,
  cloudSchoolId = '',
  cloudActorUid = '',
  cloudUserEmail = '',
  activeWorkspaceId = '',
  onEnrollBiometric,
  onSyncDirectorPhoneAndOtp,
}) => {
  const dynamicCtx = useDynamicSchemaOptional();
  const isDirector = currentUser.role === 'director' || currentUser.role === 'admin';
  const vaultUnlocked = currentUser.role === 'director' && Boolean(directorVaultKey);

  const [editingId, setEditingId] = useState('');
  const [role, setRole] = useState<UserRole>('teacher');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showFormPw, setShowFormPw] = useState(false);
  const [phone, setPhone] = useState('');
  const [active, setActive] = useState(true);
  const [studentId, setStudentId] = useState('');
  const [assignedClasses, setAssignedClasses] = useState<string[]>([]);
  const [periods, setPeriods] = useState('');
  const [designation, setDesignation] = useState('');
  const [shift, setShift] = useState('');
  const [teacherFeePerm, setTeacherFeePerm] = useState(false);
  const [customFields, setCustomFields] = useState<CustomFieldsMap>({});
  const [search, setSearch] = useState('');

  // Cloud Staff Invites & Permissions (Firebase Auth)
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<UserRole>('teacher');
  const [invTempPw, setInvTempPw] = useState('');
  const [invClasses, setInvClasses] = useState<string[]>([]);
  const [invFeePerm, setInvFeePerm] = useState(false);
  const [invStudentId, setInvStudentId] = useState('');
  const [invBusy, setInvBusy] = useState(false);
  const [invBanner, setInvBanner] = useState<{ text: string; needsProviderLink?: boolean } | null>(null);
  const [cloudMembers, setCloudMembers] = useState<CloudSchoolMember[]>([]);
  const [cloudInvites, setCloudInvites] = useState<StaffInviteRecord[]>([]);
  const [cloudDirectoryLoading, setCloudDirectoryLoading] = useState(false);

  const loadCloudDirectory = useMemo(
    () => async () => {
      if (!cloudSchoolId) return;
      setCloudDirectoryLoading(true);
      try {
        const res = await listSchoolMembersAndInvites(cloudSchoolId);
        setCloudMembers(res.members);
        setCloudInvites(res.invites);
      } catch (err) {
        console.warn('Could not load cloud members/invites:', err);
      } finally {
        setCloudDirectoryLoading(false);
      }
    },
    [cloudSchoolId]
  );

  useEffect(() => {
    void loadCloudDirectory();
  }, [loadCloudDirectory]);

  // Revealed passwords in table (IDs toggled visible by Director)
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  // Master security controls
  const [curMasterPw, setCurMasterPw] = useState('');
  const [newMasterPw, setNewMasterPw] = useState('');
  const [autoLockMin, setAutoLockMin] = useState(String(db.securityConfig.autoLockMinutes ?? 15));
  const [academyTitle, setAcademyTitle] = useState(db.securityConfig.academyName || 'SmartCampus');
  const [newRecoveryKey, setNewRecoveryKey] = useState<string | null>(null);
  const [removeDirOpen, setRemoveDirOpen] = useState(false);
  const [removeDirPw, setRemoveDirPw] = useState('');
  const [removeDirErr, setRemoveDirErr] = useState('');
  const [connRevealed, setConnRevealed] = useState<Record<string, boolean>>({});
  const [connDrafts, setConnDrafts] = useState<Record<string, string>>({});

  // Free Online URL + Campus Hotspot QR + Campus Area GPS Lock state
  const publicOnlineUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const { protocol, hostname, origin } = window.location;
    if (
      (protocol === 'https:' || protocol === 'http:') &&
      hostname &&
      !/^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/i.test(hostname)
    ) {
      return origin;
    }
    return '';
  }, []);
  const portalUrlCandidates = useMemo(() => {
    const base = lanUrls.length > 0 ? lanUrls : ['http://192.168.137.1:3000'];
    if (publicOnlineUrl && !base.includes(publicOnlineUrl)) {
      return [publicOnlineUrl, ...base];
    }
    return base;
  }, [lanUrls, publicOnlineUrl]);
  const [selectedQrUrl, setSelectedQrUrl] = useState<string>(portalUrlCandidates[0]);
  const [qrSvg, setQrSvg] = useState<string>('');
  const [firewallStatus, setFirewallStatus] = useState<string>('');
  const [geoEnabled, setGeoEnabled] = useState<boolean>(
    Boolean(db.securityConfig?.campusAreaLock?.enabled)
  );
  const [geoLat, setGeoLat] = useState<string>(
    db.securityConfig?.campusAreaLock?.lat ? String(db.securityConfig.campusAreaLock.lat) : ''
  );
  const [geoLng, setGeoLng] = useState<string>(
    db.securityConfig?.campusAreaLock?.lng ? String(db.securityConfig.campusAreaLock.lng) : ''
  );
  const [geoRadius, setGeoRadius] = useState<string>(
    String(db.securityConfig?.campusAreaLock?.radiusMeters ?? 250)
  );

  useEffect(() => {
    setSelectedQrUrl((prev) => (portalUrlCandidates.includes(prev) ? prev : portalUrlCandidates[0]));
  }, [portalUrlCandidates]);

  useEffect(() => {
    let activeFlag = true;
    generateOfflineQrSvg(selectedQrUrl)
      .then((svg) => {
        if (activeFlag) setQrSvg(svg);
      })
      .catch(() => {
        if (activeFlag) setQrSvg('');
      });
    return () => {
      activeFlag = false;
    };
  }, [selectedQrUrl]);

  useEffect(() => {
    setAcademyTitle(db.securityConfig.academyName || 'SmartCampus');
  }, [db.securityConfig.academyName]);

  useEffect(() => {
    setAutoLockMin(String(db.securityConfig.autoLockMinutes ?? 15));
  }, [db.securityConfig.autoLockMinutes]);

  useEffect(() => {
    const lock = db.securityConfig?.campusAreaLock;
    setGeoEnabled(Boolean(lock?.enabled));
    if (lock?.lat) setGeoLat(String(lock.lat));
    if (lock?.lng) setGeoLng(String(lock.lng));
    if (lock?.radiusMeters) setGeoRadius(String(lock.radiusMeters));
  }, [db.securityConfig?.campusAreaLock]);

  // Director Phone & $0 Lifetime Free OTP configuration state
  const directorAccount = useMemo(() => db.users.find((u) => u.role === 'director'), [db.users]);
  const [otpPhoneInput, setOtpPhoneInput] = useState(() => directorAccount?.phone || '');
  const [otpNtfyInput, setOtpNtfyInput] = useState('');
  const [otpNtfyQrSvg, setOtpNtfyQrSvg] = useState('');
  const [otpTgTokenInput, setOtpTgTokenInput] = useState('');
  const [otpTgChatIdInput, setOtpTgChatIdInput] = useState('');
  const [otpConfirmPw, setOtpConfirmPw] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpStatusErr, setOtpStatusErr] = useState('');
  const [otpStatusMsg, setOtpStatusMsg] = useState('');
  const [otpStatusSummary, setOtpStatusSummary] = useState<{
    maskedPhone: string;
    ntfyEnabled: boolean;
    telegramEnabled: boolean;
    totpEnabled: boolean;
  }>(() => ({
    maskedPhone: db.securityConfig?.otpMeta?.maskedPhone || '',
    ntfyEnabled: Boolean(db.securityConfig?.otpMeta?.ntfyEnabled),
    telegramEnabled: Boolean(db.securityConfig?.otpMeta?.telegramEnabled),
    totpEnabled: Boolean(db.securityConfig?.otpMeta?.totpEnabled),
  }));
  const [generatedTotp, setGeneratedTotp] = useState<{ secret: string; uri: string; qrSvg: string } | null>(null);

  useEffect(() => {
    if (directorAccount?.phone && !otpPhoneInput) {
      setOtpPhoneInput(directorAccount.phone);
    }
  }, [directorAccount?.phone]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/director-otp/status?workspaceId=${encodeURIComponent(activeWorkspaceId || '')}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d || !d.ok) return;
        setOtpStatusSummary({
          maskedPhone: String(d.maskedPhone || ''),
          ntfyEnabled: Boolean(d.ntfyEnabled),
          telegramEnabled: Boolean(d.telegramEnabled),
          totpEnabled: Boolean(d.totpEnabled),
        });
      })
      .catch(() => {
        // Offline / static
      });
    return () => {
      alive = false;
    };
  }, [activeWorkspaceId]);

  useEffect(() => {
    const clean = otpNtfyInput.trim().replace(/^https?:\/\/ntfy\.sh\//i, '');
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(clean)) {
      setOtpNtfyQrSvg('');
      return;
    }
    let alive = true;
    generateOfflineQrSvg(`https://ntfy.sh/${clean}`)
      .then((svg) => {
        if (alive) setOtpNtfyQrSvg(svg);
      })
      .catch(() => {
        if (alive) setOtpNtfyQrSvg('');
      });
    return () => {
      alive = false;
    };
  }, [otpNtfyInput]);

  const [generatedCreds, setGeneratedCreds] = useState<
    { username: string; password: string; name: string; className: string }[]
  >([]);

  const resetForm = () => {
    setEditingId('');
    setRole('teacher');
    setName('');
    setUsername('');
    setPassword('');
    setShowFormPw(false);
    setPhone('');
    setActive(true);
    setStudentId('');
    setAssignedClasses([]);
    setPeriods('');
    setDesignation('');
    setShift('');
    setTeacherFeePerm(false);
    setCustomFields({});
  };

  const strength = evaluatePasswordStrength(password);
  const strengthBarColors = ['bg-slate-200', 'bg-red-500', 'bg-amber-500', 'bg-blue-500', 'bg-emerald-600'];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDirector) return;
    const uname = username.trim().toLowerCase();
    if (!uname || !name.trim()) {
      onToast('Username and Full Name are required.', 'error');
      return;
    }
    const existing = editingId ? db.users.find((u) => u.id === editingId) : null;
    if (!existing && !password) {
      onToast('Assign a password for this new user account.', 'error');
      return;
    }
    if (db.users.some((u) => u.username.toLowerCase() === uname && u.id !== editingId)) {
      onToast('This username is already taken.', 'error');
      return;
    }
    if (role === 'student' && !studentId) {
      onToast('Select a student record to link to this login.', 'error');
      return;
    }
    const cfError = validateRequiredCustomFields(
      dynamicCtx?.getFieldsForTable('users') || [],
      customFields
    );
    if (cfError) {
      onToast(cfError, 'error');
      return;
    }

    const salt = existing && !password ? existing.salt : createSalt();
    const iterations = existing && !password ? existing.hashIterations : DEFAULT_HASH_ITERATIONS;
    const passwordHash =
      existing && !password ? existing.passwordHash : hashPassword(password, salt, iterations);

    const nextVaultCipher =
      role === 'director' || currentUser.role !== 'director'
        ? undefined
        : password && directorVaultKey
        ? encryptForVault(password, directorVaultKey)
        : existing?.vaultCipher;

    const record: UserAccount = {
      id: existing ? existing.id : uid('USR'),
      username: uname,
      salt,
      passwordHash,
      hashIterations: iterations,
      vaultCipher: nextVaultCipher,
      passwordUpdatedAt: password ? todayISO() : existing?.passwordUpdatedAt || todayISO(),
      role,
      name: name.trim(),
      phone: phone.trim(),
      studentId: role === 'student' ? studentId : '',
      classes: role === 'teacher' ? assignedClasses : [],
      periods: role === 'teacher' ? periods.trim() : '',
      designation: role === 'class4' || role === 'bodyguard' ? designation.trim() : '',
      shift: role === 'class4' || role === 'bodyguard' ? shift.trim() : '',
      permissions: role === 'teacher' && teacherFeePerm ? ['fees'] : [],
      active,
      mustChangePassword: false,
      createdAt: existing ? existing.createdAt : todayISO(),
      customFields: sanitizeCustomFieldsForRecord(customFields),
    };
    onSaveUser(record, Boolean(existing));
    resetForm();
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.users.filter(
      (u) => !q || [u.username, u.name, u.role, u.phone].join(' ').toLowerCase().includes(q)
    );
  }, [db.users, search]);

  const revealPassword = (u: UserAccount): string | null => {
    if (!vaultUnlocked || u.role === 'director') return null;
    return decryptFromVault(u.vaultCipher, directorVaultKey);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Users, Passwords &amp; Director Vault</h1>
          <p className="text-xs text-slate-500">
            Assign passwords for Teachers, Operators, Students, Class 4 Staff, and Bodyguards. Only the Director can decrypt and view assigned passwords.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <TableFieldsManagerButton tableKey="users" tableLabel="User Accounts" />
          <button
            type="button"
            onClick={() => {
              const res = onAutoCreateStudentLogins();
              setGeneratedCreds(res.created);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
          >
            <Zap className="h-3.5 w-3.5" />
            Auto-Create Student Logins
          </button>
          {onAutoCreateStaffLogins && (
            <button
              type="button"
              onClick={() => {
                const res = onAutoCreateStaffLogins();
                if (res.created.length > 0) {
                  setGeneratedCreds(
                    res.created.map((c) => ({
                      username: c.username,
                      password: c.password,
                      name: c.name,
                      className: c.role,
                    }))
                  );
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap"
            >
              <Briefcase className="h-3.5 w-3.5" />
              Auto-Create Staff Logins
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const csv = buildCSV(
                ['Role', 'Name', 'Username', 'Password / Access Note', 'Status'],
                db.users.map((u) => {
                  const dec = revealPassword(u);
                  return [
                    ROLE_LABELS[u.role],
                    u.name,
                    u.username,
                    u.role === 'director' ? 'Director Master Account' : dec || 'Locked / Reset Required',
                    u.active ? 'Active' : 'Disabled',
                  ];
                })
              );
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = `bfa-login-sheet-${todayISO()}.csv`;
              a.click();
              URL.revokeObjectURL(a.href);
              onToast('Login sheet CSV downloaded.');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Download Login Sheet
          </button>
          <button
            type="button"
            onClick={() =>
              onPrintCredentials(
                db.users.map((u) => {
                  const dec = revealPassword(u);
                  return {
                    role: ROLE_LABELS[u.role],
                    name: u.name,
                    username: u.username,
                    note:
                      u.role === 'director'
                        ? 'Director Master Account'
                        : dec
                        ? `Password: ${dec}`
                        : u.role === 'teacher'
                        ? `Classes: ${(u.classes || []).join(', ') || 'None'}`
                        : u.designation || 'Protected',
                  };
                })
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Credentials Slip
          </button>
        </div>
      </div>

      {/* Vault Status Notice */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
          vaultUnlocked
            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-2">
          {vaultUnlocked ? (
            <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
          ) : (
            <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
          )}
          <span>
            {vaultUnlocked
              ? 'Director Vault Unlocked — You can assign, reveal, copy, and print user passwords safely.'
              : 'Vault Locked — Sign out and sign back in with your Director password to unlock encrypted password viewing.'}
          </span>
        </div>
        <span className="font-mono-num text-[11px] font-semibold">
          {db.users.filter((u) => u.vaultCipher).length} encrypted credential(s)
        </span>
      </div>

      {/* Cloud Multi-User Staff Invites & Permissions (Firebase Auth · $0 Free Tier) */}
      <div
        data-testid="cloud-invites-card"
        className="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50/60 via-white to-blue-50/60 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-indigo-700" />
              <h2 className="text-base font-bold text-slate-900">
                Cloud Multi-User Staff Invites &amp; Role Permissions (Firebase Auth)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              Admin creates authorized cloud staff/student accounts &amp; role assignments. Public self-registration is blocked; plain-text passwords are never stored in Firestore.
            </p>
          </div>
          {cloudSchoolId && (
            <button
              type="button"
              onClick={() => void loadCloudDirectory()}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${cloudDirectoryLoading ? 'animate-spin' : ''}`} />
              Refresh Cloud Directory
            </button>
          )}
        </div>

        {!cloudSchoolId ? (
          <div className="rounded-lg border border-indigo-200 bg-white/90 px-3.5 py-3 text-xs text-slate-700">
            <strong className="text-indigo-950">Offline / Local Preview Mode:</strong> To issue multi-device Cloud Staff Invitations and manage verified Firestore members across SIM/internet connections, sign out and log in via the <strong>Central Cloud Multi-User Login</strong> (Google or Verified Admin Email).
          </div>
        ) : (
          <div className="space-y-4">
            {invBanner && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 space-y-1.5">
                <div className="font-semibold">{invBanner.text}</div>
                {invBanner.needsProviderLink && (
                  <a
                    href={FIREBASE_CONSOLE_AUTH_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-indigo-700 underline"
                  >
                    Open Firebase Console → Authentication → Sign-in method (Enable Email/Password)
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}

            <div className="rounded-xl border border-indigo-100 bg-white p-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="cloudInvName" className="mb-1 block text-xs font-semibold text-slate-700">
                    Staff / Member Full Name *
                  </label>
                  <SmartInput
                    id="cloudInvName"
                    value={invName}
                    onChange={(e) => setInvName(e.target.value)}
                    placeholder="e.g. Ms. Ayesha Khan"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="cloudInvEmail" className="mb-1 block text-xs font-semibold text-slate-700">
                    Google / Login Email *
                  </label>
                  <SmartInput
                    id="cloudInvEmail"
                    type="email"
                    value={invEmail}
                    onChange={(e) => setInvEmail(e.target.value)}
                    placeholder="staff@gmail.com"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="cloudInvRole" className="mb-1 block text-xs font-semibold text-slate-700">
                    Assigned Cloud Role *
                  </label>
                  <SmartSelect
                    id="cloudInvRole"
                    allowCustom={false}
                    value={invRole}
                    onChange={(e) => setInvRole(e.target.value as UserRole)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="admin">Admin</option>
                    <option value="teacher">Teacher</option>
                    <option value="accountant">Accountant</option>
                    <option value="receptionist">Receptionist</option>
                    <option value="operator">Data Entry Operator</option>
                    <option value="student">Student</option>
                    <option value="class4">Class 4 Staff</option>
                    <option value="bodyguard">Bodyguard</option>
                  </SmartSelect>
                </div>
                <div>
                  <label htmlFor="cloudInvTempPw" className="mb-1 block text-xs font-semibold text-slate-700">
                    Temp Password <span className="font-normal text-slate-400">(optional, 6+ chars)</span>
                  </label>
                  <input
                    id="cloudInvTempPw"
                    type="password"
                    value={invTempPw}
                    onChange={(e) => setInvTempPw(e.target.value)}
                    placeholder="Leave blank for Google login"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
                  />
                </div>
              </div>

              {invRole === 'teacher' && (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="font-semibold text-slate-700">Teacher Class Scope (Enforced by Firestore Rules):</div>
                  <div className="flex flex-wrap gap-1.5">
                    {db.classes.map((cls) => {
                      const chk = invClasses.includes(cls);
                      return (
                        <label
                          key={cls}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 cursor-pointer ${
                            chk ? 'border-indigo-600 bg-indigo-50 text-indigo-900 font-semibold' : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={chk}
                            onChange={(e) =>
                              setInvClasses((prev) =>
                                e.target.checked ? [...prev, cls] : prev.filter((c) => c !== cls)
                              )
                            }
                            className="h-3 w-3"
                          />
                          {cls}
                        </label>
                      );
                    })}
                  </div>
                  <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={invFeePerm}
                      onChange={(e) => setInvFeePerm(e.target.checked)}
                      className="h-3.5 w-3.5 rounded text-indigo-600"
                    />
                    Grant explicit Financial / Fee Records access to this Teacher
                  </label>
                </div>
              )}

              {invRole === 'student' && (
                <div className="max-w-md">
                  <label htmlFor="cloudInvStu" className="mb-1 block text-xs font-semibold text-slate-700">
                    Link to Student Record *
                  </label>
                  <SmartSelect
                    id="cloudInvStu"
                    value={invStudentId}
                    onChange={(e) => setInvStudentId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="">Select student</option>
                    {db.students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.className} · Roll {s.rollNo})
                      </option>
                    ))}
                  </SmartSelect>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="text-[11px] text-slate-500">
                  Signed in Cloud Admin: <strong>{cloudUserEmail || currentUser.name}</strong>
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setInvName('');
                      setInvEmail('');
                      setInvTempPw('');
                      setInvClasses([]);
                      setInvFeePerm(false);
                      setInvStudentId('');
                      setInvBanner(null);
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Clear Form
                  </button>
                  <button
                    type="button"
                    disabled={invBusy}
                    onClick={async () => {
                      if (!invName.trim() || !invEmail.trim()) {
                        onToast('Enter staff name and email address.', 'error');
                        return;
                      }
                      if (invRole === 'student' && !invStudentId) {
                        onToast('Select a student record to link to this invitation.', 'error');
                        return;
                      }
                      setInvBusy(true);
                      setInvBanner(null);
                      try {
                        const res = await createCloudStaffInvite({
                          schoolId: cloudSchoolId,
                          actorUid: cloudActorUid || currentUser.uid || currentUser.id,
                          name: invName.trim(),
                          email: invEmail.trim(),
                          tempPassword: invTempPw.trim() || undefined,
                          role: invRole,
                          assignedClasses: invRole === 'teacher' ? invClasses : [],
                          studentId: invRole === 'student' ? invStudentId : '',
                          permissions: invRole === 'teacher' && invFeePerm ? ['fees'] : [],
                        });
                        setInvName('');
                        setInvEmail('');
                        setInvTempPw('');
                        setInvClasses([]);
                        setInvFeePerm(false);
                        setInvStudentId('');
                        if (res.authMessage) {
                          setInvBanner({
                            text: res.authMessage,
                            needsProviderLink: res.needsConsoleEmailProvider,
                          });
                        }
                        onToast(
                          res.authCreated
                            ? 'Cloud staff account created & verification email sent.'
                            : 'Cloud invitation saved! Staff member can sign in with Google or Email to claim it.'
                        );
                        await loadCloudDirectory();
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : 'Failed creating cloud invitation.', 'error');
                      } finally {
                        setInvBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    {invBusy ? 'Sending...' : 'Create Cloud Invite / Staff Login'}
                  </button>
                </div>
              </div>
            </div>

            {(cloudMembers.length > 0 || cloudInvites.length > 0) && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 text-xs">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>Active Cloud Members ({cloudMembers.length})</span>
                    <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                    {cloudMembers.map((m) => (
                      <div key={m.uid} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">
                            {m.name} <span className="text-[11px] font-normal text-slate-500">({m.email})</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {ROLE_LABELS[m.role]}
                            {m.role === 'teacher' && m.assignedClasses?.length
                              ? ` · Classes: ${m.assignedClasses.join(', ')}`
                              : ''}
                          </div>
                        </div>
                        {m.uid !== (cloudActorUid || currentUser.uid) && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updateCloudMemberAccess({
                                  schoolId: cloudSchoolId,
                                  actorUid: cloudActorUid || currentUser.uid || currentUser.id,
                                  member: { ...m, active: !m.active },
                                });
                                onToast(`${m.name} ${!m.active ? 'activated' : 'disabled'} in Firestore.`);
                                await loadCloudDirectory();
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : 'Failed updating member.', 'error');
                              }
                            }}
                            className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                              m.active
                                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            {m.active ? 'Disable Access' : 'Re-Enable'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                  <div className="font-bold text-slate-900">Cloud Invitations ({cloudInvites.length})</div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                    {cloudInvites.map((inv) => (
                      <div key={inv.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">
                            {inv.name} · {ROLE_LABELS[inv.role]}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {inv.email} · Status: <strong>{inv.status}</strong>
                          </div>
                        </div>
                        {inv.status === 'pending' && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await revokeCloudInvite(
                                  cloudSchoolId,
                                  inv.id,
                                  cloudActorUid || currentUser.uid || currentUser.id
                                );
                                onToast(`Revoked invitation for ${inv.email}.`);
                                await loadCloudDirectory();
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : 'Failed revoking invite.', 'error');
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                          >
                            <Ban className="h-3 w-3" /> Revoke
                          </button>
                        )}
                      </div>
                    ))}
                    {cloudInvites.length === 0 && (
                      <p className="py-3 text-slate-500">No cloud invitations created yet.</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {generatedCreds.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs">
          <div className="flex items-center justify-between mb-2">
            <strong className="text-emerald-900">
              Created {generatedCreds.length} Student Login(s) &amp; Saved in Director Vault:
            </strong>
            <button
              type="button"
              onClick={() =>
                onPrintCredentials(
                  generatedCreds.map((c) => ({
                    role: 'Student',
                    name: `${c.name} (${c.className})`,
                    username: c.username,
                    note: `Password: ${c.password}`,
                  }))
                )
              }
              className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
            >
              Print New Logins
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3 font-mono-num">
            {generatedCreds.map((c) => (
              <div key={c.username} className="rounded border border-emerald-200 bg-white px-2.5 py-1.5">
                <strong>{c.name}</strong> ({c.className}) → <code>{c.username}</code> / <code>{c.password}</code>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* User Form */}
      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            {editingId ? 'Edit User Account & Password' : 'Create User Account & Assign Password'}
          </h2>
          <button
            type="button"
            onClick={resetForm}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            Clear
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="uRole" className="mb-1 block text-xs font-semibold text-slate-700">Role *</label>
            <SmartSelect
              id="uRole"
              allowCustom={false}
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="admin">Admin (Full Cloud &amp; Staff Control)</option>
              <option value="accountant">Accountant (Fees, Expenses &amp; Payroll)</option>
              <option value="receptionist">Receptionist (Admissions, Students &amp; Attendance)</option>
              <option value="operator">Data Entry Operator (No Delete)</option>
              <option value="teacher">Teacher (Assigned Classes Only)</option>
              <option value="student">Student (Own Portal Only)</option>
              <option value="class4">Class 4 Staff (Own Duties Only)</option>
              <option value="bodyguard">Bodyguard / Security (Gate Log Only)</option>
            </SmartSelect>
          </div>
          <div>
            <label htmlFor="uName" className="mb-1 block text-xs font-semibold text-slate-700">Full Name *</label>
            <SmartInput
              id="uName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="Full name"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="uUsername" className="mb-1 block text-xs font-semibold text-slate-700">Username *</label>
            <SmartInput
              id="uUsername"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              placeholder="e.g. teacher.ali"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="uPassword" className="text-xs font-semibold text-slate-700">
                Assign Password {editingId ? '(blank to keep)' : '*'}
              </label>
              <button
                type="button"
                onClick={() => {
                  setPassword(generateStrongPassword(12));
                  setShowFormPw(true);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-800"
              >
                <RefreshCw className="h-3 w-3" /> Generate Strong
              </button>
            </div>
            <div className="relative">
              <input
                id="uPassword"
                type={showFormPw ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required={!editingId}
                placeholder="Assign login password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-9 text-sm font-mono-num"
              />
              <button
                type="button"
                onClick={() => setShowFormPw((v) => !v)}
                aria-label={showFormPw ? 'Hide assigned password' : 'Show assigned password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
              >
                {showFormPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {password && (
              <div className="mt-1.5 flex items-center gap-1.5">
                {[1, 2, 3, 4].map((lvl) => (
                  <div
                    key={lvl}
                    className={`h-1 flex-1 rounded-full ${
                      strength.score >= lvl ? strengthBarColors[strength.score] : 'bg-slate-200'
                    }`}
                  />
                ))}
                <span className="text-[10px] font-semibold text-slate-600">{strength.label}</span>
              </div>
            )}
          </div>
          <div>
            <label htmlFor="uPhone" className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
            <SmartInput
              id="uPhone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="03xx-xxxxxxx"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="uStatus" className="mb-1 block text-xs font-semibold text-slate-700">Account Status</label>
            <SmartSelect
              id="uStatus"
              allowCustom={false}
              value={active ? 'true' : 'false'}
              onChange={(e) => setActive(e.target.value === 'true')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="true">Active</option>
              <option value="false">Disabled</option>
            </SmartSelect>
          </div>
        </div>

        {role === 'student' && (
          <div className="mt-4">
            <label htmlFor="uLinkStu" className="mb-1 block text-xs font-semibold text-slate-700">
              Link to Student Record (Auto-fills Name, Phone &amp; Username) *
            </label>
            <SmartSelect
              id="uLinkStu"
              value={studentId}
              onChange={(e) => {
                const sid = e.target.value;
                setStudentId(sid);
                const st = db.students.find((s) => s.id === sid);
                if (st) {
                  setName(st.name);
                  if (st.phone) setPhone(st.phone);
                  if (!username && !editingId) {
                    const base = st.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'student';
                    setUsername(`${base}${st.rollNo || st.id.slice(-2)}`);
                  }
                }
              }}
              required
              className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Select student</option>
              {db.students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.className} · Roll {s.rollNo}) — {s.id}
                </option>
              ))}
            </SmartSelect>
          </div>
        )}

        {role === 'teacher' && (
          <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-xs font-semibold text-slate-700">
              Assigned Classes (Teacher will ONLY see students, attendance &amp; exams of checked classes)
            </div>
            <div className="flex flex-wrap gap-2">
              {db.classes.map((cls) => {
                const checked = assignedClasses.includes(cls);
                const count = db.students.filter((s) => s.className === cls).length;
                return (
                  <label
                    key={cls}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      checked ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setAssignedClasses((prev) =>
                          e.target.checked ? [...prev, cls] : prev.filter((c) => c !== cls)
                        );
                      }}
                      className="h-3.5 w-3.5 rounded text-blue-600"
                    />
                    {cls}
                    {count > 0 && <span className="font-mono-num text-[10px] text-slate-500">({count})</span>}
                  </label>
                );
              })}
            </div>
            <div>
              <label htmlFor="uPeriods" className="mb-1 block text-xs font-semibold text-slate-700">
                Subjects &amp; Period Schedule
              </label>
              <SmartInput
                id="uPeriods"
                value={periods}
                onChange={(e) => setPeriods(e.target.value)}
                placeholder="e.g. Math (9:00 AM - Class 5), Science (10:30 AM - Class 8)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={teacherFeePerm}
                onChange={(e) => setTeacherFeePerm(e.target.checked)}
                className="h-4 w-4 rounded text-blue-600"
              />
              Grant financial &amp; fee record access to this Teacher (restricted by default)
            </label>
          </div>
        )}

        {(role === 'class4' || role === 'bodyguard') && (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="uDesig" className="mb-1 block text-xs font-semibold text-slate-700">
                Designation / Duty Area
              </label>
              <SmartSelect
                id="uDesig"
                listKey="user_designation"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select or add area/post</option>
                <option value="Main Gate #1">Main Gate #1</option>
                <option value="Ground Floor">Ground Floor</option>
                <option value="First Floor">First Floor</option>
                <option value="Security Post">Security Post</option>
                <option value="Campus Patrol">Campus Patrol</option>
                {designation &&
                  !['Main Gate #1', 'Ground Floor', 'First Floor', 'Security Post', 'Campus Patrol'].includes(
                    designation
                  ) && <option value={designation}>{designation}</option>}
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="uShift" className="mb-1 block text-xs font-semibold text-slate-700">Shift / Timing</label>
              <SmartSelect
                id="uShift"
                listKey="staff_shifts"
                value={shift}
                onChange={(e) => setShift(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select or add shift</option>
                <option value="Morning">Morning</option>
                <option value="Evening">Evening</option>
                <option value="Full day">Full day</option>
                <option value="Night">Night</option>
                {shift &&
                  !['Morning', 'Evening', 'Full day', 'Night'].includes(shift) && (
                    <option value={shift}>{shift}</option>
                  )}
              </SmartSelect>
            </div>
          </div>
        )}

        <div className="mt-4">
          <DynamicFormFields
            tableKey="users"
            values={customFields}
            onChange={setCustomFields}
            context={{ name, rollNo: username }}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <span className="text-[11px] text-slate-500">
            Staff &amp; Students cannot change their own passwords — only the Director manages their credentials.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Clear Form
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {editingId ? 'Update User & Encrypt Password' : 'Save User & Encrypt Password'}
            </button>
          </div>
        </div>
      </form>

      {/* Registered Accounts Table with Director-Only Password Reveal */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">
            Registered Accounts{' '}
            <span className="font-mono-num text-xs font-normal text-slate-500">· {filteredUsers.length}</span>
          </h2>
          <SmartInput
            type="search"
            aria-label="Search users"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search username, name, role..."
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Username</th>
                <th className="px-3 py-2.5 font-semibold">Full Name</th>
                <th className="px-3 py-2.5 font-semibold">Role</th>
                <th className="px-3 py-2.5 font-semibold">Assigned Scope / Link</th>
                <th className="px-3 py-2.5 font-semibold">Assigned Password (Director Only)</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <DynamicTableHeaders tableKey="users" thClassName="px-3 py-2.5 font-semibold" />
                <th className="px-3 py-2.5 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.map((u) => {
                const scope =
                  u.role === 'teacher'
                    ? `${(u.classes || []).join(', ') || 'No classes assigned'}${
                        u.permissions?.includes('fees') ? ' (+Fees)' : ''
                      }`
                    : u.role === 'student'
                    ? db.students.find((s) => s.id === u.studentId)?.name || u.studentId || 'Unlinked'
                    : u.role === 'class4' || u.role === 'bodyguard'
                    ? u.designation || u.shift || 'Staff'
                    : u.role === 'admin'
                    ? 'Full System + Cloud Invites & Settings'
                    : u.role === 'accountant'
                    ? 'Fees, Expenses, Payroll & Finance'
                    : u.role === 'receptionist'
                    ? 'Admissions, Students & Attendance'
                    : u.role === 'director'
                    ? 'Full Academy + Vault Key'
                    : 'Data Entry (No Delete)';

                const decrypted = revealPassword(u);
                const isShown = Boolean(revealedIds[u.id]);

                return (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono-num font-semibold text-slate-900">{u.username}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">{u.name}</td>
                    <td className="px-3 py-2.5">{ROLE_LABELS[u.role]}</td>
                    <td className="px-3 py-2.5 text-slate-600">{scope}</td>
                    <td className="px-3 py-2.5">
                      {u.role === 'director' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                          <Lock className="h-3 w-3" /> Master Key Protected
                        </span>
                      ) : decrypted ? (
                        <div className="flex items-center gap-1.5">
                          <code className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono-num text-[11px] text-slate-900">
                            {isShown ? decrypted : '••••••••••'}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !isShown;
                              setRevealedIds((prev) => ({ ...prev, [u.id]: next }));
                              if (next) onLogSecurityReveal(u.username);
                            }}
                            aria-label={`${isShown ? 'Hide' : 'Reveal'} password for ${u.username}`}
                            className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100"
                          >
                            {isShown ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(`Username: ${u.username}\nPassword: ${decrypted}`);
                              onToast(`Copied credentials for ${u.username}.`);
                            }}
                            aria-label={`Copy credentials for ${u.username}`}
                            className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-amber-700">
                          {vaultUnlocked ? 'Edit to set & store in vault' : 'Unlock vault to view'}
                        </span>
                      )}
                    </td>
                    <td className={`px-3 py-2.5 font-semibold ${u.active ? 'text-emerald-700' : 'text-red-600'}`}>
                      {u.active ? 'Active' : 'Disabled'}
                    </td>
                    <DynamicTableCells tableKey="users" customFields={u.customFields} tdClassName="px-3 py-2.5 text-slate-700" />
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {u.role !== 'director' && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(u.id);
                              setRole(u.role);
                              setName(u.name);
                              setUsername(u.username);
                              setPassword('');
                              setPhone(u.phone || '');
                              setActive(u.active);
                              setStudentId(u.studentId || '');
                              setAssignedClasses(u.classes || []);
                              setPeriods(u.periods || '');
                              setDesignation(u.designation || '');
                              setShift(u.shift || '');
                              setTeacherFeePerm(Boolean(u.permissions?.includes('fees')));
                              setCustomFields(u.customFields ? { ...u.customFields } : {});
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold hover:bg-slate-50"
                          >
                            Edit
                          </button>
                        )}
                        {onEnrollBiometric && (
                          <button
                            type="button"
                            onClick={async () => {
                              const entityType =
                                u.role === 'director'
                                  ? 'director'
                                  : u.role === 'student'
                                  ? 'student'
                                  : 'staff';
                              const entityId =
                                u.role === 'student' && u.studentId ? u.studentId : u.id;
                              const enrolled = await enrollStrictBiometricProfile({
                                entityType,
                                entityId,
                                userId: u.id,
                                displayName: u.name,
                                roleLabel: ROLE_LABELS[u.role],
                              });
                              onEnrollBiometric(enrolled.profile);
                              onToast(enrolled.message);
                            }}
                            aria-label={`Enroll fingerprint for ${u.username}`}
                            title="Enroll Optional Fingerprint"
                            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold ${
                              (db.biometricProfiles || []).some(
                                (p) => p.userId === u.id || p.entityId === u.id || (u.studentId && p.entityId === u.studentId)
                              )
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                            }`}
                          >
                            <Fingerprint className="h-3 w-3" />
                            <span>
                              {(db.biometricProfiles || []).some(
                                (p) => p.userId === u.id || p.entityId === u.id || (u.studentId && p.entityId === u.studentId)
                              )
                                ? 'FP Ready'
                                : 'Enroll FP'}
                            </span>
                          </button>
                        )}
                        {u.id !== currentUser.id && u.role !== 'director' && (
                          <button
                            type="button"
                            onClick={() => onDeleteUser(u.id)}
                            aria-label={`Delete user ${u.username}`}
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
            </tbody>
          </table>
        </div>
      </div>

      {/* Director Master Security & Audit Log */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-blue-700" />
            <h2 className="text-base font-bold text-slate-900">Director Master Security</h2>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const err = onRotateDirectorPassword(curMasterPw, newMasterPw);
              if (err) {
                onToast(err, 'error');
              } else {
                setCurMasterPw('');
                setNewMasterPw('');
              }
            }}
            className="space-y-3 border-b border-slate-100 pb-4"
          >
            <div className="text-xs font-semibold text-slate-700">
              Change Director Master Password (Re-encrypts Vault Automatically)
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="password"
                aria-label="Current master password"
                value={curMasterPw}
                onChange={(e) => setCurMasterPw(e.target.value)}
                required
                placeholder="Current master password"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                type="password"
                aria-label="New master password"
                value={newMasterPw}
                onChange={(e) => setNewMasterPw(e.target.value)}
                required
                placeholder="New strong password (8+ chars)"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Update Master Password &amp; Re-Encrypt Vault
            </button>
          </form>

          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor="secAcademyName" className="mb-1 block text-xs font-semibold text-slate-700">
                  Institution Name (School / College / University)
                </label>
                <SmartInput
                  id="secAcademyName"
                  value={academyTitle}
                  onChange={(e) => setAcademyTitle(e.target.value)}
                  placeholder="e.g. Swat Science College"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label htmlFor="secAutoLock" className="mb-1 block text-xs font-semibold text-slate-700">
                  Inactivity Auto-Lock
                </label>
                <SmartSelect
                  id="secAutoLock"
                  value={autoLockMin}
                  onChange={(e) => setAutoLockMin(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="5">5 Minutes</option>
                  <option value="15">15 Minutes</option>
                  <option value="30">30 Minutes</option>
                  <option value="60">60 Minutes</option>
                  <option value="0">Disabled</option>
                </SmartSelect>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onUpdateSecuritySettings(Number(autoLockMin) || 0, academyTitle)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              Save Security Preferences
            </button>

            {onUpdateOpEditPermission && (
              <div className="border-t border-slate-100 pt-3">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(db.securityConfig?.opEdit)}
                    onChange={(e) => onUpdateOpEditPermission(e.target.checked)}
                    className="h-4 w-4 rounded text-blue-600"
                  />
                  Allow Data Entry Operators to edit existing saved records
                </label>
                <p className="mt-0.5 pl-6 text-[11px] text-slate-500">
                  When unchecked, Data Entry Operators can add new records only and cannot modify saved rows.
                </p>
              </div>
            )}

            {onUpdateDirectorDesktopOnly && (
              <div className="border-t border-slate-100 pt-3 space-y-3">
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-950 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                    <span>
                      Director Access Policy:{' '}
                      {db.securityConfig?.directorDesktopOnly !== true
                        ? 'Allowed Across All Apps & Browsers'
                        : 'Desktop Software Only'}
                    </span>
                    <span className="font-mono-num text-[11px] text-blue-700">
                      {isDesktopApp ? 'Desktop Active' : 'Web Browser Session'}
                    </span>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-blue-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={db.securityConfig?.directorDesktopOnly !== true}
                      onChange={(e) => onUpdateDirectorDesktopOnly(!e.target.checked)}
                      className="h-3.5 w-3.5 rounded text-blue-600"
                    />
                    Allow Director sign-in &amp; OTP recovery on all web &amp; mobile browsers ($0 free forever)
                  </label>
                </div>

                {/* Free Zero-Cost No-Router / No-Internet Campus Hotspot & QR Connect */}
                <div
                  data-testid="hotspot-qr-panel"
                  className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-xs space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 font-bold text-emerald-950">
                        <Smartphone className="h-4 w-4 text-emerald-700" />
                        Free Online App URL &amp; Campus Hotspot QR ($0 Lifetime · All Browsers)
                      </div>
                      <p className="mt-0.5 text-[11px] text-emerald-900/85">
                        {publicOnlineUrl
                          ? 'Anyone worldwide can open the live online HTTPS link below for free on any phone or PC, or use Windows Mobile Hotspot locally without internet.'
                          : 'Share your live online link or turn on Windows Mobile Hotspot on this laptop so any student or teacher phone connects for free.'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="flex h-[156px] w-[156px] shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-white p-2 shadow-xs">
                      {qrSvg ? (
                        <div
                          data-testid="hotspot-qr-svg"
                          className="h-full w-full [&>svg]:h-full [&>svg]:w-full"
                          dangerouslySetInnerHTML={{ __html: qrSvg }}
                        />
                      ) : (
                        <QrCode className="h-12 w-12 text-slate-300" />
                      )}
                    </div>

                    <div className="flex-1 space-y-2 min-w-0">
                      <div className="text-[11px] font-semibold text-slate-700">
                        {lanUrls.length > 0
                          ? 'Active Hotspot / Local Wi-Fi Address (Tap to Copy or Switch QR):'
                          : 'Default Windows Mobile Hotspot Portal Address:'}
                      </div>
                      <div className="flex flex-wrap gap-1.5 font-mono-num">
                        {portalUrlCandidates.map((url) => {
                          const isOnlinePublic = Boolean(publicOnlineUrl && url === publicOnlineUrl);
                          const isHotspot = url.includes('192.168.137.');
                          const isSelected = selectedQrUrl === url;
                          return (
                            <button
                              key={url}
                              type="button"
                              onClick={() => {
                                setSelectedQrUrl(url);
                                navigator.clipboard?.writeText(url);
                                onToast(`Selected & copied ${url}`);
                              }}
                              className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${
                                isSelected
                                  ? 'border-emerald-600 bg-emerald-700 text-white'
                                  : 'border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100'
                              }`}
                            >
                              {isOnlinePublic ? `Online ($0) · ${url}` : isHotspot ? `Hotspot · ${url}` : url}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={async () => {
                            if (window.bfaDesktop?.openHotspotSettings) {
                              const res = await window.bfaDesktop.openHotspotSettings();
                              onToast(res.message, res.ok ? 'success' : 'error');
                            } else {
                              onToast('On Windows 10/11: Open Settings → Network & Internet → Mobile hotspot and turn it ON.');
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800"
                        >
                          <Wifi className="h-3 w-3" />
                          Open Laptop Hotspot Settings
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (window.bfaDesktop?.allowFirewallPort) {
                              const res = await window.bfaDesktop.allowFirewallPort();
                              setFirewallStatus(res.message);
                              onToast(res.message, res.ok ? 'success' : 'error');
                            } else {
                              setFirewallStatus('Ensure Windows Defender Firewall allows inbound TCP port 3000 on Private/Hotspot networks.');
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100"
                        >
                          <ShieldCheck className="h-3 w-3" />
                          Allow Hotspot Phones in Firewall
                        </button>
                      </div>
                      {firewallStatus && (
                        <div className="rounded border border-emerald-200 bg-white px-2.5 py-1 text-[11px] text-emerald-900">
                          {firewallStatus}
                        </div>
                      )}
                      <div className="text-[11px] leading-relaxed text-slate-600">
                        <strong>Phone Steps (Free for Ufone / Telenor / All SIMs):</strong> Connect phone Wi-Fi to this laptop&apos;s Mobile Hotspot (tap <em>&ldquo;Stay connected without internet&rdquo;</em> if asked), scan QR or open <code className="font-mono-num font-semibold text-slate-800">{selectedQrUrl}</code>, select this Director workspace, and log in with Username, Password &amp; Role Connection Password.
                      </div>
                    </div>
                  </div>
                </div>

                {/* Optional $0 Campus Area GPS Boundary */}
                {onUpdateCampusAreaLock && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 font-bold text-slate-900">
                          <MapPin className="h-3.5 w-3.5 text-blue-600" />
                          Campus Area GPS Geofence Lock ($0 Free Built-in GPS)
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Optionally block student/teacher browser logins if a device is physically outside your campus radius.
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={geoEnabled}
                          onChange={(e) => {
                            const nextEnabled = e.target.checked;
                            setGeoEnabled(nextEnabled);
                            if (!nextEnabled) {
                              onUpdateCampusAreaLock({
                                enabled: false,
                                lat: Number(geoLat) || 0,
                                lng: Number(geoLng) || 0,
                                radiusMeters: Math.max(25, Number(geoRadius) || 250),
                                label: academyTitle,
                              });
                            }
                          }}
                          className="h-4 w-4 rounded text-blue-600"
                        />
                        Enable Area Lock
                      </label>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <SmartInput
                        type="number"
                        step="any"
                        aria-label="Campus latitude"
                        value={geoLat}
                        onChange={(e) => setGeoLat(e.target.value)}
                        placeholder="Latitude (e.g. 34.7717)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                      />
                      <SmartInput
                        type="number"
                        step="any"
                        aria-label="Campus longitude"
                        value={geoLng}
                        onChange={(e) => setGeoLng(e.target.value)}
                        placeholder="Longitude (e.g. 72.3602)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                      />
                      <SmartInput
                        type="number"
                        aria-label="Campus radius in meters"
                        value={geoRadius}
                        onChange={(e) => setGeoRadius(e.target.value)}
                        placeholder="Radius (meters)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!navigator.geolocation) {
                            onToast('Device GPS / geolocation is unavailable on this machine — type coordinates manually.', 'error');
                            return;
                          }
                          navigator.geolocation.getCurrentPosition(
                            (pos) => {
                              setGeoLat(pos.coords.latitude.toFixed(6));
                              setGeoLng(pos.coords.longitude.toFixed(6));
                              onToast('Captured current campus GPS coordinates.');
                            },
                            () => {
                              onToast('Could not read GPS location. Allow location permission or type Latitude/Longitude.', 'error');
                            },
                            { enableHighAccuracy: true, timeout: 6000 }
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                      >
                        <MapPin className="h-3 w-3" />
                        Detect Campus GPS
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const latNum = Number(geoLat);
                          const lngNum = Number(geoLng);
                          const radNum = Math.max(25, Number(geoRadius) || 250);
                          if (geoEnabled && (!Number.isFinite(latNum) || !Number.isFinite(lngNum) || (!latNum && !lngNum))) {
                            onToast('Enter valid Campus Latitude and Longitude before enabling Area Lock.', 'error');
                            return;
                          }
                          onUpdateCampusAreaLock({
                            enabled: geoEnabled,
                            lat: latNum || 0,
                            lng: lngNum || 0,
                            radiusMeters: radNum,
                            label: academyTitle,
                          });
                        }}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                      >
                        Save Area Lock Settings
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {isDirector && onSetRoleConnectionPassword && (
              <div className="border-t border-indigo-200 pt-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                      <Wifi className="h-3.5 w-3.5 text-indigo-600" />
                      Offline Multi-Device Connection Passwords
                    </div>
                    <p className="text-[11px] text-slate-500">
                      All Teachers share 1 Teacher Connection Password; all Students share 1 Student Connection Password (etc.). Without it, even valid usernames/passwords are blocked.
                    </p>
                  </div>
                  {onGenerateAllConnectionPasswords && (
                    <button
                      type="button"
                      onClick={onGenerateAllConnectionPasswords}
                      data-testid="generate-all-conn-pw"
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700 whitespace-nowrap"
                    >
                      <RefreshCw className="h-3 w-3" /> Generate All Passwords
                    </button>
                  )}
                </div>

                {onToggleRequireConnectionPassword && (
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(db.securityConfig?.requireConnectionPassword)}
                      onChange={(e) => onToggleRequireConnectionPassword(e.target.checked)}
                      className="h-4 w-4 rounded text-indigo-600"
                    />
                    Require Offline Connection Password on all non-Director logins
                  </label>
                )}

                <div className="space-y-2">
                  {(['teacher', 'student', 'operator', 'class4', 'bodyguard'] as UserRole[]).map((r) => {
                    const cred = db.securityConfig?.roleConnectionPasswords?.[r];
                    const plain = decryptRoleConnectionPassword(db.securityConfig, r, directorVaultKey);
                    const shown = Boolean(connRevealed[r]);
                    const draft = connDrafts[r] ?? '';
                    const groupLabel =
                      r === 'teacher'
                        ? 'All Teachers'
                        : r === 'student'
                        ? 'All Students'
                        : r === 'operator'
                        ? 'All Data Entry Operators'
                        : r === 'class4'
                        ? 'All Class-4 Staff'
                        : 'All Bodyguards';
                    return (
                      <div
                        key={r}
                        data-testid={`conn-pw-row-${r}`}
                        className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-800">{groupLabel}</span>
                            <span className="ml-2 text-[11px] text-slate-500">
                              {cred ? (
                                plain ? (
                                  <span className="font-mono-num font-bold text-indigo-700">
                                    {shown ? plain : '••••••••••'}
                                  </span>
                                ) : (
                                  'Active (unlock vault to view)'
                                )
                              ) : (
                                'Not set yet'
                              )}
                            </span>
                          </div>
                          {cred && plain && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setConnRevealed((p) => ({ ...p, [r]: !shown }))}
                                aria-label={`${shown ? 'Hide' : 'Show'} ${r} connection password`}
                                className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100"
                              >
                                {shown ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const linkPart = lanUrls[0] ? `Offline Wi-Fi URL: ${lanUrls[0]}\n` : '';
                                  navigator.clipboard?.writeText(
                                    `${linkPart}${ROLE_LABELS[r]} Connection Password: ${plain}`
                                  );
                                  onToast(`Copied ${ROLE_LABELS[r]} Connection Password (${plain}).`);
                                }}
                                aria-label={`Copy ${r} connection password`}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <Copy className="h-3 w-3" /> Copy
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <SmartInput
                            type="text"
                            value={draft}
                            onChange={(e) => setConnDrafts((p) => ({ ...p, [r]: e.target.value }))}
                            placeholder="Custom passcode..."
                            aria-label={`Custom connection password for ${ROLE_LABELS[r]}`}
                            className="w-44 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-mono-num"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const nextCode = draft.trim() || generateRoleConnectionPasscode(r);
                              onSetRoleConnectionPassword(r, nextCode);
                              setConnDrafts((p) => ({ ...p, [r]: '' }));
                              setConnRevealed((p) => ({ ...p, [r]: true }));
                            }}
                            className="rounded bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-900"
                          >
                            {draft.trim() ? 'Save' : 'Generate'}
                          </button>
                          {cred && (
                            <button
                              type="button"
                              onClick={() => onSetRoleConnectionPassword(r, '')}
                              className="rounded border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {isDirector && (
              <div className="border-t border-slate-100 pt-3 space-y-3" data-testid="director-otp-settings">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Director Phone &amp; $0 Lifetime OTP Recovery
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Set the Director phone number and $0-forever OTP alerts (ntfy Push, Telegram Bot, or Offline Authenticator App) so forgotten Director passwords can be reset safely from any app or browser.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                    <span
                      className={`rounded border px-2 py-0.5 ${
                        otpStatusSummary.maskedPhone
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      Phone: {otpStatusSummary.maskedPhone || 'Not Set'}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 ${
                        otpStatusSummary.ntfyEnabled
                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      ntfy Push: {otpStatusSummary.ntfyEnabled ? 'Active' : 'Off'}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 ${
                        otpStatusSummary.totpEnabled
                          ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      Authenticator: {otpStatusSummary.totpEnabled ? 'Active' : 'Off'}
                    </span>
                  </div>
                </div>

                {otpStatusErr && (
                  <div className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                    {otpStatusErr}
                  </div>
                )}
                {otpStatusMsg && (
                  <div className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-900">
                    {otpStatusMsg}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Registered Director Phone / WhatsApp Number
                    </label>
                    <SmartInput
                      type="tel"
                      value={otpPhoneInput}
                      onChange={(e) => setOtpPhoneInput(e.target.value)}
                      placeholder="e.g. 03001234567 or +923001234567"
                      aria-label="Director Registered OTP Phone"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Free Phone Push Topic (ntfy.sh app · $0 lifetime)
                    </label>
                    <div className="flex gap-1.5">
                      <SmartInput
                        type="text"
                        value={otpNtfyInput}
                        onChange={(e) => setOtpNtfyInput(e.target.value)}
                        placeholder="e.g. bfa-dir-884210 (leave blank to keep)"
                        aria-label="Free ntfy Push Topic"
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const rnd = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) =>
                            b.toString(16).padStart(2, '0')
                          ).join('');
                          setOtpNtfyInput(`bfa-dir-${rnd}`);
                        }}
                        className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                      >
                        Generate Topic
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Optional Free Telegram Bot Token
                    </label>
                    <input
                      type="password"
                      value={otpTgTokenInput}
                      onChange={(e) => setOtpTgTokenInput(e.target.value)}
                      placeholder="12345678:ABC... (leave blank to keep)"
                      aria-label="Telegram Bot Token"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Optional Telegram Chat ID
                    </label>
                    <SmartInput
                      type="text"
                      value={otpTgChatIdInput}
                      onChange={(e) => setOtpTgChatIdInput(e.target.value)}
                      placeholder="e.g. 987654321"
                      aria-label="Telegram Chat ID"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                    />
                  </div>
                </div>

                {otpNtfyQrSvg && (
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 text-[11px] text-blue-950">
                    <div
                      className="h-20 w-20 shrink-0 rounded border border-blue-200 bg-white p-1 [&>svg]:h-full [&>svg]:w-full"
                      dangerouslySetInnerHTML={{ __html: otpNtfyQrSvg }}
                    />
                    <div className="space-y-1">
                      <div className="font-bold">Scan with Free &ldquo;ntfy&rdquo; App on Director&apos;s Phone</div>
                      <p className="text-blue-900/85">
                        Install free <strong>ntfy</strong> on Android/iOS (zero account, zero cost forever) and subscribe to topic{' '}
                        <code className="font-mono-num font-bold">{otpNtfyInput.trim()}</code> to receive OTPs instantly.
                      </p>
                    </div>
                  </div>
                )}

                {generatedTotp && (
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-indigo-200 bg-indigo-50/80 p-3 text-[11px] text-indigo-950">
                    {generatedTotp.qrSvg && (
                      <div
                        className="h-24 w-24 shrink-0 rounded border border-indigo-200 bg-white p-1 [&>svg]:h-full [&>svg]:w-full"
                        dangerouslySetInnerHTML={{ __html: generatedTotp.qrSvg }}
                      />
                    )}
                    <div className="space-y-1">
                      <div className="font-bold">Scan with Google / Microsoft Authenticator ($0 Offline Forever)</div>
                      <div>
                        Setup Key: <code className="font-mono-num font-bold select-all">{generatedTotp.secret}</code>
                      </div>
                      <p className="text-indigo-900/80">
                        Use any 6-digit code from your Authenticator app during &ldquo;Forgot Director Password&rdquo; even without internet.
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    value={otpConfirmPw}
                    onChange={(e) => setOtpConfirmPw(e.target.value)}
                    placeholder="Enter Current Director Password to Save"
                    aria-label="Confirm Current Director Password for OTP Settings"
                    className="min-w-[230px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  {(() => {
                    const submitOtpConfig = async (opts: {
                      enableTotp?: boolean;
                      disableTotp?: boolean;
                      testDispatch?: boolean;
                    }) => {
                      setOtpStatusErr('');
                      setOtpStatusMsg('');
                      if (!otpConfirmPw) {
                        setOtpStatusErr('Enter your Current Director Master Password to save OTP settings.');
                        return;
                      }
                      setOtpBusy(true);
                      try {
                        const resp = await fetch('/api/director-otp/config', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            workspaceId: activeWorkspaceId || '',
                            currentPassword: otpConfirmPw,
                            directorPhone: otpPhoneInput.trim(),
                            ...(otpNtfyInput.trim() ? { ntfyTopic: otpNtfyInput.trim() } : {}),
                            ...(otpTgTokenInput.trim() || otpTgChatIdInput.trim()
                              ? {
                                  telegramBotToken: otpTgTokenInput.trim(),
                                  telegramChatId: otpTgChatIdInput.trim(),
                                }
                              : {}),
                            ...opts,
                          }),
                        });
                        const data = (await resp.json().catch(() => ({}))) as {
                          ok?: boolean;
                          error?: string;
                          maskedPhone?: string;
                          ntfyEnabled?: boolean;
                          telegramEnabled?: boolean;
                          totpEnabled?: boolean;
                          totpSecret?: string;
                          otpauthUri?: string;
                          testResults?: string[];
                        };
                        if (!resp.ok || !data.ok) {
                          setOtpStatusErr(data.error || 'Could not save Director OTP settings.');
                          return;
                        }
                        const meta = {
                          maskedPhone: data.maskedPhone || '',
                          ntfyEnabled: Boolean(data.ntfyEnabled),
                          telegramEnabled: Boolean(data.telegramEnabled),
                          totpEnabled: Boolean(data.totpEnabled),
                          updatedAt: new Date().toISOString(),
                        };
                        setOtpStatusSummary({
                          maskedPhone: meta.maskedPhone,
                          ntfyEnabled: meta.ntfyEnabled,
                          telegramEnabled: meta.telegramEnabled,
                          totpEnabled: meta.totpEnabled,
                        });
                        onSyncDirectorPhoneAndOtp?.(otpPhoneInput.trim(), meta);
                        if (data.totpSecret && data.otpauthUri) {
                          const svg = await generateOfflineQrSvg(data.otpauthUri).catch(() => '');
                          setGeneratedTotp({ secret: data.totpSecret, uri: data.otpauthUri, qrSvg: svg });
                        } else if (opts.disableTotp) {
                          setGeneratedTotp(null);
                        }
                        const msg = data.testResults?.length
                          ? `Saved! ${data.testResults.join(' · ')}`
                          : 'Director phone & free lifetime OTP settings saved.';
                        setOtpStatusMsg(msg);
                        onToast(msg);
                      } finally {
                        setOtpBusy(false);
                      }
                    };

                    return (
                      <>
                        <button
                          type="button"
                          disabled={otpBusy}
                          onClick={() => void submitOtpConfig({})}
                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300"
                        >
                          Save Phone &amp; OTP
                        </button>
                        <button
                          type="button"
                          disabled={otpBusy}
                          onClick={() => void submitOtpConfig({ testDispatch: true })}
                          className="rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                        >
                          Save &amp; Test Phone Alert
                        </button>
                        <button
                          type="button"
                          disabled={otpBusy}
                          onClick={() => void submitOtpConfig({ enableTotp: true })}
                          className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                        >
                          {otpStatusSummary.totpEnabled ? 'Regenerate Authenticator QR' : 'Setup Authenticator QR'}
                        </button>
                      </>
                    );
                  })()}
                </div>
              </div>
            )}

            {onGenerateRecoveryKey && (
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">Director Offline Recovery Key</div>
                    <p className="text-[11px] text-slate-500">
                      {db.securityConfig?.recoveryKeyHash
                        ? 'A recovery key hash is active. Generating a new key replaces the previous one.'
                        : 'Generate a one-time offline recovery key to reset your Director password if forgotten.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const key = onGenerateRecoveryKey();
                      setNewRecoveryKey(key);
                    }}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap"
                  >
                    {db.securityConfig?.recoveryKeyHash ? 'Regenerate Recovery Key' : 'Generate Recovery Key'}
                  </button>
                </div>
                {newRecoveryKey && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    <div>
                      <div className="font-bold">Save This Recovery Key Safely (Shown Once):</div>
                      <code className="font-mono-num text-sm font-bold">{newRecoveryKey}</code>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(newRecoveryKey);
                        onToast('Recovery key copied to clipboard.');
                      }}
                      className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      <Copy className="h-3 w-3" /> Copy Key
                    </button>
                  </div>
                )}
              </div>
            )}

            {isDirector && onRemoveDirectorWorkspace && (
              <div className="border-t border-red-200 pt-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-red-700">Remove This Director Account &amp; Workspace</div>
                    <p className="text-[11px] text-slate-500">
                      Permanently deletes &ldquo;{db.securityConfig?.academyName || 'this institution'}&rdquo; and logs you out. Any other Director workspaces remain intact.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRemoveDirOpen((v) => !v);
                      setRemoveDirErr('');
                      setRemoveDirPw('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {removeDirOpen ? 'Cancel' : 'Remove Director Account'}
                  </button>
                </div>
                {removeDirOpen && (
                  <div className="rounded-lg border border-red-200 bg-red-50/70 p-3 space-y-2">
                    {removeDirErr && (
                      <div className="rounded border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700">
                        {removeDirErr}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        id="removeCurrentDirectorPw"
                        type="password"
                        value={removeDirPw}
                        onChange={(e) => setRemoveDirPw(e.target.value)}
                        placeholder="Enter Director Master Password to confirm"
                        aria-label="Enter Director Master Password to confirm removal"
                        className="min-w-[220px] flex-1 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const err = onRemoveDirectorWorkspace(removeDirPw);
                          if (err) {
                            setRemoveDirErr(err);
                            return;
                          }
                          setRemoveDirErr('');
                          setRemoveDirPw('');
                          setRemoveDirOpen(false);
                        }}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
                      >
                        Confirm Permanent Removal
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Audit Trail */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-base font-bold text-slate-900">Security Audit Log</h2>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
            {(db.securityLogs || []).slice(0, 20).map((ev) => (
              <div key={ev.id} className="py-2 flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-900">
                    {ev.action}
                    {ev.target ? <span className="font-mono-num text-slate-500"> ({ev.target})</span> : ''}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {ev.actor} · {ev.role} · <span className="font-mono-num">{ev.timestamp}</span>
                  </div>
                </div>
                <span
                  className={`font-semibold text-[11px] shrink-0 ${
                    ev.status === 'blocked'
                      ? 'text-red-600'
                      : ev.status === 'warning'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {ev.status === 'blocked' ? 'Blocked' : ev.status === 'warning' ? 'Alert' : 'Verified'}
                </span>
              </div>
            ))}
            {(!db.securityLogs || db.securityLogs.length === 0) && (
              <p className="py-6 text-center text-slate-500">No security events logged yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
