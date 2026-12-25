import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/';
export const DEFAULT_BUILDER_BINARIES_MIRROR =
  'https://npmmirror.com/mirrors/electron-builder-binaries/';

/**
 * Resolve target platform from CLI flags or host OS.
 * @param {string[]} argv
 * @param {NodeJS.Platform} hostPlatform
 * @returns {'win' | 'mac' | 'linux'}
 */
export function detectTargetPlatform(argv, hostPlatform = process.platform) {
  if (argv.includes('--win') || argv.includes('--windows')) return 'win';
  if (argv.includes('--mac') || argv.includes('--darwin')) return 'mac';
  if (argv.includes('--linux')) return 'linux';
  if (hostPlatform === 'win32') return 'win';
  if (hostPlatform === 'darwin') return 'mac';
  return 'linux';
}

/**
 * Expected binary relative path inside node_modules/electron/dist for a target platform.
 * @param {'win' | 'mac' | 'linux'} targetPlatform
 * @returns {string}
 */
export function getElectronBinaryRelativePath(targetPlatform) {
  if (targetPlatform === 'win') return 'electron.exe';
  if (targetPlatform === 'mac') return path.join('Electron.app', 'Contents', 'MacOS', 'Electron');
  return 'electron';
}

/**
 * Inspect locally installed node_modules/electron to reuse its already-downloaded dist binary
 * instead of letting electron-builder download a second 120MB archive from GitHub.
 * @param {string} rootDir
 * @param {'win' | 'mac' | 'linux'} targetPlatform
 * @param {NodeJS.Platform} hostPlatform
 */
export function resolveInstalledElectronInfo(
  rootDir,
  targetPlatform,
  hostPlatform = process.platform
) {
  const pkgPath = path.join(rootDir, 'node_modules', 'electron', 'package.json');
  const distDir = path.join(rootDir, 'node_modules', 'electron', 'dist');
  let version = null;

  if (fs.existsSync(pkgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (parsed && typeof parsed.version === 'string' && parsed.version.trim()) {
        version = parsed.version.trim();
      }
    } catch {
      version = null;
    }
  }

  const hostMatchesTarget =
    (targetPlatform === 'win' && hostPlatform === 'win32') ||
    (targetPlatform === 'mac' && hostPlatform === 'darwin') ||
    (targetPlatform === 'linux' && hostPlatform === 'linux');

  const expectedBinary = path.join(distDir, getElectronBinaryRelativePath(targetPlatform));
  const binaryExists = hostMatchesTarget && fs.existsSync(expectedBinary);

  return {
    installed: Boolean(version),
    version,
    distDir,
    expectedBinary,
    binaryExists,
    hostMatchesTarget,
  };
}

/**
 * Build exact CLI argument vector for node_modules/electron-builder/cli.js.
 * Executed directly via Node (shell: false) so spaces and "(2)" in folder paths are safe.
 * @param {{
 *   targetPlatform: 'win' | 'mac' | 'linux',
 *   configPath: string,
 *   electronInfo: { version: string | null, distDir: string, binaryExists: boolean },
 *   dirOnly?: boolean
 * }} opts
 * @returns {string[]}
 */
export function buildElectronBuilderArgs({
  targetPlatform,
  configPath,
  electronInfo,
  dirOnly = false,
}) {
  const args = [];
  if (targetPlatform === 'win') {
    args.push('--win', '--x64');
  } else if (targetPlatform === 'mac') {
    args.push('--mac');
  } else {
    args.push('--linux');
  }

  if (dirOnly) {
    args.push('--dir');
  }

  args.push('--config', configPath);

  if (electronInfo && electronInfo.binaryExists) {
    args.push(`-c.electronDist=${electronInfo.distDir}`);
  }
  if (electronInfo && electronInfo.version) {
    args.push(`-c.electronVersion=${electronInfo.version}`);
  }

  return args;
}

/**
 * Ordered retry plan:
 * 1) Standard installer reusing local electronDist (skips 120MB Electron ZIP download).
 * 2) Mirror fallback if NSIS / builder binaries download from GitHub times out.
 * 3) Offline --dir portable build on Windows (0 bytes downloaded) so user still gets SmartCampus.exe.
 * @param {'win' | 'mac' | 'linux'} targetPlatform
 */
export function buildRetryPlans(targetPlatform) {
  const plans = [
    {
      label: 'Standard installer (using local Electron runtime)',
      dirOnly: false,
      envOverrides: {},
    },
    {
      label: 'Installer retry via fast mirror (bypassing GitHub download timeout)',
      dirOnly: false,
      envOverrides: {
        ELECTRON_MIRROR: DEFAULT_ELECTRON_MIRROR,
        npm_config_electron_mirror: DEFAULT_ELECTRON_MIRROR,
        ELECTRON_BUILDER_BINARIES_MIRROR: DEFAULT_BUILDER_BINARIES_MIRROR,
        npm_config_electron_builder_binaries_mirror: DEFAULT_BUILDER_BINARIES_MIRROR,
      },
    },
  ];

  if (targetPlatform === 'win') {
    plans.push({
      label: 'Offline Portable App fallback (win-unpacked EXE, zero downloads required)',
      dirOnly: true,
      envOverrides: {},
    });
  }

  return plans;
}

/**
 * Inspect release/ directory to find generated installer or unpacked executable.
 * @param {string} releaseDir
 */
export function findSetupArtifacts(releaseDir) {
  if (!fs.existsSync(releaseDir)) {
    return { installers: [], portableExe: null };
  }
  const entries = fs.readdirSync(releaseDir, { withFileTypes: true });
  const installers = entries
    .filter(
      (e) =>
        e.isFile() &&
        (/\.(exe|dmg|AppImage|deb)$/i.test(e.name)) &&
        !e.name.startsWith('__')
    )
    .map((e) => path.join(releaseDir, e.name));

  const unpackedExe = path.join(releaseDir, 'win-unpacked', 'SmartCampus.exe');
  const portableExe = fs.existsSync(unpackedExe) ? unpackedExe : null;

  return { installers, portableExe };
}
