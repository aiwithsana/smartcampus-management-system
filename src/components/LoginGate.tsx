import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  Fingerprint,
  GraduationCap,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Upload,
  Wifi,
} from 'lucide-react';
import type {
  BiometricProfile,
  BiometricVerificationProof,
  InstitutionLevel,
  ProgrammerStatusPublic,
  WorkspaceSummary,
} from '../types/academy';
import { INSTITUTION_LEVEL_META, ROLE_LABELS } from '../utils/academyLogic';
import { evaluatePasswordStrength, generateStrongPassword } from '../utils/crypto';
import { enrollStrictBiometricProfile, verifyStrictBiometricScan } from '../utils/biometricClient';
import { useFirebase } from '../context/FirebaseContext';
import { BOOTSTRAP_ADMIN_EMAIL, FIREBASE_CONSOLE_AUTH_SETTINGS_URL } from '../firebase';
import {
  buildLocalhostOriginUrl,
  buildLoopbackIpOriginUrl,
  getCloudLoginStepHint,
} from '../utils/cloudAuthHelpers';
import { programmerApiFetch } from '../utils/programmerClientFallback';
import { PROGRAMMER_OWNER_EMAIL } from '../utils/programmerGovernance';
import { filterWorkspacesByLevelAndQuery } from '../utils/multiChatUpdates';
import { SmartInput, SmartSelect } from './SmartFields';
import { SecretPasswordInput } from './SecretPasswordInput';
import { PWAInstallButton } from './PWAInstallButton';
import { SmartCampusLogo } from './SmartCampusLogo';

export interface BiometricLoginOption {
  profileId: string;
  userId: string;
  displayName: string;
  roleLabel: string;
  profile: BiometricProfile;
}

interface LoginGateProps {
  directorRegistered: boolean;
  academyName: string;
  lockoutUntil: number | null;
  hasStarterDirectorPassword: boolean;
  hasDirectorPhone: boolean;
  hasRecoveryKey?: boolean;
  isDesktopApp?: boolean;
  isRemoteLanClient?: boolean;
  directorDesktopOnly?: boolean;
  connectionPasswordRequired?: boolean;
  hasCampusAreaLock?: boolean;
  campusAreaRadiusMeters?: number;
  workspaces?: WorkspaceSummary[];
  activeWorkspaceId?: string;
  onSelectWorkspace?: (workspaceId: string) => void;
  biometricUsers?: BiometricLoginOption[];
  programmerStatus?: ProgrammerStatusPublic | null;
  deviceId: string;
  onProgrammerAuthenticated: (token: string, nextStatus: ProgrammerStatusPublic) => void;
  onLogin: (
    username: string,
    password: string,
    remember: boolean,
    workspaceId?: string,
    institutionScope?: InstitutionLevel,
    connectionPassword?: string
  ) => string | null | Promise<string | null>;
  onBiometricLogin?: (
    userId: string,
    proof: BiometricVerificationProof,
    institutionScope?: InstitutionLevel,
    connectionPassword?: string
  ) => string | null | Promise<string | null>;
  onRequestDirectorResetTicket?: (workspaceId?: string) => Promise<{
    ok: boolean;
    message?: string;
    error?: string;
  }>;
  onRecoverDirector: (phone: string, newPassword: string) => { username?: string; error?: string };
  onRequestDirectorOtp?: (phone: string) => Promise<{
    ok: boolean;
    challengeId?: string;
    maskedPhone?: string;
    expiresInSec?: number;
    channelsSent?: string[];
    totpEnabled?: boolean;
    error?: string;
  }>;
  onVerifyOtpAndResetDirector?: (input: {
    phone: string;
    challengeId?: string;
    otp: string;
    newPassword: string;
  }) => Promise<{ username?: string; error?: string }>;
  onRecoverByKey?: (recoveryKey: string, newPassword: string) => { username?: string; error?: string };
  onRestoreBackupFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onResetDirectorSetup: () => void;
}

export const LoginGate: React.FC<LoginGateProps> = ({
  directorRegistered,
  academyName,
  lockoutUntil,
  hasStarterDirectorPassword,
  hasDirectorPhone,
  hasRecoveryKey = false,
  isDesktopApp = false,
  isRemoteLanClient = false,
  directorDesktopOnly = false,
  connectionPasswordRequired = false,
  hasCampusAreaLock = false,
  campusAreaRadiusMeters = 250,
  workspaces = [],
  activeWorkspaceId,
  onSelectWorkspace,
  biometricUsers = [],
  programmerStatus,
  deviceId,
  onProgrammerAuthenticated,
  onLogin,
  onBiometricLogin,
  onRequestDirectorResetTicket,
  onRecoverDirector,
  onRequestDirectorOtp,
  onVerifyOtpAndResetDirector,
  onRecoverByKey,
  onRestoreBackupFile,
  onResetDirectorSetup,
}) => {
  const canManageDirector = Boolean(isDesktopApp);
  const [authTab, setAuthTab] = useState<'signin' | 'programmer'>('signin');
  const prevDirRegRef = useRef(directorRegistered);
  useEffect(() => {
    prevDirRegRef.current = directorRegistered;
  }, [directorRegistered]);

  // Programmer Setup & Login state
  const [progSetupName, setProgSetupName] = useState('');
  const [progSetupUser, setProgSetupUser] = useState('');
  const [progSetupPhone, setProgSetupPhone] = useState('');
  const [progSetupNtfy, setProgSetupNtfy] = useState('');
  const [progSetupPass, setProgSetupPass] = useState('');
  const [progSetupConfirm, setProgSetupConfirm] = useState('');
  const [progSetupBio, setProgSetupBio] = useState<BiometricProfile | null>(null);
  const [progLoginUser, setProgLoginUser] = useState('');
  const [progLoginPass, setProgLoginPass] = useState('');
  const [progAuthorizeDevice, setProgAuthorizeDevice] = useState(true);
  const [progBusy, setProgBusy] = useState(false);
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketMsg, setTicketMsg] = useState('');
  const [ticketErr, setTicketErr] = useState('');

  const [selectedBioUserId, setSelectedBioUserId] = useState(() => biometricUsers[0]?.userId || '');
  const [bioScanning, setBioScanning] = useState(false);

  // Sign-in state
  const [workspaceQuery, setWorkspaceQuery] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [connectionPassword, setConnectionPassword] = useState('');
  const [showConnPw, setShowConnPw] = useState(false);
  const [remember, setRemember] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');

  // Director phone OTP recovery state ($0 lifetime across all apps & browsers)
  const [recPhone, setRecPhone] = useState('');
  const [recOtp, setRecOtp] = useState('');
  const [recNewPass, setRecNewPass] = useState('');
  const [recConfirmPass, setRecConfirmPass] = useState('');
  const [recError, setRecError] = useState('');
  const [recInfo, setRecInfo] = useState('');
  const [otpChallengeId, setOtpChallengeId] = useState('');
  const [otpChannelsSent, setOtpChannelsSent] = useState<string[]>([]);
  const [otpExpiresAt, setOtpExpiresAt] = useState<number>(0);
  const [otpCooldownUntil, setOtpCooldownUntil] = useState<number>(0);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [useDirectTotp, setUseDirectTotp] = useState(false);
  const [serverOtpStatus, setServerOtpStatus] = useState<{
    hasDirectorPhone: boolean;
    maskedPhone: string;
    ntfyEnabled: boolean;
    telegramEnabled: boolean;
    totpEnabled: boolean;
  }>({
    hasDirectorPhone: hasDirectorPhone,
    maskedPhone: '',
    ntfyEnabled: false,
    telegramEnabled: false,
    totpEnabled: false,
  });

  // Offline recovery key state
  const [recKey, setRecKey] = useState('');
  const [recKeyNewPass, setRecKeyNewPass] = useState('');
  const [recKeyError, setRecKeyError] = useState('');

  // Director education level scope filter at sign-in time (All Levels by default)
  const [loginScope, setLoginScope] = useState<InstitutionLevel>('all');
  const [submittingLogin, setSubmittingLogin] = useState(false);

  // When changing the login level filter, auto-select the first matching director workspace
  const filteredLevelWorkspaces = filterWorkspacesByLevelAndQuery(workspaces, loginScope, workspaceQuery);
  useEffect(() => {
    if (!onSelectWorkspace) return;
    if (filteredLevelWorkspaces.length === 0) return;
    if (!filteredLevelWorkspaces.some((w) => w.id === activeWorkspaceId)) {
      onSelectWorkspace(filteredLevelWorkspaces[0].id);
    }
  }, [loginScope, filteredLevelWorkspaces, activeWorkspaceId, onSelectWorkspace]);

  // Lockout + OTP expiry countdown tick
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const hasActiveLock = Boolean(lockoutUntil && lockoutUntil > Date.now());
    const hasActiveOtp = otpExpiresAt > Date.now() || otpCooldownUntil > Date.now();
    if (!hasActiveLock && !hasActiveOtp) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [lockoutUntil, otpExpiresAt, otpCooldownUntil]);

  useEffect(() => {
    if (!showHelp) return;
    let alive = true;
    fetch(`/api/director-otp/status?workspaceId=${encodeURIComponent(activeWorkspaceId || '')}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d || !d.ok) return;
        setServerOtpStatus({
          hasDirectorPhone: Boolean(d.hasDirectorPhone),
          maskedPhone: String(d.maskedPhone || ''),
          ntfyEnabled: Boolean(d.ntfyEnabled),
          telegramEnabled: Boolean(d.telegramEnabled),
          totpEnabled: Boolean(d.totpEnabled),
        });
      })
      .catch(() => {
        // Offline / static mode
      });
    return () => {
      alive = false;
    };
  }, [showHelp, activeWorkspaceId, hasDirectorPhone]);

  const fb = useFirebase();
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [showCloudEmailForm, setShowCloudEmailForm] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState('');
  const [cloudInfo, setCloudInfo] = useState('');
  const [bootAcademyName, setBootAcademyName] = useState(() => academyName || 'SmartCampus');
  const [bootAdminName, setBootAdminName] = useState('System Admin');
  const [bootLevel, setBootLevel] = useState<InstitutionLevel>('all');

  const remainingLockSec = lockoutUntil && lockoutUntil > nowMs ? Math.ceil((lockoutUntil - nowMs) / 1000) : 0;
  const strength = evaluatePasswordStrength(progSetupPass);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (remainingLockSec > 0 || submittingLogin) return;
    if (workspaces.length > 0 && filteredLevelWorkspaces.length === 0) {
      setError('No director accounts found for the selected education level.');
      return;
    }
    const targetWs =
      filteredLevelWorkspaces.find((w) => w.id === activeWorkspaceId) || filteredLevelWorkspaces[0];
    const effectiveWsId = targetWs?.id || activeWorkspaceId;
    const effectiveScope: InstitutionLevel =
      targetWs?.institutionLevel && targetWs.institutionLevel !== 'all'
        ? targetWs.institutionLevel
        : loginScope;
    setSubmittingLogin(true);
    try {
      const err = await onLogin(
        username,
        password,
        remember,
        effectiveWsId,
        effectiveScope,
        connectionPassword
      );
      setError(err || '');
    } finally {
      setSubmittingLogin(false);
    }
  };

  const handleProgrammerSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!progSetupName.trim() || !progSetupUser.trim() || !progSetupPhone.trim() || !progSetupPass) {
      setError('Full name, username, phone number, and Master Password are required.');
      return;
    }
    if (progSetupPhone.replace(/\D/g, '').length < 6) {
      setError('Enter a valid Programmer mobile / WhatsApp number (at least 6 digits).');
      return;
    }
    if (evaluatePasswordStrength(progSetupPass).score < 2) {
      setError('Programmer password must be at least 8 characters with letters and numbers.');
      return;
    }
    if (progSetupPass !== progSetupConfirm) {
      setError('Programmer password and confirmation do not match.');
      return;
    }
    setProgBusy(true);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        token?: string;
        status?: ProgrammerStatusPublic;
      }>('/api/programmer/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: progSetupName.trim(),
          username: progSetupUser.trim(),
          phone: progSetupPhone.trim(),
          ntfyTopic: progSetupNtfy.trim(),
          password: progSetupPass,
          deviceId,
          deviceLabel: navigator.userAgent.includes('Windows') ? 'Owner Windows PC' : 'Owner Browser Device',
          biometricProfile: progSetupBio,
        }),
      });
      if (!res.ok || !res.data.ok || !res.data.token || !res.data.status) {
        setError(res.data.error || 'Could not initialize Programmer account.');
        return;
      }
      onProgrammerAuthenticated(res.data.token, res.data.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create Programmer account. Please try again.');
    } finally {
      setProgBusy(false);
    }
  };

  const handleProgrammerLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setProgBusy(true);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        token?: string;
        status?: ProgrammerStatusPublic;
      }>('/api/programmer/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: progLoginUser.trim(),
          password: progLoginPass,
          deviceId,
        }),
      });
      if (!res.ok || !res.data.ok || !res.data.token || !res.data.status) {
        setError(res.data.error || 'Programmer login failed.');
        return;
      }
      onProgrammerAuthenticated(res.data.token, res.data.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Programmer sign-in error.');
    } finally {
      setProgBusy(false);
    }
  };

  const handleProgrammerRemoteUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const ownerEmail = (programmerStatus?.ownerEmailRequired || PROGRAMMER_OWNER_EMAIL).trim().toLowerCase();
    const signedEmail = (fb.firebaseUser?.email || '').trim().toLowerCase();
    if (!fb.firebaseUser || !fb.emailVerified || signedEmail !== ownerEmail) {
      setError(`Step 1: Click "Verify Google (${ownerEmail})" and sign in with that exact owner email first.`);
      return;
    }
    if (!progLoginPass) {
      setError('Enter your Programmer Master Password.');
      return;
    }
    setProgBusy(true);
    try {
      const idToken = await fb.firebaseUser.getIdToken();
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        token?: string;
        status?: ProgrammerStatusPublic;
      }>('/api/programmer/unlock-with-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: signedEmail,
          emailVerified: fb.emailVerified,
          idToken,
          password: progLoginPass,
          deviceId,
          deviceLabel: isDesktopApp ? 'Re-authorized Owner Desktop App' : 'Authorized Browser Device',
          authorizeDevice: progAuthorizeDevice,
        }),
      });
      if (!res.ok || !res.data.ok || !res.data.token || !res.data.status) {
        setError(res.data.error || 'Dual verification failed. Check your Programmer Master Password.');
        return;
      }
      onProgrammerAuthenticated(res.data.token, res.data.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unlock Programmer Console.');
    } finally {
      setProgBusy(false);
    }
  };

  const handleProgrammerBiometricLogin = async () => {
    if (!programmerStatus?.biometricProfile) return;
    setError('');
    setProgBusy(true);
    try {
      const scan = await verifyStrictBiometricScan(programmerStatus.biometricProfile, {
        entityType: programmerStatus.biometricProfile.entityType,
        entityId: programmerStatus.biometricProfile.entityId,
      });
      if (!scan.ok || !scan.proof) {
        setError(scan.error || 'Fingerprint verification failed.');
        return;
      }
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        token?: string;
        status?: ProgrammerStatusPublic;
      }>('/api/programmer/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId, biometricProof: scan.proof }),
      });
      if (!res.ok || !res.data.ok || !res.data.token || !res.data.status) {
        setError(res.data.error || 'Biometric Programmer login failed.');
        return;
      }
      onProgrammerAuthenticated(res.data.token, res.data.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Biometric Programmer sign-in error.');
    } finally {
      setProgBusy(false);
    }
  };

  const strengthColors = [
    'bg-slate-200',
    'bg-red-500',
    'bg-amber-500',
    'bg-blue-500',
    'bg-emerald-600',
  ];

  return (
    <div
      className="min-h-screen w-full overflow-x-hidden flex items-center justify-center p-3 sm:p-6 lg:p-10 bfa-canvas-grid"
      style={{
        background:
          'radial-gradient(1100px 580px at 90% -6%, rgba(147, 197, 253, 0.55) 0%, transparent 58%), radial-gradient(880px 520px at 8% 102%, rgba(196, 181, 253, 0.45) 0%, transparent 56%), radial-gradient(640px 400px at 50% 45%, rgba(167, 243, 208, 0.25) 0%, transparent 62%), linear-gradient(160deg, #eff6ff 0%, #f8fafc 48%, #eef2ff 100%)',
      }}
      role="main"
      aria-labelledby="auth-heading"
    >
      <div className="bfa-view-enter grid w-full max-w-5xl min-w-0 overflow-hidden rounded-2xl border border-indigo-200/80 bg-white shadow-2xl shadow-blue-950/12 lg:grid-cols-12">
        {/* Left Visual & 3D Architecture Showcase */}
        <div className="relative flex min-w-0 flex-col justify-between overflow-hidden bg-slate-900 text-white lg:col-span-5 min-h-[280px] lg:min-h-[600px]">
          <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-blue-950 to-indigo-950" />
          <div
            className="absolute inset-0 opacity-30"
            style={{
              backgroundImage:
                'radial-gradient(circle at 22% 20%, rgba(96, 165, 250, 0.55) 0%, transparent 45%), radial-gradient(circle at 82% 78%, rgba(16, 185, 129, 0.35) 0%, transparent 48%), radial-gradient(circle at 50% 48%, rgba(129, 140, 248, 0.4) 0%, transparent 52%)',
            }}
          />

          <div className="relative z-10 p-5 sm:p-7 flex flex-col justify-start flex-1 gap-4">
            <div className="flex items-center gap-3">
              <SmartCampusLogo size={40} className="shadow-md" />
              <div>
                <div className="text-base font-bold tracking-tight text-white">
                  {authTab === 'programmer' ? 'Programmer Master Governance' : 'SmartCampus'}
                </div>
                <div className="text-xs text-slate-300">Unified Academic Operations · Fast Instant Sign-In</div>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-white/15 bg-gradient-to-br from-slate-950/75 via-blue-950/70 to-indigo-950/80 p-5">
              <div className="relative flex flex-col items-center justify-center gap-2.5 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/20 bg-white/10 shadow-lg">
                  {authTab === 'programmer' ? (
                    <Terminal className="h-7 w-7 text-indigo-300" />
                  ) : (
                    <SmartCampusLogo size={38} />
                  )}
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-bold text-white">
                    {authTab === 'programmer' ? 'Multi-Campus Control Tower' : 'SmartCampus Management System'}
                  </div>
                  <div className="text-[11px] text-slate-300 max-w-xs">
                    {authTab === 'programmer'
                      ? 'Centralized oversight across all allowed & restricted Director workspaces.'
                      : 'Instant startup with zero heavy 3D loading delay on Sign-In.'}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <h2 className="text-lg sm:text-xl font-bold leading-snug tracking-tight text-white">
                {authTab === 'programmer'
                  ? 'Programmer Governance, Multi-Campus Control & Security.'
                  : 'Secure role-scoped portals for every member of your campus.'}
              </h2>
              <p className="text-xs leading-relaxed text-slate-200">
                Students, admissions, attendance, exams, results, 3D virtual campus, and dynamic fee cards stay linked across every table.
              </p>
              <div className="space-y-2 border-t border-white/15 pt-3 text-xs text-slate-200">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>Salted SHA-256 hashing &amp; biometric / 3-wrong-password alert protection</span>
                </div>
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-blue-300 shrink-0" />
                  <span>Director creation, 5-day OTP lock &amp; updates controlled solely by Programmer</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="flex min-w-0 flex-col justify-center p-4 sm:px-8 sm:py-6 lg:col-span-7">
          <div className="mb-3.5 grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              data-testid="tab-signin"
              onClick={() => {
                setAuthTab('signin');
                setError('');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-all ${
                authTab === 'signin'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              Sign In
            </button>
            <button
              type="button"
              data-testid="tab-programmer"
              onClick={() => {
                setAuthTab('programmer');
                setError('');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-all ${
                authTab === 'programmer'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Programmer
            </button>
          </div>

          {authTab === 'programmer' ? (
            !programmerStatus?.initialized ? (
              <form onSubmit={handleProgrammerSetupSubmit} className="space-y-3.5" data-testid="programmer-setup-form">
                <div>
                  <div className="text-xs font-semibold text-indigo-700">
                    First-Time Software Owner Registration · Binds Owner Device
                  </div>
                  <h1 id="auth-heading" className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
                    Create Programmer Master Account
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Only this account can create Director logins, approve/block Directors, resolve 5-day Director password OTP locks, and publish updates.
                  </p>
                </div>

                {error && (
                  <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                    {error}
                  </div>
                )}
                {notice && (
                  <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                    {notice}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="progName" className="mb-1 block text-xs font-semibold text-slate-700">
                      Programmer Full Name *
                    </label>
                    <SmartInput
                      id="progName"
                      value={progSetupName}
                      onChange={(e) => setProgSetupName(e.target.value)}
                      required
                      placeholder="e.g. Sanaullah"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="progUser" className="mb-1 block text-xs font-semibold text-slate-700">
                      Programmer Username *
                    </label>
                    <SmartInput
                      id="progUser"
                      value={progSetupUser}
                      onChange={(e) => setProgSetupUser(e.target.value)}
                      required
                      placeholder="e.g. programmer"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label htmlFor="progPhone" className="mb-1 block text-xs font-semibold text-slate-700">
                      WhatsApp / Alert Phone Number *
                    </label>
                    <SmartInput
                      id="progPhone"
                      type="tel"
                      value={progSetupPhone}
                      onChange={(e) => setProgSetupPhone(e.target.value)}
                      required
                      placeholder="e.g. 03001234567"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label htmlFor="progNtfy" className="mb-1 block text-xs font-semibold text-slate-700">
                      Free ntfy Push Topic <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <SmartInput
                      id="progNtfy"
                      value={progSetupNtfy}
                      onChange={(e) => setProgSetupNtfy(e.target.value)}
                      placeholder="e.g. bfa-prog-alerts-99"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label htmlFor="progPass" className="text-xs font-semibold text-slate-700">
                        Master Password *
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const gen = generateStrongPassword(12);
                          setProgSetupPass(gen);
                          setProgSetupConfirm(gen);
                        }}
                        className="text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        Suggest Strong
                      </button>
                    </div>
                    <SecretPasswordInput
                      id="progPass"
                      value={progSetupPass}
                      onChange={(e) => setProgSetupPass(e.target.value)}
                      required
                      placeholder="Min 8 chars, letters + numbers"
                      toggleLabelPrefix="Programmer password"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="progConfirm" className="mb-1 block text-xs font-semibold text-slate-700">
                      Confirm Password *
                    </label>
                    <SecretPasswordInput
                      id="progConfirm"
                      value={progSetupConfirm}
                      onChange={(e) => setProgSetupConfirm(e.target.value)}
                      required
                      placeholder="Re-enter password"
                      toggleLabelPrefix="confirm password"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                {progSetupPass && (
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4].map((lvl) => (
                      <div
                        key={lvl}
                        className={`h-1.5 flex-1 rounded-full ${
                          strength.score >= lvl ? strengthColors[strength.score] : 'bg-slate-200'
                        }`}
                      />
                    ))}
                    <span className="w-16 text-right text-[11px] font-semibold text-slate-600">{strength.label}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <span className="text-slate-700">
                    {progSetupBio ? `Fingerprint enrolled (${progSetupBio.method})` : 'Optional: Enroll Owner Fingerprint'}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await enrollStrictBiometricProfile({
                        entityType: 'director',
                        entityId: `PROG-${progSetupUser.trim().toLowerCase() || 'master'}`,
                        displayName: progSetupName.trim() || 'Programmer',
                        roleLabel: 'Programmer',
                      });
                      setProgSetupBio(res.profile);
                      setNotice(res.message);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                  >
                    <Fingerprint className="h-3.5 w-3.5" />
                    {progSetupBio ? 'Re-Enroll Fingerprint' : 'Enroll Fingerprint'}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={progBusy}
                  data-testid="programmer-setup-submit"
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:bg-slate-300"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {progBusy ? 'Initializing Owner Device...' : 'Create Programmer Account & Bind This Device'}
                </button>
              </form>
            ) : !programmerStatus.isAuthorizedDevice ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 sm:p-5 space-y-3.5" data-testid="programmer-non-owner-locked">
                <div className="flex items-center gap-2 text-base font-bold text-amber-950">
                  <Lock className="h-5 w-5 text-amber-700 shrink-0" />
                  Verify Owner Identity to Unlock Programmer Console
                </div>
                <p className="text-xs leading-relaxed text-amber-900">
                  Verify your owner Google email <strong>{programmerStatus.ownerEmailRequired || PROGRAMMER_OWNER_EMAIL}</strong> and your Programmer Master Password once (common after reinstalling or switching PCs). After verification, you can enter the Programmer Console using your Programmer password on any device.
                </p>

                {error && (
                  <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                    {error}
                  </div>
                )}

                <div className="rounded-lg border border-indigo-200 bg-white p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-indigo-950">Step 1: Verify Owner Google Account</span>
                    {fb.firebaseUser &&
                    fb.emailVerified &&
                    (fb.firebaseUser.email || '').trim().toLowerCase() ===
                      (programmerStatus.ownerEmailRequired || PROGRAMMER_OWNER_EMAIL).trim().toLowerCase() ? (
                      <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                        <Check className="h-3.5 w-3.5" />
                        Verified: {fb.firebaseUser.email}
                      </span>
                    ) : (
                      <span className="font-semibold text-amber-700">Required</span>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid="programmer-verify-google-btn"
                    onClick={async () => {
                      setError('');
                      try {
                        await fb.signInWithGoogle();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-900 hover:bg-indigo-100"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    {fb.firebaseUser?.email
                      ? `Signed in: ${fb.firebaseUser.email} (Switch Google)`
                      : `Verify Google (${programmerStatus.ownerEmailRequired || PROGRAMMER_OWNER_EMAIL})`}
                  </button>
                </div>

                <form onSubmit={handleProgrammerRemoteUnlock} className="space-y-3" data-testid="programmer-remote-unlock-form">
                  <div>
                    <label htmlFor="progRemotePass" className="mb-1 block text-xs font-semibold text-amber-950">
                      Step 2: Programmer Master Password *
                    </label>
                    <SecretPasswordInput
                      id="progRemotePass"
                      value={progLoginPass}
                      onChange={(e) => setProgLoginPass(e.target.value)}
                      required
                      placeholder="Enter your Programmer Master Password"
                      toggleLabelPrefix="Programmer password"
                      className="w-full rounded-lg border border-amber-300 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-amber-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={progAuthorizeDevice}
                      onChange={(e) => setProgAuthorizeDevice(e.target.checked)}
                      className="rounded border-amber-400"
                    />
                    Enable Programmer password sign-in on any device after email verification
                  </label>
                  <button
                    type="submit"
                    disabled={progBusy}
                    data-testid="programmer-remote-unlock-submit"
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:bg-slate-300"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {progBusy ? 'Verifying...' : 'Unlock Programmer Console'}
                  </button>
                </form>

                <div className="font-mono-num text-[11px] text-amber-800">
                  Current Device ID: {deviceId}
                </div>
              </div>
            ) : (
              <form onSubmit={handleProgrammerLoginSubmit} className="space-y-3.5" data-testid="programmer-login-form">
                <div>
                  <div className="text-xs font-semibold text-indigo-700">
                    {programmerStatus.allowAnyDevicePasswordLogin
                      ? 'Email Verified · Programmer Password Enabled on Any Device'
                      : `Authorized Owner Device · ${programmerStatus.ownerDeviceLabel || deviceId.slice(0, 12)}`}
                  </div>
                  <h1 id="auth-heading" className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
                    Programmer Console Sign In
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Access Director creation, access toggles, 5-day OTP requests, global finances, and update releases.
                  </p>
                </div>

                {error && (
                  <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                    {error}
                  </div>
                )}
                {notice && (
                  <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                    {notice}
                  </div>
                )}

                <div>
                  <label htmlFor="progLoginUser" className="mb-1 block text-xs font-semibold text-slate-700">
                    Programmer Username
                  </label>
                  <SmartInput
                    id="progLoginUser"
                    value={progLoginUser}
                    onChange={(e) => setProgLoginUser(e.target.value)}
                    required
                    placeholder="Enter Programmer username"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="progLoginPass" className="mb-1 block text-xs font-semibold text-slate-700">
                    Programmer Master Password
                  </label>
                  <SecretPasswordInput
                    id="progLoginPass"
                    value={progLoginPass}
                    onChange={(e) => setProgLoginPass(e.target.value)}
                    required
                    placeholder="Enter Programmer password"
                    toggleLabelPrefix="Programmer password"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={progBusy}
                  data-testid="programmer-login-submit"
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:bg-slate-300"
                >
                  <Terminal className="h-4 w-4" />
                  {progBusy ? 'Verifying...' : 'Enter Programmer Console'}
                </button>

                {programmerStatus.hasBiometric && programmerStatus.biometricProfile && (
                  <button
                    type="button"
                    disabled={progBusy}
                    onClick={() => void handleProgrammerBiometricLogin()}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
                  >
                    <Fingerprint className="h-4 w-4" />
                    Sign In with Programmer Fingerprint
                  </button>
                )}
              </form>
            )
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <div className="text-xs font-semibold text-blue-700">
                  {academyName && !/^(bright future academy|bfa academy|smartcampus|smartcampus management system)$/i.test(academyName.trim())
                    ? `SmartCampus · ${academyName}`
                    : 'SmartCampus Management System'}
                </div>
                <h1 id="auth-heading" className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
                  {canManageDirector ? 'Portal Sign In' : 'Student, Teacher & Staff Sign In'}
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  {canManageDirector
                    ? 'Sign in with your Director, Teacher, Student, or Staff username and password.'
                    : '1) Select your Director / Institution workspace, 2) Enter Username, Password & Connection Password.'}
                </p>
              </div>

              {workspaces.length > 0 && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Filter by Education Level
                    </span>
                    <span className="text-[11px] font-medium text-blue-700">
                      {loginScope === 'all' ? 'All Levels' : INSTITUTION_LEVEL_META[loginScope].shortLabel}
                    </span>
                  </div>
                  <div
                    className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
                    role="radiogroup"
                    aria-label="Director Login Education Level"
                  >
                    {(['all', 'school', 'college', 'university'] as InstitutionLevel[]).map((lvl) => {
                      const selected = loginScope === lvl;
                      const meta = INSTITUTION_LEVEL_META[lvl];
                      const count =
                        lvl === 'all'
                          ? workspaces.length
                          : workspaces.filter((w) => (w.institutionLevel || 'all') === lvl).length;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`login-scope-${lvl}`}
                          onClick={() => {
                            setLoginScope(lvl);
                            setError('');
                          }}
                          className={`rounded-lg border px-2.5 py-2 text-left transition-all ${
                            selected
                              ? 'border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600/30'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-bold leading-tight truncate">
                              {lvl === 'all' ? 'All Levels' : meta.label.replace(' Director', '')}
                            </span>
                            <span className="text-[10px] font-mono-num font-semibold text-slate-500">
                              {count}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] leading-tight text-slate-500 truncate">
                            {lvl === 'all'
                              ? 'Pre-K to PhD'
                              : lvl === 'school'
                              ? 'Up to Class 12'
                              : lvl === 'college'
                              ? 'Inter · Assoc · BS'
                              : 'BS · MS · PhD'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {workspaces.length > 0 && onSelectWorkspace && (() => {
                const filteredWorkspaces = filteredLevelWorkspaces;
                const selectedWsId =
                  filteredWorkspaces.some((w) => w.id === activeWorkspaceId)
                    ? activeWorkspaceId || ''
                    : filteredWorkspaces[0]?.id || '';

                return (
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="workspaceSelect" className="block text-xs font-semibold text-slate-700">
                      {canManageDirector ? 'Institution / Campus Workspace' : 'Select Director / Institution Workspace'} ({filteredWorkspaces.length}/{workspaces.length})
                    </label>
                    <span className="text-[11px] font-medium text-slate-500">
                      Shows Allowed &amp; Blocked campuses
                    </span>
                  </div>

                  {/* Inline search directly in front of the workspace selector */}
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="relative flex w-28 sm:w-32 shrink-0 items-center">
                      <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        id="workspaceInlineSearch"
                        type="search"
                        value={workspaceQuery}
                        onChange={(e) => {
                          setWorkspaceQuery(e.target.value);
                          setError('');
                        }}
                        placeholder="Search..."
                        aria-label="Search director or campus"
                        data-testid="workspace-inline-search"
                        className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>

                    <SmartSelect
                      id="workspaceSelect"
                      value={selectedWsId}
                      disabled={filteredWorkspaces.length === 0}
                      allowSearch={false}
                      allowCustom={false}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        if (nextId) onSelectWorkspace(nextId);
                        setError('');
                      }}
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50 disabled:text-slate-500"
                    >
                      {filteredWorkspaces.length === 0 ? (
                        <option value="">No director accounts</option>
                      ) : (
                        filteredWorkspaces.map((ws) => {
                          const statusLabel = ws.disabled
                            ? 'Blocked'
                            : ws.locked
                            ? 'Locked'
                            : 'Allowed';
                          return (
                            <option key={ws.id} value={ws.id}>
                              [{statusLabel}] {ws.academyName} — Director: {ws.directorName} ({ws.studentCount} students)
                            </option>
                          );
                        })
                      )}
                    </SmartSelect>
                  </div>
                </div>
                );
              })()}

              {workspaces.length === 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  No Director account created yet. Open the <strong>Programmer</strong> tab above on the owner device to create a Director account, or click <strong>Restore Backup</strong> below.
                </div>
              )}

              {hasCampusAreaLock && !canManageDirector && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-[11px] font-medium text-emerald-900">
                  <strong>Campus Area Geofence Active ({campusAreaRadiusMeters}m):</strong> Allow Location/GPS when signing in so the browser verifies you are inside the campus boundary ($0 free offline/local check).
                </div>
              )}

              {remainingLockSec > 0 && (
                <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900 font-mono-num">
                  Too many failed attempts. Login locked for {remainingLockSec}s.
                </div>
              )}

              {error && remainingLockSec === 0 && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {error}
                </div>
              )}

              {notice && (
                <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                  {notice}
                </div>
              )}

              <div>
                <label htmlFor="loginUser" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Username
                </label>
                <SmartInput
                  id="loginUser"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  required
                  autoFocus
                  disabled={remainingLockSec > 0}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
                />
              </div>

              <div>
                <label htmlFor="loginPass" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="loginPass"
                    type={showPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                    disabled={remainingLockSec > 0}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {connectionPasswordRequired && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor="loginConnectionPass" className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                      <Wifi className="h-3.5 w-3.5 text-indigo-600" />
                      Offline Connection Password (from Director)
                    </label>
                    <span className="text-[10px] font-semibold text-indigo-700">
                      Role-Scoped LAN Access
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      id="loginConnectionPass"
                      type={showConnPw ? 'text' : 'password'}
                      value={connectionPassword}
                      onChange={(e) => setConnectionPassword(e.target.value)}
                      placeholder="e.g. TCH-XXX-XXX or STU-XXX-XXX (Teachers/Students/Staff)"
                      disabled={remainingLockSec > 0}
                      className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 pr-10 text-xs font-mono-num text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConnPw((v) => !v)}
                      aria-label={showConnPw ? 'Hide connection password' : 'Show connection password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-500 hover:bg-slate-100"
                    >
                      {showConnPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-indigo-900/80">
                    All Teachers share one Teacher Connection Password; all Students share one Student Connection Password. Director Master login on Host PC does not require it.
                  </p>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Keep me signed in on this browser
              </label>

              <button
                type="submit"
                disabled={remainingLockSec > 0 || submittingLogin}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/20 transition-all hover:from-blue-700 hover:to-indigo-700 disabled:bg-slate-300"
              >
                <Lock className="h-4 w-4" />
                {submittingLogin ? 'Signing In...' : 'Sign In'}
              </button>

              {biometricUsers.length > 0 && onBiometricLogin && (
                <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/80 to-blue-50/80 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-indigo-950">
                      <Fingerprint className="h-4 w-4 text-indigo-600" />
                      Biometric Quick Sign-In
                    </div>
                    <span className="font-mono-num text-[11px] font-semibold text-indigo-700">
                      {biometricUsers.length} enrolled
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <SmartSelect
                      aria-label="Select enrolled biometric account"
                      value={selectedBioUserId || biometricUsers[0]?.userId || ''}
                      onChange={(e) => setSelectedBioUserId(e.target.value)}
                      className="flex-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800"
                    >
                      {biometricUsers.map((bu) => (
                        <option key={bu.profileId} value={bu.userId}>
                          {bu.displayName} ({bu.roleLabel})
                        </option>
                      ))}
                    </SmartSelect>
                    <button
                      type="button"
                      disabled={remainingLockSec > 0 || bioScanning}
                      onClick={async () => {
                        const chosen =
                          biometricUsers.find((u) => u.userId === (selectedBioUserId || biometricUsers[0]?.userId)) ||
                          biometricUsers[0];
                        if (!chosen) return;
                        setBioScanning(true);
                        setError('');
                        try {
                          const scan = await verifyStrictBiometricScan(chosen.profile, {
                            entityType: chosen.profile.entityType,
                            entityId: chosen.profile.entityId,
                          });
                          if (!scan.ok || !scan.proof) {
                            setError(scan.error || 'Fingerprint verification failed.');
                            return;
                          }
                          const err = await onBiometricLogin(chosen.userId, scan.proof, loginScope, connectionPassword);
                          setError(err || '');
                        } finally {
                          setBioScanning(false);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-300 whitespace-nowrap shrink-0"
                    >
                      <Fingerprint className={`h-4 w-4 ${bioScanning ? 'animate-spin' : ''}`} />
                      {bioScanning ? 'Verifying...' : 'Scan & Sign In'}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowHelp((v) => !v)}
                  data-testid="forgot-password-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-100"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {showHelp ? 'Hide Help / Password Reset' : 'Forgot Password? Help & Recovery'}
                </button>
                {canManageDirector && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                    <Upload className="h-3.5 w-3.5" />
                    Restore Backup
                    <input type="file" accept=".json,.xlsx,.xls,.csv,.html" hidden onChange={onRestoreBackupFile} />
                  </label>
                )}
                <PWAInstallButton compact />
              </div>

              <div className="border-t border-slate-100 pt-3 space-y-2">
                <div className="text-[11px] text-slate-500">
                  Protected by salted key stretching, biometric device locks &amp; Programmer oversight · $0 free lifetime across desktop apps &amp; browsers.
                </div>

                {showHelp && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-3 text-slate-700">
                    {canManageDirector && hasStarterDirectorPassword ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-blue-950">
                        <div>
                          <div className="font-semibold">Starter Preview Director Credentials</div>
                          <div className="font-mono-num text-[11px]">
                            Username: <strong>director</strong> · Password: <strong>director123</strong>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setUsername('director');
                            setPassword('director123');
                            setError('');
                          }}
                          className="rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                        >
                          Fill Starter Login
                        </button>
                      </div>
                    ) : canManageDirector ? (
                      <p className="text-[11px] leading-relaxed text-slate-600">
                        Your custom Director Master Password is stored strictly as a one-way salted SHA-256 hash—reset it below using your registered phone, offline recovery key, or fresh reset.
                      </p>
                    ) : null}

                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
                      <strong className="text-slate-800">Teacher, Operator, Student, Staff or Guard?</strong>{' '}
                      Teachers, students, and staff cannot change their own passwords. Only your Academy Director can change or issue passwords inside <strong>Users &amp; Access</strong>.
                    </div>

                    {/* Director-Only 5-Day Single-Use Programmer OTP Lock Request */}
                    {directorRegistered && onRequestDirectorResetTicket && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-2" data-testid="director-5day-otp-request">
                        <div className="font-bold text-amber-950">
                          Director Password Change (Programmer 5-Day Single-Use OTP Lock)
                        </div>
                        <p className="text-[11px] leading-relaxed text-amber-900">
                          Clicking this button immediately <strong>locks this Director account</strong> and sends a single-use OTP notification to the Programmer&apos;s device. Once the Programmer enters that OTP and generates a new password, the OTP expires immediately. If unused after <strong>5 days</strong>, it auto-expires and you can sign in again with your previous password.
                        </p>
                        {ticketErr && (
                          <div className="rounded border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                            {ticketErr}
                          </div>
                        )}
                        {ticketMsg && (
                          <div className="rounded border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800">
                            {ticketMsg}
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={ticketBusy}
                          data-testid="request-5day-otp-lock-btn"
                          onClick={async () => {
                            setTicketErr('');
                            setTicketMsg('');
                            setTicketBusy(true);
                            try {
                              const res = await onRequestDirectorResetTicket(activeWorkspaceId);
                              if (!res.ok) {
                                setTicketErr(res.error || 'Could not submit OTP request.');
                                return;
                              }
                              setTicketMsg(res.message || 'Account locked and OTP sent to Programmer device.');
                            } finally {
                              setTicketBusy(false);
                            }
                          }}
                          className="rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800 disabled:bg-slate-300"
                        >
                          {ticketBusy ? 'Locking Account & Notifying Programmer...' : 'Request Director Password Change (Lock & Send OTP)'}
                        </button>
                      </div>
                    )}

                    {/* Universal Director Phone OTP Password Reset ($0 Free Lifetime · All Apps & Browsers) */}
                    {directorRegistered && (
                      <div className="border-t border-slate-200 pt-2.5 space-y-2.5" data-testid="director-otp-recovery">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-[11px] font-bold text-slate-900">
                            Direct Director Phone OTP / Authenticator Reset
                          </div>
                          <span className="font-mono-num text-[10px] font-bold text-emerald-800">
                            $0 Free Lifetime
                          </span>
                        </div>

                        {hasDirectorPhone || serverOtpStatus.hasDirectorPhone ? (
                          <div className="space-y-2">
                            <p className="text-[11px] text-slate-600">
                              Enter your registered Director number
                              {serverOtpStatus.maskedPhone ? (
                                <>
                                  {' '}
                                  (<span className="font-mono-num font-semibold">{serverOtpStatus.maskedPhone}</span>)
                                </>
                              ) : null}
                              . An OTP is sent via your free phone alert channel (
                              <strong>ntfy Push / Telegram / Host Console</strong>) or verified via your{' '}
                              <strong>Authenticator App</strong>.
                            </p>

                            {recError && (
                              <div className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                                {recError}
                              </div>
                            )}
                            {recInfo && (
                              <div className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-900">
                                {recInfo}
                              </div>
                            )}

                            <div className="flex flex-col gap-2 sm:flex-row">
                              <SmartInput
                                type="tel"
                                value={recPhone}
                                onChange={(e) => setRecPhone(e.target.value)}
                                placeholder="Registered Director Phone (e.g. 03001234567)"
                                aria-label="Registered Director Phone"
                                className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                              />
                              <button
                                type="button"
                                disabled={
                                  otpSending || (otpCooldownUntil > nowMs)
                                }
                                onClick={async () => {
                                  setRecError('');
                                  setRecInfo('');
                                  if (!recPhone.trim()) {
                                    setRecError('Enter the registered Director mobile number first.');
                                    return;
                                  }
                                  if (!onRequestDirectorOtp) {
                                    setRecError('Server OTP endpoint is unavailable offline. Use Offline Recovery Key.');
                                    return;
                                  }
                                  setOtpSending(true);
                                  try {
                                    const res = await onRequestDirectorOtp(recPhone);
                                    if (!res.ok || !res.challengeId) {
                                      setRecError(res.error || 'Could not send OTP.');
                                      return;
                                    }
                                    setOtpChallengeId(res.challengeId);
                                    setOtpChannelsSent(res.channelsSent || []);
                                    setOtpExpiresAt(Date.now() + (res.expiresInSec || 300) * 1000);
                                    setOtpCooldownUntil(Date.now() + 15_000);
                                    const pushedPhone =
                                      (res.channelsSent || []).includes('ntfy') ||
                                      (res.channelsSent || []).includes('telegram');
                                    setRecInfo(
                                      pushedPhone
                                        ? `OTP sent directly to ${res.maskedPhone || 'Director phone'} (${(res.channelsSent || [])
                                            .filter((c) => c === 'ntfy' || c === 'telegram')
                                            .join(' + ')}). Valid for 5 minutes.`
                                        : `OTP generated for ${res.maskedPhone || 'Director number'} and sent to Host Console${
                                            res.totpEnabled ? ' (or enter your Authenticator App code)' : ''
                                          }. Tip: Link free ntfy Push or Telegram in Users & Access for instant phone notifications.`
                                    );
                                  } finally {
                                    setOtpSending(false);
                                  }
                                }}
                                data-testid="send-director-otp-btn"
                                className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300 whitespace-nowrap"
                              >
                                {otpSending
                                  ? 'Sending OTP...'
                                  : otpCooldownUntil > nowMs
                                  ? `Resend in ${Math.ceil((otpCooldownUntil - nowMs) / 1000)}s`
                                  : otpChallengeId
                                  ? 'Resend OTP'
                                  : 'Send OTP to Director Number'}
                              </button>
                            </div>

                            {serverOtpStatus.totpEnabled && !otpChallengeId && (
                              <button
                                type="button"
                                onClick={() => setUseDirectTotp((v) => !v)}
                                className="text-[11px] font-semibold text-indigo-700 hover:underline"
                              >
                                {useDirectTotp
                                  ? 'Hide Authenticator form'
                                  : 'Use 6-digit Authenticator App code directly (works offline)'}
                              </button>
                            )}

                            {(otpChallengeId || useDirectTotp) && (
                              <div className="rounded-lg border border-blue-200 bg-white p-2.5 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                  <span className="font-semibold text-slate-800">
                                    Step 2: Enter 6-Digit OTP &amp; New Password
                                  </span>
                                  {otpExpiresAt > nowMs && (
                                    <span className="font-mono-num font-semibold text-blue-700">
                                      Expires in{' '}
                                      {Math.floor((otpExpiresAt - nowMs) / 60000)}:
                                      {String(Math.floor(((otpExpiresAt - nowMs) % 60000) / 1000)).padStart(2, '0')}
                                    </span>
                                  )}
                                  {otpChannelsSent.length > 0 && (
                                    <span className="text-[10px] text-slate-500">
                                      Channels: {otpChannelsSent.join(', ')}
                                    </span>
                                  )}
                                </div>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={6}
                                    value={recOtp}
                                    onChange={(e) => setRecOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                    placeholder="6-Digit OTP"
                                    aria-label="Director OTP Code"
                                    data-testid="director-otp-input"
                                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num tracking-widest"
                                  />
                                  <SecretPasswordInput
                                    value={recNewPass}
                                    onChange={(e) => setRecNewPass(e.target.value)}
                                    placeholder="New Password (8+ chars)"
                                    aria-label="New Master Password"
                                    toggleLabelPrefix="new password"
                                    data-testid="director-otp-newpass"
                                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                  />
                                  <SecretPasswordInput
                                    value={recConfirmPass}
                                    onChange={(e) => setRecConfirmPass(e.target.value)}
                                    placeholder="Confirm New Password"
                                    aria-label="Confirm New Master Password"
                                    toggleLabelPrefix="confirm password"
                                    data-testid="director-otp-confirmpass"
                                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                  />
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    disabled={otpVerifying}
                                    onClick={async () => {
                                      setRecError('');
                                      if (!recOtp || recOtp.length !== 6) {
                                        setRecError('Enter the 6-digit OTP code.');
                                        return;
                                      }
                                      if (recNewPass !== recConfirmPass) {
                                        setRecError('New password and confirmation do not match.');
                                        return;
                                      }
                                      if (!onVerifyOtpAndResetDirector) {
                                        const fallback = onRecoverDirector(recPhone, recNewPass);
                                        if (fallback.error) setRecError(fallback.error);
                                        return;
                                      }
                                      setOtpVerifying(true);
                                      try {
                                        const res = await onVerifyOtpAndResetDirector({
                                          phone: recPhone,
                                          challengeId: otpChallengeId || undefined,
                                          otp: recOtp,
                                          newPassword: recNewPass,
                                        });
                                        if (res.error) {
                                          setRecError(res.error);
                                          return;
                                        }
                                        setRecError('');
                                        setRecInfo('');
                                        setError('');
                                        if (res.username) setUsername(res.username);
                                        setPassword('');
                                        setRecPhone('');
                                        setRecOtp('');
                                        setRecNewPass('');
                                        setRecConfirmPass('');
                                        setOtpChallengeId('');
                                        setOtpExpiresAt(0);
                                        setUseDirectTotp(false);
                                        setShowHelp(false);
                                        setNotice(
                                          `Director password updated after OTP verification for "${res.username}". Sign in with your new password.`
                                        );
                                      } finally {
                                        setOtpVerifying(false);
                                      }
                                    }}
                                    data-testid="verify-director-otp-btn"
                                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300"
                                  >
                                    {otpVerifying ? 'Verifying OTP...' : 'Verify OTP & Change Password'}
                                  </button>
                                  <span className="text-[10px] text-slate-500">
                                    Single-use · 5 tries max
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-500">
                            No phone number was saved on this Director account yet. Sign in to <strong>Users &amp; Access</strong> to register your Director Phone &amp; free lifetime OTP alerts, or use a Recovery Key / Cloud Email reset.
                          </p>
                        )}
                      </div>
                    )}

                    {canManageDirector && (
                      <>

                        {hasRecoveryKey && onRecoverByKey && (
                          <div className="border-t border-slate-200 pt-2.5 space-y-2">
                            <div className="text-[11px] font-semibold text-slate-800">
                              Reset Director Password via Recovery Key
                            </div>
                            {recKeyError && (
                              <div className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                                {recKeyError}
                              </div>
                            )}
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <SmartInput
                                type="text"
                                value={recKey}
                                onChange={(e) => setRecKey(e.target.value)}
                                placeholder="BFA-XXXX-XXXX-XXXX"
                                aria-label="Director Recovery Key"
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                              />
                              <SecretPasswordInput
                                value={recKeyNewPass}
                                onChange={(e) => setRecKeyNewPass(e.target.value)}
                                placeholder="New Master Password (8+ chars)"
                                aria-label="New Master Password via Recovery Key"
                                toggleLabelPrefix="new password"
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const res = onRecoverByKey(recKey, recKeyNewPass);
                                if (res.error) {
                                  setRecKeyError(res.error);
                                  return;
                                }
                                setRecKeyError('');
                                setError('');
                                if (res.username) setUsername(res.username);
                                setPassword('');
                                setRecKey('');
                                setRecKeyNewPass('');
                                setShowHelp(false);
                                setNotice(`Director password updated via recovery key for "${res.username}". Sign in with your new password.`);
                              }}
                              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                            >
                              Reset Password with Recovery Key
                            </button>
                          </div>
                        )}

                        <div className="border-t border-slate-200 pt-2.5 space-y-2">
                          <div className="text-[11px] font-semibold text-slate-800">
                            Want to erase local data &amp; create a brand-new Director account?
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <SmartInput
                              type="text"
                              value={resetConfirmText}
                              onChange={(e) => setResetConfirmText(e.target.value)}
                              placeholder='Type "RESET" to start fresh'
                              aria-label='Type RESET to reset local setup'
                              className="w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-mono-num"
                            />
                            <button
                              type="button"
                              disabled={resetConfirmText.trim().toUpperCase() !== 'RESET'}
                              onClick={() => {
                                setResetConfirmText('');
                                setShowHelp(false);
                                onResetDirectorSetup();
                              }}
                              className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-red-700 disabled:bg-slate-300"
                            >
                              Reset &amp; Setup Director
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </form>
          )}

          {/* Central Cloud Database Access (Firebase · $0 Free Spark Tier) — placed at the end for clean instant sign-in */}
          {(authTab === 'signin' || Boolean(fb.firebaseUser)) && (() => {
            const cloudHint = getCloudLoginStepHint({
              hasUser: Boolean(fb.firebaseUser),
              emailVerified: fb.emailVerified,
              hasMember: Boolean(fb.cloudMember),
              isBootstrapAdmin: fb.isBootstrapAdminEmail,
              pendingInvitesCount: fb.pendingInvites.length,
              bootstrapEmail: BOOTSTRAP_ADMIN_EMAIL,
            });
            return (
          <div
            data-testid="cloud-auth-panel"
            className="mt-4 rounded-xl border border-indigo-200/90 bg-gradient-to-br from-indigo-50/75 via-white to-blue-50/75 p-3.5 text-xs space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <Cloud className="h-4 w-4 text-indigo-600 shrink-0" />
                <span>Central Cloud Multi-User Login</span>
                <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                  {cloudHint.stepBadge}
                </span>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  fb.connectionState === 'connected'
                    ? 'bg-emerald-100 text-emerald-800'
                    : fb.connectionState === 'offline'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {fb.connectionState === 'offline' ? (
                  <CloudOff className="h-3 w-3" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                {fb.connectionState === 'connected'
                  ? 'Firebase Cloud Ready · $0 Free'
                  : fb.connectionState === 'offline'
                  ? 'Offline Cache Mode'
                  : fb.connectionState === 'checking'
                  ? 'Checking Cloud...'
                  : 'Cloud Auth Mode'}
              </span>
            </div>

            {(() => {
              const localhostSwitchUrl =
                typeof window !== 'undefined' ? buildLocalhostOriginUrl(window.location.href) : null;
              const loopbackIpSwitchUrl =
                typeof window !== 'undefined' ? buildLoopbackIpOriginUrl(window.location.href) : null;
              const currentHostname =
                typeof window !== 'undefined' ? window.location.hostname || window.location.origin : '';
              const showDomainHelp =
                cloudError.toLowerCase().includes('authorized domains') ||
                cloudError.toLowerCase().includes('unauthorized-domain');
              const altLoopbackUrl = loopbackIpSwitchUrl || localhostSwitchUrl;
              const altLoopbackLabel = loopbackIpSwitchUrl ? 'Switch to 127.0.0.1' : 'Switch to localhost';
              return (
                <>
                  {cloudError && (
                    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-700 space-y-2">
                      <div>{cloudError}</div>
                      {showDomainHelp && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 font-normal">
                          {altLoopbackUrl && (
                            <button
                              type="button"
                              data-testid="switch-loopback-domain-btn"
                              onClick={() => window.location.replace(altLoopbackUrl)}
                              className="rounded border border-red-300 bg-white px-2.5 py-1 text-[11px] font-bold text-red-800 hover:bg-red-100"
                            >
                              {altLoopbackLabel}
                            </button>
                          )}
                          {currentHostname && (
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(currentHostname);
                                setCloudInfo(`Copied "${currentHostname}" — add it in Firebase Console Authorized domains.`);
                              }}
                              className="rounded border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100"
                            >
                              Copy Domain ({currentHostname})
                            </button>
                          )}
                          <a
                            href={FIREBASE_CONSOLE_AUTH_SETTINGS_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded bg-red-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-800"
                          >
                            Open Firebase Authorized Domains
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
            {cloudInfo && (
              <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-800">
                {cloudInfo}
              </div>
            )}

            {!fb.firebaseUser ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={cloudBusy}
                    data-testid="cloud-google-signin-btn"
                    onClick={async () => {
                      setCloudError('');
                      setCloudInfo('');
                      setCloudBusy(true);
                      try {
                        await fb.signInWithGoogle();
                      } catch (err) {
                        setCloudError(err instanceof Error ? err.message : 'Google Sign-In failed.');
                      } finally {
                        setCloudBusy(false);
                      }
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 shadow-xs transition-colors hover:bg-indigo-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Cloud className="h-3.5 w-3.5 text-indigo-600" />
                    {cloudBusy ? 'Connecting...' : 'Sign In with Google (Cloud)'}
                  </button>
                  <button
                    type="button"
                    data-testid="cloud-email-toggle-btn"
                    onClick={() => {
                      setShowCloudEmailForm((v) => !v);
                      setCloudError('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    {showCloudEmailForm ? 'Hide Email Login' : 'Staff Email Login'}
                  </button>
                </div>

                {showCloudEmailForm && (
                  <div className="rounded-lg border border-indigo-100 bg-white p-2.5 space-y-2">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="email"
                        value={cloudEmail}
                        onChange={(e) => setCloudEmail(e.target.value)}
                        placeholder="Staff Email (e.g. teacher@school.org)"
                        aria-label="Cloud staff email"
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-600 focus:outline-none"
                      />
                      <SecretPasswordInput
                        value={cloudPassword}
                        onChange={(e) => setCloudPassword(e.target.value)}
                        placeholder="Cloud Password"
                        aria-label="Cloud staff password"
                        toggleLabelPrefix="cloud password"
                        autoComplete="current-password"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-600 focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={async () => {
                          if (!cloudEmail.trim() || !cloudPassword) {
                            setCloudError('Enter both cloud email and password.');
                            return;
                          }
                          setCloudError('');
                          setCloudInfo('');
                          setCloudBusy(true);
                          try {
                            await fb.signInWithEmail(cloudEmail, cloudPassword);
                          } catch (err) {
                            setCloudError(err instanceof Error ? err.message : 'Cloud Email Sign-In failed.');
                          } finally {
                            setCloudBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <Lock className="h-3 w-3" /> Sign In to Cloud
                      </button>
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={async () => {
                          if (!cloudEmail.trim()) {
                            setCloudError('Enter your email address first to send a reset link.');
                            return;
                          }
                          setCloudError('');
                          setCloudInfo('');
                          setCloudBusy(true);
                          try {
                            await fb.sendPasswordReset(cloudEmail);
                            setCloudInfo(`Password reset link sent to ${cloudEmail.trim()}.`);
                          } catch (err) {
                            setCloudError(err instanceof Error ? err.message : 'Failed to send password reset email.');
                          } finally {
                            setCloudBusy(false);
                          }
                        }}
                        className="text-[11px] font-semibold text-indigo-700 hover:underline"
                      >
                        Forgot Cloud Password?
                      </button>
                    </div>
                  </div>
                )}

                <div
                  data-testid="cloud-step-guide"
                  className="rounded-lg border border-indigo-100 bg-white/90 px-2.5 py-2 text-[11px] leading-snug text-slate-700 space-y-1"
                >
                  <div>
                    <strong className="text-indigo-900">How to Log In to Cloud:</strong> {cloudHint.summary}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    $0 Free Spark Tier (50k reads / 20k writes daily limit; free allowances are not guaranteed permanently).
                  </div>
                </div>
              </div>
            ) : !fb.emailVerified ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-amber-950">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                  Email Verification Required ({fb.firebaseUser.email})
                </div>
                <p className="text-[11px] text-amber-900">
                  Security rules block cloud data access until your email address is verified. Check your inbox, click the verification link, then click Refresh Status.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={async () => {
                      setCloudBusy(true);
                      setCloudError('');
                      try {
                        await fb.resendVerificationEmail();
                        setCloudInfo(`Verification email sent to ${fb.firebaseUser?.email}.`);
                      } catch (err) {
                        setCloudError(err instanceof Error ? err.message : 'Failed sending email.');
                      } finally {
                        setCloudBusy(false);
                      }
                    }}
                    className="rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                  >
                    Resend Verification Email
                  </button>
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={async () => {
                      setCloudBusy(true);
                      setCloudError('');
                      try {
                        const verified = await fb.refreshEmailVerification();
                        if (!verified) setCloudError('Still pending verification — open the link in your inbox first.');
                      } catch (err) {
                        setCloudError(err instanceof Error ? err.message : 'Verification check failed.');
                      } finally {
                        setCloudBusy(false);
                      }
                    }}
                    className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    I Have Verified — Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() => void fb.signOutCloud()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <LogOut className="h-3 w-3" /> Sign Out
                  </button>
                </div>
              </div>
            ) : fb.stateLoading ? (
              <div className="py-2 text-[11px] font-semibold text-indigo-700">
                Checking cloud school membership &amp; invitations...
              </div>
            ) : fb.pendingInvites.length > 0 && !fb.cloudMember ? (
              <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 space-y-2 text-emerald-950">
                <div className="font-bold">Campus Invitation Ready to Claim</div>
                {fb.pendingInvites.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        {inv.name} · {ROLE_LABELS[inv.role]}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        School ID: {inv.schoolId} · {inv.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={async () => {
                        setCloudBusy(true);
                        setCloudError('');
                        try {
                          await fb.claimInvite(inv);
                        } catch (err) {
                          setCloudError(err instanceof Error ? err.message : 'Failed claiming invite.');
                        } finally {
                          setCloudBusy(false);
                        }
                      }}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                    >
                      Join Cloud Campus
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => void fb.signOutCloud()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                >
                  <LogOut className="h-3 w-3" /> Sign Out
                </button>
              </div>
            ) : !fb.cloudMember ? (
              fb.isBootstrapAdminEmail ? (
                <div className="rounded-lg border border-indigo-200 bg-white p-3 space-y-2.5">
                  <div className="font-bold text-indigo-950">
                    Initialize Central Cloud School ({fb.firebaseUser.email})
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={bootAcademyName}
                      onChange={(e) => setBootAcademyName(e.target.value)}
                      placeholder="School / Academy Name"
                      aria-label="Cloud School Name"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={bootAdminName}
                      onChange={(e) => setBootAdminName(e.target.value)}
                      placeholder="Admin Display Name"
                      aria-label="Cloud Admin Name"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <select
                      value={bootLevel}
                      onChange={(e) => setBootLevel(e.target.value as InstitutionLevel)}
                      aria-label="Cloud Education Level"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {(['all', 'school', 'college', 'university'] as InstitutionLevel[]).map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {INSTITUTION_LEVEL_META[lvl].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={async () => {
                        setCloudBusy(true);
                        setCloudError('');
                        try {
                          await fb.bootstrapSchool({
                            academyName: bootAcademyName,
                            adminName: bootAdminName || fb.firebaseUser?.displayName || 'System Admin',
                            institutionLevel: bootLevel,
                          });
                        } catch (err) {
                          setCloudError(err instanceof Error ? err.message : 'Failed initializing cloud school.');
                        } finally {
                          setCloudBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {cloudBusy ? 'Provisioning...' : 'Create Central Cloud School & Enter'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void fb.signOutCloud()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700"
                    >
                      <LogOut className="h-3 w-3" /> Sign Out
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-slate-700">
                  <div className="font-semibold text-slate-900">
                    No Active Cloud Membership for {fb.firebaseUser.email}
                  </div>
                  <p className="text-[11px]">
                    Public self-registration is disabled for security. Ask your School Admin to add an invitation for your exact email inside <strong>Users &amp; Access</strong>, then click Refresh.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void fb.refreshCloudState()}
                      className="rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white"
                    >
                      Refresh Check
                    </button>
                    <button
                      type="button"
                      onClick={() => void fb.signOutCloud()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                    >
                      <LogOut className="h-3 w-3" /> Sign Out
                    </button>
                  </div>
                </div>
              )
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-950">
                <span>
                  Connected as <strong>{fb.cloudMember.name}</strong> ({ROLE_LABELS[fb.cloudMember.role]}) — loading central database...
                </span>
                <button
                  type="button"
                  onClick={() => void fb.signOutCloud()}
                  className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-900"
                >
                  <LogOut className="h-3 w-3" /> Sign Out
                </button>
              </div>
            )}
          </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
