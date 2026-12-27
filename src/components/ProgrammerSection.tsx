import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Laptop,
  Lock,
  Phone,
  PlusCircle,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AcademyDB,
  BiometricProfile,
  DirectorOtpTicketPublic,
  GlobalWorkspaceAnalytics,
  InstitutionLevel,
  ProgrammerDeviceRecord,
  ProgrammerStatusPublic,
  SecurityAlertRecord,
  SoftwareUpdateRelease,
} from '../types/academy';
import { formatMoney, INSTITUTION_LEVEL_META } from '../utils/academyLogic';
import { generateStrongPassword } from '../utils/crypto';
import { enrollStrictBiometricProfile } from '../utils/biometricClient';
import { programmerApiFetch } from '../utils/programmerClientFallback';
import { publishUpdateToCloud, validateUpdateManifest } from '../utils/cloudUpdates';
import { useFirebase } from '../context/FirebaseContext';
import { BOOTSTRAP_ADMIN_EMAIL } from '../firebase';
import { SmartInput, SmartSelect } from './SmartFields';
import { SecretPasswordInput } from './SecretPasswordInput';
import {
  normalizePinInput,
  shouldAutoLockProgrammerArea,
  validatePinSetupInput,
} from '../utils/programmerPin';
import {
  AI_STUDIO_SOURCE_URLS_STORAGE_KEY,
  DEFAULT_AI_STUDIO_SOURCE_URL,
  normalizeAiStudioSourceUrls,
} from '../utils/multiChatUpdates';
import { fetchOnlineDirectorDirectoryWithStatus } from '../utils/cloudSync';
import {
  loadCachedOnlineDirectory,
  reconcileProgrammerDirectorDirectory,
  saveCachedOnlineDirectory,
  type DirectorAccountMode,
  type OnlineDirectorDirectoryEntry,
} from '../utils/directorSync';

interface ProgrammerSectionProps {
  programmerToken: string;
  deviceId: string;
  status: ProgrammerStatusPublic | null;
  onStatusChange: (next: ProgrammerStatusPublic) => void;
  onWorkspaceCreated: (payload: {
    workspaceId: string;
    db: AcademyDB;
    workspaces: Record<string, AcademyDB>;
    activeWorkspaceId: string;
  }) => void;
  onWorkspaceMutated: (payload: { db?: AcademyDB; workspaces?: Record<string, AcademyDB> }) => void;
  onSwitchWorkspace?: (wsId: string) => void;
  onSignOutProgrammer?: () => void;
  onTokenRefreshed?: (token: string) => void;
}

export const ProgrammerSection: React.FC<ProgrammerSectionProps> = ({
  programmerToken,
  deviceId,
  status,
  onStatusChange,
  onWorkspaceCreated,
  onWorkspaceMutated,
  onSwitchWorkspace,
  onSignOutProgrammer,
  onTokenRefreshed,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const [analytics, setAnalytics] = useState<GlobalWorkspaceAnalytics | null>(null);
  const [tickets, setTickets] = useState<DirectorOtpTicketPublic[]>([]);
  const [alerts, setAlerts] = useState<SecurityAlertRecord[]>([]);
  const fb = useFirebase();
  const [devices, setDevices] = useState<ProgrammerDeviceRecord[]>([]);
  const [updates, setUpdates] = useState<SoftwareUpdateRelease[]>([]);
  const [pendingPkg, setPendingPkg] = useState<
    (SoftwareUpdateRelease & { sourceFile?: string; sourceUrl?: string; hasStagedAppBundle?: boolean }) | null
  >(null);
  const [pendingPkgPw, setPendingPkgPw] = useState('');
  const [approvingPkg, setApprovingPkg] = useState(false);
  const [restartReadyVersion, setRestartReadyVersion] = useState('');
  const [broadcastingId, setBroadcastingId] = useState('');
  const [detectingUpdate, setDetectingUpdate] = useState(false);
  const [detectStepLabel, setDetectStepLabel] = useState('');
  const [sendingDirectorNotify, setSendingDirectorNotify] = useState(false);
  const [lockDirectorsByDefault, setLockDirectorsByDefault] = useState(true);
  const [showSourceUrlInput, setShowSourceUrlInput] = useState(false);
  const [newAiStudioUrl, setNewAiStudioUrl] = useState('');
  const [sourceUrlError, setSourceUrlError] = useState('');
  const [lastScanSummary, setLastScanSummary] = useState('');
  const [aiStudioSourceUrls, setAiStudioSourceUrls] = useState<string[]>(() => {
    const defaultOrigin =
      typeof window !== 'undefined' &&
      window.location &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1' &&
      window.location.protocol.startsWith('http')
        ? window.location.origin
        : '';
    let saved: string[] = [];
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(AI_STUDIO_SOURCE_URLS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) saved = parsed.filter((x) => typeof x === 'string');
        }
      } catch {
        // ignore storage errors
      }
    }
    const merged = normalizeAiStudioSourceUrls(
      [...saved, defaultOrigin, DEFAULT_AI_STUDIO_SOURCE_URL].filter(Boolean)
    );
    return merged.length > 0 ? merged : [DEFAULT_AI_STUDIO_SOURCE_URL];
  });
  const persistAiStudioUrls = useCallback((nextUrls: string[]) => {
    setAiStudioSourceUrls(nextUrls);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(AI_STUDIO_SOURCE_URLS_STORAGE_KEY, JSON.stringify(nextUrls));
      } catch {
        // ignore quota errors
      }
    }
  }, []);
  const handleAddAiStudioUrl = () => {
    setSourceUrlError('');
    const normalized = normalizeAiStudioSourceUrls(newAiStudioUrl);
    if (normalized.length === 0) {
      setSourceUrlError('Enter a valid AI Studio URL starting with https:// (e.g., https://ais-pre-...).');
      return;
    }
    const next = normalizeAiStudioSourceUrls([...aiStudioSourceUrls, ...normalized]);
    persistAiStudioUrls(next);
    setNewAiStudioUrl('');
    setInfo(`Linked ${normalized.length} AI Studio chat URL(s). Update detection now scans all ${next.length} chats.`);
  };
  const handleRemoveAiStudioUrl = (targetUrl: string) => {
    const next = aiStudioSourceUrls.filter((u) => u !== targetUrl);
    persistAiStudioUrls(next);
  };
  const manifestFileRef = useRef<HTMLInputElement | null>(null);
  const isCloudOwnerOnline = Boolean(
    fb.firebaseUser &&
      fb.emailVerified &&
      (fb.firebaseUser.email || '').trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() &&
      fb.connectionState !== 'offline'
  );

  // Create Director Account form
  const [dirAcademy, setDirAcademy] = useState('');
  const [dirName, setDirName] = useState('');
  const [dirUsername, setDirUsername] = useState('');
  const [dirPhone, setDirPhone] = useState('');
  const [dirLevel, setDirLevel] = useState<InstitutionLevel>('all');
  const [dirPassword, setDirPassword] = useState('');
  const [showDirPw, setShowDirPw] = useState(false);
  const [dirBioProfile, setDirBioProfile] = useState<BiometricProfile | null>(null);
  const [creatingDir, setCreatingDir] = useState(false);

  // Resolve 5-day OTP ticket state (keyed by ticketId)
  const [ticketOtpMap, setTicketOtpMap] = useState<Record<string, string>>({});
  const [ticketNewPwMap, setTicketNewPwMap] = useState<Record<string, string>>({});
  const [resolvingTicketId, setResolvingTicketId] = useState('');

  // Publish Software Update form
  const [updVersion, setUpdVersion] = useState('2.1.0');
  const [updDate, setUpdDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [updTitle, setUpdTitle] = useState('');
  const [updFeatureKey, setUpdFeatureKey] = useState('');
  const [updSummary, setUpdSummary] = useState('');
  const [updDetails, setUpdDetails] = useState('');
  const [publishingUpd, setPublishingUpd] = useState(false);

  // Programmer phone / ntfy / Telegram settings
  const [progCurPw, setProgCurPw] = useState('');
  const [progPhone, setProgPhone] = useState('');
  const [progNtfy, setProgNtfy] = useState('');
  const [progTgBot, setProgTgBot] = useState('');
  const [progTgChat, setProgTgChat] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);

  // Programmer 4-digit Quick PIN (replaces Master Password inside Programmer Console + auto-locks on minimize/switch app)
  const hasQuickPin = Boolean(status?.hasQuickPin);
  const [pinLocked, setPinLocked] = useState(false);
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [showPinSetupCard, setShowPinSetupCard] = useState(false);
  const [pinSetupCurrent, setPinSetupCurrent] = useState('');
  const [pinSetupMasterPw, setPinSetupMasterPw] = useState('');
  const [pinSetupUseMaster, setPinSetupUseMaster] = useState(false);
  const [pinSetupNew, setPinSetupNew] = useState('');
  const [pinSetupConfirm, setPinSetupConfirm] = useState('');
  const [pinSetupBusy, setPinSetupBusy] = useState(false);
  const [pinSetupError, setPinSetupError] = useState('');
  const [pinSetupSuccess, setPinSetupSuccess] = useState('');
  const pinLockedRef = useRef(false);
  const hasQuickPinRef = useRef(hasQuickPin);
  const suppressBlurLockUntilRef = useRef(0);
  const unlockInputRef = useRef<HTMLInputElement | null>(null);
  const pinSetupCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    pinLockedRef.current = pinLocked;
  }, [pinLocked]);

  useEffect(() => {
    hasQuickPinRef.current = hasQuickPin;
  }, [hasQuickPin]);

  useEffect(() => {
    if (pinLocked) {
      window.setTimeout(() => unlockInputRef.current?.focus(), 40);
    }
  }, [pinLocked]);

  useEffect(() => {
    const triggerAutoLock = () => {
      const isFilePickerOpen = Date.now() < suppressBlurLockUntilRef.current;
      if (
        shouldAutoLockProgrammerArea({
          hasQuickPin: hasQuickPinRef.current,
          isLocked: pinLockedRef.current,
          isFilePickerOpen,
        })
      ) {
        setUnlockPin('');
        setUnlockError('');
        setRevealedPassword('');
        setPinLocked(true);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        triggerAutoLock();
      }
    };
    const handleWindowBlur = () => {
      window.setTimeout(() => {
        if (!document.hasFocus()) {
          triggerAutoLock();
        }
      }, 60);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, []);

  const focusPinSetupCard = useCallback(() => {
    setShowPinSetupCard(true);
    window.setTimeout(() => {
      pinSetupCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  }, []);

  const handleSetupProgrammerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinSetupError('');
    setPinSetupSuccess('');
    const check = validatePinSetupInput({
      newPin: pinSetupNew,
      confirmPin: pinSetupConfirm,
      hasExistingPin: hasQuickPin,
      currentPin: hasQuickPin && !pinSetupUseMaster ? pinSetupCurrent : '',
      masterPassword: hasQuickPin && pinSetupUseMaster ? pinSetupMasterPw : '',
    });
    if (!check.ok) {
      setPinSetupError(check.error || 'Please enter a valid 4-digit PIN.');
      return;
    }
    setPinSetupBusy(true);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        status?: ProgrammerStatusPublic;
      }>('/api/programmer/pin/setup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({
          newPin: pinSetupNew,
          confirmPin: pinSetupConfirm,
          ...(hasQuickPin && !pinSetupUseMaster ? { currentPin: pinSetupCurrent } : {}),
          ...(hasQuickPin && pinSetupUseMaster ? { masterPassword: pinSetupMasterPw } : {}),
        }),
      });
      if (!res.ok || !res.data.ok) {
        setPinSetupError(res.data.error || 'Could not save 4-digit Programmer PIN.');
        return;
      }
      if (res.data.status) onStatusChange(res.data.status);
      setPinSetupCurrent('');
      setPinSetupMasterPw('');
      setPinSetupNew('');
      setPinSetupConfirm('');
      setPinSetupUseMaster(false);
      setPinSetupSuccess(
        hasQuickPin
          ? '4-digit Programmer PIN updated. Use it for all actions inside the Programmer Console.'
          : '4-digit Programmer PIN created! All actions inside Programmer Console and app-return lock now use this PIN.'
      );
      setShowPinSetupCard(false);
    } catch (err) {
      setPinSetupError(err instanceof Error ? err.message : 'Unable to save 4-digit PIN.');
    } finally {
      setPinSetupBusy(false);
    }
  };

  const handleUnlockProgrammerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (unlockPin.length !== 4) {
      setUnlockError('Enter all 4 digits of your Programmer PIN.');
      return;
    }
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        status?: ProgrammerStatusPublic;
      }>('/api/programmer/pin/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({ programmerPin: unlockPin }),
      });
      if (!res.ok || !res.data.ok) {
        setUnlockError(res.data.error || 'Incorrect 4-digit Programmer PIN.');
        setUnlockPin('');
        unlockInputRef.current?.focus();
        return;
      }
      if (res.data.status) onStatusChange(res.data.status);
      setUnlockPin('');
      setUnlockError('');
      setPinLocked(false);
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Unable to verify 4-digit PIN.');
    } finally {
      setUnlockBusy(false);
    }
  };

  // Programmer password change via OTP
  const [progOtpChallengeId, setProgOtpChallengeId] = useState('');
  const [progOtpPreview, setProgOtpPreview] = useState('');
  const [progOtpInput, setProgOtpInput] = useState('');
  const [progNewPass, setProgNewPass] = useState('');
  const [progPassBusy, setProgPassBusy] = useState(false);

  // Director scoping, search, reveal password & delete director controls
  const [selectedDirectorWsId, setSelectedDirectorWsId] = useState<string>('');
  const [directorSearch, setDirectorSearch] = useState<string>('');
  const [alertFilter, setAlertFilter] = useState<'all' | 'phone-change-request'>('all');

  const [revealTargetWsId, setRevealTargetWsId] = useState<string>('');
  const [revealProgPw, setRevealProgPw] = useState<string>('');
  const [revealedPassword, setRevealedPassword] = useState<string>('');
  const [revealBusy, setRevealBusy] = useState(false);
  const [revealError, setRevealError] = useState('');

  const [deleteTargetWsId, setDeleteTargetWsId] = useState<string>('');
  const [deleteDirPw, setDeleteDirPw] = useState<string>('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [updatingLevelWsId, setUpdatingLevelWsId] = useState<string>('');
  const [togglingUpdatesWsId, setTogglingUpdatesWsId] = useState<string>('');
  const [onlineDirectory, setOnlineDirectory] = useState<OnlineDirectorDirectoryEntry[]>(() =>
    loadCachedOnlineDirectory()
  );
  const [dirModeFilter, setDirModeFilter] = useState<DirectorAccountMode>('all');
  const [dirSyncLoading, setDirSyncLoading] = useState(false);
  const [dirSyncStatusMsg, setDirSyncStatusMsg] = useState('');

  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const refreshAppDirectory = useCallback(async () => {
    setDirSyncLoading(true);
    try {
      const result = await fetchOnlineDirectorDirectoryWithStatus(100);
      if (result.ok) {
        const converted: OnlineDirectorDirectoryEntry[] = result.entries.map((r) => ({
          id: r.id,
          academyName: r.academyName,
          directorName: r.directorName,
          directorUsername: 'director',
          institutionLevel: r.institutionLevel,
          studentCount: r.studentCount,
          hasOnlineAccount: true,
          cloudSchoolId: r.id,
          updatedAt:
            typeof r.updatedAt === 'number'
              ? r.updatedAt
              : r.updatedAt &&
                typeof r.updatedAt === 'object' &&
                typeof (r.updatedAt as { toMillis?: () => number }).toMillis === 'function'
              ? Number((r.updatedAt as { toMillis: () => number }).toMillis()) || Date.now()
              : Date.now(),
        }));
        setOnlineDirectory(converted);
        saveCachedOnlineDirectory(converted);
        setDirSyncStatusMsg(
          `Synced ${converted.length} online director${converted.length === 1 ? '' : 's'} from App Directory.`
        );
      } else {
        setDirSyncStatusMsg(result.error || 'Could not reach Cloud App Directory. Showing cached status.');
      }
    } catch {
      setDirSyncStatusMsg('Could not reach Cloud App Directory. Showing cached status.');
    } finally {
      setDirSyncLoading(false);
    }
  }, []);

  const loadConsole = useCallback(async () => {
    if (!programmerToken) return;
    setLoading(true);
    setError('');
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        status?: ProgrammerStatusPublic;
        analytics?: GlobalWorkspaceAnalytics;
        tickets?: DirectorOtpTicketPublic[];
        alerts?: SecurityAlertRecord[];
        devices?: ProgrammerDeviceRecord[];
        updates?: SoftwareUpdateRelease[];
        pendingUpdate?: (SoftwareUpdateRelease & { sourceFile?: string; hasStagedAppBundle?: boolean }) | null;
      }>('/api/programmer/console', {
        headers: { Authorization: `Bearer ${programmerToken}` },
      });
      if (!res.ok || !res.data.ok) {
        setError(res.data.error || 'Unable to load Programmer Console.');
        return;
      }
      if (res.data.status) onStatusChangeRef.current(res.data.status);
      if (res.data.analytics) setAnalytics(res.data.analytics);
      setTickets(res.data.tickets || []);
      setAlerts(res.data.alerts || []);
      setDevices(res.data.devices || []);
      setUpdates(res.data.updates || []);
      if (res.data.pendingUpdate) {
        setPendingPkg(res.data.pendingUpdate);
      } else {
        setPendingPkg((prev) => (prev && prev.sourceFile === 'imported' ? prev : null));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error loading Programmer Console.');
    } finally {
      setLoading(false);
    }
  }, [programmerToken]);

  useEffect(() => {
    void loadConsole();
    void refreshAppDirectory();
  }, [loadConsole, refreshAppDirectory]);

  // Auto-select the first Director campus so KPIs show only the selected Director by default
  useEffect(() => {
    const campuses = analytics?.campuses || [];
    if (campuses.length === 0) {
      if (selectedDirectorWsId && selectedDirectorWsId !== '__all__') {
        setSelectedDirectorWsId('');
      }
      return;
    }
    if (!selectedDirectorWsId || (selectedDirectorWsId !== '__all__' && !campuses.some((c) => c.workspaceId === selectedDirectorWsId))) {
      setSelectedDirectorWsId(campuses[0].workspaceId);
    }
  }, [analytics, selectedDirectorWsId]);

  const handleRevealDirectorPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revealTargetWsId) return;
    setRevealBusy(true);
    setRevealError('');
    setRevealedPassword('');
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        password?: string;
        error?: string;
        pinSetupRequired?: boolean;
        refreshedToken?: string;
      }>(
        `/api/programmer/directors/${encodeURIComponent(revealTargetWsId)}/reveal-password`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${programmerToken}`,
          },
          body: JSON.stringify({ programmerPin: revealProgPw, deviceId }),
        }
      );
      if (res.data.refreshedToken && res.data.refreshedToken !== programmerToken) {
        onTokenRefreshed?.(res.data.refreshedToken);
      }
      if (!res.ok || !res.data.ok || !res.data.password) {
        if (res.data.pinSetupRequired) focusPinSetupCard();
        setRevealError(res.data.error || 'Could not verify 4-digit Programmer PIN or retrieve Director password.');
        return;
      }
      setRevealedPassword(res.data.password);
      setRevealProgPw('');
    } catch (err) {
      setRevealError(err instanceof Error ? err.message : 'Unable to reveal password.');
    } finally {
      setRevealBusy(false);
    }
  };

  const handleDeleteDirectorAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTargetWsId) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        db?: AcademyDB;
        workspaces?: Record<string, AcademyDB>;
        activeWorkspaceId?: string;
      }>(`/api/programmer/directors/${encodeURIComponent(deleteTargetWsId)}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({ directorPassword: deleteDirPw }),
      });
      if (!res.ok || !res.data.ok) {
        setDeleteError(res.data.error || 'Could not delete Director account.');
        return;
      }
      onWorkspaceMutated({ db: res.data.db, workspaces: res.data.workspaces });
      setInfo(`Deleted Director workspace "${deleteTargetWsId}" after Director password verification.`);
      if (selectedDirectorWsId === deleteTargetWsId) setSelectedDirectorWsId('');
      setDeleteTargetWsId('');
      setDeleteDirPw('');
      await loadConsole();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete Director account.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleExportDirectorsCsv = () => {
    const campuses = analytics?.campuses || [];
    if (campuses.length === 0) return;
    const headers = ['Workspace ID', 'Academy', 'Director', 'Username', 'Level', 'Students', 'Today Fees', 'Year Fees', 'Expenses', 'Net Balance', 'Pending Dues', 'Status'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = campuses.map((c) => [
      c.workspaceId,
      c.academyName,
      c.directorName,
      c.directorUsername,
      c.institutionLevel,
      c.totalStudents,
      c.todayFeesCollected,
      c.yearlyFeesCollected,
      c.yearlyExpenses,
      c.yearlyNetBalance,
      c.pendingDues,
      c.disabled ? 'Blocked' : c.locked ? 'Locked' : 'Allowed',
    ]);
    const csv = [headers, ...rows].map((r) => r.map(esc).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bfa-directors-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleEnrollDirectorFingerprint = async () => {
    setError('');
    const candidateName = dirName.trim() || 'New Director';
    const candidateUser = dirUsername.trim().toLowerCase() || `dir_${Date.now().toString(36)}`;
    const res = await enrollStrictBiometricProfile({
      entityType: 'director',
      entityId: `USR-DIR-${candidateUser}`,
      displayName: candidateName,
      roleLabel: 'Director',
    });
    setDirBioProfile(res.profile);
    setInfo(res.message);
  };

  const handleCreateDirector = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setCreatingDir(true);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        workspaceId?: string;
        db?: AcademyDB;
        workspaces?: Record<string, AcademyDB>;
        activeWorkspaceId?: string;
      }>('/api/programmer/directors', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({
          academyName: dirAcademy,
          directorName: dirName,
          username: dirUsername,
          phone: dirPhone,
          password: dirPassword,
          institutionLevel: dirLevel,
          biometricProfile: dirBioProfile,
        }),
      });
      if (!res.ok || !res.data.ok || !res.data.workspaces || !res.data.db || !res.data.workspaceId) {
        setError(res.data.error || 'Could not create Director account.');
        return;
      }
      onWorkspaceCreated({
        workspaceId: res.data.workspaceId,
        db: res.data.db,
        workspaces: res.data.workspaces,
        activeWorkspaceId: res.data.activeWorkspaceId || res.data.workspaceId,
      });
      setInfo(
        `Created Director account "${dirUsername}" for ${dirAcademy} (${INSTITUTION_LEVEL_META[dirLevel].label})${
          dirBioProfile ? ' with enrolled fingerprint' : ''
        }.`
      );
      setDirAcademy('');
      setDirName('');
      setDirUsername('');
      setDirPhone('');
      setDirPassword('');
      setDirBioProfile(null);
      await loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create Director account.');
    } finally {
      setCreatingDir(false);
    }
  };

  const handleToggleDirector = async (wsId: string, currentlyDisabled: boolean) => {
    setError('');
    setInfo('');
    try {
      const res = await programmerApiFetch<{ ok?: boolean; error?: string; disabled?: boolean }>(
        `/api/programmer/directors/${encodeURIComponent(wsId)}/toggle`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${programmerToken}`,
          },
          body: JSON.stringify({ disabled: !currentlyDisabled }),
        }
      );
      if (!res.ok || !res.data.ok) {
        setError(res.data.error || 'Failed to toggle Director login.');
        return;
      }
      setInfo(`Director login ${res.data.disabled ? 'DISABLED' : 'ENABLED'} for workspace ${wsId}.`);
      await loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle Director login.');
    }
  };

  const handleToggleUpdatesAccess = async (wsId: string, currentlyAllowed: boolean) => {
    setError('');
    setInfo('');
    setTogglingUpdatesWsId(wsId);
    const desiredAllowed = !currentlyAllowed;
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        updatesAllowed?: boolean;
        updateAllowedWorkspaceIds?: Record<string, boolean>;
      }>(`/api/programmer/directors/${encodeURIComponent(wsId)}/updates-access`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({ updatesAllowed: desiredAllowed }),
      });
      if (!res.ok || !res.data.ok) {
        setError(res.data.error || 'Failed to change Director Updates permission.');
        return;
      }
      const nextAllowed = typeof res.data.updatesAllowed === 'boolean' ? res.data.updatesAllowed : desiredAllowed;
      // Immediately reflect the new permission in the table and Programmer status
      setAnalytics((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          campuses: prev.campuses.map((c) =>
            c.workspaceId === wsId ? { ...c, updatesAllowed: nextAllowed } : c
          ),
        };
      });
      if (status && res.data.updateAllowedWorkspaceIds) {
        onStatusChangeRef.current({
          ...status,
          updateAllowedWorkspaceIds: res.data.updateAllowedWorkspaceIds,
        });
      }
      setInfo(
        nextAllowed
          ? `Updates ALLOWED for ${wsId} — this Director can now enter their own Director login password to install updates.`
          : `Updates BLOCKED for ${wsId} — installing updates now requires the Programmer Master Password.`
      );
      void loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change Director Updates permission.');
    } finally {
      setTogglingUpdatesWsId('');
    }
  };

  const handleChangeDirectorLevel = async (wsId: string, nextLevel: InstitutionLevel) => {
    setError('');
    setInfo('');
    setUpdatingLevelWsId(wsId);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        institutionLevel?: InstitutionLevel;
        db?: AcademyDB;
        workspaces?: Record<string, AcademyDB>;
      }>(`/api/programmer/directors/${encodeURIComponent(wsId)}/level`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({ institutionLevel: nextLevel }),
      });
      if (!res.ok || !res.data.ok) {
        setError(res.data.error || 'Failed to update Director education level.');
        return;
      }
      if (res.data.db || res.data.workspaces) {
        onWorkspaceMutated({ db: res.data.db, workspaces: res.data.workspaces });
      }
      setInfo(
        `Updated Director level scope to ${INSTITUTION_LEVEL_META[nextLevel].label}. ${
          nextLevel === 'all'
            ? 'Director can now switch freely between School, College, University, and All Levels in the sidebar.'
            : `Director account is now restricted strictly to ${INSTITUTION_LEVEL_META[nextLevel].shortLabel}.`
        }`
      );
      await loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update Director education level.');
    } finally {
      setUpdatingLevelWsId('');
    }
  };

  const handleResolveOtpTicket = async (ticketId: string) => {
    setError('');
    setInfo('');
    const otp = (ticketOtpMap[ticketId] || '').trim();
    const newPassword = ticketNewPwMap[ticketId] || '';
    if (!otp || !newPassword) {
      setError('Enter the single-use OTP and a new Director password (8+ chars with letters & numbers).');
      return;
    }
    setResolvingTicketId(ticketId);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        db?: AcademyDB;
        workspaces?: Record<string, AcademyDB>;
      }>('/api/director-reset-ticket/resolve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({ ticketId, otp, newPassword }),
      });
      if (!res.ok || !res.data.ok) {
        setError(res.data.error || 'Failed to verify OTP ticket.');
        return;
      }
      onWorkspaceMutated({ db: res.data.db, workspaces: res.data.workspaces });
      setTicketOtpMap((prev) => ({ ...prev, [ticketId]: '' }));
      setTicketNewPwMap((prev) => ({ ...prev, [ticketId]: '' }));
      setInfo('Director password updated, OTP expired permanently, and Director account unlocked.');
      await loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resolve OTP ticket.');
    } finally {
      setResolvingTicketId('');
    }
  };

  const handleImportManifestFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    suppressBlurLockUntilRef.current = 0;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setInfo('');
    if (file.size > 256 * 1024) {
      setError('Update manifest file is too large (max 256 KB).');
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const checked = validateUpdateManifest(parsed);
      if (checked.ok === false) {
        setError(checked.error);
        return;
      }
      setPendingPkg({ ...checked.manifest, sourceFile: 'imported' });
      setInfo(`Loaded update package "${checked.manifest.title}" (v${checked.manifest.version}). Enter your 4-digit Programmer PIN below to approve & broadcast online.`);
    } catch {
      setError('Could not read update JSON file. Select updates/latest-update.json created by the update script.');
    }
  };

  const handleDetectAiStudioChanges = async () => {
    setError('');
    setInfo('');
    setLastScanSummary('');
    setDetectingUpdate(true);
    setDetectStepLabel(`Scanning ${aiStudioSourceUrls.length || 1} AI Studio chat(s)...`);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        alreadyPackaged?: boolean;
        downloadedToPc?: boolean;
        changedFiles?: string[];
        checkedUrls?: string[];
        reachableUrls?: string[];
        failedUrls?: Array<{ url: string; reason: string }>;
        matchedSourceUrl?: string;
        detectedPackage?: SoftwareUpdateRelease & {
          sourceFile?: string;
          sourceUrl?: string;
          hasStagedAppBundle?: boolean;
        };
      }>('/api/programmer/detect-aistudio-changes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({
          sourceUrl: aiStudioSourceUrls[0] || DEFAULT_AI_STUDIO_SOURCE_URL,
          sourceUrls: aiStudioSourceUrls,
        }),
      });
      if (!res.ok || !res.data.ok || !res.data.detectedPackage) {
        setError(res.data.error || 'Could not detect AI Studio changes.');
        return;
      }
      setDetectStepLabel('Downloading update package to your PC...');
      const pkg = res.data.detectedPackage;
      const matchedFrom = pkg.sourceUrl || res.data.matchedSourceUrl || '';
      const checkedCount = res.data.checkedUrls?.length ?? aiStudioSourceUrls.length;
      const failedCount = res.data.failedUrls?.length ?? 0;
      setPendingPkg({
        ...pkg,
        sourceUrl: matchedFrom,
        sourceFile: pkg.sourceFile || 'aistudio-detector',
      });
      if (pkg.hasStagedAppBundle) {
        setRestartReadyVersion(pkg.version);
      }
      const scanNote = `Checked ${checkedCount} linked AI Studio chat(s)${
        failedCount > 0 ? ` (${failedCount} unreachable)` : ''
      }${matchedFrom && matchedFrom !== 'local-workspace' ? ` · Newest from ${matchedFrom}` : ''}.`;
      setLastScanSummary(scanNote);
      setInfo(
        `Detected ${pkg.changedFiles?.length || pkg.details?.length || 1} update change(s) and downloaded "${pkg.title}" (v${pkg.version}) to your PC. ${scanNote}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to detect AI Studio changes.');
    } finally {
      setDetectingUpdate(false);
      setDetectStepLabel('');
    }
  };

  const handleDownloadPendingJson = () => {
    if (!pendingPkg) return;
    try {
      const blob = new Blob([JSON.stringify(pendingPkg, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smartcampus-update-v${pendingPkg.version}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      // non-fatal
    }
  };

  const handleSendDirectorNotification = async () => {
    if (!pendingPkg) {
      setError('Click "Detect AI Studio Changes & Download Update" first to prepare the update notification.');
      return;
    }
    setError('');
    setInfo('');
    setSendingDirectorNotify(true);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        release?: SoftwareUpdateRelease;
        appBundleApplied?: boolean;
        lockedByDefault?: boolean;
      }>('/api/programmer/broadcast-director-update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({
          manifest: pendingPkg,
          lockDirectorsByDefault,
        }),
      });
      if (!res.ok || !res.data.ok || !res.data.release) {
        setError(res.data.error || 'Could not send update notification to Directors.');
        return;
      }
      const released = res.data.release;
      const appliedCode = Boolean(res.data.appBundleApplied);
      setPendingPkg(null);
      setPendingPkgPw('');
      if (appliedCode) {
        setRestartReadyVersion(released.version);
      }

      let cloudNote = '';
      try {
        const bc = await publishUpdateToCloud(released);
        cloudNote = bc.broadcasted
          ? ' Online devices notified automatically!'
          : ` ${bc.reason || 'Saved for all local Directors.'}`;
      } catch (bcErr) {
        cloudNote = ` Local Directors notified; online broadcast pending (${bcErr instanceof Error ? bcErr.message : 'offline'}).`;
      }

      setInfo(
        `Sent "${released.title}" (v${released.version}) notification to all Directors.${
          res.data.lockedByDefault
            ? ' Directors are locked by default — click "Allow" in the Director Directory when you want a Director to enter their Director Password and install.'
            : ''
        }${cloudNote}`
      );
      await loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send Director update notification.');
    } finally {
      setSendingDirectorNotify(false);
    }
  };

  const handleApprovePendingPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingPkg) return;
    setError('');
    setInfo('');
    if (pendingPkgPw.length !== 4) {
      if (!hasQuickPin) focusPinSetupCard();
      setError(
        hasQuickPin
          ? 'Enter your 4-digit Programmer PIN to approve and release this update package.'
          : 'Set up your 4-digit Programmer PIN first before approving updates.'
      );
      return;
    }
    setApprovingPkg(true);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        pinSetupRequired?: boolean;
        release?: SoftwareUpdateRelease;
        appBundleApplied?: boolean;
      }>('/api/programmer/approve-pending-update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({
          programmerPin: pendingPkgPw,
          manifest: pendingPkg,
        }),
      });
      if (!res.ok || !res.data.ok || !res.data.release) {
        if (res.data.pinSetupRequired) focusPinSetupCard();
        setError(res.data.error || 'Could not approve update package.');
        return;
      }
      const approvedRel = res.data.release;
      const appliedCode = Boolean(res.data.appBundleApplied);
      setPendingPkg(null);
      setPendingPkgPw('');
      if (appliedCode) {
        setRestartReadyVersion(approvedRel.version);
      }

      let cloudNote = '';
      try {
        const bc = await publishUpdateToCloud(approvedRel);
        cloudNote = bc.broadcasted
          ? ' Automatically broadcast online to all connected devices!'
          : ` ${bc.reason || 'Saved on this laptop.'}`;
      } catch (bcErr) {
        cloudNote = ` Saved locally; online broadcast failed (${bcErr instanceof Error ? bcErr.message : 'retry when online'}).`;
      }

      setInfo(
        `Approved "${approvedRel.title}" (v${approvedRel.version}).${
          appliedCode ? ' New software code installed on this laptop — click Restart App Now to load it!' : ''
        }${cloudNote}`
      );
      await loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve pending update.');
    } finally {
      setApprovingPkg(false);
    }
  };

  const handleBroadcastExistingOnline = async (rel: SoftwareUpdateRelease) => {
    setError('');
    setInfo('');
    setBroadcastingId(rel.id);
    try {
      const bc = await publishUpdateToCloud(rel);
      if (bc.broadcasted) {
        setInfo(`Broadcast "${rel.title}" (v${rel.version}) online — all connected devices will now show the update notification.`);
      } else {
        setError(bc.reason || 'Could not broadcast online right now.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Online broadcast failed.');
    } finally {
      setBroadcastingId('');
    }
  };

  const handlePublishUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setPublishingUpd(true);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        release?: SoftwareUpdateRelease;
      }>('/api/updates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${programmerToken}`,
        },
        body: JSON.stringify({
          version: updVersion,
          date: updDate,
          title: updTitle,
          featureKey: updFeatureKey || updTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
          summary: updSummary,
          details: updDetails,
        }),
      });
      if (!res.ok || !res.data.ok) {
        setError(res.data.error || 'Unable to publish software update.');
        return;
      }
      let cloudMsg = ' LAN / local devices on your laptop will receive the notification.';
      if (res.data.release) {
        try {
          const bc = await publishUpdateToCloud(res.data.release);
          cloudMsg = bc.broadcasted
            ? ' Automatically broadcast online to all connected devices!'
            : ` ${bc.reason || ''}`;
        } catch {
          cloudMsg = ' Saved locally — use "Send Online" once connected to internet.';
        }
      }
      setInfo(`Published update "${updTitle}" (v${updVersion}).${cloudMsg}`);
      setUpdTitle('');
      setUpdFeatureKey('');
      setUpdSummary('');
      setUpdDetails('');
      await loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish software update.');
    } finally {
      setPublishingUpd(false);
    }
  };

  const handleUpdateProgrammerPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (progCurPw.length !== 4) {
      if (!hasQuickPin) focusPinSetupCard();
      setError(
        hasQuickPin
          ? 'Enter your 4-digit Programmer PIN to update phone or alert settings.'
          : 'Set up your 4-digit Programmer PIN first before changing phone settings.'
      );
      return;
    }
    setSavingPhone(true);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        pinSetupRequired?: boolean;
        status?: ProgrammerStatusPublic;
      }>(
        '/api/programmer/phone',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${programmerToken}`,
          },
          body: JSON.stringify({
            programmerPin: progCurPw,
            ...(progPhone.trim() ? { phone: progPhone.trim() } : {}),
            ...(progNtfy.trim() ? { ntfyTopic: progNtfy.trim() } : {}),
            ...(progTgBot.trim() || progTgChat.trim()
              ? { telegramBotToken: progTgBot.trim(), telegramChatId: progTgChat.trim() }
              : {}),
          }),
        }
      );
      if (!res.ok || !res.data.ok) {
        if (res.data.pinSetupRequired) focusPinSetupCard();
        setError(res.data.error || 'Could not update Programmer phone settings.');
        return;
      }
      if (res.data.status) onStatusChange(res.data.status);
      setProgCurPw('');
      setInfo('Programmer phone / alert channel updated cleanly.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update Programmer phone settings.');
    } finally {
      setSavingPhone(false);
    }
  };

  const handleRequestProgrammerOtp = async () => {
    setError('');
    setInfo('');
    setProgPassBusy(true);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        challengeId?: string;
        maskedPhone?: string;
        otpPreviewForOwnerDevice?: string;
      }>('/api/programmer/password/request-otp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${programmerToken}` },
      });
      if (!res.ok || !res.data.ok || !res.data.challengeId) {
        setError(res.data.error || 'Unable to dispatch Programmer OTP.');
        return;
      }
      setProgOtpChallengeId(res.data.challengeId);
      setProgOtpPreview(res.data.otpPreviewForOwnerDevice || '');
      setInfo(`Programmer password change OTP dispatched to ${res.data.maskedPhone || 'registered phone'}.`);
      await loadConsole();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to dispatch Programmer OTP.');
    } finally {
      setProgPassBusy(false);
    }
  };

  const handleVerifyChangeProgrammerPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setProgPassBusy(true);
    try {
      const res = await programmerApiFetch<{ ok?: boolean; error?: string }>(
        '/api/programmer/password/verify-change',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${programmerToken}`,
          },
          body: JSON.stringify({
            challengeId: progOtpChallengeId,
            otp: progOtpInput,
            newPassword: progNewPass,
          }),
        }
      );
      if (!res.ok || !res.data.ok) {
        setError(res.data.error || 'Unable to change Programmer password.');
        return;
      }
      setProgOtpChallengeId('');
      setProgOtpPreview('');
      setProgOtpInput('');
      setProgNewPass('');
      setInfo('Programmer Master Password changed after single-use phone OTP verification.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change Programmer password.');
    } finally {
      setProgPassBusy(false);
    }
  };

  const pendingTickets = tickets.filter((t) => t.status === 'pending');
  const campuses = analytics?.campuses || [];
  const reconciledDirectory = reconcileProgrammerDirectorDirectory({
    campuses,
    onlineDirectory,
    filter: dirModeFilter,
    search: directorSearch,
  });
  const visibleDirectorCount =
    reconciledDirectory.rows.length + reconciledDirectory.cloudOnlyEntries.length;
  const selectedCampus =
    selectedDirectorWsId && selectedDirectorWsId !== '__all__'
      ? campuses.find((c) => c.workspaceId === selectedDirectorWsId) || null
      : null;
  const phoneAlertCount = alerts.filter((a) => a.kind === 'phone-change-request').length;
  const displayedAlerts =
    alertFilter === 'phone-change-request'
      ? alerts.filter((a) => a.kind === 'phone-change-request')
      : alerts;

  const kpiStudents = selectedCampus ? selectedCampus.totalStudents : analytics?.totalStudents ?? 0;
  const kpiTodayFees = selectedCampus ? selectedCampus.todayFeesCollected : analytics?.todayFeesCollected ?? 0;
  const kpiYearFees = selectedCampus ? selectedCampus.yearlyFeesCollected : analytics?.yearlyFeesCollected ?? 0;
  const kpiExpenses = selectedCampus ? selectedCampus.yearlyExpenses : analytics?.yearlyExpenses ?? 0;
  const kpiNet = selectedCampus ? selectedCampus.yearlyNetBalance : analytics?.yearlyNetBalance ?? 0;
  const kpiPending = selectedCampus ? selectedCampus.pendingDues : analytics?.totalPendingDues ?? 0;

  return (
    <div className="space-y-6" data-testid="programmer-console">
      {pinLocked && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/95 p-4 backdrop-blur-xl"
          data-testid="programmer-pin-lock-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="programmer-pin-lock-title"
        >
          <form
            onSubmit={handleUnlockProgrammerPin}
            className="w-full max-w-sm rounded-2xl border border-indigo-400/30 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex flex-col items-center text-center gap-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md">
                <Lock className="h-6 w-6" />
              </div>
              <h2 id="programmer-pin-lock-title" className="text-lg font-bold text-slate-900">
                Programmer Area Locked
              </h2>
              <p className="text-xs text-slate-500">
                Enter your 4-digit Programmer PIN to resume. This lock only activates when you are inside the Programmer Console.
              </p>
            </div>
            {unlockError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-center text-xs font-semibold text-red-700">
                {unlockError}
              </div>
            )}
            <input
              ref={unlockInputRef}
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={4}
              value={unlockPin}
              onChange={(e) => setUnlockPin(normalizePinInput(e.target.value))}
              placeholder="••••"
              aria-label="4-digit Programmer PIN"
              data-testid="programmer-pin-unlock-input"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-center font-mono-num text-2xl font-bold tracking-[0.65em] text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
            <button
              type="submit"
              disabled={unlockBusy || unlockPin.length !== 4}
              data-testid="programmer-pin-unlock-btn"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:bg-slate-300"
            >
              <Unlock className="h-4 w-4" />
              {unlockBusy ? 'Verifying...' : 'Unlock Programmer Area'}
            </button>
            {onSignOutProgrammer && (
              <button
                type="button"
                onClick={() => {
                  setPinLocked(false);
                  setUnlockPin('');
                  setUnlockError('');
                  onSignOutProgrammer();
                }}
                className="w-full rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Sign Out (Use Master Password Later)
              </button>
            )}
          </form>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
            <ShieldCheck className="h-4 w-4" />
            Master Governance Console · Owner Device ID <span className="font-mono-num">{deviceId.slice(0, 12)}</span>
          </div>
          <h1 className="mt-1 text-xl font-bold text-slate-900">Programmer Control &amp; Director Analytics</h1>
          <p className="text-xs text-slate-500">
            Master Password is only needed at sign-in. Inside the console, every protected action and return-from-minimize unlock uses your 4-digit PIN.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasQuickPin && (
            <button
              type="button"
              onClick={() => {
                setUnlockPin('');
                setUnlockError('');
                setRevealedPassword('');
                setPinLocked(true);
              }}
              data-testid="programmer-lock-pin-now-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Lock with PIN
            </button>
          )}
          <button
            type="button"
            onClick={handleExportDirectorsCsv}
            disabled={campuses.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void loadConsole()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Console
          </button>
          {onSignOutProgrammer && (
            <button
              type="button"
              onClick={onSignOutProgrammer}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock Programmer Session
            </button>
          )}
        </div>
      </div>

      {/* 4-Digit Quick PIN Setup / Management Card */}
      <div
        ref={pinSetupCardRef}
        data-testid="programmer-pin-setup-card"
        className={`rounded-xl border p-4 transition-colors ${
          !hasQuickPin
            ? 'border-amber-300 bg-amber-50/80'
            : 'border-emerald-200 bg-emerald-50/60'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${hasQuickPin ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'}`}>
              <KeyRound className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900">
                {hasQuickPin
                  ? '4-Digit Programmer PIN Active'
                  : 'Set Up Your 4-Digit Programmer PIN (Required)'}
              </div>
              <p className="text-[11px] text-slate-600">
                {hasQuickPin
                  ? 'Replaces Master Password for all actions inside Programmer Console and auto-locks when you minimize or switch apps while here.'
                  : 'Set a 4-digit PIN once. After setup, every password prompt inside Programmer Console and returning from another app will ask for this PIN.'}
              </p>
            </div>
          </div>
          {hasQuickPin && (
            <button
              type="button"
              onClick={() => {
                setPinSetupError('');
                setPinSetupSuccess('');
                setShowPinSetupCard((v) => !v);
              }}
              data-testid="toggle-change-pin-btn"
              className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
            >
              {showPinSetupCard ? 'Hide' : 'Change PIN'}
            </button>
          )}
        </div>

        {pinSetupSuccess && (
          <div role="status" className="mt-3 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800">
            {pinSetupSuccess}
          </div>
        )}
        {pinSetupError && (
          <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700">
            {pinSetupError}
          </div>
        )}

        {(!hasQuickPin || showPinSetupCard) && (
          <form
            onSubmit={handleSetupProgrammerPin}
            className={`mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 items-end ${
              hasQuickPin ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
            }`}
          >
            {hasQuickPin && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-slate-700">
                    {pinSetupUseMaster ? 'Master Password' : 'Current 4-Digit PIN'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setPinSetupUseMaster((v) => !v);
                      setPinSetupCurrent('');
                      setPinSetupMasterPw('');
                    }}
                    className="text-[10px] font-semibold text-indigo-700 hover:underline"
                  >
                    {pinSetupUseMaster ? 'Use PIN' : 'Forgot PIN?'}
                  </button>
                </div>
                {pinSetupUseMaster ? (
                  <SecretPasswordInput
                    required
                    value={pinSetupMasterPw}
                    onChange={(e) => setPinSetupMasterPw(e.target.value)}
                    placeholder="Programmer Master Password"
                    toggleLabelPrefix="Master password"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  />
                ) : (
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={pinSetupCurrent}
                    onChange={(e) => setPinSetupCurrent(normalizePinInput(e.target.value))}
                    placeholder="Current PIN"
                    data-testid="pin-setup-current-input"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono-num text-xs tracking-[0.35em]"
                  />
                )}
              </div>
            )}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-700">New 4-Digit PIN</label>
              <input
                required
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinSetupNew}
                onChange={(e) => setPinSetupNew(normalizePinInput(e.target.value))}
                placeholder="e.g. 4829"
                data-testid="pin-setup-new-input"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono-num text-xs tracking-[0.35em]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-700">Confirm 4-Digit PIN</label>
              <input
                required
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinSetupConfirm}
                onChange={(e) => setPinSetupConfirm(normalizePinInput(e.target.value))}
                placeholder="Re-enter 4 digits"
                data-testid="pin-setup-confirm-input"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono-num text-xs tracking-[0.35em]"
              />
            </div>
            <button
              type="submit"
              disabled={pinSetupBusy}
              data-testid="pin-setup-save-btn"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:bg-slate-300 whitespace-nowrap"
            >
              {pinSetupBusy ? 'Saving...' : hasQuickPin ? 'Update 4-Digit PIN' : 'Save 4-Digit PIN'}
            </button>
          </form>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {info && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          {info}
        </div>
      )}

      {/* Selected Director Scope Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3">
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wide text-indigo-800">
            Showing Metrics For
          </div>
          <div className="text-sm font-bold text-slate-900 truncate" data-testid="programmer-selected-director-label">
            {selectedCampus
              ? `${selectedCampus.academyName} — ${selectedCampus.directorName} (${selectedCampus.directorUsername})`
              : `All Campuses Combined (${analytics?.totalWorkspaces || 0})`}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SmartSelect
            aria-label="Select Director to inspect metrics"
            data-testid="programmer-director-scope-select"
            value={selectedDirectorWsId}
            onChange={(e) => setSelectedDirectorWsId(e.target.value)}
            className="rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
          >
            {campuses.map((c) => (
              <option key={c.workspaceId} value={c.workspaceId}>
                [{c.disabled ? 'Blocked' : 'Allowed'}] {c.academyName} — {c.directorName}
              </option>
            ))}
            <option value="__all__">All Campuses Combined ({campuses.length})</option>
          </SmartSelect>
        </div>
      </div>

      {/* Selected Director (or Combined) KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5" data-testid="programmer-global-analytics">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {selectedCampus ? 'Director Students' : 'Total Students Entered'}
          </div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-slate-900">
            {analytics ? kpiStudents : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {selectedCampus ? `Level: ${selectedCampus.institutionLevel}` : `Across ${analytics?.totalWorkspaces || 0} campus(es)`}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Fees Today ({analytics?.todayDate || 'Today'})</div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-emerald-700">
            {analytics ? formatMoney(kpiTodayFees) : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {selectedCampus ? 'Selected campus receipts' : 'All campuses receipts'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">{analytics?.year || new Date().getFullYear()} Collected Fees</div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-blue-700">
            {analytics ? formatMoney(kpiYearFees) : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Full-year revenue total</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Full-Year Expenses</div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-amber-700">
            {analytics ? formatMoney(kpiExpenses) : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Net Balance: {analytics ? formatMoney(kpiNet) : '—'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Pending Fee Dues</div>
          <div className="mt-1 font-mono-num text-2xl font-bold text-red-600">
            {analytics ? formatMoney(kpiPending) : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {selectedCampus ? selectedCampus.academyName : 'All workspaces combined'}
          </div>
        </div>
      </div>

      {/* Pending 5-Day Director OTP Requests */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Director Password Change Requests (5-Day Single-Use OTP)</h2>
            <p className="text-xs text-slate-500">
              When a Director clicks Password Change, their account locks immediately until you enter the OTP below and assign a new password (or 5 days pass).
            </p>
          </div>
          <span className="font-mono-num text-xs font-bold text-amber-700">
            {pendingTickets.length} pending
          </span>
        </div>

        {tickets.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-xs text-slate-500">
            No Director password-change OTP requests recorded yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {tickets.slice(0, 12).map((t) => (
              <div
                key={t.id}
                data-testid={`otp-ticket-${t.id}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-900">
                    {t.academyName} Director ({t.directorUsername}) wants to change password
                  </div>
                  <div className="font-mono-num text-[11px] font-semibold text-slate-600">
                    Status: <strong className={t.status === 'pending' ? 'text-amber-700' : t.status === 'used' ? 'text-emerald-700' : 'text-slate-500'}>{t.status.toUpperCase()}</strong>
                    {' · '}Expires {new Date(t.expiresAt).toLocaleDateString()}
                  </div>
                </div>
                {t.status === 'pending' && (
                  <>
                    {t.otpPreview && (
                      <div className="font-mono-num text-xs font-semibold text-indigo-800">
                        Device Alert OTP: <span data-testid={`ticket-otp-preview-${t.id}`}>{t.otpPreview}</span> (Single-use · auto-expires after 5 days)
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <SmartInput
                        type="text"
                        value={ticketOtpMap[t.id] || ''}
                        onChange={(e) => setTicketOtpMap((m) => ({ ...m, [t.id]: e.target.value }))}
                        placeholder="Enter 6-Digit OTP"
                        aria-label={`OTP for ${t.academyName}`}
                        data-testid={`ticket-otp-input-${t.id}`}
                        className="w-40 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                      />
                      <SecretPasswordInput
                        value={ticketNewPwMap[t.id] || ''}
                        onChange={(e) => setTicketNewPwMap((m) => ({ ...m, [t.id]: e.target.value }))}
                        placeholder="New Director Password (8+ chars)"
                        aria-label={`New password for ${t.academyName}`}
                        toggleLabelPrefix="new Director password"
                        data-testid={`ticket-newpw-input-${t.id}`}
                        containerClassName="min-w-[210px] flex-1"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={resolvingTicketId === t.id}
                        onClick={() => void handleResolveOtpTicket(t.id)}
                        data-testid={`resolve-ticket-btn-${t.id}`}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300 whitespace-nowrap"
                      >
                        {resolvingTicketId === t.id ? 'Updating...' : 'Verify OTP & Unlock Director'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create New Director Account + Director Directory */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form onSubmit={handleCreateDirector} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3.5 lg:col-span-5">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900">
            <PlusCircle className="h-4 w-4 text-blue-600" />
            Create Director Account (Programmer Only)
          </div>
          <p className="text-xs text-slate-500">
            Directors cannot self-register on user devices. Create Director workspaces at any level with optional fingerprint login.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="progDirAcademy" className="mb-1 block text-xs font-semibold text-slate-700">
                Academy / Institution Name *
              </label>
              <SmartInput
                id="progDirAcademy"
                value={dirAcademy}
                onChange={(e) => setDirAcademy(e.target.value)}
                required
                placeholder="e.g. Swat Model School"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="progDirName" className="mb-1 block text-xs font-semibold text-slate-700">
                Director Full Name *
              </label>
              <SmartInput
                id="progDirName"
                value={dirName}
                onChange={(e) => setDirName(e.target.value)}
                required
                placeholder="e.g. Tariq Mehmood"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="progDirUser" className="mb-1 block text-xs font-semibold text-slate-700">
                Director Username *
              </label>
              <SmartInput
                id="progDirUser"
                value={dirUsername}
                onChange={(e) => setDirUsername(e.target.value)}
                required
                placeholder="e.g. swat_dir"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label htmlFor="progDirPhone" className="mb-1 block text-xs font-semibold text-slate-700">
                Director Phone Number
              </label>
              <SmartInput
                id="progDirPhone"
                type="tel"
                value={dirPhone}
                onChange={(e) => setDirPhone(e.target.value)}
                placeholder="03xx-xxxxxxx"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="progDirLevel" className="mb-1 block text-xs font-semibold text-slate-700">
                Education Level Scope *
              </label>
              <SmartSelect
                id="progDirLevel"
                value={dirLevel}
                onChange={(e) => setDirLevel(e.target.value as InstitutionLevel)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                {(['all', 'school', 'college', 'university'] as InstitutionLevel[]).map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {INSTITUTION_LEVEL_META[lvl].label} — {INSTITUTION_LEVEL_META[lvl].shortLabel}
                  </option>
                ))}
              </SmartSelect>
            </div>
            <div className="sm:col-span-2">
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="progDirPass" className="text-xs font-semibold text-slate-700">
                  Director Password *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setDirPassword(generateStrongPassword(10));
                    setShowDirPw(true);
                  }}
                  className="text-[11px] font-semibold text-blue-700 hover:underline"
                >
                  Generate Strong
                </button>
              </div>
              <div className="relative">
                <input
                  id="progDirPass"
                  type={showDirPw ? 'text' : 'password'}
                  value={dirPassword}
                  onChange={(e) => setDirPassword(e.target.value)}
                  required
                  placeholder="Min 8 chars, letters + numbers"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-9 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowDirPw((v) => !v)}
                  aria-label="Toggle director password visibility"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500"
                >
                  {showDirPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="text-slate-700">
              {dirBioProfile ? `Fingerprint attached (${dirBioProfile.method})` : 'Optional Director Fingerprint'}
            </span>
            <button
              type="button"
              onClick={() => void handleEnrollDirectorFingerprint()}
              data-testid="prog-enroll-director-fp-btn"
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 whitespace-nowrap"
            >
              <Fingerprint className="h-3.5 w-3.5" />
              {dirBioProfile ? 'Re-Enroll Fingerprint' : 'Enroll Fingerprint'}
            </button>
          </div>

          <button
            type="submit"
            disabled={creatingDir}
            data-testid="prog-create-director-btn"
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700 disabled:bg-slate-300"
          >
            <PlusCircle className="h-4 w-4" />
            {creatingDir ? 'Creating Director Account...' : 'Create Director Account'}
          </button>
        </form>

        {/* Director Directory & Access Control */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Users className="h-4 w-4 text-blue-600" />
                Director Directory, Login &amp; Update Permission Control
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                  <Cloud className="h-3 w-3" />
                  {reconciledDirectory.onlineCount} Online in App Directory
                </span>
                <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                  <CloudOff className="h-3 w-3" />
                  {reconciledDirectory.offlineCount} Offline (Local Only)
                </span>
                {reconciledDirectory.cloudOnlyCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-semibold text-blue-800">
                    {reconciledDirectory.cloudOnlyCount} Cloud-Only Online
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div
                className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5"
                role="group"
                aria-label="Filter directors by App Directory status"
              >
                {(
                  [
                    { mode: 'all' as const, label: 'All', count: reconciledDirectory.totalCount },
                    { mode: 'online' as const, label: 'Online', count: reconciledDirectory.onlineCount },
                    { mode: 'offline' as const, label: 'Offline', count: reconciledDirectory.offlineCount },
                  ]
                ).map((item) => {
                  const active = dirModeFilter === item.mode;
                  return (
                    <button
                      key={item.mode}
                      type="button"
                      data-testid={`prog-dir-filter-${item.mode}`}
                      onClick={() => setDirModeFilter(item.mode)}
                      className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? item.mode === 'online'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : item.mode === 'offline'
                            ? 'bg-slate-700 text-white shadow-xs'
                            : 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {item.label} ({item.count})
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                data-testid="prog-refresh-app-dir-btn"
                disabled={dirSyncLoading}
                onClick={() => void refreshAppDirectory()}
                title="Refresh Online & Offline App Directory status from Cloud"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`h-3 w-3 ${dirSyncLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  value={directorSearch}
                  onChange={(e) => setDirectorSearch(e.target.value)}
                  placeholder="Search directors..."
                  className="w-36 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>
              <span className="font-mono-num text-xs text-slate-500">
                {visibleDirectorCount}/{reconciledDirectory.totalCount}
              </span>
            </div>
          </div>
          {dirSyncStatusMsg && (
            <div className="text-[11px] text-slate-500">{dirSyncStatusMsg}</div>
          )}
          <div className="rounded-lg border border-amber-200 bg-amber-50/75 px-3 py-2 text-[11px] leading-relaxed text-amber-950">
            <strong>App Directory Status:</strong> <strong>Online</strong> directors appear in the mobile app&rsquo;s <strong>Online</strong> tab even when this desktop app is closed. <strong>Offline</strong> directors exist only locally on this computer.{' '}
            <strong>Login</strong> controls sign-in only, and <strong>Updates</strong> controls whether a Director can install updates with their own password.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Academy &amp; Director</th>
                  <th className="px-3 py-2 font-semibold">App Directory</th>
                  <th className="px-3 py-2 font-semibold">Level</th>
                  <th className="px-3 py-2 font-semibold">Students</th>
                  <th className="px-3 py-2 font-semibold">Updates</th>
                  <th className="px-3 py-2 font-semibold">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reconciledDirectory.rows.map(({ campus: c, accountMode, publishedInCloudDirectory, cloudSchoolId }) => {
                  const isSelected = selectedDirectorWsId === c.workspaceId;
                  return (
                    <tr
                      key={c.workspaceId}
                      onClick={() => setSelectedDirectorWsId(c.workspaceId)}
                      data-testid={`prog-dir-row-${c.workspaceId}`}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-indigo-50/80' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5 font-bold text-slate-900">
                          {isSelected && <span className="h-2 w-2 rounded-full bg-indigo-600" />}
                          <span>{c.academyName}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {c.directorName} · <span className="font-mono-num">{c.directorUsername}</span> ·{' '}
                          <span className="font-mono-num text-slate-400">{c.workspaceId}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {accountMode === 'online' ? (
                          <div className="space-y-0.5">
                            <span
                              data-testid={`prog-dir-mode-${c.workspaceId}`}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 whitespace-nowrap"
                            >
                              <Cloud className="h-3 w-3" />
                              Online
                            </span>
                            <div className="text-[10px] text-emerald-700">
                              {publishedInCloudDirectory
                                ? 'Live in App Directory'
                                : cloudSchoolId
                                ? 'Linked · Cloud sync pending'
                                : 'Online account'}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <span
                              data-testid={`prog-dir-mode-${c.workspaceId}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 whitespace-nowrap"
                            >
                              <CloudOff className="h-3 w-3" />
                              Offline
                            </span>
                            <div className="text-[10px] text-slate-500">Local / LAN only</div>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={(c.institutionLevel || 'all') as InstitutionLevel}
                          disabled={updatingLevelWsId === c.workspaceId}
                          data-testid={`dir-level-select-${c.workspaceId}`}
                          aria-label={`Education level scope for ${c.academyName}`}
                          onChange={(e) => void handleChangeDirectorLevel(c.workspaceId, e.target.value as InstitutionLevel)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                        >
                          <option value="all">All Levels</option>
                          <option value="school">School</option>
                          <option value="college">College</option>
                          <option value="university">University</option>
                        </select>
                      </td>
                      <td className="px-3 py-2.5 font-mono-num font-semibold text-slate-900">{c.totalStudents}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono-num text-[11px] font-semibold text-slate-800">
                          {c.installedUpdatesCount ?? 0}/{updates.length} installed
                        </div>
                        <div className={`text-[10px] font-semibold ${c.updatesAllowed ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {c.updatesAllowed ? 'Dir. PW Allowed' : 'Permission Req.'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleToggleDirector(c.workspaceId, c.disabled)}
                            data-testid={`toggle-dir-access-${c.workspaceId}`}
                            title={c.disabled ? 'Login is blocked for this Director' : 'Login is allowed'}
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
                              c.disabled
                                ? 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                                : 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            {c.disabled ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                            {c.disabled ? 'Login: Blocked' : 'Login: Allowed'}
                          </button>
                          <button
                            type="button"
                            disabled={togglingUpdatesWsId === c.workspaceId}
                            onClick={() => void handleToggleUpdatesAccess(c.workspaceId, Boolean(c.updatesAllowed))}
                            data-testid={`toggle-dir-updates-${c.workspaceId}`}
                            title={
                              c.updatesAllowed
                                ? 'Allowed: This Director can install updates using their own Director login password (click to Block)'
                                : 'Blocked: Programmer Master Password required for updates (click to Allow Director password)'
                            }
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors disabled:opacity-60 ${
                              c.updatesAllowed
                                ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                            }`}
                          >
                            <Sparkles className="h-3 w-3" />
                            {togglingUpdatesWsId === c.workspaceId
                              ? 'Saving...'
                              : c.updatesAllowed
                              ? 'Updates: Allowed ✓'
                              : 'Updates: Blocked'}
                          </button>
                          <button
                            type="button"
                            data-testid={`reveal-dir-pw-${c.workspaceId}`}
                            onClick={() => {
                              setRevealTargetWsId(c.workspaceId);
                              setRevealProgPw('');
                              setRevealedPassword('');
                              setRevealError('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
                          >
                            <KeyRound className="h-3 w-3" />
                            Password
                          </button>
                          <button
                            type="button"
                            data-testid={`delete-dir-btn-${c.workspaceId}`}
                            onClick={() => {
                              setDeleteTargetWsId(c.workspaceId);
                              setDeleteDirPw('');
                              setDeleteError('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                          {onSwitchWorkspace && (
                            <button
                              type="button"
                              onClick={() => onSwitchWorkspace(c.workspaceId)}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              Inspect
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {reconciledDirectory.cloudOnlyEntries.map((entry) => (
                  <tr
                    key={`cloud-${entry.id}`}
                    data-testid={`prog-dir-cloud-row-${entry.id}`}
                    className="bg-blue-50/35"
                  >
                    <td className="px-3 py-2.5">
                      <div className="font-bold text-slate-900">{entry.academyName}</div>
                      <div className="text-[11px] text-slate-500">
                        {entry.directorName} · <span className="font-mono-num">{entry.directorUsername}</span> ·{' '}
                        <span className="font-mono-num text-blue-700">{entry.cloudSchoolId || entry.id}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 whitespace-nowrap">
                          <Cloud className="h-3 w-3" />
                          Online
                        </span>
                        <div className="text-[10px] text-blue-700">Cloud only · not on this PC</div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-[11px] font-semibold capitalize text-slate-700">
                      {INSTITUTION_LEVEL_META[entry.institutionLevel]?.shortLabel || entry.institutionLevel || 'All'}
                    </td>
                    <td className="px-3 py-2.5 font-mono-num font-semibold text-slate-900">
                      {entry.studentCount || 0}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-400">Cloud managed</td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-500">
                      Visible in APK Online tab
                    </td>
                  </tr>
                ))}
                {visibleDirectorCount === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-xs text-slate-500">
                      No {dirModeFilter === 'all' ? '' : `${dirModeFilter} `}director accounts match your current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {revealTargetWsId && (
            <form
              onSubmit={handleRevealDirectorPassword}
              data-testid="reveal-director-password-panel"
              className="rounded-xl border border-indigo-200 bg-indigo-50/90 p-3.5 text-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <div className="font-bold text-indigo-950">
                  View Director Password — {campuses.find((c) => c.workspaceId === revealTargetWsId)?.academyName || revealTargetWsId}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRevealTargetWsId('');
                    setRevealedPassword('');
                    setRevealProgPw('');
                    setRevealError('');
                  }}
                  className="text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                >
                  Close
                </button>
              </div>
              {revealError && (
                <div className="rounded border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                  {revealError}
                </div>
              )}
              {revealedPassword ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2">
                  <span className="text-[11px] font-semibold text-slate-600">Director Password:</span>
                  <code className="font-mono-num text-sm font-bold text-emerald-800 select-all" data-testid="revealed-director-password">
                    {revealedPassword}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(revealedPassword);
                      setInfo('Director password copied to clipboard.');
                    }}
                    className="ml-auto inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <SecretPasswordInput
                    required
                    inputMode="numeric"
                    maxLength={4}
                    value={revealProgPw}
                    onChange={(e) => setRevealProgPw(normalizePinInput(e.target.value))}
                    placeholder={hasQuickPin ? 'Enter 4-Digit Programmer PIN' : 'Set up 4-digit PIN above first'}
                    toggleLabelPrefix="4-digit Programmer PIN"
                    data-testid="reveal-programmer-password-input"
                    containerClassName="min-w-[210px] flex-1"
                    className="w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 font-mono-num text-xs tracking-[0.25em]"
                  />
                  <button
                    type="submit"
                    disabled={revealBusy}
                    data-testid="reveal-confirm-btn"
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-300 whitespace-nowrap"
                  >
                    {revealBusy ? 'Verifying...' : 'Verify PIN & Show Password'}
                  </button>
                </div>
              )}
            </form>
          )}

          {deleteTargetWsId && (
            <form
              onSubmit={handleDeleteDirectorAccount}
              data-testid="delete-director-panel"
              className="rounded-xl border border-red-200 bg-red-50/90 p-3.5 text-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <div className="font-bold text-red-900">
                  Permanently Delete &ldquo;{campuses.find((c) => c.workspaceId === deleteTargetWsId)?.academyName || deleteTargetWsId}&rdquo;?
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteTargetWsId('');
                    setDeleteDirPw('');
                    setDeleteError('');
                  }}
                  className="text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>
              <p className="text-[11px] text-red-700">
                Enter this Director&apos;s Master Password to confirm permanent deletion.
              </p>
              {deleteError && (
                <div className="rounded border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                  {deleteError}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <SecretPasswordInput
                  required
                  value={deleteDirPw}
                  onChange={(e) => setDeleteDirPw(e.target.value)}
                  placeholder="Enter Director Master Password"
                  toggleLabelPrefix="Director password"
                  data-testid="delete-director-password-input"
                  containerClassName="min-w-[210px] flex-1"
                  className="w-full rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={deleteBusy}
                  data-testid="delete-director-confirm-btn"
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-red-700 disabled:bg-slate-300 whitespace-nowrap"
                >
                  {deleteBusy ? 'Deleting...' : 'Confirm Delete Director'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Software Updates Publishing + Security Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          {/* Online Broadcast Status + Auto-Detected Update Package Approval */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3" data-testid="update-package-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
                <Wifi className={`h-4 w-4 ${isCloudOwnerOnline ? 'text-emerald-600' : 'text-amber-600'}`} />
                One-Click Update Package &amp; Online Broadcast
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={manifestFileRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportManifestFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => {
                    suppressBlurLockUntilRef.current = Date.now() + 10_000;
                    manifestFileRef.current?.click();
                  }}
                  data-testid="import-update-json-btn"
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                >
                  <Upload className="h-3 w-3" />
                  Import Update .json
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white bg-white/90 px-3 py-2 text-[11px]">
              <span className="text-slate-700">
                {isCloudOwnerOnline ? (
                  <>
                    <strong className="text-emerald-700">Online Broadcast Ready:</strong> Approved updates automatically push to every online device.
                  </>
                ) : (
                  <>
                    <strong className="text-amber-700">Local / Offline Mode:</strong> Sign in as <strong>{BOOTSTRAP_ADMIN_EMAIL}</strong> to auto-send updates online to remote devices.
                  </>
                )}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSourceUrlInput((v) => !v)}
                  data-testid="toggle-aistudio-source-btn"
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  {showSourceUrlInput ? 'Hide Chat URLs' : `AI Studio Chats (${aiStudioSourceUrls.length})`}
                </button>
                {!isCloudOwnerOnline && (
                  <button
                    type="button"
                    onClick={() => {
                      void fb.signInWithGoogle().catch((e) => setError(e instanceof Error ? e.message : 'Google sign-in failed.'));
                    }}
                    className="rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700 whitespace-nowrap"
                  >
                    Connect Google
                  </button>
                )}
              </div>
            </div>

            {showSourceUrlInput && (
              <div
                data-testid="aistudio-source-urls-panel"
                className="rounded-lg border border-indigo-200 bg-white px-3 py-2.5 space-y-2 text-[11px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="aiStudioSrcUrl" className="font-semibold text-slate-800">
                    Linked AI Studio Chats (scans all chats for the newest update)
                  </label>
                  <span className="font-mono-num text-[10px] font-semibold text-indigo-700">
                    {aiStudioSourceUrls.length} linked
                  </span>
                </div>
                <div className="flex flex-col gap-1.5 sm:flex-row">
                  <SmartInput
                    id="aiStudioSrcUrl"
                    value={newAiStudioUrl}
                    onChange={(e) => {
                      setNewAiStudioUrl(e.target.value);
                      if (sourceUrlError) setSourceUrlError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddAiStudioUrl();
                      }
                    }}
                    placeholder="Paste another AI Studio chat URL (https://ais-pre-...)"
                    data-testid="aistudio-source-url-input"
                    className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-[11px] font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={handleAddAiStudioUrl}
                    data-testid="add-aistudio-source-url-btn"
                    className="rounded-md bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 whitespace-nowrap"
                  >
                    Add Chat URL
                  </button>
                </div>
                {sourceUrlError && (
                  <p className="text-[11px] font-semibold text-red-600">{sourceUrlError}</p>
                )}
                {aiStudioSourceUrls.length > 0 ? (
                  <ul className="space-y-1 max-h-36 overflow-y-auto">
                    {aiStudioSourceUrls.map((url) => (
                      <li
                        key={url}
                        className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1"
                      >
                        <span className="truncate font-mono-num text-[10px] text-slate-700" title={url}>
                          {url}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveAiStudioUrl(url)}
                          aria-label={`Remove ${url}`}
                          data-testid="remove-aistudio-source-url-btn"
                          className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-amber-700">
                    No remote AI Studio chat URLs linked yet. Add your related chat URLs above so updates are pulled from every chat.
                  </p>
                )}
                <p className="text-[10px] text-slate-500">
                  Tip: Paste the shared preview URL (<code>https://ais-pre-...</code>) from each AI Studio chat related to this software. Clicking Detect checks every linked chat and downloads the newest update.
                </p>
              </div>
            )}

            {lastScanSummary && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-[11px] text-indigo-900">
                {lastScanSummary}
              </div>
            )}

            {/* Two-Button One-Click AI Studio Update Detection & Director Notification */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={detectingUpdate}
                onClick={() => void handleDetectAiStudioChanges()}
                data-testid="detect-aistudio-update-btn"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 disabled:bg-indigo-300"
              >
                <Download className={`h-3.5 w-3.5 ${detectingUpdate ? 'animate-bounce' : ''}`} />
                {detectingUpdate
                  ? detectStepLabel || 'Detecting & Downloading...'
                  : 'Detect AI Studio Changes & Download Update'}
              </button>
              <button
                type="button"
                disabled={!pendingPkg || sendingDirectorNotify}
                onClick={() => void handleSendDirectorNotification()}
                data-testid="send-directors-update-btn"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingDirectorNotify
                  ? 'Sending Notification...'
                  : 'Send Update Notification to All Directors'}
              </button>
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-indigo-200/70 bg-white/80 px-3 py-1.5 text-[11px] text-slate-700">
              <input
                type="checkbox"
                checked={lockDirectorsByDefault}
                onChange={(e) => setLockDirectorsByDefault(e.target.checked)}
                data-testid="lock-directors-default-checkbox"
                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
              />
              <span>
                <strong>Block Directors by default:</strong> Send notification only — Directors need the Programmer Password until you click <strong>Updates: Blocked</strong> (switching it to <strong>Updates: Allowed ✓</strong>) so they can use their own Director login password.
              </span>
            </label>

            {(restartReadyVersion || pendingPkg?.hasStagedAppBundle) && (
              <div
                data-testid="restart-app-banner"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900"
              >
                <span>
                  <strong>
                    Update v{restartReadyVersion || pendingPkg?.version} Ready on This Laptop!
                  </strong>{' '}
                  Restart the app now to load the latest software updates from AI Studio.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const desk = (window as unknown as { bfaDesktop?: { restartApp?: () => Promise<unknown> } }).bfaDesktop;
                    if (desk && typeof desk.restartApp === 'function') {
                      void desk.restartApp();
                    } else {
                      window.location.reload();
                    }
                  }}
                  data-testid="restart-app-after-update-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Restart App Now
                </button>
              </div>
            )}

            {pendingPkg ? (
              <form onSubmit={handleApprovePendingPackage} className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5" data-testid="pending-update-card">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-amber-950">
                      Downloaded Update Ready: {pendingPkg.title}{' '}
                      <span className="font-mono-num text-amber-800">v{pendingPkg.version}</span>
                    </div>
                    <div className="text-[11px] text-amber-800 font-mono-num">
                      Date: {pendingPkg.date} · Source:{' '}
                      {pendingPkg.sourceFile === 'imported'
                        ? 'Imported JSON'
                        : pendingPkg.sourceFile === 'aistudio-detector'
                        ? 'AI Studio Change Detector (Saved to PC)'
                        : 'Laptop Update Script'}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={handleDownloadPendingJson}
                      data-testid="download-pending-json-btn"
                      className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-white px-2 py-0.5 text-[10px] font-bold text-indigo-800 hover:bg-indigo-50"
                    >
                      <Download className="h-3 w-3" />
                      Save .json Copy
                    </button>
                    {pendingPkg.hasStagedAppBundle && (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                        NEW CODE READY
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-xs text-slate-800">{pendingPkg.summary}</p>
                {pendingPkg.details?.length > 0 && (
                  <ul className="list-disc pl-5 text-[11px] text-slate-700 space-y-0.5">
                    {pendingPkg.details.slice(0, 6).map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                )}
                {pendingPkg.changedFiles && pendingPkg.changedFiles.length > 0 && (
                  <div className="rounded-lg border border-amber-200/80 bg-white/80 px-2.5 py-1.5 text-[10px] font-mono-num text-slate-600">
                    <strong>Changed files detected:</strong> {pendingPkg.changedFiles.slice(0, 5).join(', ')}
                    {pendingPkg.changedFiles.length > 5 ? ` (+${pendingPkg.changedFiles.length - 5} more)` : ''}
                  </div>
                )}
                <div className="flex flex-col gap-2 sm:flex-row pt-1">
                  <SecretPasswordInput
                    inputMode="numeric"
                    maxLength={4}
                    value={pendingPkgPw}
                    onChange={(e) => setPendingPkgPw(normalizePinInput(e.target.value))}
                    placeholder={hasQuickPin ? 'Enter 4-Digit Programmer PIN to approve' : 'Set up 4-digit PIN above first'}
                    aria-label="4-Digit Programmer PIN to approve pending update"
                    toggleLabelPrefix="4-digit Programmer PIN"
                    data-testid="pending-update-programmer-password"
                    containerClassName="flex-1"
                    className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono-num text-xs tracking-[0.25em]"
                  />
                  <button
                    type="submit"
                    disabled={approvingPkg}
                    data-testid="approve-pending-update-btn"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:bg-slate-300 whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {approvingPkg ? 'Approving...' : 'Approve with PIN'}
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-[11px] text-slate-600">
                Click <strong>Detect AI Studio Changes &amp; Download Update</strong> to scan new changes and download the package onto your PC, then click <strong>Send Update Notification to All Directors</strong>.
              </p>
            )}
          </div>

          <form onSubmit={handlePublishUpdate} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              Publish Software Feature Update
            </div>
            <p className="text-xs text-slate-500">
              Every installed device receives a clear notification showing the newest update plus any missed previous updates with clickable change details.
              Directors marked <strong>Updates: Allowed ✓</strong> can install using their own Director Password; locked Directors are prompted to get Programmer permission first.
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label htmlFor="updVer" className="mb-1 block text-xs font-semibold text-slate-700">
                  Version *
                </label>
                <SmartInput
                  id="updVer"
                  value={updVersion}
                  onChange={(e) => setUpdVersion(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="updDate" className="mb-1 block text-xs font-semibold text-slate-700">
                  Release Date *
                </label>
                <SmartInput
                  id="updDate"
                  type="date"
                  value={updDate}
                  onChange={(e) => setUpdDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="updTitle" className="mb-1 block text-xs font-semibold text-slate-700">
                  Change Name / Title *
                </label>
                <SmartInput
                  id="updTitle"
                  value={updTitle}
                  onChange={(e) => setUpdTitle(e.target.value)}
                  required
                  placeholder="e.g. Smart Scholarship Ledger"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label htmlFor="updKey" className="mb-1 block text-xs font-semibold text-slate-700">
                  Feature Key
                </label>
                <SmartInput
                  id="updKey"
                  value={updFeatureKey}
                  onChange={(e) => setUpdFeatureKey(e.target.value)}
                  placeholder="e.g. scholarship_ledger"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="updSummary" className="mb-1 block text-xs font-semibold text-slate-700">
                  Summary *
                </label>
                <SmartInput
                  id="updSummary"
                  value={updSummary}
                  onChange={(e) => setUpdSummary(e.target.value)}
                  required
                  placeholder="Short summary of what changed..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="updDetails" className="mb-1 block text-xs font-semibold text-slate-700">
                  Change Details (one bullet per line)
                </label>
                <textarea
                  id="updDetails"
                  rows={2}
                  value={updDetails}
                  onChange={(e) => setUpdDetails(e.target.value)}
                  placeholder="Added automated scholarship discount formulas&#10;Updated receipt PDF layout"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={publishingUpd}
              data-testid="publish-update-btn"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:bg-slate-300"
            >
              <Send className="h-3.5 w-3.5" />
              {publishingUpd ? 'Publishing...' : 'Publish Update Notification'}
            </button>

            {updates.length > 0 && (
              <div className="border-t border-slate-100 pt-2.5 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-700">Published Releases ({updates.length})</div>
                {updates.slice(0, 5).map((u) => (
                  <div key={u.id} className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{u.title} (v{u.version})</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono-num text-[11px] text-slate-500">{u.date}</span>
                        <button
                          type="button"
                          onClick={() => void handleBroadcastExistingOnline(u)}
                          disabled={broadcastingId === u.id}
                          className="rounded border border-indigo-200 bg-white px-2 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                        >
                          {broadcastingId === u.id ? 'Sending...' : 'Send Online'}
                        </button>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-600">{u.summary}</div>
                    {u.details?.length > 0 && (
                      <div className="text-[10px] font-medium text-indigo-700">
                        {u.details.length} change item(s) listed in update notification
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </form>
        </div>

        {/* Security Alerts Log */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              Security &amp; Phone Change Alerts
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAlertFilter('all')}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                  alertFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All ({alerts.length})
              </button>
              <button
                type="button"
                data-testid="filter-phone-alerts-btn"
                onClick={() => setAlertFilter('phone-change-request')}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                  alertFilter === 'phone-change-request'
                    ? 'bg-amber-600 text-white'
                    : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                }`}
              >
                Phone Changes ({phoneAlertCount})
              </button>
            </div>
          </div>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {displayedAlerts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                No matching security alerts yet. Any 3 wrong password attempts, OTP reset request, or Director recovery phone-number change sends an alert here across devices.
              </div>
            ) : (
              displayedAlerts.map((al) => {
                const isPhoneChange = al.kind === 'phone-change-request';
                return (
                  <div
                    key={al.id}
                    className={`rounded-lg border px-3 py-2 text-xs ${
                      isPhoneChange ? 'border-amber-300 bg-amber-50/90' : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-bold ${isPhoneChange ? 'text-amber-900' : 'text-slate-900'}`}>
                        {isPhoneChange ? 'Phone Number Change Alert' : al.kind}
                      </span>
                      <span className="font-mono-num text-[11px] text-slate-500">
                        {new Date(al.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-0.5 text-slate-700">{al.message}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      Channel: {al.deliveryChannel}
                      {al.phoneMasked ? ` · ${al.phoneMasked}` : ''}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Programmer Phone/Password Rotation & Authorized Devices */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <form onSubmit={handleUpdateProgrammerPhone} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Phone className="h-4 w-4 text-emerald-600" />
            Change Programmer Phone / Alert Channels
          </div>
          <p className="text-[11px] text-slate-500">
            Requires your 4-digit Programmer PIN before modifying your alert number or free ntfy/Telegram channel.
          </p>
          <SecretPasswordInput
            inputMode="numeric"
            maxLength={4}
            value={progCurPw}
            onChange={(e) => setProgCurPw(normalizePinInput(e.target.value))}
            required
            placeholder={hasQuickPin ? '4-Digit Programmer PIN *' : 'Set up 4-digit PIN above first'}
            toggleLabelPrefix="4-digit Programmer PIN"
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono-num text-xs tracking-[0.25em]"
          />
          <SmartInput
            type="tel"
            value={progPhone}
            onChange={(e) => setProgPhone(e.target.value)}
            placeholder="New WhatsApp / Mobile Number"
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
          />
          <SmartInput
            value={progNtfy}
            onChange={(e) => setProgNtfy(e.target.value)}
            placeholder="Free ntfy.sh topic (8+ chars, optional)"
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
          />
          <div className="grid grid-cols-2 gap-2">
            <SmartInput
              value={progTgBot}
              onChange={(e) => setProgTgBot(e.target.value)}
              placeholder="Telegram Bot Token"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <SmartInput
              value={progTgChat}
              onChange={(e) => setProgTgChat(e.target.value)}
              placeholder="Telegram Chat ID"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={savingPhone}
            className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:bg-slate-300"
          >
            {savingPhone ? 'Saving...' : 'Update Phone & Alert Channels'}
          </button>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <KeyRound className="h-4 w-4 text-blue-600" />
            Change Programmer Password via OTP
          </div>
          <p className="text-[11px] text-slate-500">
            Sends a one-time OTP to your Programmer phone ({status?.maskedPhone || 'registered'}) before rotating your Master Password.
          </p>
          <button
            type="button"
            disabled={progPassBusy}
            onClick={() => void handleRequestProgrammerOtp()}
            className="w-full rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100"
          >
            {progPassBusy ? 'Sending OTP...' : 'Send OTP to Programmer Number'}
          </button>
          {progOtpChallengeId && (
            <form onSubmit={handleVerifyChangeProgrammerPassword} className="space-y-2 border-t border-slate-100 pt-2">
              {progOtpPreview && (
                <div className="font-mono-num text-[11px] font-bold text-indigo-700">
                  Owner Device OTP: {progOtpPreview}
                </div>
              )}
              <SmartInput
                value={progOtpInput}
                onChange={(e) => setProgOtpInput(e.target.value)}
                required
                placeholder="Enter 6-Digit OTP"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
              />
              <SecretPasswordInput
                value={progNewPass}
                onChange={(e) => setProgNewPass(e.target.value)}
                required
                placeholder="New Programmer Password"
                toggleLabelPrefix="new Programmer password"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={progPassBusy}
                className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                Verify OTP &amp; Change Password
              </button>
            </form>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Laptop className="h-4 w-4 text-slate-700" />
            Authorized Programmer Devices
          </div>
          <div className="space-y-2 text-xs">
            {devices.map((d) => (
              <div key={d.deviceId} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="min-w-0">
                  <div className="font-bold text-slate-800 truncate">{d.label}</div>
                  <div className="font-mono-num text-[10px] text-slate-500 truncate">{d.deviceId}</div>
                </div>
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
