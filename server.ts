import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import crypto from 'crypto';
import { GoogleGenAI, Modality, ThinkingLevel, type LiveServerMessage } from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  buildTotpOtpAuthUri,
  directorPhonesMatch,
  generateBase32Secret,
  maskDirectorPhone,
  sanitizeNtfyTopic,
  sanitizeTelegramConfig,
  verifyTotpCode,
} from './src/utils/directorOtp.ts';
import {
  createSalt,
  deriveVaultKey,
  evaluatePasswordStrength,
  hashPassword,
  verifyPassword,
} from './src/utils/crypto.ts';
import type { AcademyDB, InstitutionLevel } from './src/types/academy.ts';
import { buildOfflineVaultModel, buildXlsxUint8Array } from './src/utils/exportRestore.ts';
import {
  type AgileEncryptedPackageSession,
  buildStandaloneDirectorVaultHtml,
  createAgileEncryptionSession,
  createPortalEncryptionBundle,
  encryptXlsxWithSession,
  type PortalEncryptionBundle,
} from './src/utils/xlsxOffcrypto.ts';
import {
  createSecurityEvent,
  createSeedDB,
  getDefaultClassesForInstitutionLevel,
  INSTITUTION_LEVEL_META,
  registerDirectorMasterAccount,
  rotateDirectorPassword,
} from './src/utils/academyLogic.ts';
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
} from './src/utils/programmerGovernance.ts';
import {
  emptyPinAttemptState,
  evaluatePinCooldown,
  formatPinCooldownLabel,
  isValidFourDigitPin,
  type PinAttemptState,
  recordPinAttemptFailure,
  validatePinSetupInput,
} from './src/utils/programmerPin.ts';
import {
  findStrictWorkspaceDirector,
  isSafeRemoteUpdateUrl,
  normalizeAiStudioSourceUrls,
  selectNewestRemoteCandidate,
} from './src/utils/multiChatUpdates.ts';
import {
  detectWorkspaceSourceChanges,
  getSharedUpdateDirectories,
  resolveUpdateOutputTargets,
  stageDistBundleToDirs,
  writeManifestToTargets,
} from './scripts/build-update-core.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const EXPORTS_DIR = path.resolve(__dirname, 'exports');
const LIVE_EXCEL_FILENAME = 'BFA_Academy_Database.xlsx';
const SHARED_DB_FILENAME = 'bfa-academy-db.json';
const OTP_SECRETS_FILENAME = 'bfa-otp-secrets.json';
const GOVERNANCE_FILENAME = 'bfa-programmer-governance.json';

function resolveGovernancePath(): string {
  const targetPath = path.resolve(EXPORTS_DIR, GOVERNANCE_FILENAME);
  if (!targetPath.startsWith(EXPORTS_DIR + path.sep)) {
    throw new Error('Invalid governance storage path.');
  }
  return targetPath;
}

interface StoredProgrammerProfile {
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
  authorizedDevices: Array<{ deviceId: string; label: string; addedAt: string }>;
  allowAnyDevicePasswordLogin?: boolean;
  ownerEmailVerifiedAt?: string;
  pinSalt?: string;
  pinHash?: string;
  pinIterations?: number;
  pinUpdatedAt?: string;
  biometricProfile?: AcademyDB['biometricProfiles'][number] | null;
  updatedAt: string;
}

interface EncryptedPasswordBlob {
  iv: string;
  tag: string;
  cipher: string;
  updatedAt: string;
}

interface GovernanceStore {
  programmer: StoredProgrammerProfile | null;
  disabledWorkspaceIds: Record<string, boolean>;
  updateAllowedWorkspaceIds: Record<string, boolean>;
  lockedWorkspaces: Record<string, WorkspaceLockEntry>;
  directorOtpTickets: StoredDirectorOtpTicket[];
  failedAttemptsTracker: FailedAttemptTrackState;
  pinAttemptState?: PinAttemptState;
  directorPasswordVault: Record<string, EncryptedPasswordBlob>;
  activeSessions?: Record<string, { deviceId: string; mode: 'owner-device' | 'dual-gate' | 'login'; createdAt: number; expiresAt: number }>;
  updates: Array<{
    id: string;
    version: string;
    date: string;
    title: string;
    featureKey: string;
    summary: string;
    details: string[];
    releasedAt: number;
    sourceHash?: string;
  }>;
  approvedSourceHashes: string[];
  workspaceAcceptedUpdates: Record<
    string,
    Array<{
      updateId: string;
      version: string;
      title: string;
      featureKey: string;
      date: string;
      acceptedAt: string;
      acceptedBy?: 'programmer-password' | 'updates-allowed' | 'director-password';
    }>
  >;
  parentAlertBatches: Array<{
    batchId: string;
    date: string;
    totalQueued: number;
    channelSummary: string;
    createdAt: number;
  }>;
}

function emptyGovernanceStore(): GovernanceStore {
  return {
    programmer: null,
    disabledWorkspaceIds: {},
    updateAllowedWorkspaceIds: {},
    lockedWorkspaces: {},
    directorOtpTickets: [],
    failedAttemptsTracker: { countByKey: {}, alerts: [] },
    pinAttemptState: emptyPinAttemptState(),
    directorPasswordVault: {},
    updates: [],
    approvedSourceHashes: [],
    workspaceAcceptedUpdates: {},
    parentAlertBatches: [],
  };
}

function readGovernanceStore(): GovernanceStore {
  const p = resolveGovernancePath();
  if (!fs.existsSync(p)) return emptyGovernanceStore();
  try {
    const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<GovernanceStore>;
    const base = emptyGovernanceStore();
    const store: GovernanceStore = {
      programmer: raw?.programmer || null,
      disabledWorkspaceIds: raw?.disabledWorkspaceIds || base.disabledWorkspaceIds,
      updateAllowedWorkspaceIds:
        raw?.updateAllowedWorkspaceIds && typeof raw.updateAllowedWorkspaceIds === 'object'
          ? raw.updateAllowedWorkspaceIds
          : {},
      lockedWorkspaces: raw?.lockedWorkspaces || base.lockedWorkspaces,
      directorOtpTickets: Array.isArray(raw?.directorOtpTickets) ? raw.directorOtpTickets : [],
      failedAttemptsTracker: raw?.failedAttemptsTracker || base.failedAttemptsTracker,
      pinAttemptState: raw?.pinAttemptState || emptyPinAttemptState(),
      directorPasswordVault:
        raw?.directorPasswordVault && typeof raw.directorPasswordVault === 'object'
          ? raw.directorPasswordVault
          : {},
      activeSessions:
        raw?.activeSessions && typeof raw.activeSessions === 'object'
          ? raw.activeSessions
          : {},
      updates: Array.isArray(raw?.updates) ? raw.updates : [],
      approvedSourceHashes: Array.isArray(raw?.approvedSourceHashes) ? raw.approvedSourceHashes : [],
      workspaceAcceptedUpdates: raw?.workspaceAcceptedUpdates || {},
      parentAlertBatches: Array.isArray(raw?.parentAlertBatches) ? raw.parentAlertBatches : [],
    };
    const pruned = pruneAndAutoUnlockExpiredTickets({
      tickets: store.directorOtpTickets,
      lockedWorkspaces: store.lockedWorkspaces,
    });
    if (pruned.autoUnlockedWorkspaceIds.length > 0) {
      store.directorOtpTickets = pruned.tickets;
      store.lockedWorkspaces = pruned.lockedWorkspaces;
      writeGovernanceStore(store);
    }
    return store;
  } catch {
    return emptyGovernanceStore();
  }
}

function writeGovernanceStore(store: GovernanceStore): void {
  const p = resolveGovernancePath();
  const dir = path.dirname(p);
  const content = JSON.stringify(store, null, 2);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${p}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, p);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup failure
    }
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENOENT' || code === 'EPERM' || code === 'EBUSY' || code === 'EACCES' || code === 'EXDEV') {
      fs.writeFileSync(p, content, { encoding: 'utf8', mode: 0o600 });
      return;
    }
    throw err;
  }
}

// Persistent 256-bit runtime encryption key for recoverable Director passwords (prefers env var; mode-0600 local key file fallback, never hardcoded)
let cachedDirectorVaultKey: Buffer | null = null;
function getDirectorVaultKey(): Buffer {
  if (cachedDirectorVaultKey) return cachedDirectorVaultKey;
  const envSecret = String(process.env.BFA_DIRECTOR_VAULT_KEY || '').trim();
  let sourceSecret = envSecret;
  if (!sourceSecret) {
    const keyDir = path.dirname(resolveGovernancePath());
    const keyPath = path.resolve(keyDir, '.bfa-vault.key');
    try {
      if (fs.existsSync(keyPath)) {
        sourceSecret = fs.readFileSync(keyPath, 'utf8').trim();
      }
      if (!sourceSecret || sourceSecret.length < 32) {
        sourceSecret = crypto.randomBytes(32).toString('hex');
        fs.mkdirSync(keyDir, { recursive: true });
        fs.writeFileSync(keyPath, sourceSecret, { encoding: 'utf8', mode: 0o600 });
      }
    } catch {
      sourceSecret = crypto.randomBytes(32).toString('hex');
    }
  }
  cachedDirectorVaultKey = crypto.scryptSync(sourceSecret, 'bfa-dir-vault-v1', 32);
  return cachedDirectorVaultKey;
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function encryptDirectorPassword(plain: string): EncryptedPasswordBlob {
  const key = getDirectorVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    cipher: encrypted.toString('base64'),
    updatedAt: new Date().toISOString(),
  };
}

function decryptDirectorPassword(blob: EncryptedPasswordBlob | undefined): string | null {
  if (!blob || !blob.iv || !blob.tag || !blob.cipher) return null;
  try {
    const key = getDirectorVaultKey();
    const iv = Buffer.from(blob.iv, 'base64');
    const tag = Buffer.from(blob.tag, 'base64');
    const enc = Buffer.from(blob.cipher, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(enc), decipher.final()]);
    return out.toString('utf8');
  } catch {
    return null;
  }
}

interface ProgrammerSessionEntry {
  token: string;
  deviceId: string;
  mode: 'owner-device' | 'dual-gate' | 'login';
  createdAt: number;
  expiresAt: number;
}

const programmerSessions = new Map<string, ProgrammerSessionEntry>();
const programmerOtpChallenges = new Map<
  string,
  { id: string; salt: string; hashHex: string; expiresAt: number; attempts: number; consumed: boolean; otpPreview: string }
>();

function issueProgrammerToken(deviceId: string, mode: ProgrammerSessionEntry['mode']): string {
  const now = Date.now();
  for (const [k, v] of programmerSessions.entries()) {
    if (now > v.expiresAt) programmerSessions.delete(k);
  }
  const token = crypto.randomBytes(32).toString('hex');
  const entry: ProgrammerSessionEntry = {
    token,
    deviceId,
    mode,
    createdAt: now,
    expiresAt: now + 12 * 60 * 60 * 1000,
  };
  programmerSessions.set(token, entry);
  // Persist ONLY SHA-256 hash of session token (never raw bearer token) so active sessions survive restarts
  try {
    const gov = readGovernanceStore();
    const nextSessions: NonNullable<GovernanceStore['activeSessions']> = {};
    for (const [hk, hv] of Object.entries(gov.activeSessions || {})) {
      if (hv && hv.expiresAt > now) nextSessions[hk] = hv;
    }
    nextSessions[hashSessionToken(token)] = {
      deviceId,
      mode,
      createdAt: entry.createdAt,
      expiresAt: entry.expiresAt,
    };
    gov.activeSessions = nextSessions;
    writeGovernanceStore(gov);
  } catch {
    // non-fatal
  }
  return token;
}

function verifyProgrammerAuthHeader(req: express.Request): ProgrammerSessionEntry | null {
  const hdr = String(req.headers.authorization || '');
  const match = hdr.match(/^Bearer\s+([a-f0-9]{32,128})$/i);
  if (!match) return null;
  const rawToken = match[1];
  const now = Date.now();
  const entry = programmerSessions.get(rawToken);
  if (entry) {
    if (now > entry.expiresAt) {
      programmerSessions.delete(rawToken);
      return null;
    }
    return entry;
  }
  // Fallback to persisted hashed session entry across restarts
  try {
    const gov = readGovernanceStore();
    const persisted = gov.activeSessions?.[hashSessionToken(rawToken)];
    if (persisted && persisted.expiresAt > now) {
      const restored: ProgrammerSessionEntry = {
        token: rawToken,
        deviceId: persisted.deviceId,
        mode: persisted.mode,
        createdAt: persisted.createdAt,
        expiresAt: persisted.expiresAt,
      };
      programmerSessions.set(rawToken, restored);
      return restored;
    }
  } catch {
    // ignore
  }
  return null;
}

async function dispatchProgrammerAlert(
  prog: StoredProgrammerProfile | null,
  title: string,
  message: string
): Promise<{ channelSummary: string; delivered: boolean }> {
  const channels: string[] = ['Programmer Console'];
  let externalOk = false;
  if (prog?.ntfyTopic) {
    const safeTopic = sanitizeNtfyTopic(prog.ntfyTopic);
    if (safeTopic) {
      try {
        const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(safeTopic)}`, {
          method: 'POST',
          headers: { Title: title, Priority: 'urgent', Tags: 'rotating_light,shield' },
          body: message,
          signal: AbortSignal.timeout(5000),
        });
        if (resp.ok) {
          channels.push('ntfy Push');
          externalOk = true;
        }
      } catch {
        // non-fatal
      }
    }
  }
  if (prog?.telegramBotToken && prog?.telegramChatId) {
    const checked = sanitizeTelegramConfig(prog.telegramBotToken, prog.telegramChatId);
    if (checked.ok && checked.botToken && checked.chatId) {
      try {
        const resp = await fetch(`https://api.telegram.org/bot${checked.botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: checked.chatId,
            text: `🚨 ${title}\n${message}`,
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (resp.ok) {
          channels.push('Telegram');
          externalOk = true;
        }
      } catch {
        // non-fatal
      }
    }
  }
  console.log(`[BFA PROGRAMMER ALERT] ${title} | Phone=${maskDirectorPhone(prog?.phone || '')} | ${message}`);
  return { channelSummary: channels.join(' + '), delivered: externalOk || true };
}

function getAllWorkspacesMap(record: StoredDbRecord | null): Record<string, AcademyDB> {
  if (!record) return {};
  const map: Record<string, AcademyDB> = {};
  if (record.workspaces && typeof record.workspaces === 'object') {
    for (const [k, v] of Object.entries(record.workspaces)) {
      if (v && typeof v === 'object') map[k] = v as unknown as AcademyDB;
    }
  }
  if (Object.keys(map).length === 0 && record.db && typeof record.db === 'object') {
    map[record.activeWorkspaceId || 'default'] = record.db as unknown as AcademyDB;
  } else if (record.activeWorkspaceId && record.db) {
    map[record.activeWorkspaceId] = record.db as unknown as AcademyDB;
  }
  return map;
}

function buildPublicProgrammerStatus(gov: GovernanceStore, deviceId: string) {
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

async function verifyProgrammerQuickPinOrRespond(
  gov: GovernanceStore,
  pinRaw: string,
  res: express.Response,
  actionLabel: string
): Promise<boolean> {
  if (!gov.programmer?.pinHash || !gov.programmer?.pinSalt) {
    res.status(428).json({
      error: 'Set up your 4-digit Programmer PIN first before using this action.',
      pinSetupRequired: true,
    });
    return false;
  }
  const cd = evaluatePinCooldown(gov.pinAttemptState);
  if (cd.locked) {
    res.status(429).json({
      error: `Too many wrong 4-digit PIN attempts. Try again in ${formatPinCooldownLabel(cd.remainingSeconds)}.`,
      retryAfterSeconds: cd.remainingSeconds,
    });
    return false;
  }
  const pin = String(pinRaw || '').trim();
  const ok =
    isValidFourDigitPin(pin) &&
    verifyPassword(pin, gov.programmer.pinSalt, gov.programmer.pinHash, gov.programmer.pinIterations || 1500);
  if (!ok) {
    const fail = recordPinAttemptFailure(gov.pinAttemptState);
    gov.pinAttemptState = fail.nextState;
    writeGovernanceStore(gov);
    if (fail.justLocked) {
      await dispatchProgrammerAlert(
        gov.programmer,
        '5x Wrong Programmer 4-Digit PIN',
        `Programmer 4-digit PIN was locked for 5 minutes after 5 failed attempts (${actionLabel}).`
      );
      res.status(429).json({
        error: 'Incorrect 4-digit PIN. Locked for 5 minutes after 5 failed attempts.',
        retryAfterSeconds: Math.ceil((fail.lockedUntil - Date.now()) / 1000),
      });
      return false;
    }
    res.status(401).json({
      error: `Incorrect 4-digit Programmer PIN. ${fail.attemptsRemaining} attempt(s) remaining.`,
      attemptsRemaining: fail.attemptsRemaining,
    });
    return false;
  }
  if (gov.pinAttemptState && (gov.pinAttemptState.failedCount > 0 || gov.pinAttemptState.lockedUntil > 0)) {
    gov.pinAttemptState = emptyPinAttemptState();
    writeGovernanceStore(gov);
  }
  return true;
}

function resolveConfinedExportPath(): string {
  const targetPath = path.resolve(EXPORTS_DIR, LIVE_EXCEL_FILENAME);
  if (!targetPath.startsWith(EXPORTS_DIR + path.sep)) {
    throw new Error('Invalid export destination path.');
  }
  return targetPath;
}

function resolveSharedDbPath(): string {
  const targetPath = path.resolve(EXPORTS_DIR, SHARED_DB_FILENAME);
  if (!targetPath.startsWith(EXPORTS_DIR + path.sep)) {
    throw new Error('Invalid shared database path.');
  }
  return targetPath;
}

function resolveOtpSecretsPath(): string {
  const targetPath = path.resolve(EXPORTS_DIR, OTP_SECRETS_FILENAME);
  if (!targetPath.startsWith(EXPORTS_DIR + path.sep)) {
    throw new Error('Invalid OTP secrets path.');
  }
  return targetPath;
}

const EXTERNAL_VAULT_META_PATH = path.join(os.homedir(), '.bfa-academy-director-vault.json');
const DEFAULT_DIRECTOR_VAULT_DIR = path.join(os.homedir(), 'Documents', 'BFA Director Vault');
const VAULT_XLSX_FILENAME = 'BFA_Director_Vault.xlsx';
const VAULT_PORTAL_FILENAME = 'BFA_Director_Vault_Portal.html';

interface DirectorVaultServerConfig {
  enabled: boolean;
  folderPath: string;
  directorUsername: string;
  readOnlyGuard?: boolean;
  session: AgileEncryptedPackageSession;
  portalBundle: PortalEncryptionBundle;
  directorVaultKeyHex: string;
  lastSyncedAt?: string;
  lastSha256?: string;
  sizeBytes?: number;
}

interface WorkspaceOtpSecret {
  directorPhone?: string;
  ntfyTopic?: string;
  telegramBotToken?: string;
  telegramChatId?: string;
  totpSecret?: string;
  vault?: DirectorVaultServerConfig;
  updatedAt: string;
}

function readOtpSecretsMap(): Record<string, WorkspaceOtpSecret> {
  const p = resolveOtpSecretsPath();
  if (!fs.existsSync(p)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, WorkspaceOtpSecret>) : {};
  } catch {
    return {};
  }
}

function writeOtpSecretsMap(next: Record<string, WorkspaceOtpSecret>): void {
  const p = resolveOtpSecretsPath();
  const tmp = `${p}.tmp`;
  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, p);
}

/**
 * Persists non-secret Director Vault folder location in OS user home directory
 * so even uninstalling the app preserves the vault location & Excel/HTML vault files.
 */
function persistExternalVaultFolderMeta(workspaceKey: string, folderPath: string, enabled: boolean): void {
  try {
    let existing: Record<string, { folderPath: string; enabled: boolean; updatedAt: string }> = {};
    if (fs.existsSync(EXTERNAL_VAULT_META_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(EXTERNAL_VAULT_META_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') existing = parsed;
    }
    existing[workspaceKey] = {
      folderPath,
      enabled,
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(EXTERNAL_VAULT_META_PATH, JSON.stringify(existing, null, 2), 'utf8');
  } catch {
    // Non-fatal if home directory meta is read-only
  }
}

/**
 * Validates custom OS folder path for Director Vault against path traversal & critical OS system directories.
 */
function validateSafeVaultFolderPath(rawPath: string): { ok: true; resolved: string } | { ok: false; error: string } {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) {
    return { ok: true, resolved: DEFAULT_DIRECTOR_VAULT_DIR };
  }
  if (trimmed.includes('\0')) {
    return { ok: false, error: 'Invalid folder path characters.' };
  }
  const expanded =
    trimmed === '~'
      ? os.homedir()
      : trimmed.startsWith('~/') || trimmed.startsWith('~\\')
      ? path.join(os.homedir(), trimmed.slice(2))
      : trimmed;
  if (!path.isAbsolute(expanded)) {
    return {
      ok: false,
      error: `Enter a full folder path (for example: ${DEFAULT_DIRECTOR_VAULT_DIR}).`,
    };
  }
  const resolved = path.resolve(expanded);
  const parsed = path.parse(resolved);
  if (resolved === parsed.root) {
    return { ok: false, error: 'Cannot place the encrypted vault directly at drive root. Choose a subfolder.' };
  }
  const forbiddenDirs = [
    '/etc',
    '/bin',
    '/sbin',
    '/usr',
    '/lib',
    '/lib64',
    '/boot',
    '/dev',
    '/proc',
    '/sys',
    '/System',
    '/Library',
    'C:\\Windows',
    'C:\\Program Files',
    'C:\\Program Files (x86)',
    path.resolve(__dirname, 'node_modules'),
    path.resolve(__dirname, '.git'),
  ];
  const norm = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  for (const dir of forbiddenDirs) {
    const fNorm = process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir);
    if (norm === fNorm || norm.startsWith(fNorm + path.sep)) {
      return { ok: false, error: 'Cannot save Academy vault inside system or dependency directories.' };
    }
  }
  return { ok: true, resolved };
}

function resolveVaultFileInsideDir(folderPath: string, fileName: string): string {
  const base = path.resolve(folderPath);
  const target = path.resolve(base, fileName);
  if (!target.startsWith(base + path.sep)) {
    throw new Error('Invalid vault file path.');
  }
  return target;
}

function maskVaultUsername(uname: string): string {
  const s = String(uname || '').trim();
  if (!s) return '';
  if (s.length <= 2) return `${s[0]}*`;
  return `${s.slice(0, 2)}${'*'.repeat(Math.min(6, Math.max(2, s.length - 3)))}${s.slice(-1)}`;
}

async function writeEncryptedDirectorVaultFiles(
  workspaceKey: string,
  dbObj: Record<string, unknown>,
  vaultCfg: DirectorVaultServerConfig
): Promise<{
  xlsxPath: string;
  portalPath: string;
  sha256: string;
  sizeBytes: number;
  updatedAt: string;
}> {
  const baseDir = path.resolve(vaultCfg.folderPath);
  fs.mkdirSync(baseDir, { recursive: true });
  const xlsxTarget = resolveVaultFileInsideDir(baseDir, VAULT_XLSX_FILENAME);
  const portalTarget = resolveVaultFileInsideDir(baseDir, VAULT_PORTAL_FILENAME);

  const dbTyped = dbObj as unknown as AcademyDB;
  const plainXlsx = buildXlsxUint8Array(dbTyped, true, {
    directorVaultKey: vaultCfg.directorVaultKeyHex,
    includeSecuritySheets: true,
    sheetProtectionAttr: vaultCfg.session.sheetProtectionAttr,
    workbookProtectionAttr: vaultCfg.session.workbookProtectionAttr,
  });
  const encryptedXlsx = await encryptXlsxWithSession(plainXlsx, vaultCfg.session);
  const portalModel = buildOfflineVaultModel(dbTyped, vaultCfg.directorVaultKeyHex);
  const portalHtml = await buildStandaloneDirectorVaultHtml(portalModel, vaultCfg.portalBundle);

  // Temporarily allow write if Read-Only tamper guard is active on files
  for (const f of [xlsxTarget, portalTarget]) {
    try {
      if (fs.existsSync(f)) fs.chmodSync(f, 0o644);
    } catch {
      // ignore chmod failures on filesystems without POSIX permissions
    }
  }

  const xlsxTmp = `${xlsxTarget}.tmp`;
  const portalTmp = `${portalTarget}.tmp`;
  fs.writeFileSync(xlsxTmp, Buffer.from(encryptedXlsx));
  fs.renameSync(xlsxTmp, xlsxTarget);
  fs.writeFileSync(portalTmp, portalHtml, 'utf8');
  fs.renameSync(portalTmp, portalTarget);

  if (vaultCfg.readOnlyGuard) {
    for (const f of [xlsxTarget, portalTarget]) {
      try {
        fs.chmodSync(f, 0o444);
      } catch {
        // ignore chmod failures
      }
    }
  }

  const sha256 = crypto.createHash('sha256').update(encryptedXlsx).digest('hex');
  const updatedAt = new Date().toISOString();

  // Persist non-secret sync receipt on vault record
  const secrets = readOtpSecretsMap();
  if (secrets[workspaceKey]?.vault) {
    secrets[workspaceKey].vault = {
      ...secrets[workspaceKey].vault!,
      lastSyncedAt: updatedAt,
      lastSha256: sha256,
      sizeBytes: encryptedXlsx.byteLength,
    };
    secrets[workspaceKey].updatedAt = updatedAt;
    writeOtpSecretsMap(secrets);
  }
  persistExternalVaultFolderMeta(workspaceKey, baseDir, true);

  return {
    xlsxPath: xlsxTarget,
    portalPath: portalTarget,
    sha256,
    sizeBytes: encryptedXlsx.byteLength,
    updatedAt,
  };
}

const vaultSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();
const vaultSyncInFlight = new Map<string, boolean>();
const vaultAuthRateLimits = new Map<string, { windowStart: number; count: number }>();

function scheduleBackgroundVaultSync(workspaceKey: string, dbObj: Record<string, unknown>): void {
  const secrets = readOtpSecretsMap();
  const cfg = secrets[workspaceKey]?.vault || secrets['default']?.vault;
  const activeKey = secrets[workspaceKey]?.vault ? workspaceKey : 'default';
  if (!cfg?.enabled) return;

  const existingTimer = vaultSyncTimers.get(activeKey);
  if (existingTimer) clearTimeout(existingTimer);

  const timer = setTimeout(async () => {
    vaultSyncTimers.delete(activeKey);
    if (vaultSyncInFlight.get(activeKey)) return;
    vaultSyncInFlight.set(activeKey, true);
    try {
      const latestSecrets = readOtpSecretsMap();
      const latestCfg = latestSecrets[activeKey]?.vault;
      if (latestCfg?.enabled) {
        await writeEncryptedDirectorVaultFiles(activeKey, dbObj, latestCfg);
      }
    } catch (err) {
      console.error('[BFA VAULT SYNC ERROR]', err instanceof Error ? err.message : String(err));
    } finally {
      vaultSyncInFlight.set(activeKey, false);
    }
  }, 220);
  vaultSyncTimers.set(activeKey, timer);
}

interface ServerOtpChallenge {
  id: string;
  workspaceKey: string;
  salt: string;
  hashHex: string;
  maskedPhone: string;
  expiresAt: number;
  attempts: number;
  maxAttempts: number;
  consumed: boolean;
}

const otpChallenges = new Map<string, ServerOtpChallenge>();
const otpRateLimits = new Map<string, { lastSentAt: number; windowStart: number; count: number }>();

function pruneExpiredOtpChallenges(): void {
  const now = Date.now();
  for (const [id, ch] of otpChallenges.entries()) {
    if (now > ch.expiresAt + 60_000 || ch.consumed) {
      otpChallenges.delete(id);
    }
  }
}

interface StoredUser {
  id?: string;
  username?: string;
  name?: string;
  role?: string;
  phone?: string;
  salt?: string;
  passwordHash?: string;
  hashIterations?: number;
  updatedAt?: string;
}

interface StoredDbObj {
  users?: StoredUser[];
  securityConfig?: Record<string, unknown>;
  securityLogs?: Array<Record<string, unknown>>;
  autoSettings?: { cc?: string };
}

function findDirectorContext(record: StoredDbRecord | null, requestedWorkspaceId?: string): {
  workspaceKey: string;
  targetDb: StoredDbObj | null;
  director: StoredUser | null;
  isWorkspaceEntry: boolean;
} {
  if (!record) return { workspaceKey: 'default', targetDb: null, director: null, isWorkspaceEntry: false };
  const reqId = String(requestedWorkspaceId || '').trim();
  const workspaces = (record.workspaces || {}) as Record<string, StoredDbObj>;
  if (reqId && workspaces[reqId] && Array.isArray(workspaces[reqId].users)) {
    const dir = workspaces[reqId].users!.find((u) => u.role === 'director') || null;
    if (dir) return { workspaceKey: reqId, targetDb: workspaces[reqId], director: dir, isWorkspaceEntry: true };
  }
  const mainDb = record.db as StoredDbObj;
  const activeKey = record.activeWorkspaceId || reqId || 'default';
  if (Array.isArray(mainDb?.users)) {
    const dir = mainDb.users.find((u) => u.role === 'director') || null;
    if (dir) {
      return {
        workspaceKey: activeKey,
        targetDb: mainDb,
        director: dir,
        isWorkspaceEntry: Boolean(workspaces[activeKey]),
      };
    }
  }
  for (const [wsId, wsDb] of Object.entries(workspaces)) {
    if (Array.isArray(wsDb?.users)) {
      const dir = wsDb.users.find((u) => u.role === 'director') || null;
      if (dir) return { workspaceKey: wsId, targetDb: wsDb, director: dir, isWorkspaceEntry: true };
    }
  }
  return { workspaceKey: activeKey, targetDb: mainDb || null, director: null, isWorkspaceEntry: false };
}

async function sendNtfyOtp(topic: string, otp: string, academyName: string): Promise<boolean> {
  const safeTopic = sanitizeNtfyTopic(topic);
  if (!safeTopic) return false;
  try {
    const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(safeTopic)}`, {
      method: 'POST',
      headers: {
        Title: `${academyName} Director OTP`,
        Priority: 'urgent',
        Tags: 'key,lock',
      },
      body: `Your ${academyName} Director password reset OTP is: ${otp}\nValid for 5 minutes. Do not share this code with anyone.`,
      signal: AbortSignal.timeout(6000),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function sendTelegramOtp(
  botToken: string,
  chatId: string,
  otp: string,
  academyName: string
): Promise<boolean> {
  const checked = sanitizeTelegramConfig(botToken, chatId);
  if (!checked.ok || !checked.botToken || !checked.chatId) return false;
  try {
    const resp = await fetch(`https://api.telegram.org/bot${checked.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: checked.chatId,
        text: `🔐 ${academyName} Director Password Reset OTP: ${otp}\nValid for 5 minutes. Ignore if you did not request this.`,
      }),
      signal: AbortSignal.timeout(6000),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

interface StoredDbRecord {
  version: number;
  updatedAt: number;
  db: Record<string, unknown>;
  workspaces?: Record<string, unknown>;
  activeWorkspaceId?: string;
}

function readSharedDbRecord(): StoredDbRecord | null {
  const targetPath = resolveSharedDbPath();
  if (!fs.existsSync(targetPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as Partial<StoredDbRecord>;
    if (!parsed || typeof parsed !== 'object' || !parsed.db || typeof parsed.db !== 'object') {
      return null;
    }
    return {
      version: Number(parsed.version) || 1,
      updatedAt: Number(parsed.updatedAt) || Date.now(),
      db: parsed.db,
      workspaces: parsed.workspaces && typeof parsed.workspaces === 'object' ? parsed.workspaces : undefined,
      activeWorkspaceId: typeof parsed.activeWorkspaceId === 'string' ? parsed.activeWorkspaceId : undefined,
    };
  } catch {
    return null;
  }
}

function writeSharedDbRecord(
  dbPayload: unknown,
  workspacesPayload?: unknown,
  activeWorkspaceId?: unknown
): { ok: true; version: number; updatedAt: number } | { ok: false; error: string } {
  if (!dbPayload || typeof dbPayload !== 'object') {
    return { ok: false, error: 'Missing academy database payload.' };
  }
  const candidate = dbPayload as { users?: unknown; securityConfig?: unknown };
  if (!Array.isArray(candidate.users) || !candidate.securityConfig || typeof candidate.securityConfig !== 'object') {
    return { ok: false, error: 'Invalid academy database schema.' };
  }
  const existing = readSharedDbRecord();
  const nextVersion = (existing ? existing.version : 0) + 1;
  const updatedAt = Date.now();
  const targetPath = resolveSharedDbPath();
  const tmpPath = `${targetPath}.tmp`;
  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  const record: StoredDbRecord = {
    version: nextVersion,
    updatedAt,
    db: candidate as Record<string, unknown>,
    ...(workspacesPayload && typeof workspacesPayload === 'object'
      ? { workspaces: workspacesPayload as Record<string, unknown> }
      : existing?.workspaces
      ? { workspaces: existing.workspaces }
      : {}),
    ...(typeof activeWorkspaceId === 'string'
      ? { activeWorkspaceId }
      : existing?.activeWorkspaceId
      ? { activeWorkspaceId: existing.activeWorkspaceId }
      : {}),
  };
  fs.writeFileSync(tmpPath, JSON.stringify(record), 'utf8');
  fs.renameSync(tmpPath, targetPath);
  return { ok: true, version: nextVersion, updatedAt };
}

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();

const aiClient = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// Live API (BidiGenerateContent) requires v1beta (SDK 3.0+ defaults to v1).
const liveAi = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function getGenAI(): GoogleGenAI {
  if (!aiClient) {
    throw new Error('GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
  }
  return aiClient;
}

function extractGeminiError(err: unknown, fallbackMsg: string): { message: string; status: number } {
  let message = err instanceof Error ? err.message : String(err || fallbackMsg);
  let status = message.includes('not configured') ? 503 : 500;
  try {
    const jsonStart = message.indexOf('{');
    const candidate = jsonStart >= 0 ? message.slice(jsonStart) : message;
    const parsed = JSON.parse(candidate) as { error?: { code?: number; message?: string } };
    if (parsed.error?.message) {
      message = parsed.error.message;
      if (parsed.error.code === 429 || parsed.error.code === 503) {
        status = parsed.error.code;
      }
    }
  } catch {
    if (/high demand|unavailable|overloaded|503/i.test(message)) status = 503;
    else if (/429|resource_exhausted|quota/i.test(message)) status = 429;
  }
  return { message, status };
}

function buildRoleSystemInstruction(role: string, userName: string, academyName: string): string {
  const safeName = userName || 'Guest';
  const safeAcademy = academyName || 'SmartCampus';
  switch (role) {
    case 'student':
      return `You are a friendly, encouraging study tutor and voice buddy for ${safeName}, a student at ${safeAcademy}. Explain math, science, English, and exam topics clearly with warm examples suitable for students and kids. Keep spoken answers concise and engaging.`;
    case 'teacher':
      return `You are a knowledgeable teaching assistant for ${safeName}, a teacher at ${safeAcademy}. Help with lesson planning, BISE Swat exam preparation, classroom activities, and clear explanations.`;
    case 'director':
    case 'operator':
      return `You are an executive academic and administrative advisor for ${safeName} (${role}) at ${safeAcademy}. Provide accurate, concise operational, curriculum, and educational policy guidance.`;
    case 'class4':
    case 'bodyguard':
      return `You are a clear, practical campus safety and facility coordination assistant for ${safeName} at ${safeAcademy}. Give brief, actionable answers.`;
    default:
      return `You are a helpful school assistant for ${safeAcademy}. Give clear, concise answers.`;
  }
}

function pickVoiceForRole(role: string): string {
  switch (role) {
    case 'student':
      return 'Puck';
    case 'teacher':
      return 'Kore';
    case 'class4':
    case 'bodyguard':
      return 'Charon';
    default:
      return 'Zephyr';
  }
}

const apiRateWindowMap = new Map<string, { start: number; count: number }>();

function checkApiRateLimit(key: string, maxRequests: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = apiRateWindowMap.get(key);
  if (!entry || now - entry.start >= windowMs) {
    apiRateWindowMap.set(key, { start: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= maxRequests;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Strong HTTP Security Headers (iframe-friendly for AI Studio / Electron preview)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(self), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Global sliding-window rate limiter on write/heavy API endpoints
  app.use('/api', (req, res, next) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE') {
      const ip = String(req.ip || req.socket.remoteAddress || 'local');
      if (!checkApiRateLimit(`write:${ip}`, 180, 60_000)) {
        res.status(429).json({ error: 'Too many requests in a short time. Please wait a few seconds.' });
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'bfa-academy',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      mapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY),
    });
  });

  app.get('/api/lan-info', (req, res) => {
    const urls: string[] = [];
    const interfaces = os.networkInterfaces();
    for (const entries of Object.values(interfaces)) {
      for (const info of entries || []) {
        if (info && info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
          urls.push(`http://${info.address}:${PORT}`);
        }
      }
    }
    urls.sort((a, b) => {
      const score = (u: string) =>
        u.includes('192.168.137.') ? 0 : u.includes('192.168.') ? 1 : u.includes('10.') ? 2 : u.includes('172.') ? 3 : 4;
      return score(a) - score(b);
    });
    const remoteIp = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    const isLoopbackClient = remoteIp === '127.0.0.1' || remoteIp === '::1';
    res.json({
      ok: true,
      port: PORT,
      urls,
      isLoopbackClient,
    });
  });

  const sendGzippedJson = (req: express.Request, res: express.Response, payload: unknown) => {
    const jsonStr = JSON.stringify(payload);
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (jsonStr.length > 1024 && /\bgzip\b/i.test(acceptEnc)) {
      zlib.gzip(jsonStr, (err, compressed) => {
        if (err) {
          res.type('application/json').send(jsonStr);
          return;
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.type('application/json').send(compressed);
      });
      return;
    }
    res.type('application/json').send(jsonStr);
  };

  app.get('/api/db', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const record = readSharedDbRecord();
      if (!record) {
        res.json({ ok: true, exists: false, version: 0 });
        return;
      }
      const sinceVersion = Number(req.query.sinceVersion);
      if (Number.isFinite(sinceVersion) && sinceVersion > 0 && sinceVersion === record.version) {
        res.json({ ok: true, exists: true, unchanged: true, version: record.version });
        return;
      }
      sendGzippedJson(req, res, {
        ok: true,
        exists: true,
        version: record.version,
        updatedAt: record.updatedAt,
        db: record.db,
        workspaces: record.workspaces,
        activeWorkspaceId: record.activeWorkspaceId,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to read shared database.' });
    }
  });

  app.post('/api/db', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = (req.body || {}) as {
        db?: unknown;
        workspaces?: unknown;
        activeWorkspaceId?: unknown;
        forceReset?: boolean;
      };
      const existing = readSharedDbRecord();
      const incoming = body.db as { securityConfig?: { directorRegistered?: boolean } } | undefined;
      if (
        existing &&
        (existing.db as { securityConfig?: { directorRegistered?: boolean } })?.securityConfig?.directorRegistered &&
        incoming?.securityConfig &&
        !incoming.securityConfig.directorRegistered &&
        !body.forceReset
      ) {
        res.status(409).json({
          error: 'Server already has a registered Director account.',
          version: existing.version,
        });
        return;
      }
      const result = writeSharedDbRecord(body.db, body.workspaces, body.activeWorkspaceId);
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      // Trigger live background re-encryption of Director Vault Excel & Offline Portal
      if (body.db && typeof body.db === 'object') {
        const wsKey = typeof body.activeWorkspaceId === 'string' && body.activeWorkspaceId.trim()
          ? body.activeWorkspaceId.trim()
          : 'default';
        scheduleBackgroundVaultSync(wsKey, body.db as Record<string, unknown>);
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to save shared database.' });
    }
  });

  /* ===== Director Password-Locked Encrypted Vault & Custom Folder Endpoints ===== */

  app.get('/api/director-vault/status', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const requestedWs = typeof req.query.workspaceId === 'string' ? req.query.workspaceId : '';
      const record = readSharedDbRecord();
      const ctx = findDirectorContext(record, requestedWs);
      const secretsMap = readOtpSecretsMap();
      const vault = secretsMap[ctx.workspaceKey]?.vault || secretsMap['default']?.vault;
      const defaultPath = DEFAULT_DIRECTOR_VAULT_DIR;

      if (!vault || !vault.enabled) {
        res.json({
          ok: true,
          workspaceKey: ctx.workspaceKey,
          enabled: false,
          folderPath: vault?.folderPath || defaultPath,
          defaultFolderPath: defaultPath,
          workbookFileName: VAULT_XLSX_FILENAME,
          portalFileName: VAULT_PORTAL_FILENAME,
          readOnlyGuard: false,
          fileExists: false,
          portalExists: false,
        });
        return;
      }

      const xlsxTarget = resolveVaultFileInsideDir(vault.folderPath, VAULT_XLSX_FILENAME);
      const portalTarget = resolveVaultFileInsideDir(vault.folderPath, VAULT_PORTAL_FILENAME);
      const fileExists = fs.existsSync(xlsxTarget);
      const portalExists = fs.existsSync(portalTarget);
      let sizeBytes = vault.sizeBytes || 0;
      if (fileExists) {
        try {
          sizeBytes = fs.statSync(xlsxTarget).size;
        } catch {
          // ignore stat errors
        }
      }

      res.json({
        ok: true,
        workspaceKey: ctx.workspaceKey,
        enabled: true,
        folderPath: vault.folderPath,
        defaultFolderPath: defaultPath,
        workbookFileName: VAULT_XLSX_FILENAME,
        portalFileName: VAULT_PORTAL_FILENAME,
        readOnlyGuard: Boolean(vault.readOnlyGuard),
        maskedUsername: maskVaultUsername(vault.directorUsername),
        lastSyncedAt: vault.lastSyncedAt,
        lastSha256: vault.lastSha256,
        fileExists,
        portalExists,
        sizeBytes,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to read Director Vault status.' });
    }
  });

  const verifyDirectorUsernameAndPassword = (
    reqIp: string,
    workspaceId: string | undefined,
    directorUsername: string,
    directorPassword: string
  ) => {
    const rateKey = `${workspaceId || 'default'}:${reqIp}`;
    const now = Date.now();
    const rl = vaultAuthRateLimits.get(rateKey);
    if (rl && now - rl.windowStart < 15 * 60_000 && rl.count >= 10) {
      return { ok: false as const, status: 429, error: 'Too many failed credential checks. Wait 15 minutes and retry.' };
    }

    const record = readSharedDbRecord();
    const ctx = findDirectorContext(record, workspaceId);
    if (!record || !ctx.director || !ctx.targetDb) {
      return { ok: false as const, status: 404, error: 'Director account not found on server. Save database first.' };
    }

    const expectedUname = String(ctx.director.username || '').trim().toLowerCase();
    const enteredUname = String(directorUsername || '').trim().toLowerCase();
    const enteredPw = String(directorPassword || '');

    const validUser = Boolean(expectedUname && enteredUname && enteredUname === expectedUname);
    const validPw = Boolean(
      enteredPw &&
        ctx.director.salt &&
        ctx.director.passwordHash &&
        verifyPassword(enteredPw, ctx.director.salt, ctx.director.passwordHash, ctx.director.hashIterations || 1)
    );

    if (!validUser || !validPw) {
      if (!rl || now - rl.windowStart >= 15 * 60_000) {
        vaultAuthRateLimits.set(rateKey, { windowStart: now, count: 1 });
      } else {
        rl.count += 1;
      }
      return {
        ok: false as const,
        status: 401,
        error: 'Access denied: Both Director Username and Director Password must match exactly.',
      };
    }

    vaultAuthRateLimits.delete(rateKey);
    return { ok: true as const, record, ctx };
  };

  app.post('/api/director-vault/verify', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as {
      workspaceId?: string;
      directorUsername?: string;
      directorPassword?: string;
    };
    const ip = String(req.ip || req.socket.remoteAddress || 'local');
    const auth = verifyDirectorUsernameAndPassword(
      ip,
      body.workspaceId,
      body.directorUsername || '',
      body.directorPassword || ''
    );
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    res.json({ ok: true, verified: true, workspaceKey: auth.ctx.workspaceKey });
  });

  app.post('/api/director-vault/config', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = (req.body || {}) as {
        workspaceId?: string;
        directorUsername?: string;
        directorPassword?: string;
        folderPath?: string;
        readOnlyGuard?: boolean;
        disableVault?: boolean;
      };
      const ip = String(req.ip || req.socket.remoteAddress || 'local');
      const auth = verifyDirectorUsernameAndPassword(
        ip,
        body.workspaceId,
        body.directorUsername || '',
        body.directorPassword || ''
      );
      if (!auth.ok) {
        res.status(auth.status).json({ error: auth.error });
        return;
      }

      const { record, ctx } = auth;
      const secretsMap = readOtpSecretsMap();
      const prevSecret: WorkspaceOtpSecret = secretsMap[ctx.workspaceKey] || {
        updatedAt: new Date().toISOString(),
      };

      if (body.disableVault) {
        if (prevSecret.vault?.folderPath) {
          persistExternalVaultFolderMeta(ctx.workspaceKey, prevSecret.vault.folderPath, false);
        }
        delete prevSecret.vault;
        prevSecret.updatedAt = new Date().toISOString();
        secretsMap[ctx.workspaceKey] = prevSecret;
        writeOtpSecretsMap(secretsMap);

        ctx.targetDb!.securityConfig = {
          ...(ctx.targetDb!.securityConfig || {}),
          directorVaultMeta: { enabled: false },
        };
        const workspacesCopy = { ...(record.workspaces || {}) } as Record<string, StoredDbObj>;
        if (ctx.isWorkspaceEntry && ctx.workspaceKey !== 'default') {
          workspacesCopy[ctx.workspaceKey] = ctx.targetDb!;
        }
        const nextMainDb =
          record.activeWorkspaceId === ctx.workspaceKey || !record.activeWorkspaceId ? ctx.targetDb! : record.db;
        writeSharedDbRecord(nextMainDb, workspacesCopy, record.activeWorkspaceId);

        res.json({ ok: true, enabled: false });
        return;
      }

      const checkedPath = validateSafeVaultFolderPath(body.folderPath || prevSecret.vault?.folderPath || '');
      if (!checkedPath.ok) {
        res.status(400).json({ error: checkedPath.error });
        return;
      }

      const uname = String(body.directorUsername || ctx.director!.username || 'director').trim();
      const pw = String(body.directorPassword || '');
      const vaultSalt = String(ctx.targetDb!.securityConfig?.vaultSalt || '');

      const [session, portalBundle] = await Promise.all([
        createAgileEncryptionSession(uname, pw, 100000),
        createPortalEncryptionBundle(uname, pw, 150000),
      ]);
      const directorVaultKeyHex = deriveVaultKey(pw, vaultSalt);

      const vaultCfg: DirectorVaultServerConfig = {
        enabled: true,
        folderPath: checkedPath.resolved,
        directorUsername: uname,
        readOnlyGuard: Boolean(body.readOnlyGuard),
        session,
        portalBundle,
        directorVaultKeyHex,
      };

      prevSecret.vault = vaultCfg;
      prevSecret.updatedAt = new Date().toISOString();
      secretsMap[ctx.workspaceKey] = prevSecret;
      writeOtpSecretsMap(secretsMap);

      // Build and write encrypted XLSX + Offline HTML right now into chosen folder
      const writeRes = await writeEncryptedDirectorVaultFiles(
        ctx.workspaceKey,
        ctx.targetDb! as unknown as Record<string, unknown>,
        vaultCfg
      );

      ctx.targetDb!.securityConfig = {
        ...(ctx.targetDb!.securityConfig || {}),
        directorVaultMeta: {
          enabled: true,
          folderLabel: path.basename(checkedPath.resolved) || checkedPath.resolved,
          serverFolderPath: checkedPath.resolved,
          readOnlyGuard: Boolean(body.readOnlyGuard),
          lastVaultSyncAt: writeRes.updatedAt,
          lastVaultSha256: writeRes.sha256,
          workbookFileName: VAULT_XLSX_FILENAME,
          portalFileName: VAULT_PORTAL_FILENAME,
        },
      };
      ctx.targetDb!.securityLogs = [
        {
          id: `SEC-${Date.now().toString(36).toUpperCase()}`,
          timestamp: writeRes.updatedAt,
          actor: ctx.director!.name || 'Director',
          role: 'director',
          action: `Configured & synced Encrypted Live Director Vault folder (${checkedPath.resolved})`,
          target: VAULT_XLSX_FILENAME,
          status: 'success',
        },
        ...(ctx.targetDb!.securityLogs || []),
      ].slice(0, 100);

      const workspacesCopy = { ...(record.workspaces || {}) } as Record<string, StoredDbObj>;
      if (ctx.isWorkspaceEntry && ctx.workspaceKey !== 'default') {
        workspacesCopy[ctx.workspaceKey] = ctx.targetDb!;
      }
      const nextMainDb =
        record.activeWorkspaceId === ctx.workspaceKey || !record.activeWorkspaceId ? ctx.targetDb! : record.db;
      writeSharedDbRecord(nextMainDb, workspacesCopy, record.activeWorkspaceId);

      res.json({
        ok: true,
        enabled: true,
        workspaceKey: ctx.workspaceKey,
        folderPath: checkedPath.resolved,
        xlsxPath: writeRes.xlsxPath,
        portalPath: writeRes.portalPath,
        sha256: writeRes.sha256,
        sizeBytes: writeRes.sizeBytes,
        updatedAt: writeRes.updatedAt,
        readOnlyGuard: Boolean(body.readOnlyGuard),
        directorVaultMeta: ctx.targetDb!.securityConfig?.directorVaultMeta,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to configure Encrypted Director Vault.' });
    }
  });

  app.get('/api/director-vault/download', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const requestedWs = typeof req.query.workspaceId === 'string' ? req.query.workspaceId : '';
      const fileType = req.query.file === 'html' ? 'html' : 'xlsx';
      const record = readSharedDbRecord();
      const ctx = findDirectorContext(record, requestedWs);
      const secretsMap = readOtpSecretsMap();
      const vault = secretsMap[ctx.workspaceKey]?.vault || secretsMap['default']?.vault;
      if (!vault || !vault.enabled) {
        res.status(404).json({ error: 'Encrypted Director Vault is not configured yet.' });
        return;
      }
      const targetName = fileType === 'html' ? VAULT_PORTAL_FILENAME : VAULT_XLSX_FILENAME;
      const targetPath = resolveVaultFileInsideDir(vault.folderPath, targetName);
      if (!fs.existsSync(targetPath)) {
        res.status(404).json({ error: `${targetName} has not been generated yet.` });
        return;
      }
      if (fileType === 'html') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
      } else {
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      }
      res.setHeader('Content-Disposition', `attachment; filename="${targetName}"`);
      res.sendFile(targetPath);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Vault file download failed.' });
    }
  });

  app.get('/api/director-otp/status', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const requestedWs = typeof req.query.workspaceId === 'string' ? req.query.workspaceId : '';
      const record = readSharedDbRecord();
      const ctx = findDirectorContext(record, requestedWs);
      const secretsMap = readOtpSecretsMap();
      const secret = secretsMap[ctx.workspaceKey] || secretsMap['default'];
      const phone = secret?.directorPhone || ctx.director?.phone || '';
      res.json({
        ok: true,
        workspaceKey: ctx.workspaceKey,
        hasDirector: Boolean(ctx.director),
        hasDirectorPhone: phone.replace(/\D/g, '').length >= 6,
        maskedPhone: maskDirectorPhone(phone),
        ntfyEnabled: Boolean(secret?.ntfyTopic),
        telegramEnabled: Boolean(secret?.telegramBotToken && secret?.telegramChatId),
        totpEnabled: Boolean(secret?.totpSecret),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to check Director OTP status.' });
    }
  });

  app.post('/api/director-otp/config', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = (req.body || {}) as {
        workspaceId?: string;
        currentPassword?: string;
        directorPhone?: string;
        ntfyTopic?: string;
        telegramBotToken?: string;
        telegramChatId?: string;
        enableTotp?: boolean;
        disableTotp?: boolean;
        testDispatch?: boolean;
      };
      const record = readSharedDbRecord();
      const ctx = findDirectorContext(record, body.workspaceId);
      if (!record || !ctx.director || !ctx.targetDb) {
        res.status(404).json({ error: 'Director account not found on server. Save database first.' });
        return;
      }
      const pw = String(body.currentPassword || '');
      if (
        !pw ||
        !ctx.director.salt ||
        !ctx.director.passwordHash ||
        !verifyPassword(pw, ctx.director.salt, ctx.director.passwordHash, ctx.director.hashIterations || 1)
      ) {
        res.status(401).json({ error: 'Current Director Master Password is incorrect.' });
        return;
      }

      const secretsMap = readOtpSecretsMap();
      const prevSecret: WorkspaceOtpSecret = secretsMap[ctx.workspaceKey] || {
        updatedAt: new Date().toISOString(),
      };
      const nextSecret: WorkspaceOtpSecret = {
        ...prevSecret,
        updatedAt: new Date().toISOString(),
      };

      let nextPhone = prevSecret.directorPhone || ctx.director.phone || '';
      const previousPhoneClean = nextPhone.trim();
      let phoneChangedRequested = false;
      if (typeof body.directorPhone === 'string') {
        const cleaned = body.directorPhone.trim();
        if (cleaned && cleaned.replace(/\D/g, '').length < 6) {
          res.status(400).json({ error: 'Enter a valid Director mobile / WhatsApp number (at least 6 digits).' });
          return;
        }
        if (cleaned !== previousPhoneClean) {
          phoneChangedRequested = true;
        }
        nextPhone = cleaned;
        nextSecret.directorPhone = cleaned || undefined;
      }

      if (typeof body.ntfyTopic === 'string') {
        const rawTopic = body.ntfyTopic.trim();
        if (!rawTopic) {
          delete nextSecret.ntfyTopic;
        } else {
          const safeTopic = sanitizeNtfyTopic(rawTopic);
          if (!safeTopic) {
            res.status(400).json({
              error: 'ntfy topic must be 8-80 letters, numbers, hyphens, or underscores (e.g. bfa-dir-88412).',
            });
            return;
          }
          nextSecret.ntfyTopic = safeTopic;
        }
      }

      if (typeof body.telegramBotToken === 'string' || typeof body.telegramChatId === 'string') {
        const tg = sanitizeTelegramConfig(
          typeof body.telegramBotToken === 'string' ? body.telegramBotToken : nextSecret.telegramBotToken || '',
          typeof body.telegramChatId === 'string' ? body.telegramChatId : nextSecret.telegramChatId || ''
        );
        if (!tg.ok) {
          res.status(400).json({ error: tg.error });
          return;
        }
        if (!tg.botToken && !tg.chatId) {
          delete nextSecret.telegramBotToken;
          delete nextSecret.telegramChatId;
        } else {
          nextSecret.telegramBotToken = tg.botToken;
          nextSecret.telegramChatId = tg.chatId;
        }
      }

      let generatedTotpSecret = '';
      let generatedOtpAuthUri = '';
      const academyName = String(ctx.targetDb.securityConfig?.academyName || 'SmartCampus');
      if (body.disableTotp) {
        delete nextSecret.totpSecret;
      } else if (body.enableTotp) {
        generatedTotpSecret = generateBase32Secret(20);
        nextSecret.totpSecret = generatedTotpSecret;
        generatedOtpAuthUri = buildTotpOtpAuthUri({
          secret: generatedTotpSecret,
          accountName: ctx.director.username || 'director',
          issuer: academyName,
        });
      }

      secretsMap[ctx.workspaceKey] = nextSecret;
      writeOtpSecretsMap(secretsMap);

      // Update public non-secret metadata & director phone in sharedDb
      if (typeof body.directorPhone === 'string') {
        ctx.director.phone = nextPhone;
        ctx.director.updatedAt = new Date().toISOString();
      }
      ctx.targetDb.securityConfig = {
        ...(ctx.targetDb.securityConfig || {}),
        otpMeta: {
          maskedPhone: maskDirectorPhone(nextPhone),
          ntfyEnabled: Boolean(nextSecret.ntfyTopic),
          telegramEnabled: Boolean(nextSecret.telegramBotToken && nextSecret.telegramChatId),
          totpEnabled: Boolean(nextSecret.totpSecret),
          updatedAt: nextSecret.updatedAt,
        },
      };
      const workspacesCopy = { ...(record.workspaces || {}) } as Record<string, StoredDbObj>;
      if (ctx.isWorkspaceEntry && ctx.workspaceKey !== 'default') {
        workspacesCopy[ctx.workspaceKey] = ctx.targetDb;
      }
      const nextMainDb =
        record.activeWorkspaceId === ctx.workspaceKey || !record.activeWorkspaceId ? ctx.targetDb : record.db;
      writeSharedDbRecord(nextMainDb, workspacesCopy, record.activeWorkspaceId);

      // Alert Programmer across devices whenever anyone attempts to change a Director's OTP recovery phone number
      if (phoneChangedRequested) {
        const gov = readGovernanceStore();
        const alertMsg = `${academyName} (${ctx.director.username || 'director'}) changed/requested recovery OTP phone number from ${maskDirectorPhone(previousPhoneClean) || 'Unset'} to ${maskDirectorPhone(nextPhone) || 'Removed'}.`;
        const alertRec = {
          id: `ALT-${Date.now().toString(36).toUpperCase()}`,
          kind: 'phone-change-request' as const,
          message: alertMsg,
          targetLabel: `${academyName} · ${ctx.director.username || 'director'}`,
          phoneMasked: maskDirectorPhone(nextPhone) || undefined,
          deliveryChannel: 'Programmer Console',
          delivered: true,
          createdAt: Date.now(),
        };
        const dispatch = await dispatchProgrammerAlert(
          gov.programmer,
          'Recovery Phone Change Alert',
          alertMsg
        );
        alertRec.deliveryChannel = dispatch.channelSummary;
        gov.failedAttemptsTracker = {
          ...gov.failedAttemptsTracker,
          alerts: [alertRec, ...(gov.failedAttemptsTracker.alerts || [])].slice(0, 100),
        };
        writeGovernanceStore(gov);
      }

      const testResults: string[] = [];
      if (body.testDispatch) {
        if (nextSecret.ntfyTopic) {
          const ok = await sendNtfyOtp(nextSecret.ntfyTopic, 'TEST-123456', academyName);
          testResults.push(ok ? 'ntfy Push sent!' : 'ntfy Push failed (check topic/internet)');
        }
        if (nextSecret.telegramBotToken && nextSecret.telegramChatId) {
          const ok = await sendTelegramOtp(
            nextSecret.telegramBotToken,
            nextSecret.telegramChatId,
            'TEST-123456',
            academyName
          );
          testResults.push(ok ? 'Telegram message sent!' : 'Telegram send failed (check bot token/chat ID)');
        }
      }

      res.json({
        ok: true,
        maskedPhone: maskDirectorPhone(nextPhone),
        ntfyEnabled: Boolean(nextSecret.ntfyTopic),
        telegramEnabled: Boolean(nextSecret.telegramBotToken && nextSecret.telegramChatId),
        totpEnabled: Boolean(nextSecret.totpSecret),
        ...(generatedTotpSecret ? { totpSecret: generatedTotpSecret, otpauthUri: generatedOtpAuthUri } : {}),
        ...(testResults.length > 0 ? { testResults } : {}),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to save Director OTP settings.' });
    }
  });

  app.post('/api/director-otp/request', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      pruneExpiredOtpChallenges();
      const body = (req.body || {}) as { workspaceId?: string; phone?: string };
      const enteredPhone = String(body.phone || '').trim();
      if (!enteredPhone) {
        res.status(400).json({ error: 'Enter the registered Director mobile / WhatsApp number.' });
        return;
      }
      const record = readSharedDbRecord();
      const ctx = findDirectorContext(record, body.workspaceId);
      if (!record || !ctx.director || !ctx.targetDb) {
        res.status(404).json({ error: 'Director account was not found on this server.' });
        return;
      }

      const secretsMap = readOtpSecretsMap();
      const secret = secretsMap[ctx.workspaceKey] || secretsMap['default'];
      const savedPhone = secret?.directorPhone || ctx.director.phone || '';
      if (!savedPhone || savedPhone.replace(/\D/g, '').length < 6) {
        res.status(400).json({
          error:
            'No Director phone number is registered yet. Sign in to Users & Access to save your Director Phone, or use Recovery Key / Cloud Email reset.',
        });
        return;
      }

      const cc = ctx.targetDb.autoSettings?.cc || '92';
      if (!directorPhonesMatch(savedPhone, enteredPhone, cc)) {
        res.status(400).json({ error: 'Entered number does not match the registered Director phone number.' });
        return;
      }

      const rateKey = `${ctx.workspaceKey}:${String(req.ip || 'local')}`;
      const now = Date.now();
      const rl = otpRateLimits.get(rateKey);
      if (rl) {
        if (now - rl.lastSentAt < 15_000) {
          const waitSec = Math.ceil((15_000 - (now - rl.lastSentAt)) / 1000);
          res.status(429).json({ error: `Please wait ${waitSec}s before requesting another OTP.` });
          return;
        }
        if (now - rl.windowStart < 15 * 60_000 && rl.count >= 6) {
          res.status(429).json({ error: 'Too many OTP requests. Please wait a few minutes and try again.' });
          return;
        }
        if (now - rl.windowStart >= 15 * 60_000) {
          rl.windowStart = now;
          rl.count = 0;
        }
        rl.lastSentAt = now;
        rl.count += 1;
      } else {
        otpRateLimits.set(rateKey, { lastSentAt: now, windowStart: now, count: 1 });
      }

      const otp = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(16).toString('hex');
      const hashHex = crypto.scryptSync(otp, salt, 32).toString('hex');
      const challengeId = crypto.randomUUID();
      const maskedPhone = maskDirectorPhone(savedPhone);
      otpChallenges.set(challengeId, {
        id: challengeId,
        workspaceKey: ctx.workspaceKey,
        salt,
        hashHex,
        maskedPhone,
        expiresAt: now + 5 * 60_000,
        attempts: 0,
        maxAttempts: 5,
        consumed: false,
      });

      const academyName = String(ctx.targetDb.securityConfig?.academyName || 'SmartCampus');
      const channelsSent: string[] = [];

      const [ntfyOk, tgOk] = await Promise.all([
        secret?.ntfyTopic ? sendNtfyOtp(secret.ntfyTopic, otp, academyName) : Promise.resolve(false),
        secret?.telegramBotToken && secret?.telegramChatId
          ? sendTelegramOtp(secret.telegramBotToken, secret.telegramChatId, otp, academyName)
          : Promise.resolve(false),
      ]);
      if (ntfyOk) channelsSent.push('ntfy');
      if (tgOk) channelsSent.push('telegram');
      if (secret?.totpSecret) channelsSent.push('totp_ready');
      channelsSent.push('host_console');

      console.log(
        `[BFA DIRECTOR OTP] Workspace=${ctx.workspaceKey} Phone=${maskedPhone} OTP=${otp} Channels=${channelsSent.join(',')} (valid 5 min)`
      );

      res.json({
        ok: true,
        challengeId,
        maskedPhone,
        expiresInSec: 300,
        channelsSent,
        totpEnabled: Boolean(secret?.totpSecret),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to dispatch Director OTP.' });
    }
  });

  app.post('/api/director-otp/verify-reset', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      pruneExpiredOtpChallenges();
      const body = (req.body || {}) as {
        workspaceId?: string;
        phone?: string;
        challengeId?: string;
        otp?: string;
        newPassword?: string;
      };
      const enteredPhone = String(body.phone || '').trim();
      const otpCode = String(body.otp || '').replace(/\s+/g, '');
      const newPassword = String(body.newPassword || '');

      if (!enteredPhone || !otpCode || !newPassword) {
        res.status(400).json({ error: 'Phone number, 6-digit OTP code, and new password are all required.' });
        return;
      }
      if (!/^\d{6}$/.test(otpCode)) {
        res.status(400).json({ error: 'Enter the 6-digit OTP code.' });
        return;
      }
      if (evaluatePasswordStrength(newPassword).score < 2) {
        res.status(400).json({ error: 'New password must be at least 8 characters with letters and numbers.' });
        return;
      }

      const record = readSharedDbRecord();
      const ctx = findDirectorContext(record, body.workspaceId);
      if (!record || !ctx.director || !ctx.targetDb) {
        res.status(404).json({ error: 'Director account was not found.' });
        return;
      }

      const secretsMap = readOtpSecretsMap();
      const secret = secretsMap[ctx.workspaceKey] || secretsMap['default'];
      const savedPhone = secret?.directorPhone || ctx.director.phone || '';
      const cc = ctx.targetDb.autoSettings?.cc || '92';
      if (!savedPhone || !directorPhonesMatch(savedPhone, enteredPhone, cc)) {
        res.status(400).json({ error: 'Entered number does not match the registered Director phone number.' });
        return;
      }

      let verifiedMethod: 'phone_otp' | 'authenticator_totp' | null = null;
      const now = Date.now();
      const ch = body.challengeId ? otpChallenges.get(body.challengeId) : undefined;

      if (ch && ch.workspaceKey === ctx.workspaceKey) {
        if (ch.consumed) {
          res.status(400).json({ error: 'This OTP has already been used. Request a new OTP.' });
          return;
        }
        if (now > ch.expiresAt) {
          otpChallenges.delete(ch.id);
          res.status(400).json({ error: 'OTP expired (5 min limit). Please request a new OTP.' });
          return;
        }
        if (ch.attempts >= ch.maxAttempts) {
          res.status(429).json({ error: 'Too many wrong OTP attempts. Request a fresh OTP.' });
          return;
        }
        const candHash = crypto.scryptSync(otpCode, ch.salt, 32);
        const expectedBuf = Buffer.from(ch.hashHex, 'hex');
        if (candHash.length === expectedBuf.length && crypto.timingSafeEqual(candHash, expectedBuf)) {
          verifiedMethod = 'phone_otp';
          ch.consumed = true;
          otpChallenges.delete(ch.id);
        } else {
          ch.attempts += 1;
        }
      }

      if (!verifiedMethod && secret?.totpSecret) {
        if (verifyTotpCode(secret.totpSecret, otpCode, now, 1)) {
          verifiedMethod = 'authenticator_totp';
          if (ch) {
            ch.consumed = true;
            otpChallenges.delete(ch.id);
          }
        }
      }

      if (!verifiedMethod) {
        const remaining = ch ? Math.max(0, ch.maxAttempts - ch.attempts) : 0;
        res.status(400).json({
          error:
            ch && remaining > 0
              ? `Invalid OTP code (${remaining} attempt(s) left).`
              : ch
              ? 'Too many wrong OTP attempts. Request a new OTP.'
              : 'Invalid or expired OTP. Click "Send OTP to Director Number" first or enter a live Authenticator code.',
        });
        return;
      }

      // Rotate Director password & vaultSalt on server sharedDb
      const nextSalt = createSalt(12);
      const iterations = 1500;
      const nextHash = hashPassword(newPassword, nextSalt, iterations);
      const nextVaultSalt = createSalt(16);
      ctx.director.salt = nextSalt;
      ctx.director.passwordHash = nextHash;
      ctx.director.hashIterations = iterations;
      ctx.director.updatedAt = new Date().toISOString();
      if (ctx.targetDb.securityConfig && typeof ctx.targetDb.securityConfig === 'object') {
        ctx.targetDb.securityConfig = {
          ...ctx.targetDb.securityConfig,
          vaultSalt: nextVaultSalt,
        };
      }
      // Update encrypted recoverable password in Programmer Vault
      try {
        const govForPw = readGovernanceStore();
        govForPw.directorPasswordVault[ctx.workspaceKey] = encryptDirectorPassword(newPassword);
        writeGovernanceStore(govForPw);
      } catch {
        // Non-blocking vault update
      }

      const event = {
        id: `SEC-${Date.now().toString(36).toUpperCase()}`,
        timestamp: new Date().toISOString(),
        actor: ctx.director.name || 'Director',
        role: 'director',
        action:
          verifiedMethod === 'authenticator_totp'
            ? 'Reset Director password using Authenticator TOTP verification'
            : 'Reset Director password using Phone OTP verification',
        target: ctx.director.username || 'director',
        status: 'warning',
      };
      ctx.targetDb.securityLogs = [event, ...(ctx.targetDb.securityLogs || [])].slice(0, 100);

      // Re-key active Director Encrypted Excel Vault to accept the new password
      const secretKey = secretsMap[ctx.workspaceKey]?.vault ? ctx.workspaceKey : 'default';
      const existingVault = secretsMap[secretKey]?.vault;
      if (existingVault?.enabled) {
        const uname = String(ctx.director.username || existingVault.directorUsername || 'director').trim();
        const [newSession, newBundle] = await Promise.all([
          createAgileEncryptionSession(uname, newPassword, 100000),
          createPortalEncryptionBundle(uname, newPassword, 150000),
        ]);
        const updatedVaultCfg: DirectorVaultServerConfig = {
          ...existingVault,
          directorUsername: uname,
          session: newSession,
          portalBundle: newBundle,
          directorVaultKeyHex: deriveVaultKey(newPassword, nextVaultSalt),
        };
        secretsMap[secretKey].vault = updatedVaultCfg;
        secretsMap[secretKey].updatedAt = new Date().toISOString();
        writeOtpSecretsMap(secretsMap);
        await writeEncryptedDirectorVaultFiles(
          secretKey,
          ctx.targetDb as unknown as Record<string, unknown>,
          updatedVaultCfg
        );
      }

      const workspacesCopy = { ...(record.workspaces || {}) } as Record<string, StoredDbObj>;
      if (ctx.isWorkspaceEntry && ctx.workspaceKey !== 'default') {
        workspacesCopy[ctx.workspaceKey] = ctx.targetDb;
      }
      const nextMainDb =
        record.activeWorkspaceId === ctx.workspaceKey || !record.activeWorkspaceId ? ctx.targetDb : record.db;

      const saved = writeSharedDbRecord(nextMainDb, workspacesCopy, record.activeWorkspaceId);
      if (!saved.ok) {
        res.status(500).json({ error: saved.error });
        return;
      }

      res.json({
        ok: true,
        username: ctx.director.username || 'director',
        verifiedMethod,
        version: saved.version,
        db: nextMainDb,
        workspaces: workspacesCopy,
        activeWorkspaceId: record.activeWorkspaceId,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to verify OTP and change password.' });
    }
  });

  app.get('/api/excel/status', (_req, res) => {
    try {
      const targetPath = resolveConfinedExportPath();
      if (!fs.existsSync(targetPath)) {
        res.json({
          ok: true,
          exists: false,
          fileName: LIVE_EXCEL_FILENAME,
          path: `exports/${LIVE_EXCEL_FILENAME}`,
        });
        return;
      }
      const st = fs.statSync(targetPath);
      res.json({
        ok: true,
        exists: true,
        fileName: LIVE_EXCEL_FILENAME,
        path: `exports/${LIVE_EXCEL_FILENAME}`,
        sizeBytes: st.size,
        updatedAt: st.mtimeMs,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to check Excel file status.' });
    }
  });

  app.post('/api/excel/sync', express.json({ limit: '12mb' }), (req, res) => {
    try {
      const workbookBase64 = (req.body as { workbookBase64?: unknown } | undefined)?.workbookBase64;
      if (typeof workbookBase64 !== 'string' || !workbookBase64.trim()) {
        res.status(400).json({ error: 'Missing Excel workbook payload.' });
        return;
      }
      const buf = Buffer.from(workbookBase64, 'base64');
      if (buf.length < 22 || buf.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'Excel workbook size out of valid bounds.' });
        return;
      }
      // Verify ZIP/XLSX signature (PK\x03\x04)
      if (buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
        res.status(400).json({ error: 'Invalid XLSX archive format.' });
        return;
      }
      const targetPath = resolveConfinedExportPath();
      const existed = fs.existsSync(targetPath);
      fs.mkdirSync(EXPORTS_DIR, { recursive: true });
      fs.writeFileSync(targetPath, buf);
      res.json({
        ok: true,
        fileName: LIVE_EXCEL_FILENAME,
        path: `exports/${LIVE_EXCEL_FILENAME}`,
        recreated: !existed,
        sizeBytes: buf.length,
        updatedAt: Date.now(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to write live Excel file.' });
    }
  });

  app.get('/api/excel/download', (_req, res) => {
    try {
      const targetPath = resolveConfinedExportPath();
      if (!fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Live Excel file has not been generated yet.' });
        return;
      }
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${LIVE_EXCEL_FILENAME}"`);
      res.sendFile(targetPath);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Download failed.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Programmer Master Governance, 3-Wrong-Password Alerts, 5-Day Director OTPs,
  // Global Analytics, Selective Updates & Free Batch Parent Messaging
  // ---------------------------------------------------------------------------

  app.get('/api/programmer/status', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const deviceId = String(req.query.deviceId || '').trim();
      const gov = readGovernanceStore();
      res.json({ ok: true, status: buildPublicProgrammerStatus(gov, deviceId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Programmer status.' });
    }
  });

  app.post('/api/programmer/setup', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const gov = readGovernanceStore();
      if (gov.programmer?.initialized) {
        res.status(409).json({ error: 'Programmer account is already initialized on this software.' });
        return;
      }
      const body = (req.body || {}) as {
        name?: string;
        username?: string;
        phone?: string;
        password?: string;
        ntfyTopic?: string;
        telegramBotToken?: string;
        telegramChatId?: string;
        deviceId?: string;
        deviceLabel?: string;
        biometricProfile?: AcademyDB['biometricProfiles'][number] | null;
      };
      const name = String(body.name || '').trim();
      const username = String(body.username || '').trim().toLowerCase();
      const phone = String(body.phone || '').trim();
      const password = String(body.password || '');
      const deviceId = String(body.deviceId || '').trim() || `DEV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const deviceLabel = String(body.deviceLabel || `${os.hostname()} (${os.platform()})`).trim().slice(0, 80);

      if (!name || !username || !phone || !password) {
        res.status(400).json({ error: 'Name, username, phone number, and password are all required.' });
        return;
      }
      if (phone.replace(/\D/g, '').length < 6) {
        res.status(400).json({ error: 'Enter a valid Programmer mobile / WhatsApp number.' });
        return;
      }
      if (evaluatePasswordStrength(password).score < 2) {
        res.status(400).json({ error: 'Programmer password must be at least 8 characters with letters and numbers.' });
        return;
      }

      let safeNtfy: string | undefined;
      if (body.ntfyTopic && body.ntfyTopic.trim()) {
        const cleaned = sanitizeNtfyTopic(body.ntfyTopic.trim());
        if (!cleaned) {
          res.status(400).json({ error: 'ntfy topic must be 8-80 letters, numbers, hyphens, or underscores.' });
          return;
        }
        safeNtfy = cleaned;
      }

      let safeBot = '';
      let safeChat = '';
      if (body.telegramBotToken || body.telegramChatId) {
        const tg = sanitizeTelegramConfig(String(body.telegramBotToken || ''), String(body.telegramChatId || ''));
        if (!tg.ok) {
          res.status(400).json({ error: tg.error });
          return;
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
        biometricProfile: body.biometricProfile || null,
        updatedAt: new Date().toISOString(),
      };
      writeGovernanceStore(gov);

      const token = issueProgrammerToken(deviceId, 'owner-device');
      await dispatchProgrammerAlert(
        gov.programmer,
        'Programmer Account Initialized',
        `Master Programmer (${username}) activated on Owner Device ${deviceLabel}.`
      );

      res.json({
        ok: true,
        token,
        status: buildPublicProgrammerStatus(gov, deviceId),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to initialize Programmer account.' });
    }
  });

  app.post('/api/programmer/login', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = (req.body || {}) as {
        username?: string;
        password?: string;
        deviceId?: string;
        biometricProof?: AcademyDB['biometricProfiles'][number] extends never
          ? never
          : { credentialId: string; templateHash: string; method: 'webauthn' | 'fingerprint-pad'; signature?: string };
      };
      const gov = readGovernanceStore();
      if (!gov.programmer?.initialized) {
        res.status(404).json({ error: 'Programmer account has not been set up yet.' });
        return;
      }
      const deviceId = String(req.body?.deviceId || '').trim();
      const authIds = (gov.programmer.authorizedDevices || []).map((d) => d.deviceId);
      const devCheck = evaluateProgrammerDeviceAccess({
        initialized: true,
        deviceId,
        authorizedDeviceIds: authIds,
        allowAnyDevicePasswordLogin: Boolean(gov.programmer.allowAnyDevicePasswordLogin),
      });
      if (!devCheck.unlocked) {
        res.status(403).json({
          error:
            'Programmer Console login requires one-time owner email verification on this setup. Verify manymadsanaullah@gmail.com + Programmer Master Password once to enable Programmer password login on any device.',
        });
        return;
      }

      if (body.biometricProof) {
        if (!gov.programmer.biometricProfile) {
          res.status(400).json({ error: 'No fingerprint is enrolled for Programmer.' });
          return;
        }
        const check = verifyBiometricAssertion(gov.programmer.biometricProfile, body.biometricProof);
        if (!check.ok) {
          const fail = recordFailedPasswordAttempt(gov.failedAttemptsTracker, {
            attemptKey: `programmer-bio:${deviceId}`,
            targetLabel: `Programmer Account (${gov.programmer.username})`,
            phoneMasked: maskDirectorPhone(gov.programmer.phone),
          });
          gov.failedAttemptsTracker = fail.nextState;
          writeGovernanceStore(gov);
          if (fail.triggeredAlert) {
            await dispatchProgrammerAlert(gov.programmer, '3x Wrong Biometric Alert', fail.triggeredAlert.message);
          }
          res.status(401).json({ error: check.error || 'Biometric verification failed.' });
          return;
        }
        gov.failedAttemptsTracker = resetFailedPasswordAttempt(gov.failedAttemptsTracker, `programmer-bio:${deviceId}`);
        writeGovernanceStore(gov);
        const token = issueProgrammerToken(deviceId, 'login');
        res.json({ ok: true, token, status: buildPublicProgrammerStatus(gov, deviceId) });
        return;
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
        writeGovernanceStore(gov);
        if (fail.triggeredAlert) {
          await dispatchProgrammerAlert(gov.programmer, '3x Wrong Password Alert', fail.triggeredAlert.message);
        }
        res.status(401).json({
          error: fail.triggeredAlert
            ? 'Invalid Programmer credentials. 3 wrong attempts detected — alert sent to Programmer number!'
            : `Invalid Programmer username or password (${fail.attempts}/3 attempts).`,
          alertTriggered: Boolean(fail.triggeredAlert),
        });
        return;
      }

      gov.failedAttemptsTracker = resetFailedPasswordAttempt(gov.failedAttemptsTracker, `programmer:${deviceId}`);
      writeGovernanceStore(gov);
      const token = issueProgrammerToken(deviceId, 'login');
      res.json({ ok: true, token, status: buildPublicProgrammerStatus(gov, deviceId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Programmer sign-in failed.' });
    }
  });

  app.post('/api/programmer/unlock-with-email', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = (req.body || {}) as {
        email?: string;
        emailVerified?: boolean;
        idToken?: string;
        password?: string;
        deviceId?: string;
        deviceLabel?: string;
        authorizeDevice?: boolean;
      };
      const gov = readGovernanceStore();
      if (!gov.programmer?.initialized) {
        res.status(404).json({ error: 'Programmer account has not been initialized yet.' });
        return;
      }

      let verifiedEmail = String(body.email || '').trim().toLowerCase();
      let verifiedFlag = Boolean(body.emailVerified);

      // Verify JWT claim / IdentityToolkit if Firebase idToken was supplied
      if (body.idToken && typeof body.idToken === 'string') {
        try {
          const parts = body.idToken.split('.');
          if (parts.length === 3) {
            const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
              email?: string;
              email_verified?: boolean;
            };
            if (claims.email) {
              verifiedEmail = claims.email.trim().toLowerCase();
              verifiedFlag = Boolean(claims.email_verified);
            }
          }
        } catch {
          // ignore malformed token parse; checked below
        }
      }

      const pwOk = verifyPassword(
        String(body.password || ''),
        gov.programmer.salt,
        gov.programmer.hash,
        gov.programmer.iterations
      );
      const deviceId = String(body.deviceId || '').trim() || `DEV-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

      if (verifiedEmail !== PROGRAMMER_OWNER_EMAIL || !verifiedFlag) {
        res.status(403).json({
          error: `Only verified Google account ${PROGRAMMER_OWNER_EMAIL} can unlock Programmer mode from another device.`,
        });
        return;
      }
      if (!pwOk) {
        const fail = recordFailedPasswordAttempt(gov.failedAttemptsTracker, {
          attemptKey: `unlock:${deviceId}`,
          targetLabel: `Remote Programmer Unlock (${deviceId})`,
          phoneMasked: maskDirectorPhone(gov.programmer.phone),
        });
        gov.failedAttemptsTracker = fail.nextState;
        writeGovernanceStore(gov);
        if (fail.triggeredAlert) {
          await dispatchProgrammerAlert(gov.programmer, '3x Wrong Unlock Attempt', fail.triggeredAlert.message);
        }
        res.status(401).json({ error: 'Programmer Master Password is incorrect.' });
        return;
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
      writeGovernanceStore(gov);

      const token = issueProgrammerToken(deviceId, 'dual-gate');
      res.json({ ok: true, token, status: buildPublicProgrammerStatus(gov, deviceId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to unlock Programmer Console.' });
    }
  });

  app.get('/api/programmer/console', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const gov = readGovernanceStore();
      const record = readSharedDbRecord();
      const workspacesMap = getAllWorkspacesMap(record);
      const today = new Date().toISOString().slice(0, 10);
      const analytics = aggregateGlobalAnalytics({
        workspaces: workspacesMap,
        disabledWorkspaceIds: gov.disabledWorkspaceIds,
        updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
        workspaceAcceptedUpdates: gov.workspaceAcceptedUpdates,
        lockedWorkspaces: gov.lockedWorkspaces,
        todayISO: today,
      });
      analytics.campuses = analytics.campuses.map((c) => ({
        ...c,
        hasStoredPassword: Boolean(gov.directorPasswordVault?.[c.workspaceId]),
      }));

      res.json({
        ok: true,
        status: buildPublicProgrammerStatus(gov, auth.deviceId),
        analytics,
        tickets: gov.directorOtpTickets,
        alerts: gov.failedAttemptsTracker.alerts,
        devices: gov.programmer?.authorizedDevices || [],
        updates: gov.updates,
        pendingUpdate: detectLocalPendingUpdate(gov),
        parentAlertBatches: gov.parentAlertBatches,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load Programmer Console.' });
    }
  });

  app.post('/api/programmer/phone', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer session expired or missing.' });
        return;
      }
      const gov = readGovernanceStore();
      if (!gov.programmer) {
        res.status(404).json({ error: 'Programmer not initialized.' });
        return;
      }
      const body = (req.body || {}) as {
        programmerPin?: string;
        currentPassword?: string;
        phone?: string;
        ntfyTopic?: string;
        telegramBotToken?: string;
        telegramChatId?: string;
      };
      const pinOk = await verifyProgrammerQuickPinOrRespond(
        gov,
        String(body.programmerPin || ''),
        res,
        'Update Programmer Phone'
      );
      if (!pinOk) return;
      if (typeof body.phone === 'string') {
        const cleanPhone = body.phone.trim();
        if (cleanPhone.replace(/\D/g, '').length < 6) {
          res.status(400).json({ error: 'Enter a valid Programmer mobile / WhatsApp number.' });
          return;
        }
        gov.programmer.phone = cleanPhone;
      }
      if (typeof body.ntfyTopic === 'string') {
        const t = body.ntfyTopic.trim();
        if (!t) delete gov.programmer.ntfyTopic;
        else {
          const safe = sanitizeNtfyTopic(t);
          if (!safe) {
            res.status(400).json({ error: 'ntfy topic must be 8-80 valid characters.' });
            return;
          }
          gov.programmer.ntfyTopic = safe;
        }
      }
      if (typeof body.telegramBotToken === 'string' || typeof body.telegramChatId === 'string') {
        const tg = sanitizeTelegramConfig(
          typeof body.telegramBotToken === 'string' ? body.telegramBotToken : gov.programmer.telegramBotToken || '',
          typeof body.telegramChatId === 'string' ? body.telegramChatId : gov.programmer.telegramChatId || ''
        );
        if (!tg.ok) {
          res.status(400).json({ error: tg.error });
          return;
        }
        gov.programmer.telegramBotToken = tg.botToken || undefined;
        gov.programmer.telegramChatId = tg.chatId || undefined;
      }
      gov.programmer.updatedAt = new Date().toISOString();
      writeGovernanceStore(gov);
      res.json({ ok: true, status: buildPublicProgrammerStatus(gov, auth.deviceId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update Programmer contact details.' });
    }
  });

  app.post('/api/programmer/pin/setup', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer session expired or missing.' });
        return;
      }
      const gov = readGovernanceStore();
      if (!gov.programmer) {
        res.status(404).json({ error: 'Programmer not initialized.' });
        return;
      }
      const body = (req.body || {}) as {
        newPin?: string;
        confirmPin?: string;
        currentPin?: string;
        masterPassword?: string;
      };
      const hasExistingPin = Boolean(gov.programmer.pinHash && gov.programmer.pinSalt);
      const validation = validatePinSetupInput({
        newPin: String(body.newPin || '').trim(),
        confirmPin: String(body.confirmPin || '').trim(),
        hasExistingPin,
        currentPin: String(body.currentPin || '').trim(),
        masterPassword: String(body.masterPassword || ''),
      });
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }
      if (hasExistingPin) {
        const currentPin = String(body.currentPin || '').trim();
        const masterPw = String(body.masterPassword || '');
        if (currentPin) {
          const pinOk = await verifyProgrammerQuickPinOrRespond(gov, currentPin, res, 'Change 4-Digit PIN');
          if (!pinOk) return;
        } else if (
          !masterPw ||
          !verifyPassword(masterPw, gov.programmer.salt, gov.programmer.hash, gov.programmer.iterations || 1500)
        ) {
          res.status(401).json({ error: 'Programmer Master Password is incorrect.' });
          return;
        }
      }
      const nextSalt = createSalt(16);
      gov.programmer.pinSalt = nextSalt;
      gov.programmer.pinHash = hashPassword(String(body.newPin).trim(), nextSalt, 1500);
      gov.programmer.pinIterations = 1500;
      gov.programmer.pinUpdatedAt = new Date().toISOString();
      gov.programmer.updatedAt = gov.programmer.pinUpdatedAt;
      gov.pinAttemptState = emptyPinAttemptState();
      writeGovernanceStore(gov);
      res.json({ ok: true, status: buildPublicProgrammerStatus(gov, auth.deviceId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to save 4-digit Programmer PIN.' });
    }
  });

  app.post('/api/programmer/pin/verify', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer session expired or missing.' });
        return;
      }
      const gov = readGovernanceStore();
      if (!gov.programmer) {
        res.status(404).json({ error: 'Programmer not initialized.' });
        return;
      }
      const body = (req.body || {}) as { programmerPin?: string };
      const pinOk = await verifyProgrammerQuickPinOrRespond(
        gov,
        String(body.programmerPin || ''),
        res,
        'Unlock Programmer Area'
      );
      if (!pinOk) return;
      res.json({ ok: true, status: buildPublicProgrammerStatus(gov, auth.deviceId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to verify 4-digit PIN.' });
    }
  });

  app.post('/api/programmer/password/request-otp', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer session required.' });
        return;
      }
      const gov = readGovernanceStore();
      if (!gov.programmer) {
        res.status(404).json({ error: 'Programmer not initialized.' });
        return;
      }
      const otp = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(16).toString('hex');
      const hashHex = crypto.scryptSync(otp, salt, 32).toString('hex');
      const challengeId = crypto.randomUUID();
      programmerOtpChallenges.set(challengeId, {
        id: challengeId,
        salt,
        hashHex,
        expiresAt: Date.now() + 10 * 60_000,
        attempts: 0,
        consumed: false,
        otpPreview: otp,
      });

      const dispatch = await dispatchProgrammerAlert(
        gov.programmer,
        'Programmer Password Change OTP',
        `Your Programmer Password Reset OTP is: ${otp} (valid 10 minutes, single-use).`
      );
      gov.failedAttemptsTracker.alerts = [
        {
          id: `ALR-${Date.now().toString(36).toUpperCase()}`,
          kind: 'programmer-otp' as const,
          message: `Programmer password change OTP dispatched (${otp}) to ${maskDirectorPhone(gov.programmer.phone)}.`,
          phoneMasked: maskDirectorPhone(gov.programmer.phone),
          deliveryChannel: dispatch.channelSummary,
          delivered: true,
          createdAt: Date.now(),
        },
        ...gov.failedAttemptsTracker.alerts,
      ].slice(0, 120);
      writeGovernanceStore(gov);

      res.json({
        ok: true,
        challengeId,
        maskedPhone: maskDirectorPhone(gov.programmer.phone),
        channelSummary: dispatch.channelSummary,
        otpPreviewForOwnerDevice: auth.mode === 'owner-device' || auth.mode === 'login' ? otp : undefined,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to send Programmer OTP.' });
    }
  });

  app.post('/api/programmer/password/verify-change', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer session required.' });
        return;
      }
      const body = (req.body || {}) as { challengeId?: string; otp?: string; newPassword?: string };
      const ch = body.challengeId ? programmerOtpChallenges.get(body.challengeId) : undefined;
      const otpCode = String(body.otp || '').replace(/\s+/g, '');
      const newPassword = String(body.newPassword || '');
      if (!ch || ch.consumed || Date.now() > ch.expiresAt) {
        res.status(400).json({ error: 'Programmer OTP challenge is missing, already used, or expired.' });
        return;
      }
      if (ch.attempts >= 5) {
        res.status(429).json({ error: 'Too many invalid OTP attempts.' });
        return;
      }
      const candHash = crypto.scryptSync(otpCode, ch.salt, 32);
      const expected = Buffer.from(ch.hashHex, 'hex');
      if (candHash.length !== expected.length || !crypto.timingSafeEqual(candHash, expected)) {
        ch.attempts += 1;
        res.status(400).json({ error: 'Invalid OTP code.' });
        return;
      }
      if (evaluatePasswordStrength(newPassword).score < 2) {
        res.status(400).json({ error: 'New password must be at least 8 characters with letters and numbers.' });
        return;
      }

      const gov = readGovernanceStore();
      if (!gov.programmer) {
        res.status(404).json({ error: 'Programmer not initialized.' });
        return;
      }
      ch.consumed = true;
      programmerOtpChallenges.delete(ch.id);

      const nextSalt = createSalt(16);
      gov.programmer.salt = nextSalt;
      gov.programmer.hash = hashPassword(newPassword, nextSalt, 1500);
      gov.programmer.iterations = 1500;
      gov.programmer.updatedAt = new Date().toISOString();
      writeGovernanceStore(gov);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to rotate Programmer password.' });
    }
  });

  app.post('/api/programmer/devices', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const gov = readGovernanceStore();
      if (!gov.programmer) {
        res.status(404).json({ error: 'Programmer not initialized.' });
        return;
      }
      const body = (req.body || {}) as { action?: 'add' | 'revoke'; deviceId?: string; label?: string };
      const targetId = String(body.deviceId || '').trim();
      if (!targetId) {
        res.status(400).json({ error: 'Device ID is required.' });
        return;
      }
      if (body.action === 'revoke') {
        if (targetId === gov.programmer.ownerDeviceId) {
          res.status(400).json({ error: 'Cannot revoke the primary Owner Device.' });
          return;
        }
        gov.programmer.authorizedDevices = (gov.programmer.authorizedDevices || []).filter(
          (d) => d.deviceId !== targetId
        );
      } else {
        if (!gov.programmer.authorizedDevices.some((d) => d.deviceId === targetId)) {
          gov.programmer.authorizedDevices.push({
            deviceId: targetId,
            label: String(body.label || 'Authorized Secondary Device').slice(0, 80),
            addedAt: new Date().toISOString(),
          });
        }
      }
      writeGovernanceStore(gov);
      res.json({ ok: true, devices: gov.programmer.authorizedDevices });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update devices.' });
    }
  });

  app.post('/api/programmer/directors', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Only an authenticated Programmer may create Director accounts.' });
        return;
      }
      const body = (req.body || {}) as {
        academyName?: string;
        directorName?: string;
        username?: string;
        phone?: string;
        password?: string;
        institutionLevel?: AcademyDB['securityConfig']['institutionLevel'];
        biometricProfile?: AcademyDB['biometricProfiles'][number] | null;
      };
      const academyName = String(body.academyName || '').trim();
      const directorName = String(body.directorName || '').trim();
      const username = String(body.username || '').trim().toLowerCase();
      const phone = String(body.phone || '').trim();
      const password = String(body.password || '');
      const level = body.institutionLevel || 'all';

      if (!academyName || !directorName || !username || !password) {
        res.status(400).json({ error: 'Academy name, Director name, username, and password are required.' });
        return;
      }
      if (evaluatePasswordStrength(password).score < 2) {
        res.status(400).json({ error: 'Director password must be at least 8 characters with letters and numbers.' });
        return;
      }

      const record = readSharedDbRecord();
      const existingWorkspaces = getAllWorkspacesMap(record);
      const duplicateUser = Object.values(existingWorkspaces).some((wsDb) =>
        (wsDb.users || []).some((u) => u.role === 'director' && u.username.toLowerCase() === username)
      );
      if (duplicateUser) {
        res.status(409).json({ error: `Director username "${username}" already exists.` });
        return;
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
      if (body.biometricProfile) {
        const linkedBio: AcademyDB['biometricProfiles'][number] = {
          ...body.biometricProfile,
          entityType: 'director',
          entityId: reg.director.id,
          userId: reg.director.id,
          displayName: reg.director.name,
          roleLabel: 'Director',
        };
        newDb = {
          ...newDb,
          biometricProfiles: [linkedBio, ...(newDb.biometricProfiles || [])],
        };
      }

      const wsId = `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const nextWorkspaces: Record<string, unknown> = {
        ...existingWorkspaces,
        [wsId]: newDb,
      };
      const mainDb = record?.db && Object.keys(existingWorkspaces).length > 0 ? record.db : newDb;
      const activeId = record?.activeWorkspaceId && existingWorkspaces[record.activeWorkspaceId] ? record.activeWorkspaceId : wsId;
      writeSharedDbRecord(mainDb, nextWorkspaces, activeId);

      // Store AES-256-GCM encrypted Director password for Programmer-verified reveal
      const govForNewDir = readGovernanceStore();
      govForNewDir.directorPasswordVault[wsId] = encryptDirectorPassword(password);
      writeGovernanceStore(govForNewDir);

      // Save Director phone on OTP secrets too if supplied
      if (phone) {
        const secretsMap = readOtpSecretsMap();
        secretsMap[wsId] = {
          ...(secretsMap[wsId] || { updatedAt: new Date().toISOString() }),
          directorPhone: phone,
          updatedAt: new Date().toISOString(),
        };
        writeOtpSecretsMap(secretsMap);
      }

      res.json({
        ok: true,
        workspaceId: wsId,
        db: mainDb,
        workspaces: nextWorkspaces,
        activeWorkspaceId: activeId,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create Director workspace.' });
    }
  });

  app.patch('/api/programmer/directors/:wsId/toggle', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const wsId = String(req.params.wsId || '').trim();
      const gov = readGovernanceStore();
      const body = (req.body || {}) as { disabled?: boolean };
      const nextDisabled = typeof body.disabled === 'boolean' ? body.disabled : !gov.disabledWorkspaceIds[wsId];
      if (nextDisabled) {
        gov.disabledWorkspaceIds[wsId] = true;
      } else {
        delete gov.disabledWorkspaceIds[wsId];
      }
      writeGovernanceStore(gov);
      res.json({ ok: true, workspaceId: wsId, disabled: nextDisabled, disabledWorkspaceIds: gov.disabledWorkspaceIds });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to toggle Director access.' });
    }
  });

  app.patch('/api/programmer/directors/:wsId/updates-access', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const wsId = String(req.params.wsId || '').trim();
      if (!wsId) {
        res.status(400).json({ error: 'Workspace ID is required.' });
        return;
      }
      const gov = readGovernanceStore();
      if (!gov.updateAllowedWorkspaceIds || typeof gov.updateAllowedWorkspaceIds !== 'object') {
        gov.updateAllowedWorkspaceIds = {};
      }
      const body = (req.body || {}) as { updatesAllowed?: boolean };
      const current = Boolean(gov.updateAllowedWorkspaceIds[wsId]);
      const nextAllowed = typeof body.updatesAllowed === 'boolean' ? body.updatesAllowed : !current;
      if (nextAllowed) {
        gov.updateAllowedWorkspaceIds[wsId] = true;
      } else {
        delete gov.updateAllowedWorkspaceIds[wsId];
      }
      writeGovernanceStore(gov);
      res.json({
        ok: true,
        workspaceId: wsId,
        updatesAllowed: nextAllowed,
        updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update Director paid update access.' });
    }
  });

  app.patch('/api/programmer/directors/:wsId/level', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const wsId = String(req.params.wsId || '').trim();
      const body = (req.body || {}) as { institutionLevel?: string };
      const rawLevel = String(body.institutionLevel || '').trim().toLowerCase();
      if (rawLevel !== 'all' && rawLevel !== 'school' && rawLevel !== 'college' && rawLevel !== 'university') {
        res.status(400).json({ error: 'Invalid institution level. Choose All Levels, School, College, or University.' });
        return;
      }
      const nextLevel = rawLevel as InstitutionLevel;
      const record = readSharedDbRecord();
      const allWorkspaces = getAllWorkspacesMap(record);
      const targetDb = allWorkspaces[wsId];
      if (!targetDb) {
        res.status(404).json({ error: `Director workspace "${wsId}" was not found.` });
        return;
      }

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
            readGovernanceStore().programmer?.name || 'Programmer',
            'director',
            `Programmer updated registered Education Level scope to ${INSTITUTION_LEVEL_META[nextLevel].label}`,
            'success'
          ),
          ...(Array.isArray(targetDb.securityLogs) ? targetDb.securityLogs : []),
        ].slice(0, 100),
      };

      const nextWorkspaces: Record<string, AcademyDB> = {
        ...allWorkspaces,
        [wsId]: updatedTargetDb,
      };
      const nextActiveId =
        record?.activeWorkspaceId && nextWorkspaces[record.activeWorkspaceId]
          ? record.activeWorkspaceId
          : wsId;
      const nextMainDb =
        nextActiveId === wsId
          ? updatedTargetDb
          : (record?.db as unknown as AcademyDB | undefined) || updatedTargetDb;
      writeSharedDbRecord(
        nextMainDb as unknown as StoredDbObj,
        nextWorkspaces as unknown as Record<string, StoredDbObj>,
        nextActiveId
      );

      res.json({
        ok: true,
        workspaceId: wsId,
        institutionLevel: nextLevel,
        db: nextMainDb,
        workspaces: nextWorkspaces,
        activeWorkspaceId: nextActiveId,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to update Director education level.' });
    }
  });

  app.post('/api/programmer/directors/:wsId/reveal-password', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const wsId = String(req.params.wsId || '').trim();
      const body = (req.body || {}) as { programmerPin?: string; programmerPassword?: string; deviceId?: string };
      const gov = readGovernanceStore();
      if (!gov.programmer) {
        res.status(401).json({ error: 'Programmer account is not initialized.' });
        return;
      }
      const pinOk = await verifyProgrammerQuickPinOrRespond(
        gov,
        String(body.programmerPin || ''),
        res,
        `Reveal Director Password (${wsId})`
      );
      if (!pinOk) return;
      const refreshedToken = auth.token;
      const blob = gov.directorPasswordVault?.[wsId];
      const plain = decryptDirectorPassword(blob);
      if (!plain) {
        res.status(404).json({
          error:
            'No recoverable password is stored yet for this Director (it may have been created before vault protection). Reset the Director password once to store a fresh encrypted copy.',
          refreshedToken,
        });
        return;
      }
      res.json({ ok: true, workspaceId: wsId, password: plain, refreshedToken });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to reveal Director password.' });
    }
  });

  app.delete('/api/programmer/directors/:wsId', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const wsId = String(req.params.wsId || '').trim();
      const body = (req.body || {}) as { directorPassword?: string };
      const dirPw = String(body.directorPassword || '');
      if (!dirPw) {
        res.status(400).json({ error: 'Director Master Password is required to delete this Director account.' });
        return;
      }
      const record = readSharedDbRecord();
      const allWorkspaces = getAllWorkspacesMap(record);
      const targetDb = allWorkspaces[wsId];
      if (!targetDb) {
        res.status(404).json({ error: `Director workspace "${wsId}" was not found.` });
        return;
      }
      const users = Array.isArray(targetDb.users) ? targetDb.users : [];
      const director = users.find((u) => u && u.role === 'director');
      if (
        !director ||
        !director.salt ||
        !director.passwordHash ||
        !verifyPassword(dirPw, director.salt, director.passwordHash, director.hashIterations || 1)
      ) {
        res.status(401).json({ error: 'Director Master Password is incorrect. Account was NOT deleted.' });
        return;
      }

      const nextWorkspaces: Record<string, AcademyDB> = { ...allWorkspaces };
      delete nextWorkspaces[wsId];
      const remainingIds = Object.keys(nextWorkspaces);
      const nextActiveId =
        record?.activeWorkspaceId && nextWorkspaces[record.activeWorkspaceId]
          ? record.activeWorkspaceId
          : remainingIds[0] || '';
      const nextMainDb = nextActiveId
        ? nextWorkspaces[nextActiveId]
        : createSeedDB(new Date(), { directorRegistered: false, emptyRecords: true });
      writeSharedDbRecord(
        nextMainDb as unknown as StoredDbObj,
        nextWorkspaces as unknown as Record<string, StoredDbObj>,
        nextActiveId
      );

      const gov = readGovernanceStore();
      delete gov.disabledWorkspaceIds[wsId];
      delete gov.updateAllowedWorkspaceIds[wsId];
      delete gov.workspaceAcceptedUpdates[wsId];
      delete gov.lockedWorkspaces[wsId];
      delete gov.directorPasswordVault[wsId];
      writeGovernanceStore(gov);

      res.json({
        ok: true,
        deletedWorkspaceId: wsId,
        db: nextMainDb,
        workspaces: nextWorkspaces,
        activeWorkspaceId: nextActiveId,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to delete Director account.' });
    }
  });

  app.post('/api/security/failed-attempt', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = (req.body || {}) as {
        attemptKey?: string;
        targetLabel?: string;
        reset?: boolean;
      };
      const gov = readGovernanceStore();
      const key = String(body.attemptKey || 'portal').trim();
      if (body.reset) {
        gov.failedAttemptsTracker = resetFailedPasswordAttempt(gov.failedAttemptsTracker, key);
        writeGovernanceStore(gov);
        res.json({ ok: true, attempts: 0, alertTriggered: false });
        return;
      }

      const fail = recordFailedPasswordAttempt(gov.failedAttemptsTracker, {
        attemptKey: key,
        targetLabel: String(body.targetLabel || 'Portal Sign In'),
        phoneMasked: gov.programmer?.phone ? maskDirectorPhone(gov.programmer.phone) : undefined,
      });
      gov.failedAttemptsTracker = fail.nextState;
      let channelSummary = 'Programmer Console';
      if (fail.triggeredAlert) {
        const dispatch = await dispatchProgrammerAlert(
          gov.programmer,
          '3x Wrong Password Alert',
          fail.triggeredAlert.message
        );
        channelSummary = dispatch.channelSummary;
        fail.triggeredAlert.deliveryChannel = channelSummary;
      }
      writeGovernanceStore(gov);

      res.json({
        ok: true,
        attempts: fail.attempts,
        alertTriggered: Boolean(fail.triggeredAlert),
        channelSummary,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to log security attempt.' });
    }
  });

  app.post('/api/director-reset-ticket/request', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = (req.body || {}) as { workspaceId?: string };
      const record = readSharedDbRecord();
      const ctx = findDirectorContext(record, body.workspaceId);
      if (!record || !ctx.director || !ctx.targetDb) {
        res.status(404).json({ error: 'Director account not found.' });
        return;
      }

      const gov = readGovernanceStore();
      const otp = String(crypto.randomInt(100000, 1000000));
      const otpSalt = createSalt(12);
      const otpHash = hashPassword(otp, otpSalt, 1200);
      const academyName = String(ctx.targetDb.securityConfig?.academyName || 'SmartCampus');
      const { ticket, lockEntry, alertMessage } = createDirectorPasswordChangeTicket({
        workspaceId: ctx.workspaceKey,
        academyName,
        directorName: ctx.director.name || 'Director',
        directorUsername: ctx.director.username || 'director',
        maskedPhone: gov.programmer?.phone ? maskDirectorPhone(gov.programmer.phone) : undefined,
        otpHash,
        otpSalt,
        otpPreview: otp,
      });

      gov.directorOtpTickets = [ticket, ...(gov.directorOtpTickets || [])].slice(0, 80);
      gov.lockedWorkspaces[ctx.workspaceKey] = lockEntry;
      const dispatch = await dispatchProgrammerAlert(
        gov.programmer,
        `${academyName} Director Password Change Request`,
        `${alertMessage} Programmer OTP: ${otp}`
      );
      gov.failedAttemptsTracker.alerts = [
        {
          id: `ALR-${Date.now().toString(36).toUpperCase()}`,
          kind: 'director-otp-request' as const,
          message: `${alertMessage} OTP: ${otp}`,
          targetLabel: `${academyName} (${ctx.director.username})`,
          phoneMasked: gov.programmer?.phone ? maskDirectorPhone(gov.programmer.phone) : undefined,
          deliveryChannel: dispatch.channelSummary,
          delivered: true,
          createdAt: Date.now(),
        },
        ...(gov.failedAttemptsTracker.alerts || []),
      ].slice(0, 120);
      writeGovernanceStore(gov);

      res.json({
        ok: true,
        ticketId: ticket.id,
        workspaceId: ctx.workspaceKey,
        lockedUntil: lockEntry.lockedUntil,
        lockedWorkspaces: gov.lockedWorkspaces,
        message: `${academyName} Director account is now locked for up to 5 days. A single-use OTP has been dispatched to the Programmer's device${gov.programmer?.phone ? ` (${maskDirectorPhone(gov.programmer.phone)})` : ''}. If unused after 5 days, it auto-expires and you can sign in with your previous password.`,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to submit Director OTP lock request.' });
    }
  });

  app.post('/api/director-reset-ticket/resolve', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Only an authenticated Programmer can resolve Director password OTP tickets.' });
        return;
      }
      const body = (req.body || {}) as { ticketId?: string; otp?: string; newPassword?: string };
      const ticketId = String(body.ticketId || '').trim();
      const otpCode = String(body.otp || '').replace(/\s+/g, '');
      const newPassword = String(body.newPassword || '');
      if (!ticketId || !otpCode || !newPassword) {
        res.status(400).json({ error: 'Ticket ID, single-use OTP, and new password are required.' });
        return;
      }
      if (evaluatePasswordStrength(newPassword).score < 2) {
        res.status(400).json({ error: 'New Director password must be at least 8 characters with letters and numbers.' });
        return;
      }

      const gov = readGovernanceStore();
      const resolved = resolveDirectorOtpTicket({
        tickets: gov.directorOtpTickets,
        lockedWorkspaces: gov.lockedWorkspaces,
        ticketId,
        verifyOtp: (otpHash, otpSalt) => verifyPassword(otpCode, otpSalt, otpHash, 1200),
      });
      gov.directorOtpTickets = resolved.tickets;
      gov.lockedWorkspaces = resolved.lockedWorkspaces;
      if (!resolved.ok || !resolved.ticket) {
        writeGovernanceStore(gov);
        res.status(400).json({ error: resolved.error || 'OTP ticket verification failed.' });
        return;
      }

      const record = readSharedDbRecord();
      const ctx = findDirectorContext(record, resolved.ticket.workspaceId);
      if (!record || !ctx.director || !ctx.targetDb) {
        res.status(404).json({ error: 'Director workspace not found on server.' });
        return;
      }

      const rotated = rotateDirectorPassword(
        ctx.targetDb as unknown as AcademyDB,
        String(ctx.director.id || ''),
        null,
        newPassword
      );
      const updatedTargetDb = rotated.db as unknown as StoredDbObj;

      // Also re-key encrypted vault if configured
      const secretsMap = readOtpSecretsMap();
      const secretKey = secretsMap[ctx.workspaceKey]?.vault ? ctx.workspaceKey : 'default';
      const existingVault = secretsMap[secretKey]?.vault;
      if (existingVault?.enabled) {
        const uname = String(ctx.director.username || existingVault.directorUsername || 'director').trim();
        const [newSession, newBundle] = await Promise.all([
          createAgileEncryptionSession(uname, newPassword, 100000),
          createPortalEncryptionBundle(uname, newPassword, 150000),
        ]);
        const updatedVaultCfg: DirectorVaultServerConfig = {
          ...existingVault,
          directorUsername: uname,
          session: newSession,
          portalBundle: newBundle,
          directorVaultKeyHex: rotated.newVaultKey,
        };
        secretsMap[secretKey].vault = updatedVaultCfg;
        secretsMap[secretKey].updatedAt = new Date().toISOString();
        writeOtpSecretsMap(secretsMap);
        await writeEncryptedDirectorVaultFiles(secretKey, updatedTargetDb as Record<string, unknown>, updatedVaultCfg);
      }

      const workspacesCopy = { ...(record.workspaces || {}) } as Record<string, StoredDbObj>;
      if (ctx.isWorkspaceEntry && ctx.workspaceKey !== 'default') {
        workspacesCopy[ctx.workspaceKey] = updatedTargetDb;
      }
      const nextMainDb =
        record.activeWorkspaceId === ctx.workspaceKey || !record.activeWorkspaceId ? updatedTargetDb : record.db;
      gov.directorPasswordVault[ctx.workspaceKey] = encryptDirectorPassword(newPassword);
      writeSharedDbRecord(nextMainDb, workspacesCopy, record.activeWorkspaceId);
      writeGovernanceStore(gov);

      res.json({
        ok: true,
        ticket: resolved.ticket,
        lockedWorkspaces: gov.lockedWorkspaces,
        db: nextMainDb,
        workspaces: workspacesCopy,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to resolve OTP ticket.' });
    }
  });

  const getSharedUpdateDirs = (): string[] => {
    const dirs = [EXPORTS_DIR];
    if (process.platform === 'win32') {
      if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'BFA Academy'));
      if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'BFA Academy'));
      for (const key of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
        if (process.env[key]) dirs.push(path.join(String(process.env[key]), 'Documents', 'BFA Academy'));
      }
    } else if (process.platform === 'darwin') {
      dirs.push(path.join(os.homedir(), 'Library', 'Application Support', 'BFA Academy'));
    } else {
      dirs.push(path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'bfa-academy'));
    }
    dirs.push(path.join(os.homedir(), 'Documents', 'BFA Academy'));
    return Array.from(new Set(dirs.map((d) => path.resolve(d))));
  };

  const getPendingUpdateCandidatePaths = (): Array<{ dir: string; file: string }> => [
    ...getSharedUpdateDirs().map((dir) => ({ dir, file: 'pending-update.json' })),
    { dir: path.resolve(__dirname, 'updates'), file: 'latest-update.json' },
  ];

  const copyDirRecursiveSync = (srcDir: string, destDir: string) => {
    fs.mkdirSync(destDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const src = path.join(srcDir, entry.name);
      const dest = path.join(destDir, entry.name);
      if (entry.isDirectory()) copyDirRecursiveSync(src, dest);
      else if (entry.isFile()) fs.copyFileSync(src, dest);
    }
  };

  const findStagedPendingDist = (): string | null => {
    for (const base of getSharedUpdateDirs()) {
      const candidate = path.resolve(base, 'pending-dist');
      if (!candidate.startsWith(base + path.sep)) continue;
      if (fs.existsSync(path.join(candidate, 'index.html'))) return candidate;
    }
    return null;
  };

  const promotePendingDistToActive = (): boolean => {
    const stagedPath = findStagedPendingDist();
    if (!stagedPath) return false;
    const targetBase = path.dirname(stagedPath);
    const activePath = path.resolve(targetBase, 'active-dist');
    const backupPath = path.resolve(targetBase, 'active-dist.bak');
    if (!activePath.startsWith(targetBase + path.sep) || !backupPath.startsWith(targetBase + path.sep)) {
      return false;
    }
    try {
      fs.rmSync(backupPath, { recursive: true, force: true });
      if (fs.existsSync(activePath)) fs.renameSync(activePath, backupPath);
      try {
        fs.renameSync(stagedPath, activePath);
      } catch {
        copyDirRecursiveSync(stagedPath, activePath);
        fs.rmSync(stagedPath, { recursive: true, force: true });
      }
      fs.rmSync(backupPath, { recursive: true, force: true });
      return fs.existsSync(path.join(activePath, 'index.html'));
    } catch {
      return false;
    }
  };

  const sanitizeIncomingManifest = (raw: unknown) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    const title = String(obj.title || '').trim().slice(0, 160);
    const summary = String(obj.summary || '').trim().slice(0, 600);
    const version = String(obj.version || '1.0.1').trim().slice(0, 40);
    if (!title || !summary) return null;
    const releasedAt =
      typeof obj.releasedAt === 'number' && Number.isFinite(obj.releasedAt) && obj.releasedAt > 0
        ? Math.floor(obj.releasedAt)
        : Date.now();
    const dateRaw = String(obj.date || new Date(releasedAt).toISOString().slice(0, 10)).slice(0, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : new Date(releasedAt).toISOString().slice(0, 10);
    const featureKey =
      String(obj.featureKey || title)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 100) || 'software_update';
    const detailsList = Array.isArray(obj.details)
      ? obj.details.map((s) => String(s || '').trim().slice(0, 260)).filter(Boolean)
      : String(obj.details || '')
          .split(/\r?\n/)
          .map((s) => s.replace(/^[-*•]\s*/, '').trim().slice(0, 260))
          .filter(Boolean);
    const details = (detailsList.length > 0 ? detailsList : [summary]).slice(0, 25);
    const id =
      String(obj.id || `UPD-${releasedAt.toString(36).toUpperCase()}`)
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 128) || `UPD-${releasedAt.toString(36).toUpperCase()}`;
    const sourceHashRaw = typeof obj.sourceHash === 'string' ? obj.sourceHash.trim() : '';
    const sourceHash = /^[a-fA-F0-9]{6,128}$/.test(sourceHashRaw) ? sourceHashRaw : undefined;
    const changedFiles = Array.isArray(obj.changedFiles)
      ? obj.changedFiles.map((s) => String(s || '').trim().slice(0, 180)).filter(Boolean).slice(0, 15)
      : undefined;
    return {
      id,
      version,
      date,
      title,
      featureKey,
      summary,
      details,
      releasedAt,
      ...(sourceHash ? { sourceHash } : {}),
      ...(changedFiles && changedFiles.length > 0 ? { changedFiles } : {}),
      hasStagedAppBundle: Boolean(obj.hasStagedAppBundle),
    };
  };

  const detectLocalPendingUpdate = (gov: GovernanceStore) => {
    const existingIds = new Set((gov.updates || []).map((u) => u.id));
    const approvedHashes = new Set(gov.approvedSourceHashes || []);
    const stagedPresent = Boolean(findStagedPendingDist());
    for (const candidate of getPendingUpdateCandidatePaths()) {
      const target = path.resolve(candidate.dir, path.basename(candidate.file));
      if (!target.startsWith(path.resolve(candidate.dir) + path.sep)) continue;
      if (!fs.existsSync(target)) continue;
      try {
        const stat = fs.statSync(target);
        if (!stat.isFile() || stat.size > 256 * 1024) continue;
        const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
        const manifest = sanitizeIncomingManifest(parsed);
        if (!manifest) continue;
        if (existingIds.has(manifest.id)) continue;
        if (manifest.sourceHash && approvedHashes.has(manifest.sourceHash)) continue;
        return {
          ...manifest,
          sourceFile: path.basename(target),
          hasStagedAppBundle: stagedPresent || manifest.hasStagedAppBundle,
        };
      } catch {
        // Ignore malformed local manifest file
      }
    }
    return null;
  };

  const consumePendingUpdateFiles = (approvedId: string, approvedHash?: string) => {
    for (const candidate of getPendingUpdateCandidatePaths()) {
      const target = path.resolve(candidate.dir, path.basename(candidate.file));
      if (!target.startsWith(path.resolve(candidate.dir) + path.sep)) continue;
      if (!fs.existsSync(target)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
        const idMatches = parsed?.id === approvedId;
        const hashMatches = Boolean(approvedHash && parsed?.sourceHash === approvedHash);
        if (idMatches || hashMatches) {
          fs.unlinkSync(target);
        }
      } catch {
        // Non-fatal cleanup error
      }
    }
  };

  app.get('/api/programmer/pending-update', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const gov = readGovernanceStore();
      res.json({ ok: true, pendingUpdate: detectLocalPendingUpdate(gov) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to check pending updates.' });
    }
  });

  app.post('/api/programmer/approve-pending-update', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const gov = readGovernanceStore();
      if (!gov.programmer?.initialized) {
        res.status(400).json({ error: 'Programmer account has not been initialized.' });
        return;
      }
      const body = (req.body || {}) as { programmerPin?: string; programmerPassword?: string; manifest?: unknown };
      const pinOk = await verifyProgrammerQuickPinOrRespond(
        gov,
        String(body.programmerPin || ''),
        res,
        'Approve Pending Update'
      );
      if (!pinOk) return;
      const manifest = body.manifest
        ? sanitizeIncomingManifest(body.manifest)
        : detectLocalPendingUpdate(gov);
      if (!manifest) {
        res.status(400).json({ error: 'No valid pending update package found to approve.' });
        return;
      }
      const appBundleApplied = promotePendingDistToActive();
      const withoutDup = (gov.updates || []).filter((u) => u.id !== manifest.id);
      gov.updates = [manifest, ...withoutDup].slice(0, 50);
      if (manifest.sourceHash && !gov.approvedSourceHashes.includes(manifest.sourceHash)) {
        gov.approvedSourceHashes = [manifest.sourceHash, ...gov.approvedSourceHashes].slice(0, 100);
      }
      writeGovernanceStore(gov);
      consumePendingUpdateFiles(manifest.id, manifest.sourceHash);
      res.json({ ok: true, release: manifest, updates: gov.updates, appBundleApplied });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to approve pending update.' });
    }
  });

  app.get('/api/updates/latest-source-changes', (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Access-Control-Allow-Origin', '*');
      const gov = readGovernanceStore();
      const detected = detectWorkspaceSourceChanges(__dirname, {
        previousUpdates: gov.updates || [],
        approvedSourceHashes: gov.approvedSourceHashes || [],
      });
      res.json({ ok: true, ...detected });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to detect AI Studio changes.' });
    }
  });

  app.post('/api/programmer/detect-aistudio-changes', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const gov = readGovernanceStore();
      const body = (req.body || {}) as { sourceUrl?: string; sourceUrls?: string[] };
      const rawUrls = normalizeAiStudioSourceUrls(
        Array.isArray(body.sourceUrls) && body.sourceUrls.length > 0 ? body.sourceUrls : body.sourceUrl || ''
      );
      const safeUrls = rawUrls.filter((u) => isSafeRemoteUpdateUrl(u)).slice(0, 12);
      const hasLocalSource = fs.existsSync(path.join(__dirname, 'src', 'App.tsx'));

      type CandidateManifest = NonNullable<ReturnType<typeof sanitizeIncomingManifest>> & {
        changedFiles?: string[];
        sourceUrl?: string;
      };
      const candidates: Array<{
        sourceUrl: string;
        manifest: CandidateManifest;
        changedFiles: string[];
        alreadyPackaged: boolean;
      }> = [];
      const reachableUrls: string[] = [];
      const failedUrls: Array<{ url: string; reason: string }> = [];

      if (safeUrls.length > 0) {
        const remoteResults = await Promise.allSettled(
          safeUrls.map(async (remoteUrl) => {
            const resp = await fetch(`${remoteUrl}/api/updates/latest-source-changes`, {
              headers: { Accept: 'application/json' },
              redirect: 'manual',
              signal: AbortSignal.timeout(8000),
            });
            if (!resp.ok) {
              throw new Error(`HTTP ${resp.status}`);
            }
            const remoteData = (await resp.json()) as {
              manifest?: unknown;
              changedFiles?: string[];
              alreadyPackaged?: boolean;
            };
            const sanitized = sanitizeIncomingManifest(remoteData.manifest);
            if (!sanitized) {
              throw new Error('No update manifest returned');
            }
            return {
              sourceUrl: remoteUrl,
              manifest: { ...sanitized, sourceUrl: remoteUrl },
              changedFiles: Array.isArray(remoteData.changedFiles) ? remoteData.changedFiles : [],
              alreadyPackaged: Boolean(remoteData.alreadyPackaged),
            };
          })
        );
        remoteResults.forEach((result, idx) => {
          const url = safeUrls[idx];
          if (result.status === 'fulfilled') {
            reachableUrls.push(url);
            candidates.push(result.value);
          } else {
            failedUrls.push({
              url,
              reason: result.reason instanceof Error ? result.reason.message : 'Unreachable',
            });
          }
        });
      }

      if (hasLocalSource) {
        const detected = detectWorkspaceSourceChanges(__dirname, {
          previousUpdates: gov.updates || [],
          approvedSourceHashes: gov.approvedSourceHashes || [],
        });
        const localSanitized = sanitizeIncomingManifest(detected.manifest);
        if (localSanitized) {
          candidates.push({
            sourceUrl: 'local-workspace',
            manifest: { ...localSanitized, sourceUrl: 'local-workspace' },
            changedFiles: detected.changedFiles || [],
            alreadyPackaged: Boolean(detected.alreadyPackaged),
          });
        }
      }

      const newest = selectNewestRemoteCandidate(candidates);
      if (!newest) {
        const reason =
          !hasLocalSource && safeUrls.length === 0
            ? 'Add at least one valid public AI Studio chat URL (https://ais-pre-...) to scan for updates.'
            : failedUrls.length > 0
            ? `Could not reach linked AI Studio chat URLs (${failedUrls.map((f) => f.reason).slice(0, 2).join(', ')}).`
            : 'No valid AI Studio changes detected to package.';
        res.status(failedUrls.length > 0 ? 502 : 400).json({ error: reason, checkedUrls: safeUrls, failedUrls });
        return;
      }

      const detectedManifest = newest.manifest;
      const changedFiles = newest.changedFiles || [];
      const alreadyPackaged = Boolean(newest.alreadyPackaged);
      const matchedSourceUrl = newest.sourceUrl;

      const targets = resolveUpdateOutputTargets(__dirname);
      writeManifestToTargets(detectedManifest, targets);

      let hasStagedAppBundle = Boolean(detectedManifest.hasStagedAppBundle);
      const localDistDir = path.join(__dirname, 'dist');
      if (fs.existsSync(path.join(localDistDir, 'index.html'))) {
        const staged = stageDistBundleToDirs(localDistDir, [EXPORTS_DIR, ...getSharedUpdateDirectories()], {
          id: detectedManifest.id,
          version: detectedManifest.version,
          sourceHash: detectedManifest.sourceHash,
        });
        if (staged.staged.length > 0) hasStagedAppBundle = true;
      }

      res.json({
        ok: true,
        alreadyPackaged,
        downloadedToPc: true,
        changedFiles,
        checkedUrls: safeUrls,
        reachableUrls,
        failedUrls,
        matchedSourceUrl,
        detectedPackage: {
          ...detectedManifest,
          changedFiles,
          hasStagedAppBundle,
          sourceUrl: matchedSourceUrl,
          sourceFile: 'aistudio-detector',
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to detect AI Studio changes.' });
    }
  });

  app.post('/api/programmer/broadcast-director-update', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Programmer authentication required.' });
        return;
      }
      const gov = readGovernanceStore();
      const body = (req.body || {}) as {
        manifest?: unknown;
        lockDirectorsByDefault?: boolean;
      };
      const manifest = body.manifest
        ? sanitizeIncomingManifest(body.manifest)
        : detectLocalPendingUpdate(gov);
      if (!manifest) {
        res.status(400).json({
          error: 'No downloaded update package found. Click "Detect AI Studio Changes & Download Update" first.',
        });
        return;
      }

      const appBundleApplied = promotePendingDistToActive();
      const withoutDup = (gov.updates || []).filter((u) => u.id !== manifest.id);
      gov.updates = [manifest, ...withoutDup].slice(0, 50);
      if (manifest.sourceHash && !gov.approvedSourceHashes.includes(manifest.sourceHash)) {
        gov.approvedSourceHashes = [manifest.sourceHash, ...gov.approvedSourceHashes].slice(0, 100);
      }
      // Lock all Directors by default on new notification so they must request Programmer permission first
      if (body.lockDirectorsByDefault !== false) {
        gov.updateAllowedWorkspaceIds = {};
      }
      writeGovernanceStore(gov);
      consumePendingUpdateFiles(manifest.id, manifest.sourceHash);

      res.json({
        ok: true,
        release: manifest,
        updates: gov.updates,
        updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
        appBundleApplied,
        lockedByDefault: body.lockDirectorsByDefault !== false,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to send Director update notification.' });
    }
  });

  app.get('/api/updates', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const wsId = String(req.query.workspaceId || 'default').trim();
      const gov = readGovernanceStore();
      const updates = gov.updates || [];
      const acceptedHistory = gov.workspaceAcceptedUpdates[wsId] || [];
      const acceptedIds = new Set(acceptedHistory.map((h) => h.updateId));
      const detectedPending = detectLocalPendingUpdate(gov);
      res.json({
        ok: true,
        updates,
        acceptedHistory,
        updatesAllowed: Boolean(gov.updateAllowedWorkspaceIds?.[wsId]),
        pendingCount: updates.filter((u) => !acceptedIds.has(u.id)).length,
        localPackagePending: Boolean(detectedPending),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to list updates.' });
    }
  });

  app.post('/api/updates', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const auth = verifyProgrammerAuthHeader(req);
      if (!auth) {
        res.status(401).json({ error: 'Only an authenticated Programmer may publish software updates.' });
        return;
      }
      const body = (req.body || {}) as {
        version?: string;
        date?: string;
        title?: string;
        featureKey?: string;
        summary?: string;
        details?: string[] | string;
        lockDirectorsByDefault?: boolean;
      };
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
        res.status(400).json({ error: 'Update title and summary are required.' });
        return;
      }
      const gov = readGovernanceStore();
      const rel = {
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
      writeGovernanceStore(gov);
      res.json({
        ok: true,
        release: rel,
        updates: gov.updates,
        updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to publish update.' });
    }
  });

  app.post('/api/updates/accept', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const gov = readGovernanceStore();
      if (!gov.programmer?.initialized) {
        res.status(400).json({ error: 'Programmer account has not been initialized.' });
        return;
      }
      const body = (req.body || {}) as {
        workspaceId?: string;
        directorPassword?: string;
        programmerPassword?: string;
        selectedUpdateIds?: string[];
      };
      const wsId = String(body.workspaceId || '').trim();
      const updatesAllowed = Boolean(gov.updateAllowedWorkspaceIds?.[wsId]);
      const dirPw = String(body.directorPassword || '');
      const sharedRec = readSharedDbRecord();
      const strictDir = findStrictWorkspaceDirector(
        sharedRec?.workspaces as Record<string, { users?: StoredUser[] }> | undefined,
        wsId
      );
      const dirPwValid = Boolean(
        wsId &&
          dirPw &&
          strictDir?.director?.salt &&
          strictDir?.director?.passwordHash &&
          verifyPassword(
            dirPw,
            strictDir.director.salt,
            strictDir.director.passwordHash,
            strictDir.director.hashIterations || 1
          )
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
        res.status(authCheck.status).json({ error: authCheck.error });
        return;
      }
      const existingAccepted = gov.workspaceAcceptedUpdates[wsId] || [];
      const resUpdates = resolveSelectiveUpdates({
        allUpdates: gov.updates || [],
        existingAccepted,
        selectedUpdateIds: Array.isArray(body.selectedUpdateIds) ? body.selectedUpdateIds : [],
        acceptedAtISO: new Date().toISOString(),
        acceptedBy: authCheck.acceptedBy,
      });
      gov.workspaceAcceptedUpdates[wsId] = resUpdates.acceptedHistory;
      writeGovernanceStore(gov);

      res.json({
        ok: true,
        acceptedBy: authCheck.acceptedBy,
        updatesAllowed,
        acceptedIds: resUpdates.acceptedIds,
        acceptedHistory: resUpdates.acceptedHistory,
        enabledFeatureKeys: resUpdates.enabledFeatureKeys,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to accept software updates.' });
    }
  });

  app.post('/api/parent-alerts/send-batch', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = (req.body || {}) as {
        date?: string;
        academyName?: string;
        recipients?: Array<{
          studentId?: string;
          studentName?: string;
          phone?: string;
          status?: 'Absent' | 'Leave';
          message?: string;
        }>;
      };
      const recipients = Array.isArray(body.recipients) ? body.recipients : [];
      if (recipients.length === 0) {
        res.status(400).json({ error: 'No Absent or Leave students selected for this date.' });
        return;
      }
      const targetDate = String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const academy = String(body.academyName || 'SmartCampus');
      const secretsMap = readOtpSecretsMap();
      const anySecret = Object.values(secretsMap).find((s) => s.ntfyTopic || (s.telegramBotToken && s.telegramChatId));

      let ntfySent = false;
      let telegramSent = false;
      const summaryLines = recipients
        .slice(0, 25)
        .map((r) => `• ${r.studentName} (${r.status}) — ${r.phone || 'No phone'}`);
      const digest = `${academy} Attendance Alert (${targetDate}) — ${recipients.length} Absent/Leave:\n${summaryLines.join('\n')}${recipients.length > 25 ? `\n... +${recipients.length - 25} more` : ''}`;

      if (anySecret?.ntfyTopic) {
        const safeTopic = sanitizeNtfyTopic(anySecret.ntfyTopic);
        if (safeTopic) {
          try {
            const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(safeTopic)}`, {
              method: 'POST',
              headers: { Title: `${academy} Parent Attendance Batch (${targetDate})`, Tags: 'mega' },
              body: digest,
              signal: AbortSignal.timeout(5000),
            });
            ntfySent = resp.ok;
          } catch {
            // fallback queued locally
          }
        }
      }
      if (anySecret?.telegramBotToken && anySecret?.telegramChatId) {
        const tg = sanitizeTelegramConfig(anySecret.telegramBotToken, anySecret.telegramChatId);
        if (tg.ok && tg.botToken && tg.chatId) {
          try {
            const resp = await fetch(`https://api.telegram.org/bot${tg.botToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: tg.chatId, text: digest }),
              signal: AbortSignal.timeout(5000),
            });
            telegramSent = resp.ok;
          } catch {
            // fallback queued locally
          }
        }
      }

      const batchId = `BATCH-${Date.now().toString(36).toUpperCase()}`;
      const channels = [
        'Zero-Cost Local Queue ($0)',
        ...(ntfySent ? ['ntfy Broadcast'] : []),
        ...(telegramSent ? ['Telegram Broadcast'] : []),
      ];
      const gov = readGovernanceStore();
      gov.parentAlertBatches = [
        {
          batchId,
          date: targetDate,
          totalQueued: recipients.length,
          channelSummary: channels.join(' + '),
          createdAt: Date.now(),
        },
        ...(gov.parentAlertBatches || []),
      ].slice(0, 60);
      writeGovernanceStore(gov);

      res.json({
        ok: true,
        date: targetDate,
        totalQueued: recipients.length,
        ntfySent,
        telegramSent,
        channelSummary: channels.join(' + '),
        batchId,
        costUsd: 0,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to process parent batch alert.' });
    }
  });

  app.post('/api/gemini/search', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        query?: string;
        role?: string;
        userName?: string;
        academyName?: string;
      };
      const query = String(body.query || '').trim();
      if (!query) {
        res.status(400).json({ error: 'Please enter a search query.' });
        return;
      }

      const ai = getGenAI();
      const systemInstruction = buildRoleSystemInstruction(
        String(body.role || 'director'),
        String(body.userName || ''),
        String(body.academyName || 'SmartCampus')
      );

      let response;
      try {
        response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: query,
          config: {
            systemInstruction,
            tools: [{ googleSearch: {} }],
          },
        });
      } catch (primaryErr) {
        const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        if (!/high demand|unavailable|overloaded|503|429|resource_exhausted|temporarily/i.test(msg)) {
          throw primaryErr;
        }
        response = await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: query,
          config: {
            systemInstruction,
            tools: [{ googleSearch: {} }],
          },
        });
      }

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const seenUris = new Set<string>();
      const sources: { title: string; uri: string }[] = [];
      for (const chunk of rawChunks) {
        const uri = chunk.web?.uri;
        if (uri && !seenUris.has(uri)) {
          seenUris.add(uri);
          sources.push({
            uri,
            title: chunk.web?.title || uri,
          });
        }
      }

      res.json({
        answer: response.text || 'No response generated.',
        sources,
      });
    } catch (err) {
      const { message, status } = extractGeminiError(err, 'Failed to query Gemini Search Grounding.');
      res.status(status).json({ error: message });
    }
  });

  const prepareAssistantRequest = (rawBody: unknown) => {
    const body = (rawBody || {}) as {
      message?: string;
      history?: { role?: string; text?: string }[];
      role?: string;
      userName?: string;
      academyName?: string;
      institutionLevel?: string;
      language?: string;
      deepReasoning?: boolean;
      contextSnapshot?: string;
    };
    const message = String(body.message || '').trim();
    const safeRole = String(body.role || 'director');
    const safeUser = String(body.userName || 'User');
    const safeAcademy = String(body.academyName || 'SmartCampus');
    const safeLevel = String(body.institutionLevel || 'all');
    const langPref = String(body.language || 'auto');

    const langDirective =
      langPref === 'rur'
        ? 'Respond primarily in natural, polite Roman Urdu mixed with clear English academic/admin terms.'
        : langPref === 'ur'
        ? 'Respond primarily in clear Urdu script (اردو) with crisp headings and formatting.'
        : langPref === 'en'
        ? 'Respond in clear, professional English.'
        : 'Match the language of the user query (English, Roman Urdu, or Urdu script) naturally.';

    const baseRole = buildRoleSystemInstruction(safeRole, safeUser, safeAcademy);
    const snapshotText = String(body.contextSnapshot || '').trim().slice(0, 18000);

    const systemInstruction = [
      baseRole,
      `Institution Scope: ${safeAcademy} (Level: ${safeLevel}).`,
      langDirective,
      'Strict Data Accuracy Rules:',
      '1. When citing any student name, roll number, fee paid/due, attendance percentage, exam marks, or class count, rely ONLY on the VERIFIED CAMPUS RECORDS SNAPSHOT below.',
      '2. Never invent, guess, or fabricate student records, balances, or scores. If something is not present in the snapshot (or hidden due to role permissions), state that clearly.',
      '3. You MAY freely use general knowledge to help with study plans, explaining math/science/DIT/programming concepts, drafting polite WhatsApp parent messages, creating lesson plans, or suggesting institutional improvements.',
      '4. Format answers cleanly using concise headings, bullet points, or compact markdown tables when helpful.',
      snapshotText
        ? `\n--- VERIFIED CAMPUS RECORDS SNAPSHOT (ROLE-SCOPED FOR ${safeRole.toUpperCase()}) ---\n${snapshotText}`
        : '\nNo campus records snapshot was attached.',
    ].join('\n');

    const mappedHistory = Array.isArray(body.history)
      ? body.history
          .filter(
            (h) =>
              (h?.role === 'user' || h?.role === 'model') &&
              typeof h.text === 'string' &&
              h.text.trim().length > 0
          )
          .slice(-14)
          .map((h) => ({
            role: h.role as 'user' | 'model',
            parts: [{ text: String(h.text).trim().slice(0, 6000) }],
          }))
      : [];

    const thinkingLevel = body.deepReasoning ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;
    return { message, systemInstruction, mappedHistory, thinkingLevel };
  };

  app.post('/api/gemini/assistant/stream', async (req, res) => {
    const { message, systemInstruction, mappedHistory, thinkingLevel } = prepareAssistantRequest(req.body);
    if (!message) {
      res.status(400).json({ error: 'Please enter a message for the Cloud AI Assistant.' });
      return;
    }

    let ai: GoogleGenAI;
    try {
      ai = getGenAI();
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'GEMINI_API_KEY is not configured.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const streamModel = async (modelId: string, useThinking: boolean) => {
      const chat = ai.chats.create({
        model: modelId,
        history: mappedHistory,
        config: {
          systemInstruction,
          ...(useThinking ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      });
      const stream = await chat.sendMessageStream({ message });
      let emittedAny = false;
      for await (const chunk of stream) {
        const piece = chunk.text || '';
        if (piece) {
          emittedAny = true;
          writeEvent({ chunk: piece, model: modelId });
        }
      }
      if (!emittedAny) {
        writeEvent({ chunk: 'No response generated.', model: modelId });
      }
      writeEvent({ done: true, model: modelId });
    };

    try {
      try {
        await streamModel('gemini-4-hydrogen', true);
      } catch (primaryErr) {
        const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        const isTransient =
          /high demand|unavailable|overloaded|503|429|resource_exhausted|temporarily/i.test(msg);
        if (!isTransient) throw primaryErr;
        await streamModel('gemini-3.5-flash-lite', false);
      }
    } catch (err) {
      const { message } = extractGeminiError(err, 'Failed to reach Cloud AI Assistant.');
      writeEvent({ error: message });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.post('/api/gemini/assistant', async (req, res) => {
    try {
      const { message, systemInstruction, mappedHistory, thinkingLevel } = prepareAssistantRequest(req.body);
      if (!message) {
        res.status(400).json({ error: 'Please enter a message for the Cloud AI Assistant.' });
        return;
      }

      const ai = getGenAI();
      const attemptModel = async (modelId: string, useThinking: boolean) => {
        const chat = ai.chats.create({
          model: modelId,
          history: mappedHistory,
          config: {
            systemInstruction,
            ...(useThinking ? { thinkingConfig: { thinkingLevel } } : {}),
          },
        });
        const response = await chat.sendMessage({ message });
        return {
          reply: response.text || 'No response generated.',
          model: modelId,
        };
      };

      let result: { reply: string; model: string };
      try {
        result = await attemptModel('gemini-4-hydrogen', true);
      } catch (primaryErr) {
        const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        const isTransient =
          /high demand|unavailable|overloaded|503|429|resource_exhausted|temporarily/i.test(msg);
        if (!isTransient) throw primaryErr;
        result = await attemptModel('gemini-3.5-flash-lite', false);
      }

      res.json({
        ok: true,
        reply: result.reply,
        model: result.model,
      });
    } catch (err) {
      const { message, status } = extractGeminiError(err, 'Failed to reach Cloud AI Assistant.');
      res.status(status).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
    const reqUrl = new URL(req.url || '/live', `http://${req.headers.host || 'localhost'}`);
    const role = reqUrl.searchParams.get('role') || 'director';
    const userName = reqUrl.searchParams.get('name') || 'User';
    const academyName = reqUrl.searchParams.get('academy') || 'SmartCampus';

    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    if (!liveAi) {
      sendJson({
        error:
          'Voice Tutor requires an internet connection and GEMINI_API_KEY on the server. Offline campus records search remains available anytime.',
      });
      clientWs.close();
      return;
    }

    try {
      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: pickVoiceForRole(role),
              },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: buildRoleSystemInstruction(role, userName, academyName),
        },
        callbacks: {
          onopen: () => {
            sendJson({ ready: true, voice: pickVoiceForRole(role) });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              sendJson({ inputTranscript: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              sendJson({ outputTranscript: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendJson({ audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              sendJson({ interrupted: true });
            }
            if (content?.turnComplete) {
              sendJson({ turnComplete: true });
            }
          },
          onerror: (ev: ErrorEvent) => {
            const raw = String(ev?.message || '').replace(/\s+/g, ' ').trim();
            const safeMsg =
              !raw || raw.endsWith(':') || /^unexpected server response/i.test(raw)
                ? 'Unable to reach Gemini Live Voice API (check internet access and GEMINI_API_KEY). Offline Voice Search works anytime without internet.'
                : raw;
            sendJson({ error: safeMsg });
          },
          onclose: () => {
            if (!closed) {
              sendJson({ closed: true });
            }
          },
        },
      });
    } catch (err) {
      const rawMsg = (err instanceof Error ? err.message : String(err || '')).replace(/\s+/g, ' ').trim();
      const msg =
        rawMsg && !rawMsg.endsWith(':') && !/^unexpected server response\s*:?\s*$/i.test(rawMsg)
          ? rawMsg
          : 'Unable to reach Gemini Live Voice API (check internet access and GEMINI_API_KEY). Offline Voice Search works anytime without internet.';
      sendJson({ error: msg });
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session) return;
      try {
        const msg = JSON.parse(raw.toString()) as { audio?: string; text?: string };
        if (msg.audio) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text && msg.text.trim()) {
          session.sendRealtimeInput({ text: msg.text.trim() });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // Ignore cleanup errors
      }
    });
  });

  httpServer.on('upgrade', (request, socket, head) => {
    socket.on('error', () => {
      // Prevent unhandled socket upgrade errors
    });
    try {
      const pathname = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`).pathname;
      if (pathname === '/live') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      } else {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    if (process.env.DISABLE_HMR === undefined) {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Prevent Vite 8's @vite/client from attempting a failing port-24678 HMR WebSocket when HMR is disabled
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed) {
          next();
          return;
        }
        const patched = transformed.code
          .replace(/console\.debug\(["']\[vite\] connecting\.\.\.["']\);?/g, '')
          .replace(/ws\.send\(JSON\.stringify\(data\)\);/g, 'if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));')
          .replace(
            /async connect\(handlers\)\s*\{[\s\S]*?throw e;\s*\}\s*\}/,
            'async connect() { return; }'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(patched);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use('/assets', express.static(path.join(distDir, 'assets'), { maxAge: '30d', immutable: true }));
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartCampus server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SmartCampus server:', err);
  process.exit(1);
});
