import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PENDING_UPDATE_FILENAME = 'pending-update.json';
export const PORTABLE_UPDATE_FILENAME = 'latest-update.json';
export const PENDING_DIST_DIRNAME = 'pending-dist';
export const ACTIVE_DIST_DIRNAME = 'active-dist';

/**
 * Safely resolve a file or directory name inside a target base directory using path.resolve + path.sep check.
 */
export function resolveConfinedFile(baseDir, fileName) {
  const safeBaseDir = path.resolve(baseDir);
  const safeName = path.basename(String(fileName || PENDING_UPDATE_FILENAME));
  if (!safeName || safeName === '.' || safeName === '..') {
    throw new Error('Invalid update manifest file name.');
  }
  const target = path.resolve(safeBaseDir, safeName);
  if (!target.startsWith(safeBaseDir + path.sep)) {
    throw new Error('Update manifest path escaped target directory.');
  }
  return target;
}

/**
 * Sanitize an update ID or featureKey to match Firestore & local safe ID rules.
 */
export function sanitizeUpdateKey(input, fallback = 'feature_update') {
  const cleaned = String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

/**
 * Compute a deterministic SHA-256 fingerprint across key source files so each changed ZIP
 * produces a unique sourceHash even if the user forgets to change the version number.
 */
export function computeProjectSourceHash(rootDir) {
  const hash = crypto.createHash('sha256');
  const candidates = [
    path.join(rootDir, 'package.json'),
    path.join(rootDir, 'server.ts'),
    path.join(rootDir, 'index.html'),
  ];

  const collectFiles = (dirPath, depth = 0) => {
    if (depth > 4 || !fs.existsSync(dirPath)) return;
    const entries = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'release') {
        continue;
      }
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        collectFiles(full, depth + 1);
      } else if (/\.(ts|tsx|js|jsx|cjs|mjs|css|json)$/i.test(entry.name) && !/\.test\./i.test(entry.name)) {
        candidates.push(full);
      }
    }
  };

  collectFiles(path.join(rootDir, 'src'));
  collectFiles(path.join(rootDir, 'electron'));

  const seen = new Set();
  for (const filePath of candidates.sort()) {
    if (seen.has(filePath) || !fs.existsSync(filePath)) continue;
    seen.add(filePath);
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size > 4 * 1024 * 1024) continue;
      hash.update(path.relative(rootDir, filePath).replace(/\\/g, '/'));
      hash.update('\0');
      hash.update(fs.readFileSync(filePath));
      hash.update('\0');
    } catch {
      // Skip unreadable transient files
    }
  }
  return hash.digest('hex');
}

/**
 * Increment a semver patch string (e.g. "1.0.0" -> "1.0.1") cleanly.
 */
export function bumpPatchVersion(version) {
  const raw = String(version || '1.0.0').trim();
  const match = raw.match(/^(\d+)\.(\d+)\.(\d+)(.*)$/);
  if (!match) return '1.0.1';
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]) + 1;
  return `${major}.${minor}.${patch}`;
}

/**
 * Validate and normalize an update release manifest before writing or importing.
 */
export function buildUpdateManifest(input = {}) {
  const nowMs = typeof input.releasedAt === 'number' && Number.isFinite(input.releasedAt)
    ? Math.floor(input.releasedAt)
    : Date.now();
  const dateRaw = String(input.date || new Date(nowMs).toISOString().slice(0, 10)).slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : new Date(nowMs).toISOString().slice(0, 10);
  const version = String(input.version || '1.0.1').trim().slice(0, 40) || '1.0.1';
  const title = String(input.title || `SmartCampus Update v${version}`).trim().slice(0, 160);
  const summary = String(
    input.summary || `New software improvements prepared on ${date}. Review and approve with Programmer Password.`
  )
    .trim()
    .slice(0, 600);
  const detailsList = Array.isArray(input.details)
    ? input.details.map((s) => String(s || '').trim().slice(0, 260)).filter(Boolean)
    : String(input.details || '')
        .split(/\r?\n/)
        .map((s) => s.replace(/^[-*•]\s*/, '').trim().slice(0, 260))
        .filter(Boolean);
  const details = (detailsList.length > 0 ? detailsList : [summary]).slice(0, 25);
  const featureKey = sanitizeUpdateKey(input.featureKey || title, 'software_update');
  const sourceHash = String(input.sourceHash || '').replace(/[^a-fA-F0-9]/g, '').slice(0, 64);
  const suffix = sourceHash ? sourceHash.slice(0, 6).toUpperCase() : Math.random().toString(36).slice(2, 6).toUpperCase();
  const rawId = String(input.id || `UPD-${nowMs.toString(36).toUpperCase()}-${suffix}`)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
  const id = rawId || `UPD-${nowMs.toString(36).toUpperCase()}`;

  return {
    id,
    version,
    date,
    title,
    featureKey,
    summary,
    details,
    releasedAt: nowMs,
    sourceHash: sourceHash || undefined,
    hasStagedAppBundle: Boolean(input.hasStagedAppBundle),
    generatedBy: 'update-package-script',
    requiresProgrammerApproval: true,
  };
}

/**
 * Resolve all reliable shared BFA Academy app data directories across Windows (including OneDrive
 * & AppData fallback that avoids Windows Defender Controlled Folder Access ENOENT), macOS, and Linux.
 * @param {{ platform?: string; homeDir?: string; env?: Record<string, string | undefined>; documentsDir?: string }} [opts]
 * @returns {string[]}
 */
export function getSharedUpdateDirectories(opts = {}) {
  const platform = opts.platform || process.platform;
  const homeDir = opts.homeDir || os.homedir();
  const env = opts.env || process.env;
  const candidates = [];

  if (opts.documentsDir) {
    candidates.push(path.join(opts.documentsDir, 'BFA Academy'));
  }

  if (platform === 'win32') {
    if (env.LOCALAPPDATA) candidates.push(path.join(env.LOCALAPPDATA, 'BFA Academy'));
    if (env.APPDATA) candidates.push(path.join(env.APPDATA, 'BFA Academy'));
    for (const key of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
      const val = env[key];
      if (val && typeof val === 'string') {
        candidates.push(path.join(val, 'Documents', 'BFA Academy'));
      }
    }
    candidates.push(path.join(homeDir, 'Documents', 'BFA Academy'));
  } else if (platform === 'darwin') {
    candidates.push(path.join(homeDir, 'Library', 'Application Support', 'BFA Academy'));
    candidates.push(path.join(homeDir, 'Documents', 'BFA Academy'));
  } else {
    candidates.push(path.join(env.XDG_CONFIG_HOME || path.join(homeDir, '.config'), 'bfa-academy'));
    candidates.push(path.join(homeDir, 'Documents', 'BFA Academy'));
  }

  const seen = new Set();
  const unique = [];
  for (const dir of candidates) {
    const resolved = path.resolve(dir);
    const norm = platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (!seen.has(norm)) {
      seen.add(norm);
      unique.push(resolved);
    }
  }
  return unique;
}

/**
 * Resolve all standard target manifest files where the installed owner laptop app checks for pending updates.
 * @param {string} rootDir
 * @param {{ platform?: string; homeDir?: string; env?: Record<string, string | undefined>; documentsDir?: string }} [opts]
 * @returns {string[]}
 */
export function resolveUpdateOutputTargets(rootDir, opts = {}) {
  const sharedDirs = getSharedUpdateDirectories(opts);
  const targets = [
    path.join(rootDir, 'updates', PORTABLE_UPDATE_FILENAME),
    path.join(rootDir, 'exports', PENDING_UPDATE_FILENAME),
    ...sharedDirs.map((d) => path.join(d, PENDING_UPDATE_FILENAME)),
  ];
  return Array.from(new Set(targets));
}

function formatWriteError(dir, err) {
  const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
  const msg = err instanceof Error ? err.message : String(err);
  if ((code === 'ENOENT' || code === 'EACCES' || code === 'EPERM') && /documents/i.test(dir)) {
    return `${code || 'Blocked'} writing inside Documents (often OneDrive redirect or Windows Defender Controlled Folder Access). AppData folder is used instead automatically.`;
  }
  return msg;
}

/**
 * Write a normalized update manifest reliably to each target file.
 */
export function writeManifestToTargets(manifest, targetPaths) {
  const written = [];
  const errors = [];
  const serialized = JSON.stringify(manifest, null, 2);

  for (const rawPath of targetPaths) {
    const dir = path.dirname(rawPath);
    try {
      const file = path.basename(rawPath);
      const confined = resolveConfinedFile(dir, file);
      fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(dir)) {
        throw Object.assign(new Error(`Folder could not be created: ${dir}`), { code: 'ENOENT' });
      }
      const tmp = `${confined}.tmp`;
      try {
        fs.writeFileSync(tmp, serialized, 'utf8');
        fs.renameSync(tmp, confined);
      } catch {
        // Fallback direct write for filesystems/AV scanners that block .tmp renames
        try {
          if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
        } catch {
          // ignore cleanup
        }
        fs.writeFileSync(confined, serialized, 'utf8');
      }
      written.push(confined);
    } catch (err) {
      errors.push({ path: rawPath, error: formatWriteError(dir, err) });
    }
  }
  return { written, errors };
}

function copyDirRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Stage a newly built dist/ bundle into pending-dist/ inside each target directory
 * so approving the update with the Programmer Password actually updates the installed laptop software code.
 * @param {string} sourceDistDir
 * @param {string[]} baseDirs
 * @param {{ id?: string; version?: string; sourceHash?: string }} [meta]
 * @param {(msg: string) => void} [onProgress]
 * @returns {{ staged: string[]; errors: Array<{ path: string; error: string }> }}
 */
export function stageDistBundleToDirs(sourceDistDir, baseDirs, meta = {}, onProgress) {
  const srcResolved = path.resolve(sourceDistDir);
  if (!fs.existsSync(path.join(srcResolved, 'index.html'))) {
    return {
      staged: [],
      errors: [{ path: srcResolved, error: 'Built dist/index.html not found.' }],
    };
  }

  const staged = [];
  const errors = [];

  for (const rawBase of baseDirs) {
    const baseDir = path.resolve(rawBase);
    try {
      const target = resolveConfinedFile(baseDir, PENDING_DIST_DIRNAME);
      const tmpTarget = resolveConfinedFile(baseDir, `${PENDING_DIST_DIRNAME}.tmp`);
      fs.mkdirSync(baseDir, { recursive: true });
      if (!fs.existsSync(baseDir)) {
        throw Object.assign(new Error(`Folder could not be created: ${baseDir}`), { code: 'ENOENT' });
      }
      if (typeof onProgress === 'function') {
        onProgress(`Staging -> ${baseDir}`);
      }
      fs.rmSync(tmpTarget, { recursive: true, force: true });
      copyDirRecursive(srcResolved, tmpTarget);
      fs.writeFileSync(
        path.join(tmpTarget, 'bfa-update-meta.json'),
        JSON.stringify(
          {
            id: meta.id || '',
            version: meta.version || '',
            sourceHash: meta.sourceHash || '',
            stagedAt: new Date().toISOString(),
          },
          null,
          2
        ),
        'utf8'
      );
      fs.rmSync(target, { recursive: true, force: true });
      try {
        fs.renameSync(tmpTarget, target);
      } catch {
        copyDirRecursive(tmpTarget, target);
        fs.rmSync(tmpTarget, { recursive: true, force: true });
      }
      staged.push(target);
    } catch (err) {
      errors.push({ path: path.join(baseDir, PENDING_DIST_DIRNAME), error: formatWriteError(baseDir, err) });
    }
  }

  return { staged, errors };
}

/**
 * Parse simple CLI flags: --version 1.0.2 --title "..." --summary "..." --details "a|b" --feature-key foo --yes --with-build --no-build
 * @param {string[]} [argv]
 * @returns {{ yes: boolean; withBuild: boolean; noBuild: boolean; help: boolean; version?: string; title?: string; summary?: string; details?: string[]; featureKey?: string; date?: string; outDir?: string }}
 */
export function parseUpdateCliArgs(argv = []) {
  /** @type {{ yes: boolean; withBuild: boolean; noBuild: boolean; help: boolean; version?: string; title?: string; summary?: string; details?: string[]; featureKey?: string; date?: string; outDir?: string }} */
  const result = {
    yes: false,
    withBuild: false,
    noBuild: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--yes' || arg === '-y') result.yes = true;
    else if (arg === '--with-build') result.withBuild = true;
    else if (arg === '--no-build') result.noBuild = true;
    else if (arg === '--help' || arg === '-h') result.help = true;
    else if (arg === '--version' && argv[i + 1]) result.version = argv[++i];
    else if (arg === '--title' && argv[i + 1]) result.title = argv[++i];
    else if (arg === '--summary' && argv[i + 1]) result.summary = argv[++i];
    else if (arg === '--details' && argv[i + 1]) result.details = argv[++i].split('|').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--feature-key' && argv[i + 1]) result.featureKey = argv[++i];
    else if (arg === '--date' && argv[i + 1]) result.date = argv[++i];
    else if (arg === '--out-dir' && argv[i + 1]) result.outDir = argv[++i];
  }
  return result;
}

const KNOWN_MODULE_NOTES = [
  [/src\/components\/Footer\.tsx$/i, 'Updated collapsible bottom Footer with centered SmartCampus branding & controls'],
  [/src\/components\/Topbar\.tsx$/i, 'Cleaned up Topbar Header utilities & section title layout'],
  [/src\/components\/Sidebar\.tsx$/i, 'Updated Sidebar navigation, Education Level switcher & bar visibility controls'],
  [/src\/components\/LoginGate\.tsx$/i, 'Refreshed Sign-In screen branding, workspace chooser & security protections'],
  [/src\/components\/ProgrammerSection\.tsx$/i, 'Enhanced Programmer Console update detection, broadcast & Director permissions'],
  [/src\/components\/UpdateCenterModal\.tsx$/i, 'Updated Director Update Center with New/Previous change inspection & permission gating'],
  [/src\/utils\/programmerGovernance\.ts$/i, 'Refined governance permission rules, Director password gating & notification consolidation'],
  [/src\/utils\/cloudUpdates\.ts$/i, 'Enhanced cloud update broadcast & manifest validation'],
  [/src\/App\.tsx$/i, 'Updated main SmartCampus application shell, navigation & update notifications'],
  [/server\.ts$/i, 'Updated backend sync, update change detector & Director governance endpoints'],
  [/electron\//i, 'Updated Windows desktop packaging & offline portal handlers'],
  [/scripts\/Create-Update-Notification\.bat$/i, 'Streamlined 1-second local update notification generator script'],
  [/index\.html$|metadata\.json$/i, 'Updated SmartCampus application metadata & page title'],
];

/**
 * Map a modified file path inside the workspace to a clear user-facing changelog bullet.
 */
export function mapChangedFileToNote(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/').trim();
  for (const [regex, label] of KNOWN_MODULE_NOTES) {
    if (regex.test(norm)) return label;
  }
  const base = path.basename(norm).replace(/\.(tsx|ts|jsx|js|mjs|cjs)$/i, '');
  return `Updated ${base || norm} module (${norm})`;
}

/**
 * Scan workspace source files for changes since the last approved/packaged release,
 * auto-bump the patch version, and synthesize a ready-to-stage SoftwareUpdateRelease manifest.
 * @param {string} rootDir
 * @param {{ previousUpdates?: Array<{ version?: string; releasedAt?: number; sourceHash?: string }>; approvedSourceHashes?: string[]; nowMs?: number }} [opts]
 */
export function detectWorkspaceSourceChanges(rootDir, opts = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const nowMs = typeof opts.nowMs === 'number' ? opts.nowMs : Date.now();
  const prevUpdates = Array.isArray(opts.previousUpdates) ? opts.previousUpdates : [];
  const approvedHashes = new Set([
    ...(Array.isArray(opts.approvedSourceHashes) ? opts.approvedSourceHashes : []),
    ...prevUpdates.map((u) => u && u.sourceHash).filter(Boolean),
  ]);

  let pkgVersion = '1.0.0';
  try {
    const pkgRaw = JSON.parse(fs.readFileSync(path.join(resolvedRoot, 'package.json'), 'utf8'));
    if (pkgRaw?.version) pkgVersion = String(pkgRaw.version);
  } catch {
    // fallback default
  }

  let baseVersion = pkgVersion;
  let lastReleaseMs = 0;
  for (const u of prevUpdates) {
    if (u?.releasedAt && Number(u.releasedAt) > lastReleaseMs) {
      lastReleaseMs = Number(u.releasedAt);
    }
    if (u?.version && /^\d+\.\d+\.\d+/.test(String(u.version))) {
      baseVersion = String(u.version);
      break;
    }
  }
  const nextVersion = bumpPatchVersion(baseVersion);
  const sourceHash = computeProjectSourceHash(resolvedRoot);
  const alreadyPackaged = Boolean(sourceHash && approvedHashes.has(sourceHash));

  const filesWithMtime = [];
  const scanRoots = [
    path.join(resolvedRoot, 'src'),
    path.join(resolvedRoot, 'electron'),
    path.join(resolvedRoot, 'scripts'),
  ];
  const rootExtras = [
    path.join(resolvedRoot, 'server.ts'),
    path.join(resolvedRoot, 'index.html'),
    path.join(resolvedRoot, 'package.json'),
  ];

  const walk = (dirPath, depth = 0) => {
    if (depth > 4 || !fs.existsSync(dirPath)) return;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'release') {
        continue;
      }
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (/\.(ts|tsx|js|jsx|cjs|mjs|css|json|bat)$/i.test(entry.name) && !/\.test\./i.test(entry.name)) {
        try {
          const st = fs.statSync(full);
          if (st.isFile()) {
            filesWithMtime.push({
              relPath: path.relative(resolvedRoot, full).replace(/\\/g, '/'),
              mtimeMs: st.mtimeMs,
            });
          }
        } catch {
          // ignore transient error
        }
      }
    }
  };

  scanRoots.forEach((d) => walk(d));
  for (const extra of rootExtras) {
    if (fs.existsSync(extra)) {
      try {
        const st = fs.statSync(extra);
        if (st.isFile()) {
          filesWithMtime.push({
            relPath: path.relative(resolvedRoot, extra).replace(/\\/g, '/'),
            mtimeMs: st.mtimeMs,
          });
        }
      } catch {
        // ignore
      }
    }
  }

  filesWithMtime.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const recentFiles =
    lastReleaseMs > 0
      ? filesWithMtime.filter((f) => f.mtimeMs > lastReleaseMs).slice(0, 10)
      : filesWithMtime.slice(0, 6);
  const pickedFiles = (recentFiles.length > 0 ? recentFiles : filesWithMtime.slice(0, 6)).map((f) => f.relPath);

  const notesSet = new Set();
  for (const rel of pickedFiles) {
    notesSet.add(mapChangedFileToNote(rel));
  }
  const details = Array.from(notesSet).slice(0, 8);
  const hasStagedAppBundle = fs.existsSync(path.join(resolvedRoot, 'dist', 'index.html'));
  const dateStr = new Date(nowMs).toISOString().slice(0, 10);
  const summary =
    details.length > 0
      ? `${details[0]}${details.length > 1 ? ` (+${details.length - 1} more improvement${details.length > 2 ? 's' : ''})` : ''}.`
      : `AI Studio workspace update v${nextVersion} packaged on ${dateStr}.`;

  const manifest = buildUpdateManifest({
    version: nextVersion,
    date: dateStr,
    title: `SmartCampus Update v${nextVersion}`,
    featureKey: `smartcampus_v${nextVersion.replace(/\./g, '_')}`,
    summary,
    details,
    releasedAt: nowMs,
    sourceHash,
    hasStagedAppBundle,
  });

  return {
    hasNewChanges: !alreadyPackaged,
    alreadyPackaged,
    sourceHash,
    changedFiles: pickedFiles,
    manifest: {
      ...manifest,
      changedFiles: pickedFiles,
    },
  };
}

