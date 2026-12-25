#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  buildUpdateManifest,
  bumpPatchVersion,
  computeProjectSourceHash,
  getSharedUpdateDirectories,
  parseUpdateCliArgs,
  PENDING_UPDATE_FILENAME,
  PORTABLE_UPDATE_FILENAME,
  resolveUpdateOutputTargets,
  stageDistBundleToDirs,
  writeManifestToTargets,
} from './build-update-core.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function buildUpdatedAppBundle() {
  const distIndex = path.join(ROOT_DIR, 'dist', 'index.html');
  const vitePkg = path.join(ROOT_DIR, 'node_modules', 'vite', 'package.json');
  const npmExec = process.platform === 'win32' ? 'npm.cmd' : 'npm';

  if (!fs.existsSync(vitePkg)) {
    console.log('\n[build-update] Installing missing project packages so the new app code can compile...');
    const inst = spawnSync(npmExec, ['install', '--legacy-peer-deps'], {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'inherit', 'inherit'],
      shell: process.platform === 'win32',
    });
    if (inst.status !== 0) {
      console.warn('[build-update] Warning: npm install failed; checking if pre-built dist/ already exists.');
      return fs.existsSync(distIndex);
    }
  }

  console.log('\n[build-update] Building NEW software code (dist/)...');
  const viteCli = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const vaultScript = path.join(ROOT_DIR, 'scripts', 'build-electron-vault.mjs');

  if (fs.existsSync(viteCli)) {
    const viteRes = spawnSync(process.execPath, [viteCli, 'build'], {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'inherit', 'inherit'],
      shell: false,
    });
    if (viteRes.status !== 0) {
      console.warn('[build-update] Warning: Vite build exited with errors. Checking if previous dist/ exists.');
      return fs.existsSync(distIndex);
    }
    if (fs.existsSync(vaultScript)) {
      const vaultRes = spawnSync(process.execPath, [vaultScript], {
        cwd: ROOT_DIR,
        stdio: ['ignore', 'inherit', 'inherit'],
        shell: false,
      });
      if (vaultRes.status !== 0) {
        console.warn('[build-update] Warning: Vault runtime build had a non-zero exit code; continuing with dist/.');
      }
    }
    return fs.existsSync(distIndex);
  }

  const res = spawnSync(npmExec, ['run', 'build'], {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'inherit', 'inherit'],
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    console.warn('[build-update] Warning: Build exited with errors. Checking if previous dist/ exists.');
    return fs.existsSync(distIndex);
  }
  return fs.existsSync(distIndex);
}

async function promptForDetails(defaults) {
  if (!input.isTTY) {
    return defaults;
  }
  const rl = readline.createInterface({ input, output });
  try {
    console.log('\nPress ENTER to accept the smart default shown in brackets.\n');
    const version = (await rl.question(`Update Version [${defaults.version}]: `)).trim() || defaults.version;
    const title = (await rl.question(`Update Title [${defaults.title}]: `)).trim() || defaults.title;
    const summary = (await rl.question(`Short Summary [${defaults.summary}]: `)).trim() || defaults.summary;
    const rawDetails = (
      await rl.question('Changes (separate multiple items with | or press ENTER for default): ')
    ).trim();
    const details = rawDetails
      ? rawDetails.split('|').map((s) => s.trim()).filter(Boolean)
      : defaults.details;
    return {
      ...defaults,
      version,
      title,
      summary,
      details,
    };
  } finally {
    rl.close();
    if (typeof input.pause === 'function') input.pause();
  }
}

async function main() {
  const args = parseUpdateCliArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'Usage: node scripts/build-update.mjs [--version 1.0.1] [--title "..."] [--summary "..."] [--details "item 1|item 2"] [--feature-key key] [--yes] [--no-build] [--out-dir path]'
    );
    process.exit(0);
  }

  console.log('============================================================');
  console.log('  SmartCampus - Real Software Update & Notification Builder');
  console.log('============================================================');

  const pkgVersion = readPackageVersion();
  const suggestedVersion = args.version || bumpPatchVersion(pkgVersion);
  const today = args.date || new Date().toISOString().slice(0, 10);
  const sourceHash = computeProjectSourceHash(ROOT_DIR);

  const defaults = {
    version: suggestedVersion,
    date: today,
    title: args.title || `SmartCampus Update v${suggestedVersion}`,
    featureKey: args.featureKey || `release_${suggestedVersion.replace(/[^a-z0-9]+/gi, '_')}`,
    summary:
      args.summary ||
      `New software features & improvements packaged on ${today}. Approve with Programmer Password to apply on this laptop and notify all online devices.`,
    details:
      Array.isArray(args.details) && args.details.length > 0
        ? args.details
        : [
            `Packaged from source build ${sourceHash.slice(0, 10).toUpperCase()}`,
            'Includes compiled software bundle ready for instant laptop activation',
            'Requires Programmer Password approval on owner laptop',
            'Broadcasts online to all connected devices after approval',
          ],
    sourceHash,
  };

  const finalInput = args.yes ? defaults : await promptForDetails(defaults);

  let hasStagedAppBundle = false;
  let stagedDirs = [];
  let stageErrors = [];

  const allSharedDirs = getSharedUpdateDirectories();
  const fastLocalDirs =
    process.platform === 'win32'
      ? allSharedDirs.filter(
          (d) =>
            !/(?:^|[\\/])OneDrive/i.test(d) &&
            !/[\\/]Documents[\\/]/i.test(d)
        )
      : allSharedDirs;
  const effectiveSharedDirs = fastLocalDirs.length > 0 ? fastLocalDirs : allSharedDirs;

  if (!args.noBuild) {
    const distReady = buildUpdatedAppBundle();
    if (distReady) {
      console.log('\n[build-update] Copying new software bundle to app folders...');
      const distSrc = path.join(ROOT_DIR, 'dist');
      const stageBases = args.outDir
        ? [path.resolve(args.outDir)]
        : [path.join(ROOT_DIR, 'exports'), ...effectiveSharedDirs];
      const tempId = `UPD-${Date.now().toString(36).toUpperCase()}-${sourceHash.slice(0, 6).toUpperCase()}`;
      const stageRes = stageDistBundleToDirs(
        distSrc,
        stageBases,
        {
          id: tempId,
          version: finalInput.version,
          sourceHash,
        },
        (msg) => console.log(`[build-update] ${msg}`)
      );
      stagedDirs = stageRes.staged;
      stageErrors = stageRes.errors;
      hasStagedAppBundle = stagedDirs.length > 0;
    }
  }

  const manifest = buildUpdateManifest({
    ...finalInput,
    sourceHash,
    hasStagedAppBundle,
  });

  const targets = args.outDir
    ? [
        path.join(path.resolve(args.outDir), PORTABLE_UPDATE_FILENAME),
        path.join(path.resolve(args.outDir), PENDING_UPDATE_FILENAME),
      ]
    : [
        path.join(ROOT_DIR, 'updates', PORTABLE_UPDATE_FILENAME),
        path.join(ROOT_DIR, 'exports', PENDING_UPDATE_FILENAME),
        ...effectiveSharedDirs.map((d) => path.join(d, PENDING_UPDATE_FILENAME)),
      ];

  console.log('[build-update] Writing update notification files...');
  const { written, errors } = writeManifestToTargets(manifest, Array.from(new Set(targets)));

  if (written.length === 0) {
    console.error('\n[ERROR] Could not write update notification file to any destination.');
    for (const e of errors) console.error(`  - ${e.path}: ${e.error}`);
    process.exit(1);
  }

  console.log('\n[SUCCESS] Software Update Package Generated!');
  console.log(`  ID:          ${manifest.id}`);
  console.log(`  Version:     v${manifest.version}`);
  console.log(`  Title:       ${manifest.title}`);
  console.log(`  Code Bundle: ${hasStagedAppBundle ? 'STAGED & READY TO APPLY' : 'Notification Only (--no-build or build skipped)'}`);
  console.log(`  Hash:        ${sourceHash.slice(0, 12).toUpperCase()}`);

  console.log('\nNotification saved to:');
  for (const file of written) {
    console.log(`  ✓ ${file}`);
  }
  if (stagedDirs.length > 0) {
    console.log('\nNew software code staged to:');
    for (const dir of stagedDirs) {
      console.log(`  ✓ ${dir}`);
    }
  }
  const allOptionalErrors = [...errors, ...stageErrors];
  if (allOptionalErrors.length > 0) {
    console.log('\nSkipped (optional):');
    for (const e of allOptionalErrors) console.log(`  - ${e.path}: ${e.error}`);
  }

  console.log('\nNext Steps:');
  console.log('  1. Open your installed SmartCampus app on your laptop.');
  console.log('  2. Open Programmer Console -> the new update appears automatically.');
  console.log('  3. Enter your Programmer Password and click "Approve & Broadcast Online".');
  console.log('     • Click "Restart App Now" to load the new software code immediately.');
  console.log('     • Online devices receive the notification automatically via Cloud Sync.');
  console.log('  4. NOTE: If your currently installed .exe was built from an OLDER ZIP');
  console.log('     (before auto-update support was added), run scripts\\Build-Windows-Setup.bat');
  console.log('     once to upgrade the installed .exe. After that, this script updates it directly.\n');
  process.exit(0);
}

main().catch((err) => {
  console.error('[build-update] Unexpected error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
