#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildElectronBuilderArgs,
  buildRetryPlans,
  DEFAULT_ELECTRON_MIRROR,
  detectTargetPlatform,
  findSetupArtifacts,
  resolveInstalledElectronInfo,
} from './build-desktop-core.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function runNodeScript(scriptPath, args, envOverrides = {}) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: false,
    env: {
      ...process.env,
      CSC_IDENTITY_AUTO_DISCOVERY: 'false',
      ELECTRON_BUILDER_ALLOW_UNRESOLVED_DEPENDENCIES: 'true',
      ...envOverrides,
    },
  });
}

function runNpm(args, envOverrides = {}) {
  const npmExec = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return spawnSync(npmExec, args, {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      ...envOverrides,
    },
  });
}

function ensureViteBuild(skipBuildFlag) {
  const distIndex = path.join(ROOT_DIR, 'dist', 'index.html');
  if (skipBuildFlag && fs.existsSync(distIndex)) {
    return;
  }
  console.log('[build-desktop] Building Vite production bundle...');
  const res = runNpm(['run', 'build']);
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

function ensureElectronAndBuilder(targetPlatform) {
  const electronPkg = path.join(ROOT_DIR, 'node_modules', 'electron', 'package.json');
  const builderCli = path.join(ROOT_DIR, 'node_modules', 'electron-builder', 'cli.js');

  if (!fs.existsSync(electronPkg) || !fs.existsSync(builderCli)) {
    console.log('[build-desktop] Installing Electron and electron-builder (--no-save)...');
    let res = runNpm(['install', '--no-save', '--legacy-peer-deps', 'electron', 'electron-builder']);
    if (res.status !== 0) {
      console.log('[build-desktop] Retrying Electron install using fast mirror...');
      res = runNpm(['install', '--no-save', '--legacy-peer-deps', 'electron', 'electron-builder'], {
        ELECTRON_MIRROR: DEFAULT_ELECTRON_MIRROR,
        npm_config_electron_mirror: DEFAULT_ELECTRON_MIRROR,
      });
    }
    if (res.status !== 0) {
      console.error('[build-desktop] Unable to install electron / electron-builder.');
      process.exit(res.status || 1);
    }
  }

  let info = resolveInstalledElectronInfo(ROOT_DIR, targetPlatform);
  const electronInstallScript = path.join(ROOT_DIR, 'node_modules', 'electron', 'install.js');

  if (info.hostMatchesTarget && !info.binaryExists && fs.existsSync(electronInstallScript)) {
    console.log('[build-desktop] Electron binary missing in node_modules/electron/dist; completing download...');
    let dl = runNodeScript(electronInstallScript, []);
    if (dl.status !== 0) {
      console.log('[build-desktop] Retrying Electron binary download via mirror...');
      dl = runNodeScript(electronInstallScript, [], {
        ELECTRON_MIRROR: DEFAULT_ELECTRON_MIRROR,
        npm_config_electron_mirror: DEFAULT_ELECTRON_MIRROR,
      });
    }
    info = resolveInstalledElectronInfo(ROOT_DIR, targetPlatform);
  }

  return { info, builderCli };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: node scripts/build-desktop.mjs [--win|--mac|--linux] [--skip-build]');
    process.exit(0);
  }

  const targetPlatform = detectTargetPlatform(argv);
  const skipBuild = argv.includes('--skip-build');
  const configPath = path.join(ROOT_DIR, 'electron-builder.yml');
  const releaseDir = path.join(ROOT_DIR, 'release');

  ensureViteBuild(skipBuild);
  const { info, builderCli } = ensureElectronAndBuilder(targetPlatform);

  if (info.binaryExists) {
    console.log(
      `[build-desktop] Reusing local Electron v${info.version} from "${info.distDir}" (skips 120MB re-download).`
    );
  } else {
    console.log(
      `[build-desktop] Local Electron v${info.version || 'latest'} runtime not cached for ${targetPlatform}; electron-builder will fetch it.`
    );
  }

  const plans = buildRetryPlans(targetPlatform);

  for (let i = 0; i < plans.length; i += 1) {
    const plan = plans[i];
    if (plan.dirOnly && !info.binaryExists) {
      continue;
    }

    console.log(`\n[build-desktop] Attempt ${i + 1}/${plans.length}: ${plan.label}`);
    const args = buildElectronBuilderArgs({
      targetPlatform,
      configPath,
      electronInfo: info,
      dirOnly: plan.dirOnly,
    });

    const result = runNodeScript(builderCli, args, plan.envOverrides);
    if (result.status === 0) {
      const artifacts = findSetupArtifacts(releaseDir);
      console.log('\n============================================================');
      if (!plan.dirOnly && artifacts.installers.length > 0) {
        console.log('  [SUCCESS] Desktop Setup Installer created!');
        for (const item of artifacts.installers) {
          console.log(`  Installer: ${item}`);
        }
      } else if (artifacts.portableExe) {
        console.log('  [SUCCESS] Standalone Desktop App ready (Portable Mode)!');
        console.log(`  Run directly: ${artifacts.portableExe}`);
        console.log('  Tip: Right-click "SmartCampus.exe" -> Send to -> Desktop (create shortcut).');
      } else {
        console.log(`  [SUCCESS] Desktop build finished in "${releaseDir}".`);
      }
      console.log('============================================================');
      process.exit(0);
    }

    console.warn(`[build-desktop] Attempt ${i + 1} failed (exit code ${result.status ?? 'unknown'}).`);
  }

  console.error('\n[build-desktop] All desktop packaging attempts failed.');
  process.exit(1);
}

main();
