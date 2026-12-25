'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const vaultRuntime = require('./vaultRuntime.cjs');

const OTP_SECRETS_FILENAME = 'bfa-otp-secrets.json';
const GOVERNANCE_FILENAME = 'bfa-governance.json';
const VAULT_XLSX_FILENAME = 'BFA_Director_Vault.xlsx';
const VAULT_PORTAL_FILENAME = 'BFA_Director_Vault_Portal.html';
const EXTERNAL_VAULT_META_PATH = path.join(os.homedir(), '.bfa-academy-director-vault.json');

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total <= maxBytes) chunks.push(chunk);
    });
    req.on('end', () => {
      if (total > maxBytes) {
        reject(new Error('Payload too large.'));
        return;
      }
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON request payload.'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function getQueryParams(fullUrl) {
  try {
    const u = new URL(fullUrl || '/', 'http://127.0.0.1');
    return u.searchParams;
  } catch {
    return new URLSearchParams();
  }
}

function maskVaultUsername(uname) {
  const s = String(uname || '').trim();
  if (!s) return '';
  if (s.length <= 2) return `${s[0]}*`;
  return `${s.slice(0, 2)}${'*'.repeat(Math.min(6, Math.max(2, s.length - 3)))}${s.slice(-1)}`;
}

function findDirectorContext(record, requestedWorkspaceId) {
  if (!record) return { workspaceKey: 'default', targetDb: null, director: null, isWorkspaceEntry: false };
  const reqId = String(requestedWorkspaceId || '').trim();
  const workspaces = record.workspaces && typeof record.workspaces === 'object' ? record.workspaces : {};
  if (reqId && workspaces[reqId] && Array.isArray(workspaces[reqId].users)) {
    const dir = workspaces[reqId].users.find((u) => u.role === 'director') || null;
    if (dir) return { workspaceKey: reqId, targetDb: workspaces[reqId], director: dir, isWorkspaceEntry: true };
  }
  const mainDb = record.db || null;
  const activeKey = record.activeWorkspaceId || reqId || 'default';
  if (mainDb && Array.isArray(mainDb.users)) {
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
    if (wsDb && Array.isArray(wsDb.users)) {
      const dir = wsDb.users.find((u) => u.role === 'director') || null;
      if (dir) return { workspaceKey: wsId, targetDb: wsDb, director: dir, isWorkspaceEntry: true };
    }
  }
  return { workspaceKey: activeKey, targetDb: mainDb, director: null, isWorkspaceEntry: false };
}

function validateSafeVaultFolderPath(rawPath, defaultDir) {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) {
    return { ok: true, resolved: defaultDir };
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
      error: `Enter a full folder path (for example: ${defaultDir}).`,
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
  ];
  const norm = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  for (const dir of forbiddenDirs) {
    const fNorm = process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir);
    if (norm === fNorm || norm.startsWith(fNorm + path.sep)) {
      return { ok: false, error: 'Cannot save Academy vault inside system directories.' };
    }
  }
  return { ok: true, resolved };
}

function resolveVaultFileInsideDir(folderPath, fileName) {
  const base = path.resolve(folderPath);
  const target = path.resolve(base, fileName);
  if (!target.startsWith(base + path.sep)) {
    throw new Error('Invalid vault file path.');
  }
  return target;
}

function persistExternalVaultFolderMeta(workspaceKey, folderPath, enabled) {
  try {
    let existing = {};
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
    // non-fatal
  }
}

async function sendNtfyOtp(topic, otp, academyName) {
  const safeTopic = vaultRuntime.sanitizeNtfyTopic(topic);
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

async function sendTelegramOtp(botToken, chatId, otp, academyName) {
  const checked = vaultRuntime.sanitizeTelegramConfig(botToken, chatId);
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

function createDirectorSecurityHandler(deps) {
  const {
    exportsDir,
    defaultVaultDir,
    onSaveVaultDir,
    readSharedDbRecord,
    writeSharedDbRecord,
  } = deps;

  const vaultSyncTimers = new Map();
  const vaultSyncInFlight = new Map();
  const vaultAuthRateLimits = new Map();
  const otpChallenges = new Map();
  const otpRateLimits = new Map();

  let activeStorageDir = path.resolve(exportsDir);

  function getCandidateStorageDirs() {
    const dirs = [activeStorageDir, path.resolve(exportsDir)];
    if (process.platform === 'win32') {
      if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'BFA Academy'));
      if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'BFA Academy'));
    } else if (process.platform === 'darwin') {
      dirs.push(path.join(os.homedir(), 'Library', 'Application Support', 'BFA Academy'));
    } else {
      dirs.push(path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'bfa-academy'));
    }
    dirs.push(path.join(os.homedir(), '.bfa-academy'));
    dirs.push(path.join(os.tmpdir(), 'BFA Academy'));
    return Array.from(new Set(dirs.filter(Boolean).map((d) => path.resolve(d))));
  }

  function atomicWriteWithFallback(filename, content, options = { encoding: 'utf8', mode: 0o600 }) {
    let lastErr = null;
    for (const dir of getCandidateStorageDirs()) {
      const target = path.resolve(dir, filename);
      if (!target.startsWith(dir + path.sep)) continue;
      const tmp = `${target}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      try {
        fs.mkdirSync(dir, { recursive: true });
        try {
          fs.writeFileSync(tmp, content, options);
          fs.renameSync(tmp, target);
        } catch (innerErr) {
          try {
            if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
          } catch {
            // ignore cleanup failure
          }
          const innerCode = innerErr && innerErr.code;
          if (
            innerCode === 'ENOENT' ||
            innerCode === 'EPERM' ||
            innerCode === 'EBUSY' ||
            innerCode === 'EACCES' ||
            innerCode === 'EXDEV'
          ) {
            fs.writeFileSync(target, content, options);
          } else {
            throw innerErr;
          }
        }
        activeStorageDir = dir;
        return target;
      } catch (err) {
        lastErr = err;
        const code = err && err.code;
        if (
          code === 'ENOENT' ||
          code === 'EACCES' ||
          code === 'EPERM' ||
          code === 'EROFS' ||
          code === 'EBUSY' ||
          code === 'ENOTDIR' ||
          code === 'EEXIST'
        ) {
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error(`Unable to write ${filename}.`);
  }

  function resolveExistingOrDefault(filename) {
    for (const dir of getCandidateStorageDirs()) {
      const candidate = path.resolve(dir, filename);
      if (!candidate.startsWith(dir + path.sep)) continue;
      if (fs.existsSync(candidate)) {
        activeStorageDir = dir;
        return candidate;
      }
    }
    const target = path.resolve(activeStorageDir, filename);
    if (!target.startsWith(activeStorageDir + path.sep)) {
      throw new Error(`Invalid storage path for ${filename}.`);
    }
    return target;
  }

  function resolveOtpSecretsPath() {
    return resolveExistingOrDefault(OTP_SECRETS_FILENAME);
  }

  function readOtpSecretsMap() {
    const p = resolveOtpSecretsPath();
    if (!fs.existsSync(p)) return {};
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeOtpSecretsMap(next) {
    atomicWriteWithFallback(OTP_SECRETS_FILENAME, JSON.stringify(next, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  }

  function readGovernanceStore() {
    const target = resolveExistingOrDefault(GOVERNANCE_FILENAME);
    if (!fs.existsSync(target)) {
      return {
        programmer: null,
        disabledWorkspaceIds: {},
        lockedWorkspaces: {},
        directorOtpTickets: [],
        failedAttemptsTracker: { countByKey: {}, alerts: [] },
        updates: [],
        workspaceAcceptedUpdates: {},
        parentAlertBatches: [],
      };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
      return {
        programmer: parsed && parsed.programmer ? parsed.programmer : null,
        disabledWorkspaceIds: (parsed && parsed.disabledWorkspaceIds) || {},
        lockedWorkspaces: (parsed && parsed.lockedWorkspaces) || {},
        directorOtpTickets: Array.isArray(parsed && parsed.directorOtpTickets) ? parsed.directorOtpTickets : [],
        failedAttemptsTracker: (parsed && parsed.failedAttemptsTracker) || { countByKey: {}, alerts: [] },
        updates: Array.isArray(parsed && parsed.updates) ? parsed.updates : [],
        workspaceAcceptedUpdates: (parsed && parsed.workspaceAcceptedUpdates) || {},
        parentAlertBatches: Array.isArray(parsed && parsed.parentAlertBatches) ? parsed.parentAlertBatches : [],
      };
    } catch {
      return {
        programmer: null,
        disabledWorkspaceIds: {},
        lockedWorkspaces: {},
        directorOtpTickets: [],
        failedAttemptsTracker: { countByKey: {}, alerts: [] },
        updates: [],
        workspaceAcceptedUpdates: {},
        parentAlertBatches: [],
      };
    }
  }

  function writeGovernanceStore(next) {
    atomicWriteWithFallback(GOVERNANCE_FILENAME, JSON.stringify(next, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  }

  function pruneExpiredOtpChallenges() {
    const now = Date.now();
    for (const [id, ch] of otpChallenges.entries()) {
      if (now > ch.expiresAt + 60_000 || ch.consumed) {
        otpChallenges.delete(id);
      }
    }
  }

  async function writeEncryptedDirectorVaultFiles(workspaceKey, dbObj, vaultCfg) {
    const baseDir = path.resolve(vaultCfg.folderPath);
    fs.mkdirSync(baseDir, { recursive: true });
    const xlsxTarget = resolveVaultFileInsideDir(baseDir, VAULT_XLSX_FILENAME);
    const portalTarget = resolveVaultFileInsideDir(baseDir, VAULT_PORTAL_FILENAME);

    const plainXlsx = vaultRuntime.buildXlsxUint8Array(dbObj, true, {
      directorVaultKey: vaultCfg.directorVaultKeyHex,
      includeSecuritySheets: true,
      sheetProtectionAttr: vaultCfg.session.sheetProtectionAttr,
      workbookProtectionAttr: vaultCfg.session.workbookProtectionAttr,
    });
    const encryptedXlsx = await vaultRuntime.encryptXlsxWithSession(plainXlsx, vaultCfg.session);
    const portalModel = vaultRuntime.buildOfflineVaultModel(dbObj, vaultCfg.directorVaultKeyHex);
    const portalHtml = await vaultRuntime.buildStandaloneDirectorVaultHtml(portalModel, vaultCfg.portalBundle);

    for (const f of [xlsxTarget, portalTarget]) {
      try {
        if (fs.existsSync(f)) fs.chmodSync(f, 0o644);
      } catch {
        // ignore chmod errors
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
          // ignore chmod errors
        }
      }
    }

    const sha256 = crypto.createHash('sha256').update(encryptedXlsx).digest('hex');
    const updatedAt = new Date().toISOString();

    const secrets = readOtpSecretsMap();
    if (secrets[workspaceKey] && secrets[workspaceKey].vault) {
      secrets[workspaceKey].vault = {
        ...secrets[workspaceKey].vault,
        lastSyncedAt: updatedAt,
        lastSha256: sha256,
        sizeBytes: encryptedXlsx.byteLength,
      };
      secrets[workspaceKey].updatedAt = updatedAt;
      writeOtpSecretsMap(secrets);
    }
    persistExternalVaultFolderMeta(workspaceKey, baseDir, true);
    if (typeof onSaveVaultDir === 'function') {
      onSaveVaultDir(baseDir);
    }

    return {
      xlsxPath: xlsxTarget,
      portalPath: portalTarget,
      sha256,
      sizeBytes: encryptedXlsx.byteLength,
      updatedAt,
    };
  }

  function scheduleBackgroundVaultSync(workspaceKey, dbObj) {
    if (!dbObj || typeof dbObj !== 'object') return;
    const secrets = readOtpSecretsMap();
    const cfg = (secrets[workspaceKey] && secrets[workspaceKey].vault) || (secrets.default && secrets.default.vault);
    const activeKey = secrets[workspaceKey] && secrets[workspaceKey].vault ? workspaceKey : 'default';
    if (!cfg || !cfg.enabled) return;

    const existingTimer = vaultSyncTimers.get(activeKey);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(async () => {
      vaultSyncTimers.delete(activeKey);
      if (vaultSyncInFlight.get(activeKey)) return;
      vaultSyncInFlight.set(activeKey, true);
      try {
        const latestSecrets = readOtpSecretsMap();
        const latestCfg = latestSecrets[activeKey] && latestSecrets[activeKey].vault;
        if (latestCfg && latestCfg.enabled) {
          await writeEncryptedDirectorVaultFiles(activeKey, dbObj, latestCfg);
        }
      } catch (err) {
        console.error('[BFA DESKTOP VAULT SYNC ERROR]', err instanceof Error ? err.message : String(err));
      } finally {
        vaultSyncInFlight.set(activeKey, false);
      }
    }, 220);
    vaultSyncTimers.set(activeKey, timer);
  }

  function verifyDirectorUsernameAndPassword(reqIp, workspaceId, directorUsername, directorPassword) {
    const rateKey = `${workspaceId || 'default'}:${reqIp}`;
    const now = Date.now();
    const rl = vaultAuthRateLimits.get(rateKey);
    if (rl && now - rl.windowStart < 15 * 60_000 && rl.count >= 10) {
      return { ok: false, status: 429, error: 'Too many failed credential checks. Wait 15 minutes and retry.' };
    }

    const record = readSharedDbRecord();
    const ctx = findDirectorContext(record, workspaceId);
    if (!record || !ctx.director || !ctx.targetDb) {
      return { ok: false, status: 404, error: 'Director account not found on server. Save database first.' };
    }

    const expectedUname = String(ctx.director.username || '').trim().toLowerCase();
    const enteredUname = String(directorUsername || '').trim().toLowerCase();
    const enteredPw = String(directorPassword || '');

    const validUser = Boolean(expectedUname && enteredUname && enteredUname === expectedUname);
    const validPw = Boolean(
      enteredPw &&
        ctx.director.salt &&
        ctx.director.passwordHash &&
        vaultRuntime.verifyPassword(
          enteredPw,
          ctx.director.salt,
          ctx.director.passwordHash,
          ctx.director.hashIterations || 1
        )
    );

    if (!validUser || !validPw) {
      if (!rl || now - rl.windowStart >= 15 * 60_000) {
        vaultAuthRateLimits.set(rateKey, { windowStart: now, count: 1 });
      } else {
        rl.count += 1;
      }
      return {
        ok: false,
        status: 401,
        error: 'Access denied: Both Director Username and Director Password must match exactly.',
      };
    }

    vaultAuthRateLimits.delete(rateKey);
    return { ok: true, record, ctx };
  }

  async function handleRequest(req, res, urlPath, fullUrl) {
    if (req.method === 'GET' && urlPath === '/api/director-vault/status') {
      try {
        const params = getQueryParams(fullUrl);
        const requestedWs = params.get('workspaceId') || '';
        const record = readSharedDbRecord();
        const ctx = findDirectorContext(record, requestedWs);
        const secretsMap = readOtpSecretsMap();
        const vault =
          (secretsMap[ctx.workspaceKey] && secretsMap[ctx.workspaceKey].vault) ||
          (secretsMap.default && secretsMap.default.vault);

        if (!vault || !vault.enabled) {
          sendJson(res, 200, {
            ok: true,
            workspaceKey: ctx.workspaceKey,
            enabled: false,
            folderPath: (vault && vault.folderPath) || defaultVaultDir,
            defaultFolderPath: defaultVaultDir,
            workbookFileName: VAULT_XLSX_FILENAME,
            portalFileName: VAULT_PORTAL_FILENAME,
            readOnlyGuard: false,
            fileExists: false,
            portalExists: false,
          });
          return true;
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
            // ignore stat error
          }
        }

        sendJson(res, 200, {
          ok: true,
          workspaceKey: ctx.workspaceKey,
          enabled: true,
          folderPath: vault.folderPath,
          defaultFolderPath: defaultVaultDir,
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
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to read Director Vault status.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/director-vault/verify') {
      try {
        const body = await readJsonBody(req);
        const ip = String((req.socket && req.socket.remoteAddress) || 'local');
        const auth = verifyDirectorUsernameAndPassword(
          ip,
          body.workspaceId,
          body.directorUsername || '',
          body.directorPassword || ''
        );
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return true;
        }
        sendJson(res, 200, { ok: true, verified: true, workspaceKey: auth.ctx.workspaceKey });
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Verification failed.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/director-vault/config') {
      try {
        const body = await readJsonBody(req);
        const ip = String((req.socket && req.socket.remoteAddress) || 'local');
        const auth = verifyDirectorUsernameAndPassword(
          ip,
          body.workspaceId,
          body.directorUsername || '',
          body.directorPassword || ''
        );
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return true;
        }

        const { record, ctx } = auth;
        const secretsMap = readOtpSecretsMap();
        const prevSecret = secretsMap[ctx.workspaceKey] || { updatedAt: new Date().toISOString() };

        if (body.disableVault) {
          if (prevSecret.vault && prevSecret.vault.folderPath) {
            persistExternalVaultFolderMeta(ctx.workspaceKey, prevSecret.vault.folderPath, false);
          }
          delete prevSecret.vault;
          prevSecret.updatedAt = new Date().toISOString();
          secretsMap[ctx.workspaceKey] = prevSecret;
          writeOtpSecretsMap(secretsMap);

          ctx.targetDb.securityConfig = {
            ...(ctx.targetDb.securityConfig || {}),
            directorVaultMeta: { enabled: false },
          };
          const workspacesCopy = { ...(record.workspaces || {}) };
          if (ctx.isWorkspaceEntry && ctx.workspaceKey !== 'default') {
            workspacesCopy[ctx.workspaceKey] = ctx.targetDb;
          }
          const nextMainDb =
            record.activeWorkspaceId === ctx.workspaceKey || !record.activeWorkspaceId ? ctx.targetDb : record.db;
          writeSharedDbRecord(nextMainDb, workspacesCopy, record.activeWorkspaceId);

          sendJson(res, 200, { ok: true, enabled: false });
          return true;
        }

        const checkedPath = validateSafeVaultFolderPath(
          body.folderPath || (prevSecret.vault && prevSecret.vault.folderPath) || '',
          defaultVaultDir
        );
        if (!checkedPath.ok) {
          sendJson(res, 400, { error: checkedPath.error });
          return true;
        }

        const uname = String(body.directorUsername || ctx.director.username || 'director').trim();
        const pw = String(body.directorPassword || '');
        const vaultSalt = String((ctx.targetDb.securityConfig && ctx.targetDb.securityConfig.vaultSalt) || '');

        const [session, portalBundle] = await Promise.all([
          vaultRuntime.createAgileEncryptionSession(uname, pw, 100000),
          vaultRuntime.createPortalEncryptionBundle(uname, pw, 150000),
        ]);
        const directorVaultKeyHex = vaultRuntime.deriveVaultKey(pw, vaultSalt);

        const vaultCfg = {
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

        const writeRes = await writeEncryptedDirectorVaultFiles(ctx.workspaceKey, ctx.targetDb, vaultCfg);

        ctx.targetDb.securityConfig = {
          ...(ctx.targetDb.securityConfig || {}),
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
        ctx.targetDb.securityLogs = [
          {
            id: `SEC-${Date.now().toString(36).toUpperCase()}`,
            timestamp: writeRes.updatedAt,
            actor: ctx.director.name || 'Director',
            role: 'director',
            action: `Configured & synced Encrypted Live Director Vault folder (${checkedPath.resolved})`,
            target: VAULT_XLSX_FILENAME,
            status: 'success',
          },
          ...(ctx.targetDb.securityLogs || []),
        ].slice(0, 100);

        const workspacesCopy = { ...(record.workspaces || {}) };
        if (ctx.isWorkspaceEntry && ctx.workspaceKey !== 'default') {
          workspacesCopy[ctx.workspaceKey] = ctx.targetDb;
        }
        const nextMainDb =
          record.activeWorkspaceId === ctx.workspaceKey || !record.activeWorkspaceId ? ctx.targetDb : record.db;
        writeSharedDbRecord(nextMainDb, workspacesCopy, record.activeWorkspaceId);

        sendJson(res, 200, {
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
          directorVaultMeta: ctx.targetDb.securityConfig.directorVaultMeta,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to configure Encrypted Director Vault.' });
      }
      return true;
    }

    if (req.method === 'GET' && urlPath === '/api/director-vault/download') {
      try {
        const params = getQueryParams(fullUrl);
        const requestedWs = params.get('workspaceId') || '';
        const fileType = params.get('file') === 'html' ? 'html' : 'xlsx';
        const record = readSharedDbRecord();
        const ctx = findDirectorContext(record, requestedWs);
        const secretsMap = readOtpSecretsMap();
        const vault =
          (secretsMap[ctx.workspaceKey] && secretsMap[ctx.workspaceKey].vault) ||
          (secretsMap.default && secretsMap.default.vault);
        if (!vault || !vault.enabled) {
          sendJson(res, 404, { error: 'Encrypted Director Vault is not configured yet.' });
          return true;
        }
        const targetName = fileType === 'html' ? VAULT_PORTAL_FILENAME : VAULT_XLSX_FILENAME;
        const targetPath = resolveVaultFileInsideDir(vault.folderPath, targetName);
        if (!fs.existsSync(targetPath)) {
          sendJson(res, 404, { error: `${targetName} has not been generated yet.` });
          return true;
        }
        res.writeHead(200, {
          'Content-Type':
            fileType === 'html'
              ? 'text/html; charset=utf-8'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${targetName}"`,
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(targetPath).pipe(res);
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Vault file download failed.' });
      }
      return true;
    }

    if (req.method === 'GET' && urlPath === '/api/director-otp/status') {
      try {
        const params = getQueryParams(fullUrl);
        const requestedWs = params.get('workspaceId') || '';
        const record = readSharedDbRecord();
        const ctx = findDirectorContext(record, requestedWs);
        const secretsMap = readOtpSecretsMap();
        const secret = secretsMap[ctx.workspaceKey] || secretsMap.default;
        const phone = (secret && secret.directorPhone) || (ctx.director && ctx.director.phone) || '';
        sendJson(res, 200, {
          ok: true,
          workspaceKey: ctx.workspaceKey,
          hasDirector: Boolean(ctx.director),
          hasDirectorPhone: phone.replace(/\D/g, '').length >= 6,
          maskedPhone: vaultRuntime.maskDirectorPhone(phone),
          ntfyEnabled: Boolean(secret && secret.ntfyTopic),
          telegramEnabled: Boolean(secret && secret.telegramBotToken && secret.telegramChatId),
          totpEnabled: Boolean(secret && secret.totpSecret),
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to check Director OTP status.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/director-otp/config') {
      try {
        const body = await readJsonBody(req);
        const record = readSharedDbRecord();
        const ctx = findDirectorContext(record, body.workspaceId);
        if (!record || !ctx.director || !ctx.targetDb) {
          sendJson(res, 404, { error: 'Director account not found on server. Save database first.' });
          return true;
        }
        const pw = String(body.currentPassword || '');
        if (
          !pw ||
          !ctx.director.salt ||
          !ctx.director.passwordHash ||
          !vaultRuntime.verifyPassword(pw, ctx.director.salt, ctx.director.passwordHash, ctx.director.hashIterations || 1)
        ) {
          sendJson(res, 401, { error: 'Current Director Master Password is incorrect.' });
          return true;
        }

        const secretsMap = readOtpSecretsMap();
        const prevSecret = secretsMap[ctx.workspaceKey] || { updatedAt: new Date().toISOString() };
        const nextSecret = { ...prevSecret, updatedAt: new Date().toISOString() };

        let nextPhone = prevSecret.directorPhone || ctx.director.phone || '';
        if (typeof body.directorPhone === 'string') {
          const cleaned = body.directorPhone.trim();
          if (cleaned && cleaned.replace(/\D/g, '').length < 6) {
            sendJson(res, 400, { error: 'Enter a valid Director mobile / WhatsApp number (at least 6 digits).' });
            return true;
          }
          nextPhone = cleaned;
          nextSecret.directorPhone = cleaned || undefined;
        }

        if (typeof body.ntfyTopic === 'string') {
          const rawTopic = body.ntfyTopic.trim();
          if (!rawTopic) {
            delete nextSecret.ntfyTopic;
          } else {
            const safeTopic = vaultRuntime.sanitizeNtfyTopic(rawTopic);
            if (!safeTopic) {
              sendJson(res, 400, {
                error: 'ntfy topic must be 8-80 letters, numbers, hyphens, or underscores (e.g. bfa-dir-88412).',
              });
              return true;
            }
            nextSecret.ntfyTopic = safeTopic;
          }
        }

        if (typeof body.telegramBotToken === 'string' || typeof body.telegramChatId === 'string') {
          const tg = vaultRuntime.sanitizeTelegramConfig(
            typeof body.telegramBotToken === 'string' ? body.telegramBotToken : nextSecret.telegramBotToken || '',
            typeof body.telegramChatId === 'string' ? body.telegramChatId : nextSecret.telegramChatId || ''
          );
          if (!tg.ok) {
            sendJson(res, 400, { error: tg.error });
            return true;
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
        const academyName = String((ctx.targetDb.securityConfig && ctx.targetDb.securityConfig.academyName) || 'SmartCampus');
        if (body.disableTotp) {
          delete nextSecret.totpSecret;
        } else if (body.enableTotp) {
          generatedTotpSecret = vaultRuntime.generateBase32Secret(20);
          nextSecret.totpSecret = generatedTotpSecret;
          generatedOtpAuthUri = vaultRuntime.buildTotpOtpAuthUri({
            secret: generatedTotpSecret,
            accountName: ctx.director.username || 'director',
            issuer: academyName,
          });
        }

        secretsMap[ctx.workspaceKey] = nextSecret;
        writeOtpSecretsMap(secretsMap);

        if (typeof body.directorPhone === 'string') {
          ctx.director.phone = nextPhone;
          ctx.director.updatedAt = new Date().toISOString();
        }
        ctx.targetDb.securityConfig = {
          ...(ctx.targetDb.securityConfig || {}),
          otpMeta: {
            maskedPhone: vaultRuntime.maskDirectorPhone(nextPhone),
            ntfyEnabled: Boolean(nextSecret.ntfyTopic),
            telegramEnabled: Boolean(nextSecret.telegramBotToken && nextSecret.telegramChatId),
            totpEnabled: Boolean(nextSecret.totpSecret),
            updatedAt: nextSecret.updatedAt,
          },
        };
        const workspacesCopy = { ...(record.workspaces || {}) };
        if (ctx.isWorkspaceEntry && ctx.workspaceKey !== 'default') {
          workspacesCopy[ctx.workspaceKey] = ctx.targetDb;
        }
        const nextMainDb =
          record.activeWorkspaceId === ctx.workspaceKey || !record.activeWorkspaceId ? ctx.targetDb : record.db;
        writeSharedDbRecord(nextMainDb, workspacesCopy, record.activeWorkspaceId);

        const testResults = [];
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

        sendJson(res, 200, {
          ok: true,
          maskedPhone: vaultRuntime.maskDirectorPhone(nextPhone),
          ntfyEnabled: Boolean(nextSecret.ntfyTopic),
          telegramEnabled: Boolean(nextSecret.telegramBotToken && nextSecret.telegramChatId),
          totpEnabled: Boolean(nextSecret.totpSecret),
          ...(generatedTotpSecret ? { totpSecret: generatedTotpSecret, otpauthUri: generatedOtpAuthUri } : {}),
          ...(testResults.length > 0 ? { testResults } : {}),
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to save Director OTP settings.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/director-otp/request') {
      try {
        pruneExpiredOtpChallenges();
        const body = await readJsonBody(req);
        const enteredPhone = String(body.phone || '').trim();
        if (!enteredPhone) {
          sendJson(res, 400, { error: 'Enter the registered Director mobile / WhatsApp number.' });
          return true;
        }
        const record = readSharedDbRecord();
        const ctx = findDirectorContext(record, body.workspaceId);
        if (!record || !ctx.director || !ctx.targetDb) {
          sendJson(res, 404, { error: 'Director account was not found on this server.' });
          return true;
        }

        const secretsMap = readOtpSecretsMap();
        const secret = secretsMap[ctx.workspaceKey] || secretsMap.default;
        const savedPhone = (secret && secret.directorPhone) || ctx.director.phone || '';
        if (!savedPhone || savedPhone.replace(/\D/g, '').length < 6) {
          sendJson(res, 400, {
            error:
              'No Director phone number is registered yet. Sign in to Users & Access to save your Director Phone, or use Recovery Key / Cloud Email reset.',
          });
          return true;
        }

        const cc = (ctx.targetDb.autoSettings && ctx.targetDb.autoSettings.cc) || '92';
        if (!vaultRuntime.directorPhonesMatch(savedPhone, enteredPhone, cc)) {
          sendJson(res, 400, { error: 'Entered number does not match the registered Director phone number.' });
          return true;
        }

        const rateKey = `${ctx.workspaceKey}:${String((req.socket && req.socket.remoteAddress) || 'local')}`;
        const now = Date.now();
        const rl = otpRateLimits.get(rateKey);
        if (rl) {
          if (now - rl.lastSentAt < 15_000) {
            const waitSec = Math.ceil((15_000 - (now - rl.lastSentAt)) / 1000);
            sendJson(res, 429, { error: `Please wait ${waitSec}s before requesting another OTP.` });
            return true;
          }
          if (now - rl.windowStart < 15 * 60_000 && rl.count >= 6) {
            sendJson(res, 429, { error: 'Too many OTP requests. Please wait a few minutes and try again.' });
            return true;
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
        const maskedPhone = vaultRuntime.maskDirectorPhone(savedPhone);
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

        const academyName = String((ctx.targetDb.securityConfig && ctx.targetDb.securityConfig.academyName) || 'SmartCampus');
        const channelsSent = [];
        const [ntfyOk, tgOk] = await Promise.all([
          secret && secret.ntfyTopic ? sendNtfyOtp(secret.ntfyTopic, otp, academyName) : Promise.resolve(false),
          secret && secret.telegramBotToken && secret.telegramChatId
            ? sendTelegramOtp(secret.telegramBotToken, secret.telegramChatId, otp, academyName)
            : Promise.resolve(false),
        ]);
        if (ntfyOk) channelsSent.push('ntfy');
        if (tgOk) channelsSent.push('telegram');
        if (secret && secret.totpSecret) channelsSent.push('totp_ready');
        channelsSent.push('host_console');

        console.log(
          `[BFA DIRECTOR OTP] Workspace=${ctx.workspaceKey} Phone=${maskedPhone} OTP=${otp} Channels=${channelsSent.join(',')} (valid 5 min)`
        );

        sendJson(res, 200, {
          ok: true,
          challengeId,
          maskedPhone,
          expiresInSec: 300,
          channelsSent,
          totpEnabled: Boolean(secret && secret.totpSecret),
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to dispatch Director OTP.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/director-otp/verify-reset') {
      try {
        pruneExpiredOtpChallenges();
        const body = await readJsonBody(req);
        const enteredPhone = String(body.phone || '').trim();
        const otpCode = String(body.otp || '').replace(/\s+/g, '');
        const newPassword = String(body.newPassword || '');

        if (!enteredPhone || !otpCode || !newPassword) {
          sendJson(res, 400, { error: 'Phone number, 6-digit OTP code, and new password are all required.' });
          return true;
        }
        if (!/^\d{6}$/.test(otpCode)) {
          sendJson(res, 400, { error: 'Enter the 6-digit OTP code.' });
          return true;
        }
        if (vaultRuntime.evaluatePasswordStrength(newPassword).score < 2) {
          sendJson(res, 400, { error: 'New password must be at least 8 characters with letters and numbers.' });
          return true;
        }

        const record = readSharedDbRecord();
        const ctx = findDirectorContext(record, body.workspaceId);
        if (!record || !ctx.director || !ctx.targetDb) {
          sendJson(res, 404, { error: 'Director account was not found.' });
          return true;
        }

        const secretsMap = readOtpSecretsMap();
        const secret = secretsMap[ctx.workspaceKey] || secretsMap.default;
        const savedPhone = (secret && secret.directorPhone) || ctx.director.phone || '';
        const cc = (ctx.targetDb.autoSettings && ctx.targetDb.autoSettings.cc) || '92';
        if (!savedPhone || !vaultRuntime.directorPhonesMatch(savedPhone, enteredPhone, cc)) {
          sendJson(res, 400, { error: 'Entered number does not match the registered Director phone number.' });
          return true;
        }

        let verifiedMethod = null;
        const now = Date.now();
        const ch = body.challengeId ? otpChallenges.get(body.challengeId) : undefined;

        if (ch && ch.workspaceKey === ctx.workspaceKey) {
          if (ch.consumed) {
            sendJson(res, 400, { error: 'This OTP has already been used. Request a new OTP.' });
            return true;
          }
          if (now > ch.expiresAt) {
            otpChallenges.delete(ch.id);
            sendJson(res, 400, { error: 'OTP expired (5 min limit). Please request a new OTP.' });
            return true;
          }
          if (ch.attempts >= ch.maxAttempts) {
            sendJson(res, 429, { error: 'Too many wrong OTP attempts. Request a fresh OTP.' });
            return true;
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

        if (!verifiedMethod && secret && secret.totpSecret) {
          if (vaultRuntime.verifyTotpCode(secret.totpSecret, otpCode, now, 1)) {
            verifiedMethod = 'authenticator_totp';
            if (ch) {
              ch.consumed = true;
              otpChallenges.delete(ch.id);
            }
          }
        }

        if (!verifiedMethod) {
          const remaining = ch ? Math.max(0, ch.maxAttempts - ch.attempts) : 0;
          sendJson(res, 400, {
            error:
              ch && remaining > 0
                ? `Invalid OTP code (${remaining} attempt(s) left).`
                : ch
                ? 'Too many wrong OTP attempts. Request a new OTP.'
                : 'Invalid or expired OTP. Click "Send OTP to Director Number" first or enter a live Authenticator code.',
          });
          return true;
        }

        const nextSalt = vaultRuntime.createSalt(12);
        const iterations = 1500;
        const nextHash = vaultRuntime.hashPassword(newPassword, nextSalt, iterations);
        const nextVaultSalt = vaultRuntime.createSalt(16);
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

        const secretKey = secretsMap[ctx.workspaceKey] && secretsMap[ctx.workspaceKey].vault ? ctx.workspaceKey : 'default';
        const existingVault = secretsMap[secretKey] && secretsMap[secretKey].vault;
        if (existingVault && existingVault.enabled) {
          const uname = String(ctx.director.username || existingVault.directorUsername || 'director').trim();
          const [newSession, newBundle] = await Promise.all([
            vaultRuntime.createAgileEncryptionSession(uname, newPassword, 100000),
            vaultRuntime.createPortalEncryptionBundle(uname, newPassword, 150000),
          ]);
          const updatedVaultCfg = {
            ...existingVault,
            directorUsername: uname,
            session: newSession,
            portalBundle: newBundle,
            directorVaultKeyHex: vaultRuntime.deriveVaultKey(newPassword, nextVaultSalt),
          };
          secretsMap[secretKey].vault = updatedVaultCfg;
          secretsMap[secretKey].updatedAt = new Date().toISOString();
          writeOtpSecretsMap(secretsMap);
          await writeEncryptedDirectorVaultFiles(secretKey, ctx.targetDb, updatedVaultCfg);
        }

        const workspacesCopy = { ...(record.workspaces || {}) };
        if (ctx.isWorkspaceEntry && ctx.workspaceKey !== 'default') {
          workspacesCopy[ctx.workspaceKey] = ctx.targetDb;
        }
        const nextMainDb =
          record.activeWorkspaceId === ctx.workspaceKey || !record.activeWorkspaceId ? ctx.targetDb : record.db;

        const saved = writeSharedDbRecord(nextMainDb, workspacesCopy, record.activeWorkspaceId);
        if (!saved.ok) {
          sendJson(res, 500, { error: saved.error });
          return true;
        }

        sendJson(res, 200, {
          ok: true,
          username: ctx.director.username || 'director',
          verifiedMethod,
          version: saved.version,
          db: nextMainDb,
          workspaces: workspacesCopy,
          activeWorkspaceId: record.activeWorkspaceId,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to verify OTP and change password.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/parent-alerts/send-batch') {
      try {
        const body = await readJsonBody(req);
        const recipients = Array.isArray(body.recipients) ? body.recipients : [];
        if (recipients.length === 0) {
          sendJson(res, 400, { error: 'No Absent or Leave students selected for this date.' });
          return true;
        }
        const targetDate = String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
        const academy = String(body.academyName || 'SmartCampus');
        const secretsMap = readOtpSecretsMap();
        const anySecret = Object.values(secretsMap).find(
          (s) => s && (s.ntfyTopic || (s.telegramBotToken && s.telegramChatId))
        );

        let ntfySent = false;
        let telegramSent = false;
        const summaryLines = recipients
          .slice(0, 25)
          .map((r) => `• ${r.studentName} (${r.status}) — ${r.phone || 'No phone'}`);
        const digest = `${academy} Attendance Alert (${targetDate}) — ${recipients.length} Absent/Leave:\n${summaryLines.join('\n')}${
          recipients.length > 25 ? `\n... +${recipients.length - 25} more` : ''
        }`;

        if (anySecret && anySecret.ntfyTopic) {
          const safeTopic = vaultRuntime.sanitizeNtfyTopic(anySecret.ntfyTopic);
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
              // offline or blocked
            }
          }
        }
        if (anySecret && anySecret.telegramBotToken && anySecret.telegramChatId) {
          const tg = vaultRuntime.sanitizeTelegramConfig(anySecret.telegramBotToken, anySecret.telegramChatId);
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
              // offline or blocked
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
            id: batchId,
            date: targetDate,
            academyName: academy,
            count: recipients.length,
            channels,
            createdAt: Date.now(),
          },
          ...(gov.parentAlertBatches || []),
        ].slice(0, 60);
        writeGovernanceStore(gov);

        sendJson(res, 200, {
          ok: true,
          batchId,
          count: recipients.length,
          channels,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to send parent alert batch.' });
      }
      return true;
    }

    return false;
  }

  return {
    handleRequest,
    scheduleBackgroundVaultSync,
  };
}

module.exports = {
  createDirectorSecurityHandler,
};
