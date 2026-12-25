import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Cloud,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  FolderLock,
  FolderOpen,
  Gauge,
  History,
  Lock,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Unplug,
  Upload,
  Zap,
} from 'lucide-react';
import type { AcademyDB, AutoSettings, DirectorVaultFolderMeta, InstitutionLevel } from '../types/academy';
import { INSTITUTION_LEVEL_META } from '../utils/academyLogic';
import type { MigrationVerificationReport } from '../utils/cloudSync';
import type { PdfTableKey } from '../utils/exportRestore';
import { type DailyQuotaSnapshot, FREE_TIER_DAILY_LIMITS } from '../utils/firestoreSchema';
import { SmartInput, SmartSelect } from './SmartFields';

type ClearableTableKey =
  | 'students'
  | 'admissions'
  | 'attendance'
  | 'exams'
  | 'results'
  | 'fees'
  | 'staff'
  | 'staffAttendance'
  | 'timetable'
  | 'notices';

interface DataSettingsSectionProps {
  db: AcademyDB;
  onBackupJSON: () => void;
  onBackupFullXlsx: () => void;
  onExportXlsx: () => void;
  onExportExcelXml: () => void;
  onExportAllCSV: () => void;
  onTriggerRestore: () => void;
  onDownloadRecordPdf: (table: PdfTableKey, recordId: string) => void;
  onUpdateAutoSettings: (next: AutoSettings) => void;
  onCreateMissingAdmissions: () => void;
  onCreateRestorePoint: () => void;
  onRestorePoint: (id: string) => void;
  onDeleteRestorePoint: (id: string) => void;
  onScheduleRestore: (snapId: string, delayHours: number) => void;
  onApplyScheduledRestoreNow: () => void;
  onCancelScheduledRestore: () => void;
  folderName?: string | null;
  folderSyncing?: boolean;
  liveExcelPath?: string | null;
  onChooseBackupFolder: () => void;
  onSyncFolderNow: () => void;
  onDisconnectBackupFolder: () => void;
  onSyncLiveExcelNow: () => void;
  onDownloadLiveExcel: () => void;
  onOpenDesktopExcelFolder?: () => void;
  canManageBranding?: boolean;
  onUpdateInstitutionBranding?: (newName: string, newLevel?: InstitutionLevel) => void;
  onClearTable: (table: ClearableTableKey) => void;
  onEraseAll: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
  cloudSchoolId?: string;
  cloudQuotaSnapshot?: DailyQuotaSnapshot;
  onMigrateLocalToCloud?: (onProgress: (label: string) => void) => Promise<MigrationVerificationReport>;
  onClearLocalBrowserCache?: () => void;
  activeWorkspaceId?: string;
  onDirectorVaultConfigured?: (meta: DirectorVaultFolderMeta) => void;
}

export const DataSettingsSection: React.FC<DataSettingsSectionProps> = ({
  db,
  onBackupJSON,
  onBackupFullXlsx,
  onExportXlsx,
  onExportExcelXml,
  onExportAllCSV,
  onTriggerRestore,
  onDownloadRecordPdf,
  onUpdateAutoSettings,
  onCreateMissingAdmissions,
  onCreateRestorePoint,
  onRestorePoint,
  onDeleteRestorePoint,
  onScheduleRestore,
  onApplyScheduledRestoreNow,
  onCancelScheduledRestore,
  folderName,
  folderSyncing = false,
  liveExcelPath,
  onChooseBackupFolder,
  onSyncFolderNow,
  onDisconnectBackupFolder,
  onSyncLiveExcelNow,
  onDownloadLiveExcel,
  onOpenDesktopExcelFolder,
  canManageBranding = false,
  onUpdateInstitutionBranding,
  onClearTable,
  onEraseAll,
  onToast,
  cloudSchoolId = '',
  cloudQuotaSnapshot,
  onMigrateLocalToCloud,
  onClearLocalBrowserCache,
  activeWorkspaceId = '',
  onDirectorVaultConfigured,
}) => {
  const [eraseText, setEraseText] = useState('');
  const [backupDownloaded, setBackupDownloaded] = useState(false);
  const [migratingCloud, setMigratingCloud] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState('');
  const [migrationReport, setMigrationReport] = useState<MigrationVerificationReport | null>(null);
  const [instNameInput, setInstNameInput] = useState(db.securityConfig?.academyName || 'SmartCampus');
  const [instLevelInput, setInstLevelInput] = useState<InstitutionLevel>(
    db.securityConfig?.institutionLevel || 'all'
  );
  useEffect(() => {
    setInstNameInput(db.securityConfig?.academyName || 'SmartCampus');
    setInstLevelInput(db.securityConfig?.institutionLevel || 'all');
  }, [db.securityConfig?.academyName, db.securityConfig?.institutionLevel]);
  const [pdfTable, setPdfTable] = useState<PdfTableKey>('students');
  const [pdfRecordId, setPdfRecordId] = useState('');
  const [schedSnapId, setSchedSnapId] = useState(() => db.restorePoints[0]?.id || '');
  const [schedDelayHours, setSchedDelayHours] = useState('1');

  // Director Password-Locked Live Excel Vault State
  const [vaultStatus, setVaultStatus] = useState<{
    enabled: boolean;
    folderPath: string;
    defaultFolderPath: string;
    readOnlyGuard: boolean;
    lastSyncedAt?: string;
    lastSha256?: string;
    fileExists: boolean;
    portalExists: boolean;
    sizeBytes?: number;
  } | null>(null);
  const [vaultFolderInput, setVaultFolderInput] = useState(
    db.securityConfig?.directorVaultMeta?.serverFolderPath || ''
  );
  const [vaultDirectorUsername, setVaultDirectorUsername] = useState('');
  const [vaultDirectorPassword, setVaultDirectorPassword] = useState('');
  const [vaultReadOnlyGuard, setVaultReadOnlyGuard] = useState(
    Boolean(db.securityConfig?.directorVaultMeta?.readOnlyGuard)
  );
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultError, setVaultError] = useState('');
  const [unencryptedGuardOpen, setUnencryptedGuardOpen] = useState<
    null | 'xlsx' | 'xlsx-data' | 'xls' | 'json' | 'csv' | 'live'
  >(null);
  const [guardUser, setGuardUser] = useState('');
  const [guardPass, setGuardPass] = useState('');
  const [guardErr, setGuardErr] = useState('');
  const au = db.autoSettings;
  const vaultEnabled = Boolean(vaultStatus?.enabled || db.securityConfig?.directorVaultMeta?.enabled);

  const triggerProtectedExport = (
    mode: 'xlsx' | 'xlsx-data' | 'xls' | 'json' | 'csv' | 'live',
    fn: () => void
  ) => {
    if (vaultEnabled) {
      setGuardErr('');
      setGuardPass('');
      setUnencryptedGuardOpen(mode);
      return;
    }
    fn();
  };

  useEffect(() => {
    setInstNameInput(db.securityConfig?.academyName || 'SmartCampus');
  }, [db.securityConfig?.academyName]);

  useEffect(() => {
    setInstLevelInput(db.securityConfig?.institutionLevel || 'all');
  }, [db.securityConfig?.institutionLevel]);

  const refreshVaultStatus = async () => {
    if (typeof window === 'undefined' || window.location.protocol.startsWith('file')) return;
    try {
      const q = activeWorkspaceId ? `?workspaceId=${encodeURIComponent(activeWorkspaceId)}` : '';
      const resp = await fetch(`/api/director-vault/status${q}`, { cache: 'no-store' });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        ok?: boolean;
        enabled?: boolean;
        folderPath?: string;
        defaultFolderPath?: string;
        readOnlyGuard?: boolean;
        lastSyncedAt?: string;
        lastSha256?: string;
        fileExists?: boolean;
        portalExists?: boolean;
        sizeBytes?: number;
      };
      if (data.ok) {
        setVaultStatus({
          enabled: Boolean(data.enabled),
          folderPath: data.folderPath || data.defaultFolderPath || '',
          defaultFolderPath: data.defaultFolderPath || '',
          readOnlyGuard: Boolean(data.readOnlyGuard),
          lastSyncedAt: data.lastSyncedAt,
          lastSha256: data.lastSha256,
          fileExists: Boolean(data.fileExists),
          portalExists: Boolean(data.portalExists),
          sizeBytes: data.sizeBytes,
        });
        if (!vaultFolderInput && (data.folderPath || data.defaultFolderPath)) {
          setVaultFolderInput(data.folderPath || data.defaultFolderPath || '');
        }
        setVaultReadOnlyGuard(Boolean(data.readOnlyGuard));
      }
    } catch {
      // offline or static host
    }
  };

  useEffect(() => {
    void refreshVaultStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkspaceId, db.securityConfig?.directorVaultMeta?.lastVaultSyncAt]);

  const storageKb = useMemo(() => (JSON.stringify(db).length / 1024).toFixed(1), [db]);

  const pdfRecords = useMemo(() => {
    const stuName = (id: string) => db.students.find((s) => s.id === id)?.name || id;
    if (pdfTable === 'students') {
      return db.students.map((s) => ({ id: s.id, label: `${s.name} (${s.className} · ${s.id})` }));
    }
    if (pdfTable === 'admissions') {
      return db.admissions.map((a) => ({
        id: a.id,
        label: `${stuName(a.studentId)} · ${a.className} (${a.id})`,
      }));
    }
    if (pdfTable === 'fees') {
      return db.fees.map((f) => ({
        id: f.id,
        label: `${stuName(f.studentId)} · ${f.type} · Rs. ${f.amount} (${f.id})`,
      }));
    }
    if (pdfTable === 'results') {
      return db.results.map((r) => ({
        id: r.id,
        label: `${stuName(r.studentId)} · ${r.marks}/${r.totalMarks} (${r.id})`,
      }));
    }
    return db.exams.map((e) => ({ id: e.id, label: `${e.name} · ${e.className} (${e.id})` }));
  }, [db, pdfTable]);

  const effectivePdfId =
    pdfRecords.some((r) => r.id === pdfRecordId) ? pdfRecordId : pdfRecords[0]?.id || '';
  const effectiveSchedSnapId =
    db.restorePoints.some((rp) => rp.id === schedSnapId)
      ? schedSnapId
      : db.restorePoints[0]?.id || '';

  const stats: { label: string; count: number }[] = [
    { label: 'Students', count: db.students.length },
    { label: 'Admissions', count: db.admissions.length },
    { label: 'Attendance', count: db.attendance.length },
    { label: 'Exams', count: db.exams.length },
    { label: 'Results', count: db.results.length },
    { label: 'Payments', count: db.fees.length },
    { label: 'Staff', count: (db.staff || []).length },
    { label: 'Timetable', count: (db.timetable || []).length },
    { label: 'Notices', count: (db.notices || []).length },
  ];

  const scheduledSnap = au.schedSnapId
    ? db.restorePoints.find((rp) => rp.id === au.schedSnapId)
    : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Data Settings, Backup &amp; Automation</h1>
          <p className="text-xs text-slate-500">
            Manage multi-format backups (.xlsx, .xls, .json, .csv), folder sync, per-record PDF export, scheduled restore points, and table maintenance.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Storage Used</div>
            <div className="font-mono-num font-bold text-slate-900">{storageKb} KB</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Last Backup</div>
            <div className="font-mono-num font-bold text-slate-900">
              {au.lastBackupAt ? new Date(au.lastBackupAt).toLocaleDateString() : 'Never'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Folder Sync</div>
            <div className={`font-bold ${folderName ? 'text-emerald-700' : 'text-slate-600'}`}>
              {folderName ? `Connected: ${folderName}` : 'Not Connected'}
            </div>
          </div>
        </div>
      </div>

      {/* Record Counts */}
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-9">
        {stats.map((st) => (
          <div key={st.label} className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="text-[11px] font-medium text-slate-500 truncate">{st.label}</div>
            <div className="mt-1 font-mono-num text-xl font-bold text-slate-900">{st.count}</div>
          </div>
        ))}
      </div>

      {/* Director Password-Locked Permanent Excel Vault & App Security */}
      {canManageBranding && (
        <div
          data-testid="director-encrypted-vault-card"
          className="rounded-xl border-2 border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 p-5 text-slate-100 space-y-4 shadow-lg"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <FolderLock className="h-5 w-5 text-emerald-400" />
                <h2 className="text-base font-bold text-white">
                  Director Password-Locked Live Excel Vault (.xlsx + Offline Portal)
                </h2>
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    vaultStatus?.enabled || db.securityConfig?.directorVaultMeta?.enabled
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                  }`}
                >
                  {vaultStatus?.enabled || db.securityConfig?.directorVaultMeta?.enabled
                    ? 'AES-256 VAULT ACTIVE'
                    : 'SETUP REQUIRED'}
                </span>
              </div>
              <p className="text-xs text-slate-300 max-w-3xl">
                Choose a permanent folder outside the app to automatically save <strong>every table, staff &amp; student passwords, fees, exams, and audit logs</strong> into an encrypted Excel file (<code>BFA_Director_Vault.xlsx</code>) and standalone offline portal (<code>BFA_Director_Vault_Portal.html</code>). Both remain safely in your folder <strong>even if the app is uninstalled</strong>, update automatically on every change, and open/edit/delete <strong>only with Director Username &amp; Password</strong> — 100% free for lifetime.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0 text-[11px]">
              <div className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 flex items-center gap-1.5 text-emerald-300 font-semibold">
                <ShieldCheck className="h-3.5 w-3.5" /> HTTP &amp; API Hardened · $0 Lifetime
              </div>
            </div>
          </div>

          {/* Active Vault Info Bar */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4 text-xs">
            <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3 sm:col-span-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Permanent Vault Folder (Survives App Uninstall)
              </div>
              <div className="mt-1 font-mono-num text-xs font-bold text-white break-all">
                {vaultStatus?.folderPath ||
                  db.securityConfig?.directorVaultMeta?.serverFolderPath ||
                  folderName ||
                  vaultStatus?.defaultFolderPath ||
                  '~/Documents/BFA Director Vault'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Live Encryption Sync
              </div>
              <div className="mt-1 font-mono-num text-xs font-bold text-emerald-300">
                {vaultStatus?.lastSyncedAt
                  ? new Date(vaultStatus.lastSyncedAt).toLocaleString()
                  : db.securityConfig?.directorVaultMeta?.lastVaultSyncAt
                  ? new Date(db.securityConfig.directorVaultMeta.lastVaultSyncAt).toLocaleString()
                  : 'Not synced yet'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-700 bg-slate-800/60 p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Workbook Integrity Digest
              </div>
              <div className="mt-1 font-mono-num text-[11px] font-semibold text-sky-300 truncate">
                {vaultStatus?.lastSha256
                  ? `${vaultStatus.lastSha256.slice(0, 16)}… (${((vaultStatus.sizeBytes || 0) / 1024).toFixed(1)} KB)`
                  : 'Pending Setup'}
              </div>
            </div>
          </div>

          {vaultError && (
            <div role="alert" className="rounded-lg border border-red-500/60 bg-red-950/60 px-3.5 py-2 text-xs font-semibold text-red-200">
              {vaultError}
            </div>
          )}

          {/* Setup / Update Form (Always verifies Director Username + Director Password) */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setVaultError('');
              if (!vaultDirectorUsername.trim() || !vaultDirectorPassword) {
                setVaultError('Enter both Director Username and Director Password to authorize Vault changes.');
                return;
              }
              setVaultBusy(true);
              try {
                const resp = await fetch('/api/director-vault/config', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    workspaceId: activeWorkspaceId,
                    directorUsername: vaultDirectorUsername.trim(),
                    directorPassword: vaultDirectorPassword,
                    folderPath: vaultFolderInput.trim(),
                    readOnlyGuard: vaultReadOnlyGuard,
                  }),
                });
                const data = (await resp.json().catch(() => ({}))) as {
                  ok?: boolean;
                  folderPath?: string;
                  sha256?: string;
                  updatedAt?: string;
                  readOnlyGuard?: boolean;
                  directorVaultMeta?: DirectorVaultFolderMeta;
                  error?: string;
                };
                if (!resp.ok || !data.ok) {
                  setVaultError(data.error || 'Could not configure Encrypted Director Vault.');
                  return;
                }
                if (data.folderPath) setVaultFolderInput(data.folderPath);
                if (data.directorVaultMeta && onDirectorVaultConfigured) {
                  onDirectorVaultConfigured(data.directorVaultMeta);
                }
                setVaultDirectorPassword('');
                await refreshVaultStatus();
                onToast(`Encrypted Live Excel Vault saved & locked at ${data.folderPath}`);
              } catch (err) {
                setVaultError(err instanceof Error ? err.message : 'Unable to reach Vault service.');
              } finally {
                setVaultBusy(false);
              }
            }}
            className="rounded-xl border border-slate-700/90 bg-slate-800/50 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-emerald-400" />
                Select Vault Folder &amp; Authorize with Director Username + Password
              </div>
              <div className="flex flex-wrap gap-2">
                {typeof window !== 'undefined' && window.bfaDesktop?.chooseVaultFolder && (
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await window.bfaDesktop?.chooseVaultFolder?.();
                      if (picked?.ok && picked.path) {
                        setVaultFolderInput(picked.path);
                        onToast('Folder selected. Enter Director Username & Password below and click Save & Lock.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-600"
                  >
                    <FolderOpen className="h-3.5 w-3.5" /> Browse Desktop Folder
                  </button>
                )}
                <button
                  type="button"
                  onClick={onChooseBackupFolder}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-600"
                >
                  <FolderOpen className="h-3.5 w-3.5" /> {folderName ? `Browser Folder: ${folderName}` : 'Pick PC Browser Folder (Chrome/Edge)'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="vaultFolderPathInput" className="mb-1 block text-[11px] font-semibold text-slate-300">
                  Permanent Folder Path (All Apps &amp; Browsers)
                </label>
                <input
                  id="vaultFolderPathInput"
                  value={vaultFolderInput}
                  onChange={(e) => setVaultFolderInput(e.target.value)}
                  placeholder={vaultStatus?.defaultFolderPath || '~/Documents/BFA Director Vault'}
                  className="w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 font-mono-num text-xs text-white placeholder-slate-500"
                />
              </div>
              <div>
                <label htmlFor="vaultDirectorUser" className="mb-1 block text-[11px] font-semibold text-slate-300">
                  Director Username *
                </label>
                <input
                  id="vaultDirectorUser"
                  value={vaultDirectorUsername}
                  onChange={(e) => setVaultDirectorUsername(e.target.value)}
                  autoComplete="username"
                  required
                  placeholder="Enter Director username"
                  className="w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500"
                />
              </div>
              <div>
                <label htmlFor="vaultDirectorPass" className="mb-1 block text-[11px] font-semibold text-slate-300">
                  Director Password *
                </label>
                <input
                  id="vaultDirectorPass"
                  type="password"
                  value={vaultDirectorPassword}
                  onChange={(e) => setVaultDirectorPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  placeholder="Enter Director password"
                  className="w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={vaultReadOnlyGuard}
                  onChange={(e) => setVaultReadOnlyGuard(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-500 bg-slate-900 text-emerald-500"
                />
                Read-Only File Tamper Guard (locks files against accidental OS edits/deletes outside the app)
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={vaultBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  {vaultBusy
                    ? 'Encrypting Vault...'
                    : vaultStatus?.enabled
                    ? 'Update Folder & Re-Encrypt Vault Now'
                    : 'Enable & Save Locked Excel Vault'}
                </button>

                {vaultStatus?.enabled && (
                  <>
                    <a
                      href={`/api/director-vault/download?file=xlsx${activeWorkspaceId ? `&workspaceId=${encodeURIComponent(activeWorkspaceId)}` : ''}`}
                      download="BFA_Director_Vault.xlsx"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-900/50 px-3 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-800/70 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" /> Locked Excel (.xlsx)
                    </a>
                    <a
                      href={`/api/director-vault/download?file=html${activeWorkspaceId ? `&workspaceId=${encodeURIComponent(activeWorkspaceId)}` : ''}`}
                      download="BFA_Director_Vault_Portal.html"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-900/50 px-3 py-2 text-xs font-semibold text-emerald-100 hover:bg-emerald-800/70 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" /> Offline Vault Portal (.html)
                    </a>
                    {typeof window !== 'undefined' && window.bfaDesktop?.openFolderPath && vaultStatus.folderPath && (
                      <button
                        type="button"
                        onClick={() => void window.bfaDesktop?.openFolderPath?.(vaultStatus.folderPath)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap"
                      >
                        <FolderOpen className="h-3.5 w-3.5" /> Open Folder
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={vaultBusy}
                      onClick={async () => {
                        setVaultError('');
                        if (!vaultDirectorUsername.trim() || !vaultDirectorPassword) {
                          setVaultError('Enter Director Username and Password above to disable Vault Folder Sync.');
                          return;
                        }
                        setVaultBusy(true);
                        try {
                          const resp = await fetch('/api/director-vault/config', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              workspaceId: activeWorkspaceId,
                              directorUsername: vaultDirectorUsername.trim(),
                              directorPassword: vaultDirectorPassword,
                              disableVault: true,
                            }),
                          });
                          const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
                          if (!resp.ok || !data.ok) {
                            setVaultError(data.error || 'Could not disable Vault.');
                            return;
                          }
                          if (onDirectorVaultConfigured) {
                            onDirectorVaultConfigured({ enabled: false });
                          }
                          setVaultDirectorPassword('');
                          await refreshVaultStatus();
                          onToast('Encrypted Director Vault disconnected (existing files remain safely in your folder).');
                        } finally {
                          setVaultBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/50 bg-red-950/60 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-900/70 whitespace-nowrap"
                    >
                      <Unplug className="h-3.5 w-3.5" /> Disconnect Vault
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-[11px] text-slate-300 leading-relaxed">
              <strong className="text-white">How to open after uninstalling the app:</strong> Double-click{' '}
              <code>BFA_Director_Vault_Portal.html</code> in your folder in any browser and enter your{' '}
              <strong>Director Username</strong> &amp; <strong>Director Password</strong> (editing/deleting inside it also re-prompts for Director credentials). If opening{' '}
              <code>BFA_Director_Vault.xlsx</code> directly in Microsoft Excel or LibreOffice, enter{' '}
              <code>username:password</code> (e.g., <code>director:YourPassword</code>) as the Excel workbook password — all sheets are also cell/delete-locked with those credentials.
            </div>
          </form>
        </div>
      )}

      {/* Central Cloud Sync, Free Spark Quota Monitor & Safe Local-to-Cloud Migration */}
      <div
        data-testid="cloud-quota-migration-card"
        className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/65 via-white to-sky-50/65 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-indigo-700" />
              <h2 className="text-base font-bold text-slate-900">
                Central Cloud Firestore, Free-Tier Quota &amp; Safe Migration
              </h2>
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                  cloudSchoolId ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {cloudSchoolId ? `CLOUD ACTIVE · ${cloudSchoolId}` : 'LOCAL / LAN MODE'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Runs strictly on the <strong>Firebase Spark ($0 Free Tier)</strong> with zero billing enabled. Free daily allowances reset every 24h and are not guaranteed permanently—export portable JSON/Excel backups anytime.
            </p>
          </div>
          {cloudQuotaSnapshot && (
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">
              <Gauge className="h-3.5 w-3.5 text-indigo-600" />
              Spark Quota Today: <span className="font-mono-num font-bold">{cloudQuotaSnapshot.maxPct}%</span>
            </div>
          )}
        </div>

        {cloudQuotaSnapshot && (
          <div className="space-y-2">
            {cloudQuotaSnapshot.nearLimit && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-950"
              >
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                Approaching Free Spark daily quota ({cloudQuotaSnapshot.maxPct}%). Download a JSON safety backup below; bulk migrations can wait until the daily reset.
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              {[
                {
                  label: 'Document Reads (50k/day)',
                  val: cloudQuotaSnapshot.reads,
                  limit: cloudQuotaSnapshot.limits?.reads ?? FREE_TIER_DAILY_LIMITS.reads,
                  pct: cloudQuotaSnapshot.readsPct ?? Math.round((cloudQuotaSnapshot.reads / FREE_TIER_DAILY_LIMITS.reads) * 100),
                },
                {
                  label: 'Document Writes (20k/day)',
                  val: cloudQuotaSnapshot.writes,
                  limit: cloudQuotaSnapshot.limits?.writes ?? FREE_TIER_DAILY_LIMITS.writes,
                  pct: cloudQuotaSnapshot.writesPct ?? Math.round((cloudQuotaSnapshot.writes / FREE_TIER_DAILY_LIMITS.writes) * 100),
                },
                {
                  label: 'Realtime Updates (50k/day)',
                  val: cloudQuotaSnapshot.realtimeUpdates,
                  limit: cloudQuotaSnapshot.limits?.realtimeUpdates ?? FREE_TIER_DAILY_LIMITS.realtimeUpdates,
                  pct: cloudQuotaSnapshot.realtimePct ?? Math.round((cloudQuotaSnapshot.realtimeUpdates / FREE_TIER_DAILY_LIMITS.realtimeUpdates) * 100),
                },
              ].map((m) => (
                <div key={m.label} className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                    <span>{m.label}</span>
                    <span className="font-mono-num text-slate-900">
                      {m.val.toLocaleString()} / {m.limit.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all ${
                        m.pct >= 75 ? 'bg-amber-500' : 'bg-indigo-600'
                      }`}
                      style={{ width: `${Math.min(100, m.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4-Step Safe Local-to-Cloud Migration Wizard */}
        <div className="rounded-xl border border-indigo-100 bg-white p-4 space-y-3">
          <div className="text-xs font-bold text-slate-900">
            4-Step Safe Local-to-Cloud Migration Wizard (Never Deletes Browser Data Until Verified)
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                triggerProtectedExport('json', () => {
                  onBackupJSON();
                  setBackupDownloaded(true);
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              {backupDownloaded ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <Download className="h-3.5 w-3.5" />}
              1. Download JSON Safety Backup
            </button>

            <button
              type="button"
              disabled={!cloudSchoolId || !onMigrateLocalToCloud || migratingCloud}
              onClick={async () => {
                if (!onMigrateLocalToCloud) return;
                setMigratingCloud(true);
                setMigrationProgress('Starting migration...');
                try {
                  const report = await onMigrateLocalToCloud((lbl) => setMigrationProgress(lbl));
                  setMigrationReport(report);
                  onToast(
                    report.allMatched
                      ? `Migrated ${report.uploadedRecords} records & verified 100% cloud parity!`
                      : `Uploaded ${report.uploadedRecords} records — review verification counts below.`
                  );
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Cloud migration failed.', 'error');
                } finally {
                  setMigratingCloud(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:bg-slate-300"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              {migratingCloud ? 'Migrating & Verifying...' : '2–3. Upload & Verify Parity'}
            </button>

            {onClearLocalBrowserCache && (
              <button
                type="button"
                disabled={!backupDownloaded || !migrationReport?.allMatched}
                onClick={() => {
                  onClearLocalBrowserCache();
                  onToast('Cleared legacy browser localStorage cache cleanly.');
                }}
                title="Enabled strictly after downloading JSON backup and achieving 100% Cloud parity"
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5" />
                4. Clear Legacy Browser Cache
              </button>
            )}
          </div>

          {!cloudSchoolId && (
            <p className="text-[11px] text-slate-500">
              Sign in via Central Cloud (Google or Verified Admin Email) to enable Step 2–4 upload &amp; parity verification.
            </p>
          )}

          {migrationProgress && migratingCloud && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-semibold text-indigo-800">
              {migrationProgress}
            </div>
          )}

          {migrationReport && (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Module</th>
                    <th className="px-3 py-2 font-semibold text-right">Local Count</th>
                    <th className="px-3 py-2 font-semibold text-right">Firestore Count</th>
                    <th className="px-3 py-2 font-semibold">Verification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {migrationReport.counts.map((c) => (
                    <tr key={c.module}>
                      <td className="px-3 py-1.5 font-medium text-slate-800">{c.module}</td>
                      <td className="px-3 py-1.5 text-right font-mono-num">{c.localCount}</td>
                      <td className="px-3 py-1.5 text-right font-mono-num font-bold">{c.cloudCount}</td>
                      <td className="px-3 py-1.5">
                        <span
                          className={`font-semibold ${
                            c.matched ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {c.matched ? 'Matched' : 'Mismatch'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Institution Branding & Name */}
      {canManageBranding && onUpdateInstitutionBranding && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!instNameInput.trim()) {
              onToast('Enter an Institution Name first.', 'error');
              return;
            }
            onUpdateInstitutionBranding(instNameInput.trim(), instLevelInput);
          }}
          className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/70 via-white to-blue-50/60 p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-indigo-700" />
              <h2 className="text-base font-bold text-slate-900">Institution Name &amp; Campus Branding</h2>
            </div>
            <span className="text-[11px] font-semibold text-indigo-800">
              Updates app, website, portals, notices, receipts, 3D campus &amp; PDFs automatically
            </span>
          </div>
          {(() => {
            const registeredScope = (db.securityConfig?.institutionLevel || 'all') as InstitutionLevel;
            const visibleScopeOptions: InstitutionLevel[] =
              registeredScope !== 'all'
                ? [registeredScope]
                : (Object.keys(INSTITUTION_LEVEL_META) as InstitutionLevel[]);
            const instNameLabel =
              registeredScope === 'school'
                ? 'School / Academy Name *'
                : registeredScope === 'college'
                  ? 'College / Academy Name *'
                  : registeredScope === 'university'
                    ? 'University / Campus Name *'
                    : 'School / College / University / Academy Name *';
            return (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="settingsInstName" className="mb-1 block text-xs font-semibold text-slate-700">
                    {instNameLabel}
                  </label>
                  <SmartInput
                    id="settingsInstName"
                    value={instNameInput}
                    onChange={(e) => setInstNameInput(e.target.value)}
                    required
                    placeholder="e.g. Swat Model School"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="settingsInstLevel" className="mb-1 block text-xs font-semibold text-slate-700">
                    Education Level Scope
                  </label>
                  <SmartSelect
                    id="settingsInstLevel"
                    value={registeredScope !== 'all' ? registeredScope : instLevelInput}
                    onChange={(e) => {
                      const next = e.target.value as InstitutionLevel;
                      setInstLevelInput(registeredScope !== 'all' ? registeredScope : next);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {visibleScopeOptions.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {INSTITUTION_LEVEL_META[lvl].label}
                      </option>
                    ))}
                  </SmartSelect>
                  {registeredScope === 'all' && instLevelInput !== 'all' && (
                    <p className="mt-1 text-[11px] font-medium text-amber-700">
                      Saving a single level hides the other levels from the sidebar until Programmer restores All Levels.
                    </p>
                  )}
                </div>
              </div>
            );
          })()}
          <div className="mt-3">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" /> Save &amp; Apply Branding Everywhere
            </button>
          </div>
        </form>
      )}

      {/* Live Auto-Synced Multi-Sheet Excel Engine */}
      <div className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50/70 via-white to-teal-50/60 p-5 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              <h2 className="text-base font-bold text-slate-900">Live Auto-Synced Excel Database (.xlsx)</h2>
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                  au.autoExcelSync !== false
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {au.autoExcelSync !== false ? 'AUTO-SYNC ON' : 'PAUSED'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Exports all database tables into separate formatted Excel sheets (<strong>Sheet 1: Students</strong>,{' '}
              <strong>Sheet 2: Admissions</strong>, <strong>Sheet 3: Attendance</strong>, Exams, Results, Payments, Staff,
              Timetable, Biometric, Fees &amp; Summary). Automatically updates on every change and{' '}
              <strong>recreates the file automatically if deleted</strong>.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={onSyncLiveExcelNow}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Export &amp; Sync Excel Now
            </button>
            <button
              type="button"
              onClick={() => triggerProtectedExport('live', onDownloadLiveExcel)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" /> Download Workbook (.xlsx)
            </button>
            {onOpenDesktopExcelFolder && (
              <button
                type="button"
                onClick={onOpenDesktopExcelFolder}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <FolderOpen className="h-3.5 w-3.5" /> Open Desktop Folder
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200/80 bg-white px-3.5 py-2.5 text-xs">
          <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-800">
            <input
              type="checkbox"
              checked={au.autoExcelSync !== false}
              onChange={(e) => onUpdateAutoSettings({ ...au, autoExcelSync: e.target.checked })}
              className="h-4 w-4 rounded text-emerald-600"
            />
            Automatically update &amp; recreate Excel (.xlsx) on every database change
          </label>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
            <span>
              File: <strong className="font-mono-num text-slate-900">{liveExcelPath || 'exports/BFA_Academy_Database.xlsx'}</strong>
            </span>
            {au.lastExcelSyncAt && (
              <span>
                Last synced: <strong className="font-mono-num">{new Date(au.lastExcelSyncAt).toLocaleTimeString()}</strong>
              </span>
            )}
            {au.lastExcelRecreatedAt && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                Auto-recreated {new Date(au.lastExcelRecreatedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Backup & Automation */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Backup, Export &amp; Universal Restore</h2>
            <p className="mt-1 text-xs text-slate-500">
              Export workbooks or full system snapshots, and restore seamlessly from .json, .xlsx, .xls, .csv, or .html files.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => triggerProtectedExport('xlsx', onBackupFullXlsx)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Full Backup (.xlsx + JSON)
            </button>
            <button
              type="button"
              onClick={() => triggerProtectedExport('xlsx-data', onExportXlsx)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => triggerProtectedExport('xls', onExportExcelXml)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Excel XML (.xls)
            </button>
            <button
              type="button"
              onClick={() => triggerProtectedExport('json', onBackupJSON)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" /> JSON Backup
            </button>
            <button
              type="button"
              onClick={() => triggerProtectedExport('csv', onExportAllCSV)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" /> All Students CSV
            </button>
            <button
              type="button"
              onClick={onTriggerRestore}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" /> Universal Restore (.json / .xlsx / .xls / .csv / .html)
            </button>
          </div>
        </div>

        {/* Automation */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-slate-900">Automation Preferences</h2>
          <div className="mt-3 space-y-2.5 text-xs">
            <label className="flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={au.admit}
                onChange={(e) => onUpdateAutoSettings({ ...au, admit: e.target.checked })}
                className="h-4 w-4 rounded text-blue-600"
              />
              Auto-create admission when a new student is registered
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={au.sync}
                onChange={(e) => onUpdateAutoSettings({ ...au, sync: e.target.checked })}
                className="h-4 w-4 rounded text-blue-600"
              />
              Sync auto-admissions when Fee Structure changes
            </label>
            <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-2 text-slate-700">
                <span>WA Country Code:</span>
                <SmartInput
                  value={au.cc}
                  onChange={(e) => onUpdateAutoSettings({ ...au, cc: e.target.value })}
                  className="w-20 rounded border border-slate-300 px-2 py-1 font-mono-num"
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-slate-700">
                <span>Language:</span>
                <SmartSelect
                  value={au.lang}
                  onChange={(e) =>
                    onUpdateAutoSettings({ ...au, lang: e.target.value as AutoSettings['lang'] })
                  }
                  className="rounded border border-slate-300 bg-white px-2 py-1"
                >
                  <option value="rur">Roman Urdu</option>
                  <option value="en">English</option>
                  <option value="ur">Urdu</option>
                </SmartSelect>
              </label>
              <label className="flex items-center justify-between gap-2 text-slate-700">
                <span>Backup Reminder:</span>
                <SmartSelect
                  value={String(au.remindDays ?? 7)}
                  onChange={(e) =>
                    onUpdateAutoSettings({ ...au, remindDays: Number(e.target.value) })
                  }
                  className="rounded border border-slate-300 bg-white px-2 py-1"
                >
                  <option value="0">Off</option>
                  <option value="1">Daily (1 day)</option>
                  <option value="3">Every 3 days</option>
                  <option value="7">Weekly (7 days)</option>
                  <option value="14">Biweekly (14 days)</option>
                </SmartSelect>
              </label>
              <label className="flex items-center justify-between gap-2 text-slate-700">
                <span>Auto Snapshot Interval:</span>
                <SmartSelect
                  value={String(au.autoSnapHours ?? 6)}
                  onChange={(e) =>
                    onUpdateAutoSettings({ ...au, autoSnapHours: Number(e.target.value) })
                  }
                  className="rounded border border-slate-300 bg-white px-2 py-1"
                >
                  <option value="0">Off</option>
                  <option value="1">Every 1 hour</option>
                  <option value="6">Every 6 hours</option>
                  <option value="12">Every 12 hours</option>
                  <option value="24">Every 24 hours</option>
                  <option value="168">Weekly (168h)</option>
                </SmartSelect>
              </label>
            </div>
            <div className="pt-2">
              <button
                type="button"
                onClick={onCreateMissingAdmissions}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
              >
                <Zap className="h-3.5 w-3.5" /> Create Missing Admissions Now
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Automatic Folder Sync + Document & PDF Center */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-blue-600" />
            <h2 className="text-base font-bold text-slate-900">Automatic Folder Sync</h2>
          </div>
          <p className="text-xs text-slate-500">
            {vaultEnabled ? (
              <>
                Encrypted Vault Mode is active — this folder receives password-locked{' '}
                <code>BFA_Director_Vault.xlsx</code> and <code>BFA_Director_Vault_Portal.html</code> (no plaintext files).
              </>
            ) : (
              <>
                Link a local folder (Chrome / Edge desktop) to write <code>BFA_Academy_Backup.json</code> and{' '}
                <code>BFA_Academy_Data.xlsx</code> on demand.
              </>
            )}
          </p>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            Status:{' '}
            <strong className={folderName ? 'text-emerald-700' : 'text-slate-700'}>
              {folderName ? `Linked to "${folderName}"` : 'No folder linked'}
            </strong>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onChooseBackupFolder}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <FolderOpen className="h-3.5 w-3.5" /> Choose Backup Folder
            </button>
            {folderName && (
              <>
                <button
                  type="button"
                  disabled={folderSyncing}
                  onClick={onSyncFolderNow}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" /> {folderSyncing ? 'Syncing...' : 'Save Now'}
                </button>
                <button
                  type="button"
                  onClick={onDisconnectBackupFolder}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                >
                  <Unplug className="h-3.5 w-3.5" /> Disconnect Folder
                </button>
              </>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">Document &amp; PDF Center</h2>
          </div>
          <p className="text-xs text-slate-500">
            Generate standalone branded PDF documents directly from any Student, Admission, Fee Receipt, Result, or Exam record.
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor="pdfTableSelect" className="mb-1 block text-[11px] font-semibold text-slate-600">
                Record Module
              </label>
              <SmartSelect
                id="pdfTableSelect"
                value={pdfTable}
                onChange={(e) => setPdfTable(e.target.value as PdfTableKey)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="students">Student Profile PDF</option>
                <option value="admissions">Admission Form PDF</option>
                <option value="fees">Fee Receipt PDF</option>
                <option value="results">Result Card PDF</option>
                <option value="exams">Exam Schedule PDF</option>
              </SmartSelect>
            </div>
            <div>
              <label htmlFor="pdfRecordSelect" className="mb-1 block text-[11px] font-semibold text-slate-600">
                Select Record
              </label>
              <SmartSelect
                id="pdfRecordSelect"
                value={effectivePdfId}
                onChange={(e) => setPdfRecordId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                {pdfRecords.length === 0 ? (
                  <option value="">No records available</option>
                ) : (
                  pdfRecords.map((rec) => (
                    <option key={rec.id} value={rec.id}>
                      {rec.label}
                    </option>
                  ))
                )}
              </SmartSelect>
            </div>
          </div>
          <button
            type="button"
            disabled={!effectivePdfId}
            onClick={() => {
              if (!effectivePdfId) return;
              onDownloadRecordPdf(pdfTable, effectivePdfId);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-300 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" /> Download Branded PDF
          </button>
        </div>
      </div>

      {/* Restore Points & Scheduled Delayed Restore */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-slate-600" />
            <h2 className="text-base font-bold text-slate-900">Restore Points &amp; Scheduled Recovery</h2>
          </div>
          <button
            type="button"
            onClick={onCreateRestorePoint}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            + Create Restore Point
          </button>
        </div>

        {au.schedSnapId && au.schedRestoreAt && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-700 shrink-0" />
              <span>
                Scheduled restore queued: <strong>{scheduledSnap?.label || au.schedSnapId}</strong> · Scheduled for{' '}
                <strong className="font-mono-num">{new Date(au.schedRestoreAt).toLocaleString()}</strong>
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onApplyScheduledRestoreNow}
                className="rounded-md bg-amber-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800"
              >
                Apply Now
              </button>
              <button
                type="button"
                onClick={onCancelScheduledRestore}
                className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          {db.restorePoints.map((rp) => (
            <div
              key={rp.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            >
              <div>
                <span className="font-semibold text-slate-900">{rp.label}</span>
                <span className="ml-2 font-mono-num text-slate-500">
                  {new Date(rp.createdAt).toLocaleString()}
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onRestorePoint(rp.id)}
                  className="inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50"
                >
                  <RotateCcw className="h-3 w-3" /> Restore
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteRestorePoint(rp.id)}
                  className="rounded border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
          {db.restorePoints.length === 0 && (
            <p className="text-xs text-slate-500">No restore points created yet.</p>
          )}
        </div>

        {db.restorePoints.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs">
            <span className="font-semibold text-slate-700">Schedule Delayed Restore:</span>
            <SmartSelect
              aria-label="Snapshot for scheduled restore"
              value={effectiveSchedSnapId}
              onChange={(e) => setSchedSnapId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {db.restorePoints.map((rp) => (
                <option key={rp.id} value={rp.id}>
                  {rp.label} ({new Date(rp.createdAt).toLocaleTimeString()})
                </option>
              ))}
            </SmartSelect>
            <SmartSelect
              aria-label="Scheduled restore delay"
              value={schedDelayHours}
              onChange={(e) => setSchedDelayHours(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="0">Immediate</option>
              <option value="1">In 1 hour</option>
              <option value="6">In 6 hours</option>
              <option value="24">In 24 hours</option>
            </SmartSelect>
            <button
              type="button"
              onClick={() => {
                if (!effectiveSchedSnapId) return;
                onScheduleRestore(effectiveSchedSnapId, Number(schedDelayHours) || 0);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Clock className="h-3.5 w-3.5" /> Schedule Restore
            </button>
          </div>
        )}
      </div>

      {/* Danger Zone */}
      <div className="rounded-xl border border-red-200 bg-red-50/30 p-5">
        <div className="flex items-center gap-2 text-red-700">
          <AlertTriangle className="h-4 w-4" />
          <h2 className="text-base font-bold">Danger Zone — Table Maintenance</h2>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Clearing a table automatically creates a Restore Point first.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {(
            [
              'students',
              'admissions',
              'attendance',
              'exams',
              'results',
              'fees',
              'staff',
              'staffAttendance',
              'timetable',
              'notices',
            ] as const
          ).map((tbl) => (
            <button
              key={tbl}
              type="button"
              onClick={() => onClearTable(tbl)}
              className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 capitalize whitespace-nowrap"
            >
              Clear {tbl}
            </button>
          ))}
        </div>
        <div className="mt-4 space-y-2 border-t border-red-200 pt-4">
          <div className="text-xs font-semibold text-red-800">
            Remove Current Director Account &amp; Workspace
          </div>
          <p className="text-[11px] text-slate-600">
            Deletes only the active Director account (&ldquo;{db.securityConfig?.academyName || 'SmartCampus'}&rdquo;) and its local/synced records. Any other Director accounts remain untouched.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <SmartInput
              aria-label="Type DELETE to confirm Director account removal"
              value={eraseText}
              onChange={(e) => setEraseText(e.target.value)}
              placeholder="Type DELETE to remove"
              className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                if (eraseText.trim() !== 'DELETE') {
                  onToast('Type DELETE in capital letters to confirm.', 'error');
                  return;
                }
                onEraseAll();
                setEraseText('');
              }}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
            >
              Remove Director Account &amp; Workspace
            </button>
          </div>
        </div>
      </div>

      {unencryptedGuardOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Director Verification Required for Unencrypted Export"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setGuardErr('');
              if (!guardUser.trim() || !guardPass) {
                setGuardErr('Enter both Director Username and Director Password.');
                return;
              }
              try {
                const resp = await fetch('/api/director-vault/verify', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    workspaceId: activeWorkspaceId,
                    directorUsername: guardUser.trim(),
                    directorPassword: guardPass,
                  }),
                });
                const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
                if (!resp.ok || !data.ok) {
                  setGuardErr(data.error || 'Incorrect Director Username or Password.');
                  return;
                }
                const mode = unencryptedGuardOpen;
                setUnencryptedGuardOpen(null);
                setGuardPass('');
                if (mode === 'xlsx') onBackupFullXlsx();
                else if (mode === 'xlsx-data') onExportXlsx();
                else if (mode === 'xls') onExportExcelXml();
                else if (mode === 'json') {
                  onBackupJSON();
                  setBackupDownloaded(true);
                } else if (mode === 'csv') onExportAllCSV();
                else onDownloadLiveExcel();
              } catch (err) {
                setGuardErr(err instanceof Error ? err.message : 'Unable to verify Director credentials.');
              }
            }}
            className="w-full max-w-md rounded-2xl border border-amber-400/60 bg-slate-900 p-6 text-slate-100 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-2.5">
              <Lock className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-white">Director Verification Required</h3>
                <p className="mt-1 text-xs text-slate-300">
                  Encrypted Vault Mode is active. Enter the <strong>Director Username</strong> and{' '}
                  <strong>Director Password</strong> before exporting an unencrypted copy.
                </p>
              </div>
            </div>
            {guardErr && (
              <div role="alert" className="rounded-lg border border-red-500/50 bg-red-950/70 px-3 py-2 text-xs font-semibold text-red-200">
                {guardErr}
              </div>
            )}
            <div className="space-y-3">
              <div>
                <label htmlFor="exportGuardUser" className="mb-1 block text-xs font-semibold text-slate-300">
                  Director Username *
                </label>
                <input
                  id="exportGuardUser"
                  value={guardUser}
                  onChange={(e) => setGuardUser(e.target.value)}
                  required
                  autoComplete="username"
                  placeholder="Enter Director username"
                  className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label htmlFor="exportGuardPass" className="mb-1 block text-xs font-semibold text-slate-300">
                  Director Password *
                </label>
                <input
                  id="exportGuardPass"
                  type="password"
                  value={guardPass}
                  onChange={(e) => setGuardPass(e.target.value)}
                  required
                  autoComplete="current-password"
                  placeholder="Enter Director password"
                  className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setUnencryptedGuardOpen(null);
                  setGuardErr('');
                  setGuardPass('');
                }}
                className="rounded-lg border border-slate-600 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-500"
              >
                Verify &amp; Export
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
