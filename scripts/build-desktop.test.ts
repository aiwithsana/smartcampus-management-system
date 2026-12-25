import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildElectronBuilderArgs,
  buildRetryPlans,
  DEFAULT_BUILDER_BINARIES_MIRROR,
  DEFAULT_ELECTRON_MIRROR,
  detectTargetPlatform,
  findSetupArtifacts,
  getElectronBinaryRelativePath,
  resolveInstalledElectronInfo,
} from './build-desktop-core.mjs';

test('detectTargetPlatform prioritizes explicit CLI flags over host OS', () => {
  assert.equal(detectTargetPlatform(['--win'], 'linux'), 'win');
  assert.equal(detectTargetPlatform(['--mac'], 'win32'), 'mac');
  assert.equal(detectTargetPlatform(['--linux'], 'win32'), 'linux');
  assert.equal(detectTargetPlatform([], 'win32'), 'win');
  assert.equal(detectTargetPlatform([], 'darwin'), 'mac');
  assert.equal(detectTargetPlatform([], 'linux'), 'linux');
});

test('getElectronBinaryRelativePath returns platform binary name', () => {
  assert.equal(getElectronBinaryRelativePath('win'), 'electron.exe');
  assert.equal(getElectronBinaryRelativePath('linux'), 'electron');
  assert.ok(getElectronBinaryRelativePath('mac').endsWith('Electron'));
});

test('resolveInstalledElectronInfo detects local electron dist and version in paths with spaces and parentheses', () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'bfa-desktop (2)-'));
  try {
    const electronRoot = path.join(tmpBase, 'node_modules', 'electron');
    const distDir = path.join(electronRoot, 'dist');
    fs.mkdirSync(distDir, { recursive: true });
    fs.writeFileSync(path.join(electronRoot, 'package.json'), JSON.stringify({ version: '45.7.0' }));
    fs.writeFileSync(path.join(distDir, 'electron.exe'), 'MZ-stub');

    const winOnWin = resolveInstalledElectronInfo(tmpBase, 'win', 'win32');
    assert.equal(winOnWin.installed, true);
    assert.equal(winOnWin.version, '45.7.0');
    assert.equal(winOnWin.binaryExists, true);
    assert.equal(winOnWin.distDir, distDir);

    // Cross-compiling from Linux should NOT claim Windows binary exists locally unless host matches
    const winOnLinux = resolveInstalledElectronInfo(tmpBase, 'win', 'linux');
    assert.equal(winOnLinux.version, '45.7.0');
    assert.equal(winOnLinux.binaryExists, false);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('buildElectronBuilderArgs attaches local electronDist and exact version when binary exists', () => {
  const args = buildElectronBuilderArgs({
    targetPlatform: 'win',
    configPath: 'C:\\Users\\M.SANAULLAH\\Downloads\\bfa-academy-management-system (2)\\electron-builder.yml',
    electronInfo: {
      version: '45.7.0',
      distDir: 'C:\\Users\\M.SANAULLAH\\Downloads\\bfa-academy-management-system (2)\\node_modules\\electron\\dist',
      binaryExists: true,
    },
    dirOnly: false,
  });

  assert.deepEqual(args, [
    '--win',
    '--x64',
    '--config',
    'C:\\Users\\M.SANAULLAH\\Downloads\\bfa-academy-management-system (2)\\electron-builder.yml',
    '-c.electronDist=C:\\Users\\M.SANAULLAH\\Downloads\\bfa-academy-management-system (2)\\node_modules\\electron\\dist',
    '-c.electronVersion=45.7.0',
  ]);
});

test('buildElectronBuilderArgs adds --dir for offline portable fallback', () => {
  const args = buildElectronBuilderArgs({
    targetPlatform: 'win',
    configPath: 'electron-builder.yml',
    electronInfo: {
      version: '45.7.0',
      distDir: '/tmp/dist',
      binaryExists: true,
    },
    dirOnly: true,
  });

  assert.ok(args.includes('--dir'));
  assert.ok(args.includes('-c.electronDist=/tmp/dist'));
  assert.ok(args.includes('-c.electronVersion=45.7.0'));
});

test('buildRetryPlans includes standard, mirror retry, and Windows portable fallback', () => {
  const winPlans = buildRetryPlans('win');
  assert.equal(winPlans.length, 3);
  assert.equal(winPlans[0].dirOnly, false);
  assert.equal(winPlans[1].envOverrides.ELECTRON_MIRROR, DEFAULT_ELECTRON_MIRROR);
  assert.equal(
    winPlans[1].envOverrides.ELECTRON_BUILDER_BINARIES_MIRROR,
    DEFAULT_BUILDER_BINARIES_MIRROR
  );
  assert.equal(winPlans[2].dirOnly, true);

  const linuxPlans = buildRetryPlans('linux');
  assert.equal(linuxPlans.length, 2);
});

test('findSetupArtifacts discovers installers and unpacked portable EXE', () => {
  const tmpRelease = fs.mkdtempSync(path.join(os.tmpdir(), 'bfa-release-'));
  try {
    fs.writeFileSync(path.join(tmpRelease, 'SmartCampus-Setup-1.0.0.exe'), 'exe');
    fs.writeFileSync(path.join(tmpRelease, '__temp.exe'), 'tmp');
    const unpackedDir = path.join(tmpRelease, 'win-unpacked');
    fs.mkdirSync(unpackedDir, { recursive: true });
    fs.writeFileSync(path.join(unpackedDir, 'SmartCampus.exe'), 'exe');

    const artifacts = findSetupArtifacts(tmpRelease);
    assert.equal(artifacts.installers.length, 1);
    assert.ok(artifacts.installers[0].endsWith('SmartCampus-Setup-1.0.0.exe'));
    assert.ok(artifacts.portableExe?.endsWith('SmartCampus.exe'));
  } finally {
    fs.rmSync(tmpRelease, { recursive: true, force: true });
  }
});
