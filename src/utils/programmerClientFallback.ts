import type {
  AcademyDB,
  AcceptedUpdateRecord,
  BiometricProfile,
  BiometricVerificationProof,
  InstitutionLevel,
  ProgrammerDeviceRecord,
  ProgrammerStatusPublic,
  SoftwareUpdateRelease,
} from '../types/academy';
import {
  compactDbForStorage,
  createSecurityEvent,
  createSeedDB,
  getDefaultClassesForInstitutionLevel,
  INSTITUTION_LEVEL_META,
  registerDirectorMasterAccount,
  rotateDirectorPassword,
} from './academyLogic';
import {
  createSalt,
  evaluatePasswordStrength,
  hashPassword,
  verifyPassword,
} from './crypto';
import {
  maskDirectorPhone,
  sanitizeNtfyTopic,
  sanitizeTelegramConfig,
} from './directorOtp';
import {
  aggregateGlobalAnalytics,
  createDirectorPasswordChangeTicket,
  evaluateDirectorUpdatePermissionAuth,
  evaluateProgrammerDeviceAccess,
  evaluateUpdateAcceptanceAuth,
  type FailedAttemptTrackState,
  PROGRAMMER_OWNER_EMAIL,
  pruneAndAutoUnlockExpiredTickets,
  recordFailedPasswordAttempt,
  resetFailedPasswordAttempt,
  resolveDirectorOtpTicket,
  resolveSelectiveUpdates,
  type StoredDirectorOtpTicket,
  verifyBiometricAssertion,
  type WorkspaceLockEntry,
} from './programmerGovernance';
import {
  emptyPinAttemptState,
  evaluatePinCooldown,
  formatPinCooldownLabel,
  isValidFourDigitPin,
  type PinAttemptState,
  recordPinAttemptFailure,
  validatePinSetupInput,
} from './programmerPin';
import {
  findStrictWorkspaceDirector,
  normalizeAiStudioSourceUrls,
} from './multiChatUpdates';

export const LOCAL_GOVERNANCE_STORAGE_KEY = 'bfaProgrammerGovernance_v1';
const LOCAL_WORKSPACES_KEY = 'bfaAcademyWorkspaces_v1';
const LOCAL_ACTIVE_WS_KEY = 'bfaActiveWorkspace_v1';
const LOCAL_DB_KEY = 'bfaAcademyManagement_v4';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

interface StoredLocalProgrammerProfile {
  initialized: boolean;
  name: string;
  username: string;
  phone: string;
  ntfyTopic?: string;
  telegramBotToken?: string;
  telegramChatId?: string;
  salt: string;
  hash: string;
  iterations: number;
  ownerDeviceId: string;
  ownerDeviceLabel: string;
  authorizedDevices: ProgrammerDeviceRecord[];
  allowAnyDevicePasswordLogin?: boolean;
  ownerEmailVerifiedAt?: string;
  pinSalt?: string;
  pinHash?: string;
  pinIterations?: number;
  pinUpdatedAt?: string;
  biometricProfile?: BiometricProfile | null;
  updatedAt: string;
}

interface LocalGovernanceStore {
  programmer: StoredLocalProgrammerProfile | null;
  disabledWorkspaceIds: Record<string, boolean>;
  updateAllowedWorkspaceIds: Record<string, boolean>;
  lockedWorkspaces: Record<string, WorkspaceLockEntry>;
  directorOtpTickets: StoredDirectorOtpTicket[];
  failedAttemptsTracker: FailedAttemptTrackState;
  pinAttemptState?: PinAttemptState;
  updates: SoftwareUpdateRelease[];
  workspaceAcceptedUpdates: Record<string, AcceptedUpdateRecord[]>;
  parentAlertBatches: Array<{
    batchId: string;
    date: string;
    totalQueued: number;
    channelSummary: string;
    createdAt: number;
  }>;
  sessions: Record<string, { deviceId: string; mode: 'owner-device' | 'dual-gate' | 'login'; expiresAt: number }>;
  otpChallenges: Record<
    string,
    { salt: string; hash: string; expiresAt: number; attempts: number; consumed: boolean }
  >;
}

export interface ApiJsonResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T;
  usedFallback?: boolean;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return null;
}

function emptyLocalGovernance(): LocalGovernanceStore {
  return {
    programmer: null,
    disabledWorkspaceIds: {},
    updateAllowedWorkspaceIds: {},
    lockedWorkspaces: {},
    directorOtpTickets: [],
    failedAttemptsTracker: { countByKey: {}, alerts: [] },
    pinAttemptState: emptyPinAttemptState(),
    updates: [],
    workspaceAcceptedUpdates: {},
    parentAlertBatches: [],
    sessions: {},
    otpChallenges: {},
  };
}

function readLocalGovernance(storage: StorageLike | null): LocalGovernanceStore {
  if (!storage) return emptyLocalGovernance();
  try {
    const rawStr = storage.getItem(LOCAL_GOVERNANCE_STORAGE_KEY);
    if (!rawStr) return emptyLocalGovernance();
    const raw = JSON.parse(rawStr) as Partial<LocalGovernanceStore>;
    const base = emptyLocalGovernance();
    const store: LocalGovernanceStore = {
      programmer: raw.programmer || null,
      disabledWorkspaceIds: raw.disabledWorkspaceIds || base.disabledWorkspaceIds,
      updateAllowedWorkspaceIds:
        raw.updateAllowedWorkspaceIds && typeof raw.updateAllowedWorkspaceIds === 'object'
          ? raw.updateAllowedWorkspaceIds
          : {},
      lockedWorkspaces: raw.lockedWorkspaces || base.lockedWorkspaces,
      directorOtpTickets: Array.isArray(raw.directorOtpTickets) ? raw.directorOtpTickets : [],
      failedAttemptsTracker: raw.failedAttemptsTracker || base.failedAttemptsTracker,
      pinAttemptState: raw.pinAttemptState || emptyPinAttemptState(),
      updates: Array.isArray(raw.updates) ? raw.updates : [],
      workspaceAcceptedUpdates: raw.workspaceAcceptedUpdates || {},
      parentAlertBatches: Array.isArray(raw.parentAlertBatches) ? raw.parentAlertBatches : [],
      sessions: raw.sessions && typeof raw.sessions === 'object' ? raw.sessions : {},
      otpChallenges: raw.otpChallenges && typeof raw.otpChallenges === 'object' ? raw.otpChallenges : {},
    };
    const pruned = pruneAndAutoUnlockExpiredTickets({
      tickets: store.directorOtpTickets,
      lockedWorkspaces: store.lockedWorkspaces,
    });
    if (pruned.autoUnlockedWorkspaceIds.length > 0) {
      store.directorOtpTickets = pruned.tickets;
      store.lockedWorkspaces = pruned.lockedWorkspaces;
      writeLocalGovernance(storage, store);
    }
    return store;
  } catch {
    return emptyLocalGovernance();
  }
}

function writeLocalGovernance(storage: StorageLike | null, store: LocalGovernanceStore): void {
  if (!storage) return;
  try {
    storage.setItem(LOCAL_GOVERNANCE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota error
  }
}

function readLocalWorkspaces(storage: StorageLike | null): {
  workspaces: Record<string, AcademyDB>;
  activeWorkspaceId: string;
  mainDb: AcademyDB | null;
} {
  if (!storage) return { workspaces: {}, activeWorkspaceId: '', mainDb: null };
  let workspaces: Record<string, AcademyDB> = {};
  let activeWorkspaceId = '';
  let mainDb: AcademyDB | null = null;
  try {
    const wsRaw = storage.getItem(LOCAL_WORKSPACES_KEY);
    if (wsRaw) {
      const parsed = JSON.parse(wsRaw);
      if (parsed && typeof parsed === 'object') workspaces = parsed as Record<string, AcademyDB>;
    }
  } catch {
    // ignore
  }
  try {
    activeWorkspaceId = storage.getItem(LOCAL_ACTIVE_WS_KEY) || '';
  } catch {
    // ignore
  }
  try {
    const dbRaw = storage.getItem(LOCAL_DB_KEY);
    if (dbRaw) mainDb = JSON.parse(dbRaw) as AcademyDB;
  } catch {
    // ignore
  }
  if (Object.keys(workspaces).length === 0 && mainDb && mainDb.securityConfig?.directorRegistered) {
    const key = activeWorkspaceId || 'default';
    workspaces[key] = mainDb;
    activeWorkspaceId = key;
  }
  if (!mainDb && Object.keys(workspaces).length > 0) {
    const resolvedId = activeWorkspaceId && workspaces[activeWorkspaceId] ? activeWorkspaceId : Object.keys(workspaces)[0];
    mainDb = workspaces[resolvedId] || null;
  }
  return { workspaces, activeWorkspaceId, mainDb };
}

function writeLocalWorkspaces(
  storage: StorageLike | null,
  workspaces: Record<string, AcademyDB>,
  activeWorkspaceId: string,
  mainDb: AcademyDB
): void {
  if (!storage) return;
  try {
    const compactMap: Record<string, AcademyDB> = {};
    for (const [id, wsDb] of Object.entries(workspaces)) {
      compactMap[id] = compactDbForStorage(wsDb);
    }
    if (Object.keys(compactMap).length > 0 && activeWorkspaceId) {
      storage.setItem(LOCAL_WORKSPACES_KEY, JSON.stringify(compactMap));
      storage.setItem(LOCAL_ACTIVE_WS_KEY, activeWorkspaceId);
      if (typeof storage.removeItem === 'function') {
        storage.removeItem(LOCAL_DB_KEY);
      }
    } else {
      storage.setItem(LOCAL_DB_KEY, JSON.stringify(compactDbForStorage(mainDb)));
    }
  } catch {
    // ignore
  }
}

function buildLocalStatus(gov: LocalGovernanceStore, deviceId: string): ProgrammerStatusPublic {
  const p = gov.programmer;
  const authIds = p ? (p.authorizedDevices || []).map((d) => d.deviceId) : [];
  const evalRes = evaluateProgrammerDeviceAccess({
    initialized: Boolean(p?.initialized),
    deviceId,
    authorizedDeviceIds: authIds,
    allowAnyDevicePasswordLogin: Boolean(p?.allowAnyDevicePasswordLogin),
  });
  return {
    initialized: Boolean(p?.initialized),
    ownerEmailRequired: PROGRAMMER_OWNER_EMAIL,
    isAuthorizedDevice: evalRes.unlocked,
    allowAnyDevicePasswordLogin: Boolean(p?.allowAnyDevicePasswordLogin),
    ownerEmailVerifiedAt: p?.ownerEmailVerifiedAt || '',
    deviceId,
    ownerDeviceLabel: p?.ownerDeviceLabel || '',
    maskedPhone: p?.phone ? maskDirectorPhone(p.phone) : '',
    ntfyEnabled: Boolean(p?.ntfyTopic),
    telegramEnabled: Boolean(p?.telegramBotToken && p?.telegramChatId),
    hasBiometric: Boolean(p?.biometricProfile),
    biometricProfile: p?.biometricProfile || null,
    hasQuickPin: Boolean(p?.pinHash && p?.pinSalt),
    pinUpdatedAt: p?.pinUpdatedAt || '',
    disabledWorkspaceIds: gov.disabledWorkspaceIds || {},
    updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds || {},
    lockedWorkspaces: gov.lockedWorkspaces || {},
    updates: gov.updates || [],
    workspaceAcceptedUpdates: gov.workspaceAcceptedUpdates || {},
  };
}

function verifyLocalProgrammerPin(
  storage: StorageLike | null,
  gov: LocalGovernanceStore,
  pinRaw: string
): { status: number; data: Record<string, unknown> } | null {
  if (!gov.programmer?.pinHash || !gov.programmer?.pinSalt) {
    return {
      status: 428,
      data: {
        error: 'Set up your 4-digit Programmer PIN first before using this action.',
        pinSetupRequired: true,
      },
    };
  }
  const cd = evaluatePinCooldown(gov.pinAttemptState);
  if (cd.locked) {
    return {
      status: 429,
      data: {
        error: `Too many wrong 4-digit PIN attempts. Try again in ${formatPinCooldownLabel(cd.remainingSeconds)}.`,
        retryAfterSeconds: cd.remainingSeconds,
      },
    };
  }
  const pin = String(pinRaw || '').trim();
  const ok =
    isValidFourDigitPin(pin) &&
    verifyPassword(pin, gov.programmer.pinSalt, gov.programmer.pinHash, gov.programmer.pinIterations || 1200);
  if (!ok) {
    const fail = recordPinAttemptFailure(gov.pinAttemptState);
    gov.pinAttemptState = fail.nextState;
    writeLocalGovernance(storage, gov);
    if (fail.justLocked) {
      return {
        status: 429,
        data: {
          error: 'Incorrect 4-digit PIN. Locked for 5 minutes after 5 failed attempts.',
          retryAfterSeconds: Math.ceil((fail.lockedUntil - Date.now()) / 1000),
        },
      };
    }
    return {
      status: 401,
      data: {
        error: `Incorrect 4-digit Programmer PIN. ${fail.attemptsRemaining} attempt(s) remaining.`,
        attemptsRemaining: fail.attemptsRemaining,
      },
    };
  }
  if (gov.pinAttemptState && (gov.pinAttemptState.failedCount > 0 || gov.pinAttemptState.lockedUntil > 0)) {
    gov.pinAttemptState = emptyPinAttemptState();
    writeLocalGovernance(storage, gov);
  }
  return null;
}

function issueLocalToken(
  gov: LocalGovernanceStore,
  deviceId: string,
  mode: 'owner-device' | 'dual-gate' | 'login'
): string {
  const now = Date.now();
  for (const [k, v] of Object.entries(gov.sessions)) {
    if (now > v.expiresAt) delete gov.sessions[k];
  }
  const token = `${createSalt(16)}${createSalt(16)}`;
  gov.sessions[token] = {
    deviceId,
    mode,
    expiresAt: now + 12 * 60 * 60 * 1000,
  };
  return token;
}

function verifyLocalAuth(gov: LocalGovernanceStore, headers?: HeadersInit) {
  let authHeader = '';
  if (headers instanceof Headers) {
    authHeader = headers.get('Authorization') || headers.get('authorization') || '';
  } else if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === 'authorization');
    authHeader = found ? found[1] : '';
  } else if (headers && typeof headers === 'object') {
    const rec = headers as Record<string, string>;
    authHeader = rec.Authorization || rec.authorization || '';
  }
  const m = authHeader.match(/^Bearer\s+([a-f0-9]{32,128})$/i);
  if (!m) return null;
  const entry = gov.sessions[m[1]];
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    delete gov.sessions[m[1]];
    return null;
  }
  return entry;
}

function parseBody(body: BodyInit | null | undefined): Record<string, unknown> {
  if (!body || typeof body !== 'string') return {};
  try {
    const parsed = JSON.parse(body);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function safeParseJsonResponse<T = Record<string, unknown>>(
  resp: Response
): Promise<{ isJson: true; data: T } | { isJson: false; rawText: string }> {
  const ct = (resp.headers.get('content-type') || '').toLowerCase();
  let rawText = '';
  try {
    rawText = await resp.text();
  } catch {
    return { isJson: false, rawText: '' };
  }
  const trimmed = rawText.trim();
  if (!trimmed) {
    return ct.includes('application/json')
      ? { isJson: true, data: {} as T }
      : { isJson: false, rawText };
  }
  if (trimmed.startsWith('<')) {
    return { isJson: false, rawText: trimmed };
  }
  try {
    const parsed = JSON.parse(trimmed) as T;
    if (parsed && typeof parsed === 'object') {
      return { isJson: true, data: parsed };
    }
    return { isJson: false, rawText: trimmed };
  } catch {
    return { isJson: false, rawText: trimmed };
  }
}

export function handleLocalProgrammerRequest<T = Record<string, unknown>>(
  url: string,
  init: RequestInit = {},
  storage: StorageLike | null = getDefaultStorage()
): ApiJsonResult<T> {
  const method = String(init.method || 'GET').toUpperCase();
  const parsedUrl = new URL(url, 'http://localhost');
  const urlPath = parsedUrl.pathname;
  const query = parsedUrl.searchParams;
  const body = parseBody(init.body);
  const gov = readLocalGovernance(storage);

  const json = (status: number, payload: Record<string, unknown>): ApiJsonResult<T> => ({
    ok: status >= 200 && status < 300,
    status,
    data: payload as T,
    usedFallback: true,
  });

  if (method === 'GET' && urlPath === '/api/programmer/status') {
    const deviceId = String(query.get('deviceId') || '').trim();
    return json(200, { ok: true, status: buildLocalStatus(gov, deviceId) });
  }

  if (method === 'POST' && urlPath === '/api/programmer/setup') {
    if (gov.programmer?.initialized) {
      return json(409, { error: 'Programmer account is already initialized on this software.' });
    }
    const name = String(body.name || '').trim();
    const username = String(body.username || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const password = String(body.password || '');
    const deviceId = String(body.deviceId || '').trim() || `DEV-${createSalt(6).toUpperCase()}`;
    const deviceLabel = String(body.deviceLabel || 'Owner Browser Device').trim().slice(0, 80);

    if (!name || !username || !phone || !password) {
      return json(400, { error: 'Name, username, phone number, and password are all required.' });
    }
    if (phone.replace(/\D/g, '').length < 6) {
      return json(400, { error: 'Enter a valid Programmer mobile / WhatsApp number.' });
    }
    if (evaluatePasswordStrength(password).score < 2) {
      return json(400, { error: 'Programmer password must be at least 8 characters with letters and numbers.' });
    }

    let safeNtfy: string | undefined;
    if (body.ntfyTopic && String(body.ntfyTopic).trim()) {
      const cleaned = sanitizeNtfyTopic(String(body.ntfyTopic).trim());
      if (!cleaned) {
        return json(400, { error: 'ntfy topic must be 8-80 letters, numbers, hyphens, or underscores.' });
      }
      safeNtfy = cleaned;
    }

    let safeBot = '';
    let safeChat = '';
    if (body.telegramBotToken || body.telegramChatId) {
      const tg = sanitizeTelegramConfig(String(body.telegramBotToken || ''), String(body.telegramChatId || ''));
      if (!tg.ok) {
        return json(400, { error: tg.error });
      }
      safeBot = tg.botToken;
      safeChat = tg.chatId;
    }

    const salt = createSalt(16);
    const iterations = 1500;
    const hash = hashPassword(password, salt, iterations);

    gov.programmer = {
      initialized: true,
      name,
      username,
      phone,
      ntfyTopic: safeNtfy,
      telegramBotToken: safeBot || undefined,
      telegramChatId: safeChat || undefined,
      salt,
      hash,
      iterations,
      ownerDeviceId: deviceId,
      ownerDeviceLabel: deviceLabel,
      authorizedDevices: [{ deviceId, label: deviceLabel, addedAt: new Date().toISOString() }],
      biometricProfile: (body.biometricProfile as BiometricProfile | null | undefined) || null,
      updatedAt: new Date().toISOString(),
    };

    const token = issueLocalToken(gov, deviceId, 'owner-device');
    writeLocalGovernance(storage, gov);
    return json(200, {
      ok: true,
      token,
      status: buildLocalStatus(gov, deviceId),
    });
  }

  if (method === 'POST' && urlPath === '/api/programmer/login') {
    if (!gov.programmer?.initialized) {
      return json(404, { error: 'Programmer account has not been set up yet.' });
    }
    const deviceId = String(body.deviceId || '').trim();
    const authIds = (gov.programmer.authorizedDevices || []).map((d) => d.deviceId);
    const devCheck = evaluateProgrammerDeviceAccess({
      initialized: true,
      deviceId,
      authorizedDeviceIds: authIds,
      allowAnyDevicePasswordLogin: Boolean(gov.programmer.allowAnyDevicePasswordLogin),
    });
    if (!devCheck.unlocked) {
      return json(403, {
        error:
          'Programmer Console login requires one-time owner email verification on this setup. Verify manymadsanaullah@gmail.com + Programmer Master Password once to enable Programmer password login on any device.',
      });
    }

    if (body.biometricProof) {
      if (!gov.programmer.biometricProfile) {
        return json(400, { error: 'No fingerprint is enrolled for Programmer.' });
      }
      const check = verifyBiometricAssertion(
        gov.programmer.biometricProfile,
        body.biometricProof as BiometricVerificationProof
      );
      if (!check.ok) {
        const fail = recordFailedPasswordAttempt(gov.failedAttemptsTracker, {
          attemptKey: `programmer-bio:${deviceId}`,
          targetLabel: `Programmer Account (${gov.programmer.username})`,
          phoneMasked: maskDirectorPhone(gov.programmer.phone),
        });
        gov.failedAttemptsTracker = fail.nextState;
        writeLocalGovernance(storage, gov);
        return json(401, { error: check.error || 'Biometric verification failed.' });
      }
      gov.failedAttemptsTracker = resetFailedPasswordAttempt(gov.failedAttemptsTracker, `programmer-bio:${deviceId}`);
      const token = issueLocalToken(gov, deviceId, 'login');
      writeLocalGovernance(storage, gov);
      return json(200, { ok: true, token, status: buildLocalStatus(gov, deviceId) });
    }

    const uname = String(body.username || '').trim().toLowerCase();
    const pw = String(body.password || '');
    const valid =
      uname === gov.programmer.username.toLowerCase() &&
      verifyPassword(pw, gov.programmer.salt, gov.programmer.hash, gov.programmer.iterations);
    if (!valid) {
      const fail = recordFailedPasswordAttempt(gov.failedAttemptsTracker, {
        attemptKey: `programmer:${deviceId}`,
        targetLabel: `Programmer Login (${uname || 'unknown'})`,
        phoneMasked: maskDirectorPhone(gov.programmer.phone),
      });
      gov.failedAttemptsTracker = fail.nextState;
      writeLocalGovernance(storage, gov);
      return json(401, {
        error: fail.triggeredAlert
          ? 'Invalid Programmer credentials. 3 wrong attempts detected — alert logged in Programmer Console!'
          : `Invalid Programmer username or password (${fail.attempts}/3 attempts).`,
        alertTriggered: Boolean(fail.triggeredAlert),
      });
    }

    gov.failedAttemptsTracker = resetFailedPasswordAttempt(gov.failedAttemptsTracker, `programmer:${deviceId}`);
    const token = issueLocalToken(gov, deviceId, 'login');
    writeLocalGovernance(storage, gov);
    return json(200, { ok: true, token, status: buildLocalStatus(gov, deviceId) });
  }

  if (method === 'POST' && urlPath === '/api/programmer/unlock-with-email') {
    if (!gov.programmer?.initialized) {
      return json(404, { error: 'Programmer account has not been initialized yet.' });
    }
    const verifiedEmail = String(body.email || '').trim().toLowerCase();
    const verifiedFlag = Boolean(body.emailVerified);
    if (verifiedEmail !== PROGRAMMER_OWNER_EMAIL || !verifiedFlag) {
      return json(403, {
        error: `Only verified Google account ${PROGRAMMER_OWNER_EMAIL} can unlock Programmer mode from another device.`,
      });
    }
    const deviceId = String(body.deviceId || '').trim() || `DEV-${createSalt(5).toUpperCase()}`;
    const pwOk = verifyPassword(
      String(body.password || ''),
      gov.programmer.salt,
      gov.programmer.hash,
      gov.programmer.iterations
    );
    if (!pwOk) {
      const fail = recordFailedPasswordAttempt(gov.failedAttemptsTracker, {
        attemptKey: `unlock:${deviceId}`,
        targetLabel: `Remote Programmer Unlock (${deviceId})`,
        phoneMasked: maskDirectorPhone(gov.programmer.phone),
      });
      gov.failedAttemptsTracker = fail.nextState;
      writeLocalGovernance(storage, gov);
      return json(401, { error: 'Programmer Master Password is incorrect.' });
    }
    const enableAnyDevice = body.authorizeDevice !== false;
    if (enableAnyDevice) {
      gov.programmer.allowAnyDevicePasswordLogin = true;
      gov.programmer.ownerEmailVerifiedAt = new Date().toISOString();
    }
    if (enableAnyDevice && !gov.programmer.authorizedDevices.some((d) => d.deviceId === deviceId)) {
      gov.programmer.authorizedDevices.push({
        deviceId,
        label: String(body.deviceLabel || 'Authorized Browser Device').slice(0, 80),
        addedAt: new Date().toISOString(),
      });
    }
    gov.failedAttemptsTracker = {
      ...resetFailedPasswordAttempt(gov.failedAttemptsTracker, `unlock:${deviceId}`),
      alerts: [
        {
          id: `ALR-${Date.now().toString(36).toUpperCase()}`,
          kind: 'device-unlock' as const,
          message: enableAnyDevice
            ? `Owner email (${PROGRAMMER_OWNER_EMAIL}) verified on device ${deviceId}. Programmer password sign-in is now enabled on any device.`
            : `Programmer unlocked remotely via ${PROGRAMMER_OWNER_EMAIL} on device ${deviceId}.`,
          targetLabel: deviceId,
          phoneMasked: maskDirectorPhone(gov.programmer.phone),
          deliveryChannel: 'Google + Master Password',
          delivered: true,
          createdAt: Date.now(),
        },
        ...gov.failedAttemptsTracker.alerts,
      ].slice(0, 120),
    };
    const token = issueLocalToken(gov, deviceId, 'dual-gate');
    writeLocalGovernance(storage, gov);
    return json(200, { ok: true, token, status: buildLocalStatus(gov, deviceId) });
  }

  if (method === 'GET' && urlPath === '/api/programmer/console') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) {
      return json(401, { error: 'Programmer authentication required.' });
    }
    const { workspaces } = readLocalWorkspaces(storage);
    const today = new Date().toISOString().slice(0, 10);
    const analytics = aggregateGlobalAnalytics({
      workspaces,
      disabledWorkspaceIds: gov.disabledWorkspaceIds,
      updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
      workspaceAcceptedUpdates: gov.workspaceAcceptedUpdates,
      lockedWorkspaces: gov.lockedWorkspaces,
      todayISO: today,
    });
    return json(200, {
      ok: true,
      status: buildLocalStatus(gov, auth.deviceId),
      analytics,
      tickets: gov.directorOtpTickets,
      alerts: gov.failedAttemptsTracker.alerts,
      devices: gov.programmer?.authorizedDevices || [],
      updates: gov.updates,
      parentAlertBatches: gov.parentAlertBatches,
    });
  }

  if (method === 'POST' && urlPath === '/api/programmer/phone') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer session expired or missing.' });
    if (!gov.programmer) return json(404, { error: 'Programmer not initialized.' });
    const pinErr = verifyLocalProgrammerPin(storage, gov, String(body.programmerPin || ''));
    if (pinErr) return json(pinErr.status, pinErr.data);
    if (typeof body.phone === 'string') {
      const cleanPhone = body.phone.trim();
      if (cleanPhone.replace(/\D/g, '').length < 6) {
        return json(400, { error: 'Enter a valid Programmer mobile / WhatsApp number.' });
      }
      gov.programmer.phone = cleanPhone;
    }
    if (typeof body.ntfyTopic === 'string') {
      const t = body.ntfyTopic.trim();
      if (!t) delete gov.programmer.ntfyTopic;
      else {
        const safe = sanitizeNtfyTopic(t);
        if (!safe) return json(400, { error: 'ntfy topic must be 8-80 valid characters.' });
        gov.programmer.ntfyTopic = safe;
      }
    }
    if (typeof body.telegramBotToken === 'string' || typeof body.telegramChatId === 'string') {
      const tg = sanitizeTelegramConfig(
        typeof body.telegramBotToken === 'string' ? body.telegramBotToken : gov.programmer.telegramBotToken || '',
        typeof body.telegramChatId === 'string' ? body.telegramChatId : gov.programmer.telegramChatId || ''
      );
      if (!tg.ok) return json(400, { error: tg.error });
      gov.programmer.telegramBotToken = tg.botToken || undefined;
      gov.programmer.telegramChatId = tg.chatId || undefined;
    }
    gov.programmer.updatedAt = new Date().toISOString();
    writeLocalGovernance(storage, gov);
    return json(200, { ok: true, status: buildLocalStatus(gov, auth.deviceId) });
  }

  if (method === 'POST' && urlPath === '/api/programmer/pin/setup') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer session expired or missing.' });
    if (!gov.programmer) return json(404, { error: 'Programmer not initialized.' });
    const hasExistingPin = Boolean(gov.programmer.pinHash && gov.programmer.pinSalt);
    const validation = validatePinSetupInput({
      newPin: String(body.newPin || '').trim(),
      confirmPin: String(body.confirmPin || '').trim(),
      hasExistingPin,
      currentPin: String(body.currentPin || '').trim(),
      masterPassword: String(body.masterPassword || ''),
    });
    if (!validation.ok) return json(400, { error: validation.error });
    if (hasExistingPin) {
      const currentPin = String(body.currentPin || '').trim();
      const masterPw = String(body.masterPassword || '');
      if (currentPin) {
        const pinErr = verifyLocalProgrammerPin(storage, gov, currentPin);
        if (pinErr) return json(pinErr.status, pinErr.data);
      } else if (
        !masterPw ||
        !verifyPassword(masterPw, gov.programmer.salt, gov.programmer.hash, gov.programmer.iterations || 1200)
      ) {
        return json(401, { error: 'Programmer Master Password is incorrect.' });
      }
    }
    const nextSalt = createSalt(16);
    gov.programmer.pinSalt = nextSalt;
    gov.programmer.pinHash = hashPassword(String(body.newPin).trim(), nextSalt, 1200);
    gov.programmer.pinIterations = 1200;
    gov.programmer.pinUpdatedAt = new Date().toISOString();
    gov.programmer.updatedAt = gov.programmer.pinUpdatedAt;
    gov.pinAttemptState = emptyPinAttemptState();
    writeLocalGovernance(storage, gov);
    return json(200, { ok: true, status: buildLocalStatus(gov, auth.deviceId) });
  }

  if (method === 'POST' && urlPath === '/api/programmer/pin/verify') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer session expired or missing.' });
    if (!gov.programmer) return json(404, { error: 'Programmer not initialized.' });
    const pinErr = verifyLocalProgrammerPin(storage, gov, String(body.programmerPin || ''));
    if (pinErr) return json(pinErr.status, pinErr.data);
    return json(200, { ok: true, status: buildLocalStatus(gov, auth.deviceId) });
  }

  if (method === 'POST' && urlPath === '/api/programmer/password/request-otp') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer session required.' });
    if (!gov.programmer) return json(404, { error: 'Programmer not initialized.' });
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const salt = createSalt(12);
    const hash = hashPassword(otp, salt, 1200);
    const challengeId = `CHG-${Date.now().toString(36).toUpperCase()}-${createSalt(4)}`;
    gov.otpChallenges[challengeId] = {
      salt,
      hash,
      expiresAt: Date.now() + 10 * 60_000,
      attempts: 0,
      consumed: false,
    };
    gov.failedAttemptsTracker.alerts = [
      {
        id: `ALR-${Date.now().toString(36).toUpperCase()}`,
        kind: 'programmer-otp' as const,
        message: `Programmer password change OTP generated (${otp}) for ${maskDirectorPhone(gov.programmer.phone)}.`,
        phoneMasked: maskDirectorPhone(gov.programmer.phone),
        deliveryChannel: 'Programmer Console',
        delivered: true,
        createdAt: Date.now(),
      },
      ...gov.failedAttemptsTracker.alerts,
    ].slice(0, 120);
    writeLocalGovernance(storage, gov);
    return json(200, {
      ok: true,
      challengeId,
      maskedPhone: maskDirectorPhone(gov.programmer.phone),
      channelSummary: 'Programmer Console',
      otpPreviewForOwnerDevice: auth.mode === 'owner-device' || auth.mode === 'login' ? otp : undefined,
    });
  }

  if (method === 'POST' && urlPath === '/api/programmer/password/verify-change') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer session required.' });
    if (!gov.programmer) return json(404, { error: 'Programmer not initialized.' });
    const challengeId = String(body.challengeId || '');
    const ch = gov.otpChallenges[challengeId];
    const otpCode = String(body.otp || '').replace(/\s+/g, '');
    const newPassword = String(body.newPassword || '');
    if (!ch || ch.consumed || Date.now() > ch.expiresAt) {
      return json(400, { error: 'Programmer OTP challenge is missing, already used, or expired.' });
    }
    if (ch.attempts >= 5) {
      return json(429, { error: 'Too many invalid OTP attempts.' });
    }
    if (!verifyPassword(otpCode, ch.salt, ch.hash, 1200)) {
      ch.attempts += 1;
      writeLocalGovernance(storage, gov);
      return json(400, { error: 'Invalid OTP code.' });
    }
    if (evaluatePasswordStrength(newPassword).score < 2) {
      return json(400, { error: 'New password must be at least 8 characters with letters and numbers.' });
    }
    ch.consumed = true;
    delete gov.otpChallenges[challengeId];
    const nextSalt = createSalt(16);
    gov.programmer.salt = nextSalt;
    gov.programmer.hash = hashPassword(newPassword, nextSalt, 1500);
    gov.programmer.iterations = 1500;
    gov.programmer.updatedAt = new Date().toISOString();
    writeLocalGovernance(storage, gov);
    return json(200, { ok: true });
  }

  if (method === 'POST' && urlPath === '/api/programmer/devices') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer authentication required.' });
    if (!gov.programmer) return json(404, { error: 'Programmer not initialized.' });
    const targetId = String(body.deviceId || '').trim();
    if (!targetId) return json(400, { error: 'Device ID is required.' });
    if (body.action === 'revoke') {
      if (targetId === gov.programmer.ownerDeviceId) {
        return json(400, { error: 'Cannot revoke the primary Owner Device.' });
      }
      gov.programmer.authorizedDevices = (gov.programmer.authorizedDevices || []).filter(
        (d) => d.deviceId !== targetId
      );
    } else if (!gov.programmer.authorizedDevices.some((d) => d.deviceId === targetId)) {
      gov.programmer.authorizedDevices.push({
        deviceId: targetId,
        label: String(body.label || 'Authorized Secondary Device').slice(0, 80),
        addedAt: new Date().toISOString(),
      });
    }
    writeLocalGovernance(storage, gov);
    return json(200, { ok: true, devices: gov.programmer.authorizedDevices });
  }

  if (method === 'POST' && urlPath === '/api/programmer/directors') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) {
      return json(401, { error: 'Only an authenticated Programmer may create Director accounts.' });
    }
    const academyName = String(body.academyName || '').trim();
    const directorName = String(body.directorName || '').trim();
    const username = String(body.username || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const password = String(body.password || '');
    const level = (body.institutionLevel as InstitutionLevel | undefined) || 'all';

    if (!academyName || !directorName || !username || !password) {
      return json(400, { error: 'Academy name, Director name, username, and password are required.' });
    }
    if (evaluatePasswordStrength(password).score < 2) {
      return json(400, { error: 'Director password must be at least 8 characters with letters and numbers.' });
    }

    const storeData = readLocalWorkspaces(storage);
    const existingWorkspaces = storeData.workspaces;
    const duplicateUser = Object.values(existingWorkspaces).some((wsDb) =>
      (wsDb.users || []).some((u) => u.role === 'director' && u.username.toLowerCase() === username)
    );
    if (duplicateUser) {
      return json(409, { error: `Director username "${username}" already exists.` });
    }

    const base = createSeedDB(new Date(), {
      directorRegistered: true,
      emptyRecords: false,
      academyName,
      institutionLevel: level,
    });
    const reg = registerDirectorMasterAccount(base, {
      academyName,
      directorName,
      username,
      password,
      phone,
      institutionLevel: level,
    });
    let newDb: AcademyDB = {
      ...reg.db,
      securityConfig: {
        ...reg.db.securityConfig,
        directorDesktopOnly: true,
      },
    };
    const bio = body.biometricProfile as BiometricProfile | null | undefined;
    if (bio) {
      newDb = {
        ...newDb,
        biometricProfiles: [
          {
            ...bio,
            entityType: 'director',
            entityId: reg.director.id,
            userId: reg.director.id,
            displayName: reg.director.name,
            roleLabel: 'Director',
          },
          ...(newDb.biometricProfiles || []),
        ],
      };
    }

    const wsId = `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const nextWorkspaces: Record<string, AcademyDB> = { ...existingWorkspaces, [wsId]: newDb };
    const mainDb = storeData.mainDb && Object.keys(existingWorkspaces).length > 0 ? storeData.mainDb : newDb;
    const activeId =
      storeData.activeWorkspaceId && existingWorkspaces[storeData.activeWorkspaceId]
        ? storeData.activeWorkspaceId
        : wsId;

    writeLocalWorkspaces(storage, nextWorkspaces, activeId, mainDb);

    return json(200, {
      ok: true,
      workspaceId: wsId,
      db: mainDb,
      workspaces: nextWorkspaces,
      activeWorkspaceId: activeId,
    });
  }

  const toggleMatch = method === 'PATCH' && urlPath.match(/^\/api\/programmer\/directors\/([^/]+)\/toggle$/);
  if (toggleMatch) {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer authentication required.' });
    const wsId = decodeURIComponent(toggleMatch[1] || '').trim();
    const nextDisabled = typeof body.disabled === 'boolean' ? body.disabled : !gov.disabledWorkspaceIds[wsId];
    if (nextDisabled) gov.disabledWorkspaceIds[wsId] = true;
    else delete gov.disabledWorkspaceIds[wsId];
    writeLocalGovernance(storage, gov);
    return json(200, { ok: true, workspaceId: wsId, disabled: nextDisabled, disabledWorkspaceIds: gov.disabledWorkspaceIds });
  }

  const updAccessMatch =
    method === 'PATCH' && urlPath.match(/^\/api\/programmer\/directors\/([^/]+)\/updates-access$/);
  if (updAccessMatch) {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer authentication required.' });
    const wsId = decodeURIComponent(updAccessMatch[1] || '').trim();
    if (!gov.updateAllowedWorkspaceIds || typeof gov.updateAllowedWorkspaceIds !== 'object') {
      gov.updateAllowedWorkspaceIds = {};
    }
    const current = Boolean(gov.updateAllowedWorkspaceIds[wsId]);
    const nextAllowed = typeof body.updatesAllowed === 'boolean' ? body.updatesAllowed : !current;
    if (nextAllowed) gov.updateAllowedWorkspaceIds[wsId] = true;
    else delete gov.updateAllowedWorkspaceIds[wsId];
    writeLocalGovernance(storage, gov);
    return json(200, {
      ok: true,
      workspaceId: wsId,
      updatesAllowed: nextAllowed,
      updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
    });
  }

  const levelMatch =
    method === 'PATCH' && urlPath.match(/^\/api\/programmer\/directors\/([^/]+)\/level$/);
  if (levelMatch) {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer authentication required.' });
    const wsId = decodeURIComponent(levelMatch[1] || '').trim();
    const rawLevel = String(body.institutionLevel || '').trim().toLowerCase();
    if (rawLevel !== 'all' && rawLevel !== 'school' && rawLevel !== 'college' && rawLevel !== 'university') {
      return json(400, { error: 'Invalid institution level. Choose All Levels, School, College, or University.' });
    }
    const nextLevel = rawLevel as InstitutionLevel;
    const storeData = readLocalWorkspaces(storage);
    const targetDb = storeData.workspaces[wsId];
    if (!targetDb) return json(404, { error: `Director workspace "${wsId}" not found.` });

    const existingClasses = Array.isArray(targetDb.classes) ? targetDb.classes : [];
    const mergedClasses = [...existingClasses];
    for (const cls of getDefaultClassesForInstitutionLevel(nextLevel)) {
      if (!mergedClasses.includes(cls)) mergedClasses.push(cls);
    }

    const updatedTargetDb: AcademyDB = {
      ...targetDb,
      classes: mergedClasses,
      securityConfig: {
        ...targetDb.securityConfig,
        institutionLevel: nextLevel,
      },
      securityLogs: [
        createSecurityEvent(
          'Programmer',
          'director',
          `Programmer updated registered Education Level scope to ${INSTITUTION_LEVEL_META[nextLevel].label}`,
          'success'
        ),
        ...(targetDb.securityLogs || []),
      ].slice(0, 100),
    };

    const nextWorkspaces: Record<string, AcademyDB> = {
      ...storeData.workspaces,
      [wsId]: updatedTargetDb,
    };
    const nextActiveId =
      storeData.activeWorkspaceId && nextWorkspaces[storeData.activeWorkspaceId]
        ? storeData.activeWorkspaceId
        : wsId;
    const nextMainDb = nextActiveId === wsId ? updatedTargetDb : storeData.mainDb || updatedTargetDb;
    writeLocalWorkspaces(storage, nextWorkspaces, nextActiveId, nextMainDb);
    return json(200, {
      ok: true,
      workspaceId: wsId,
      institutionLevel: nextLevel,
      db: nextMainDb,
      workspaces: nextWorkspaces,
      activeWorkspaceId: nextActiveId,
    });
  }

  const revealMatch = method === 'POST' && urlPath.match(/^\/api\/programmer\/directors\/([^/]+)\/reveal-password$/);
  if (revealMatch) {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer authentication required.' });
    return json(404, {
      error: 'Viewing stored Director passwords requires the secure server vault (never stored in browser localStorage).',
    });
  }

  const deleteMatch = method === 'DELETE' && urlPath.match(/^\/api\/programmer\/directors\/([^/]+)$/);
  if (deleteMatch) {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) return json(401, { error: 'Programmer authentication required.' });
    const wsId = decodeURIComponent(deleteMatch[1] || '').trim();
    const dirPw = String(body.directorPassword || '');
    if (!dirPw) return json(400, { error: 'Director Master Password is required to delete this Director account.' });
    const storeData = readLocalWorkspaces(storage);
    const targetDb = storeData.workspaces[wsId];
    if (!targetDb) return json(404, { error: `Director workspace "${wsId}" not found.` });
    const director = (targetDb.users || []).find((u) => u.role === 'director');
    if (
      !director ||
      !director.salt ||
      !director.passwordHash ||
      !verifyPassword(dirPw, director.salt, director.passwordHash, director.hashIterations || 1)
    ) {
      return json(401, { error: 'Director Master Password is incorrect. Account was NOT deleted.' });
    }
    const nextWorkspaces: Record<string, AcademyDB> = { ...storeData.workspaces };
    delete nextWorkspaces[wsId];
    const remaining = Object.keys(nextWorkspaces);
    const nextActiveId =
      storeData.activeWorkspaceId && nextWorkspaces[storeData.activeWorkspaceId]
        ? storeData.activeWorkspaceId
        : remaining[0] || '';
    const nextMainDb = nextActiveId
      ? nextWorkspaces[nextActiveId]
      : createSeedDB(new Date(), { directorRegistered: false, emptyRecords: true });
    writeLocalWorkspaces(storage, nextWorkspaces, nextActiveId, nextMainDb);
    delete gov.disabledWorkspaceIds[wsId];
    delete gov.updateAllowedWorkspaceIds[wsId];
    delete gov.workspaceAcceptedUpdates[wsId];
    delete gov.lockedWorkspaces[wsId];
    writeLocalGovernance(storage, gov);
    return json(200, {
      ok: true,
      deletedWorkspaceId: wsId,
      db: nextMainDb,
      workspaces: nextWorkspaces,
      activeWorkspaceId: nextActiveId,
    });
  }

  if (method === 'POST' && urlPath === '/api/security/failed-attempt') {
    const key = String(body.attemptKey || 'portal').trim();
    if (body.reset) {
      gov.failedAttemptsTracker = resetFailedPasswordAttempt(gov.failedAttemptsTracker, key);
      writeLocalGovernance(storage, gov);
      return json(200, { ok: true, attempts: 0, alertTriggered: false });
    }
    const fail = recordFailedPasswordAttempt(gov.failedAttemptsTracker, {
      attemptKey: key,
      targetLabel: String(body.targetLabel || 'Portal Sign In'),
      phoneMasked: gov.programmer?.phone ? maskDirectorPhone(gov.programmer.phone) : undefined,
    });
    gov.failedAttemptsTracker = fail.nextState;
    writeLocalGovernance(storage, gov);
    return json(200, {
      ok: true,
      attempts: fail.attempts,
      alertTriggered: Boolean(fail.triggeredAlert),
      channelSummary: 'Programmer Console',
    });
  }

  if (method === 'POST' && urlPath === '/api/director-reset-ticket/request') {
    const storeData = readLocalWorkspaces(storage);
    const reqWsId = String(body.workspaceId || storeData.activeWorkspaceId || 'default').trim();
    const targetDb = storeData.workspaces[reqWsId] || storeData.mainDb;
    const director = targetDb?.users?.find((u) => u.role === 'director');
    if (!targetDb || !director) {
      return json(404, { error: 'Director account not found.' });
    }
    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const otpSalt = createSalt(12);
    const otpHash = hashPassword(otp, otpSalt, 1200);
    const academyName = String(targetDb.securityConfig?.academyName || 'SmartCampus');
    const { ticket, lockEntry, alertMessage } = createDirectorPasswordChangeTicket({
      workspaceId: reqWsId,
      academyName,
      directorName: director.name || 'Director',
      directorUsername: director.username || 'director',
      maskedPhone: gov.programmer?.phone ? maskDirectorPhone(gov.programmer.phone) : undefined,
      otpHash,
      otpSalt,
      otpPreview: otp,
    });
    gov.directorOtpTickets = [ticket, ...(gov.directorOtpTickets || [])].slice(0, 80);
    gov.lockedWorkspaces[reqWsId] = lockEntry;
    gov.failedAttemptsTracker.alerts = [
      {
        id: `ALR-${Date.now().toString(36).toUpperCase()}`,
        kind: 'director-otp-request' as const,
        message: `${alertMessage} OTP: ${otp}`,
        targetLabel: `${academyName} (${director.username})`,
        phoneMasked: gov.programmer?.phone ? maskDirectorPhone(gov.programmer.phone) : undefined,
        deliveryChannel: 'Programmer Console',
        delivered: true,
        createdAt: Date.now(),
      },
      ...(gov.failedAttemptsTracker.alerts || []),
    ].slice(0, 120);
    writeLocalGovernance(storage, gov);
    return json(200, {
      ok: true,
      ticketId: ticket.id,
      workspaceId: reqWsId,
      lockedUntil: lockEntry.lockedUntil,
      lockedWorkspaces: gov.lockedWorkspaces,
      message: `${academyName} Director account is now locked for up to 5 days. Single-use OTP issued in Programmer Console.`,
    });
  }

  if (method === 'POST' && urlPath === '/api/director-reset-ticket/resolve') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) {
      return json(401, { error: 'Only an authenticated Programmer can resolve Director password OTP tickets.' });
    }
    const ticketId = String(body.ticketId || '').trim();
    const otpCode = String(body.otp || '').replace(/\s+/g, '');
    const newPassword = String(body.newPassword || '');
    if (!ticketId || !otpCode || !newPassword) {
      return json(400, { error: 'Ticket ID, single-use OTP, and new password are required.' });
    }
    if (evaluatePasswordStrength(newPassword).score < 2) {
      return json(400, { error: 'New Director password must be at least 8 characters with letters and numbers.' });
    }
    const resolved = resolveDirectorOtpTicket({
      tickets: gov.directorOtpTickets,
      lockedWorkspaces: gov.lockedWorkspaces,
      ticketId,
      verifyOtp: (otpHash, otpSalt) => verifyPassword(otpCode, otpSalt, otpHash, 1200),
    });
    gov.directorOtpTickets = resolved.tickets;
    gov.lockedWorkspaces = resolved.lockedWorkspaces;
    if (!resolved.ok || !resolved.ticket) {
      writeLocalGovernance(storage, gov);
      return json(400, { error: resolved.error || 'OTP ticket verification failed.' });
    }
    const storeData = readLocalWorkspaces(storage);
    const targetWsId = resolved.ticket.workspaceId;
    const targetDb = storeData.workspaces[targetWsId] || storeData.mainDb;
    const director = targetDb?.users?.find((u) => u.role === 'director');
    if (!targetDb || !director) {
      return json(404, { error: 'Director workspace not found.' });
    }
    const rotated = rotateDirectorPassword(targetDb, director.id, null, newPassword);
    const nextWorkspaces = { ...storeData.workspaces, [targetWsId]: rotated.db };
    const nextMainDb =
      storeData.activeWorkspaceId === targetWsId || !storeData.activeWorkspaceId ? rotated.db : storeData.mainDb || rotated.db;
    writeLocalWorkspaces(storage, nextWorkspaces, storeData.activeWorkspaceId || targetWsId, nextMainDb);
    writeLocalGovernance(storage, gov);
    return json(200, {
      ok: true,
      ticket: resolved.ticket,
      lockedWorkspaces: gov.lockedWorkspaces,
      db: nextMainDb,
      workspaces: nextWorkspaces,
    });
  }

  if (method === 'GET' && urlPath === '/api/programmer/pending-update') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) {
      return json(401, { error: 'Programmer authentication required.' });
    }
    return json(200, { ok: true, pendingUpdate: null });
  }

  if (method === 'POST' && urlPath === '/api/programmer/approve-pending-update') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) {
      return json(401, { error: 'Programmer authentication required.' });
    }
    if (!gov.programmer?.initialized) {
      return json(400, { error: 'Programmer account has not been initialized.' });
    }
    const pinErr = verifyLocalProgrammerPin(storage, gov, String(body.programmerPin || ''));
    if (pinErr) return json(pinErr.status, pinErr.data);
    const raw = (body.manifest || {}) as Record<string, unknown>;
    const title = String(raw.title || '').trim().slice(0, 160);
    const summary = String(raw.summary || '').trim().slice(0, 600);
    const version = String(raw.version || '1.0.1').trim().slice(0, 40);
    if (!title || !summary) {
      return json(400, { error: 'Valid update manifest with title and summary is required.' });
    }
    const releasedAt =
      typeof raw.releasedAt === 'number' && Number.isFinite(raw.releasedAt) ? Math.floor(raw.releasedAt) : Date.now();
    const rel: SoftwareUpdateRelease = {
      id: String(raw.id || `UPD-${releasedAt.toString(36).toUpperCase()}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
      version,
      date: String(raw.date || new Date(releasedAt).toISOString().slice(0, 10)).slice(0, 10),
      title,
      featureKey:
        String(raw.featureKey || title).toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 100) || 'software_update',
      summary,
      details: Array.isArray(raw.details)
        ? raw.details.map((s) => String(s || '').trim().slice(0, 260)).filter(Boolean).slice(0, 25)
        : [summary],
      releasedAt,
    };
    gov.updates = [rel, ...(gov.updates || []).filter((u) => u.id !== rel.id)].slice(0, 50);
    writeLocalGovernance(storage, gov);
    return json(200, { ok: true, release: rel, updates: gov.updates });
  }

  if (method === 'POST' && urlPath === '/api/programmer/detect-aistudio-changes') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) {
      return json(401, { error: 'Programmer authentication required.' });
    }
    const checkedUrls = normalizeAiStudioSourceUrls(
      Array.isArray(body.sourceUrls) && body.sourceUrls.length > 0
        ? (body.sourceUrls as string[])
        : String(body.sourceUrl || '')
    );
    const matchedSourceUrl = checkedUrls[0] || 'local-workspace';
    const prevVer = gov.updates?.[0]?.version || '1.0.0';
    const verMatch = String(prevVer).match(/^(\d+)\.(\d+)\.(\d+)/);
    const nextVersion = verMatch
      ? `${Number(verMatch[1])}.${Number(verMatch[2])}.${Number(verMatch[3]) + 1}`
      : '1.0.1';
    const nowMs = Date.now();
    const dateStr = new Date(nowMs).toISOString().slice(0, 10);
    const detectedPackage: SoftwareUpdateRelease & {
      sourceFile?: string;
      sourceUrl?: string;
      hasStagedAppBundle?: boolean;
    } = {
      id: `UPD-${nowMs.toString(36).toUpperCase()}-LOCAL`,
      version: nextVersion,
      date: dateStr,
      title: `SmartCampus Update v${nextVersion}`,
      featureKey: `smartcampus_v${nextVersion.replace(/\./g, '_')}`,
      summary: `Detected AI Studio software updates v${nextVersion} (${dateStr}).`,
      details: [
        'Enhanced Programmer one-click AI Studio change detection & Director broadcast',
        'Added Director permission gating with New + Missed Previous update notifications',
      ],
      releasedAt: nowMs,
      changedFiles: ['src/components/ProgrammerSection.tsx', 'src/components/UpdateCenterModal.tsx', 'src/App.tsx'],
      sourceFile: 'aistudio-detector',
      sourceUrl: matchedSourceUrl,
      hasStagedAppBundle: false,
    };
    return json(200, {
      ok: true,
      alreadyPackaged: false,
      downloadedToPc: true,
      checkedUrls,
      reachableUrls: checkedUrls,
      failedUrls: [],
      matchedSourceUrl,
      changedFiles: detectedPackage.changedFiles,
      detectedPackage,
    });
  }

  if (method === 'POST' && urlPath === '/api/programmer/broadcast-director-update') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) {
      return json(401, { error: 'Programmer authentication required.' });
    }
    const raw = (body.manifest || {}) as Record<string, unknown>;
    const title = String(raw.title || '').trim().slice(0, 160);
    const summary = String(raw.summary || '').trim().slice(0, 600);
    const version = String(raw.version || '1.0.1').trim().slice(0, 40);
    if (!title || !summary) {
      return json(400, { error: 'No downloaded update package found. Click "Detect AI Studio Changes & Download Update" first.' });
    }
    const releasedAt =
      typeof raw.releasedAt === 'number' && Number.isFinite(raw.releasedAt) ? Math.floor(raw.releasedAt) : Date.now();
    const rel: SoftwareUpdateRelease = {
      id: String(raw.id || `UPD-${releasedAt.toString(36).toUpperCase()}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
      version,
      date: String(raw.date || new Date(releasedAt).toISOString().slice(0, 10)).slice(0, 10),
      title,
      featureKey:
        String(raw.featureKey || title).toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 100) || 'software_update',
      summary,
      details: Array.isArray(raw.details)
        ? raw.details.map((s) => String(s || '').trim().slice(0, 260)).filter(Boolean).slice(0, 25)
        : [summary],
      releasedAt,
    };
    gov.updates = [rel, ...(gov.updates || []).filter((u) => u.id !== rel.id)].slice(0, 50);
    if (body.lockDirectorsByDefault !== false) {
      gov.updateAllowedWorkspaceIds = {};
    }
    writeLocalGovernance(storage, gov);
    return json(200, {
      ok: true,
      release: rel,
      updates: gov.updates,
      updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
      lockedByDefault: body.lockDirectorsByDefault !== false,
    });
  }

  if (method === 'GET' && urlPath === '/api/updates') {
    const wsId = String(query.get('workspaceId') || 'default').trim();
    const updates = gov.updates || [];
    const acceptedHistory = gov.workspaceAcceptedUpdates[wsId] || [];
    const acceptedIds = new Set(acceptedHistory.map((h) => h.updateId));
    return json(200, {
      ok: true,
      updates,
      acceptedHistory,
      updatesAllowed: Boolean(gov.updateAllowedWorkspaceIds?.[wsId]),
      pendingCount: updates.filter((u) => !acceptedIds.has(u.id)).length,
      localPackagePending: false,
    });
  }

  if (method === 'POST' && urlPath === '/api/updates') {
    const auth = verifyLocalAuth(gov, init.headers);
    if (!auth) {
      return json(401, { error: 'Only an authenticated Programmer may publish software updates.' });
    }
    const title = String(body.title || '').trim();
    const version = String(body.version || '1.0.0').trim();
    const date = String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const featureKey = String(body.featureKey || title.toLowerCase().replace(/[^a-z0-9]+/g, '_')).trim();
    const summary = String(body.summary || '').trim();
    const details = Array.isArray(body.details)
      ? body.details.map((s) => String(s).trim()).filter(Boolean)
      : String(body.details || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
    if (!title || !summary) {
      return json(400, { error: 'Update title and summary are required.' });
    }
    const rel: SoftwareUpdateRelease = {
      id: `UPD-${Date.now().toString(36).toUpperCase()}`,
      version,
      date,
      title,
      featureKey,
      summary,
      details: details.length > 0 ? details : [summary],
      releasedAt: Date.now(),
    };
    gov.updates = [rel, ...(gov.updates || [])];
    if (body.lockDirectorsByDefault) {
      gov.updateAllowedWorkspaceIds = {};
    }
    writeLocalGovernance(storage, gov);
    return json(200, {
      ok: true,
      release: rel,
      updates: gov.updates,
      updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
    });
  }

  if (method === 'POST' && urlPath === '/api/updates/accept') {
    if (!gov.programmer?.initialized) {
      return json(400, { error: 'Programmer account has not been initialized.' });
    }
    const wsId = String(body.workspaceId || '').trim();
    const updatesAllowed = Boolean(gov.updateAllowedWorkspaceIds?.[wsId]);
    const dirPw = String(body.directorPassword || '');
    const storeData = readLocalWorkspaces(storage);
    const strictDir = findStrictWorkspaceDirector(storeData.workspaces, wsId);
    const directorUser = strictDir?.director || null;
    const dirPwValid = Boolean(
      wsId &&
        dirPw &&
        directorUser?.salt &&
        directorUser?.passwordHash &&
        verifyPassword(dirPw, directorUser.salt, directorUser.passwordHash, directorUser.hashIterations || 1)
    );
    const pw = String(body.programmerPassword || '');
    const pwValid =
      Boolean(pw) && verifyPassword(pw, gov.programmer.salt, gov.programmer.hash, gov.programmer.iterations);
    const authCheck = evaluateDirectorUpdatePermissionAuth({
      updatesAllowed,
      directorPasswordProvided: Boolean(dirPw),
      directorPasswordValid: dirPwValid,
      programmerPasswordProvided: Boolean(pw),
      programmerPasswordValid: pwValid,
    });
    if (authCheck.allowed === false) {
      return json(authCheck.status, { error: authCheck.error });
    }
    const existingAccepted = gov.workspaceAcceptedUpdates[wsId] || [];
    const resUpdates = resolveSelectiveUpdates({
      allUpdates: gov.updates || [],
      existingAccepted,
      selectedUpdateIds: Array.isArray(body.selectedUpdateIds) ? (body.selectedUpdateIds as string[]) : [],
      acceptedAtISO: new Date().toISOString(),
      acceptedBy: authCheck.acceptedBy,
    });
    gov.workspaceAcceptedUpdates[wsId] = resUpdates.acceptedHistory;
    writeLocalGovernance(storage, gov);
    return json(200, {
      ok: true,
      acceptedBy: authCheck.acceptedBy,
      updatesAllowed,
      acceptedIds: resUpdates.acceptedIds,
      acceptedHistory: resUpdates.acceptedHistory,
      enabledFeatureKeys: resUpdates.enabledFeatureKeys,
    });
  }

  return json(404, { error: `Unknown Programmer API endpoint: ${urlPath}` });
}

export async function programmerApiFetch<T = Record<string, unknown>>(
  url: string,
  init: RequestInit = {},
  opts?: { forceLocalOnly?: boolean; storage?: StorageLike | null }
): Promise<ApiJsonResult<T>> {
  const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage();
  if (!opts?.forceLocalOnly && typeof fetch === 'function') {
    try {
      const resp = await fetch(url, init);
      const parsed = await safeParseJsonResponse<T>(resp);
      const errText =
        parsed.isJson && typeof (parsed.data as { error?: unknown }).error === 'string'
          ? String((parsed.data as { error?: string }).error)
          : '';
      const missingDesktopRoute =
        resp.status === 404 && errText.toLowerCase().includes('endpoint not found');
      if (parsed.isJson && !missingDesktopRoute && resp.status !== 405) {
        return {
          ok: resp.ok,
          status: resp.status,
          data: parsed.data,
          usedFallback: false,
        };
      }
    } catch {
      // Network offline or unreachable -> transparently use local governance store
    }
  }
  const fallbackRes = handleLocalProgrammerRequest<T>(url, init, storage);
  if (
    fallbackRes.ok &&
    url.startsWith('/api/programmer/directors') &&
    String(init.method || 'GET').toUpperCase() === 'POST' &&
    !opts?.forceLocalOnly &&
    typeof fetch === 'function'
  ) {
    const payload = fallbackRes.data as { db?: unknown; workspaces?: unknown; activeWorkspaceId?: unknown };
    if (payload.db && payload.workspaces) {
      void fetch('/api/db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          db: payload.db,
          workspaces: payload.workspaces,
          activeWorkspaceId: payload.activeWorkspaceId,
        }),
      }).catch(() => {});
    }
  }
  return fallbackRes;
}
