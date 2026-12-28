import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  Search,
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
import { INSTITUTION_LEVEL_META } from '../utils/academyLogic';
import { useFirebase } from '../context/FirebaseContext';
import {
  DEFAULT_DIRECTOR_FILTER_MODE,
  type DirectorAccountMode,
  filterWorkspacesByAccountMode,
  formatDirectorDirectorySummary,
  resolveLoginPlatformMode,
} from '../utils/directorSync';
import { filterWorkspacesByLevelAndQuery } from '../utils/multiChatUpdates';
import { DirectorPickerModal } from './DirectorPickerModal';
import { SmartInput, SmartSelect } from './SmartFields';
import { SecretPasswordInput } from './SecretPasswordInput';
import { PWAInstallButton } from './PWAInstallButton';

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
  onRefreshDirectory?: () => Promise<{ ok: boolean; count: number; error?: string }>;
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
  connectionPasswordRequired = false,
  hasCampusAreaLock = false,
  campusAreaRadiusMeters = 250,
  workspaces = [],
  activeWorkspaceId,
  onSelectWorkspace,
  onRefreshDirectory,
  biometricUsers = [],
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
  // Desktop software = Director login ONLY; APK / mobile app = Student, Teacher & Staff ONLY
  const platformMode = useMemo(
    () =>
      resolveLoginPlatformMode({
        isDesktopApp,
        search: typeof window !== 'undefined' ? window.location.search : '',
      }),
    [isDesktopApp]
  );
  const isDesktopDirectorMode = platformMode === 'desktop-director';

  const [selectedBioUserId, setSelectedBioUserId] = useState(() => biometricUsers[0]?.userId || '');
  const [bioScanning, setBioScanning] = useState(false);

  // Sign-in state
  const [workspaceQuery, setWorkspaceQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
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

  // Refresh + pull-to-refresh state
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFeedback, setRefreshFeedback] = useState('');
  const [pullDistance, setPullDistance] = useState(0);
  const pullStartYRef = useRef<number | null>(null);
  const lastWheelRefreshRef = useRef<number>(0);

  // Director password reset ticket state (Desktop only)
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketMsg, setTicketMsg] = useState('');
  const [ticketErr, setTicketErr] = useState('');

  // Director phone OTP recovery state (Desktop only)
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
  const [serverOtpStatus, setServerOtpStatus] = useState({
    hasDirectorPhone,
    maskedPhone: '',
    ntfyEnabled: false,
    telegramEnabled: false,
    totpEnabled: false,
  });

  // Offline recovery key state (Desktop only)
  const [recKey, setRecKey] = useState('');
  const [recKeyNewPass, setRecKeyNewPass] = useState('');
  const [recKeyError, setRecKeyError] = useState('');

  // APK defaults to ONLINE directors; filter switches between Online, Offline, and All (Both)
  const [accountModeFilter, setAccountModeFilter] = useState<DirectorAccountMode>(
    DEFAULT_DIRECTOR_FILTER_MODE
  );
  const [loginScope, setLoginScope] = useState<InstitutionLevel>('all');
  const [loginRole, setLoginRole] = useState<'student' | 'teacher' | 'staff'>('student');
  const [submittingLogin, setSubmittingLogin] = useState(false);

  // Desktop Cloud Director Email / Google state
  const fb = useFirebase();
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState('');
  const [cloudInfo, setCloudInfo] = useState('');
  const [bootAcademyName, setBootAcademyName] = useState(() => academyName || 'SmartCampus');
  const [bootAdminName, setBootAdminName] = useState('Director');
  const [bootLevel, setBootLevel] = useState<InstitutionLevel>('all');

  const [refreshErrorState, setRefreshErrorState] = useState(false);

  const triggerRefresh = useCallback(async () => {
    if (!onRefreshDirectory || refreshing) return;
    setRefreshing(true);
    setRefreshFeedback('');
    setRefreshErrorState(false);
    try {
      const res = await onRefreshDirectory();
      if (res.ok) {
        setRefreshFeedback(
          res.count > 0
            ? `Updated · ${res.count} online director${res.count === 1 ? '' : 's'}`
            : 'Updated · 0 online directors yet'
        );
        window.setTimeout(() => setRefreshFeedback(''), 3500);
      } else {
        setRefreshErrorState(true);
        setRefreshFeedback(res.error || 'Could not refresh right now.');
      }
    } catch {
      setRefreshErrorState(true);
      setRefreshFeedback('Refresh failed. Check internet connection.');
    } finally {
      setRefreshing(false);
      setPullDistance(0);
    }
  }, [onRefreshDirectory, refreshing]);

  // Touch pull-to-refresh & top-of-page scroll refresh
  useEffect(() => {
    if (!onRefreshDirectory) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (pickerOpen) return;
      if (window.scrollY <= 2 && e.touches.length === 1) {
        pullStartYRef.current = e.touches[0].clientY;
      } else {
        pullStartYRef.current = null;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (pullStartYRef.current === null || refreshing || pickerOpen) return;
      const dy = e.touches[0].clientY - pullStartYRef.current;
      if (dy > 0 && window.scrollY <= 2) {
        setPullDistance(Math.min(88, dy * 0.55));
      } else {
        setPullDistance(0);
      }
    };

    const handleTouchEnd = () => {
      if (pullStartYRef.current === null) return;
      const shouldRefresh = pullDistance >= 48 && window.scrollY <= 2;
      pullStartYRef.current = null;
      if (shouldRefresh) {
        void triggerRefresh();
      } else {
        setPullDistance(0);
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (pickerOpen || refreshing) return;
      if (window.scrollY <= 0 && e.deltaY < -55) {
        const now = Date.now();
        if (now - lastWheelRefreshRef.current > 2500) {
          lastWheelRefreshRef.current = now;
          void triggerRefresh();
        }
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('wheel', handleWheel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('wheel', handleWheel);
    };
  }, [onRefreshDirectory, pickerOpen, pullDistance, refreshing, triggerRefresh]);

  const rolePlaceholderMeta = isDesktopDirectorMode
    ? {
        userLabel: 'Director Username',
        userPlaceholder: 'Enter your Director username',
        passLabel: 'Director Master Password',
        passPlaceholder: 'Enter your Director password',
      }
    : {
        student: {
          userLabel: 'Student Username / Roll No',
          userPlaceholder: 'Enter your student roll number or username',
          passLabel: 'Student Portal Password',
          passPlaceholder: 'Enter your student portal password',
        },
        teacher: {
          userLabel: 'Teacher Username / Staff ID',
          userPlaceholder: 'Enter your teacher username or staff ID',
          passLabel: 'Teacher Portal Password',
          passPlaceholder: 'Enter your teacher portal password',
        },
        staff: {
          userLabel: 'Staff Username',
          userPlaceholder: 'Enter your staff username',
          passLabel: 'Staff Password',
          passPlaceholder: 'Enter your staff password',
        },
      }[loginRole];

  const modeCounts = useMemo(() => {
    let online = 0;
    let offline = 0;
    for (const w of workspaces) {
      if (w.accountMode === 'online' || w.hasOnlineAccount) online += 1;
      else offline += 1;
    }
    return { all: workspaces.length, online, offline };
  }, [workspaces]);

  const modeFilteredWorkspaces = useMemo(
    () => filterWorkspacesByAccountMode(workspaces, accountModeFilter),
    [workspaces, accountModeFilter]
  );

  const filteredLevelWorkspaces = useMemo(
    () => filterWorkspacesByLevelAndQuery(modeFilteredWorkspaces, loginScope, workspaceQuery),
    [modeFilteredWorkspaces, loginScope, workspaceQuery]
  );

  const selectedWorkspace = useMemo(
    () =>
      filteredLevelWorkspaces.find((w) => w.id === activeWorkspaceId) ||
      filteredLevelWorkspaces[0] ||
      null,
    [filteredLevelWorkspaces, activeWorkspaceId]
  );

  const directoryMeta = useMemo(
    () =>
      formatDirectorDirectorySummary({
        total: modeCounts.all,
        online: modeCounts.online,
        offline: modeCounts.offline,
        activeWorkspaceId: selectedWorkspace?.id || '',
      }),
    [modeCounts.all, modeCounts.online, modeCounts.offline, selectedWorkspace?.id]
  );

  useEffect(() => {
    if (!onSelectWorkspace) return;
    if (filteredLevelWorkspaces.length === 0) return;
    if (!filteredLevelWorkspaces.some((w) => w.id === activeWorkspaceId)) {
      onSelectWorkspace(filteredLevelWorkspaces[0].id);
    }
  }, [accountModeFilter, loginScope, filteredLevelWorkspaces, activeWorkspaceId, onSelectWorkspace]);

  // Lockout + OTP countdown
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const hasActiveLock = Boolean(lockoutUntil && lockoutUntil > Date.now());
    const hasActiveOtp = otpExpiresAt > Date.now() || otpCooldownUntil > Date.now();
    if (!hasActiveLock && !hasActiveOtp) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [lockoutUntil, otpExpiresAt, otpCooldownUntil]);

  useEffect(() => {
    if (!showHelp || !isDesktopDirectorMode) return;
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
        // ignore offline
      });
    return () => {
      alive = false;
    };
  }, [showHelp, isDesktopDirectorMode, activeWorkspaceId, hasDirectorPhone]);

  const remainingLockSec = lockoutUntil && lockoutUntil > nowMs ? Math.ceil((lockoutUntil - nowMs) / 1000) : 0;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (remainingLockSec > 0 || submittingLogin) return;
    if (!isDesktopDirectorMode && filteredLevelWorkspaces.length === 0) {
      setError('No director account selected. Tap Refresh or switch Online / Offline / All.');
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

  const handleCloudEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudError('');
    setCloudInfo('');
    if (!cloudEmail.trim() || !cloudPassword) {
      setCloudError('Enter your Director email and password.');
      return;
    }
    setCloudBusy(true);
    try {
      await fb.signInWithEmail(cloudEmail, cloudPassword);
      setCloudInfo('Signed in with Director Email. Connecting your campus online...');
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Email sign-in failed.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudGoogleSignIn = async () => {
    setCloudError('');
    setCloudInfo('');
    setCloudBusy(true);
    try {
      await fb.signInWithGoogle();
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCreateCloudSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudError('');
    setCloudBusy(true);
    try {
      await fb.bootstrapSchool({
        academyName: bootAcademyName.trim() || 'SmartCampus',
        adminName: bootAdminName.trim() || 'Director',
        institutionLevel: bootLevel,
      });
      if (onRefreshDirectory) {
        void onRefreshDirectory();
      }
      setCloudInfo('Online campus created and published to App Directory!');
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Could not create online campus.');
    } finally {
      setCloudBusy(false);
    }
  };

  const selectedWsStatusLabel = selectedWorkspace
    ? selectedWorkspace.disabled
      ? 'Blocked'
      : selectedWorkspace.locked
      ? 'Locked'
      : 'Allowed'
    : '';
  const selectedWsModeLabel = selectedWorkspace
    ? selectedWorkspace.accountMode === 'online' || selectedWorkspace.hasOnlineAccount
      ? 'Online'
      : 'Offline'
    : '';

  return (
    <div
      className="min-h-screen w-full overflow-x-hidden flex flex-col items-center justify-center p-3 sm:p-6"
      style={{
        background:
          'linear-gradient(160deg, #eff6ff 0%, #f8fafc 52%, #eef2ff 100%)',
      }}
      role="main"
      aria-labelledby="auth-heading"
    >
      {/* Pull-to-refresh banner */}
      {(pullDistance > 10 || refreshing) && (
        <div
          className="fixed top-2 left-1/2 z-40 -translate-x-1/2 flex items-center gap-2 rounded-full border border-blue-200 bg-white px-4 py-1.5 text-xs font-semibold text-blue-700 shadow-md transition-all"
          role="status"
          data-testid="pull-refresh-banner"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing
            ? 'Refreshing directors...'
            : pullDistance >= 48
            ? 'Release to refresh'
            : 'Pull down to refresh'}
        </div>
      )}

      <div className="w-full max-w-2xl min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-7 shadow-xl shadow-slate-900/5">
        {/* Header */}
        <div className="border-b border-slate-100 pb-4">
          <h1 id="auth-heading" className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            {isDesktopDirectorMode ? 'Director Sign In' : 'Student, Teacher & Staff Sign In'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {isDesktopDirectorMode
              ? 'Desktop software is for Director sign-in only (Email / Cloud or local Master account).'
              : 'Select your campus from the App Directory, then sign in with your portal credentials.'}
          </p>
        </div>

        {/* Refresh Feedback */}
        {refreshFeedback && (
          <div
            role="status"
            className={`mt-3 rounded-lg border px-3 py-2 text-xs font-semibold ${
              refreshErrorState
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-blue-200 bg-blue-50 text-blue-800'
            }`}
          >
            {refreshFeedback}
          </div>
        )}

        {/* Visible App Directory · Online & Offline Directors bar */}
        <section
          className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5"
          aria-label="App Directory Online and Offline Directors"
          data-testid="app-directory-bar"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-900">
              {directoryMeta.title}
            </div>
            <span className="rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 font-mono-num text-[11px] font-bold text-blue-800">
              {directoryMeta.badge}
            </span>
          </div>

          {/* 3 buttons (Online / Offline / All) right beside Refresh */}
          <div className="flex items-center gap-1.5">
            <div
              className="grid flex-1 min-w-0 grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1"
              role="radiogroup"
              aria-label="Director Online or Offline Filter"
            >
              {(
                [
                  { id: 'online', label: 'Online', ariaLabel: 'Online Directors', count: modeCounts.online, icon: 'online' },
                  { id: 'offline', label: 'Offline', ariaLabel: 'Offline Directors', count: modeCounts.offline, icon: 'offline' },
                  { id: 'all', label: 'All', ariaLabel: 'All Directors', count: modeCounts.all, icon: 'all' },
                ] as const
              ).map((opt) => {
                const selected = accountModeFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`${opt.ariaLabel} (${opt.count})`}
                    data-testid={`login-mode-${opt.id}`}
                    onClick={() => {
                      setAccountModeFilter(opt.id);
                      setError('');
                    }}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg px-1.5 sm:px-2 py-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap transition-all ${
                      selected
                        ? opt.id === 'online'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : opt.id === 'offline'
                          ? 'bg-slate-800 text-white shadow-sm'
                          : 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    {opt.icon === 'online' && <Cloud className="hidden sm:block h-3.5 w-3.5 shrink-0" />}
                    {opt.icon === 'offline' && <CloudOff className="hidden sm:block h-3.5 w-3.5 shrink-0" />}
                    <span>{opt.label}</span>
                    <span className="font-mono-num text-[10px] opacity-90">
                      ({opt.count})
                    </span>
                  </button>
                );
              })}
            </div>

            {onRefreshDirectory && (
              <button
                type="button"
                onClick={() => void triggerRefresh()}
                disabled={refreshing}
                aria-label="Refresh directors"
                data-testid="refresh-directory-btn"
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60 shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
                <span className="hidden xs:inline sm:inline">Refresh</span>
              </button>
            )}
          </div>

          {/* Search input + Allowed Director selector opening full landscape view */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center min-w-0">
            <div className="relative flex w-full sm:w-44 shrink-0 items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                id="workspaceInlineSearch"
                type="search"
                value={workspaceQuery}
                onChange={(e) => {
                  setWorkspaceQuery(e.target.value);
                  setError('');
                }}
                placeholder="Search campus..."
                aria-label="Search director or campus"
                data-testid="workspace-inline-search"
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              data-testid="open-director-picker-btn"
              aria-label="Select Allowed Director and School in full landscape view"
              className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:border-blue-400 hover:bg-blue-50/40 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <span className="min-w-0 truncate">
                {selectedWorkspace && filteredLevelWorkspaces.some((w) => w.id === selectedWorkspace.id) ? (
                  <>
                    <span className={selectedWsModeLabel === 'Online' ? 'text-emerald-700' : 'text-slate-600'}>
                      [{selectedWsModeLabel} · {selectedWsStatusLabel}]
                    </span>{' '}
                    <span className="font-bold text-slate-900">{selectedWorkspace.academyName}</span>
                    {' — '}
                    <span>{selectedWorkspace.directorName}</span>
                  </>
                ) : (
                  <span className="text-slate-500">
                    {accountModeFilter === 'online'
                      ? 'Tap to view Online Directors (0 found)'
                      : accountModeFilter === 'offline'
                      ? 'Tap to view Offline Directors (0 found)'
                      : 'Tap to browse Allowed Directors'}
                  </span>
                )}
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
            </button>
          </div>

          {accountModeFilter === 'online' && modeCounts.online === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-900">
              <span>
                {refreshFeedback
                  ? refreshFeedback
                  : 'No Online Directors have been published to Cloud yet. Open your Director Email account online once to publish it, then tap '}
                {!refreshFeedback && <strong>Refresh</strong>}
                {!refreshFeedback && '.'}
              </span>
              {onRefreshDirectory && (
                <button
                  type="button"
                  onClick={() => void triggerRefresh()}
                  className="font-bold text-sky-800 underline hover:text-sky-950"
                >
                  Refresh Now
                </button>
              )}
            </div>
          )}

          {accountModeFilter === 'offline' && modeCounts.offline === 0 && (
            <p className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
              No Offline Director accounts exist on this device yet. Switch to <strong>Online</strong> or create your campus in the Desktop Software.
            </p>
          )}
        </section>

        {/* APK-ONLY: Online Member Email Sign-In when an Online campus is selected (Students / Teachers / Staff ONLY — blocks Directors) */}
        {!isDesktopDirectorMode &&
          selectedWorkspace &&
          (selectedWorkspace.accountMode === 'online' || selectedWorkspace.hasOnlineAccount) && (
            <section
              className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-2.5"
              aria-label="Online Campus Member Sign In"
              data-testid="apk-online-member-login"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-950">
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-emerald-700" />
                  Online Portal Sign In (Invited Email · {selectedWorkspace.academyName})
                </span>
                {fb.firebaseUser && (
                  <button
                    type="button"
                    onClick={() => void fb.signOutCloud()}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    <LogOut className="h-3 w-3" />
                    Sign Out
                  </button>
                )}
              </div>
              {fb.firebaseUser &&
              fb.emailVerified &&
              (fb.cloudMember?.role === 'director' || fb.cloudMember?.role === 'admin') ? (
                <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                  Director accounts must sign in using the Desktop Software. Tap <strong>Sign Out</strong> and use a Student, Teacher, or Staff email.
                </div>
              ) : null}
              {cloudError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-red-700">
                  {cloudError}
                </div>
              )}
              {cloudInfo && (
                <div role="status" className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-800">
                  {cloudInfo}
                </div>
              )}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setCloudError('');
                  setCloudInfo('');
                  if (!cloudEmail.trim() || !cloudPassword) {
                    setCloudError('Enter your invited Student, Teacher, or Staff email and password.');
                    return;
                  }
                  setCloudBusy(true);
                  try {
                    await fb.signInWithEmail(cloudEmail, cloudPassword);
                    setCloudInfo('Signed in! Loading your online campus portal...');
                  } catch (err) {
                    setCloudError(err instanceof Error ? err.message : 'Email sign-in failed.');
                  } finally {
                    setCloudBusy(false);
                  }
                }}
                className="grid grid-cols-1 gap-2 sm:grid-cols-3"
              >
                <input
                  type="email"
                  value={cloudEmail}
                  onChange={(e) => setCloudEmail(e.target.value)}
                  placeholder="Invited email"
                  autoComplete="email"
                  className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                <input
                  type="password"
                  value={cloudPassword}
                  onChange={(e) => setCloudPassword(e.target.value)}
                  placeholder="Password"
                  autoComplete="current-password"
                  className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={cloudBusy}
                  className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {cloudBusy ? 'Signing in...' : 'Sign In Online'}
                </button>
              </form>
            </section>
          )}

        {/* Desktop-ONLY: Director Email & Google Cloud Sign-In */}
        {isDesktopDirectorMode && (
          <section
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-3"
            aria-label="Director Cloud Email Sign In"
            data-testid="desktop-director-cloud-login"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
                <Mail className="h-4 w-4 text-emerald-700" />
                Director Email / Cloud Sign In (Publishes Online to APK)
              </div>
              {fb.firebaseUser && (
                <button
                  type="button"
                  onClick={() => void fb.signOutCloud()}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <LogOut className="h-3 w-3" />
                  Sign Out
                </button>
              )}
            </div>

            {cloudError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {cloudError}
              </div>
            )}
            {cloudInfo && (
              <div role="status" className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800">
                {cloudInfo}
              </div>
            )}

            {fb.firebaseUser && fb.emailVerified && !fb.cloudSchoolId ? (
              <form onSubmit={handleCreateCloudSchool} className="space-y-2.5">
                <p className="text-xs text-emerald-900">
                  Signed in as <strong>{fb.firebaseUser.email}</strong>. Create your online school profile to appear under <strong>Online Directors</strong> in the APK.
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={bootAcademyName}
                    onChange={(e) => setBootAcademyName(e.target.value)}
                    placeholder="School / Academy Name"
                    className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    required
                    value={bootAdminName}
                    onChange={(e) => setBootAdminName(e.target.value)}
                    placeholder="Director Full Name"
                    className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={bootLevel}
                    onChange={(e) => setBootLevel(e.target.value as InstitutionLevel)}
                    aria-label="Institution Level"
                    className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="all">All Levels</option>
                    <option value="school">School</option>
                    <option value="college">College</option>
                    <option value="university">University</option>
                  </select>
                  <button
                    type="submit"
                    disabled={cloudBusy}
                    className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    {cloudBusy ? 'Creating...' : 'Create Online School & Enter'}
                  </button>
                </div>
              </form>
            ) : fb.firebaseUser && !fb.emailVerified ? (
              <div className="space-y-2 text-xs text-emerald-950">
                <p>
                  Verify <strong>{fb.firebaseUser.email}</strong> first using the email link we sent, then click check below.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void fb.refreshEmailVerification()}
                    className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    I Verified My Email
                  </button>
                  <button
                    type="button"
                    onClick={() => void fb.resendVerificationEmail()}
                    className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800"
                  >
                    Resend Link
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCloudEmailSignIn} className="space-y-2.5">
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void handleCloudGoogleSignIn()}
                  className="w-full rounded-lg border border-emerald-300 bg-white px-4 py-2 text-xs font-bold text-slate-900 hover:bg-emerald-100 disabled:opacity-60"
                >
                  Continue with Director Google Account
                </button>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="email"
                    value={cloudEmail}
                    onChange={(e) => setCloudEmail(e.target.value)}
                    placeholder="Director Email Address"
                    aria-label="Director Email Address"
                    className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs"
                  />
                  <SecretPasswordInput
                    value={cloudPassword}
                    onChange={(e) => setCloudPassword(e.target.value)}
                    placeholder="Email Password"
                    aria-label="Director Email Password"
                    toggleLabelPrefix="cloud password"
                    className="w-full rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="submit"
                    disabled={cloudBusy}
                    className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    {cloudBusy ? 'Signing In...' : 'Sign In with Director Email'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!cloudEmail.trim()) {
                        setCloudError('Enter your email address first to send a reset link.');
                        return;
                      }
                      void fb.sendPasswordReset(cloudEmail).then(() => {
                        setCloudInfo('Password reset link sent to your email.');
                      }).catch((err) => {
                        setCloudError(err instanceof Error ? err.message : 'Could not send reset email.');
                      });
                    }}
                    className="text-[11px] font-semibold text-emerald-800 hover:underline"
                  >
                    Reset email password
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {/* Standard Username/Password Sign-In Form */}
        <form onSubmit={handleLoginSubmit} className="mt-4 space-y-3">
          {isDesktopDirectorMode && (
            <div className="text-xs font-bold text-slate-700">
              Or Sign In with Offline Director Master Account
            </div>
          )}

          {/* Education Level filter */}
          {workspaces.length > 0 && (
            <div
              className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
              role="radiogroup"
              aria-label="Filter by Education Level"
            >
              {(['all', 'school', 'college', 'university'] as InstitutionLevel[]).map((lvl) => {
                const selected = loginScope === lvl;
                const meta = INSTITUTION_LEVEL_META[lvl];
                const count =
                  lvl === 'all'
                    ? modeFilteredWorkspaces.length
                    : modeFilteredWorkspaces.filter((w) => (w.institutionLevel || 'all') === lvl).length;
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
                    className={`rounded-lg border px-2.5 py-1.5 text-left transition-all ${
                      selected
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-bold truncate">
                        {lvl === 'all' ? 'All Levels' : meta.label.replace(' Director', '')}
                      </span>
                      <span className="text-[10px] font-mono-num font-semibold text-slate-500">
                        {count}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {hasCampusAreaLock && !isDesktopDirectorMode && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-[11px] font-medium text-emerald-900">
              <strong>Campus Geofence Active ({campusAreaRadiusMeters}m):</strong> Allow Location permission when signing in.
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

          {/* APK / Mobile ONLY: Student, Teacher, Staff role selector (NO Director option!) */}
          {!isDesktopDirectorMode && (
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">Select Login Role</span>
                <span className="text-[11px] font-medium text-blue-700 capitalize">{loginRole} Portal</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Sign in role selector">
                {(['student', 'teacher', 'staff'] as const).map((r) => {
                  const sel = loginRole === r;
                  const meta = {
                    student: { label: 'Student', desc: 'Roll No / Portal' },
                    teacher: { label: 'Teacher', desc: 'Staff ID / Portal' },
                    staff: { label: 'Staff', desc: 'Accountant / Guard' },
                  }[r];
                  return (
                    <button
                      key={r}
                      type="button"
                      role="radio"
                      aria-checked={sel}
                      onClick={() => {
                        setLoginRole(r);
                        setError('');
                      }}
                      className={`rounded-lg border px-2.5 py-2 text-left transition-all ${
                        sel
                          ? 'border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600/30'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="text-[11px] font-bold leading-tight">{meta.label}</div>
                      <div className="mt-0.5 text-[10px] leading-tight text-slate-500 truncate">{meta.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label htmlFor="loginUser" className="mb-1.5 block text-xs font-semibold text-slate-700">
              {rolePlaceholderMeta.userLabel}
            </label>
            <SmartInput
              id="loginUser"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={rolePlaceholderMeta.userPlaceholder}
              required
              disabled={remainingLockSec > 0}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100"
            />
          </div>

          <div>
            <label htmlFor="loginPass" className="mb-1.5 block text-xs font-semibold text-slate-700">
              {rolePlaceholderMeta.passLabel}
            </label>
            <div className="relative">
              <input
                id="loginPass"
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={rolePlaceholderMeta.passPlaceholder}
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

          {!isDesktopDirectorMode && connectionPasswordRequired && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
              <label htmlFor="loginConnectionPass" className="mb-1 flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                <Wifi className="h-3.5 w-3.5 text-indigo-600" />
                Offline Connection Password (from Director)
              </label>
              <div className="relative">
                <input
                  id="loginConnectionPass"
                  type={showConnPw ? 'text' : 'password'}
                  value={connectionPassword}
                  onChange={(e) => setConnectionPassword(e.target.value)}
                  placeholder="Enter connection password"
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
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            Keep me signed in on this device
          </label>

          <button
            type="submit"
            disabled={remainingLockSec > 0 || submittingLogin}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:bg-slate-300"
          >
            <Lock className="h-4 w-4" />
            {submittingLogin ? 'Signing In...' : isDesktopDirectorMode ? 'Sign In as Director' : 'Sign In'}
          </button>

          {biometricUsers.length > 0 && onBiometricLogin && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-indigo-950">
                <span className="flex items-center gap-1.5">
                  <Fingerprint className="h-4 w-4 text-indigo-600" />
                  Biometric Quick Sign-In
                </span>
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
                      const { verifyStrictBiometricScan } = await import('../utils/biometricClient');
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {showHelp ? 'Hide Help' : 'Forgot Password?'}
            </button>

            {isDesktopDirectorMode && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                <Upload className="h-3.5 w-3.5" />
                Restore Backup
                <input type="file" accept=".json,.xlsx,.xls,.csv,.html" hidden onChange={onRestoreBackupFile} />
              </label>
            )}

            <PWAInstallButton compact />
          </div>

          {showHelp && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-3 text-slate-700">
              {!isDesktopDirectorMode ? (
                <p className="text-[11px] leading-relaxed text-slate-700">
                  <strong>Need a password reset?</strong> Students, Teachers, and Staff passwords are managed by your Academy Director in <strong>Users &amp; Access</strong>.
                </p>
              ) : (
                <>
                  {hasStarterDirectorPassword && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-blue-950">
                      <div>
                        <div className="font-semibold">Starter Director Credentials</div>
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
                        Fill Login
                      </button>
                    </div>
                  )}

                  {directorRegistered && onRequestDirectorResetTicket && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                      <div className="font-bold text-amber-950">Director Password Reset Request</div>
                      {ticketErr && <div className="text-[11px] font-semibold text-red-700">{ticketErr}</div>}
                      {ticketMsg && <div className="text-[11px] font-semibold text-emerald-800">{ticketMsg}</div>}
                      <button
                        type="button"
                        disabled={ticketBusy}
                        onClick={async () => {
                          setTicketErr('');
                          setTicketMsg('');
                          setTicketBusy(true);
                          try {
                            const res = await onRequestDirectorResetTicket(activeWorkspaceId);
                            if (!res.ok) setTicketErr(res.error || 'Could not submit reset request.');
                            else setTicketMsg(res.message || 'Reset request sent.');
                          } finally {
                            setTicketBusy(false);
                          }
                        }}
                        className="rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800 disabled:bg-slate-300"
                      >
                        {ticketBusy ? 'Submitting...' : 'Request Password Reset'}
                      </button>
                    </div>
                  )}

                  {directorRegistered && (hasDirectorPhone || serverOtpStatus.hasDirectorPhone) && (
                    <div className="border-t border-slate-200 pt-2.5 space-y-2">
                      <div className="text-[11px] font-bold text-slate-900">Director Phone OTP Reset</div>
                      {recError && <div className="text-[11px] font-semibold text-red-700">{recError}</div>}
                      {recInfo && <div className="text-[11px] font-semibold text-emerald-800">{recInfo}</div>}
                      <div className="flex flex-col sm:flex-row gap-2">
                        <SmartInput
                          type="tel"
                          value={recPhone}
                          onChange={(e) => setRecPhone(e.target.value)}
                          placeholder="Registered Director Phone"
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                        />
                        <button
                          type="button"
                          disabled={otpSending || otpCooldownUntil > nowMs}
                          onClick={async () => {
                            setRecError('');
                            setRecInfo('');
                            if (!onRequestDirectorOtp) {
                              setRecError('Server OTP unavailable offline.');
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
                              setOtpCooldownUntil(Date.now() + 15000);
                              setRecInfo(`OTP generated (${(res.channelsSent || []).join(', ') || 'console'}).`);
                            } finally {
                              setOtpSending(false);
                            }
                          }}
                          className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
                        >
                          {otpSending ? 'Sending...' : 'Send OTP'}
                        </button>
                      </div>
                      {serverOtpStatus.totpEnabled && !otpChallengeId && (
                        <button
                          type="button"
                          onClick={() => setUseDirectTotp((v) => !v)}
                          className="text-[11px] font-semibold text-indigo-700 hover:underline"
                        >
                          Use Authenticator code
                        </button>
                      )}
                      {(otpChallengeId || useDirectTotp) && (
                        <div className="space-y-2 rounded-lg border border-blue-200 bg-white p-2.5">
                          {otpChannelsSent.length > 0 && (
                            <div className="text-[10px] text-slate-500">Channels: {otpChannelsSent.join(', ')}</div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={recOtp}
                              onChange={(e) => setRecOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              placeholder="6-Digit OTP"
                              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num"
                            />
                            <SecretPasswordInput
                              value={recNewPass}
                              onChange={(e) => setRecNewPass(e.target.value)}
                              placeholder="New Password"
                              toggleLabelPrefix="new password"
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                            <SecretPasswordInput
                              value={recConfirmPass}
                              onChange={(e) => setRecConfirmPass(e.target.value)}
                              placeholder="Confirm Password"
                              toggleLabelPrefix="confirm password"
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={otpVerifying}
                            onClick={async () => {
                              if (recNewPass !== recConfirmPass) {
                                setRecError('Passwords do not match.');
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
                                if (res.error) setRecError(res.error);
                                else {
                                  if (res.username) setUsername(res.username);
                                  setShowHelp(false);
                                  setNotice('Password updated. Sign in with your new password.');
                                }
                              } finally {
                                setOtpVerifying(false);
                              }
                            }}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white"
                          >
                            {otpVerifying ? 'Verifying...' : 'Verify OTP & Reset'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {hasRecoveryKey && onRecoverByKey && (
                    <div className="border-t border-slate-200 pt-2.5 space-y-2">
                      <div className="text-[11px] font-semibold text-slate-800">Reset via Recovery Key</div>
                      {recKeyError && <div className="text-[11px] font-semibold text-red-700">{recKeyError}</div>}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <SmartInput
                          type="text"
                          value={recKey}
                          onChange={(e) => setRecKey(e.target.value)}
                          placeholder="BFA-XXXX-XXXX-XXXX"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                        />
                        <SecretPasswordInput
                          value={recKeyNewPass}
                          onChange={(e) => setRecKeyNewPass(e.target.value)}
                          placeholder="New Master Password"
                          toggleLabelPrefix="new password"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const res = onRecoverByKey(recKey, recKeyNewPass);
                          if (res.error) setRecKeyError(res.error);
                          else {
                            if (res.username) setUsername(res.username);
                            setShowHelp(false);
                            setNotice('Director password reset via recovery key.');
                          }
                        }}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white"
                      >
                        Reset with Key
                      </button>
                    </div>
                  )}

                  <div className="border-t border-slate-200 pt-2.5 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-800">Erase local setup &amp; start fresh</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <SmartInput
                        type="text"
                        value={resetConfirmText}
                        onChange={(e) => setResetConfirmText(e.target.value)}
                        placeholder='Type "RESET"'
                        className="w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-mono-num"
                      />
                      <button
                        type="button"
                        disabled={resetConfirmText.trim().toUpperCase() !== 'RESET'}
                        onClick={() => {
                          setResetConfirmText('');
                          setShowHelp(false);
                          onResetDirectorSetup();
                        }}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:bg-slate-300"
                      >
                        Reset Setup
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </form>
      </div>

      {/* Landscape Full-Name Allowed Director & School Picker Modal */}
      <DirectorPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        workspaces={workspaces}
        selectedWorkspaceId={selectedWorkspace?.id || activeWorkspaceId || ''}
        onSelect={(id) => {
          if (onSelectWorkspace) onSelectWorkspace(id);
          setError('');
        }}
        accountModeFilter={accountModeFilter}
        onChangeModeFilter={(mode) => {
          setAccountModeFilter(mode);
          setError('');
        }}
        query={workspaceQuery}
        onChangeQuery={(q) => {
          setWorkspaceQuery(q);
          setError('');
        }}
        onRefresh={onRefreshDirectory ? () => void triggerRefresh() : undefined}
        refreshing={refreshing}
      />
    </div>
  );
};
