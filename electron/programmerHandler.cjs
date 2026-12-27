'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const GOVERNANCE_FILENAME = 'bfa-programmer-governance.json';
const PROGRAMMER_OWNER_EMAIL = 'manymadsanaullah@gmail.com';
const DIRECTOR_OTP_VALID_MS = 5 * 24 * 60 * 60 * 1000;
const WRONG_PASSWORD_ALERT_THRESHOLD = 3;
const DEFAULT_HASH_ITERATIONS = 1500;

function sha256(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

function createSalt(byteLen = 12) {
  return crypto.randomBytes(byteLen).toString('hex');
}

function hashPassword(password, salt, iterations = DEFAULT_HASH_ITERATIONS) {
  let digest = sha256(`${salt}:${password}`);
  const rounds = Math.max(1, Math.floor(iterations));
  for (let i = 1; i < rounds; i++) {
    digest = sha256(`${digest}:${salt}:${i}`);
  }
  return digest;
}

function verifyPassword(password, salt, expectedHash, iterations) {
  if (!expectedHash) return false;
  const rounds = iterations && iterations >= 1 ? iterations : 1;
  const actual = hashPassword(password, salt, rounds);
  if (actual.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

function deriveVaultKey(directorPassword, vaultSalt) {
  return hashPassword(`BFA-DIRECTOR-VAULT:${directorPassword}`, vaultSalt, 2000);
}

function evaluatePasswordStrength(password) {
  const pw = String(password || '');
  const checks = {
    length: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    number: /[0-9]/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
  };
  if (pw.length < 6) {
    return { score: 0, label: 'Too Short', checks };
  }
  const variety = [checks.upper, checks.lower, checks.number, checks.symbol].filter(Boolean).length;
  const rawScore = (checks.length ? 1 : 0) + Math.min(3, variety);
  const score = Math.min(4, Math.max(1, rawScore));
  return { score, checks };
}

function maskDirectorPhone(phone) {
  const raw = String(phone || '').replace(/\D/g, '');
  if (!raw) return '';
  if (raw.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, raw.length - 4))}${raw.slice(-4)}`;
}

function sanitizeNtfyTopic(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  let slug = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (parsed.hostname.toLowerCase() !== 'ntfy.sh') return '';
      slug = parsed.pathname.replace(/^\/+|\/+$/g, '');
    } catch {
      return '';
    }
  }
  return /^[A-Za-z0-9_-]{8,80}$/.test(slug) ? slug : '';
}

function sanitizeTelegramConfig(botToken, chatId) {
  const t = String(botToken || '').trim();
  const c = String(chatId || '').trim();
  if (!t && !c) return { ok: true, botToken: '', chatId: '' };
  if (!/^\d{6,15}:[A-Za-z0-9_-]{20,64}$/.test(t)) {
    return { ok: false, error: 'Telegram Bot Token format looks invalid (expected 12345678:ABC...).' };
  }
  if (!/^-?\d{5,20}$/.test(c)) {
    return { ok: false, error: 'Telegram Chat ID must be numeric (e.g. 987654321).' };
  }
  return { ok: true, botToken: t, chatId: c };
}

function evaluateProgrammerDeviceAccess(params) {
  if (!params.initialized) {
    return { unlocked: true, mode: 'setup' };
  }
  const dev = (params.deviceId || '').trim();
  if (dev && (params.authorizedDeviceIds || []).includes(dev)) {
    return { unlocked: true, mode: 'owner-device' };
  }
  if (params.allowAnyDevicePasswordLogin) {
    return { unlocked: true, mode: 'email-verified-global' };
  }
  const emailMatch =
    (params.googleEmail || '').trim().toLowerCase() === PROGRAMMER_OWNER_EMAIL &&
    Boolean(params.googleEmailVerified);
  if (emailMatch && params.masterPasswordVerified) {
    return { unlocked: true, mode: 'dual-gate-unlocked' };
  }
  return {
    unlocked: false,
    mode: 'locked',
    reason: `Programmer Console requires either an authorized owner device, one-time verified Google (${PROGRAMMER_OWNER_EMAIL}), or verified Google + Programmer Master Password.`,
  };
}

function verifyBiometricAssertion(profile, proof) {
  if (!profile) {
    return { ok: false, error: 'No biometric fingerprint profile is enrolled for this account.' };
  }
  if (!proof) {
    return { ok: false, error: 'Biometric verification proof is missing. Place your finger on the scanner first.' };
  }
  if (proof.method !== profile.method) {
    return {
      ok: false,
      error: `Biometric method mismatch. Expected ${profile.method} verification.`,
    };
  }
  if (profile.method === 'webauthn') {
    if (!proof.credentialId || proof.credentialId !== profile.credentialId) {
      return {
        ok: false,
        error: 'Device fingerprint / WebAuthn credential does not match the enrolled profile.',
      };
    }
    if (!proof.signature || String(proof.signature).trim().length < 12) {
      return { ok: false, error: 'Hardware WebAuthn signature missing or rejected.' };
    }
    return { ok: true };
  }
  if (!proof.templateHash || proof.templateHash !== profile.templateHash) {
    return { ok: false, error: 'Scanned fingerprint template does not match this account.' };
  }
  return { ok: true };
}

function recordFailedPasswordAttempt(state, opts) {
  const safeState = state && typeof state === 'object'
    ? { countByKey: { ...(state.countByKey || {}) }, alerts: Array.isArray(state.alerts) ? [...state.alerts] : [] }
    : { countByKey: {}, alerts: [] };
  const key = String(opts.attemptKey || '').trim().toLowerCase() || 'global';
  const prevCount = safeState.countByKey[key] || 0;
  const attempts = prevCount + 1;
  const now = opts.now ?? Date.now();
  safeState.countByKey[key] = attempts;

  if (attempts >= WRONG_PASSWORD_ALERT_THRESHOLD && attempts % WRONG_PASSWORD_ALERT_THRESHOLD === 0) {
    const alert = {
      id: `ALR-${now.toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      kind: 'wrong-password-3x',
      message: `${attempts} wrong password attempts detected on ${opts.targetLabel}.`,
      targetLabel: opts.targetLabel,
      phoneMasked: opts.phoneMasked,
      deliveryChannel: opts.deliveryChannel || 'Programmer Console + Free Push',
      delivered: true,
      createdAt: now,
    };
    safeState.alerts = [alert, ...safeState.alerts].slice(0, 120);
    return { nextState: safeState, attempts, triggeredAlert: alert };
  }

  return { nextState: safeState, attempts, triggeredAlert: null };
}

function resetFailedPasswordAttempt(state, attemptKey) {
  const safeState = state && typeof state === 'object'
    ? { countByKey: { ...(state.countByKey || {}) }, alerts: Array.isArray(state.alerts) ? [...state.alerts] : [] }
    : { countByKey: {}, alerts: [] };
  const key = String(attemptKey || '').trim().toLowerCase() || 'global';
  delete safeState.countByKey[key];
  return safeState;
}

function pruneAndAutoUnlockExpiredTickets(params) {
  const now = params.now ?? Date.now();
  const autoUnlockedWorkspaceIds = [];
  const nextTickets = (params.tickets || []).map((t) => {
    if (t.status === 'pending' && now >= t.expiresAt) {
      return { ...t, status: 'expired' };
    }
    return t;
  });
  const nextLocks = {};
  for (const [wsId, lock] of Object.entries(params.lockedWorkspaces || {})) {
    if (now >= lock.lockedUntil) {
      autoUnlockedWorkspaceIds.push(wsId);
    } else {
      nextLocks[wsId] = lock;
    }
  }
  return { tickets: nextTickets, lockedWorkspaces: nextLocks, autoUnlockedWorkspaceIds };
}

function createDirectorPasswordChangeTicket(params) {
  const now = params.now ?? Date.now();
  const expiresAt = now + DIRECTOR_OTP_VALID_MS;
  const id = `TKT-${now.toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const academy = String(params.academyName || 'Academy').trim() || 'Academy';
  const ticket = {
    id,
    workspaceId: params.workspaceId,
    academyName: academy,
    directorName: String(params.directorName || 'Director').trim() || 'Director',
    directorUsername: String(params.directorUsername || 'director').trim().toLowerCase(),
    maskedPhone: params.maskedPhone,
    status: 'pending',
    createdAt: now,
    expiresAt,
    otpHash: params.otpHash,
    otpSalt: params.otpSalt,
    otpPreview: params.otpPreview,
  };
  const lockEntry = {
    lockedAt: now,
    lockedUntil: expiresAt,
    ticketId: id,
    reason: `${academy} Director requested a password change. Account locked for up to 5 days until Programmer enters OTP and assigns a new password.`,
  };
  return {
    ticket,
    lockEntry,
    alertMessage: `${academy} Director (${params.directorUsername}) wants to change his password. Single-use OTP issued (expires in 5 days).`,
  };
}

function resolveDirectorOtpTicket(params) {
  const now = params.now ?? Date.now();
  const pruned = pruneAndAutoUnlockExpiredTickets({
    tickets: params.tickets,
    lockedWorkspaces: params.lockedWorkspaces,
    now,
  });
  const target = pruned.tickets.find((t) => t.id === params.ticketId);
  if (!target) {
    return {
      ok: false,
      error: 'OTP request ticket was not found.',
      tickets: pruned.tickets,
      lockedWorkspaces: pruned.lockedWorkspaces,
    };
  }
  if (target.status === 'used') {
    return {
      ok: false,
      error: 'This single-use OTP has already been used and expired immediately.',
      tickets: pruned.tickets,
      lockedWorkspaces: pruned.lockedWorkspaces,
    };
  }
  if (target.status === 'expired' || now >= target.expiresAt) {
    return {
      ok: false,
      error: 'This OTP expired after 5 days. The Director can now log in again using their previous password.',
      tickets: pruned.tickets.map((t) => (t.id === target.id ? { ...t, status: 'expired' } : t)),
      lockedWorkspaces: pruned.lockedWorkspaces,
    };
  }
  if (!params.verifyOtp(target.otpHash, target.otpSalt)) {
    return {
      ok: false,
      error: 'Invalid OTP code. Check the Programmer alert on your phone and try again.',
      tickets: pruned.tickets,
      lockedWorkspaces: pruned.lockedWorkspaces,
    };
  }
  const usedTicket = { ...target, status: 'used', usedAt: now };
  const nextLocks = { ...pruned.lockedWorkspaces };
  delete nextLocks[target.workspaceId];
  return {
    ok: true,
    ticket: usedTicket,
    tickets: pruned.tickets.map((t) => (t.id === target.id ? usedTicket : t)),
    lockedWorkspaces: nextLocks,
  };
}

function resolveSelectiveUpdates(params) {
  const byId = new Map((params.allUpdates || []).map((u) => [u.id, u]));
  const historyMap = new Map();
  for (const rec of params.existingAccepted || []) {
    historyMap.set(rec.updateId, rec);
  }
  for (const id of params.selectedUpdateIds || []) {
    const rel = byId.get(id);
    if (!rel) continue;
    if (!historyMap.has(id)) {
      historyMap.set(id, {
        updateId: rel.id,
        version: rel.version,
        title: rel.title,
        featureKey: rel.featureKey,
        date: rel.date,
        acceptedAt: params.acceptedAtISO,
      });
    }
  }
  const acceptedHistory = Array.from(historyMap.values());
  const acceptedIds = acceptedHistory.map((h) => h.updateId);
  const enabledFeatureKeys = Array.from(new Set(acceptedHistory.map((h) => h.featureKey).filter(Boolean)));
  return { acceptedIds, acceptedHistory, enabledFeatureKeys };
}

function aggregateGlobalAnalytics(params) {
  const year = params.year ?? Number(String(params.todayISO || '').slice(0, 4) || new Date().getFullYear());
  const yearPrefix = `${year}-`;
  const disabledMap = params.disabledWorkspaceIds || {};
  const lockedMap = params.lockedWorkspaces || {};

  const campuses = [];
  let totalStudents = 0;
  let todayFeesCollected = 0;
  let yearlyFeesCollected = 0;
  let yearlyExpenses = 0;
  let totalPendingDues = 0;

  for (const [wsId, db] of Object.entries(params.workspaces || {})) {
    const dir = (db.users || []).find((u) => u.role === 'director');
    const students = db.students || [];
    const activeStudents = students.filter((s) => s.status !== 'Inactive').length;

    const paidFees = (db.fees || []).filter((f) => f.status !== 'Pending');
    const campusTodayFees = paidFees
      .filter((f) => String(f.date || '').slice(0, 10) === params.todayISO)
      .reduce((sum, f) => sum + Number(f.amount || 0), 0);

    const campusYearFees = paidFees
      .filter((f) => String(f.date || '').startsWith(yearPrefix))
      .reduce((sum, f) => sum + Number(f.amount || 0), 0);

    const campusYearExpenses = (db.expenses || [])
      .filter((e) => e.status !== 'Pending' && String(e.date || '').startsWith(yearPrefix))
      .reduce((sum, e) => sum + Number(e.amount || 0), 0);

    const paidByStudent = new Map();
    for (const f of paidFees) {
      paidByStudent.set(f.studentId, (paidByStudent.get(f.studentId) || 0) + Number(f.amount || 0));
    }
    const feeRowByClass = new Map();
    for (const row of db.feeStructures || []) {
      let rowTotal = 0;
      for (const col of db.feeStructureColumns || []) {
        if ((col.mode || 'total') === 'total') {
          rowTotal += Number(row[col.key] || 0);
        }
      }
      feeRowByClass.set(String(row.name || '').toLowerCase(), rowTotal);
    }

    let campusDue = 0;
    for (const s of students) {
      const adm = [...(db.admissions || [])].reverse().find((a) => a.studentId === s.id);
      const classExpected = feeRowByClass.get(String(s.className || '').toLowerCase()) || 0;
      const expected = Number(adm?.totalFee || 0) > 0 ? Number(adm?.totalFee || 0) : classExpected;
      const paid = paidByStudent.get(s.id) || 0;
      campusDue += Math.max(0, expected - paid);
    }

    totalStudents += students.length;
    todayFeesCollected += campusTodayFees;
    yearlyFeesCollected += campusYearFees;
    yearlyExpenses += campusYearExpenses;
    totalPendingDues += campusDue;

    const cloudSchoolId = typeof db.securityConfig?.cloudSchoolId === 'string' ? db.securityConfig.cloudSchoolId.trim() : '';
    const hasOnlineAccount = Boolean(db.securityConfig?.hasOnlineAccount === true || cloudSchoolId);

    campuses.push({
      workspaceId: wsId,
      academyName: db.securityConfig?.academyName || wsId,
      institutionLevel: db.securityConfig?.institutionLevel || 'all',
      directorName: dir?.name || 'Unassigned',
      directorUsername: dir?.username || '—',
      totalStudents: students.length,
      activeStudents,
      todayFeesCollected: campusTodayFees,
      yearlyFeesCollected: campusYearFees,
      yearlyExpenses: campusYearExpenses,
      yearlyNetBalance: campusYearFees - campusYearExpenses,
      pendingDues: campusDue,
      disabled: Boolean(disabledMap[wsId]),
      locked: Boolean(lockedMap[wsId]),
      hasOnlineAccount,
      ...(cloudSchoolId ? { cloudSchoolId } : {}),
      accountMode: hasOnlineAccount ? 'online' : 'offline',
    });
  }

  return {
    year,
    todayDate: params.todayISO,
    totalWorkspaces: campuses.length,
    totalStudents,
    todayFeesCollected,
    yearlyFeesCollected,
    yearlyExpenses,
    yearlyNetBalance: yearlyFeesCollected - yearlyExpenses,
    totalPendingDues,
    campuses,
  };
}

function getDefaultClassesForLevel(level) {
  const school = [
    'Play Group', 'Nursery', 'KG / Prep', 'Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5',
    'Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10', 'Class 11', 'Class 12',
  ];
  const college = [
    'Class 11 (FSc / FA / ICS)',
    'Class 12 (FSc / FA / ICS)',
    'DIT First Year',
    'DAE (3-Year Engineering Diploma)',
    'Associate Degree (ADP)',
    'BS Computer Science',
    'BBA (Hons)',
    'BA / BSc / BCom',
  ];
  const university = [
    'BS Computer Science',
    'BS Software Engineering',
    'BBA (Hons)',
    'BE / BTech Engineering',
    'LLB / MBBS',
    'Master (MA / MSc / MBA)',
    'MS (Research)',
    'MPhil',
    'PhD (Doctorate)',
    'Post-Doctoral Fellowship (Post-Doc)',
  ];
  if (level === 'school') return school;
  if (level === 'college') return college;
  if (level === 'university') return university;
  return [
    ...school,
    'DIT First Year',
    'DAE (3-Year Engineering Diploma)',
    'Associate Degree (ADP)',
    'BS Computer Science',
    'BS Software Engineering',
    'BBA (Hons)',
    'Master (MA / MSc / MBA)',
    'MS (Research)',
    'MPhil',
    'PhD (Doctorate)',
    'Post-Doctoral Fellowship (Post-Doc)',
  ];
}

function createDesktopDirectorWorkspaceDb({ academyName, directorName, username, password, phone, institutionLevel, biometricProfile }) {
  const nowISO = new Date().toISOString().slice(0, 10);
  const vaultSalt = createSalt(16);
  const dirSalt = createSalt(12);
  const classes = getDefaultClassesForLevel(institutionLevel || 'all');
  const directorId = 'USR-DIR-1';
  const directorUser = {
    id: directorId,
    username: username.trim().toLowerCase(),
    salt: dirSalt,
    passwordHash: hashPassword(password, dirSalt, DEFAULT_HASH_ITERATIONS),
    hashIterations: DEFAULT_HASH_ITERATIONS,
    role: 'director',
    name: directorName.trim(),
    phone: String(phone || '').trim(),
    active: true,
    passwordUpdatedAt: nowISO,
  };

  const feeStructureColumns = [
    { key: 'tuition', label: 'Tuition Fee', mode: 'total' },
    { key: 'exam', label: 'Exam Fee', mode: 'total' },
    { key: 'admission', label: 'Admission Fee', mode: 'total' },
  ];
  const feeStructures = classes.map((name) => ({
    name,
    tuition: 1500,
    exam: 500,
    admission: 1000,
  }));

  const biometricProfiles = biometricProfile
    ? [
        {
          ...biometricProfile,
          entityType: 'director',
          entityId: directorId,
          userId: directorId,
          displayName: directorUser.name,
          roleLabel: 'Director',
        },
      ]
    : [];

  return {
    director: directorUser,
    db: {
      students: [],
      admissions: [],
      attendance: [],
      exams: [],
      results: [],
      fees: [],
      notices: [
        {
          id: `NTC-${Date.now().toString(36).toUpperCase()}`,
          title: `Welcome to ${academyName}`,
          target: 'all',
          message: 'Director workspace initialized. Add students, staff, classes, and fee structures to get started.',
          date: nowISO,
          author: directorUser.name,
        },
      ],
      staffTasks: [],
      gateLogs: [],
      salaryRecords: [],
      staff: [],
      expenses: [],
      classes,
      feeStructureColumns,
      feeStructures,
      feeTypes: ['Monthly Tuition', 'Admission Fee', 'Exam Fee', 'Transport Fee', 'Annual Charges', 'Books', 'Other'],
      timetable: [],
      homeworkAssignments: [],
      syllabusUnits: [],
      libraryBooks: [],
      libraryIssues: [],
      behaviorNotes: [],
      academicEvents: [],
      issuedCertificates: [],
      promotionHistory: [],
      hostelRooms: [],
      transportRoutes: [],
      onlinePaymentLinks: [],
      leaves: [],
      users: [directorUser],
      biometricProfiles,
      biometricLogs: [],
      securityLogs: [
        {
          id: `SEC-${Date.now().toString(36).toUpperCase()}`,
          actor: directorUser.name,
          actorUsername: directorUser.username,
          role: 'director',
          action: 'Director Master Account created by Software Programmer',
          status: 'success',
          timestamp: new Date().toISOString(),
        },
      ],
      securityConfig: {
        directorRegistered: true,
        academyName: academyName.trim() || 'SmartCampus',
        institutionLevel: institutionLevel || 'all',
        vaultSalt,
        autoLockMinutes: 15,
        maxFailedAttempts: 5,
        directorDesktopOnly: false,
      },
      autoSettings: {
        admit: true,
        sync: true,
        cc: '92',
        lang: 'rur',
        remindDays: 3,
        autoSnapHours: 6,
        autoExcelSync: true,
        whatsappTemplate: '',
      },
    },
  };
}

function createProgrammerApiHandler(deps) {
  const {
    exportsDir,
    readSharedDbRecord,
    writeSharedDbRecord,
  } = deps;

  const programmerSessions = new Map();
  const programmerOtpChallenges = new Map();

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

  function resolveGovernancePath() {
    for (const dir of getCandidateStorageDirs()) {
      const candidate = path.resolve(dir, GOVERNANCE_FILENAME);
      if (!candidate.startsWith(dir + path.sep)) continue;
      if (fs.existsSync(candidate)) {
        activeStorageDir = dir;
        return candidate;
      }
    }
    const target = path.resolve(activeStorageDir, GOVERNANCE_FILENAME);
    if (!target.startsWith(activeStorageDir + path.sep)) {
      throw new Error('Invalid governance storage path.');
    }
    return target;
  }

  let cachedDirectorVaultKey = null;
  function getDirectorVaultKey() {
    if (cachedDirectorVaultKey) return cachedDirectorVaultKey;
    const envSecret = String(process.env.BFA_DIRECTOR_VAULT_KEY || '').trim();
    let sourceSecret = envSecret;
    if (!sourceSecret) {
      const keyPath = path.resolve(activeStorageDir, '.bfa-vault.key');
      try {
        if (fs.existsSync(keyPath)) {
          sourceSecret = fs.readFileSync(keyPath, 'utf8').trim();
        }
        if (!sourceSecret || sourceSecret.length < 32) {
          sourceSecret = crypto.randomBytes(32).toString('hex');
          atomicWriteWithFallback('.bfa-vault.key', sourceSecret, { encoding: 'utf8', mode: 0o600 });
        }
      } catch {
        sourceSecret = crypto.randomBytes(32).toString('hex');
      }
    }
    cachedDirectorVaultKey = crypto.scryptSync(sourceSecret, 'bfa-dir-vault-v1', 32);
    return cachedDirectorVaultKey;
  }

  function hashSessionToken(rawToken) {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  function encryptDirectorPassword(plain) {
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

  function decryptDirectorPassword(blob) {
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

  function emptyGovernanceStore() {
    return {
      programmer: null,
      disabledWorkspaceIds: {},
      updateAllowedWorkspaceIds: {},
      lockedWorkspaces: {},
      directorOtpTickets: [],
      failedAttemptsTracker: { countByKey: {}, alerts: [] },
      directorPasswordVault: {},
      activeSessions: {},
      updates: [],
      approvedSourceHashes: [],
      workspaceAcceptedUpdates: {},
      parentAlertBatches: [],
    };
  }

  function writeGovernanceStore(store) {
    atomicWriteWithFallback(GOVERNANCE_FILENAME, JSON.stringify(store, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  }

  function readGovernanceStore() {
    const p = resolveGovernancePath();
    if (!fs.existsSync(p)) return emptyGovernanceStore();
    try {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      const base = emptyGovernanceStore();
      const store = {
        programmer: raw?.programmer || null,
        disabledWorkspaceIds: raw?.disabledWorkspaceIds || base.disabledWorkspaceIds,
        updateAllowedWorkspaceIds:
          raw?.updateAllowedWorkspaceIds && typeof raw.updateAllowedWorkspaceIds === 'object'
            ? raw.updateAllowedWorkspaceIds
            : {},
        lockedWorkspaces: raw?.lockedWorkspaces || base.lockedWorkspaces,
        directorOtpTickets: Array.isArray(raw?.directorOtpTickets) ? raw.directorOtpTickets : [],
        failedAttemptsTracker: raw?.failedAttemptsTracker || base.failedAttemptsTracker,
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

  function issueProgrammerToken(deviceId, mode) {
    const now = Date.now();
    for (const [k, v] of programmerSessions.entries()) {
      if (now > v.expiresAt) programmerSessions.delete(k);
    }
    const token = crypto.randomBytes(32).toString('hex');
    const entry = {
      token,
      deviceId,
      mode,
      createdAt: now,
      expiresAt: now + 12 * 60 * 60 * 1000,
    };
    programmerSessions.set(token, entry);
    try {
      const gov = readGovernanceStore();
      const nextSessions = {};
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

  function verifyProgrammerAuthHeader(req) {
    const hdr = String((req.headers && req.headers.authorization) || '');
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
    try {
      const gov = readGovernanceStore();
      const persisted = gov.activeSessions?.[hashSessionToken(rawToken)];
      if (persisted && persisted.expiresAt > now) {
        const restored = {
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

  async function dispatchProgrammerAlert(prog, title, message) {
    const channels = ['Programmer Console'];
    let externalOk = false;
    if (prog?.ntfyTopic && typeof fetch === 'function') {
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
    if (prog?.telegramBotToken && prog?.telegramChatId && typeof fetch === 'function') {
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
    return { channelSummary: channels.join(' + '), delivered: externalOk || true };
  }

  function getAllWorkspacesMap(record) {
    if (!record) return {};
    const map = {};
    if (record.workspaces && typeof record.workspaces === 'object') {
      for (const [k, v] of Object.entries(record.workspaces)) {
        if (v && typeof v === 'object') map[k] = v;
      }
    }
    if (Object.keys(map).length === 0 && record.db && typeof record.db === 'object') {
      map[record.activeWorkspaceId || 'default'] = record.db;
    } else if (record.activeWorkspaceId && record.db) {
      map[record.activeWorkspaceId] = record.db;
    }
    return map;
  }

  function findDirectorContext(record, requestedWorkspaceId) {
    if (!record) return { workspaceKey: 'default', targetDb: null, director: null, isWorkspaceEntry: false };
    const reqId = String(requestedWorkspaceId || '').trim();
    const workspaces = record.workspaces || {};
    if (reqId && workspaces[reqId] && Array.isArray(workspaces[reqId].users)) {
      const dir = workspaces[reqId].users.find((u) => u.role === 'director') || null;
      if (dir) return { workspaceKey: reqId, targetDb: workspaces[reqId], director: dir, isWorkspaceEntry: true };
    }
    const mainDb = record.db;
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

  function buildPublicProgrammerStatus(gov, deviceId) {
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
      disabledWorkspaceIds: gov.disabledWorkspaceIds || {},
      updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds || {},
      lockedWorkspaces: gov.lockedWorkspaces || {},
      updates: gov.updates || [],
      workspaceAcceptedUpdates: gov.workspaceAcceptedUpdates || {},
    };
  }

  function sendJson(res, status, payload) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(payload));
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let totalBytes = 0;
      req.on('data', (chunk) => {
        totalBytes += chunk.length;
        if (totalBytes <= 4 * 1024 * 1024) chunks.push(chunk);
      });
      req.on('end', () => {
        if (totalBytes > 4 * 1024 * 1024) {
          reject(new Error('Payload too large'));
          return;
        }
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(raw));
        } catch {
          reject(new Error('Invalid JSON request payload.'));
        }
      });
      req.on('error', (err) => reject(err));
    });
  }

  async function handleRequest(req, res, urlPath, rawUrl) {
    const parsedUrl = new URL(rawUrl || urlPath, 'http://localhost');
    const query = parsedUrl.searchParams;

    if (req.method === 'GET' && urlPath === '/api/programmer/status') {
      try {
        const deviceId = String(query.get('deviceId') || '').trim();
        const gov = readGovernanceStore();
        sendJson(res, 200, { ok: true, status: buildPublicProgrammerStatus(gov, deviceId) });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to load Programmer status.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/setup') {
      try {
        const gov = readGovernanceStore();
        if (gov.programmer?.initialized) {
          sendJson(res, 409, { error: 'Programmer account is already initialized on this software.' });
          return true;
        }
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const username = String(body.username || '').trim().toLowerCase();
        const phone = String(body.phone || '').trim();
        const password = String(body.password || '');
        const deviceId = String(body.deviceId || '').trim() || `DEV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
        const deviceLabel = String(body.deviceLabel || `${os.hostname()} (${os.platform()})`).trim().slice(0, 80);

        if (!name || !username || !phone || !password) {
          sendJson(res, 400, { error: 'Name, username, phone number, and password are all required.' });
          return true;
        }
        if (phone.replace(/\D/g, '').length < 6) {
          sendJson(res, 400, { error: 'Enter a valid Programmer mobile / WhatsApp number.' });
          return true;
        }
        if (evaluatePasswordStrength(password).score < 2) {
          sendJson(res, 400, { error: 'Programmer password must be at least 8 characters with letters and numbers.' });
          return true;
        }

        let safeNtfy;
        if (body.ntfyTopic && String(body.ntfyTopic).trim()) {
          const cleaned = sanitizeNtfyTopic(String(body.ntfyTopic).trim());
          if (!cleaned) {
            sendJson(res, 400, { error: 'ntfy topic must be 8-80 letters, numbers, hyphens, or underscores.' });
            return true;
          }
          safeNtfy = cleaned;
        }

        let safeBot = '';
        let safeChat = '';
        if (body.telegramBotToken || body.telegramChatId) {
          const tg = sanitizeTelegramConfig(String(body.telegramBotToken || ''), String(body.telegramChatId || ''));
          if (!tg.ok) {
            sendJson(res, 400, { error: tg.error });
            return true;
          }
          safeBot = tg.botToken;
          safeChat = tg.chatId;
        }

        const salt = createSalt(16);
        const iterations = DEFAULT_HASH_ITERATIONS;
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
        void dispatchProgrammerAlert(
          gov.programmer,
          'Programmer Account Initialized',
          `Master Programmer (${username}) activated on Owner Device ${deviceLabel}.`
        );

        sendJson(res, 200, {
          ok: true,
          token,
          status: buildPublicProgrammerStatus(gov, deviceId),
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to initialize Programmer account.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/login') {
      try {
        const body = await readJsonBody(req);
        const gov = readGovernanceStore();
        if (!gov.programmer?.initialized) {
          sendJson(res, 404, { error: 'Programmer account has not been set up yet.' });
          return true;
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
          sendJson(res, 403, {
            error:
              'Programmer Console login requires one-time owner email verification on this setup. Verify manymadsanaullah@gmail.com + Programmer Master Password once to enable Programmer password login on any device.',
          });
          return true;
        }

        if (body.biometricProof) {
          if (!gov.programmer.biometricProfile) {
            sendJson(res, 400, { error: 'No fingerprint is enrolled for Programmer.' });
            return true;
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
            sendJson(res, 401, { error: check.error || 'Biometric verification failed.' });
            return true;
          }
          gov.failedAttemptsTracker = resetFailedPasswordAttempt(gov.failedAttemptsTracker, `programmer-bio:${deviceId}`);
          writeGovernanceStore(gov);
          const token = issueProgrammerToken(deviceId, 'login');
          sendJson(res, 200, { ok: true, token, status: buildPublicProgrammerStatus(gov, deviceId) });
          return true;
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
          sendJson(res, 401, {
            error: fail.triggeredAlert
              ? 'Invalid Programmer credentials. 3 wrong attempts detected — alert sent to Programmer number!'
              : `Invalid Programmer username or password (${fail.attempts}/3 attempts).`,
            alertTriggered: Boolean(fail.triggeredAlert),
          });
          return true;
        }

        gov.failedAttemptsTracker = resetFailedPasswordAttempt(gov.failedAttemptsTracker, `programmer:${deviceId}`);
        writeGovernanceStore(gov);
        const token = issueProgrammerToken(deviceId, 'login');
        sendJson(res, 200, { ok: true, token, status: buildPublicProgrammerStatus(gov, deviceId) });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Programmer sign-in failed.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/unlock-with-email') {
      try {
        const body = await readJsonBody(req);
        const gov = readGovernanceStore();
        if (!gov.programmer?.initialized) {
          sendJson(res, 404, { error: 'Programmer account has not been initialized yet.' });
          return true;
        }
        let verifiedEmail = String(body.email || '').trim().toLowerCase();
        let verifiedFlag = Boolean(body.emailVerified);
        if (body.idToken && typeof body.idToken === 'string') {
          try {
            const parts = body.idToken.split('.');
            if (parts.length === 3) {
              const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
              if (claims.email) {
                verifiedEmail = String(claims.email).trim().toLowerCase();
                verifiedFlag = Boolean(claims.email_verified);
              }
            }
          } catch {
            // ignore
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
          sendJson(res, 403, {
            error: `Only verified Google account ${PROGRAMMER_OWNER_EMAIL} can unlock Programmer mode from another device.`,
          });
          return true;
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
          sendJson(res, 401, { error: 'Programmer Master Password is incorrect.' });
          return true;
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
              kind: 'device-unlock',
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
        sendJson(res, 200, { ok: true, token, status: buildPublicProgrammerStatus(gov, deviceId) });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to unlock Programmer Console.' });
      }
      return true;
    }

    if (req.method === 'GET' && urlPath === '/api/programmer/console') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer authentication required.' });
          return true;
        }
        const gov = readGovernanceStore();
        const record = readSharedDbRecord();
        const workspacesMap = getAllWorkspacesMap(record);
        const today = new Date().toISOString().slice(0, 10);
        const rawAnalytics = aggregateGlobalAnalytics({
          workspaces: workspacesMap,
          disabledWorkspaceIds: gov.disabledWorkspaceIds,
          lockedWorkspaces: gov.lockedWorkspaces,
          todayISO: today,
        });
        const analytics = {
          ...rawAnalytics,
          campuses: (rawAnalytics.campuses || []).map((c) => ({
            ...c,
            hasStoredPassword: Boolean(gov.directorPasswordVault?.[c.workspaceId]),
          })),
        };
        sendJson(res, 200, {
          ok: true,
          status: buildPublicProgrammerStatus(gov, auth.deviceId),
          analytics,
          tickets: gov.directorOtpTickets,
          alerts: gov.failedAttemptsTracker.alerts,
          devices: gov.programmer?.authorizedDevices || [],
          updates: gov.updates,
          parentAlertBatches: gov.parentAlertBatches,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to load Programmer Console.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/phone') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer session expired or missing.' });
          return true;
        }
        const gov = readGovernanceStore();
        if (!gov.programmer) {
          sendJson(res, 404, { error: 'Programmer not initialized.' });
          return true;
        }
        const body = await readJsonBody(req);
        if (!verifyPassword(String(body.currentPassword || ''), gov.programmer.salt, gov.programmer.hash, gov.programmer.iterations)) {
          sendJson(res, 401, { error: 'Current Programmer password is incorrect.' });
          return true;
        }
        if (typeof body.phone === 'string') {
          const cleanPhone = body.phone.trim();
          if (cleanPhone.replace(/\D/g, '').length < 6) {
            sendJson(res, 400, { error: 'Enter a valid Programmer mobile / WhatsApp number.' });
            return true;
          }
          gov.programmer.phone = cleanPhone;
        }
        if (typeof body.ntfyTopic === 'string') {
          const t = body.ntfyTopic.trim();
          if (!t) delete gov.programmer.ntfyTopic;
          else {
            const safe = sanitizeNtfyTopic(t);
            if (!safe) {
              sendJson(res, 400, { error: 'ntfy topic must be 8-80 valid characters.' });
              return true;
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
            sendJson(res, 400, { error: tg.error });
            return true;
          }
          gov.programmer.telegramBotToken = tg.botToken || undefined;
          gov.programmer.telegramChatId = tg.chatId || undefined;
        }
        gov.programmer.updatedAt = new Date().toISOString();
        writeGovernanceStore(gov);
        sendJson(res, 200, { ok: true, status: buildPublicProgrammerStatus(gov, auth.deviceId) });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to update Programmer contact details.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/password/request-otp') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer session required.' });
          return true;
        }
        const gov = readGovernanceStore();
        if (!gov.programmer) {
          sendJson(res, 404, { error: 'Programmer not initialized.' });
          return true;
        }
        const otp = String(crypto.randomInt(100000, 1000000));
        const salt = createSalt(16);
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
            kind: 'programmer-otp',
            message: `Programmer password change OTP dispatched (${otp}) to ${maskDirectorPhone(gov.programmer.phone)}.`,
            phoneMasked: maskDirectorPhone(gov.programmer.phone),
            deliveryChannel: dispatch.channelSummary,
            delivered: true,
            createdAt: Date.now(),
          },
          ...gov.failedAttemptsTracker.alerts,
        ].slice(0, 120);
        writeGovernanceStore(gov);

        sendJson(res, 200, {
          ok: true,
          challengeId,
          maskedPhone: maskDirectorPhone(gov.programmer.phone),
          channelSummary: dispatch.channelSummary,
          otpPreviewForOwnerDevice: auth.mode === 'owner-device' || auth.mode === 'login' ? otp : undefined,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to send Programmer OTP.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/password/verify-change') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer session required.' });
          return true;
        }
        const body = await readJsonBody(req);
        const ch = body.challengeId ? programmerOtpChallenges.get(body.challengeId) : undefined;
        const otpCode = String(body.otp || '').replace(/\s+/g, '');
        const newPassword = String(body.newPassword || '');
        if (!ch || ch.consumed || Date.now() > ch.expiresAt) {
          sendJson(res, 400, { error: 'Programmer OTP challenge is missing, already used, or expired.' });
          return true;
        }
        if (ch.attempts >= 5) {
          sendJson(res, 429, { error: 'Too many invalid OTP attempts.' });
          return true;
        }
        const candHash = crypto.scryptSync(otpCode, ch.salt, 32);
        const expected = Buffer.from(ch.hashHex, 'hex');
        if (candHash.length !== expected.length || !crypto.timingSafeEqual(candHash, expected)) {
          ch.attempts += 1;
          sendJson(res, 400, { error: 'Invalid OTP code.' });
          return true;
        }
        if (evaluatePasswordStrength(newPassword).score < 2) {
          sendJson(res, 400, { error: 'New password must be at least 8 characters with letters and numbers.' });
          return true;
        }
        const gov = readGovernanceStore();
        if (!gov.programmer) {
          sendJson(res, 404, { error: 'Programmer not initialized.' });
          return true;
        }
        ch.consumed = true;
        programmerOtpChallenges.delete(ch.id);
        const nextSalt = createSalt(16);
        gov.programmer.salt = nextSalt;
        gov.programmer.hash = hashPassword(newPassword, nextSalt, DEFAULT_HASH_ITERATIONS);
        gov.programmer.iterations = DEFAULT_HASH_ITERATIONS;
        gov.programmer.updatedAt = new Date().toISOString();
        writeGovernanceStore(gov);
        sendJson(res, 200, { ok: true });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to rotate Programmer password.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/devices') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer authentication required.' });
          return true;
        }
        const gov = readGovernanceStore();
        if (!gov.programmer) {
          sendJson(res, 404, { error: 'Programmer not initialized.' });
          return true;
        }
        const body = await readJsonBody(req);
        const targetId = String(body.deviceId || '').trim();
        if (!targetId) {
          sendJson(res, 400, { error: 'Device ID is required.' });
          return true;
        }
        if (body.action === 'revoke') {
          if (targetId === gov.programmer.ownerDeviceId) {
            sendJson(res, 400, { error: 'Cannot revoke the primary Owner Device.' });
            return true;
          }
          gov.programmer.authorizedDevices = (gov.programmer.authorizedDevices || []).filter((d) => d.deviceId !== targetId);
        } else if (!gov.programmer.authorizedDevices.some((d) => d.deviceId === targetId)) {
          gov.programmer.authorizedDevices.push({
            deviceId: targetId,
            label: String(body.label || 'Authorized Secondary Device').slice(0, 80),
            addedAt: new Date().toISOString(),
          });
        }
        writeGovernanceStore(gov);
        sendJson(res, 200, { ok: true, devices: gov.programmer.authorizedDevices });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to update devices.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/directors') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Only an authenticated Programmer may create Director accounts.' });
          return true;
        }
        const body = await readJsonBody(req);
        const academyName = String(body.academyName || '').trim();
        const directorName = String(body.directorName || '').trim();
        const username = String(body.username || '').trim().toLowerCase();
        const phone = String(body.phone || '').trim();
        const password = String(body.password || '');
        const level = body.institutionLevel || 'all';

        if (!academyName || !directorName || !username || !password) {
          sendJson(res, 400, { error: 'Academy name, Director name, username, and password are required.' });
          return true;
        }
        if (evaluatePasswordStrength(password).score < 2) {
          sendJson(res, 400, { error: 'Director password must be at least 8 characters with letters and numbers.' });
          return true;
        }

        const record = readSharedDbRecord();
        const existingWorkspaces = getAllWorkspacesMap(record);
        const duplicateUser = Object.values(existingWorkspaces).some((wsDb) =>
          (wsDb.users || []).some((u) => u.role === 'director' && String(u.username || '').toLowerCase() === username)
        );
        if (duplicateUser) {
          sendJson(res, 409, { error: `Director username "${username}" already exists.` });
          return true;
        }

        const created = createDesktopDirectorWorkspaceDb({
          academyName,
          directorName,
          username,
          password,
          phone,
          institutionLevel: level,
          biometricProfile: body.biometricProfile || null,
        });
        const wsId = `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const nextWorkspaces = { ...existingWorkspaces, [wsId]: created.db };
        const mainDb = record?.db && Object.keys(existingWorkspaces).length > 0 ? record.db : created.db;
        const activeId = record?.activeWorkspaceId && existingWorkspaces[record.activeWorkspaceId] ? record.activeWorkspaceId : wsId;
        const writeRes = writeSharedDbRecord(mainDb, nextWorkspaces, activeId);
        if (!writeRes.ok) {
          sendJson(res, 500, { error: writeRes.error || 'Could not save Director workspace.' });
          return true;
        }

        // Store AES-256-GCM encrypted Director password for Programmer-verified reveal
        const govForNewDir = readGovernanceStore();
        govForNewDir.directorPasswordVault[wsId] = encryptDirectorPassword(password);
        writeGovernanceStore(govForNewDir);

        if (phone) {
          try {
            const otpPath = path.resolve(activeStorageDir, 'bfa-otp-secrets.json');
            let secretsMap = {};
            if (fs.existsSync(otpPath)) {
              secretsMap = JSON.parse(fs.readFileSync(otpPath, 'utf8')) || {};
            }
            secretsMap[wsId] = {
              ...(secretsMap[wsId] || {}),
              directorPhone: phone,
              updatedAt: new Date().toISOString(),
            };
            atomicWriteWithFallback('bfa-otp-secrets.json', JSON.stringify(secretsMap, null, 2), {
              encoding: 'utf8',
              mode: 0o600,
            });
          } catch {
            // non-fatal
          }
        }

        sendJson(res, 200, {
          ok: true,
          workspaceId: wsId,
          db: mainDb,
          workspaces: nextWorkspaces,
          activeWorkspaceId: activeId,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to create Director workspace.' });
      }
      return true;
    }

    const toggleMatch = req.method === 'PATCH' && urlPath.match(/^\/api\/programmer\/directors\/([^/]+)\/toggle$/);
    if (toggleMatch) {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer authentication required.' });
          return true;
        }
        const wsId = decodeURIComponent(toggleMatch[1] || '').trim();
        const gov = readGovernanceStore();
        const body = await readJsonBody(req);
        const nextDisabled = typeof body.disabled === 'boolean' ? body.disabled : !gov.disabledWorkspaceIds[wsId];
        if (nextDisabled) gov.disabledWorkspaceIds[wsId] = true;
        else delete gov.disabledWorkspaceIds[wsId];
        writeGovernanceStore(gov);
        sendJson(res, 200, { ok: true, workspaceId: wsId, disabled: nextDisabled, disabledWorkspaceIds: gov.disabledWorkspaceIds });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to toggle Director access.' });
      }
      return true;
    }

    const updAccessMatch =
      req.method === 'PATCH' && urlPath.match(/^\/api\/programmer\/directors\/([^/]+)\/updates-access$/);
    if (updAccessMatch) {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer authentication required.' });
          return true;
        }
        const wsId = decodeURIComponent(updAccessMatch[1] || '').trim();
        const gov = readGovernanceStore();
        if (!gov.updateAllowedWorkspaceIds || typeof gov.updateAllowedWorkspaceIds !== 'object') {
          gov.updateAllowedWorkspaceIds = {};
        }
        const body = await readJsonBody(req);
        const current = Boolean(gov.updateAllowedWorkspaceIds[wsId]);
        const nextAllowed = typeof body.updatesAllowed === 'boolean' ? body.updatesAllowed : !current;
        if (nextAllowed) gov.updateAllowedWorkspaceIds[wsId] = true;
        else delete gov.updateAllowedWorkspaceIds[wsId];
        writeGovernanceStore(gov);
        sendJson(res, 200, {
          ok: true,
          workspaceId: wsId,
          updatesAllowed: nextAllowed,
          updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to update Director paid update access.' });
      }
      return true;
    }

    const levelMatch =
      req.method === 'PATCH' && urlPath.match(/^\/api\/programmer\/directors\/([^/]+)\/level$/);
    if (levelMatch) {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer authentication required.' });
          return true;
        }
        const wsId = decodeURIComponent(levelMatch[1] || '').trim();
        const body = await readJsonBody(req);
        const rawLevel = String(body.institutionLevel || '').trim().toLowerCase();
        if (rawLevel !== 'all' && rawLevel !== 'school' && rawLevel !== 'college' && rawLevel !== 'university') {
          sendJson(res, 400, { error: 'Invalid institution level. Choose All Levels, School, College, or University.' });
          return true;
        }
        const record = readSharedDbRecord();
        const existingWorkspaces =
          record?.workspaces && typeof record.workspaces === 'object' ? { ...record.workspaces } : {};
        if (record?.db && Object.keys(existingWorkspaces).length === 0) {
          const fallbackId = String(record.activeWorkspaceId || 'default').trim() || 'default';
          existingWorkspaces[fallbackId] = record.db;
        }
        const targetDb = existingWorkspaces[wsId];
        if (!targetDb) {
          sendJson(res, 404, { error: `Director workspace "${wsId}" not found.` });
          return true;
        }
        const mergedClasses = Array.isArray(targetDb.classes) ? [...targetDb.classes] : [];
        for (const cls of getDefaultClassesForLevel(rawLevel)) {
          if (!mergedClasses.includes(cls)) mergedClasses.push(cls);
        }
        const levelLabel =
          rawLevel === 'school'
            ? 'School'
            : rawLevel === 'college'
              ? 'College'
              : rawLevel === 'university'
                ? 'University'
                : 'All Levels (School + College + University)';
        const updatedTargetDb = {
          ...targetDb,
          classes: mergedClasses,
          securityConfig: {
            ...(targetDb.securityConfig || {}),
            institutionLevel: rawLevel,
          },
          securityLogs: [
            {
              id: `SEC-${Date.now().toString(36)}`,
              timestamp: new Date().toISOString(),
              actor: auth.username || 'Programmer',
              role: 'director',
              action: `Programmer updated registered Education Level scope to ${levelLabel}`,
              status: 'success',
            },
            ...(Array.isArray(targetDb.securityLogs) ? targetDb.securityLogs : []),
          ].slice(0, 100),
        };
        const nextWorkspaces = {
          ...existingWorkspaces,
          [wsId]: updatedTargetDb,
        };
        const nextActiveId =
          record?.activeWorkspaceId && nextWorkspaces[record.activeWorkspaceId]
            ? record.activeWorkspaceId
            : wsId;
        const nextMainDb = nextActiveId === wsId ? updatedTargetDb : record?.db || updatedTargetDb;
        writeSharedDbRecord(nextMainDb, nextWorkspaces, nextActiveId);
        sendJson(res, 200, {
          ok: true,
          workspaceId: wsId,
          institutionLevel: rawLevel,
          db: nextMainDb,
          workspaces: nextWorkspaces,
          activeWorkspaceId: nextActiveId,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to update Director education level.' });
      }
      return true;
    }

    const revealMatch = req.method === 'POST' && urlPath.match(/^\/api\/programmer\/directors\/([^/]+)\/reveal-password$/);
    if (revealMatch) {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const auth = verifyProgrammerAuthHeader(req);
        const wsId = decodeURIComponent(revealMatch[1] || '').trim();
        const body = await readJsonBody(req);
        const progPw = String(body.programmerPassword || '');
        const gov = readGovernanceStore();
        if (!gov.programmer) {
          sendJson(res, 401, { error: 'Programmer account is not initialized.' });
          return true;
        }
        if (!progPw) {
          sendJson(res, 400, { error: 'Enter your Programmer Master Password to reveal this Director password.' });
          return true;
        }
        const pwValid = verifyPassword(progPw, gov.programmer.salt, gov.programmer.hash, gov.programmer.iterations || 1);
        if (!pwValid) {
          const fail = recordFailedPasswordAttempt(gov.failedAttemptsTracker, {
            attemptKey: `reveal:${wsId || 'unknown'}`,
            targetLabel: `Reveal Director Password (${wsId})`,
            phoneMasked: maskDirectorPhone(gov.programmer.phone),
          });
          gov.failedAttemptsTracker = fail.nextState;
          writeGovernanceStore(gov);
          if (fail.triggeredAlert) {
            await dispatchProgrammerAlert(gov.programmer, '3x Wrong Reveal Attempt', fail.triggeredAlert.message);
          }
          sendJson(res, 401, { error: 'Programmer Master Password is incorrect.' });
          return true;
        }
        gov.failedAttemptsTracker = resetFailedPasswordAttempt(gov.failedAttemptsTracker, `reveal:${wsId || 'unknown'}`);
        writeGovernanceStore(gov);
        const refreshedToken = auth ? auth.token : issueProgrammerToken(String(body.deviceId || 'desktop'), 'login');
        const blob = gov.directorPasswordVault?.[wsId];
        const plain = decryptDirectorPassword(blob);
        if (!plain) {
          sendJson(res, 404, {
            error:
              'No recoverable password is stored yet for this Director (it may have been created before vault protection). Reset the Director password once to store a fresh encrypted copy.',
            refreshedToken,
          });
          return true;
        }
        sendJson(res, 200, { ok: true, workspaceId: wsId, password: plain, refreshedToken });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to reveal Director password.' });
      }
      return true;
    }

    const deleteDirMatch = req.method === 'DELETE' && urlPath.match(/^\/api\/programmer\/directors\/([^/]+)$/);
    if (deleteDirMatch) {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer authentication required.' });
          return true;
        }
        const wsId = decodeURIComponent(deleteDirMatch[1] || '').trim();
        const body = await readJsonBody(req);
        const dirPw = String(body.directorPassword || '');
        if (!dirPw) {
          sendJson(res, 400, { error: 'Director Master Password is required to delete this Director account.' });
          return true;
        }
        const record = readSharedDbRecord();
        const existingWorkspaces =
          record?.workspaces && typeof record.workspaces === 'object' ? { ...record.workspaces } : {};
        const targetDb = existingWorkspaces[wsId];
        if (!targetDb) {
          sendJson(res, 404, { error: `Director workspace "${wsId}" not found.` });
          return true;
        }
        const director = Array.isArray(targetDb.users) ? targetDb.users.find((u) => u.role === 'director') : null;
        if (!director || !verifyPassword(dirPw, director.salt, director.passwordHash, director.hashIterations || 1)) {
          sendJson(res, 401, { error: 'Director Master Password is incorrect. Account was NOT deleted.' });
          return true;
        }
        delete existingWorkspaces[wsId];
        const remainingIds = Object.keys(existingWorkspaces);
        const nextActiveId =
          record?.activeWorkspaceId && existingWorkspaces[record.activeWorkspaceId]
            ? record.activeWorkspaceId
            : remainingIds[0] || '';
        const nextMainDb = nextActiveId ? existingWorkspaces[nextActiveId] : null;
        writeSharedDbRecord(nextMainDb, existingWorkspaces, nextActiveId);
        const gov = readGovernanceStore();
        delete gov.disabledWorkspaceIds[wsId];
        delete gov.updateAllowedWorkspaceIds[wsId];
        delete gov.lockedWorkspaces[wsId];
        if (gov.directorPasswordVault) delete gov.directorPasswordVault[wsId];
        writeGovernanceStore(gov);
        sendJson(res, 200, {
          ok: true,
          deletedWorkspaceId: wsId,
          db: nextMainDb,
          workspaces: existingWorkspaces,
          activeWorkspaceId: nextActiveId,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to delete Director account.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/security/failed-attempt') {
      try {
        const body = await readJsonBody(req);
        const gov = readGovernanceStore();
        const key = String(body.attemptKey || 'portal').trim();
        if (body.reset) {
          gov.failedAttemptsTracker = resetFailedPasswordAttempt(gov.failedAttemptsTracker, key);
          writeGovernanceStore(gov);
          sendJson(res, 200, { ok: true, attempts: 0, alertTriggered: false });
          return true;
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
        sendJson(res, 200, {
          ok: true,
          attempts: fail.attempts,
          alertTriggered: Boolean(fail.triggeredAlert),
          channelSummary,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to log security attempt.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/director-reset-ticket/request') {
      try {
        const body = await readJsonBody(req);
        const record = readSharedDbRecord();
        const ctx = findDirectorContext(record, body.workspaceId);
        if (!record || !ctx.director || !ctx.targetDb) {
          sendJson(res, 404, { error: 'Director account not found.' });
          return true;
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
            kind: 'director-otp-request',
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
        sendJson(res, 200, {
          ok: true,
          ticketId: ticket.id,
          workspaceId: ctx.workspaceKey,
          lockedUntil: lockEntry.lockedUntil,
          lockedWorkspaces: gov.lockedWorkspaces,
          message: `${academyName} Director account is now locked for up to 5 days. A single-use OTP has been dispatched to the Programmer's device.`,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to submit Director OTP lock request.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/director-reset-ticket/resolve') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Only an authenticated Programmer can resolve Director password OTP tickets.' });
          return true;
        }
        const body = await readJsonBody(req);
        const ticketId = String(body.ticketId || '').trim();
        const otpCode = String(body.otp || '').replace(/\s+/g, '');
        const newPassword = String(body.newPassword || '');
        if (!ticketId || !otpCode || !newPassword) {
          sendJson(res, 400, { error: 'Ticket ID, single-use OTP, and new password are required.' });
          return true;
        }
        if (evaluatePasswordStrength(newPassword).score < 2) {
          sendJson(res, 400, { error: 'New Director password must be at least 8 characters with letters and numbers.' });
          return true;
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
          sendJson(res, 400, { error: resolved.error || 'OTP ticket verification failed.' });
          return true;
        }

        const record = readSharedDbRecord();
        const ctx = findDirectorContext(record, resolved.ticket.workspaceId);
        if (!record || !ctx.director || !ctx.targetDb) {
          sendJson(res, 404, { error: 'Director workspace not found on server.' });
          return true;
        }
        const newVaultSalt = createSalt(16);
        const newDirSalt = createSalt(12);
        const nextUsers = (ctx.targetDb.users || []).map((u) =>
          u.id === ctx.director.id
            ? {
                ...u,
                salt: newDirSalt,
                passwordHash: hashPassword(newPassword, newDirSalt, DEFAULT_HASH_ITERATIONS),
                hashIterations: DEFAULT_HASH_ITERATIONS,
                passwordUpdatedAt: new Date().toISOString().slice(0, 10),
              }
            : u
        );
        const updatedTargetDb = {
          ...ctx.targetDb,
          users: nextUsers,
          securityConfig: {
            ...(ctx.targetDb.securityConfig || {}),
            vaultSalt: newVaultSalt,
          },
        };
        const workspacesCopy = { ...(record.workspaces || {}) };
        if (ctx.isWorkspaceEntry && ctx.workspaceKey !== 'default') {
          workspacesCopy[ctx.workspaceKey] = updatedTargetDb;
        }
        const nextMainDb =
          record.activeWorkspaceId === ctx.workspaceKey || !record.activeWorkspaceId ? updatedTargetDb : record.db;
        writeSharedDbRecord(nextMainDb, workspacesCopy, record.activeWorkspaceId);
        if (!gov.directorPasswordVault || typeof gov.directorPasswordVault !== 'object') {
          gov.directorPasswordVault = {};
        }
        gov.directorPasswordVault[ctx.workspaceKey] = encryptDirectorPassword(newPassword);
        writeGovernanceStore(gov);

        sendJson(res, 200, {
          ok: true,
          ticket: resolved.ticket,
          lockedWorkspaces: gov.lockedWorkspaces,
          db: nextMainDb,
          workspaces: workspacesCopy,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to resolve OTP ticket.' });
      }
      return true;
    }

    function sanitizeIncomingManifest(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const title = String(raw.title || '').trim().slice(0, 160);
      const summary = String(raw.summary || '').trim().slice(0, 600);
      const version = String(raw.version || '1.0.1').trim().slice(0, 40);
      if (!title || !summary) return null;
      const releasedAt =
        typeof raw.releasedAt === 'number' && Number.isFinite(raw.releasedAt) && raw.releasedAt > 0
          ? Math.floor(raw.releasedAt)
          : Date.now();
      const dateRaw = String(raw.date || new Date(releasedAt).toISOString().slice(0, 10)).slice(0, 10);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : new Date(releasedAt).toISOString().slice(0, 10);
      const featureKey =
        String(raw.featureKey || title)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 100) || 'software_update';
      const detailsList = Array.isArray(raw.details)
        ? raw.details.map((s) => String(s || '').trim().slice(0, 260)).filter(Boolean)
        : String(raw.details || '')
            .split(/\r?\n/)
            .map((s) => s.replace(/^[-*•]\s*/, '').trim().slice(0, 260))
            .filter(Boolean);
      const details = (detailsList.length > 0 ? detailsList : [summary]).slice(0, 25);
      const id =
        String(raw.id || `UPD-${releasedAt.toString(36).toUpperCase()}`)
          .trim()
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .slice(0, 128) || `UPD-${releasedAt.toString(36).toUpperCase()}`;
      const sourceHashRaw = typeof raw.sourceHash === 'string' ? raw.sourceHash.trim() : '';
      const sourceHash = /^[a-fA-F0-9]{6,128}$/.test(sourceHashRaw) ? sourceHashRaw : undefined;
      const changedFiles = Array.isArray(raw.changedFiles)
        ? raw.changedFiles.map((s) => String(s || '').trim().slice(0, 180)).filter(Boolean).slice(0, 15)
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
        hasStagedAppBundle: Boolean(raw.hasStagedAppBundle),
      };
    }

    function getSharedUpdateDirs() {
      const dirs = [exportsDir];
      if (process.platform === 'win32') {
        if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'BFA Academy'));
        if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'BFA Academy'));
        for (const key of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
          if (process.env[key]) dirs.push(path.join(process.env[key], 'Documents', 'BFA Academy'));
        }
      } else if (process.platform === 'darwin') {
        dirs.push(path.join(os.homedir(), 'Library', 'Application Support', 'BFA Academy'));
      } else {
        dirs.push(path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'bfa-academy'));
      }
      dirs.push(path.join(os.homedir(), 'Documents', 'BFA Academy'));
      return Array.from(new Set(dirs.map((d) => path.resolve(d))));
    }

    function copyDirRecursiveSync(srcDir, destDir) {
      fs.mkdirSync(destDir, { recursive: true });
      for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        const src = path.join(srcDir, entry.name);
        const dest = path.join(destDir, entry.name);
        if (entry.isDirectory()) copyDirRecursiveSync(src, dest);
        else if (entry.isFile()) fs.copyFileSync(src, dest);
      }
    }

    function hasStagedPendingDist() {
      for (const base of getSharedUpdateDirs()) {
        const p = path.resolve(base, 'pending-dist');
        if (!p.startsWith(base + path.sep)) continue;
        if (fs.existsSync(path.join(p, 'index.html'))) return p;
      }
      return null;
    }

    function promotePendingDistToActive() {
      const stagedPath = hasStagedPendingDist();
      if (!stagedPath) return false;
      const targetBase = path.dirname(stagedPath);
      const activePath = path.resolve(targetBase, 'active-dist');
      const backupPath = path.resolve(targetBase, 'active-dist.bak');
      if (!activePath.startsWith(targetBase + path.sep) || !backupPath.startsWith(targetBase + path.sep)) {
        return false;
      }
      try {
        fs.rmSync(backupPath, { recursive: true, force: true });
        if (fs.existsSync(activePath)) {
          fs.renameSync(activePath, backupPath);
        }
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
    }

    function detectLocalPendingUpdate(gov) {
      const candidates = getSharedUpdateDirs().map((dir) => ({ dir, file: 'pending-update.json' }));
      const existingIds = new Set((gov.updates || []).map((u) => u.id));
      const approvedHashes = new Set(gov.approvedSourceHashes || []);
      const stagedDistPresent = Boolean(hasStagedPendingDist());
      for (const c of candidates) {
        const base = path.resolve(c.dir);
        const target = path.resolve(base, path.basename(c.file));
        if (!target.startsWith(base + path.sep)) continue;
        if (!fs.existsSync(target)) continue;
        try {
          const stat = fs.statSync(target);
          if (!stat.isFile() || stat.size > 256 * 1024) continue;
          const manifest = sanitizeIncomingManifest(JSON.parse(fs.readFileSync(target, 'utf8')));
          if (!manifest) continue;
          if (existingIds.has(manifest.id)) continue;
          if (manifest.sourceHash && approvedHashes.has(manifest.sourceHash)) continue;
          return {
            ...manifest,
            sourceFile: path.basename(target),
            hasStagedAppBundle: stagedDistPresent || Boolean(manifest.hasStagedAppBundle),
          };
        } catch {
          // ignore invalid file
        }
      }
      return null;
    }

    function consumePendingUpdateFiles(approvedId, approvedHash) {
      const candidates = getSharedUpdateDirs().map((dir) => ({ dir, file: 'pending-update.json' }));
      for (const c of candidates) {
        const base = path.resolve(c.dir);
        const target = path.resolve(base, path.basename(c.file));
        if (!target.startsWith(base + path.sep)) continue;
        if (!fs.existsSync(target)) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
          if (parsed?.id === approvedId || (approvedHash && parsed?.sourceHash === approvedHash)) {
            fs.unlinkSync(target);
          }
        } catch {
          // ignore cleanup failure
        }
      }
    }

    if (req.method === 'GET' && urlPath === '/api/programmer/pending-update') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer authentication required.' });
          return true;
        }
        const gov = readGovernanceStore();
        sendJson(res, 200, { ok: true, pendingUpdate: detectLocalPendingUpdate(gov) });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to check pending update.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/approve-pending-update') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer authentication required.' });
          return true;
        }
        const gov = readGovernanceStore();
        if (!gov.programmer?.initialized) {
          sendJson(res, 400, { error: 'Programmer account has not been initialized.' });
          return true;
        }
        const body = await readJsonBody(req);
        const pw = String(body.programmerPassword || '');
        if (!pw || !verifyPassword(pw, gov.programmer.salt, gov.programmer.hash, gov.programmer.iterations)) {
          sendJson(res, 401, { error: 'Incorrect Programmer Password. Update remains pending until approved.' });
          return true;
        }
        const manifest = body.manifest
          ? sanitizeIncomingManifest(body.manifest)
          : detectLocalPendingUpdate(gov);
        if (!manifest) {
          sendJson(res, 400, { error: 'No valid pending update package found to approve.' });
          return true;
        }
        const appBundleApplied = promotePendingDistToActive();
        gov.updates = [manifest, ...(gov.updates || []).filter((u) => u.id !== manifest.id)].slice(0, 50);
        if (manifest.sourceHash && !gov.approvedSourceHashes.includes(manifest.sourceHash)) {
          gov.approvedSourceHashes = [manifest.sourceHash, ...gov.approvedSourceHashes].slice(0, 100);
        }
        writeGovernanceStore(gov);
        consumePendingUpdateFiles(manifest.id, manifest.sourceHash);
        sendJson(res, 200, {
          ok: true,
          release: manifest,
          updates: gov.updates,
          appBundleApplied,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to approve pending update.' });
      }
      return true;
    }

    function evaluateDirectorUpdatePermissionAuthCjs({
      updatesAllowed,
      directorPasswordProvided,
      directorPasswordValid,
      programmerPasswordProvided,
      programmerPasswordValid,
    }) {
      if (programmerPasswordProvided) {
        if (programmerPasswordValid) {
          return { allowed: true, acceptedBy: 'programmer-password' };
        }
        return {
          allowed: false,
          status: 401,
          error:
            'Incorrect Programmer Password. Ask the Programmer to allow updates for your institution or verify the key.',
        };
      }
      if (!updatesAllowed) {
        return {
          allowed: false,
          status: 403,
          error:
            'Permission required: Please get permission from the Programmer to allow your institution for updation before entering your Director password.',
        };
      }
      if (!directorPasswordProvided) {
        return {
          allowed: false,
          status: 401,
          error: 'Enter your Director Master Password to verify and install the allowed updates.',
        };
      }
      if (!directorPasswordValid) {
        return {
          allowed: false,
          status: 401,
          error: 'Incorrect Director Password. Please enter your own Director Master Password to get updated.',
        };
      }
      return { allowed: true, acceptedBy: 'director-password' };
    }

    function bumpPatchVersionCjs(version) {
      const m = String(version || '1.0.0').trim().match(/^(\d+)\.(\d+)\.(\d+)/);
      if (!m) return '1.0.1';
      return `${Number(m[1])}.${Number(m[2])}.${Number(m[3]) + 1}`;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/detect-aistudio-changes') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer authentication required.' });
          return true;
        }
        const gov = readGovernanceStore();
        const body = await readJsonBody(req);

        function isPrivateHostCjs(hostname) {
          const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
          if (!host || host === 'localhost' || host === '0.0.0.0' || host === '::1' || host.endsWith('.localhost')) {
            return true;
          }
          if (host.includes(':')) {
            if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:') || host === '::') {
              return true;
            }
            const v4m = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
            if (v4m) return isPrivateHostCjs(v4m[1]);
            return false;
          }
          const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
          if (!m) return false;
          const [a, b, c, d] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
          if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true;
          if (a === 127 || a === 10 || a === 0) return true;
          if (a === 169 && b === 254) return true;
          if (a === 192 && b === 168) return true;
          if (a === 172 && b >= 16 && b <= 31) return true;
          if (a === 100 && b >= 64 && b <= 127) return true;
          return false;
        }

        function isSafeRemoteUrlCjs(rawUrl) {
          try {
            const parsed = new URL(String(rawUrl || '').trim());
            if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
            if (parsed.username || parsed.password) return false;
            if (isPrivateHostCjs(parsed.hostname)) return false;
            return true;
          } catch {
            return false;
          }
        }

        function compareSemverCjs(a, b) {
          const p = (v) => {
            const mm = String(v || '0.0.0').trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
            return mm ? [Number(mm[1] || 0), Number(mm[2] || 0), Number(mm[3] || 0)] : [0, 0, 0];
          };
          const pa = p(a);
          const pb = p(b);
          for (let i = 0; i < 3; i += 1) {
            if (pa[i] !== pb[i]) return pa[i] - pb[i];
          }
          return 0;
        }

        const rawInputs = Array.isArray(body.sourceUrls) && body.sourceUrls.length > 0
          ? body.sourceUrls
          : [String(body.sourceUrl || '')];
        const seenUrls = new Set();
        const safeUrls = [];
        for (const item of rawInputs) {
          for (const part of String(item || '').split(/[\r\n,;]+/)) {
            const trimmed = part.trim().replace(/\/+$/, '');
            if (!trimmed || !isSafeRemoteUrlCjs(trimmed)) continue;
            try {
              const parsed = new URL(trimmed);
              const canonical = `${parsed.origin}${parsed.pathname === '/' ? '' : parsed.pathname}`.replace(/\/+$/, '');
              const key = canonical.toLowerCase();
              if (!seenUrls.has(key)) {
                seenUrls.add(key);
                safeUrls.push(canonical);
              }
            } catch {
              // ignore malformed URL
            }
          }
        }
        const limitedUrls = safeUrls.slice(0, 12);

        const candidates = [];
        const reachableUrls = [];
        const failedUrls = [];

        if (limitedUrls.length > 0 && typeof fetch === 'function') {
          const settled = await Promise.allSettled(
            limitedUrls.map(async (remoteUrl) => {
              const remoteResp = await fetch(`${remoteUrl}/api/updates/latest-source-changes`, {
                headers: { Accept: 'application/json' },
                redirect: 'manual',
                signal: AbortSignal.timeout(8000),
              });
              if (!remoteResp.ok) {
                throw new Error(`HTTP ${remoteResp.status}`);
              }
              const remoteData = await remoteResp.json();
              const sanitized = sanitizeIncomingManifest(remoteData.manifest);
              if (!sanitized) throw new Error('No update manifest returned');
              return {
                sourceUrl: remoteUrl,
                manifest: { ...sanitized, sourceUrl: remoteUrl },
                changedFiles: Array.isArray(remoteData.changedFiles) ? remoteData.changedFiles : [],
                alreadyPackaged: Boolean(remoteData.alreadyPackaged),
              };
            })
          );
          settled.forEach((entry, idx) => {
            const u = limitedUrls[idx];
            if (entry.status === 'fulfilled') {
              reachableUrls.push(u);
              candidates.push(entry.value);
            } else {
              failedUrls.push({
                url: u,
                reason: entry.reason instanceof Error ? entry.reason.message : 'Unreachable',
              });
            }
          });
        }

        let manifest = null;
        let changedFiles = [];
        let alreadyPackaged = false;
        let matchedSourceUrl = '';

        if (candidates.length > 0) {
          let best = candidates[0];
          for (let i = 1; i < candidates.length; i += 1) {
            const curr = candidates[i];
            const ct = Number(curr.manifest?.releasedAt || 0);
            const bt = Number(best.manifest?.releasedAt || 0);
            if (ct > bt || (ct === bt && compareSemverCjs(curr.manifest?.version, best.manifest?.version) > 0)) {
              best = curr;
            }
          }
          manifest = best.manifest;
          changedFiles = best.changedFiles;
          alreadyPackaged = best.alreadyPackaged;
          matchedSourceUrl = best.sourceUrl;
        }

        if (!manifest) {
          const pending = detectLocalPendingUpdate(gov);
          if (pending) {
            manifest = pending;
            changedFiles = pending.changedFiles || [];
            matchedSourceUrl = 'local-pending';
          } else {
            const prevVer = gov.updates?.[0]?.version || '1.0.0';
            const nextVer = bumpPatchVersionCjs(prevVer);
            const nowMs = Date.now();
            const dateStr = new Date(nowMs).toISOString().slice(0, 10);
            manifest = sanitizeIncomingManifest({
              id: `UPD-${nowMs.toString(36).toUpperCase()}`,
              version: nextVer,
              date: dateStr,
              title: `SmartCampus Update v${nextVer}`,
              featureKey: `smartcampus_v${nextVer.replace(/\./g, '_')}`,
              summary: `AI Studio software update v${nextVer} downloaded & staged on ${dateStr}.`,
              details: [
                'Updated SmartCampus modules synced from AI Studio workspace',
                'Enhanced Director update notifications & permission security',
              ],
              releasedAt: nowMs,
              hasStagedAppBundle: Boolean(hasStagedPendingDist()),
            });
            matchedSourceUrl = 'local-staged';
          }
        }

        if (!manifest) {
          sendJson(res, 400, { error: 'Could not detect or download AI Studio changes.' });
          return true;
        }

        const serialized = JSON.stringify(manifest, null, 2);
        for (const baseDir of getSharedUpdateDirs()) {
          try {
            fs.mkdirSync(baseDir, { recursive: true });
            const target = path.resolve(baseDir, 'pending-update.json');
            if (target.startsWith(path.resolve(baseDir) + path.sep)) {
              fs.writeFileSync(target, serialized, 'utf8');
            }
          } catch {
            // Non-fatal directory permission error
          }
        }

        sendJson(res, 200, {
          ok: true,
          alreadyPackaged,
          downloadedToPc: true,
          changedFiles,
          checkedUrls: limitedUrls,
          reachableUrls,
          failedUrls,
          matchedSourceUrl,
          detectedPackage: {
            ...manifest,
            changedFiles,
            sourceUrl: matchedSourceUrl,
            sourceFile: 'aistudio-detector',
          },
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to detect AI Studio changes.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/programmer/broadcast-director-update') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Programmer authentication required.' });
          return true;
        }
        const gov = readGovernanceStore();
        const body = await readJsonBody(req);
        const manifest = body.manifest
          ? sanitizeIncomingManifest(body.manifest)
          : detectLocalPendingUpdate(gov);
        if (!manifest) {
          sendJson(res, 400, {
            error: 'No downloaded update package found. Click "Detect AI Studio Changes & Download Update" first.',
          });
          return true;
        }
        const appBundleApplied = promotePendingDistToActive();
        gov.updates = [manifest, ...(gov.updates || []).filter((u) => u.id !== manifest.id)].slice(0, 50);
        if (manifest.sourceHash && !gov.approvedSourceHashes.includes(manifest.sourceHash)) {
          gov.approvedSourceHashes = [manifest.sourceHash, ...gov.approvedSourceHashes].slice(0, 100);
        }
        if (body.lockDirectorsByDefault !== false) {
          gov.updateAllowedWorkspaceIds = {};
        }
        writeGovernanceStore(gov);
        consumePendingUpdateFiles(manifest.id, manifest.sourceHash);
        sendJson(res, 200, {
          ok: true,
          release: manifest,
          updates: gov.updates,
          updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
          appBundleApplied,
          lockedByDefault: body.lockDirectorsByDefault !== false,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to broadcast update notification.' });
      }
      return true;
    }

    if (req.method === 'GET' && urlPath === '/api/updates') {
      try {
        const wsId = String(query.get('workspaceId') || 'default').trim();
        const gov = readGovernanceStore();
        const updates = gov.updates || [];
        const acceptedHistory = gov.workspaceAcceptedUpdates[wsId] || [];
        const acceptedIds = new Set(acceptedHistory.map((h) => h.updateId));
        const detectedPending = detectLocalPendingUpdate(gov);
        sendJson(res, 200, {
          ok: true,
          updates,
          acceptedHistory,
          updatesAllowed: Boolean(gov.updateAllowedWorkspaceIds?.[wsId]),
          pendingCount: updates.filter((u) => !acceptedIds.has(u.id)).length,
          localPackagePending: Boolean(detectedPending),
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to list updates.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/updates') {
      try {
        const auth = verifyProgrammerAuthHeader(req);
        if (!auth) {
          sendJson(res, 401, { error: 'Only an authenticated Programmer may publish software updates.' });
          return true;
        }
        const body = await readJsonBody(req);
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
          sendJson(res, 400, { error: 'Update title and summary are required.' });
          return true;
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
        sendJson(res, 200, {
          ok: true,
          release: rel,
          updates: gov.updates,
          updateAllowedWorkspaceIds: gov.updateAllowedWorkspaceIds,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to publish update.' });
      }
      return true;
    }

    if (req.method === 'POST' && urlPath === '/api/updates/accept') {
      try {
        const gov = readGovernanceStore();
        if (!gov.programmer?.initialized) {
          sendJson(res, 400, { error: 'Programmer account has not been initialized.' });
          return true;
        }
        const body = await readJsonBody(req);
        const wsId = String(body.workspaceId || '').trim();
        const updatesAllowed = Boolean(gov.updateAllowedWorkspaceIds?.[wsId]);
        const dirPw = String(body.directorPassword || '');
        const sharedRec = readSharedDbRecord();
        const targetWs =
          wsId && sharedRec?.workspaces && Object.prototype.hasOwnProperty.call(sharedRec.workspaces, wsId)
            ? sharedRec.workspaces[wsId]
            : null;
        const strictDirector =
          targetWs && Array.isArray(targetWs.users)
            ? targetWs.users.find((u) => u && u.role === 'director') || null
            : null;
        const dirPwValid = Boolean(
          wsId &&
            dirPw &&
            strictDirector?.salt &&
            strictDirector?.passwordHash &&
            verifyPassword(
              dirPw,
              strictDirector.salt,
              strictDirector.passwordHash,
              strictDirector.hashIterations || 1
            )
        );
        const pw = String(body.programmerPassword || '');
        const pwValid =
          Boolean(pw) && verifyPassword(pw, gov.programmer.salt, gov.programmer.hash, gov.programmer.iterations);
        const authCheck = evaluateDirectorUpdatePermissionAuthCjs({
          updatesAllowed,
          directorPasswordProvided: Boolean(dirPw),
          directorPasswordValid: dirPwValid,
          programmerPasswordProvided: Boolean(pw),
          programmerPasswordValid: pwValid,
        });
        if (!authCheck.allowed) {
          sendJson(res, authCheck.status, { error: authCheck.error });
          return true;
        }
        const existingAccepted = gov.workspaceAcceptedUpdates[wsId] || [];
        const resUpdates = resolveSelectiveUpdates({
          allUpdates: gov.updates || [],
          existingAccepted,
          selectedUpdateIds: Array.isArray(body.selectedUpdateIds) ? body.selectedUpdateIds : [],
          acceptedAtISO: new Date().toISOString(),
        });
        const historyWithMode = resUpdates.acceptedHistory.map((h) => ({
          ...h,
          acceptedBy: h.acceptedBy || authCheck.acceptedBy,
        }));
        gov.workspaceAcceptedUpdates[wsId] = historyWithMode;
        writeGovernanceStore(gov);
        sendJson(res, 200, {
          ok: true,
          acceptedBy: authCheck.acceptedBy,
          updatesAllowed,
          acceptedIds: resUpdates.acceptedIds,
          acceptedHistory: historyWithMode,
          enabledFeatureKeys: resUpdates.enabledFeatureKeys,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Unable to accept software updates.' });
      }
      return true;
    }

    return false;
  }

  return {
    handleRequest,
    readGovernanceStore,
  };
}

module.exports = {
  createProgrammerApiHandler,
  hashPassword,
  verifyPassword,
  evaluatePasswordStrength,
  deriveVaultKey,
};
