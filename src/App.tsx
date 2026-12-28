import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, CheckSquare, CreditCard, Lock, Megaphone, MessageCircle, Plus, Shield, Sparkles, Users, X } from 'lucide-react';
import type {
  AcceptedUpdateRecord,
  AcademyDB,
  Admission,
  BiometricProfile,
  BiometricVerificationProof,
  EditionConfig,
  FeePayment,
  InstitutionLevel,
  ProgrammerStatusPublic,
  ResultRecord,
  SavedDocumentTemplate,
  SectionId,
  SoftwareUpdateRelease,
  Student,
  UserAccount,
  WorkspaceSummary,
} from './types/academy';
import {
  academicYear,
  attachRecoveryKeyToConfig,
  buildCSV,
  buildDefaultFeeRowForClass,
  buildFeeSummaryMap,
  calculateStructTotal,
  canManageDirectorInEnvironment,
  canUser,
  checkCampusGeofence,
  compactDbForStorage,
  createSecurityEvent,
  createSeedDB,
  createUserRecord,
  assignSequentialRollNumbersAllClasses,
  deduplicateStudentRollNumbers,
  defaultDmcConfig,
  defaultFeeCardConfig,
  DEFAULT_TIMETABLE_PERIODS,
  filterDatabaseByInstitutionLevel,
  generateAllRoleConnectionPasswords,
  generateDirectorRecoveryKey,
  getBellAlerts,
  getDefaultClassesForInstitutionLevel,
  getInstitutionDescriptor,
  hasAnyConnectionPasswordConfigured,
  INSTITUTION_LEVEL_META,
  isClassInInstitutionLevel,
  isRemoteLanClientHost,
  isSectionVisible,
  registerDirectorMasterAccount,
  removeDirectorWorkspace,
  resolveEffectiveInstitutionLevel,
  ROLE_HOME,
  ROLE_LABELS,
  rotateDirectorPassword,
  setRoleConnectionPassword,
  SIDEBAR_SECTION_META,
  todayISO,
  uid,
  verifyDirectorRecoveryKey,
  verifyRoleConnectionPassword,
  verifyUserCredentials,
  visibleStudentsForUser,
} from './utils/academyLogic';
import {
  deriveVaultKey,
  evaluatePasswordStrength,
  generateStrongPassword,
} from './utils/crypto';
import {
  buildConsolidatedUpdateNotifications,
  PROGRAMMER_OWNER_EMAIL,
  verifyBiometricAssertion,
} from './utils/programmerGovernance';
import { programmerApiFetch } from './utils/programmerClientFallback';
import {
  buildExcelXmlBlob,
  buildXlsxBlob,
  clearStoredFolderHandle,
  getStoredFolderHandle,
  parseUniversalBackup,
  pickBackupFolder,
  RECORD_PDF_META,
  renderRecordPdf,
  sanitizeFilename,
  syncEncryptedDirectoryHandle,
  syncLiveExcelDestination,
  syncToBackupFolder,
  type ParsedBackupResult,
  type PdfTableKey,
} from './utils/exportRestore';
import { EncryptedWorkbookError } from './utils/xlsxOffcrypto';
import { type BiometricLoginOption, LoginGate } from './components/LoginGate';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { Footer } from './components/Footer';
import { SecretPasswordInput } from './components/SecretPasswordInput';
import { DashboardSection } from './components/DashboardSection';
import { StudentsSection } from './components/StudentsSection';
import { AdmissionsSection } from './components/AdmissionsSection';
import { AttendanceSection } from './components/AttendanceSection';
import { ExamsSection, ResultsSection } from './components/ExamsResultsSection';
import { FeesSection } from './components/FeesSection';
import { NoticesSection, StaffSection, TimetableSection } from './components/StaffTimetableNoticesSection';
const BiometricSection = lazy(() =>
  import('./components/BiometricSection').then((m) => ({ default: m.BiometricSection }))
);
const SalaryCalculatorSection = lazy(() =>
  import('./components/SalaryCalculatorSection').then((m) => ({ default: m.SalaryCalculatorSection }))
);
const SwatDmcModal = lazy(() =>
  import('./components/SwatDmcModal').then((m) => ({ default: m.SwatDmcModal }))
);
const StaffPortalSection = lazy(() =>
  import('./components/PortalsSection').then((m) => ({ default: m.StaffPortalSection }))
);
const StudentPortalSection = lazy(() =>
  import('./components/PortalsSection').then((m) => ({ default: m.StudentPortalSection }))
);
const UsersSection = lazy(() =>
  import('./components/UsersSection').then((m) => ({ default: m.UsersSection }))
);
const AssistantSection = lazy(() =>
  import('./components/AssistantSection').then((m) => ({ default: m.AssistantSection }))
);
const Campus3DSection = lazy(() =>
  import('./components/Campus3DSection').then((m) => ({ default: m.Campus3DSection }))
);
const MapsSection = lazy(() =>
  import('./components/MapsSection').then((m) => ({ default: m.MapsSection }))
);
const DataSettingsSection = lazy(() =>
  import('./components/DataSettingsSection').then((m) => ({ default: m.DataSettingsSection }))
);
const ProgrammerSection = lazy(() =>
  import('./components/ProgrammerSection').then((m) => ({ default: m.ProgrammerSection }))
);
import {
  createDefaultAcademicsData,
  defaultEditionConfig,
  resolveEffectiveHiddenSections,
  runAutoAnnualPromotionCheck,
} from './utils/promotionEdition';
const UpdateCenterModal = lazy(() =>
  import('./components/UpdateCenterModal').then((m) => ({ default: m.UpdateCenterModal }))
);
const PromotionCenterModal = lazy(() =>
  import('./components/PromotionCenterModal').then((m) => ({ default: m.PromotionCenterModal }))
);
const SidebarEditionCustomizerModal = lazy(() =>
  import('./components/SidebarEditionCustomizerModal').then((m) => ({
    default: m.SidebarEditionCustomizerModal,
  }))
);
import { OfflineIndicator } from './components/PWAInstallButton';
import { mergeSoftwareUpdates, subscribeCloudSoftwareUpdates } from './utils/cloudUpdates';

const AcademicsHubSection = lazy(() =>
  import('./components/AcademicsHubSection').then((m) => ({ default: m.AcademicsHubSection }))
);
const PaidSuiteSection = lazy(() =>
  import('./components/PaidSuiteSection').then((m) => ({ default: m.PaidSuiteSection }))
);

const ModuleLoadingFallback = (
  <div className="rounded-2xl border border-slate-200 bg-white/80 p-8 text-center shadow-xs">
    <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
    <p className="mt-2.5 text-xs font-semibold text-slate-600">Loading module...</p>
  </div>
);
import {
  CANVAS_BACKDROP_STORAGE_KEY,
  type CanvasBackdropId,
  getRoleTheme,
  resolveCanvasBackdrop,
} from './utils/roleThemes';
import {
  getSoundTheme,
  isClickSoundEnabled,
  playClickSound,
  setClickSoundEnabled as persistClickSoundEnabled,
  setSoundTheme as persistSoundTheme,
  type SoundThemeId,
} from './utils/uiSound';
import { DesktopWindowBar } from './components/DesktopWindowControls';
import {
  AlertsPanel,
  CommandPaletteModal,
  ConfirmModal,
  FeeCardsModal,
  type FeeCardDisplayOptions,
  Student360Modal,
  WhatsAppModal,
  type WhatsAppTab,
} from './components/Modals';
import { PrintPayload, PrintView } from './components/PrintView';
import { isQuotaExceededError } from './firebase';
import { DynamicSchemaProvider } from './context/DynamicSchemaContext';
import { useFirebase } from './context/FirebaseContext';
import {
  type DocMetadataMap,
  fetchOnlineDirectorDirectoryWithStatus,
  memberToUserAccount,
  migrateLocalWorkspaceToCloud,
  subscribeToSchoolData,
  type SubscriptionPatch,
  syncDiffToCloud,
  upsertOnlineDirectorDirectory,
} from './utils/cloudSync';
import {
  buildOnlineDirectoryEntry,
  classifyWorkspaceAccountMode,
  loadCachedOnlineDirectory,
  mergeDirectorDatabases,
  mergeWorkspaceSummariesWithOnlineDirectory,
  type OnlineDirectorDirectoryEntry,
  removeSystemGeneratedOfflineDirectors,
  resolveLoginPlatformMode,
  saveCachedOnlineDirectory,
} from './utils/directorSync';

const STORE_KEY = 'bfaAcademyManagement_v4';
const WORKSPACES_KEY = 'bfaAcademyWorkspaces_v1';
const ACTIVE_WS_KEY = 'bfaActiveWorkspace_v1';
const SESS_KEY = 'bfaSessUser';
const REM_KEY = 'bfaRememberUser';
const VAULT_SESS_KEY = 'bfaDirectorVaultKey';
const EDU_LEVEL_SESS_KEY = 'bfaActiveEduLevel_v1';
const EDU_LEVEL_MAP_KEY = 'bfaActiveEduLevelMap_v1';
const DEVICE_ID_KEY = 'bfaDeviceId_v1';

function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'DEV-SERVER';
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.trim()) return existing.trim();
    const bytes = new Uint8Array(6);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    const created = `DEV-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return 'DEV-BROWSER-1';
  }
}

function loadSavedEduLevelForWs(wsId: string): InstitutionLevel | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(EDU_LEVEL_MAP_KEY);
    if (raw) {
      const map = JSON.parse(raw) as Record<string, string>;
      const val = map[wsId || 'default'];
      if (val === 'school' || val === 'college' || val === 'university' || val === 'all') {
        return val;
      }
    }
  } catch {
    // ignore storage parse error
  }
  return null;
}

function saveEduLevelForWs(wsId: string, level: InstitutionLevel): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(EDU_LEVEL_MAP_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[wsId || 'default'] = level;
    localStorage.setItem(EDU_LEVEL_MAP_KEY, JSON.stringify(map));
    sessionStorage.setItem(EDU_LEVEL_SESS_KEY, level);
  } catch {
    // ignore storage errors
  }
}

/**
 * Single-copy compacted localStorage writer.
 * When an active workspace exists inside WORKSPACES_KEY, drops the duplicate STORE_KEY copy
 * to cut localStorage memory usage nearly in half.
 */
function persistWorkspacesToLocalStorage(
  workspacesMap: Record<string, AcademyDB>,
  activeWsId: string,
  fallbackDb: AcademyDB
): void {
  try {
    const compactedMap: Record<string, AcademyDB> = {};
    for (const [k, v] of Object.entries(workspacesMap)) {
      compactedMap[k] = compactDbForStorage(v);
    }
    if (Object.keys(compactedMap).length > 0 && activeWsId && compactedMap[activeWsId]) {
      localStorage.setItem(WORKSPACES_KEY, JSON.stringify(compactedMap));
      localStorage.setItem(ACTIVE_WS_KEY, activeWsId);
      localStorage.removeItem(STORE_KEY);
    } else {
      localStorage.removeItem(WORKSPACES_KEY);
      localStorage.removeItem(ACTIVE_WS_KEY);
      localStorage.setItem(STORE_KEY, JSON.stringify(compactDbForStorage(fallbackDb)));
    }
  } catch {
    // ignore storage quota errors
  }
}

function normalizeAcademyDB(parsed: Partial<AcademyDB>): AcademyDB {
  const existingDir = Array.isArray(parsed.users)
    ? parsed.users.find((u) => u.role === 'director')
    : undefined;
  const legacyUnconfiguredDirector =
    !parsed.securityConfig &&
    Boolean(existingDir && existingDir.username === 'director' && verifyUserCredentials(existingDir, 'director123'));
  const hasDir = Boolean(existingDir) && !legacyUnconfiguredDirector;
  const isExplicitlyEmpty = Array.isArray(parsed.students) && parsed.students.length === 0;
  const seed = createSeedDB(new Date(), {
    directorRegistered: hasDir,
    emptyRecords: isExplicitlyEmpty,
  });

  const rawStudents = Array.isArray(parsed.students) ? parsed.students : seed.students;
  const dedupedStudents = deduplicateStudentRollNumbers(rawStudents);
  const academicsDefaults = createDefaultAcademicsData(new Date(), dedupedStudents);
  const baseEdition = defaultEditionConfig();
  const normalizedEdition: EditionConfig = parsed.editionConfig
    ? {
        ...baseEdition,
        ...parsed.editionConfig,
        apiCredentials: {
          ...baseEdition.apiCredentials,
          ...(parsed.editionConfig.apiCredentials || {}),
        },
      }
    : baseEdition;
  const rawHidden = Array.isArray(parsed.securityConfig?.hiddenSections)
    ? parsed.securityConfig.hiddenSections
    : [];

  return {
    ...seed,
    ...parsed,
    students: dedupedStudents,
    guardians: Array.isArray(parsed.guardians) ? parsed.guardians : seed.guardians,
    admissions: Array.isArray(parsed.admissions) ? parsed.admissions : seed.admissions,
    subjects: Array.isArray(parsed.subjects) ? parsed.subjects : seed.subjects,
    attendance: Array.isArray(parsed.attendance) ? parsed.attendance : seed.attendance,
    exams: Array.isArray(parsed.exams) ? parsed.exams : seed.exams,
    results: Array.isArray(parsed.results) ? parsed.results : seed.results,
    fees: Array.isArray(parsed.fees) ? parsed.fees : seed.fees,
    expenses: Array.isArray(parsed.expenses) ? parsed.expenses : seed.expenses,
    classes: Array.isArray(parsed.classes) && parsed.classes.length ? parsed.classes : seed.classes,
    feeStructureColumns:
      Array.isArray(parsed.feeStructureColumns) && parsed.feeStructureColumns.length
        ? parsed.feeStructureColumns
        : seed.feeStructureColumns,
    feeStructures: Array.isArray(parsed.feeStructures) ? parsed.feeStructures : seed.feeStructures,
    feeTypes: Array.isArray(parsed.feeTypes) && parsed.feeTypes.length ? parsed.feeTypes : seed.feeTypes,
    users: Array.isArray(parsed.users) && parsed.users.length ? parsed.users : seed.users,
    staff: Array.isArray(parsed.staff) ? parsed.staff : seed.staff,
    staffAttendance: Array.isArray(parsed.staffAttendance) ? parsed.staffAttendance : seed.staffAttendance,
    timetable: Array.isArray(parsed.timetable) ? parsed.timetable : seed.timetable,
    notices: Array.isArray(parsed.notices) ? parsed.notices : seed.notices,
    staffTasks: Array.isArray(parsed.staffTasks) ? parsed.staffTasks : seed.staffTasks,
    gateLogs: Array.isArray(parsed.gateLogs) ? parsed.gateLogs : seed.gateLogs,
    biometricProfiles: Array.isArray(parsed.biometricProfiles) ? parsed.biometricProfiles : seed.biometricProfiles,
    biometricLogs: Array.isArray(parsed.biometricLogs) ? parsed.biometricLogs : seed.biometricLogs,
    salaryRecords: Array.isArray(parsed.salaryRecords) ? parsed.salaryRecords : seed.salaryRecords,
    dmcConfig: parsed.dmcConfig ? { ...defaultDmcConfig(), ...parsed.dmcConfig } : seed.dmcConfig,
    feeCardConfig: parsed.feeCardConfig
      ? { ...defaultFeeCardConfig(parsed.securityConfig?.academyName || 'SmartCampus'), ...parsed.feeCardConfig }
      : seed.feeCardConfig,
    savedDocTemplates: Array.isArray(parsed.savedDocTemplates) ? parsed.savedDocTemplates : [],
    activeDmcTemplateId: parsed.activeDmcTemplateId,
    activeFeeCardTemplateId: parsed.activeFeeCardTemplateId,
    acceptedUpdateIds: Array.isArray(parsed.acceptedUpdateIds) ? parsed.acceptedUpdateIds : [],
    acceptedUpdateHistory: Array.isArray(parsed.acceptedUpdateHistory) ? parsed.acceptedUpdateHistory : [],
    restorePoints: Array.isArray(parsed.restorePoints) ? parsed.restorePoints : [],
    autoSettings: parsed.autoSettings ? { ...seed.autoSettings, ...parsed.autoSettings } : seed.autoSettings,
    editionConfig: normalizedEdition,
    promotionHistory: Array.isArray(parsed.promotionHistory) ? parsed.promotionHistory : [],
    homeworkAssignments: Array.isArray(parsed.homeworkAssignments)
      ? parsed.homeworkAssignments
      : isExplicitlyEmpty
      ? []
      : academicsDefaults.homeworkAssignments,
    libraryBooks: Array.isArray(parsed.libraryBooks)
      ? parsed.libraryBooks
      : isExplicitlyEmpty
      ? []
      : academicsDefaults.libraryBooks,
    libraryIssues: Array.isArray(parsed.libraryIssues)
      ? parsed.libraryIssues
      : isExplicitlyEmpty
      ? []
      : academicsDefaults.libraryIssues,
    behaviorNotes: Array.isArray(parsed.behaviorNotes)
      ? parsed.behaviorNotes
      : isExplicitlyEmpty
      ? []
      : academicsDefaults.behaviorNotes,
    academicEvents: Array.isArray(parsed.academicEvents)
      ? parsed.academicEvents
      : isExplicitlyEmpty
      ? []
      : academicsDefaults.academicEvents,
    issuedCertificates: Array.isArray(parsed.issuedCertificates)
      ? parsed.issuedCertificates
      : [],
    syllabusUnits: Array.isArray(parsed.syllabusUnits)
      ? parsed.syllabusUnits
      : isExplicitlyEmpty
      ? []
      : academicsDefaults.syllabusUnits,
    transportRoutes: Array.isArray(parsed.transportRoutes)
      ? parsed.transportRoutes
      : isExplicitlyEmpty
      ? []
      : academicsDefaults.transportRoutes,
    hostelRooms: Array.isArray(parsed.hostelRooms)
      ? parsed.hostelRooms
      : isExplicitlyEmpty
      ? []
      : academicsDefaults.hostelRooms,
    onlinePaymentLinks: Array.isArray(parsed.onlinePaymentLinks)
      ? parsed.onlinePaymentLinks
      : [],
    timetablePeriods:
      Array.isArray(parsed.timetablePeriods) && parsed.timetablePeriods.length > 0
        ? parsed.timetablePeriods
        : seed.timetablePeriods || DEFAULT_TIMETABLE_PERIODS,
    customFieldSchemas:
      parsed.customFieldSchemas && typeof parsed.customFieldSchemas === 'object'
        ? parsed.customFieldSchemas
        : {},
    customListOptions:
      parsed.customListOptions && typeof parsed.customListOptions === 'object'
        ? parsed.customListOptions
        : {},
    securityConfig: parsed.securityConfig
      ? (() => {
          const baseHidden = resolveEffectiveHiddenSections(rawHidden, normalizedEdition);
          const alreadyMigrated = Boolean(parsed.securityConfig?.displayDefaultsV2Applied);
          const nextHidden = alreadyMigrated
            ? baseHidden
            : Array.from(new Set<SectionId>([...baseHidden, 'campus3d', 'campusMap']));
          return {
            ...seed.securityConfig,
            ...parsed.securityConfig,
            hiddenSections: nextHidden,
            displayDefaultsV2Applied: true,
          };
        })()
      : {
          ...seed.securityConfig,
          directorRegistered: hasDir,
          hiddenSections: Array.from(
            new Set<SectionId>([
              ...resolveEffectiveHiddenSections([], normalizedEdition),
              'campus3d',
              'campusMap',
            ])
          ),
          displayDefaultsV2Applied: true,
        },
    securityLogs: Array.isArray(parsed.securityLogs) ? parsed.securityLogs : [],
  };
}

function loadInitialWorkspaceStore(): {
  workspaces: Record<string, AcademyDB>;
  activeWorkspaceId: string;
  db: AcademyDB;
} {
  const emptyFallback = createSeedDB(new Date(), { directorRegistered: false, emptyRecords: true });
  try {
    const rawMap = localStorage.getItem(WORKSPACES_KEY);
    if (rawMap) {
      const parsedMap = JSON.parse(rawMap) as Record<string, Partial<AcademyDB>>;
      const normalizedMap: Record<string, AcademyDB> = {};
      if (parsedMap && typeof parsedMap === 'object') {
        for (const [wsId, wsData] of Object.entries(parsedMap)) {
          if (wsId && wsData && typeof wsData === 'object') {
            normalizedMap[wsId] = normalizeAcademyDB(wsData);
          }
        }
      }
      const cleaned = removeSystemGeneratedOfflineDirectors(normalizedMap);
      const finalMap = cleaned.workspaces;
      const finalIds = Object.keys(finalMap);
      const savedActive = localStorage.getItem(ACTIVE_WS_KEY) || '';
      const activeId = savedActive && finalMap[savedActive] ? savedActive : finalIds[0] || '';
      if (localStorage.getItem('bfa_display_defaults_v2') !== '1') {
        try {
          localStorage.setItem('bfa_click_sound_enabled', '0');
          localStorage.setItem('bfa_display_defaults_v2', '1');
        } catch {
          // ignore storage errors
        }
      }
      const nextActiveDb = activeId ? finalMap[activeId] : emptyFallback;
      if (cleaned.changed) {
        persistWorkspacesToLocalStorage(finalMap, activeId, nextActiveDb);
      }
      return { workspaces: finalMap, activeWorkspaceId: activeId, db: nextActiveDb };
    }

    const rawLegacy = localStorage.getItem(STORE_KEY);
    if (rawLegacy) {
      const normalizedLegacy = normalizeAcademyDB(JSON.parse(rawLegacy) as Partial<AcademyDB>);
      if (normalizedLegacy.securityConfig?.directorRegistered) {
        const migratedId = 'WS-DEFAULT';
        const cleaned = removeSystemGeneratedOfflineDirectors({ [migratedId]: normalizedLegacy });
        persistWorkspacesToLocalStorage(cleaned.workspaces, migratedId, normalizedLegacy);
        return { workspaces: cleaned.workspaces, activeWorkspaceId: migratedId, db: normalizedLegacy };
      }
    }
  } catch {
    // Fall back cleanly without creating fake system directors
  }
  localStorage.setItem(STORE_KEY, JSON.stringify(emptyFallback));
  return { workspaces: {}, activeWorkspaceId: '', db: emptyFallback };
}

const FALLBACK_SECTION_ORDER: SectionId[] = [
  'students',
  'admissions',
  'attendance',
  'fees',
  'exams',
  'results',
  'academicsHub',
  'staff',
  'timetable',
  'notices',
  'studentPortal',
  'staffPortal',
  'biometric',
  'payroll',
  'campus3d',
  'campusMap',
  'schoolAssistant',
  'userManagement',
  'dataSettings',
];

function pickFallbackSection(
  user: UserAccount,
  hidden: SectionId[],
  editionConfig?: EditionConfig
): SectionId {
  const home = ROLE_HOME[user.role];
  if (isSectionVisible(user, home, hidden, editionConfig)) return home;
  const preferred = FALLBACK_SECTION_ORDER.find((id) =>
    isSectionVisible(user, id, hidden, editionConfig)
  );
  if (preferred) return preferred;
  return (
    SIDEBAR_SECTION_META.find((m) => isSectionVisible(user, m.id, hidden, editionConfig))?.id || home
  );
}

export default function App() {
  const isDesktopApp = typeof window !== 'undefined' && Boolean(window.bfaDesktop?.isDesktop);

  const [initialBoot] = useState(() => {
    const store = loadInitialWorkspaceStore();
    let { workspaces, activeWorkspaceId, db } = store;
    const allowDirectorInEnv =
      typeof window !== 'undefined' && canManageDirectorInEnvironment(Boolean(window.bfaDesktop?.isDesktop));
    let userId: string | null = sessionStorage.getItem(SESS_KEY) || localStorage.getItem(REM_KEY) || null;
    let vaultKey: string | null = sessionStorage.getItem(VAULT_SESS_KEY) || null;

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' && allowDirectorInEnv) {
      if (!db.securityConfig.directorRegistered || !db.users.some((u) => u.role === 'director')) {
        const res = registerDirectorMasterAccount(db, {
          academyName: db.securityConfig.academyName || 'SmartCampus',
          directorName: 'Academy Director',
          username: 'director',
          password: 'director123',
          phone: '0300-0000001',
        });
        db = res.db;
        vaultKey = res.vaultKey;
        userId = res.director.id;
        const wsId = activeWorkspaceId || uid('WS');
        activeWorkspaceId = wsId;
        workspaces = { ...workspaces, [wsId]: db };
        persistWorkspacesToLocalStorage(workspaces, wsId, db);
        sessionStorage.setItem(SESS_KEY, userId);
        sessionStorage.setItem(VAULT_SESS_KEY, vaultKey);
      } else {
        const dir = db.users.find((u) => u.role === 'director' && u.active);
        if (dir) {
          userId = dir.id;
          sessionStorage.setItem(SESS_KEY, dir.id);
          if (!vaultKey && verifyUserCredentials(dir, 'director123')) {
            vaultKey = deriveVaultKey('director123', db.securityConfig.vaultSalt);
            sessionStorage.setItem(VAULT_SESS_KEY, vaultKey);
          }
        }
      }
    } else if (
      params.get('autostart') === '1' &&
      typeof window !== 'undefined' &&
      ['localhost', '127.0.0.1'].includes(window.location.hostname)
    ) {
      let adminUser = db.users.find((u) => u.role === 'admin' && u.active);
      if (!adminUser) {
        adminUser = createUserRecord({
          username: 'admin',
          password: generateStrongPassword(12),
          role: 'admin',
          name: 'System Admin',
        });
        adminUser.id = 'USR-PREVIEW-ADMIN';
        db = { ...db, users: [...db.users, adminUser] };
        const wsId = activeWorkspaceId || uid('WS');
        activeWorkspaceId = wsId;
        workspaces = { ...workspaces, [wsId]: db };
        persistWorkspacesToLocalStorage(workspaces, wsId, db);
      }
      userId = adminUser.id;
      sessionStorage.setItem(SESS_KEY, userId);
    }

    let activeUser = db.users.find((u) => u.id === userId && u.active) || null;
    if (
      activeUser &&
      activeUser.role === 'director' &&
      !allowDirectorInEnv &&
      db.securityConfig?.directorDesktopOnly === true
    ) {
      activeUser = null;
      userId = null;
      vaultKey = null;
      sessionStorage.removeItem(SESS_KEY);
      sessionStorage.removeItem(VAULT_SESS_KEY);
      localStorage.removeItem(REM_KEY);
    }
    if (!activeUser || activeUser.role !== 'director') {
      vaultKey = null;
      sessionStorage.removeItem(VAULT_SESS_KEY);
    }

    return { workspaces, activeWorkspaceId, db, userId, vaultKey };
  });

  const [workspaces, setWorkspaces] = useState<Record<string, AcademyDB>>(() => initialBoot.workspaces);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(() => initialBoot.activeWorkspaceId);
  const [db, setDb] = useState<AcademyDB>(() => initialBoot.db);
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => initialBoot.userId);
  const [directorVaultKey, setDirectorVaultKey] = useState<string | null>(() => initialBoot.vaultKey);
  const [activeEducationLevel, setActiveEducationLevel] = useState<InstitutionLevel>(() => {
    const persisted = loadSavedEduLevelForWs(initialBoot.activeWorkspaceId);
    const saved = sessionStorage.getItem(EDU_LEVEL_SESS_KEY);
    const sessionLevel =
      saved === 'school' || saved === 'college' || saved === 'university' || saved === 'all' ? saved : null;
    return resolveEffectiveInstitutionLevel(
      initialBoot.db.securityConfig?.institutionLevel,
      null,
      persisted || sessionLevel
    );
  });

  // Programmer governance, owner-device lock, and selective software updates
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const [programmerToken, setProgrammerToken] = useState<string | null>(null);
  const [programmerStatus, setProgrammerStatus] = useState<ProgrammerStatusPublic | null>(null);
  const [localSoftwareUpdates, setLocalSoftwareUpdates] = useState<SoftwareUpdateRelease[]>([]);
  const [cloudSoftwareUpdates, setCloudSoftwareUpdates] = useState<SoftwareUpdateRelease[]>([]);
  const softwareUpdates = useMemo(
    () => mergeSoftwareUpdates(localSoftwareUpdates, cloudSoftwareUpdates),
    [localSoftwareUpdates, cloudSoftwareUpdates]
  );
  const [acceptedUpdateHistory, setAcceptedUpdateHistory] = useState<AcceptedUpdateRecord[]>(
    () => initialBoot.db.acceptedUpdateHistory || []
  );
  const [updatesAllowedForWorkspace, setUpdatesAllowedForWorkspace] = useState<boolean>(false);
  const [dismissedUpdateBannerSig, setDismissedUpdateBannerSig] = useState<string>('');
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateModalInitialId, setUpdateModalInitialId] = useState<string | null>(null);
  const [remoteProgrammerModalOpen, setRemoteProgrammerModalOpen] = useState(false);
  const [remoteProgUser, setRemoteProgUser] = useState('');
  const [remoteProgPw, setRemoteProgPw] = useState('');
  const [remoteProgAuthorizeDevice, setRemoteProgAuthorizeDevice] = useState(true);
  const [remoteProgBusy, setRemoteProgBusy] = useState(false);
  const [remoteProgErr, setRemoteProgErr] = useState('');

  const [onlineDirectory, setOnlineDirectory] = useState<OnlineDirectorDirectoryEntry[]>(() =>
    loadCachedOnlineDirectory()
  );

  const fb = useFirebase();
  const isCloudSession = Boolean(
    fb.firebaseUser && fb.emailVerified && fb.cloudMember && fb.cloudMember.active && fb.cloudSchoolId
  );
  const loginPlatformModeForSession = resolveLoginPlatformMode({
    isDesktopApp,
    search: typeof window !== 'undefined' ? window.location.search : '',
  });
  const cloudUserAccount = useMemo(() => {
    if (!isCloudSession || !fb.cloudMember) return null;
    const acc = memberToUserAccount(fb.cloudMember);
    // Keep APK strictly Student/Teacher/Staff and Desktop strictly Director/Admin
    if (
      loginPlatformModeForSession === 'mobile-member' &&
      (acc.role === 'director' || acc.role === 'admin')
    ) {
      return null;
    }
    if (
      loginPlatformModeForSession === 'desktop-director' &&
      acc.role !== 'director' &&
      acc.role !== 'admin'
    ) {
      return null;
    }
    return acc;
  }, [isCloudSession, fb.cloudMember, loginPlatformModeForSession]);

  // Brute-force lockout protection
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState<number | null>(null);

  const currentUser = useMemo(
    () => cloudUserAccount || db.users.find((u) => u.id === currentUserId && u.active) || null,
    [cloudUserAccount, db.users, currentUserId]
  );

  const scopedDb = useMemo(
    () => filterDatabaseByInstitutionLevel(db, currentUser, activeEducationLevel),
    [db, currentUser, activeEducationLevel]
  );

  const effectiveEduScope: InstitutionLevel =
    currentUser && (currentUser.role === 'director' || currentUser.role === 'admin')
      ? activeEducationLevel
      : db.securityConfig?.institutionLevel || 'all';

  const scopedFeeMap = useMemo(() => buildFeeSummaryMap(scopedDb), [scopedDb]);

  const hiddenSections = useMemo(
    () => db.securityConfig?.hiddenSections || [],
    [db.securityConfig?.hiddenSections]
  );

  const [activeSection, setActiveSection] = useState<SectionId>(() => {
    if (!initialBoot.userId) return 'dashboard';
    const bootUser = initialBoot.db.users.find((u) => u.id === initialBoot.userId && u.active) || null;
    if (!bootUser) return 'dashboard';
    const bootHidden = initialBoot.db.securityConfig?.hiddenSections || [];
    return pickFallbackSection(bootUser, bootHidden, initialBoot.db.editionConfig);
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [autoHideBars, setAutoHideBars] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bfa_autohide_bars') === '1';
    } catch {
      return false;
    }
  });
  const [hoverSidebarOpen, setHoverSidebarOpen] = useState(false);
  const [hoverTopbarOpen, setHoverTopbarOpen] = useState(false);
  const [footerCollapsed, setFooterCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bfa_footer_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [hoverFooterOpen, setHoverFooterOpen] = useState(false);
  const [clickSoundEnabled, setClickSoundEnabled] = useState<boolean>(() => isClickSoundEnabled());
  const [soundTheme, setSoundTheme] = useState<SoundThemeId>(() => getSoundTheme());
  const [sidebarCustomizerOpen, setSidebarCustomizerOpen] = useState(false);
  const [promotionModalOpen, setPromotionModalOpen] = useState(false);
  const autoPromoCheckedRef = useRef<string>('');
  const [assistantPrompt, setAssistantPrompt] = useState<string>('');
  const [backdropId, setBackdropId] = useState<CanvasBackdropId>(() => {
    try {
      const saved = localStorage.getItem(CANVAS_BACKDROP_STORAGE_KEY) as CanvasBackdropId | null;
      return saved || 'role-default';
    } catch {
      return 'role-default';
    }
  });

  const handleToggleAutoHideBars = useCallback(() => {
    setAutoHideBars((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('bfa_autohide_bars', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      if (next) {
        setHoverSidebarOpen(false);
        setHoverTopbarOpen(false);
        setHoverFooterOpen(false);
      } else {
        setSidebarCollapsed(false);
        setFooterCollapsed(false);
        try {
          localStorage.setItem('bfa_footer_collapsed', '0');
        } catch {
          // ignore storage errors
        }
      }
      return next;
    });
  }, []);

  const handleToggleFooterHidden = useCallback(() => {
    setFooterCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('bfa_footer_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      setHoverFooterOpen(false);
      return next;
    });
  }, []);

  const handleToggleClickSound = useCallback(() => {
    setClickSoundEnabled((prev) => {
      const next = !prev;
      persistClickSoundEnabled(next);
      if (next) playClickSound(true);
      return next;
    });
  }, []);

  const handleSelectSoundTheme = useCallback((theme: SoundThemeId) => {
    setSoundTheme(theme);
    persistSoundTheme(theme);
    playClickSound(true, theme);
  }, []);

  // Global subtle click sound for buttons, nav options & interactive controls when enabled
  useEffect(() => {
    if (!clickSoundEnabled) return;
    const onGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest('button, a, [role="button"], tr[data-testid^="sidebar-edu-level-"]');
      if (interactive) {
        playClickSound();
      }
    };
    document.addEventListener('click', onGlobalClick, true);
    return () => document.removeEventListener('click', onGlobalClick, true);
  }, [clickSoundEnabled]);

  // Modals & Cross-Section Prefills
  const [student360Id, setStudent360Id] = useState<string | null>(null);
  const [prefillFeeStudentId, setPrefillFeeStudentId] = useState<string>('');
  const [prefillResultStudentId, setPrefillResultStudentId] = useState<string>('');

  const [feeCardModalIds, setFeeCardModalIds] = useState<string[] | null | undefined>(undefined);
  const [dmcModalResult, setDmcModalResult] = useState<ResultRecord | null>(null);
  const [waModal, setWaModal] = useState<{
    mode: WhatsAppTab;
    studentId?: string;
    payment?: FeePayment;
    date?: string;
  } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);
  const [printPayload, setPrintPayload] = useState<PrintPayload>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string; type: 'success' | 'error' }[]>([]);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Folder sync & universal restore states
  const [backupFolderHandle, setBackupFolderHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [folderSyncing, setFolderSyncing] = useState(false);
  const [liveExcelPath, setLiveExcelPath] = useState<string | null>(null);
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [isRemoteLanClient, setIsRemoteLanClient] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? isRemoteLanClientHost(window.location.hostname, Boolean(window.bfaDesktop?.isDesktop))
      : false
  );
  const lastExcelDigestRef = useRef<string>('');
  const excelVersionRef = useRef<number>(0);
  const hadPreviousExcelSyncRef = useRef<boolean>(Boolean(initialBoot.db.autoSettings?.lastExcelSyncAt));
  const serverVersionRef = useRef<number>(0);
  const localDirtyRef = useRef<boolean>(false);
  const pushTimerRef = useRef<number | null>(null);
  const latestDbRef = useRef<AcademyDB>(db);
  latestDbRef.current = db;
  const workspacesRef = useRef<Record<string, AcademyDB>>(workspaces);
  workspacesRef.current = workspaces;
  const activeWorkspaceIdRef = useRef<string>(activeWorkspaceId);
  activeWorkspaceIdRef.current = activeWorkspaceId;
  const currentUserIdRef = useRef<string | null>(currentUserId);
  currentUserIdRef.current = currentUserId;
  const [pendingUniversalRestore, setPendingUniversalRestore] = useState<{
    result: ParsedBackupResult;
    filename: string;
  } | null>(null);
  const [pendingEncryptedRestore, setPendingEncryptedRestore] = useState<{
    file: File;
    filename: string;
    error?: string;
  } | null>(null);
  const [restoreDirUser, setRestoreDirUser] = useState('');
  const [restoreDirPass, setRestoreDirPass] = useState('');
  const [restoreUnlockBusy, setRestoreUnlockBusy] = useState(false);

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const pushDatabaseToServer = useCallback(
    async (
      payloadDb: AcademyDB,
      payloadWorkspaces?: Record<string, AcademyDB>,
      payloadActiveWsId?: string,
      forceReset = false,
      keepalive = false
    ) => {
      try {
        const resp = await fetch('/api/db', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          keepalive,
          body: JSON.stringify({
            db: payloadDb,
            workspaces: payloadWorkspaces ?? workspacesRef.current,
            activeWorkspaceId: payloadActiveWsId ?? activeWorkspaceIdRef.current,
            forceReset,
          }),
        });
        if (resp.ok) {
          const res = (await resp.json()) as { version?: number };
          if (typeof res.version === 'number') {
            serverVersionRef.current = Math.max(serverVersionRef.current, res.version);
          }
        }
      } catch {
        // Offline / static file mode — localStorage remains active
      } finally {
        if (!pushTimerRef.current) {
          localDirtyRef.current = false;
        }
      }
    },
    []
  );

  const isCloudSessionRef = useRef(isCloudSession);
  isCloudSessionRef.current = isCloudSession;
  const fbRef = useRef(fb);
  fbRef.current = fb;
  const cloudMetaCacheRef = useRef<DocMetadataMap>(new Map());
  const lastCloudSyncedDbRef = useRef<AcademyDB | null>(null);
  const cloudSyncTimerRef = useRef<number | null>(null);
  const offlineMirrorTimerRef = useRef<number | null>(null);

  const scheduleOfflineMirrorWrite = useCallback((wsId: string, nextDb: AcademyDB) => {
    if (!wsId) return;
    const nextWorkspaces = { ...workspacesRef.current, [wsId]: nextDb };
    workspacesRef.current = nextWorkspaces;
    if (offlineMirrorTimerRef.current) {
      window.clearTimeout(offlineMirrorTimerRef.current);
    }
    offlineMirrorTimerRef.current = window.setTimeout(() => {
      offlineMirrorTimerRef.current = null;
      setWorkspaces(workspacesRef.current);
      persistWorkspacesToLocalStorage(workspacesRef.current, wsId, nextDb);
    }, 800);
  }, []);

  const updateDB = useCallback(
    (
      updater: (prev: AcademyDB) => AcademyDB,
      options?: { skipRemotePush?: boolean; forceReset?: boolean }
    ) => {
      const prevSnap = latestDbRef.current;
      const next = updater(prevSnap);
      latestDbRef.current = next;
      setDb(next);

      if (isCloudSessionRef.current) {
        // Fast non-blocking mirror so online edits are instantly present when switching to offline
        const cloudWsId = fbRef.current.cloudSchoolId || activeWorkspaceIdRef.current;
        if (cloudWsId) {
          scheduleOfflineMirrorWrite(cloudWsId, {
            ...next,
            securityConfig: {
              ...next.securityConfig,
              hasOnlineAccount: true,
              cloudSchoolId: cloudWsId,
              lastSyncedAt: Date.now(),
            },
          });
        }
        if (!options?.skipRemotePush) {
          const fbState = fbRef.current;
          const schoolId = fbState.cloudSchoolId;
          const actorUid = fbState.firebaseUser?.uid;
          const member = fbState.cloudMember;
          if (schoolId && actorUid && member) {
            fbState.setSyncStatus('syncing', 'Syncing to Cloud Firestore...');
            if (cloudSyncTimerRef.current) {
              window.clearTimeout(cloudSyncTimerRef.current);
            }
            const basePrev = lastCloudSyncedDbRef.current || prevSnap;
            cloudSyncTimerRef.current = window.setTimeout(async () => {
              cloudSyncTimerRef.current = null;
              const latestNext = latestDbRef.current;
              try {
                await syncDiffToCloud({
                  schoolId,
                  actorUid,
                  actorName: member.name,
                  role: member.role,
                  ownerUid: fbState.cloudSchool?.ownerUid || actorUid,
                  prevDb: basePrev,
                  nextDb: latestNext,
                  metaCache: cloudMetaCacheRef.current,
                });
                lastCloudSyncedDbRef.current = latestNext;
                fbRef.current.setSyncStatus(
                  typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced',
                  typeof navigator !== 'undefined' && !navigator.onLine
                    ? 'Queued offline — will sync automatically'
                    : 'Synced across all devices'
                );
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'Cloud sync error.';
                if (isQuotaExceededError(err)) {
                  fbRef.current.setSyncStatus('error', 'Free Spark daily quota reached');
                  showToast('Firebase Free Spark daily limit reached. Changes remain cached locally until quota resets.', 'error');
                } else {
                  fbRef.current.setSyncStatus('error', msg);
                  showToast(msg, 'error');
                }
              }
            }, 60);
          }
        }
        return;
      }

      const wsId = activeWorkspaceIdRef.current;
      let nextWorkspaces = workspacesRef.current;
      if (wsId) {
        nextWorkspaces = { ...workspacesRef.current, [wsId]: next };
        workspacesRef.current = nextWorkspaces;
        setWorkspaces(nextWorkspaces);
      }
      persistWorkspacesToLocalStorage(nextWorkspaces, wsId, next);

      const isUnregisteredPreview =
        currentUserIdRef.current === 'USR-PREVIEW-ADMIN' &&
        !next.securityConfig?.directorRegistered;

      if (!options?.skipRemotePush && !isUnregisteredPreview) {
        localDirtyRef.current = true;
        if (pushTimerRef.current) {
          window.clearTimeout(pushTimerRef.current);
        }
        const forceReset = Boolean(options?.forceReset);
        pushTimerRef.current = window.setTimeout(() => {
          pushTimerRef.current = null;
          void pushDatabaseToServer(next, nextWorkspaces, wsId, forceReset);
        }, 40);
      }
    },
    [pushDatabaseToServer, scheduleOfflineMirrorWrite, showToast]
  );

  const handleSelectWorkspace = useCallback((wsId: string) => {
    const target = workspacesRef.current[wsId];
    if (!target) {
      // Allow selecting cloud-only Online Directors in the APK without wiping local workspaces
      const isKnownRemote = onlineDirectory.some(
        (entry) => entry.id === wsId || entry.cloudSchoolId === wsId
      );
      if (isKnownRemote) {
        activeWorkspaceIdRef.current = wsId;
        setActiveWorkspaceId(wsId);
      }
      return;
    }
    activeWorkspaceIdRef.current = wsId;
    latestDbRef.current = target;
    setActiveWorkspaceId(wsId);
    setDb(target);
    persistWorkspacesToLocalStorage(workspacesRef.current, wsId, target);
    const persistedLevel = loadSavedEduLevelForWs(wsId);
    const nextLevel = resolveEffectiveInstitutionLevel(
      target.securityConfig?.institutionLevel,
      null,
      persistedLevel
    );
    setActiveEducationLevel(nextLevel);
    saveEduLevelForWs(wsId, nextLevel);
  }, [onlineDirectory]);

  const refreshGovernanceAndUpdates = useCallback(
    async (wsIdOverride?: string) => {
      const targetWs = wsIdOverride ?? (activeWorkspaceIdRef.current || 'default');
      try {
        const [stRes, upRes] = await Promise.all([
          programmerApiFetch<{ ok?: boolean; status?: ProgrammerStatusPublic }>(
            `/api/programmer/status?deviceId=${encodeURIComponent(deviceId)}`,
            { cache: 'no-store' }
          ),
          programmerApiFetch<{
            ok?: boolean;
            updates?: SoftwareUpdateRelease[];
            acceptedHistory?: AcceptedUpdateRecord[];
            updatesAllowed?: boolean;
          }>(`/api/updates?workspaceId=${encodeURIComponent(targetWs)}`, { cache: 'no-store' }),
        ]);
        if (stRes.ok && stRes.data.ok && stRes.data.status) {
          setProgrammerStatus(stRes.data.status);
          const allowedMap = stRes.data.status.updateAllowedWorkspaceIds || {};
          if (typeof upRes.data?.updatesAllowed !== 'boolean') {
            setUpdatesAllowedForWorkspace(Boolean(allowedMap[targetWs]));
          }
        }
        if (upRes.ok && upRes.data.ok) {
          if (Array.isArray(upRes.data.updates)) setLocalSoftwareUpdates(upRes.data.updates);
          if (typeof upRes.data.updatesAllowed === 'boolean') {
            setUpdatesAllowedForWorkspace(upRes.data.updatesAllowed);
          }
          if (Array.isArray(upRes.data.acceptedHistory)) {
            const serverAcc = upRes.data.acceptedHistory;
            const dbAcc = latestDbRef.current.acceptedUpdateHistory || [];
            const mergedMap = new Map<string, AcceptedUpdateRecord>();
            [...dbAcc, ...serverAcc].forEach((r) => mergedMap.set(r.updateId, r));
            setAcceptedUpdateHistory(Array.from(mergedMap.values()));
          }
        }
      } catch {
        // Offline / static fallback
      }
    },
    [deviceId]
  );

  useEffect(() => {
    if (!fb.firebaseUser || !fb.emailVerified) {
      setCloudSoftwareUpdates([]);
      return;
    }
    const unsub = subscribeCloudSoftwareUpdates(
      (releases) => setCloudSoftwareUpdates(releases),
      () => {
        // Offline / permission fallback keeps local updates working smoothly
      }
    );
    return unsub;
  }, [fb.firebaseUser, fb.emailVerified]);

  useEffect(() => {
    void refreshGovernanceAndUpdates(activeWorkspaceId || 'default');
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refreshGovernanceAndUpdates(activeWorkspaceIdRef.current || 'default');
    }, 30000);
    return () => window.clearInterval(id);
  }, [activeWorkspaceId, refreshGovernanceAndUpdates]);

  // Sync lightweight zero-PII Online Director Directory on boot, reconnect, Refresh button, or pull-to-refresh
  const refreshOnlineDirectory = useCallback(async (): Promise<{
    ok: boolean;
    count: number;
    error?: string;
  }> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, count: 0, error: 'You are offline. Showing saved campuses.' };
    }
    const res = await fetchOnlineDirectorDirectoryWithStatus(100);
    if (!res.ok) {
      return { ok: false, count: 0, error: res.error || 'Could not reach Online Directors.' };
    }
    const converted: OnlineDirectorDirectoryEntry[] = res.entries.map((r) => ({
      id: r.id,
      academyName: r.academyName,
      directorName: r.directorName,
      directorUsername: 'director',
      institutionLevel: r.institutionLevel,
      studentCount: r.studentCount,
      hasOnlineAccount: true,
      cloudSchoolId: r.id,
      updatedAt: Date.now(),
    }));
    setOnlineDirectory((prev) => {
      const byId = new Map<string, OnlineDirectorDirectoryEntry>();
      // Keep active cloud session entry even if publish is still finishing
      const activeCloudId = fbRef.current.cloudSchoolId;
      if (activeCloudId) {
        const activePrev = prev.find((p) => p.id === activeCloudId);
        if (activePrev) byId.set(activeCloudId, activePrev);
      }
      converted.forEach((c) => byId.set(c.id, c));
      const merged = Array.from(byId.values());
      saveCachedOnlineDirectory(merged);
      return merged;
    });
    return { ok: true, count: converted.length };
  }, []);

  useEffect(() => {
    const syncDir = () => {
      void refreshOnlineDirectory();
    };
    syncDir();
    window.addEventListener('online', syncDir);
    return () => {
      window.removeEventListener('online', syncDir);
    };
  }, [refreshOnlineDirectory]);

  // Publish active Online Director campus card into zero-PII directory IMMEDIATELY when signed into Cloud
  useEffect(() => {
    if (!isCloudSession || !fb.cloudSchoolId) return;
    const schoolId = fb.cloudSchoolId;
    const authUid = fb.firebaseUser?.uid || '';
    const ownerUid = fb.cloudSchool?.ownerUid || authUid;
    const academyTitle =
      db.securityConfig?.academyName || fb.cloudSchool?.academyName || 'SmartCampus Online';
    const dirName = fb.cloudMember?.name || 'Director';
    const level = db.securityConfig?.institutionLevel || fb.cloudSchool?.institutionLevel || 'all';
    const studentCount = db.students.length;

    const localEntry = buildOnlineDirectoryEntry(schoolId, db, schoolId);
    localEntry.academyName = academyTitle;
    localEntry.directorName = dirName;
    localEntry.institutionLevel = level;
    setOnlineDirectory((prev) => {
      const existing = prev.find((p) => p.id === schoolId);
      if (
        existing &&
        existing.academyName === localEntry.academyName &&
        existing.directorName === localEntry.directorName &&
        existing.studentCount === localEntry.studentCount &&
        existing.institutionLevel === localEntry.institutionLevel
      ) {
        return prev;
      }
      const next = [...prev.filter((p) => p.id !== schoolId), localEntry];
      saveCachedOnlineDirectory(next);
      return next;
    });

    const isDirectorOrAdmin = fb.cloudMember?.role === 'director' || fb.cloudMember?.role === 'admin';
    if (isDirectorOrAdmin && (ownerUid || authUid)) {
      let alive = true;
      void upsertOnlineDirectorDirectory({
        schoolId,
        ownerUid,
        authUid,
        academyName: academyTitle,
        directorName: dirName,
        institutionLevel: level,
        studentCount,
      }).then((pubRes) => {
        if (!alive) return;
        if (pubRes.ok) {
          void refreshOnlineDirectory();
        } else if (pubRes.error) {
          console.warn('Online directory publish failed:', pubRes.error);
          showToast(`Online Directory sync failed: ${pubRes.error}`, 'error');
        }
      });
      return () => {
        alive = false;
      };
    }
  }, [
    isCloudSession,
    fb.cloudSchoolId,
    fb.cloudSchool,
    fb.cloudMember,
    fb.firebaseUser?.uid,
    db.securityConfig?.academyName,
    db.securityConfig?.institutionLevel,
    db.students.length,
    refreshOnlineDirectory,
    showToast,
  ]);

  const pullSharedDbOnce = useCallback(
    async (forcePull = false): Promise<boolean> => {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? window.setTimeout(() => controller.abort(), 1200) : null;
      try {
        const curVersion = !forcePull && serverVersionRef.current > 0 ? serverVersionRef.current : 0;
        const dbUrl = curVersion > 0 ? `/api/db?sinceVersion=${curVersion}` : '/api/db';
        const resp = await fetch(dbUrl, {
          cache: 'no-store',
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (!resp.ok) return false;
        const data = (await resp.json()) as {
          ok?: boolean;
          exists?: boolean;
          unchanged?: boolean;
          version?: number;
          db?: Partial<AcademyDB>;
          workspaces?: Record<string, Partial<AcademyDB>>;
          activeWorkspaceId?: string;
        };
        if (!data.ok) return false;
        if (data.unchanged) return false;

        const remoteWorkspaces: Record<string, AcademyDB> = {};
        if (data.workspaces && typeof data.workspaces === 'object') {
          for (const [wsId, wsRaw] of Object.entries(data.workspaces)) {
            if (wsId && wsRaw && typeof wsRaw === 'object') {
              const norm = normalizeAcademyDB(wsRaw);
              if (norm.securityConfig?.directorRegistered) {
                remoteWorkspaces[wsId] = norm;
              }
            }
          }
        }
        if (
          Object.keys(remoteWorkspaces).length === 0 &&
          data.db &&
          data.db.securityConfig?.directorRegistered
        ) {
          const fallbackId = data.activeWorkspaceId || 'WS-DEFAULT';
          remoteWorkspaces[fallbackId] = normalizeAcademyDB(data.db);
        }

        const localHasAnyDirector =
          Object.keys(workspacesRef.current).length > 0 ||
          Boolean(latestDbRef.current.securityConfig?.directorRegistered);
        const serverHasAnyDirector = Object.keys(remoteWorkspaces).length > 0;
        const remoteVersion = Number(data.version) || 0;

        if (!data.exists) {
          if (localHasAnyDirector && !forcePull) {
            await pushDatabaseToServer(
              latestDbRef.current,
              workspacesRef.current,
              activeWorkspaceIdRef.current
            );
          }
          return false;
        }

        // Never push stale local data back over an explicitly reset server database
        if (!serverHasAnyDirector) {
          if (
            !currentUserIdRef.current &&
            !localDirtyRef.current &&
            localHasAnyDirector &&
            remoteVersion > serverVersionRef.current
          ) {
            const fresh = createSeedDB(new Date(), { directorRegistered: false, emptyRecords: true });
            serverVersionRef.current = remoteVersion;
            workspacesRef.current = {};
            activeWorkspaceIdRef.current = '';
            latestDbRef.current = fresh;
            setWorkspaces({});
            setActiveWorkspaceId('');
            setDb(fresh);
            persistWorkspacesToLocalStorage({}, '', fresh);
            return true;
          }
          return false;
        }

        const shouldApply =
          serverHasAnyDirector &&
          ((forcePull && !localDirtyRef.current) ||
            remoteVersion > serverVersionRef.current);

        if (shouldApply) {
          const cleanedRemote = removeSystemGeneratedOfflineDirectors(remoteWorkspaces);
          const mergedRemoteWorkspaces = cleanedRemote.workspaces;
          serverVersionRef.current = remoteVersion;
          workspacesRef.current = mergedRemoteWorkspaces;
          setWorkspaces(mergedRemoteWorkspaces);

          const curWsId = activeWorkspaceIdRef.current;
          const nextWsId =
            curWsId && mergedRemoteWorkspaces[curWsId]
              ? curWsId
              : (data.activeWorkspaceId && mergedRemoteWorkspaces[data.activeWorkspaceId]
                  ? data.activeWorkspaceId
                  : Object.keys(mergedRemoteWorkspaces)[0]) || '';
          let nextDb = nextWsId ? mergedRemoteWorkspaces[nextWsId] : normalizeAcademyDB(data.db || {});
          if (currentUserIdRef.current === 'USR-PREVIEW-ADMIN') {
            const previewAdmin = latestDbRef.current.users.find((u) => u.id === 'USR-PREVIEW-ADMIN');
            if (previewAdmin && !nextDb.users.some((u) => u.id === 'USR-PREVIEW-ADMIN')) {
              nextDb = { ...nextDb, users: [...nextDb.users, previewAdmin] };
            }
          }

          activeWorkspaceIdRef.current = nextWsId;
          latestDbRef.current = nextDb;
          setActiveWorkspaceId(nextWsId);
          setDb(nextDb);
          persistWorkspacesToLocalStorage(mergedRemoteWorkspaces, nextWsId, nextDb);
          const syncedLevel = resolveEffectiveInstitutionLevel(
            nextDb.securityConfig?.institutionLevel,
            null,
            loadSavedEduLevelForWs(nextWsId)
          );
          setActiveEducationLevel(syncedLevel);
          saveEduLevelForWs(nextWsId, syncedLevel);
          return true;
        }
        return false;
      } catch {
        return false;
      } finally {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
      }
    },
    [pushDatabaseToServer]
  );

  // Sync shared LAN database on boot when NOT in Central Cloud mode
  useEffect(() => {
    if (isCloudSession) return;
    void pullSharedDbOnce(false);
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (!isCloudSessionRef.current) {
        void pullSharedDbOnce(false);
      }
    }, 5000);

    const onFocus = () => {
      if (!isCloudSessionRef.current) {
        void pullSharedDbOnce(false);
      }
    };
    const flushPendingOnLeave = () => {
      if (pushTimerRef.current && !isCloudSessionRef.current) {
        window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = null;
        void pushDatabaseToServer(
          latestDbRef.current,
          workspacesRef.current,
          activeWorkspaceIdRef.current,
          false,
          true
        );
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', flushPendingOnLeave);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pagehide', flushPendingOnLeave);
      if (pushTimerRef.current) {
        window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = null;
      }
    };
  }, [isCloudSession, pullSharedDbOnce, pushDatabaseToServer]);

  // Real-time Central Cloud Firestore Synchronization (replaces browser-only storage when signed in via Cloud)
  useEffect(() => {
    if (!isCloudSession || !fb.cloudSchoolId || !fb.cloudMember) return;
    const schoolId = fb.cloudSchoolId;
    const member = fb.cloudMember;
    cloudMetaCacheRef.current = new Map();

    // Instant warm start: keep any cached/offline workspace data visible instead of flashing empty
    const existingLocalWs =
      workspacesRef.current[schoolId] ||
      (activeWorkspaceIdRef.current && workspacesRef.current[activeWorkspaceIdRef.current]) ||
      null;
    const offlineSeed = existingLocalWs
      ? {
          ...existingLocalWs,
          securityConfig: {
            ...existingLocalWs.securityConfig,
            directorRegistered: true,
            hasOnlineAccount: true,
            cloudSchoolId: schoolId,
          },
        }
      : createSeedDB(new Date(), {
          directorRegistered: true,
          emptyRecords: true,
          academyName: fb.cloudSchool?.academyName || 'SmartCampus',
          institutionLevel: fb.cloudSchool?.institutionLevel || 'all',
        });

    const hasOfflineDataToPush = Boolean(
      existingLocalWs &&
        ((existingLocalWs.students || []).length > 0 ||
          (existingLocalWs.staff || []).length > 0 ||
          (existingLocalWs.fees || []).length > 0)
    );
    let pushedInitialOfflineDiff = false;

    lastCloudSyncedDbRef.current = offlineSeed;
    activeWorkspaceIdRef.current = schoolId;
    setActiveWorkspaceId(schoolId);
    updateDB(() => offlineSeed, { skipRemotePush: true });
    fbRef.current.setSyncStatus('syncing', 'Syncing online & offline data...');

    let pendingPatch: SubscriptionPatch = {};
    let pendingFromServer = false;
    let flushTimer: number | null = null;

    const flushCloudPatch = () => {
      flushTimer = null;
      const mergedPatch = pendingPatch;
      const fromServer = pendingFromServer;
      pendingPatch = {};
      pendingFromServer = false;
      if (Object.keys(mergedPatch).length === 0) return;

      let mergedForOfflinePush: AcademyDB | null = null;
      let baselineForOfflinePush: AcademyDB | null = null;

      updateDB(
        (prev) => {
          const cloudSnapshot: AcademyDB = {
            ...prev,
            ...(mergedPatch.students ? { students: deduplicateStudentRollNumbers(mergedPatch.students) } : {}),
            ...(mergedPatch.guardians ? { guardians: mergedPatch.guardians } : {}),
            ...(mergedPatch.admissions ? { admissions: mergedPatch.admissions } : {}),
            ...(mergedPatch.subjects ? { subjects: mergedPatch.subjects } : {}),
            ...(mergedPatch.attendance ? { attendance: mergedPatch.attendance } : {}),
            ...(mergedPatch.fees ? { fees: mergedPatch.fees } : {}),
            ...(mergedPatch.expenses ? { expenses: mergedPatch.expenses } : {}),
            ...(mergedPatch.exams ? { exams: mergedPatch.exams } : {}),
            ...(mergedPatch.results ? { results: mergedPatch.results } : {}),
            ...(mergedPatch.staff ? { staff: mergedPatch.staff } : {}),
            ...(mergedPatch.staffAttendance ? { staffAttendance: mergedPatch.staffAttendance } : {}),
            ...(mergedPatch.timetable ? { timetable: mergedPatch.timetable } : {}),
            ...(mergedPatch.notices ? { notices: mergedPatch.notices } : {}),
            ...(mergedPatch.staffTasks ? { staffTasks: mergedPatch.staffTasks } : {}),
            ...(mergedPatch.gateLogs ? { gateLogs: mergedPatch.gateLogs } : {}),
            ...(mergedPatch.biometricProfiles ? { biometricProfiles: mergedPatch.biometricProfiles } : {}),
            ...(mergedPatch.biometricLogs ? { biometricLogs: mergedPatch.biometricLogs } : {}),
            ...(mergedPatch.salaryRecords ? { salaryRecords: mergedPatch.salaryRecords } : {}),
            ...(mergedPatch.securityLogs ? { securityLogs: mergedPatch.securityLogs } : {}),
            ...(mergedPatch.members ? { users: mergedPatch.members.map(memberToUserAccount) } : {}),
          };
          if (mergedPatch.school) {
            cloudSnapshot.classes = mergedPatch.school.classes?.length ? mergedPatch.school.classes : prev.classes;
            cloudSnapshot.feeTypes = mergedPatch.school.feeTypes?.length ? mergedPatch.school.feeTypes : prev.feeTypes;
            cloudSnapshot.feeStructureColumns = mergedPatch.school.feeStructureColumns?.length
              ? mergedPatch.school.feeStructureColumns
              : prev.feeStructureColumns;
            cloudSnapshot.feeStructures = mergedPatch.school.feeStructures || prev.feeStructures;
            if (
              Array.isArray(mergedPatch.school.timetablePeriods) &&
              mergedPatch.school.timetablePeriods.length > 0
            ) {
              cloudSnapshot.timetablePeriods = mergedPatch.school.timetablePeriods;
            }
            if (mergedPatch.school.customFieldSchemas) {
              cloudSnapshot.customFieldSchemas = mergedPatch.school.customFieldSchemas;
            }
            if (mergedPatch.school.customListOptions) {
              cloudSnapshot.customListOptions = mergedPatch.school.customListOptions;
            }
            if (mergedPatch.school.dmcConfig) {
              cloudSnapshot.dmcConfig = { ...prev.dmcConfig, ...mergedPatch.school.dmcConfig };
            }
            if (mergedPatch.school.autoSettings) {
              cloudSnapshot.autoSettings = { ...prev.autoSettings, ...mergedPatch.school.autoSettings };
            }
            cloudSnapshot.securityConfig = {
              ...prev.securityConfig,
              hasOnlineAccount: true,
              cloudSchoolId: schoolId,
              lastSyncedAt: Date.now(),
              academyName: mergedPatch.school.academyName || prev.securityConfig.academyName,
              institutionLevel:
                mergedPatch.school.institutionLevel || prev.securityConfig.institutionLevel,
              ...(mergedPatch.school.securityConfigPublic
                ? {
                    autoLockMinutes:
                      mergedPatch.school.securityConfigPublic.autoLockMinutes ??
                      prev.securityConfig.autoLockMinutes,
                    opEdit:
                      mergedPatch.school.securityConfigPublic.opEdit ?? prev.securityConfig.opEdit,
                    hiddenSections:
                      mergedPatch.school.securityConfigPublic.hiddenSections ||
                      prev.securityConfig.hiddenSections,
                  }
                : {}),
            };
          }
          // Bidirectional fast merge preserves records added in EITHER offline or online mode
          const next = mergeDirectorDatabases(prev, cloudSnapshot, {
            cloudSchoolId: schoolId,
            preferred: 'online',
          });
          if (fromServer && hasOfflineDataToPush && !pushedInitialOfflineDiff) {
            baselineForOfflinePush = cloudSnapshot;
            mergedForOfflinePush = next;
          }
          lastCloudSyncedDbRef.current = next;
          return next;
        },
        { skipRemotePush: true }
      );

      // Push any offline-only records up to Cloud Firestore in the background once after initial sync
      if (
        fromServer &&
        hasOfflineDataToPush &&
        !pushedInitialOfflineDiff &&
        mergedForOfflinePush &&
        baselineForOfflinePush &&
        fbRef.current.firebaseUser
      ) {
        pushedInitialOfflineDiff = true;
        const actorUid = fbRef.current.firebaseUser.uid;
        const ownerUid = fbRef.current.cloudSchool?.ownerUid || actorUid;
        void syncDiffToCloud({
          schoolId,
          actorUid,
          actorName: member.name,
          role: member.role,
          ownerUid,
          prevDb: baselineForOfflinePush,
          nextDb: mergedForOfflinePush,
          metaCache: cloudMetaCacheRef.current,
        }).catch(() => {
          // Keep offline copy safe; retries on next mutation
        });
      }

      fbRef.current.setSyncStatus(
        fromServer ? 'synced' : 'offline',
        fromServer ? 'Synced across online & offline' : 'Cached offline — waiting for connection'
      );
    };

    const unsub = subscribeToSchoolData({
      schoolId,
      member,
      metaCache: cloudMetaCacheRef.current,
      onPatch: (patch: SubscriptionPatch, fromServer: boolean) => {
        pendingPatch = { ...pendingPatch, ...patch };
        pendingFromServer = pendingFromServer || fromServer;
        if (flushTimer === null) {
          flushTimer = window.setTimeout(flushCloudPatch, 16);
        }
      },
      onError: (errMsg) => {
        fbRef.current.setSyncStatus('error', errMsg);
        showToast(errMsg, 'error');
      },
    });

    return () => {
      unsub();
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (cloudSyncTimerRef.current) {
        window.clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = null;
      }
    };
  }, [isCloudSession, fb.cloudSchoolId, fb.cloudMember?.uid, fb.cloudMember?.role, showToast, updateDB]);

  // Fetch active Wi-Fi/Hotspot/LAN URLs and verify whether this browser is a remote LAN client
  useEffect(() => {
    let active = true;
    const isDesktop = Boolean(window.bfaDesktop?.isDesktop);
    if (isDesktop && window.bfaDesktop?.getLanInfo) {
      window.bfaDesktop
        .getLanInfo()
        .then((info) => {
          if (!active || !info || !Array.isArray(info.urls)) return;
          const filtered = info.urls.filter((u) => !u.includes('://localhost:'));
          if (filtered.length > 0) setLanUrls(filtered);
        })
        .catch(() => {
          // Fallback to /api/lan-info
        });
    }
    fetch('/api/lan-info', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { urls?: string[]; isLoopbackClient?: boolean } | null) => {
        if (!active || !data) return;
        if (Array.isArray(data.urls) && data.urls.length > 0) setLanUrls(data.urls);
        if (!isDesktop && data.isLoopbackClient === false) {
          setIsRemoteLanClient(
            isRemoteLanClientHost(window.location.hostname, false)
          );
        }
      })
      .catch(() => {
        // Ignore offline/static mode
      });
    return () => {
      active = false;
    };
  }, []);

  // Keep page title anchored to SmartCampus Management System
  useEffect(() => {
    const brand = (db.securityConfig?.academyName || '').trim();
    const isCustomSchool = brand && !/^(smartcampus|bright future academy|bfa academy)$/i.test(brand);
    document.title = isCustomSchool
      ? `SmartCampus Management System · ${brand}`
      : 'SmartCampus Management System';
  }, [db.securityConfig?.academyName]);

  // Ensure activeSection stays permitted and visible when user switches, toggles sidebar visibility, or changes Free/Paid edition
  useEffect(() => {
    if (currentUser && !isSectionVisible(currentUser, activeSection, hiddenSections, db.editionConfig)) {
      const fallback = pickFallbackSection(currentUser, hiddenSections, db.editionConfig);
      if (fallback !== activeSection) {
        setActiveSection(fallback);
      }
    }
  }, [currentUser, activeSection, hiddenSections, db.editionConfig]);

  // Idempotent Annual 1-Year Auto Class Promotion check (promotes eligible students >=365d, holds exam failures)
  useEffect(() => {
    if (!currentUser || (currentUser.role !== 'director' && currentUser.role !== 'admin')) return;
    if (!db.securityConfig?.directorRegistered || db.students.length === 0) return;
    const yr = academicYear();
    const checkKey = `${activeWorkspaceId || 'default'}:${yr}`;
    if (autoPromoCheckedRef.current === checkKey || db.lastAutoPromotionYear === yr) return;
    autoPromoCheckedRef.current = checkKey;
    const result = runAutoAnnualPromotionCheck(db);
    if (result.promotedCount > 0 || result.heldCount > 0) {
      updateDB(() => result.db);
      showToast(
        `Annual 1-Year Promotion (${yr}): ${result.promotedCount} promoted, ${result.heldCount} held for exam/attendance review.`
      );
    }
  }, [
    currentUser,
    activeWorkspaceId,
    db,
    updateDB,
    showToast,
  ]);

  const handleLogout = useCallback(() => {
    if (isCloudSessionRef.current) {
      void fbRef.current.signOutCloud();
    }
    setCurrentUserId(null);
    setDirectorVaultKey(null);
    setStudent360Id(null);
    sessionStorage.removeItem(SESS_KEY);
    sessionStorage.removeItem(VAULT_SESS_KEY);
    localStorage.removeItem(REM_KEY);
    setBellOpen(false);
    setPaletteOpen(false);
  }, []);

  const handleSelectEducationLevel = useCallback(
    (level: InstitutionLevel) => {
      const wsKey = activeWorkspaceIdRef.current || 'default';
      const registeredLevel = latestDbRef.current.securityConfig?.institutionLevel || 'all';
      const resolved = resolveEffectiveInstitutionLevel(registeredLevel, level, null);
      setActiveEducationLevel(resolved);
      saveEduLevelForWs(wsKey, resolved);
      sessionStorage.setItem(EDU_LEVEL_SESS_KEY, resolved);
      if (registeredLevel !== 'all' && level !== registeredLevel) {
        showToast(`This account is scoped to ${INSTITUTION_LEVEL_META[registeredLevel].label}.`);
        return;
      }
      updateDB((prev) => ({
        ...prev,
        securityLogs: [
          createSecurityEvent(
            currentUser?.name || 'Director',
            currentUser?.role || 'director',
            `Switched active sidebar Education Level view to ${INSTITUTION_LEVEL_META[resolved].label}`,
            'success'
          ),
          ...(prev.securityLogs || []),
        ].slice(0, 100),
      }));
      showToast(`Viewing ${INSTITUTION_LEVEL_META[resolved].label}. Switch levels anytime from the sidebar.`);
    },
    [currentUser?.name, currentUser?.role, showToast, updateDB]
  );

  const handleEnrollBiometricProfile = useCallback(
    (profile: BiometricProfile) => {
      updateDB((prev) => ({
        ...prev,
        biometricProfiles: [
          ...(prev.biometricProfiles || []).filter(
            (p) => !(p.entityType === profile.entityType && p.entityId === profile.entityId)
          ),
          profile,
        ],
        securityLogs: [
          createSecurityEvent(
            currentUser?.name || 'Director',
            currentUser?.role || 'director',
            `Enrolled fingerprint template for ${profile.displayName} (${profile.method})`,
            'success'
          ),
          ...(prev.securityLogs || []),
        ].slice(0, 100),
      }));
    },
    [currentUser?.name, currentUser?.role, updateDB]
  );

  const handleSaveDocTemplate = useCallback(
    (tpl: SavedDocumentTemplate) => {
      updateDB((prev) => {
        const filtered = (prev.savedDocTemplates || []).filter((t) => t.id !== tpl.id);
        return {
          ...prev,
          savedDocTemplates: [tpl, ...filtered],
          ...(tpl.kind === 'dmc'
            ? { activeDmcTemplateId: tpl.id, dmcConfig: tpl.dmcConfig || prev.dmcConfig }
            : { activeFeeCardTemplateId: tpl.id, feeCardConfig: tpl.feeCardConfig || prev.feeCardConfig }),
        };
      });
      showToast(`Saved ${tpl.kind === 'dmc' ? 'DMC' : 'Fee Card'} style "${tpl.name}".`);
    },
    [showToast, updateDB]
  );

  const handleSelectDocTemplate = useCallback(
    (kind: 'dmc' | 'feeCard', templateId: string | undefined) => {
      updateDB((prev) => {
        const chosen = templateId
          ? (prev.savedDocTemplates || []).find((t) => t.id === templateId && t.kind === kind)
          : undefined;
        if (kind === 'dmc') {
          return {
            ...prev,
            activeDmcTemplateId: chosen?.id,
            dmcConfig: chosen?.dmcConfig || prev.dmcConfig,
          };
        }
        return {
          ...prev,
          activeFeeCardTemplateId: chosen?.id,
          feeCardConfig: chosen?.feeCardConfig || prev.feeCardConfig,
        };
      });
    },
    [updateDB]
  );

  const handleDeleteDocTemplate = useCallback(
    (kind: 'dmc' | 'feeCard', templateId: string) => {
      updateDB((prev) => ({
        ...prev,
        savedDocTemplates: (prev.savedDocTemplates || []).filter((t) => t.id !== templateId),
        ...(kind === 'dmc' && prev.activeDmcTemplateId === templateId ? { activeDmcTemplateId: undefined } : {}),
        ...(kind === 'feeCard' && prev.activeFeeCardTemplateId === templateId
          ? { activeFeeCardTemplateId: undefined }
          : {}),
      }));
      showToast('Saved document style removed.');
    },
    [showToast, updateDB]
  );

  // Inactivity Auto-Lock Watchdog
  useEffect(() => {
    if (!currentUser) return;
    const mins = db.securityConfig?.autoLockMinutes ?? 15;
    if (mins <= 0) return;
    const timeoutMs = mins * 60 * 1000;
    let timer = window.setTimeout(() => {
      handleLogout();
      showToast('Session locked automatically due to inactivity.', 'error');
    }, timeoutMs);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        handleLogout();
        showToast('Session locked automatically due to inactivity.', 'error');
      }, timeoutMs);
    };

    const events = ['mousemove', 'keydown', 'click'] as const;
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [currentUser, db.securityConfig?.autoLockMinutes, handleLogout, showToast]);

  // Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && currentUser) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (e.key === 'Escape') {
        setPaletteOpen(false);
        setBellOpen(false);
        setStudent360Id(null);
        setDmcModalResult(null);
        setFeeCardModalIds(undefined);
        setWaModal(null);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [currentUser]);

  // Load persisted folder handle on mount
  useEffect(() => {
    getStoredFolderHandle().then((h) => {
      if (h) setBackupFolderHandle(h);
    });
  }, []);

  // O(1) mutation digest so rapid UI edits never block on full-DB JSON.stringify
  const excelDataDigest = useMemo(() => {
    excelVersionRef.current += 1;
    return String(excelVersionRef.current);
  }, [
    db.students,
    db.admissions,
    db.attendance,
    db.exams,
    db.results,
    db.fees,
    db.staff,
    db.staffAttendance,
    db.timetable,
    db.notices,
    db.staffTasks,
    db.gateLogs,
    db.classes,
    db.feeStructureColumns,
    db.feeStructures,
    db.feeTypes,
    db.salaryRecords,
    db.biometricProfiles,
    db.biometricLogs,
    db.expenses,
    db.guardians,
    db.subjects,
    db.users,
    db.securityConfig,
    db.securityLogs,
    db.timetablePeriods,
    db.customFieldSchemas,
    db.customListOptions,
  ]);

  // Auto-update multi-sheet Excel database file in background idle time whenever data changes
  useEffect(() => {
    if (!currentUser || db.autoSettings?.autoExcelSync === false) return;
    if (lastExcelDigestRef.current === excelDataDigest) return;

    let idleId: number | null = null;
    const runSync = async () => {
      try {
        const res = await syncLiveExcelDestination(db, backupFolderHandle);
        lastExcelDigestRef.current = excelDataDigest;
        if (res.ok) {
          if (res.path) setLiveExcelPath(res.path);
          const now = Date.now();
          const showRecreatedToast = res.recreated && hadPreviousExcelSyncRef.current;
          hadPreviousExcelSyncRef.current = true;
          updateDB(
            (prev) => ({
              ...prev,
              autoSettings: {
                ...prev.autoSettings,
                lastExcelSyncAt: now,
                ...(res.recreated ? { lastExcelRecreatedAt: now } : {}),
              },
            }),
            { skipRemotePush: true }
          );
          if (showRecreatedToast) {
            showToast(`Excel file was missing and recreated automatically (${res.path || 'BFA_Academy_Database.xlsx'}).`);
          }
        }
      } catch {
        // Ignore transient background sync issues
      }
    };

    const timer = window.setTimeout(() => {
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === 'function') {
        idleId = win.requestIdleCallback(() => {
          void runSync();
        }, { timeout: 1600 });
      } else {
        void runSync();
      }
    }, 900);

    return () => {
      window.clearTimeout(timer);
      const win = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
    };
  }, [backupFolderHandle, currentUser, db, excelDataDigest, showToast, updateDB]);

  // Auto-snapshot interval watchdog
  useEffect(() => {
    if (!currentUser) return;
    const checkAutoSnap = () => {
      const hours = db.autoSettings?.autoSnapHours ?? 0;
      if (hours <= 0) return;
      const latestAuto = db.restorePoints.find((rp) => rp.label.startsWith('Auto Snapshot'));
      const elapsed = latestAuto ? Date.now() - latestAuto.createdAt : Number.POSITIVE_INFINITY;
      if (elapsed >= hours * 3600_000) {
        updateDB((prev) => ({
          ...prev,
          restorePoints: [
            {
              id: uid('RP'),
              label: `Auto Snapshot (${prev.students.length} students)`,
              createdAt: Date.now(),
              snapshot: JSON.stringify({ ...prev, restorePoints: [] }),
            },
            ...prev.restorePoints,
          ].slice(0, 10),
        }));
      }
    };
    checkAutoSnap();
    const timer = window.setInterval(checkAutoSnap, 300_000);
    return () => window.clearInterval(timer);
  }, [currentUser, db.autoSettings?.autoSnapHours, db.restorePoints, updateDB]);

  const triggerPrint = useCallback((payload: PrintPayload) => {
    setPrintPayload(payload);
    window.setTimeout(() => {
      window.print();
    }, 80);
  }, []);

  const handlePrintTable = useCallback(
    (title: string, headers: string[], rows: (string | number)[][], landscape?: boolean) => {
      triggerPrint({ kind: 'table', title, headers, rows, landscape });
    },
    [triggerPrint]
  );

  const handleDownloadPdf = useCallback(
    async (table: PdfTableKey, record: unknown) => {
      try {
        const pdfBlob = await renderRecordPdf(db, table, record as never);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(pdfBlob);
        const baseName = sanitizeFilename(RECORD_PDF_META[table].filename(db, record as never)) || table;
        a.download = `${baseName}.pdf`;
        a.click();
        URL.revokeObjectURL(a.href);
        showToast(`${RECORD_PDF_META[table].label} PDF downloaded.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to generate PDF.', 'error');
      }
    },
    [db, showToast]
  );

  const handleRequestDirectorResetTicket = async (
    requestedWsId?: string
  ): Promise<{ ok: boolean; message?: string; error?: string }> => {
    try {
      const targetWs = requestedWsId || activeWorkspaceIdRef.current || 'default';
      const res = await programmerApiFetch<{
        ok?: boolean;
        message?: string;
        error?: string;
        lockedWorkspaces?: ProgrammerStatusPublic['lockedWorkspaces'];
      }>('/api/director-reset-ticket/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: targetWs }),
      });
      if (!res.ok || !res.data.ok) {
        return { ok: false, error: res.data.error || 'Could not request Programmer OTP.' };
      }
      if (res.data.lockedWorkspaces) {
        setProgrammerStatus((prev) => (prev ? { ...prev, lockedWorkspaces: res.data.lockedWorkspaces! } : prev));
      } else {
        void refreshGovernanceAndUpdates(targetWs);
      }
      return { ok: true, message: res.data.message };
    } catch {
      return { ok: false, error: 'Unable to reach Programmer server for OTP lock request.' };
    }
  };

  const handleRemoveDirectorWorkspace = (
    targetWorkspaceId: string,
    masterPassword: string
  ): string | null => {
    if (!canManageDirectorInEnvironment(isDesktopApp)) {
      return 'Director accounts can only be removed inside the SmartCampus Desktop Software.';
    }
    const res = removeDirectorWorkspace(
      workspacesRef.current,
      targetWorkspaceId,
      masterPassword
    );
    if (res.error) return res.error;

    const wasActive = targetWorkspaceId === activeWorkspaceIdRef.current;
    workspacesRef.current = res.workspaces;
    activeWorkspaceIdRef.current = res.nextActiveId;
    latestDbRef.current = res.nextDb;
    setWorkspaces(res.workspaces);
    setActiveWorkspaceId(res.nextActiveId);
    setDb(res.nextDb);

    persistWorkspacesToLocalStorage(res.workspaces, res.nextActiveId, res.nextDb);
    localStorage.removeItem(REM_KEY);
    localDirtyRef.current = true;
    void pushDatabaseToServer(res.nextDb, res.workspaces, res.nextActiveId, true);

    if (wasActive && currentUser) {
      handleLogout();
    }
    showToast(`Director account "${res.removedAcademyName}" removed cleanly.`);
    return null;
  };

  const handleRecoverDirector = (
    phone: string,
    newPassword: string
  ): { username?: string; error?: string } => {
    const director = db.users.find((u) => u.role === 'director');

    if (!director) {
      return { error: 'Director account was not found.' };
    }

    if (!director.phone || !phone.trim()) {
      return { error: 'A registered Director phone number is required.' };
    }

    const savedPhone = director.phone.replace(/\D/g, '');
    const enteredPhone = phone.replace(/\D/g, '');

    if (!savedPhone || savedPhone !== enteredPhone) {
      return {
        error: 'The phone number does not match the registered Director number.',
      };
    }

    if (evaluatePasswordStrength(newPassword).score < 2) {
      return {
        error: 'New password must be at least 8 characters with mixed letters and numbers.',
      };
    }

    const rotated = rotateDirectorPassword(db, director.id, null, newPassword);

    const recoveredDB: AcademyDB = {
      ...rotated.db,
      securityLogs: [
        createSecurityEvent(
          director.name,
          'director',
          'Reset Director password using offline phone recovery',
          'warning',
          director.username
        ),
        ...(db.securityLogs || []),
      ].slice(0, 100),
    };

    updateDB(() => recoveredDB);

    setCurrentUserId(null);
    setDirectorVaultKey(null);
    sessionStorage.removeItem(SESS_KEY);
    sessionStorage.removeItem(VAULT_SESS_KEY);
    localStorage.removeItem(REM_KEY);
    showToast(`Password reset for "${director.username}". Please sign in with your new password.`);

    return { username: director.username };
  };

  const handleRequestDirectorOtp = async (phone: string): Promise<{
    ok: boolean;
    challengeId?: string;
    maskedPhone?: string;
    expiresInSec?: number;
    channelsSent?: string[];
    totpEnabled?: boolean;
    error?: string;
  }> => {
    try {
      const targetWsId = activeWorkspaceIdRef.current || '';
      const resp = await fetch('/api/director-otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: targetWsId,
          phone: phone.trim(),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        challengeId?: string;
        maskedPhone?: string;
        expiresInSec?: number;
        channelsSent?: string[];
        totpEnabled?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        return { ok: false, error: data.error || 'Could not send OTP to Director phone number.' };
      }
      return {
        ok: true,
        challengeId: data.challengeId,
        maskedPhone: data.maskedPhone,
        expiresInSec: data.expiresInSec,
        channelsSent: data.channelsSent,
        totpEnabled: data.totpEnabled,
      };
    } catch {
      return {
        ok: false,
        error: 'Unable to reach server OTP service. Check connection or use your Offline Recovery Key.',
      };
    }
  };

  const handleVerifyOtpAndResetDirector = async (input: {
    phone: string;
    challengeId?: string;
    otp: string;
    newPassword: string;
  }): Promise<{ username?: string; error?: string }> => {
    try {
      const targetWsId = activeWorkspaceIdRef.current || '';
      const resp = await fetch('/api/director-otp/verify-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: targetWsId,
          phone: input.phone.trim(),
          challengeId: input.challengeId,
          otp: input.otp.trim(),
          newPassword: input.newPassword,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        username?: string;
        db?: AcademyDB;
        workspaces?: Record<string, AcademyDB>;
        activeWorkspaceId?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.db) {
        return { error: data.error || 'OTP verification failed. Double-check the 6-digit code.' };
      }
      const nextWorkspaces = data.workspaces && typeof data.workspaces === 'object' ? data.workspaces : workspacesRef.current;
      const nextActiveWs = data.activeWorkspaceId || targetWsId;
      const nextDb = nextActiveWs && nextWorkspaces[nextActiveWs] ? nextWorkspaces[nextActiveWs] : data.db;

      workspacesRef.current = nextWorkspaces;
      activeWorkspaceIdRef.current = nextActiveWs;
      latestDbRef.current = nextDb;
      localDirtyRef.current = false;
      setWorkspaces(nextWorkspaces);
      setActiveWorkspaceId(nextActiveWs);
      setDb(nextDb);
      persistWorkspacesToLocalStorage(nextWorkspaces, nextActiveWs, nextDb);

      setFailedAttempts(0);
      setLockoutUntil(null);
      setCurrentUserId(null);
      setDirectorVaultKey(null);
      sessionStorage.removeItem(SESS_KEY);
      sessionStorage.removeItem(VAULT_SESS_KEY);
      localStorage.removeItem(REM_KEY);
      showToast(`Director password changed via verified OTP for "${data.username || 'director'}".`);
      return { username: data.username || 'director' };
    } catch {
      return {
        error: 'Server unreachable while verifying OTP. Please check your connection and try again.',
      };
    }
  };

  const handleRecoverByKey = (
    recoveryKey: string,
    newPassword: string
  ): { username?: string; error?: string } => {
    const director = db.users.find((u) => u.role === 'director');
    if (!director) return { error: 'Director account was not found.' };
    if (!db.securityConfig?.recoveryKeyHash) {
      return { error: 'No Director recovery key has been generated.' };
    }
    if (!verifyDirectorRecoveryKey(db.securityConfig, recoveryKey)) {
      return { error: 'Invalid Director recovery key.' };
    }
    if (evaluatePasswordStrength(newPassword).score < 2) {
      return { error: 'New password must be at least 8 characters with mixed letters and numbers.' };
    }

    const rotated = rotateDirectorPassword(db, director.id, null, newPassword);
    const recoveredDB: AcademyDB = {
      ...rotated.db,
      securityLogs: [
        createSecurityEvent(
          director.name,
          'director',
          'Reset Director password using offline Recovery Key',
          'warning',
          director.username
        ),
        ...(db.securityLogs || []),
      ].slice(0, 100),
    };
    updateDB(() => recoveredDB);
    setCurrentUserId(null);
    setDirectorVaultKey(null);
    sessionStorage.removeItem(SESS_KEY);
    sessionStorage.removeItem(VAULT_SESS_KEY);
    localStorage.removeItem(REM_KEY);
    showToast(`Password reset for "${director.username}" using Recovery Key.`);
    return { username: director.username };
  };

  const handleLogin = async (
    username: string,
    password: string,
    remember: boolean,
    requestedWorkspaceId?: string,
    requestedLevel?: InstitutionLevel,
    connectionPassword = ''
  ): Promise<string | null> => {
    if (lockoutUntil && lockoutUntil > Date.now()) {
      const sec = Math.ceil((lockoutUntil - Date.now()) / 1000);
      return `Login locked for ${sec}s due to repeated failed attempts.`;
    }
    const uname = username.trim().toLowerCase();

    // Sync latest host LAN database before login so Mobile/Browser never overwrites newer Desktop App records
    if (!localDirtyRef.current) {
      await pullSharedDbOnce(true);
    }

    // If the user explicitly selected a cloud-only Online Director (not stored locally on this phone),
    // do NOT fall back to checking a different offline campus or firing a wrong-password lockout.
    const isSelectedRemoteOnlineOnly = Boolean(
      requestedWorkspaceId &&
        !workspacesRef.current[requestedWorkspaceId] &&
        onlineDirectory.some(
          (entry) => entry.id === requestedWorkspaceId || entry.cloudSchoolId === requestedWorkspaceId
        )
    );
    if (isSelectedRemoteOnlineOnly) {
      const remoteEntry = onlineDirectory.find(
        (entry) => entry.id === requestedWorkspaceId || entry.cloudSchoolId === requestedWorkspaceId
      );
      return `For "${remoteEntry?.academyName || 'this online campus'}", use your invited email sign-in below (Student, Teacher, or Staff) or sync the campus over local Wi-Fi/LAN first.`;
    }

    const findAccountAcrossWorkspaces = (preferredWsId?: string) => {
      const targetWs = preferredWsId || activeWorkspaceIdRef.current;
      let resolvedId = targetWs;
      let matchedDb = (targetWs && workspacesRef.current[targetWs]) || latestDbRef.current;
      let user = matchedDb.users.find((u) => u.username.toLowerCase() === uname);

      if (!user || !verifyUserCredentials(user, password)) {
        for (const [otherWsId, otherDb] of Object.entries(workspacesRef.current)) {
          if (otherWsId === targetWs) continue;
          const candidate = otherDb.users.find((u) => u.username.toLowerCase() === uname);
          if (candidate && verifyUserCredentials(candidate, password)) {
            resolvedId = otherWsId;
            matchedDb = otherDb;
            user = candidate;
            break;
          }
        }
      }
      return { resolvedId, matchedDb, user };
    };

    let { resolvedId: resolvedWsId, matchedDb: targetDb, user: found } =
      findAccountAcrossWorkspaces(requestedWorkspaceId);
    // Fallback refresh if account wasn't matched locally
    if (!found || !verifyUserCredentials(found, password)) {
      const pulled = await pullSharedDbOnce(true);
      if (pulled) {
        ({ resolvedId: resolvedWsId, matchedDb: targetDb, user: found } =
          findAccountAcrossWorkspaces(requestedWorkspaceId));
      }
    }

    if (resolvedWsId && resolvedWsId !== activeWorkspaceIdRef.current && workspacesRef.current[resolvedWsId]) {
      activeWorkspaceIdRef.current = resolvedWsId;
      latestDbRef.current = targetDb;
      setActiveWorkspaceId(resolvedWsId);
      setDb(targetDb);
      persistWorkspacesToLocalStorage(workspacesRef.current, resolvedWsId, targetDb);
    }

    if (!found || !verifyUserCredentials(found, password)) {
      const nextFails = failedAttempts + 1;
      const maxAttempts = targetDb.securityConfig?.maxFailedAttempts || 5;
      try {
        void programmerApiFetch('/api/security/failed-attempt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            attemptKey: `portal:${resolvedWsId || 'default'}:${uname || 'unknown'}`,
            targetLabel: `${targetDb.securityConfig?.academyName || 'Portal'} (${uname || 'unknown'})`,
          }),
        });
      } catch {
        // Ignore network error
      }
      if (nextFails >= maxAttempts) {
        const until = Date.now() + 30_000;
        setLockoutUntil(until);
        setFailedAttempts(0);
        if (resolvedWsId && workspacesRef.current[resolvedWsId]) {
          updateDB((prev) => ({
            ...prev,
            securityLogs: [
              createSecurityEvent(uname || 'unknown', 'guest', 'Brute-force threshold reached (30s lockout)', 'blocked', uname),
              ...(prev.securityLogs || []),
            ].slice(0, 100),
          }));
        }
        return 'Too many failed attempts. Login locked for 30s (alert sent to Programmer).';
      }
      setFailedAttempts(nextFails);
      if (resolvedWsId && workspacesRef.current[resolvedWsId]) {
        updateDB((prev) => ({
          ...prev,
          securityLogs: [
            createSecurityEvent(uname || 'unknown', 'guest', `Failed login attempt (${nextFails}/${maxAttempts})`, 'warning', uname),
            ...(prev.securityLogs || []),
          ].slice(0, 100),
        }));
      }
      return nextFails === 3
        ? `Invalid username or password (3 wrong attempts — alert dispatched to Programmer! ${maxAttempts - nextFails} left).`
        : `Invalid username or password (${maxAttempts - nextFails} attempt(s) left before lockout).`;
    }

    // Check Programmer enable/disable & 5-day Director OTP lock status
    let latestGovStatus = programmerStatus;
    try {
      const stRes = await programmerApiFetch<{ ok?: boolean; status?: ProgrammerStatusPublic }>(
        `/api/programmer/status?deviceId=${encodeURIComponent(deviceId)}`,
        { cache: 'no-store' }
      );
      if (stRes.ok && stRes.data.ok && stRes.data.status) {
        latestGovStatus = stRes.data.status;
        setProgrammerStatus(stRes.data.status);
      }
    } catch {
      // use cached status if offline
    }
    const wsGovKey = resolvedWsId || 'default';
    if (latestGovStatus?.disabledWorkspaceIds?.[wsGovKey] || (resolvedWsId && latestGovStatus?.disabledWorkspaceIds?.[resolvedWsId])) {
      return 'This campus/Director account has been disabled by the Software Programmer.';
    }
    const wsLock = latestGovStatus?.lockedWorkspaces?.[wsGovKey] || (resolvedWsId ? latestGovStatus?.lockedWorkspaces?.[resolvedWsId] : undefined);
    if (found.role === 'director' && wsLock && Date.now() < wsLock.lockedUntil) {
      return 'This Director account is locked pending Programmer single-use OTP password reset (auto-unlocks with your previous password after 5 days if unused).';
    }

    if (!found.active) {
      updateDB((prev) => ({
        ...prev,
        securityLogs: [
          createSecurityEvent(found.name, found.role, 'Blocked sign-in to disabled account', 'blocked', found.username),
          ...(prev.securityLogs || []),
        ].slice(0, 100),
      }));
      return 'This account is disabled. Contact the Academy Director.';
    }

    const loginPlatformMode = resolveLoginPlatformMode({
      isDesktopApp,
      search: typeof window !== 'undefined' ? window.location.search : '',
    });

    if (loginPlatformMode === 'desktop-director' && found.role !== 'director' && found.role !== 'admin') {
      return 'Desktop software is for Director sign-in only. Students, Teachers, and Staff should sign in using the mobile APK app.';
    }

    if (loginPlatformMode === 'mobile-member' && (found.role === 'director' || found.role === 'admin')) {
      return 'Director sign-in is only available in the Desktop Software. Use a Student, Teacher, or Staff account in this app.';
    }

    if (
      found.role === 'director' &&
      !canManageDirectorInEnvironment(isDesktopApp) &&
      targetDb.securityConfig?.directorDesktopOnly === true
    ) {
      updateDB((prev) => ({
        ...prev,
        securityLogs: [
          createSecurityEvent(
            found.name,
            found.role,
            'Blocked browser login to Director account (Desktop App required)',
            'blocked',
            found.username
          ),
          ...(prev.securityLogs || []),
        ].slice(0, 100),
      }));
      return 'Director sign-in is locked to the Desktop Software. Use a Staff, Teacher, or Student account in this app.';
    }

    const connCheck = verifyRoleConnectionPassword(
      targetDb.securityConfig,
      found.role,
      connectionPassword
    );
    if (!connCheck.ok) {
      updateDB((prev) => ({
        ...prev,
        securityLogs: [
          createSecurityEvent(
            found.name,
            found.role,
            `Blocked login missing or invalid ${ROLE_LABELS[found.role]} Offline Connection Password`,
            'blocked',
            found.username
          ),
          ...(prev.securityLogs || []),
        ].slice(0, 100),
      }));
      return connCheck.error || 'Invalid Offline Connection Password.';
    }

    if (!isDesktopApp && targetDb.securityConfig?.campusAreaLock?.enabled) {
      const coords = await new Promise<{ lat: number; lng: number } | null>((resolve) => {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
          resolve(null);
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          () => resolve(null),
          { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
        );
      });
      const geoCheck = checkCampusGeofence(targetDb.securityConfig.campusAreaLock, coords);
      if (!geoCheck.ok) {
        updateDB((prev) => ({
          ...prev,
          securityLogs: [
            createSecurityEvent(
              found.name,
              found.role,
              geoCheck.error || 'Blocked login outside Campus Area',
              'blocked',
              found.username
            ),
            ...(prev.securityLogs || []),
          ].slice(0, 100),
        }));
        return geoCheck.error || 'Access restricted to campus area.';
      }
    }

    // Reset failed attempt counter on valid login
    try {
      void programmerApiFetch('/api/security/failed-attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attemptKey: `portal:${resolvedWsId || 'default'}:${uname || 'unknown'}`,
          reset: true,
        }),
      });
    } catch {
      // ignore
    }

    const savedMapLevel = loadSavedEduLevelForWs(resolvedWsId);
    const effectiveLevel: InstitutionLevel =
      found.role === 'director' || found.role === 'admin'
        ? resolveEffectiveInstitutionLevel(
            targetDb.securityConfig?.institutionLevel,
            requestedLevel,
            savedMapLevel
          )
        : 'all';
    setActiveEducationLevel(effectiveLevel);
    if (found.role === 'director' || found.role === 'admin') {
      saveEduLevelForWs(resolvedWsId, effectiveLevel);
    }

    setFailedAttempts(0);
    setLockoutUntil(null);
    setCurrentUserId(found.id);
    sessionStorage.setItem(SESS_KEY, found.id);
    if (remember) localStorage.setItem(REM_KEY, found.id);
    else localStorage.removeItem(REM_KEY);

    if (found.role === 'director') {
      const vKey = deriveVaultKey(password, targetDb.securityConfig.vaultSalt);
      setDirectorVaultKey(vKey);
      sessionStorage.setItem(VAULT_SESS_KEY, vKey);
    } else {
      setDirectorVaultKey(null);
      sessionStorage.removeItem(VAULT_SESS_KEY);
    }

    updateDB((prev) => ({
      ...prev,
      securityLogs: [
        createSecurityEvent(
          found.name,
          found.role,
          found.role === 'director'
            ? `Signed into portal (${INSTITUTION_LEVEL_META[effectiveLevel].label})`
            : 'Signed into portal',
          'success',
          found.username
        ),
        ...(prev.securityLogs || []),
      ].slice(0, 100),
    }));

    const wsHidden = targetDb.securityConfig?.hiddenSections || [];
    setActiveSection(pickFallbackSection(found, wsHidden, targetDb.editionConfig));
    showToast(
      found.role === 'director'
        ? `Signed in as ${found.name} (${INSTITUTION_LEVEL_META[effectiveLevel].shortLabel})`
        : `Signed in as ${found.name}`
    );
    return null;
  };

  const handleBiometricLogin = async (
    userId: string,
    proof: BiometricVerificationProof,
    requestedLevel?: InstitutionLevel,
    connectionPassword = ''
  ): Promise<string | null> => {
    if (lockoutUntil && lockoutUntil > Date.now()) {
      const sec = Math.ceil((lockoutUntil - Date.now()) / 1000);
      return `Login locked for ${sec}s due to repeated failed attempts.`;
    }
    if (!localDirtyRef.current) {
      await pullSharedDbOnce(true);
    }
    const targetDb = latestDbRef.current;
    const found = targetDb.users.find((u) => u.id === userId && u.active);
    const bio = targetDb.biometricProfiles.find(
      (p) =>
        p.userId === userId || (p.entityType === 'student' && found?.studentId && p.entityId === found.studentId)
    );
    if (!found || !bio) {
      return 'Biometric template not found or account disabled.';
    }
    const proofCheck = verifyBiometricAssertion(bio, proof);
    if (!proofCheck.ok) {
      updateDB((prev) => ({
        ...prev,
        securityLogs: [
          createSecurityEvent(
            found.name,
            found.role,
            `Rejected mismatched biometric fingerprint login (${proofCheck.error || 'mismatch'})`,
            'blocked',
            found.username
          ),
          ...(prev.securityLogs || []),
        ].slice(0, 100),
      }));
      return proofCheck.error || 'Fingerprint verification failed. Only matching registered fingerprints are allowed.';
    }

    const wsGovKey = activeWorkspaceIdRef.current || 'default';
    if (programmerStatus?.disabledWorkspaceIds?.[wsGovKey]) {
      return 'This campus/Director account has been disabled by the Software Programmer.';
    }
    const wsLock = programmerStatus?.lockedWorkspaces?.[wsGovKey];
    if (found.role === 'director' && wsLock && Date.now() < wsLock.lockedUntil) {
      return 'Director account is locked pending Programmer OTP resolution (auto-unlocks after 5 days if unused).';
    }

    if (
      found.role === 'director' &&
      !canManageDirectorInEnvironment(isDesktopApp) &&
      targetDb.securityConfig?.directorDesktopOnly === true
    ) {
      return 'Director biometric sign-in is locked to the SmartCampus Desktop Software.';
    }
    const connCheck = verifyRoleConnectionPassword(
      targetDb.securityConfig,
      found.role,
      connectionPassword
    );
    if (!connCheck.ok) {
      return connCheck.error || 'Invalid Offline Connection Password.';
    }
    if (!isDesktopApp && targetDb.securityConfig?.campusAreaLock?.enabled) {
      const coords = await new Promise<{ lat: number; lng: number } | null>((resolve) => {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
          resolve(null);
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          () => resolve(null),
          { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
        );
      });
      const geoCheck = checkCampusGeofence(targetDb.securityConfig.campusAreaLock, coords);
      if (!geoCheck.ok) {
        return geoCheck.error || 'Access restricted to campus area.';
      }
    }

    const savedMapLevel = loadSavedEduLevelForWs(activeWorkspaceIdRef.current);
    const effectiveLevel: InstitutionLevel =
      found.role === 'director' || found.role === 'admin'
        ? resolveEffectiveInstitutionLevel(
            targetDb.securityConfig?.institutionLevel,
            requestedLevel,
            savedMapLevel
          )
        : 'all';
    setActiveEducationLevel(effectiveLevel);
    if (found.role === 'director' || found.role === 'admin') {
      saveEduLevelForWs(activeWorkspaceIdRef.current, effectiveLevel);
    }

    setFailedAttempts(0);
    setLockoutUntil(null);
    setCurrentUserId(found.id);
    sessionStorage.setItem(SESS_KEY, found.id);
    setDirectorVaultKey(null);
    sessionStorage.removeItem(VAULT_SESS_KEY);

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    updateDB((prev) => ({
      ...prev,
      biometricLogs: [
        ...prev.biometricLogs,
        {
          id: uid('BLOG'),
          profileId: bio.id,
          entityType: bio.entityType,
          entityId: bio.entityId,
          displayName: bio.displayName,
          roleLabel: bio.roleLabel,
          action: 'Portal Login' as const,
          method: bio.method,
          date: todayISO(),
          time: nowTime,
          status: 'Verified' as const,
        },
      ].slice(-200),
      securityLogs: [
        createSecurityEvent(
          found.name,
          found.role,
          found.role === 'director'
            ? `Biometric portal sign-in (${bio.method} · ${INSTITUTION_LEVEL_META[effectiveLevel].label})`
            : `Biometric portal sign-in (${bio.method})`,
          'success',
          found.username
        ),
        ...(prev.securityLogs || []),
      ].slice(0, 100),
    }));

    const wsHidden = targetDb.securityConfig?.hiddenSections || [];
    setActiveSection(pickFallbackSection(found, wsHidden, targetDb.editionConfig));
    showToast(
      found.role === 'director'
        ? `Biometric verified — ${found.name} (${INSTITUTION_LEVEL_META[effectiveLevel].shortLabel})`
        : `Biometric verified — signed in as ${found.name}`
    );
    return null;
  };

  const navigate = (sec: SectionId) => {
    if (!currentUser || !isSectionVisible(currentUser, sec, hiddenSections, db.editionConfig)) return;
    setActiveSection(sec);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Backup & Restore handlers
  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleBackupJSON = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    triggerBlobDownload(blob, `bfa-academy-backup-${todayISO()}.json`);
    updateDB((prev) => ({
      ...prev,
      autoSettings: { ...prev.autoSettings, lastBackupAt: Date.now() },
    }));
    showToast('Backup JSON downloaded.');
  };

  const handleBackupFullXlsx = () => {
    const blob = buildXlsxBlob(db, true);
    triggerBlobDownload(blob, `bfa-full-backup-${todayISO()}.xlsx`);
    updateDB((prev) => ({
      ...prev,
      autoSettings: { ...prev.autoSettings, lastBackupAt: Date.now() },
    }));
    showToast('Full Workbook Backup (.xlsx + JSON) downloaded.');
  };

  const handleExportXlsx = () => {
    const blob = buildXlsxBlob(db, false);
    triggerBlobDownload(blob, `bfa-academy-data-${todayISO()}.xlsx`);
    showToast('Excel workbook (.xlsx) exported.');
  };

  const handleSyncAndExportLiveExcel = async (downloadCopy = false) => {
    if (downloadCopy) {
      const blob = buildXlsxBlob(db, true);
      triggerBlobDownload(blob, 'BFA_Academy_Database.xlsx');
    }
    try {
      const res = await syncLiveExcelDestination(db, backupFolderHandle);
      lastExcelDigestRef.current = excelDataDigest;
      if (res.ok) {
        if (res.path) setLiveExcelPath(res.path);
        const now = Date.now();
        hadPreviousExcelSyncRef.current = true;
        updateDB((prev) => ({
          ...prev,
          autoSettings: {
            ...prev.autoSettings,
            autoExcelSync: true,
            lastExcelSyncAt: now,
            lastBackupAt: now,
            ...(res.recreated ? { lastExcelRecreatedAt: now } : {}),
          },
        }));
        showToast(
          res.recreated
            ? `Live Excel created (${res.path}) — Sheet 1: Students & all database tables.`
            : `Live Excel updated (${res.path}) with all database tables.`
        );
      } else if (downloadCopy) {
        showToast('Multi-sheet Excel workbook (BFA_Academy_Database.xlsx) downloaded.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Excel export failed.', 'error');
    }
  };

  const handleExportExcelXml = () => {
    const blob = buildExcelXmlBlob(db);
    triggerBlobDownload(blob, `bfa-academy-data-${todayISO()}.xls`);
    showToast('Excel XML (.xls) exported.');
  };

  const applyParsedBackup = useCallback(
    (result: ParsedBackupResult, mode: 'merge' | 'replace') => {
      if (result.kind === 'full') {
        const parsed = result.data;
        const hasDir = Array.isArray(parsed.users) && parsed.users.some((u) => u.role === 'director');
        const seed = createSeedDB(new Date(), { directorRegistered: hasDir });

        if (mode === 'replace') {
          updateDB((prev) => ({
            ...seed,
            ...parsed,
            students: deduplicateStudentRollNumbers(parsed.students || []),
            staff: Array.isArray(parsed.staff) ? parsed.staff : seed.staff,
            staffAttendance: Array.isArray(parsed.staffAttendance) ? parsed.staffAttendance : seed.staffAttendance,
            timetable: Array.isArray(parsed.timetable) ? parsed.timetable : seed.timetable,
            biometricProfiles: Array.isArray(parsed.biometricProfiles) ? parsed.biometricProfiles : seed.biometricProfiles,
            biometricLogs: Array.isArray(parsed.biometricLogs) ? parsed.biometricLogs : seed.biometricLogs,
            salaryRecords: Array.isArray(parsed.salaryRecords) ? parsed.salaryRecords : seed.salaryRecords,
            dmcConfig: parsed.dmcConfig ? { ...defaultDmcConfig(), ...parsed.dmcConfig } : seed.dmcConfig,
            restorePoints: [
              {
                id: uid('RP'),
                label: 'Before Universal Restore',
                createdAt: Date.now(),
                snapshot: JSON.stringify({ ...prev, restorePoints: [] }),
              },
              ...prev.restorePoints,
            ].slice(0, 10),
            securityConfig: parsed.securityConfig
              ? { ...seed.securityConfig, ...parsed.securityConfig }
              : { ...seed.securityConfig, directorRegistered: hasDir },
            securityLogs: Array.isArray(parsed.securityLogs) ? parsed.securityLogs : prev.securityLogs,
          }));
        } else {
          const mergeById = <T extends { id: string }>(curr: T[], inc?: T[]): T[] => {
            if (!Array.isArray(inc)) return curr;
            const seen = new Set(curr.map((x) => x.id));
            return [...curr, ...inc.filter((x) => x && !seen.has(x.id))];
          };
          updateDB((prev) => ({
            ...prev,
            students: deduplicateStudentRollNumbers(mergeById(prev.students, parsed.students)),
            admissions: mergeById(prev.admissions, parsed.admissions),
            attendance: mergeById(prev.attendance, parsed.attendance),
            exams: mergeById(prev.exams, parsed.exams),
            results: mergeById(prev.results, parsed.results),
            fees: mergeById(prev.fees, parsed.fees),
            staff: mergeById(prev.staff || [], parsed.staff),
            staffAttendance: mergeById(prev.staffAttendance || [], parsed.staffAttendance),
            timetable: mergeById(prev.timetable || [], parsed.timetable),
            notices: mergeById(prev.notices || [], parsed.notices),
          }));
        }
        showToast(`Backup restored (${mode}) covering ${result.foundKeys.length} tables.`);
        return;
      }

      // Partial table restore (CSV / HTML / spreadsheet sheets)
      const p = result.data;
      updateDB((prev) => {
        const applyArr = <T extends { id: string }>(curr: T[], inc?: T[]) => {
          if (!inc || inc.length === 0) return curr;
          if (mode === 'replace') return inc;
          const seen = new Set(curr.map((x) => x.id));
          return [...curr, ...inc.filter((x) => !seen.has(x.id))];
        };
        return {
          ...prev,
          students: deduplicateStudentRollNumbers(applyArr(prev.students, p.students)),
          admissions: applyArr(prev.admissions, p.admissions),
          attendance: applyArr(prev.attendance, p.attendance),
          exams: applyArr(prev.exams, p.exams),
          results: applyArr(prev.results, p.results),
          fees: applyArr(prev.fees, p.fees),
          staff: applyArr(prev.staff || [], p.staff),
          staffAttendance: applyArr(prev.staffAttendance || [], p.staffAttendance),
          timetable: applyArr(prev.timetable || [], p.timetable),
          notices: applyArr(prev.notices || [], p.notices),
        };
      });
      showToast(`Imported tables (${mode}): ${result.foundKeys.join(', ')}.`);
    },
    [showToast, updateDB]
  );

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseUniversalBackup(file);
      if (!currentUser) {
        applyParsedBackup(parsed, 'replace');
      } else {
        setPendingUniversalRestore({ result: parsed, filename: file.name });
      }
    } catch (err) {
      if (err instanceof EncryptedWorkbookError) {
        setRestoreDirPass('');
        setPendingEncryptedRestore({ file, filename: file.name });
        return;
      }
      showToast(err instanceof Error ? err.message : 'Could not parse backup file.', 'error');
    }
  };

  const encryptedRestoreModal = pendingEncryptedRestore ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Unlock Password-Protected Excel Workbook"
    >
      <form
        onSubmit={async (ev) => {
          ev.preventDefault();
          if (!restoreDirUser.trim() || !restoreDirPass) {
            setPendingEncryptedRestore((prev) =>
              prev ? { ...prev, error: 'Enter both Director Username and Director Password.' } : null
            );
            return;
          }
          setRestoreUnlockBusy(true);
          try {
            const parsed = await parseUniversalBackup(pendingEncryptedRestore.file, {
              directorUsername: restoreDirUser.trim(),
              directorPassword: restoreDirPass,
            });
            const fname = pendingEncryptedRestore.filename;
            setPendingEncryptedRestore(null);
            setRestoreDirPass('');
            if (!currentUser) {
              applyParsedBackup(parsed, 'replace');
            } else {
              setPendingUniversalRestore({ result: parsed, filename: fname });
            }
          } catch (err) {
            setPendingEncryptedRestore((prev) =>
              prev
                ? {
                    ...prev,
                    error:
                      err instanceof Error
                        ? err.message
                        : 'Incorrect Director Username or Password for encrypted workbook.',
                  }
                : null
            );
          } finally {
            setRestoreUnlockBusy(false);
          }
        }}
        className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">Unlock Encrypted Excel Vault</h2>
            <p className="mt-1 text-xs text-slate-300">
              <strong className="font-mono-num">{pendingEncryptedRestore.filename}</strong> is encrypted. Enter your{' '}
              <strong>Director Username</strong> and <strong>Director Password</strong> to decrypt and restore.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setPendingEncryptedRestore(null);
              setRestoreDirPass('');
            }}
            aria-label="Close encrypted unlock dialog"
            className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {pendingEncryptedRestore.error && (
          <div role="alert" className="rounded-lg border border-red-500/60 bg-red-950/70 px-3 py-2 text-xs font-semibold text-red-200">
            {pendingEncryptedRestore.error}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label htmlFor="restoreDirUserInput" className="mb-1 block text-xs font-semibold text-slate-300">
              Director Username *
            </label>
            <input
              id="restoreDirUserInput"
              value={restoreDirUser}
              onChange={(ev) => setRestoreDirUser(ev.target.value)}
              required
              autoComplete="username"
              placeholder="Enter Director username"
              className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label htmlFor="restoreDirPassInput" className="mb-1 block text-xs font-semibold text-slate-300">
              Director Password *
            </label>
            <input
              id="restoreDirPassInput"
              type="password"
              value={restoreDirPass}
              onChange={(ev) => setRestoreDirPass(ev.target.value)}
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
              setPendingEncryptedRestore(null);
              setRestoreDirPass('');
            }}
            className="rounded-lg border border-slate-600 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={restoreUnlockBusy}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {restoreUnlockBusy ? 'Decrypting...' : 'Decrypt & Restore'}
          </button>
        </div>
      </form>
    </div>
  ) : null;

  // Alert count for bell & multi-workspace summary list
  const alertCount = useMemo(() => getBellAlerts(scopedDb, currentUser).length, [scopedDb, currentUser]);
  const workspaceSummaries = useMemo<WorkspaceSummary[]>(() => {
    const localList: WorkspaceSummary[] = Object.entries(workspaces).map(([id, wsDb]) => {
      const dir = wsDb.users.find((u) => u.role === 'director');
      const govKey = dir?.username ? `${id}::${dir.username.toLowerCase()}` : id;
      const disabled = Boolean(
        programmerStatus?.disabledWorkspaceIds?.[id] ||
          programmerStatus?.disabledWorkspaceIds?.[govKey]
      );
      const lockRec =
        programmerStatus?.lockedWorkspaces?.[id] ||
        programmerStatus?.lockedWorkspaces?.[govKey];
      const locked = Boolean(lockRec && lockRec.lockedUntil > Date.now());
      const accountMode = classifyWorkspaceAccountMode(wsDb);
      return {
        id,
        academyName: wsDb.securityConfig?.academyName || 'SmartCampus',
        institutionLevel: wsDb.securityConfig?.institutionLevel || 'all',
        directorName: dir?.name || 'Director',
        directorUsername: dir?.username || 'director',
        studentCount: wsDb.students.length,
        disabled,
        locked,
        hasOnlineAccount: accountMode === 'online',
        cloudSchoolId: wsDb.securityConfig?.cloudSchoolId,
        accountMode,
      };
    });
    return mergeWorkspaceSummariesWithOnlineDirectory(
      localList,
      onlineDirectory,
      programmerStatus?.disabledWorkspaceIds,
      programmerStatus?.lockedWorkspaces
    );
  }, [workspaces, onlineDirectory, programmerStatus]);

  const handleSelectBackdrop = useCallback((id: CanvasBackdropId) => {
    setBackdropId(id);
    try {
      localStorage.setItem(CANVAS_BACKDROP_STORAGE_KEY, id);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const resolvedBackdrop = resolveCanvasBackdrop(backdropId, currentUser?.role || 'director');

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const isDarkActive = Boolean(currentUser && resolvedBackdrop.isDark);
    document.documentElement.classList.toggle('dark', isDarkActive);
    return () => {
      document.documentElement.classList.remove('dark');
    };
  }, [currentUser, resolvedBackdrop.isDark]);

  const acceptedUpdateIdSet = useMemo(
    () =>
      new Set([
        ...(db.acceptedUpdateIds || []),
        ...acceptedUpdateHistory.map((h) => h.updateId),
      ]),
    [db.acceptedUpdateIds, acceptedUpdateHistory]
  );

  const consolidatedUpdates = useMemo(
    () =>
      buildConsolidatedUpdateNotifications({
        allUpdates: softwareUpdates,
        acceptedIds: acceptedUpdateIdSet,
        dismissedBannerSig: dismissedUpdateBannerSig,
      }),
    [softwareUpdates, acceptedUpdateIdSet, dismissedUpdateBannerSig]
  );

  const pendingUpdates = useMemo(
    () => consolidatedUpdates.items.map((item) => item.release),
    [consolidatedUpdates]
  );

  const pendingUpdatesCount = consolidatedUpdates.items.length;
  const pendingUpdateBannerSig = consolidatedUpdates.signature;

  useEffect(() => {
    if (
      consolidatedUpdates.replacedStalePreviousNotification &&
      dismissedUpdateBannerSig &&
      dismissedUpdateBannerSig !== consolidatedUpdates.signature
    ) {
      setDismissedUpdateBannerSig('');
    }
  }, [consolidatedUpdates.replacedStalePreviousNotification, consolidatedUpdates.signature, dismissedUpdateBannerSig]);

  if (!currentUser && programmerToken && isDesktopApp) {
    return (
      <div className="min-h-screen bg-slate-100">
        <DesktopWindowBar title="SmartCampus Management System · Programmer Console" />
        <div className="p-4 sm:p-6">
        <div className="mx-auto max-w-6xl space-y-6">
          <Suspense fallback={ModuleLoadingFallback}>
            <ProgrammerSection
              programmerToken={programmerToken}
              deviceId={deviceId}
              status={programmerStatus}
              onStatusChange={(next) => setProgrammerStatus(next)}
              onWorkspaceCreated={(payload) => {
                workspacesRef.current = payload.workspaces;
                activeWorkspaceIdRef.current = payload.workspaceId;
                latestDbRef.current = payload.db;
                setWorkspaces(payload.workspaces);
                setActiveWorkspaceId(payload.workspaceId);
                setDb(payload.db);
                persistWorkspacesToLocalStorage(payload.workspaces, payload.workspaceId, payload.db);
                showToast('New Director workspace created!');
                void refreshGovernanceAndUpdates(payload.workspaceId);
              }}
              onWorkspaceMutated={(payload) => {
                if (payload.workspaces) {
                  workspacesRef.current = payload.workspaces;
                  setWorkspaces(payload.workspaces);
                }
                const targetWs = activeWorkspaceIdRef.current;
                const nextDb =
                  (targetWs && payload.workspaces?.[targetWs]) || payload.db || latestDbRef.current;
                latestDbRef.current = nextDb;
                setDb(nextDb);
                persistWorkspacesToLocalStorage(payload.workspaces || workspacesRef.current, targetWs, nextDb);
                const syncedLevel = resolveEffectiveInstitutionLevel(
                  nextDb.securityConfig?.institutionLevel,
                  null,
                  loadSavedEduLevelForWs(targetWs || 'default')
                );
                setActiveEducationLevel(syncedLevel);
                saveEduLevelForWs(targetWs || 'default', syncedLevel);
                sessionStorage.setItem(EDU_LEVEL_SESS_KEY, syncedLevel);
                void refreshGovernanceAndUpdates(targetWs || 'default');
              }}
              onSwitchWorkspace={(wsId) => {
                handleSelectWorkspace(wsId);
                setProgrammerToken(null);
                showToast('Switched to workspace sign-in.');
              }}
              onSignOutProgrammer={() => {
                setProgrammerToken(null);
                showToast('Signed out of Programmer Console.');
              }}
              onTokenRefreshed={(nextToken) => setProgrammerToken(nextToken)}
            />
          </Suspense>
        </div>
        </div>
        {encryptedRestoreModal}
      </div>
    );
  }

  if (!currentUser) {
    const dirAcc = db.users.find((u) => u.role === 'director');
    const hasStarterDirectorPassword = Boolean(
      dirAcc && dirAcc.username === 'director' && verifyUserCredentials(dirAcc, 'director123')
    );
    const hasDirectorPhone = Boolean(dirAcc?.phone && dirAcc.phone.replace(/\D/g, '').length >= 4);
    const directorDesktopOnly = db.securityConfig?.directorDesktopOnly === true;
    const biometricUsers: BiometricLoginOption[] = db.biometricProfiles
      .map((p) => {
        const linked =
          db.users.find((u) => u.id === p.userId && u.active) ||
          (p.entityType === 'student'
            ? db.users.find((u) => u.studentId === p.entityId && u.active)
            : undefined);
        if (!linked) return null;
        if (linked.role === 'director' && !canManageDirectorInEnvironment(isDesktopApp) && directorDesktopOnly) return null;
        return {
          profileId: p.id,
          userId: linked.id,
          displayName: linked.name,
          roleLabel: ROLE_LABELS[linked.role],
          profile: p,
        };
      })
      .filter((x): x is BiometricLoginOption => Boolean(x));

    return (
      <>
        <DesktopWindowBar title="SmartCampus Management System" />
        <LoginGate
          directorRegistered={workspaceSummaries.length > 0}
          academyName={db.securityConfig?.academyName || 'SmartCampus'}
          lockoutUntil={lockoutUntil}
          hasStarterDirectorPassword={hasStarterDirectorPassword}
          hasDirectorPhone={hasDirectorPhone}
          hasRecoveryKey={Boolean(db.securityConfig?.recoveryKeyHash)}
          isDesktopApp={isDesktopApp}
          isRemoteLanClient={isRemoteLanClient}
          directorDesktopOnly={directorDesktopOnly}
          connectionPasswordRequired={hasAnyConnectionPasswordConfigured(db.securityConfig)}
          hasCampusAreaLock={Boolean(db.securityConfig?.campusAreaLock?.enabled)}
          campusAreaRadiusMeters={db.securityConfig?.campusAreaLock?.radiusMeters}
          workspaces={workspaceSummaries}
          activeWorkspaceId={activeWorkspaceId}
          onSelectWorkspace={handleSelectWorkspace}
          onRefreshDirectory={async () => {
            const [cloudRes] = await Promise.all([
              refreshOnlineDirectory(),
              pullSharedDbOnce(true),
              refreshGovernanceAndUpdates(activeWorkspaceIdRef.current || 'default'),
            ]);
            return cloudRes;
          }}
          biometricUsers={biometricUsers}
          programmerStatus={programmerStatus}
          deviceId={deviceId}
          onProgrammerAuthenticated={(token, nextStatus) => {
            setProgrammerToken(token);
            setProgrammerStatus(nextStatus);
            void refreshGovernanceAndUpdates(activeWorkspaceId || 'default');
          }}
          onLogin={handleLogin}
          onBiometricLogin={handleBiometricLogin}
          onRequestDirectorResetTicket={handleRequestDirectorResetTicket}
          onRecoverDirector={handleRecoverDirector}
          onRequestDirectorOtp={handleRequestDirectorOtp}
          onVerifyOtpAndResetDirector={handleVerifyOtpAndResetDirector}
          onRecoverByKey={handleRecoverByKey}
          onRestoreBackupFile={handleRestoreFile}
          onResetDirectorSetup={() => {
            if (!canManageDirectorInEnvironment(isDesktopApp)) {
              showToast('Workspace reset is restricted to the Desktop Software.', 'error');
              return;
            }
            const fresh = createSeedDB(new Date(), { directorRegistered: false, emptyRecords: true });
            workspacesRef.current = {};
            activeWorkspaceIdRef.current = '';
            latestDbRef.current = fresh;
            setWorkspaces({});
            setActiveWorkspaceId('');
            setDb(fresh);
            persistWorkspacesToLocalStorage({}, '', fresh);
            localDirtyRef.current = true;
            void pushDatabaseToServer(fresh, {}, '', true);
            handleLogout();
            showToast('Local setup reset.');
          }}
        />
        {encryptedRestoreModal}
      </>
    );
  }

  const academyName = db.securityConfig?.academyName || 'SmartCampus';
  const roleTheme = getRoleTheme(currentUser.role);
  const counts = {
    students: visibleStudentsForUser(scopedDb, currentUser).length,
    admissions: scopedDb.admissions.length,
    feesOwing: scopedDb.students.filter((s) => (scopedFeeMap.get(s.id)?.due || 0) > 0).length,
    staff: (scopedDb.staff || []).length,
  };

  return (
    <DynamicSchemaProvider db={db} onUpdateDb={updateDB}>
    <div
      data-role-theme={currentUser.role}
      data-theme-key={roleTheme.themeKey}
      data-backdrop={resolvedBackdrop.id}
      style={{ background: resolvedBackdrop.resolvedBackground }}
      className={`min-h-screen overflow-x-hidden transition-[background] duration-300 bfa-canvas-grid ${
        resolvedBackdrop.isDark ? 'bfa-app-dark dark text-slate-100' : 'text-slate-900'
      }`}
    >
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm print:hidden">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <div className="print:hidden">
        {/* Independent edge-hover triggers when Auto-Hide Bars is enabled */}
        {autoHideBars && !hoverSidebarOpen && (
          <div
            data-testid="edge-hover-sidebar"
            onMouseEnter={() => {
              setHoverSidebarOpen(true);
              setHoverTopbarOpen(false);
              setHoverFooterOpen(false);
            }}
            aria-hidden="true"
            className="hidden lg:block fixed inset-y-0 left-0 w-3 z-50"
          />
        )}
        {!autoHideBars && sidebarCollapsed && (
          <button
            type="button"
            data-testid="sidebar-reopen-edge"
            onClick={() => setSidebarCollapsed(false)}
            title="Show sidebar"
            aria-label="Show sidebar"
            className="hidden lg:flex fixed left-0 top-1/2 -translate-y-1/2 z-40 h-16 w-4 items-center justify-center rounded-r-lg border border-l-0 border-slate-300 bg-white/95 text-slate-600 shadow-sm hover:w-6 hover:bg-blue-50 hover:text-blue-700 transition-all"
          >
            <span className="text-[10px] font-bold leading-none">›</span>
          </button>
        )}
        {autoHideBars && !hoverTopbarOpen && (
          <div
            data-testid="edge-hover-topbar"
            onMouseEnter={() => {
              setHoverTopbarOpen(true);
              setHoverSidebarOpen(false);
              setHoverFooterOpen(false);
            }}
            aria-hidden="true"
            className="hidden lg:block fixed inset-x-0 top-0 h-2.5 z-40"
          />
        )}
        {(autoHideBars || footerCollapsed) && !hoverFooterOpen && (
          <div
            data-testid="edge-hover-footer"
            onMouseEnter={() => {
              setHoverFooterOpen(true);
              setHoverTopbarOpen(false);
              setHoverSidebarOpen(false);
            }}
            aria-hidden="true"
            className="hidden lg:block fixed inset-x-0 bottom-0 h-2.5 z-40"
          />
        )}

        <Sidebar
          academyName={academyName}
          user={currentUser}
          institutionLevel={activeEducationLevel}
          registeredInstitutionLevel={db.securityConfig?.institutionLevel || 'all'}
          hideEducationLevels={Boolean(db.securityConfig?.hideEducationLevels)}
          activeSection={activeSection}
          hiddenSections={hiddenSections}
          editionConfig={db.editionConfig}
          mobileOpen={mobileMenuOpen}
          collapsed={sidebarCollapsed}
          footerCollapsed={footerCollapsed}
          autoHideBars={autoHideBars}
          hoverVisible={hoverSidebarOpen}
          clickSoundEnabled={clickSoundEnabled}
          soundTheme={soundTheme}
          onToggleAutoHideBars={handleToggleAutoHideBars}
          onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
          onToggleFooterHidden={handleToggleFooterHidden}
          onToggleClickSound={handleToggleClickSound}
          onSelectSoundTheme={handleSelectSoundTheme}
          onToggleSectionHidden={(section) => {
            updateDB((prev) => {
              const cur = prev.securityConfig?.hiddenSections || [];
              const isHidden = cur.includes(section);
              const nextHidden = isHidden ? cur.filter((id) => id !== section) : [...cur, section];
              return {
                ...prev,
                securityConfig: {
                  ...prev.securityConfig,
                  hiddenSections: nextHidden,
                  displayDefaultsV2Applied: true,
                },
              };
            });
          }}
          onCloseMobile={() => setMobileMenuOpen(false)}
          onNavigate={navigate}
          onSelectEducationLevel={handleSelectEducationLevel}
          onOpenSidebarCustomizer={() => setSidebarCustomizerOpen(true)}
          pendingUpdatesCount={pendingUpdatesCount}
          onOpenUpdateCenter={() => {
            void refreshGovernanceAndUpdates(activeWorkspaceId || 'default');
            setUpdateModalOpen(true);
          }}
          onOpenWhatsApp={() => setWaModal({ mode: 'fee' })}
          onBackupJSON={handleBackupJSON}
          onTriggerRestore={() => restoreInputRef.current?.click()}
          onPrintPage={() => {
            setPrintPayload(null);
            window.print();
          }}
          onLogout={handleLogout}
          onMouseEnter={() => {
            if (autoHideBars) setHoverSidebarOpen(true);
          }}
          onMouseLeave={() => {
            if (autoHideBars) setHoverSidebarOpen(false);
          }}
          counts={counts}
        />

        <input
          ref={restoreInputRef}
          type="file"
          accept=".json,.xlsx,.xls,.csv,.html"
          hidden
          onChange={handleRestoreFile}
        />

        <div
          className={`${
            autoHideBars || sidebarCollapsed ? 'lg:pl-0' : 'lg:pl-64'
          } flex min-h-screen min-w-0 overflow-x-hidden flex-col transition-[padding] duration-150`}
        >
          <Topbar
            academyName={academyName}
            user={currentUser}
            institutionLevel={activeEducationLevel}
            activeSection={activeSection}
            alertCount={alertCount}
            autoHideBars={autoHideBars}
            hoverVisible={hoverTopbarOpen}
            sidebarCollapsed={sidebarCollapsed}
            backdropId={backdropId}
            cloudActive={isCloudSession}
            cloudSyncState={fb.syncState}
            cloudQuotaNearLimit={fb.quotaSnapshot.nearLimit}
            cloudQuotaMaxPct={fb.quotaSnapshot.maxPct}
            onSelectBackdrop={handleSelectBackdrop}
            onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
            onToggleAutoHideBars={handleToggleAutoHideBars}
            onNavigateDashboard={() => navigate('dashboard')}
            onOpenMobile={() => setMobileMenuOpen(true)}
            onOpenPalette={() => setPaletteOpen(true)}
            onToggleBell={() => setBellOpen((v) => !v)}
            pendingUpdatesCount={pendingUpdatesCount}
            onOpenUpdateCenter={() => {
              void refreshGovernanceAndUpdates(activeWorkspaceId || 'default');
              setUpdateModalOpen(true);
            }}
            onNewStudent={() => navigate('students')}
            onMouseEnter={() => {
              if (autoHideBars) setHoverTopbarOpen(true);
            }}
            onMouseLeave={() => {
              if (autoHideBars) setHoverTopbarOpen(false);
            }}
          />

          <main
            key={activeSection}
            className={`flex-1 min-w-0 overflow-x-hidden p-4 lg:p-6 ${
              !autoHideBars && !footerCollapsed ? 'pb-20 lg:pb-20' : ''
            } max-w-[1440px] w-full mx-auto bfa-view-enter`}
          >
            {consolidatedUpdates.shouldShowBanner && consolidatedUpdates.items.length > 0 && (
              <div
                role="status"
                data-testid="update-notification-banner"
                className={`mb-4 flex flex-col gap-3 rounded-xl border px-4 py-3 text-xs shadow-sm ${
                  updatesAllowedForWorkspace
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-indigo-300 bg-indigo-50 text-indigo-950'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Sparkles
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        updatesAllowedForWorkspace ? 'text-emerald-700' : 'text-indigo-700'
                      }`}
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-bold">
                        <span>{consolidatedUpdates.headline}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            updatesAllowedForWorkspace
                              ? 'bg-emerald-200 text-emerald-900'
                              : 'bg-amber-200 text-amber-950'
                          }`}
                        >
                          {updatesAllowedForWorkspace
                            ? 'Allowed · Enter Director Password'
                            : 'Permission Required from Programmer'}
                        </span>
                        {consolidatedUpdates.replacedStalePreviousNotification && (
                          <span className="rounded bg-indigo-200 px-1.5 py-0.5 text-[10px] font-bold text-indigo-950">
                            Previous Replaced · Combined View
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] opacity-90">{consolidatedUpdates.subline}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      data-testid="banner-review-updates-btn"
                      onClick={() => {
                        void refreshGovernanceAndUpdates(activeWorkspaceId || 'default');
                        setUpdateModalInitialId(consolidatedUpdates.latestNew?.id || null);
                        setUpdateModalOpen(true);
                      }}
                      className={`rounded-lg px-3 py-1.5 text-[11px] font-bold text-white whitespace-nowrap ${
                        updatesAllowedForWorkspace
                          ? 'bg-emerald-600 hover:bg-emerald-700'
                          : 'bg-indigo-600 hover:bg-indigo-700'
                      }`}
                    >
                      {updatesAllowedForWorkspace ? 'Review & Install' : 'View Changes'}
                    </button>
                    <button
                      type="button"
                      data-testid="banner-dismiss-updates-btn"
                      onClick={() => setDismissedUpdateBannerSig(pendingUpdateBannerSig)}
                      className="rounded-lg border border-slate-300/80 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pl-6">
                  {consolidatedUpdates.items.map((item) => (
                    <button
                      key={item.release.id}
                      type="button"
                      data-testid={`banner-notif-item-${item.release.id}`}
                      onClick={() => {
                        void refreshGovernanceAndUpdates(activeWorkspaceId || 'default');
                        setUpdateModalInitialId(item.release.id);
                        setUpdateModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300/80 bg-white/95 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 shadow-2xs hover:border-indigo-400 hover:bg-white"
                    >
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          item.category === 'new'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {item.badgeLabel}
                      </span>
                      <span>
                        {item.release.title} (v{item.release.version})
                      </span>
                      <span className="text-[10px] text-indigo-700">· Inspect changes</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {db.autoSettings.schedSnapId &&
              db.autoSettings.schedRestoreAt &&
              Date.now() >= db.autoSettings.schedRestoreAt && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                  <div className="flex items-center gap-2 font-semibold">
                    <Bell className="h-4 w-4 text-amber-700" />
                    <span>A scheduled restore point is ready to apply.</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const rp = db.restorePoints.find((r) => r.id === db.autoSettings.schedSnapId);
                        if (rp) {
                          try {
                            const parsed = JSON.parse(rp.snapshot) as AcademyDB;
                            updateDB((prev) => ({
                              ...parsed,
                              restorePoints: prev.restorePoints,
                              autoSettings: { ...prev.autoSettings, schedSnapId: undefined, schedRestoreAt: undefined },
                            }));
                            showToast('Scheduled restore applied.');
                          } catch {
                            showToast('Failed to apply scheduled restore.', 'error');
                          }
                        }
                      }}
                      className="rounded-lg bg-amber-700 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-800"
                    >
                      Apply Scheduled Restore
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateDB((prev) => ({
                          ...prev,
                          autoSettings: { ...prev.autoSettings, schedSnapId: undefined, schedRestoreAt: undefined },
                        }))
                      }
                      className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

            {activeSection === 'dashboard' && (
              <DashboardSection
                db={scopedDb}
                user={currentUser}
                institutionScope={effectiveEduScope}
                onNavigate={navigate}
                onQuickAction={(action) => {
                  if (action === 'add-student') navigate('students');
                  if (action === 'add-admission') navigate('admissions');
                  if (action === 'attendance') navigate('attendance');
                  if (action === 'add-fee') navigate('fees');
                }}
                onBackupJSON={handleBackupJSON}
                onExportLiveExcel={() => {
                  void handleSyncAndExportLiveExcel(true);
                }}
                onPrintPage={() => {
                  setPrintPayload(null);
                  window.print();
                }}
                onPrintTable={handlePrintTable}
                onOpenFeeCard={(sid) => setFeeCardModalIds([sid])}
                onOpenStudent360={(sid) => setStudent360Id(sid)}
                onOpenAssistantPrompt={(prompt) => {
                  setAssistantPrompt(prompt);
                  navigate('schoolAssistant');
                }}
                onOpenPromotionCenter={() => setPromotionModalOpen(true)}
                onOpenSidebarCustomizer={() => setSidebarCustomizerOpen(true)}
              />
            )}

            {activeSection === 'studentPortal' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <StudentPortalSection
                  db={scopedDb}
                  user={currentUser}
                  institutionScope={effectiveEduScope}
                  onNavigate={navigate}
                  onPrintFeeCard={(sid) => setFeeCardModalIds([sid])}
                  onPrintProfile={(student) => triggerPrint({ kind: 'studentProfile', student })}
                  onOpenSwatDmc={(result) => setDmcModalResult(result)}
                />
              </Suspense>
            )}

            {activeSection === 'staffPortal' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <StaffPortalSection
                  db={db}
                  user={currentUser}
                  onNavigate={navigate}
                  onAddNotice={(notice) => {
                    updateDB((prev) => ({ ...prev, notices: [...prev.notices, notice] }));
                    showToast('Notice posted.');
                  }}
                  onDeleteNotice={(id) => {
                    updateDB((prev) => ({ ...prev, notices: prev.notices.filter((n) => n.id !== id) }));
                    showToast('Notice removed.');
                  }}
                  onAddTask={(task) => {
                    updateDB((prev) => ({ ...prev, staffTasks: [...prev.staffTasks, task] }));
                    showToast('Duty assigned.');
                  }}
                  onUpdateTaskStatus={(id, status) => {
                    updateDB((prev) => ({
                      ...prev,
                      staffTasks: prev.staffTasks.map((t) => (t.id === id ? { ...t, status } : t)),
                    }));
                    showToast('Task status updated.');
                  }}
                  onAddGateLog={(log) => {
                    updateDB((prev) => ({ ...prev, gateLogs: [...prev.gateLogs, log] }));
                    showToast('Visitor entry logged.');
                  }}
                  onCheckOutGateLog={(id) => {
                    const timeOut = new Date().toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: true,
                    });
                    updateDB((prev) => ({
                      ...prev,
                      gateLogs: prev.gateLogs.map((g) =>
                        g.id === id ? { ...g, status: 'Checked Out', timeOut } : g
                      ),
                    }));
                    showToast('Visitor checked out.');
                  }}
                />
              </Suspense>
            )}

            {activeSection === 'students' && (
              <StudentsSection
                db={scopedDb}
                user={currentUser}
                institutionScope={effectiveEduScope}
                onSaveStudent={(student, isEdit, portalCreds) => {
                  updateDB((prev) => {
                    const classes =
                      student.className && !prev.classes.some((c) => c.toLowerCase() === student.className.toLowerCase())
                        ? [...prev.classes, student.className]
                        : prev.classes;
                    const feeStructures =
                      student.className &&
                      !(prev.feeStructures || []).some((r) => r.name.toLowerCase() === student.className.toLowerCase())
                        ? [...(prev.feeStructures || []), buildDefaultFeeRowForClass(student.className)]
                        : prev.feeStructures;
                    const nextBase = { ...prev, classes, feeStructures };

                    const students = isEdit
                      ? prev.students.map((s) => (s.id === student.id ? student : s))
                      : [...prev.students, student];
                    let admissions = prev.admissions;
                    if (!isEdit && prev.autoSettings.admit && student.className) {
                      const totalFee = calculateStructTotal(nextBase, student.className, false);
                      admissions = [
                        ...admissions,
                        {
                          id: uid('ADM'),
                          studentId: student.id,
                          date: student.date || todayISO(),
                          className: student.className,
                          year: academicYear(),
                          fee: 0,
                          totalFee,
                          status: 'Enrolled',
                          auto: true,
                        },
                      ];
                    } else if (isEdit && prev.autoSettings.sync) {
                      admissions = admissions.map((a) => {
                        if (a.studentId === student.id && a.auto) {
                          const totalFee = calculateStructTotal(nextBase, student.className, false);
                          return {
                            ...a,
                            className: student.className,
                            totalFee: totalFee > 0 ? totalFee : a.totalFee,
                          };
                        }
                        return a;
                      });
                    }

                    let users = prev.users;
                    let securityLogs = prev.securityLogs || [];
                    const hasLinkedStudentUser = prev.users.some(
                      (u) => u.role === 'student' && u.studentId === student.id
                    );
                    if (portalCreds && (currentUser.role === 'director' || currentUser.role === 'admin') && !hasLinkedStudentUser) {
                      const newStuUser = createUserRecord({
                        username: portalCreds.username,
                        password: portalCreds.password,
                        role: 'student',
                        name: student.name,
                        phone: student.phone,
                        studentId: student.id,
                        directorVaultKey,
                      });
                      users = [...users, newStuUser];
                      securityLogs = [
                        createSecurityEvent(
                          currentUser.name,
                          'director',
                          isEdit
                            ? 'Created linked Student Portal account on student edit'
                            : 'Created linked Student Portal account on registration',
                          'success',
                          newStuUser.username
                        ),
                        ...securityLogs,
                      ].slice(0, 100);
                    }

                    return { ...nextBase, students, admissions, users, securityLogs };
                  });
                  showToast(
                    portalCreds
                      ? isEdit
                        ? 'Student updated & Portal Login encrypted in Vault.'
                        : 'Student registered & Portal Login encrypted in Vault.'
                      : isEdit
                      ? 'Student updated.'
                      : 'Student registered.'
                  );
                }}
                onDeleteStudent={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  const st = db.students.find((s) => s.id === id);
                  setConfirmDelete({
                    title: 'Delete Student',
                    message: `Remove ${st?.name || id} and all associated records?`,
                    onConfirm: () => {
                      updateDB((prev) => ({
                        ...prev,
                        students: prev.students.filter((s) => s.id !== id),
                        admissions: prev.admissions.filter((a) => a.studentId !== id),
                        attendance: prev.attendance.filter((a) => a.studentId !== id),
                        results: prev.results.filter((r) => r.studentId !== id),
                        fees: prev.fees.filter((f) => f.studentId !== id),
                        users: prev.users.filter((u) => u.studentId !== id),
                      }));
                      setConfirmDelete(null);
                      showToast('Student and linked records deleted.');
                    },
                  });
                }}
                onAddClass={(name) => {
                  if (
                    currentUser.role === 'director' &&
                    activeEducationLevel !== 'all' &&
                    !isClassInInstitutionLevel(name, activeEducationLevel)
                  ) {
                    const registeredScope = latestDbRef.current.securityConfig?.institutionLevel || 'all';
                    showToast(
                      registeredScope !== 'all'
                        ? `Cannot add "${name}" because this workspace is strictly scoped to ${INSTITUTION_LEVEL_META[registeredScope].label}.`
                        : `Cannot add "${name}" while viewing ${INSTITUTION_LEVEL_META[activeEducationLevel].label}. Switch Education Level view to manage it.`,
                      'error'
                    );
                    return;
                  }
                  if (scopedDb.classes.some((c) => c.toLowerCase() === name.toLowerCase())) {
                    showToast('Class already exists.', 'error');
                    return;
                  }
                  updateDB((prev) => {
                    const seedScopeDefaults =
                      currentUser.role === 'director' &&
                      activeEducationLevel !== 'all' &&
                      !prev.classes.some((c) => isClassInInstitutionLevel(c, activeEducationLevel))
                        ? getDefaultClassesForInstitutionLevel(activeEducationLevel)
                        : [];
                    const additions = [...seedScopeDefaults, name].filter(
                      (cls) => !prev.classes.some((c) => c.toLowerCase() === cls.toLowerCase())
                    );
                    const nextClasses = [...prev.classes, ...additions];
                    const existingFeeNames = new Set((prev.feeStructures || []).map((r) => r.name.toLowerCase()));
                    const addedFeeRows = additions
                      .filter((cls) => !existingFeeNames.has(cls.toLowerCase()))
                      .map((cls) => buildDefaultFeeRowForClass(cls));
                    return {
                      ...prev,
                      classes: nextClasses,
                      feeStructures: [...(prev.feeStructures || []), ...addedFeeRows],
                    };
                  });
                  showToast('Class / degree & default fee row added.');
                }}
                onRemoveClass={(name) => {
                  if (!canUser(currentUser, 'delete')) return;
                  updateDB((prev) => ({
                    ...prev,
                    classes: prev.classes.filter((c) => c !== name),
                  }));
                  showToast('Class removed.');
                }}
                onOpenFeeCards={(ids) => setFeeCardModalIds(ids)}
                onOpenStudent360={(sid) => setStudent360Id(sid)}
                onPrintStudentProfile={(student) => triggerPrint({ kind: 'studentProfile', student })}
                onPrintTable={handlePrintTable}
                onDownloadPdf={(student) => handleDownloadPdf('students', student)}
                onOpenWhatsAppFee={(student) => setWaModal({ mode: 'fee', studentId: student.id })}
                onEnrollStudentBiometric={handleEnrollBiometricProfile}
                onOpenPromotionCenter={() => setPromotionModalOpen(true)}
                onPrintExamLabels={(students, title, numberingMode) =>
                  triggerPrint({
                    kind: 'examLabels',
                    students,
                    title:
                      title ||
                      (effectiveEduScope !== 'all'
                        ? `${INSTITUTION_LEVEL_META[effectiveEduScope].label} Labels`
                        : 'Selected Classes Labels'),
                    numberingMode,
                  })
                }
                onGenerateAllRollNumbers={() => {
                  updateDB((prev) => ({
                    ...prev,
                    students: assignSequentialRollNumbersAllClasses(prev.students, 1),
                  }));
                  showToast('Generated unique sequential roll numbers (1–N) across all classes.');
                }}
                onToast={showToast}
              />
            )}

            {activeSection === 'admissions' && (
              <AdmissionsSection
                db={scopedDb}
                user={currentUser}
                onSaveAdmission={(adm, isEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    admissions: isEdit
                      ? prev.admissions.map((a) => (a.id === adm.id ? adm : a))
                      : [...prev.admissions, adm],
                  }));
                  showToast(isEdit ? 'Admission updated.' : 'Admission saved.');
                }}
                onDeleteAdmission={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  setConfirmDelete({
                    title: 'Delete Admission',
                    message: `Delete admission record ${id}?`,
                    onConfirm: () => {
                      updateDB((prev) => ({
                        ...prev,
                        admissions: prev.admissions.filter((a) => a.id !== id),
                      }));
                      setConfirmDelete(null);
                      showToast('Admission deleted.');
                    },
                  });
                }}
                onOpenStudent360={(sid) => setStudent360Id(sid)}
                onJumpToFees={(sid) => {
                  setPrefillFeeStudentId(sid);
                  navigate('fees');
                }}
                onPrintTable={handlePrintTable}
                onDownloadPdf={(adm) => handleDownloadPdf('admissions', adm)}
                onToast={showToast}
              />
            )}

            {activeSection === 'attendance' && (
              <AttendanceSection
                db={scopedDb}
                user={currentUser}
                onSaveBulkAttendance={(records) => {
                  updateDB((prev) => {
                    const targetDate = records[0]?.date;
                    const studentSet = new Set(records.map((r) => r.studentId));
                    const kept = prev.attendance.filter(
                      (a) => !(a.date === targetDate && studentSet.has(a.studentId))
                    );
                    return { ...prev, attendance: [...kept, ...records] };
                  });
                  showToast('Attendance saved.');
                }}
                onDeleteAttendance={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  updateDB((prev) => ({
                    ...prev,
                    attendance: prev.attendance.filter((a) => a.id !== id),
                  }));
                  showToast('Attendance entry deleted.');
                }}
                onOpenWhatsAppAbsent={(date) => setWaModal({ mode: 'absent', date })}
                onOpenStudent360={(sid) => setStudent360Id(sid)}
                onPrintTable={handlePrintTable}
              />
            )}

            {activeSection === 'exams' && (
              <ExamsSection
                db={scopedDb}
                user={currentUser}
                institutionScope={effectiveEduScope}
                onSaveExam={(exam, isEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    exams: isEdit
                      ? prev.exams.map((e) => (e.id === exam.id ? exam : e))
                      : [...prev.exams, exam],
                  }));
                  showToast(isEdit ? 'Exam updated.' : 'Exam created.');
                }}
                onDeleteExam={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  setConfirmDelete({
                    title: 'Delete Exam',
                    message: `Delete exam ${id} and its results?`,
                    onConfirm: () => {
                      updateDB((prev) => ({
                        ...prev,
                        exams: prev.exams.filter((e) => e.id !== id),
                        results: prev.results.filter((r) => r.examId !== id),
                      }));
                      setConfirmDelete(null);
                      showToast('Exam deleted.');
                    },
                  });
                }}
                onPrintTable={handlePrintTable}
                onPrintPayload={triggerPrint}
                onDownloadPdf={(exam) => handleDownloadPdf('exams', exam)}
                onToast={showToast}
              />
            )}

            {activeSection === 'results' && (
              <ResultsSection
                db={scopedDb}
                user={currentUser}
                institutionScope={effectiveEduScope}
                prefillStudentId={prefillResultStudentId}
                onClearPrefill={() => setPrefillResultStudentId('')}
                onSaveResult={(result, isEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    results: isEdit
                      ? prev.results.map((r) => (r.id === result.id ? result : r))
                      : [...prev.results, result],
                  }));
                  showToast(isEdit ? 'Result updated.' : 'Result saved.');
                }}
                onDeleteResult={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  updateDB((prev) => ({
                    ...prev,
                    results: prev.results.filter((r) => r.id !== id),
                  }));
                  showToast('Result deleted.');
                }}
                onOpenStudent360={(sid) => setStudent360Id(sid)}
                onPrintResultCard={(result) => triggerPrint({ kind: 'resultCard', result })}
                onOpenSwatDmc={(result) => setDmcModalResult(result)}
                onPrintTable={handlePrintTable}
                onDownloadPdf={(result) => handleDownloadPdf('results', result)}
                onToast={showToast}
              />
            )}

            {activeSection === 'fees' && (
              <FeesSection
                db={scopedDb}
                user={currentUser}
                prefillStudentId={prefillFeeStudentId}
                onClearPrefill={() => setPrefillFeeStudentId('')}
                onSavePayment={(payment, isEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    fees: isEdit
                      ? prev.fees.map((f) => (f.id === payment.id ? payment : f))
                      : [...prev.fees, payment],
                  }));
                  showToast(isEdit ? 'Payment updated.' : 'Payment recorded.');
                }}
                onDeletePayment={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  setConfirmDelete({
                    title: 'Delete Payment',
                    message: `Delete fee payment ${id}?`,
                    onConfirm: () => {
                      updateDB((prev) => ({
                        ...prev,
                        fees: prev.fees.filter((f) => f.id !== id),
                      }));
                      setConfirmDelete(null);
                      showToast('Payment deleted.');
                    },
                  });
                }}
                onSaveExpense={(expense, isEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    expenses: isEdit
                      ? (prev.expenses || []).map((ex) => (ex.id === expense.id ? expense : ex))
                      : [expense, ...(prev.expenses || [])],
                  }));
                  showToast(isEdit ? 'Expense updated.' : 'Expense recorded.');
                }}
                onDeleteExpense={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  updateDB((prev) => ({
                    ...prev,
                    expenses: (prev.expenses || []).filter((ex) => ex.id !== id),
                  }));
                  showToast('Expense deleted.');
                }}
                onSaveFeeStructure={(cols, rows) => {
                  updateDB((prev) => {
                    const preservedOutsideScope =
                      currentUser.role === 'director' && activeEducationLevel !== 'all'
                        ? (prev.feeStructures || []).filter(
                            (fs) => !isClassInInstitutionLevel(fs.name, activeEducationLevel)
                          )
                        : [];
                    const mergedRows = [...rows, ...preservedOutsideScope];
                    const nextDb = { ...prev, feeStructureColumns: cols, feeStructures: mergedRows };
                    const syncedAdmissions = prev.autoSettings.sync
                      ? prev.admissions.map((a) => {
                          if (!a.auto) return a;
                          const t = calculateStructTotal(nextDb, a.className, false);
                          return t > 0 ? { ...a, totalFee: t } : a;
                        })
                      : prev.admissions;
                    return { ...nextDb, admissions: syncedAdmissions };
                  });
                  showToast('Fee Structure saved & synced.');
                }}
                onSaveFeeTypes={(types) => {
                  updateDB((prev) => ({ ...prev, feeTypes: types }));
                  showToast('Fee types updated.');
                }}
                onOpenFeeCards={(ids) => setFeeCardModalIds(ids)}
                onOpenStudent360={(sid) => setStudent360Id(sid)}
                onPrintReceipt={(payment) => triggerPrint({ kind: 'receipt', payment })}
                onPrintTable={handlePrintTable}
                onDownloadPdf={(payment) => handleDownloadPdf('fees', payment)}
                onOpenWhatsAppReceipt={(payment) => setWaModal({ mode: 'receipt', payment })}
                onToast={showToast}
              />
            )}

            {activeSection === 'staff' && (
              <StaffSection
                db={db}
                user={currentUser}
                onSaveStaff={(member, isEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    staff: isEdit
                      ? (prev.staff || []).map((m) => (m.id === member.id ? member : m))
                      : [...(prev.staff || []), member],
                  }));
                  showToast(isEdit ? 'Staff profile updated.' : 'Staff member added.');
                }}
                onDeleteStaff={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  const member = (db.staff || []).find((m) => m.id === id);
                  setConfirmDelete({
                    title: 'Delete Staff Member',
                    message: `Remove ${member?.name || id} and their attendance logs?`,
                    onConfirm: () => {
                      updateDB((prev) => ({
                        ...prev,
                        staff: (prev.staff || []).filter((m) => m.id !== id),
                        staffAttendance: (prev.staffAttendance || []).filter((a) => a.staffId !== id),
                      }));
                      setConfirmDelete(null);
                      showToast('Staff member removed.');
                    },
                  });
                }}
                onSaveStaffAttendanceBulk={(records) => {
                  updateDB((prev) => {
                    const targetDate = records[0]?.date;
                    const idSet = new Set(records.map((r) => r.staffId));
                    const kept = (prev.staffAttendance || []).filter(
                      (a) => !(a.date === targetDate && idSet.has(a.staffId))
                    );
                    return { ...prev, staffAttendance: [...kept, ...records] };
                  });
                  showToast('Staff attendance saved.');
                }}
                onPrintTable={handlePrintTable}
                onToast={showToast}
              />
            )}

            {activeSection === 'timetable' && (
              <TimetableSection
                db={scopedDb}
                user={currentUser}
                onSaveTimetableEntry={(entry, isEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    timetable: isEdit
                      ? (prev.timetable || []).map((t) => (t.id === entry.id ? entry : t))
                      : [...(prev.timetable || []), entry],
                  }));
                  showToast(isEdit ? 'Timetable slot updated.' : 'Timetable period added.');
                }}
                onDeleteTimetableEntry={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  updateDB((prev) => ({
                    ...prev,
                    timetable: (prev.timetable || []).filter((t) => t.id !== id),
                  }));
                  showToast('Timetable period removed.');
                }}
                onPrintTable={handlePrintTable}
                onToast={showToast}
              />
            )}

            {activeSection === 'notices' && (
              <NoticesSection
                db={db}
                user={currentUser}
                institutionScope={effectiveEduScope}
                onSaveNotice={(notice, isEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    notices: isEdit
                      ? (prev.notices || []).map((n) => (n.id === notice.id ? notice : n))
                      : [notice, ...(prev.notices || [])],
                  }));
                  showToast(isEdit ? 'Notice updated.' : 'Notice published.');
                }}
                onDeleteNotice={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  updateDB((prev) => ({
                    ...prev,
                    notices: (prev.notices || []).filter((n) => n.id !== id),
                  }));
                  showToast('Notice deleted.');
                }}
                onPrintTable={(t, h, r) => handlePrintTable(t, h, r, true)}
                onToast={showToast}
              />
            )}

            {activeSection === 'biometric' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <BiometricSection
                db={scopedDb}
                user={currentUser}
                onEnrollBiometric={(profile) => {
                  updateDB((prev) => ({
                    ...prev,
                    biometricProfiles: [
                      ...prev.biometricProfiles.filter(
                        (p) => !(p.entityType === profile.entityType && p.entityId === profile.entityId)
                      ),
                      profile,
                    ],
                    securityLogs: [
                      createSecurityEvent(
                        currentUser.name,
                        currentUser.role,
                        `Enrolled biometric template for ${profile.displayName} (${profile.method})`,
                        'success'
                      ),
                      ...(prev.securityLogs || []),
                    ].slice(0, 100),
                  }));
                  showToast(`Biometric enrolled for ${profile.displayName}.`);
                }}
                onRemoveBiometric={(profileId) => {
                  if (!canUser(currentUser, 'delete')) return;
                  updateDB((prev) => ({
                    ...prev,
                    biometricProfiles: prev.biometricProfiles.filter((p) => p.id !== profileId),
                  }));
                  showToast('Biometric enrollment removed.');
                }}
                onRecordBiometricPunch={(log, markStudentPresent) => {
                  updateDB((prev) => {
                    let nextAttendance = prev.attendance;
                    if (markStudentPresent) {
                      const existing = prev.attendance.find(
                        (a) => a.studentId === markStudentPresent.studentId && a.date === log.date
                      );
                      if (existing) {
                        nextAttendance = prev.attendance.map((a) =>
                          a.id === existing.id
                            ? { ...a, status: 'Present' as const }
                            : a
                        );
                      } else {
                        nextAttendance = [
                          ...prev.attendance,
                          {
                            id: uid('ATT'),
                            studentId: markStudentPresent.studentId,
                            date: log.date,
                            className: markStudentPresent.className,
                            status: 'Present' as const,
                          },
                        ];
                      }
                    }
                    return {
                      ...prev,
                      biometricLogs: [...prev.biometricLogs, log].slice(-200),
                      attendance: nextAttendance,
                    };
                  });
                  showToast(
                    markStudentPresent
                      ? `${log.displayName} verified & marked Present in Attendance.`
                      : `${log.displayName} ${log.action} recorded.`
                  );
                }}
                onToast={showToast}
              />
              </Suspense>
            )}

            {activeSection === 'payroll' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <SalaryCalculatorSection
                db={db}
                user={currentUser}
                onSaveSalaryRecord={(record, isEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    salaryRecords: isEdit
                      ? prev.salaryRecords.map((r) => (r.id === record.id ? record : r))
                      : [...prev.salaryRecords, record],
                  }));
                  showToast(isEdit ? 'Salary increment record updated.' : 'Salary increment saved.');
                }}
                onDeleteSalaryRecord={(id) => {
                  if (!canUser(currentUser, 'delete')) return;
                  updateDB((prev) => ({
                    ...prev,
                    salaryRecords: prev.salaryRecords.filter((r) => r.id !== id),
                  }));
                  showToast('Salary record deleted.');
                }}
                onToast={showToast}
              />
              </Suspense>
            )}

            {activeSection === 'campus3d' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <Campus3DSection user={currentUser} academyName={academyName} db={scopedDb} />
              </Suspense>
            )}

            {activeSection === 'campusMap' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <MapsSection db={scopedDb} user={currentUser} institutionScope={effectiveEduScope} />
              </Suspense>
            )}

            {activeSection === 'schoolAssistant' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <AssistantSection
                db={scopedDb}
                user={currentUser}
                institutionScope={effectiveEduScope}
                initialPrompt={assistantPrompt}
                onClearInitialPrompt={() => setAssistantPrompt('')}
                onOpenStudent360={(sid) => setStudent360Id(sid)}
                onPrintFeeCard={(sid) => setFeeCardModalIds([sid])}
                onOpenWhatsAppFee={(sid) => setWaModal({ mode: 'fee', studentId: sid })}
                onPrintAssistantReport={(payload) => triggerPrint(payload)}
              />
              </Suspense>
            )}

            {activeSection === 'academicsHub' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <AcademicsHubSection
                  db={scopedDb}
                  user={currentUser}
                  institutionScope={effectiveEduScope}
                  onUpdateDb={updateDB}
                  onPrintTable={handlePrintTable}
                  onPrintPayload={triggerPrint}
                  onToast={showToast}
                />
              </Suspense>
            )}

            {activeSection === 'paidSuite' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <PaidSuiteSection
                  db={scopedDb}
                  user={currentUser}
                  onUpdateDb={updateDB}
                  onOpenCustomizer={() => setSidebarCustomizerOpen(true)}
                  onToast={showToast}
                />
              </Suspense>
            )}

            {activeSection === 'userManagement' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <UsersSection
                db={scopedDb}
                currentUser={currentUser}
                directorVaultKey={directorVaultKey}
                onSaveUser={(account, isEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    users: isEdit
                      ? prev.users.map((u) => (u.id === account.id ? account : u))
                      : [...prev.users, account],
                    securityLogs: [
                      createSecurityEvent(
                        currentUser.name,
                        'director',
                        isEdit ? 'Updated user account & credentials' : 'Created user account & encrypted password',
                        'success',
                        account.username
                      ),
                      ...(prev.securityLogs || []),
                    ].slice(0, 100),
                  }));
                  showToast(isEdit ? 'User account updated.' : 'User account created.');
                }}
                onDeleteUser={(id) => {
                  const target = db.users.find((u) => u.id === id);
                  updateDB((prev) => ({
                    ...prev,
                    users: prev.users.filter((u) => u.id !== id),
                    securityLogs: [
                      createSecurityEvent(
                        currentUser.name,
                        'director',
                        'Deleted user account',
                        'warning',
                        target?.username || id
                      ),
                      ...(prev.securityLogs || []),
                    ].slice(0, 100),
                  }));
                  showToast('User removed.');
                }}
                onAutoCreateStudentLogins={() => {
                  const linked = new Set(db.users.filter((u) => u.role === 'student').map((u) => u.studentId));
                  const created: { username: string; password: string; name: string; className: string }[] = [];
                  const newUsers: UserAccount[] = [];

                  for (const s of scopedDb.students) {
                    if (linked.has(s.id)) continue;
                    const base = s.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'stu';
                    let uname = `${base}${s.rollNo || s.id.slice(-3)}`.toLowerCase();
                    let idx = 1;
                    while (
                      db.users.some((u) => u.username === uname) ||
                      newUsers.some((u) => u.username === uname)
                    ) {
                      uname = `${base}${idx++}`;
                    }
                    const assignedPw = generateStrongPassword(10);
                    newUsers.push(
                      createUserRecord({
                        username: uname,
                        password: assignedPw,
                        role: 'student',
                        name: s.name,
                        phone: s.phone,
                        studentId: s.id,
                        directorVaultKey,
                      })
                    );
                    created.push({ username: uname, password: assignedPw, name: s.name, className: s.className });
                  }

                  if (newUsers.length > 0) {
                    updateDB((prev) => ({
                      ...prev,
                      users: [...prev.users, ...newUsers],
                      securityLogs: [
                        createSecurityEvent(
                          currentUser.name,
                          'director',
                          `Auto-created ${newUsers.length} encrypted student login(s)`,
                          'success'
                        ),
                        ...(prev.securityLogs || []),
                      ].slice(0, 100),
                    }));
                    showToast(`Created ${newUsers.length} student login(s).`);
                  } else {
                    showToast('All students already have login accounts.');
                  }
                  return { created };
                }}
                onAutoCreateStaffLogins={() => {
                  const linked = new Set(db.users.map((u) => u.linkedStaffId).filter(Boolean));
                  const created: { username: string; password: string; name: string; role: string }[] = [];
                  const newUsers: UserAccount[] = [];
                  for (const st of db.staff || []) {
                    if (linked.has(st.id)) continue;
                    const uRole =
                      st.role === 'Teacher'
                        ? 'teacher'
                        : st.role === 'Class IV'
                        ? 'class4'
                        : st.role === 'Security Guard'
                        ? 'bodyguard'
                        : 'operator';
                    if (
                      db.users.some(
                        (u) => u.name.trim().toLowerCase() === st.name.trim().toLowerCase() && u.role === uRole
                      )
                    ) {
                      continue;
                    }
                    const base = st.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'staff';
                    let uname = base;
                    let idx = 1;
                    while (
                      db.users.some((u) => u.username === uname) ||
                      newUsers.some((u) => u.username === uname)
                    ) {
                      uname = `${base}${idx++}`;
                    }
                    const assignedPw = generateStrongPassword(10);
                    const rec = createUserRecord({
                      username: uname,
                      password: assignedPw,
                      role: uRole,
                      name: st.name,
                      phone: st.phone,
                      classes: st.role === 'Teacher' ? scopedDb.classes.slice(0, 2) : [],
                      periods: st.subjects || '',
                      designation: st.duty || st.role,
                      shift: st.shift,
                      directorVaultKey,
                    });
                    rec.linkedStaffId = st.id;
                    newUsers.push(rec);
                    created.push({ username: uname, password: assignedPw, name: st.name, role: st.role });
                  }
                  if (newUsers.length > 0) {
                    updateDB((prev) => ({
                      ...prev,
                      users: [...prev.users, ...newUsers],
                      securityLogs: [
                        createSecurityEvent(
                          currentUser.name,
                          'director',
                          `Auto-created ${newUsers.length} staff login(s)`,
                          'success'
                        ),
                        ...(prev.securityLogs || []),
                      ].slice(0, 100),
                    }));
                    showToast(`Created ${newUsers.length} staff login(s).`);
                  } else {
                    showToast('All staff members already have login accounts.');
                  }
                  return { created };
                }}
                onUpdateOpEditPermission={(opEdit) => {
                  updateDB((prev) => ({
                    ...prev,
                    securityConfig: { ...prev.securityConfig, opEdit },
                  }));
                  showToast(`Operator edit permission ${opEdit ? 'enabled' : 'restricted'}.`);
                }}
                lanUrls={lanUrls}
                isDesktopApp={isDesktopApp}
                onUpdateCampusAreaLock={(campusAreaLock) => {
                  updateDB((prev) => ({
                    ...prev,
                    securityConfig: { ...prev.securityConfig, campusAreaLock },
                    securityLogs: [
                      createSecurityEvent(
                        currentUser.name,
                        'director',
                        campusAreaLock.enabled
                          ? `Enabled Campus Area GPS Lock (${campusAreaLock.radiusMeters}m)`
                          : 'Disabled Campus Area GPS Lock',
                        'warning'
                      ),
                      ...(prev.securityLogs || []),
                    ].slice(0, 100),
                  }));
                  showToast(
                    campusAreaLock.enabled
                      ? `Campus Area Lock active (${campusAreaLock.radiusMeters}m radius).`
                      : 'Campus Area Lock disabled.'
                  );
                }}
                activeWorkspaceId={activeWorkspaceId}
                onSyncDirectorPhoneAndOtp={(phone, otpMeta) => {
                  updateDB((prev) => ({
                    ...prev,
                    users: prev.users.map((u) =>
                      u.role === 'director' ? { ...u, phone: phone ?? u.phone, updatedAt: new Date().toISOString() } : u
                    ),
                    securityConfig: {
                      ...prev.securityConfig,
                      ...(otpMeta ? { otpMeta } : {}),
                    },
                  }));
                }}
                onUpdateDirectorDesktopOnly={(directorDesktopOnly) => {
                  updateDB((prev) => ({
                    ...prev,
                    securityConfig: { ...prev.securityConfig, directorDesktopOnly },
                    securityLogs: [
                      createSecurityEvent(
                        currentUser.name,
                        'director',
                        directorDesktopOnly
                          ? 'Restricted Director login to Host PC / Desktop App only'
                          : 'Enabled Director login on all web & mobile browsers',
                        'warning'
                      ),
                      ...(prev.securityLogs || []),
                    ].slice(0, 100),
                  }));
                  showToast(
                    directorDesktopOnly
                      ? 'Director login restricted to Host PC / Desktop App.'
                      : 'Director login allowed on all web & mobile browsers.'
                  );
                }}
                onGenerateRecoveryKey={() => {
                  const key = generateDirectorRecoveryKey();
                  updateDB((prev) => ({
                    ...prev,
                    securityConfig: attachRecoveryKeyToConfig(prev.securityConfig, key),
                    securityLogs: [
                      createSecurityEvent(
                        currentUser.name,
                        'director',
                        'Generated new Director Offline Recovery Key',
                        'warning'
                      ),
                      ...(prev.securityLogs || []),
                    ].slice(0, 100),
                  }));
                  showToast('New Director Recovery Key generated.');
                  return key;
                }}
                onRotateDirectorPassword={(currentPw, newPw) => {
                  if (!verifyUserCredentials(currentUser, currentPw)) {
                    return 'Current master password is incorrect.';
                  }
                  if (evaluatePasswordStrength(newPw).score < 2) {
                    return 'New password must be at least 8 characters with mixed letters and numbers.';
                  }
                  const rotated = rotateDirectorPassword(db, currentUser.id, directorVaultKey, newPw);
                  updateDB(() => rotated.db);
                  setDirectorVaultKey(rotated.newVaultKey);
                  sessionStorage.setItem(VAULT_SESS_KEY, rotated.newVaultKey);
                  showToast('Master password updated & Vault re-encrypted.');
                  return null;
                }}
                onRemoveDirectorWorkspace={(pw) =>
                  handleRemoveDirectorWorkspace(activeWorkspaceIdRef.current, pw)
                }
                onGenerateAllConnectionPasswords={() => {
                  updateDB((prev) => ({
                    ...prev,
                    securityConfig: generateAllRoleConnectionPasswords(
                      prev.securityConfig,
                      directorVaultKey
                    ),
                    securityLogs: [
                      createSecurityEvent(
                        currentUser.name,
                        'director',
                        'Generated shared Offline Connection Passwords for all roles',
                        'success'
                      ),
                      ...(prev.securityLogs || []),
                    ].slice(0, 100),
                  }));
                  showToast('Generated Offline Connection Passwords for Teachers, Students, Operators & Staff.');
                }}
                onSetRoleConnectionPassword={(targetRole, passcode) => {
                  updateDB((prev) => ({
                    ...prev,
                    securityConfig: setRoleConnectionPassword(
                      prev.securityConfig,
                      targetRole,
                      passcode,
                      directorVaultKey
                    ),
                    securityLogs: [
                      createSecurityEvent(
                        currentUser.name,
                        'director',
                        passcode.trim()
                          ? `Updated ${ROLE_LABELS[targetRole]} Offline Connection Password`
                          : `Cleared ${ROLE_LABELS[targetRole]} Offline Connection Password`,
                        'success'
                      ),
                      ...(prev.securityLogs || []),
                    ].slice(0, 100),
                  }));
                  showToast(
                    passcode.trim()
                      ? `${ROLE_LABELS[targetRole]} Connection Password updated.`
                      : `${ROLE_LABELS[targetRole]} Connection Password cleared.`
                  );
                }}
                onToggleRequireConnectionPassword={(required) => {
                  updateDB((prev) => ({
                    ...prev,
                    securityConfig: {
                      ...prev.securityConfig,
                      requireConnectionPassword: required,
                    },
                  }));
                  showToast(
                    required
                      ? 'Offline Connection Password is now required for non-Director logins.'
                      : 'Offline Connection Password requirement turned off.'
                  );
                }}
                onUpdateSecuritySettings={(autoLockMinutes, newAcademyName) => {
                  updateDB((prev) => {
                    const nextName = newAcademyName.trim() || prev.securityConfig.academyName || 'SmartCampus';
                    const desc = getInstitutionDescriptor(nextName, prev.securityConfig.institutionLevel);
                    const curPrincipal = prev.dmcConfig?.principalTitle || '';
                    const shouldSyncPrincipal = !curPrincipal || /^Principal \/ .+ Director$/i.test(curPrincipal);
                    return {
                      ...prev,
                      securityConfig: {
                        ...prev.securityConfig,
                        autoLockMinutes,
                        academyName: nextName,
                      },
                      dmcConfig: prev.dmcConfig
                        ? {
                            ...prev.dmcConfig,
                            principalTitle: shouldSyncPrincipal ? `Principal / ${desc} Director` : curPrincipal,
                          }
                        : prev.dmcConfig,
                      securityLogs: [
                        createSecurityEvent(
                          currentUser.name,
                          'director',
                          `Updated security & institution branding (${nextName}, Auto-Lock: ${autoLockMinutes || 'Off'}m)`,
                          'success'
                        ),
                        ...(prev.securityLogs || []),
                      ].slice(0, 100),
                    };
                  });
                  showToast('Institution branding & security preferences saved.');
                }}
                onLogSecurityReveal={(targetUsername) => {
                  updateDB((prev) => ({
                    ...prev,
                    securityLogs: [
                      createSecurityEvent(
                        currentUser.name,
                        'director',
                        'Revealed password from Director Vault',
                        'success',
                        targetUsername
                      ),
                      ...(prev.securityLogs || []),
                    ].slice(0, 100),
                  }));
                }}
                onPrintCredentials={(rows) => triggerPrint({ kind: 'credentials', rows })}
                onToast={showToast}
                cloudSchoolId={isCloudSession ? fb.cloudSchoolId : ''}
                cloudActorUid={fb.firebaseUser?.uid || ''}
                cloudUserEmail={fb.firebaseUser?.email || ''}
                onEnrollBiometric={handleEnrollBiometricProfile}
              />
              </Suspense>
            )}

            {activeSection === 'dataSettings' && (
              <Suspense fallback={ModuleLoadingFallback}>
                <DataSettingsSection
                db={db}
                cloudSchoolId={isCloudSession ? fb.cloudSchoolId : ''}
                cloudQuotaSnapshot={fb.quotaSnapshot}
                onMigrateLocalToCloud={
                  isCloudSession && fb.firebaseUser && fb.cloudSchoolId
                    ? async (onProgress) => {
                        const rawLocal = localStorage.getItem(STORE_KEY);
                        const localParsed = rawLocal
                          ? normalizeAcademyDB(JSON.parse(rawLocal) as Partial<AcademyDB>)
                          : db;
                        const report = await migrateLocalWorkspaceToCloud({
                          schoolId: fb.cloudSchoolId,
                          actorUid: fb.firebaseUser!.uid,
                          ownerUid: fb.cloudSchool?.ownerUid || fb.firebaseUser!.uid,
                          localDb: localParsed,
                          onProgress,
                        });
                        fb.refreshQuota();
                        return report;
                      }
                    : undefined
                }
                onClearLocalBrowserCache={() => {
                  localStorage.removeItem(STORE_KEY);
                  localStorage.removeItem(WORKSPACES_KEY);
                  localStorage.removeItem(ACTIVE_WS_KEY);
                }}
                onBackupJSON={handleBackupJSON}
                onBackupFullXlsx={handleBackupFullXlsx}
                onExportXlsx={handleExportXlsx}
                onExportExcelXml={handleExportExcelXml}
                onExportAllCSV={() => {
                  const csv = buildCSV(
                    ['ID', 'Name', 'Guardian', 'Class', 'Phone', 'Status'],
                    db.students.map((s) => [s.id, s.name, s.guardian, s.className, s.phone, s.status])
                  );
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  triggerBlobDownload(blob, `bfa-all-students-${todayISO()}.csv`);
                }}
                onTriggerRestore={() => restoreInputRef.current?.click()}
                onDownloadRecordPdf={(table, recordId) => {
                  const list =
                    table === 'students'
                      ? db.students
                      : table === 'admissions'
                      ? db.admissions
                      : table === 'fees'
                      ? db.fees
                      : table === 'results'
                      ? db.results
                      : db.exams;
                  const rec = (list as { id: string }[]).find((x) => x.id === recordId);
                  if (!rec) {
                    showToast('Record not found.', 'error');
                    return;
                  }
                  handleDownloadPdf(table, rec);
                }}
                onUpdateAutoSettings={(next) => {
                  updateDB((prev) => ({ ...prev, autoSettings: next }));
                  showToast('Automation settings updated.');
                }}
                onCreateMissingAdmissions={() => {
                  let added = 0;
                  updateDB((prev) => {
                    const existingIds = new Set(prev.admissions.map((a) => a.studentId));
                    const missing: Admission[] = [];
                    for (const s of prev.students) {
                      if (!existingIds.has(s.id) && s.className) {
                        missing.push({
                          id: uid('ADM'),
                          studentId: s.id,
                          date: s.date || todayISO(),
                          className: s.className,
                          year: academicYear(),
                          fee: 0,
                          totalFee: calculateStructTotal(prev, s.className, false),
                          status: 'Enrolled',
                          auto: true,
                        });
                      }
                    }
                    added = missing.length;
                    return { ...prev, admissions: [...prev.admissions, ...missing] };
                  });
                  showToast(added > 0 ? `Created ${added} missing admission(s).` : 'All students already have admissions.');
                }}
                onCreateRestorePoint={() => {
                  updateDB((prev) => ({
                    ...prev,
                    restorePoints: [
                      {
                        id: uid('RP'),
                        label: `Manual Snapshot (${prev.students.length} students)`,
                        createdAt: Date.now(),
                        snapshot: JSON.stringify({ ...prev, restorePoints: [] }),
                      },
                      ...prev.restorePoints,
                    ].slice(0, 10),
                  }));
                  showToast('Restore point created.');
                }}
                onRestorePoint={(id) => {
                  const rp = db.restorePoints.find((r) => r.id === id);
                  if (!rp) return;
                  try {
                    const parsed = JSON.parse(rp.snapshot) as AcademyDB;
                    updateDB((prev) => ({ ...parsed, restorePoints: prev.restorePoints }));
                    showToast('Restored from snapshot.');
                  } catch {
                    showToast('Failed to restore snapshot.', 'error');
                  }
                }}
                onDeleteRestorePoint={(id) => {
                  updateDB((prev) => ({
                    ...prev,
                    restorePoints: prev.restorePoints.filter((r) => r.id !== id),
                  }));
                  showToast('Restore point deleted.');
                }}
                onScheduleRestore={(snapId, delayHours) => {
                  const targetAt = Date.now() + Math.max(0, delayHours) * 3600_000;
                  updateDB((prev) => ({
                    ...prev,
                    autoSettings: { ...prev.autoSettings, schedSnapId: snapId, schedRestoreAt: targetAt },
                  }));
                  showToast(
                    delayHours === 0
                      ? 'Scheduled restore marked ready to apply.'
                      : `Scheduled restore set for ${delayHours}h from now.`
                  );
                }}
                onApplyScheduledRestoreNow={() => {
                  const rp = db.restorePoints.find((r) => r.id === db.autoSettings.schedSnapId);
                  if (!rp) {
                    showToast('Scheduled restore snapshot no longer exists.', 'error');
                    return;
                  }
                  try {
                    const parsed = JSON.parse(rp.snapshot) as AcademyDB;
                    updateDB((prev) => ({
                      ...parsed,
                      restorePoints: prev.restorePoints,
                      autoSettings: { ...prev.autoSettings, schedSnapId: undefined, schedRestoreAt: undefined },
                    }));
                    showToast('Scheduled restore applied.');
                  } catch {
                    showToast('Failed to apply scheduled restore.', 'error');
                  }
                }}
                onCancelScheduledRestore={() => {
                  updateDB((prev) => ({
                    ...prev,
                    autoSettings: { ...prev.autoSettings, schedSnapId: undefined, schedRestoreAt: undefined },
                  }));
                  showToast('Scheduled restore cancelled.');
                }}
                folderName={backupFolderHandle?.name || null}
                folderSyncing={folderSyncing}
                liveExcelPath={liveExcelPath}
                onChooseBackupFolder={async () => {
                  try {
                    const dir = await pickBackupFolder();
                    setBackupFolderHandle(dir);
                    showToast(`Backup folder "${dir.name}" connected.`);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Folder selection cancelled.', 'error');
                  }
                }}
                onSyncFolderNow={async () => {
                  if (!backupFolderHandle) return;
                  setFolderSyncing(true);
                  try {
                    if (db.securityConfig?.directorVaultMeta?.enabled) {
                      const q = activeWorkspaceId ? `&workspaceId=${encodeURIComponent(activeWorkspaceId)}` : '';
                      const [xResp, hResp] = await Promise.all([
                        fetch(`/api/director-vault/download?file=xlsx${q}`),
                        fetch(`/api/director-vault/download?file=html${q}`),
                      ]);
                      if (!xResp.ok) {
                        throw new Error('Encrypted Vault workbook not ready on server yet.');
                      }
                      const xBytes = new Uint8Array(await xResp.arrayBuffer());
                      const hHtml = hResp.ok ? await hResp.text() : undefined;
                      await syncEncryptedDirectoryHandle(backupFolderHandle, xBytes, hHtml);
                      updateDB((prev) => ({
                        ...prev,
                        autoSettings: { ...prev.autoSettings, lastBackupAt: Date.now(), lastExcelSyncAt: Date.now() },
                      }));
                      showToast(`Synced encrypted vault files to "${backupFolderHandle.name}".`);
                    } else {
                      await syncToBackupFolder(backupFolderHandle, db);
                      updateDB((prev) => ({
                        ...prev,
                        autoSettings: { ...prev.autoSettings, lastBackupAt: Date.now(), lastExcelSyncAt: Date.now() },
                      }));
                      showToast(`Synced backups to "${backupFolderHandle.name}".`);
                    }
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Folder sync failed.', 'error');
                  } finally {
                    setFolderSyncing(false);
                  }
                }}
                onDisconnectBackupFolder={async () => {
                  await clearStoredFolderHandle();
                  setBackupFolderHandle(null);
                  showToast('Backup folder disconnected.');
                }}
                onSyncLiveExcelNow={() => {
                  void handleSyncAndExportLiveExcel(false);
                }}
                onDownloadLiveExcel={() => {
                  void handleSyncAndExportLiveExcel(true);
                }}
                onOpenDesktopExcelFolder={
                  window.bfaDesktop?.openExcelFolder
                    ? () => {
                        void window.bfaDesktop?.openExcelFolder();
                      }
                    : undefined
                }
                canManageBranding={currentUser.role === 'director' || currentUser.role === 'admin'}
                onUpdateInstitutionBranding={(newName, newLevel) => {
                  const cleanName = newName.trim();
                  if (!cleanName) return;
                  const registeredBefore = latestDbRef.current.securityConfig?.institutionLevel || 'all';
                  const resolvedLevel = resolveEffectiveInstitutionLevel(
                    registeredBefore,
                    newLevel,
                    registeredBefore
                  );
                  updateDB((prev) => {
                    const effectiveLevel = resolveEffectiveInstitutionLevel(
                      prev.securityConfig.institutionLevel,
                      newLevel,
                      prev.securityConfig.institutionLevel
                    );
                    const desc = getInstitutionDescriptor(cleanName, effectiveLevel);
                    const curPrincipal = prev.dmcConfig?.principalTitle || '';
                    const shouldSyncPrincipal = !curPrincipal || /^Principal \/ .+ Director$/i.test(curPrincipal);
                    return {
                      ...prev,
                      securityConfig: {
                        ...prev.securityConfig,
                        academyName: cleanName,
                        institutionLevel: effectiveLevel,
                      },
                      dmcConfig: prev.dmcConfig
                        ? {
                            ...prev.dmcConfig,
                            principalTitle: shouldSyncPrincipal ? `Principal / ${desc} Director` : curPrincipal,
                          }
                        : prev.dmcConfig,
                      securityLogs: [
                        createSecurityEvent(
                          currentUser.name,
                          'director',
                          `Renamed institution to "${cleanName}" (${INSTITUTION_LEVEL_META[effectiveLevel].shortLabel})`,
                          'success'
                        ),
                        ...(prev.securityLogs || []),
                      ].slice(0, 100),
                    };
                  });
                  setActiveEducationLevel((prevView) => {
                    const nextView = resolveEffectiveInstitutionLevel(resolvedLevel, prevView, resolvedLevel);
                    saveEduLevelForWs(activeWorkspaceIdRef.current || 'default', nextView);
                    sessionStorage.setItem(EDU_LEVEL_SESS_KEY, nextView);
                    return nextView;
                  });
                  showToast(`Institution renamed to "${cleanName}" across app & website.`);
                }}
                onClearTable={(tbl) => {
                  setConfirmDelete({
                    title: `Clear ${tbl}`,
                    message: `A restore point will be saved first, then all ${tbl} records will be cleared.`,
                    onConfirm: () => {
                      updateDB((prev) => ({
                        ...prev,
                        restorePoints: [
                          {
                            id: uid('RP'),
                            label: `Before clearing ${tbl}`,
                            createdAt: Date.now(),
                            snapshot: JSON.stringify({ ...prev, restorePoints: [] }),
                          },
                          ...prev.restorePoints,
                        ].slice(0, 10),
                        [tbl]: [],
                      }));
                      setConfirmDelete(null);
                      showToast(`Cleared ${tbl}.`);
                    },
                  });
                }}
                onEraseAll={() => {
                  const freshEmpty = createSeedDB(new Date(), { directorRegistered: false, emptyRecords: true });
                  const currentWs = activeWorkspaceIdRef.current;
                  const nextWorkspaces = { ...workspacesRef.current };
                  if (currentWs) {
                    delete nextWorkspaces[currentWs];
                  }
                  const remainingIds = Object.keys(nextWorkspaces);
                  const nextActiveId = remainingIds[0] || '';
                  const nextActiveDb = nextActiveId ? nextWorkspaces[nextActiveId] : freshEmpty;

                  workspacesRef.current = nextWorkspaces;
                  activeWorkspaceIdRef.current = nextActiveId;
                  latestDbRef.current = nextActiveDb;
                  setWorkspaces(nextWorkspaces);
                  setActiveWorkspaceId(nextActiveId);
                  setDb(nextActiveDb);

                  persistWorkspacesToLocalStorage(nextWorkspaces, nextActiveId, nextActiveDb);
                  localDirtyRef.current = true;
                  void pushDatabaseToServer(nextActiveDb, nextWorkspaces, nextActiveId, true);
                  handleLogout();
                  showToast('Workspace erased cleanly. You can sign in to another workspace or create a new Director account.');
                }}
                activeWorkspaceId={activeWorkspaceId}
                onDirectorVaultConfigured={(meta) => {
                  updateDB((prev) => ({
                    ...prev,
                    securityConfig: {
                      ...prev.securityConfig,
                      directorVaultMeta: meta,
                    },
                  }));
                }}
                onToast={showToast}
              />
              </Suspense>
            )}

            {activeSection === 'programmer' && programmerToken && (
              <Suspense fallback={ModuleLoadingFallback}>
                <ProgrammerSection
                  programmerToken={programmerToken}
                  deviceId={deviceId}
                  status={programmerStatus}
                  onStatusChange={(next) => setProgrammerStatus(next)}
                  onWorkspaceCreated={(payload) => {
                    workspacesRef.current = payload.workspaces;
                    setWorkspaces(payload.workspaces);
                    localStorage.setItem(WORKSPACES_KEY, JSON.stringify(payload.workspaces));
                    showToast('New Director workspace created by Programmer.');
                    void refreshGovernanceAndUpdates(payload.workspaceId);
                  }}
                  onWorkspaceMutated={(payload) => {
                    const activeWs = activeWorkspaceIdRef.current;
                    let resolvedNextDb = latestDbRef.current;
                    if (payload.workspaces) {
                      workspacesRef.current = payload.workspaces;
                      setWorkspaces(payload.workspaces);
                      if (activeWs && payload.workspaces[activeWs]) {
                        resolvedNextDb = payload.workspaces[activeWs];
                        latestDbRef.current = resolvedNextDb;
                        setDb(resolvedNextDb);
                      }
                      persistWorkspacesToLocalStorage(payload.workspaces, activeWs, resolvedNextDb);
                    } else if (payload.db) {
                      resolvedNextDb = payload.db;
                      latestDbRef.current = resolvedNextDb;
                      setDb(resolvedNextDb);
                      persistWorkspacesToLocalStorage(workspacesRef.current, activeWs, resolvedNextDb);
                    }
                    const syncedLevel = resolveEffectiveInstitutionLevel(
                      resolvedNextDb.securityConfig?.institutionLevel,
                      null,
                      loadSavedEduLevelForWs(activeWs || 'default')
                    );
                    setActiveEducationLevel(syncedLevel);
                    saveEduLevelForWs(activeWs || 'default', syncedLevel);
                    sessionStorage.setItem(EDU_LEVEL_SESS_KEY, syncedLevel);
                    void refreshGovernanceAndUpdates(activeWs || 'default');
                  }}
                  onSwitchWorkspace={(wsId) => {
                    handleSelectWorkspace(wsId);
                    setActiveSection('dashboard');
                  }}
                  onSignOutProgrammer={() => {
                    setProgrammerToken(null);
                    setActiveSection(pickFallbackSection(currentUser, hiddenSections, db.editionConfig));
                    showToast('Signed out of Programmer Console.');
                  }}
                  onTokenRefreshed={(nextToken) => setProgrammerToken(nextToken)}
                />
              </Suspense>
            )}
          </main>

          <Footer
            user={currentUser}
            autoHideBars={autoHideBars}
            hoverVisible={hoverFooterOpen}
            footerHidden={footerCollapsed}
            sidebarOffset={!autoHideBars && !sidebarCollapsed}
            onToggleAutoHideBars={handleToggleAutoHideBars}
            onToggleFooterHidden={handleToggleFooterHidden}
            onMouseEnter={() => {
              if (autoHideBars || footerCollapsed) setHoverFooterOpen(true);
            }}
            onMouseLeave={() => {
              if (autoHideBars || footerCollapsed) setHoverFooterOpen(false);
            }}
          />
        </div>

        {/* Floating Quick-Action FAB */}
        <div
          className={`fixed ${
            !autoHideBars && !footerCollapsed ? 'bottom-16' : 'bottom-5'
          } right-5 z-30 flex flex-col items-end gap-2 print:hidden transition-[bottom] duration-150`}
        >
          {fabOpen && (
            <div className="flex flex-col gap-1.5 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl">
              {isSectionVisible(currentUser, 'students', hiddenSections, db.editionConfig) && (
                <button
                  type="button"
                  onClick={() => {
                    setFabOpen(false);
                    navigate('students');
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 whitespace-nowrap"
                >
                  <Users className="h-3.5 w-3.5" /> Students
                </button>
              )}
              {isSectionVisible(currentUser, 'attendance', hiddenSections, db.editionConfig) && (
                <button
                  type="button"
                  onClick={() => {
                    setFabOpen(false);
                    navigate('attendance');
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 whitespace-nowrap"
                >
                  <CheckSquare className="h-3.5 w-3.5" /> Mark Attendance
                </button>
              )}
              {isSectionVisible(currentUser, 'fees', hiddenSections, db.editionConfig) && (
                <button
                  type="button"
                  onClick={() => {
                    setFabOpen(false);
                    navigate('fees');
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 whitespace-nowrap"
                >
                  <CreditCard className="h-3.5 w-3.5" /> Record Fee
                </button>
              )}
              {isSectionVisible(currentUser, 'timetable', hiddenSections, db.editionConfig) && (
                <button
                  type="button"
                  onClick={() => {
                    setFabOpen(false);
                    navigate('timetable');
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 whitespace-nowrap"
                >
                  <CalendarDays className="h-3.5 w-3.5" /> Timetable
                </button>
              )}
              {isSectionVisible(currentUser, 'notices', hiddenSections, db.editionConfig) && (
                <button
                  type="button"
                  onClick={() => {
                    setFabOpen(false);
                    navigate('notices');
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 whitespace-nowrap"
                >
                  <Megaphone className="h-3.5 w-3.5" /> Notice Board
                </button>
              )}
              {canUser(currentUser, 'whatsapp') && (
                <button
                  type="button"
                  onClick={() => {
                    setFabOpen(false);
                    setWaModal({ mode: 'fee' });
                  }}
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 whitespace-nowrap"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp Center
                </button>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={() => setFabOpen((v) => !v)}
            aria-label={fabOpen ? 'Close quick actions menu' : 'Open quick actions menu'}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-600 text-white shadow-xl hover:bg-blue-700 transition-transform"
          >
            {fabOpen ? <X className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
          </button>
        </div>

        {/* Modals & Popovers */}
        {student360Id && (
          <Student360Modal
            db={scopedDb}
            user={currentUser}
            studentId={student360Id}
            onClose={() => setStudent360Id(null)}
            onPrintFeeCard={(sid) => setFeeCardModalIds([sid])}
            onPrintProfile={(student) => triggerPrint({ kind: 'studentProfile', student })}
            onJumpToFees={(sid) => {
              setPrefillFeeStudentId(sid);
              navigate('fees');
            }}
            onJumpToAttendance={() => navigate('attendance')}
            onJumpToResults={(sid) => {
              setPrefillResultStudentId(sid);
              navigate('results');
            }}
            onOpenWhatsAppFee={(student) => setWaModal({ mode: 'fee', studentId: student.id })}
          />
        )}

        {feeCardModalIds !== undefined && (
          <FeeCardsModal
            db={scopedDb}
            targetIds={feeCardModalIds}
            canCustomize={
              currentUser.role === 'director' ||
              currentUser.role === 'admin' ||
              currentUser.role === 'operator' ||
              currentUser.role === 'accountant'
            }
            onUpdateFeeCardConfig={(config) => {
              updateDB((prev) => ({
                ...prev,
                feeCardConfig: config,
                activeFeeCardTemplateId: undefined,
              }));
              showToast('Fee Card style updated.');
            }}
            onSaveFeeCardTemplate={handleSaveDocTemplate}
            onSelectFeeCardTemplate={(id) => handleSelectDocTemplate('feeCard', id)}
            onDeleteFeeCardTemplate={(id) => handleDeleteDocTemplate('feeCard', id)}
            onClose={() => setFeeCardModalIds(undefined)}
            onPrintCards={(students, layout, options?: FeeCardDisplayOptions) => {
              setFeeCardModalIds(undefined);
              triggerPrint({ kind: 'feeCards', students, layout, options });
            }}
          />
        )}

        {dmcModalResult && (
          <Suspense fallback={null}>
            <SwatDmcModal
              db={scopedDb}
              result={dmcModalResult}
              institutionScope={effectiveEduScope}
              canCustomize={
                currentUser.role === 'director' ||
                currentUser.role === 'admin' ||
                currentUser.role === 'operator' ||
                currentUser.role === 'teacher'
              }
              onUpdateDmcConfig={(config) => {
                updateDB((prev) => ({
                  ...prev,
                  dmcConfig: config,
                  activeDmcTemplateId: undefined,
                }));
                showToast('DMC / Transcript template style updated.');
              }}
              onSaveTemplate={handleSaveDocTemplate}
              onSelectTemplate={(id) => handleSelectDocTemplate('dmc', id)}
              onDeleteTemplate={(id) => handleDeleteDocTemplate('dmc', id)}
              onPrintDmc={(result) => {
                setDmcModalResult(null);
                triggerPrint({ kind: 'swatDmc', result, institutionScope: effectiveEduScope });
              }}
              onClose={() => setDmcModalResult(null)}
            />
          </Suspense>
        )}

        {waModal && (
          <WhatsAppModal
            db={scopedDb}
            initialMode={waModal.mode}
            focusStudentId={waModal.studentId}
            focusPayment={waModal.payment}
            focusDate={waModal.date}
            onUpdateStudentPhone={(sid, phone) => {
              updateDB((prev) => ({
                ...prev,
                students: prev.students.map((s) => (s.id === sid ? { ...s, phone } : s)),
              }));
              showToast('Student phone updated.');
            }}
            onClose={() => setWaModal(null)}
            onToast={(m) => showToast(m)}
          />
        )}

        {paletteOpen && (
          <CommandPaletteModal
            db={scopedDb}
            user={currentUser}
            onNavigate={navigate}
            onOpenStudent360={(sid) => setStudent360Id(sid)}
            onOpenWhatsApp={() => setWaModal({ mode: 'fee' })}
            onOpenFeeCards={() => setFeeCardModalIds(null)}
            onOpenAssistantPrompt={(prompt) => {
              setAssistantPrompt(prompt);
              navigate('schoolAssistant');
            }}
            onClose={() => setPaletteOpen(false)}
          />
        )}

        {bellOpen && (
          <AlertsPanel
            db={scopedDb}
            user={currentUser}
            onNavigate={navigate}
            onClose={() => setBellOpen(false)}
          />
        )}

        {pendingUniversalRestore && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="Universal Backup Restore Options"
          >
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Restore from {pendingUniversalRestore.filename}</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Detected tables: <strong>{pendingUniversalRestore.result.foundKeys.join(', ')}</strong>. Choose how to apply imported records:
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingUniversalRestore(null)}
                  aria-label="Cancel restore"
                  className="rounded-lg bg-slate-100 p-1.5 text-slate-600 hover:bg-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const pending = pendingUniversalRestore;
                    setPendingUniversalRestore(null);
                    applyParsedBackup(pending.result, 'merge');
                  }}
                  className="rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 text-left"
                >
                  Merge Missing Records — Keeps existing rows and appends only new IDs
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const pending = pendingUniversalRestore;
                    setPendingUniversalRestore(null);
                    applyParsedBackup(pending.result, 'replace');
                  }}
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-800 hover:bg-red-100 text-left"
                >
                  Replace Matching Tables — Saves a restore point first, then replaces imported data
                </button>
                <button
                  type="button"
                  onClick={() => setPendingUniversalRestore(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {encryptedRestoreModal}

        {updateModalOpen && (
          <Suspense fallback={null}>
            <UpdateCenterModal
              open={updateModalOpen}
              workspaceId={activeWorkspaceId || 'default'}
              updates={softwareUpdates}
              acceptedHistory={acceptedUpdateHistory}
              updatesAllowed={updatesAllowedForWorkspace}
              initialExpandedId={updateModalInitialId}
              onClose={() => {
                setUpdateModalOpen(false);
                setUpdateModalInitialId(null);
              }}
              onAccepted={(res) => {
                setAcceptedUpdateHistory(res.acceptedHistory);
                updateDB((prev) => ({
                  ...prev,
                  acceptedUpdateIds: res.acceptedIds,
                  acceptedUpdateHistory: res.acceptedHistory,
                }));
                showToast(
                  res.acceptedBy === 'director-password'
                    ? 'Updates verified with your Director Password and installed successfully.'
                    : res.acceptedBy === 'updates-allowed'
                    ? 'Updates applied under your Approved Updates permission.'
                    : `Applied ${res.acceptedHistory.length} accepted software update(s).`
                );
              }}
            />
          </Suspense>
        )}

        {remoteProgrammerModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="Unlock Programmer Console"
          >
            <div className="w-full max-w-md rounded-2xl border border-indigo-200 bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                    <Shield className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Programmer Master Unlock</h2>
                    <p className="text-[11px] text-slate-500">
                      {programmerStatus?.isAuthorizedDevice
                        ? programmerStatus.allowAnyDevicePasswordLogin
                          ? 'Email Verified — enter your Programmer credentials on any device.'
                          : 'Authorized Owner Device — enter Programmer credentials.'
                        : `Verify Google (${PROGRAMMER_OWNER_EMAIL}) + Master Password once to enable any-device login.`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRemoteProgrammerModalOpen(false)}
                  aria-label="Close Programmer unlock dialog"
                  className="rounded-lg bg-slate-100 p-1.5 text-slate-600 hover:bg-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {remoteProgErr && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
                >
                  {remoteProgErr}
                </div>
              )}

              {!programmerStatus?.isAuthorizedDevice && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-indigo-950">Step 1: Verified Google Account</span>
                    {fb.firebaseUser &&
                    fb.emailVerified &&
                    (fb.firebaseUser.email || '').trim().toLowerCase() === PROGRAMMER_OWNER_EMAIL ? (
                      <span className="font-bold text-emerald-700">Verified: {fb.firebaseUser.email}</span>
                    ) : (
                      <span className="font-semibold text-amber-700">Required</span>
                    )}
                  </div>
                  <p className="text-[11px] text-indigo-900">
                    Verify Google account <strong>{PROGRAMMER_OWNER_EMAIL}</strong> and your Programmer Master Password once. Afterward, you can enter as Programmer using your password on any device.
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      setRemoteProgErr('');
                      try {
                        await fb.signInWithGoogle();
                      } catch (err) {
                        setRemoteProgErr(err instanceof Error ? err.message : 'Google Sign-In failed.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-bold text-indigo-900 hover:bg-indigo-100"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    {fb.firebaseUser?.email
                      ? `Signed in: ${fb.firebaseUser.email} (Switch Google)`
                      : `Verify Google (${PROGRAMMER_OWNER_EMAIL})`}
                  </button>
                </div>
              )}

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setRemoteProgErr('');
                  setRemoteProgBusy(true);
                  try {
                    if (programmerStatus?.isAuthorizedDevice) {
                      const res = await programmerApiFetch<{
                        ok?: boolean;
                        error?: string;
                        token?: string;
                        status?: ProgrammerStatusPublic;
                      }>('/api/programmer/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          username: remoteProgUser,
                          password: remoteProgPw,
                          deviceId,
                        }),
                      });
                      if (!res.ok || !res.data.ok || !res.data.token || !res.data.status) {
                        setRemoteProgErr(res.data.error || 'Incorrect Programmer credentials.');
                        return;
                      }
                      setProgrammerToken(res.data.token);
                      setProgrammerStatus(res.data.status);
                      setRemoteProgrammerModalOpen(false);
                      setActiveSection('programmer');
                      showToast('Programmer Console unlocked.');
                    } else {
                      const email = (fb.firebaseUser?.email || '').trim().toLowerCase();
                      const emailOk = email === PROGRAMMER_OWNER_EMAIL && Boolean(fb.emailVerified);
                      if (!emailOk) {
                        setRemoteProgErr(
                          `First sign in with verified Google account ${PROGRAMMER_OWNER_EMAIL} above.`
                        );
                        return;
                      }
                      const idToken = fb.firebaseUser ? await fb.firebaseUser.getIdToken() : '';
                      const res = await programmerApiFetch<{
                        ok?: boolean;
                        error?: string;
                        token?: string;
                        status?: ProgrammerStatusPublic;
                      }>('/api/programmer/unlock-with-email', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          email,
                          emailVerified: fb.emailVerified,
                          idToken,
                          password: remoteProgPw,
                          deviceId,
                          authorizeDevice: remoteProgAuthorizeDevice,
                        }),
                      });
                      if (!res.ok || !res.data.ok || !res.data.token || !res.data.status) {
                        setRemoteProgErr(res.data.error || 'Dual verification failed.');
                        return;
                      }
                      setProgrammerToken(res.data.token);
                      setProgrammerStatus(res.data.status);
                      setRemoteProgrammerModalOpen(false);
                      setActiveSection('programmer');
                      showToast('Programmer Console unlocked via Google + Master Password.');
                    }
                  } catch (err) {
                    setRemoteProgErr(err instanceof Error ? err.message : 'Unable to unlock Programmer Console.');
                  } finally {
                    setRemoteProgBusy(false);
                  }
                }}
                className="space-y-3"
              >
                {programmerStatus?.isAuthorizedDevice && (
                  <div>
                    <label htmlFor="remoteProgUserInput" className="mb-1 block text-xs font-semibold text-slate-700">
                      Programmer Username *
                    </label>
                    <input
                      id="remoteProgUserInput"
                      value={remoteProgUser}
                      onChange={(e) => setRemoteProgUser(e.target.value)}
                      required
                      placeholder="Programmer username"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                )}
                <div>
                  <label htmlFor="remoteProgPwInput" className="mb-1 block text-xs font-semibold text-slate-700">
                    Programmer Master Password *
                  </label>
                  <SecretPasswordInput
                    id="remoteProgPwInput"
                    value={remoteProgPw}
                    onChange={(e) => setRemoteProgPw(e.target.value)}
                    required
                    placeholder="Enter Programmer master password"
                    toggleLabelPrefix="Programmer password"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                {!programmerStatus?.isAuthorizedDevice && (
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={remoteProgAuthorizeDevice}
                      onChange={(e) => setRemoteProgAuthorizeDevice(e.target.checked)}
                      className="h-3.5 w-3.5 rounded text-indigo-600"
                    />
                    Enable Programmer password sign-in on any device after email verification
                  </label>
                )}
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRemoteProgrammerModalOpen(false)}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={remoteProgBusy}
                    data-testid="remote-programmer-unlock-btn"
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {remoteProgBusy ? 'Verifying...' : 'Unlock Programmer Console'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {sidebarCustomizerOpen && (currentUser.role === 'director' || currentUser.role === 'admin') && (
          <Suspense fallback={null}>
            <SidebarEditionCustomizerModal
              db={db}
              currentUser={currentUser}
              academyName={academyName}
              onUpdateDb={updateDB}
              onClose={() => setSidebarCustomizerOpen(false)}
              onToast={showToast}
            />
          </Suspense>
        )}

        {promotionModalOpen && canUser(currentUser, 'editStudents') && (
          <Suspense fallback={null}>
            <PromotionCenterModal
              db={scopedDb}
              institutionScope={effectiveEduScope}
              onApplyPromotionDb={(nextDb, summaryMsg) => {
                updateDB((prev) => {
                  const updatedById = new Map(nextDb.students.map((s) => [s.id, s]));
                  const existingAdmIds = new Set(prev.admissions.map((a) => a.id));
                  const newAdmissions = nextDb.admissions.filter((a) => !existingAdmIds.has(a.id));
                  const existingHistoryIds = new Set((prev.promotionHistory || []).map((h) => h.id));
                  const newHistory = (nextDb.promotionHistory || []).filter((h) => !existingHistoryIds.has(h.id));
                  const mergedClasses = [...prev.classes];
                  nextDb.classes.forEach((cls) => {
                    if (!mergedClasses.some((c) => c.toLowerCase() === cls.toLowerCase())) {
                      mergedClasses.push(cls);
                    }
                  });
                  const mergedFeeStructures = [...(prev.feeStructures || [])];
                  (nextDb.feeStructures || []).forEach((row) => {
                    if (!mergedFeeStructures.some((r) => r.name.toLowerCase() === row.name.toLowerCase())) {
                      mergedFeeStructures.push(row);
                    }
                  });
                  return {
                    ...prev,
                    students: prev.students.map((s) => updatedById.get(s.id) || s),
                    admissions: [...prev.admissions, ...newAdmissions],
                    classes: mergedClasses,
                    feeStructures: mergedFeeStructures,
                    promotionHistory: [...newHistory, ...(prev.promotionHistory || [])],
                    lastAutoPromotionYear: nextDb.lastAutoPromotionYear ?? prev.lastAutoPromotionYear,
                  };
                });
                showToast(summaryMsg);
              }}
              onClose={() => setPromotionModalOpen(false)}
              onToast={showToast}
            />
          </Suspense>
        )}

        {confirmDelete && (
          <ConfirmModal
            title={confirmDelete.title}
            message={confirmDelete.message}
            onConfirm={confirmDelete.onConfirm}
            onCancel={() => setConfirmDelete(null)}
          />
        )}

        {/* Toasts */}
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-20 right-5 z-50 flex flex-col gap-2 max-w-sm"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto rounded-lg border px-4 py-2.5 text-xs font-semibold shadow-lg ${
                t.type === 'error'
                  ? 'border-red-200 bg-red-600 text-white'
                  : 'border-slate-800 bg-slate-900 text-white'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
        <OfflineIndicator />
      </div>

      {/* Print Root */}
      <PrintView db={scopedDb} payload={printPayload} />
    </div>
    </DynamicSchemaProvider>
  );
}
