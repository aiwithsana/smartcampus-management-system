import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  buildUpdateManifest,
  bumpPatchVersion,
  getSharedUpdateDirectories,
  parseUpdateCliArgs,
  resolveConfinedFile,
  sanitizeUpdateKey,
  stageDistBundleToDirs,
  writeManifestToTargets,
} from '../../scripts/build-update-core.mjs';
import { mergeSoftwareUpdates, validateUpdateManifest } from './cloudUpdates';

describe('One-click update manifest builder & cloud merge helpers', () => {
  it('bumps patch versions cleanly', () => {
    assert.equal(bumpPatchVersion('1.0.0'), '1.0.1');
    assert.equal(bumpPatchVersion('2.4.9'), '2.4.10');
    assert.equal(bumpPatchVersion('bad'), '1.0.1');
  });

  it('sanitizes update keys and rejects unsafe directory traversal', () => {
    assert.equal(sanitizeUpdateKey('Fee Discount Ledger!'), 'fee_discount_ledger');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bfa-upd-test-'));
    try {
      const confined = resolveConfinedFile(tmpDir, '../evil/pending-update.json');
      assert.equal(confined.startsWith(tmpDir + path.sep), true);
      assert.equal(path.basename(confined), 'pending-update.json');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('parses CLI flags accurately', () => {
    const parsed = parseUpdateCliArgs([
      '--version', '1.2.0',
      '--title', 'New Fee Module',
      '--details', 'Added PDF slip|Fixed balance rounding',
      '--yes',
      '--with-build',
    ]);
    assert.equal(parsed.version, '1.2.0');
    assert.equal(parsed.title, 'New Fee Module');
    assert.deepEqual(parsed.details, ['Added PDF slip', 'Fixed balance rounding']);
    assert.equal(parsed.yes, true);
    assert.equal(parsed.withBuild, true);
  });

  it('builds a normalized manifest and writes it atomically to target paths', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bfa-upd-write-'));
    try {
      const manifest = buildUpdateManifest({
        version: '1.0.5',
        date: '2026-12-21',
        title: 'Exam Labels Batch Upgrade',
        summary: 'Improved bulk exam labels and roll number sheets.',
        details: ['Supports 100+ students per click', 'Added separate class filter'],
        sourceHash: 'abcdef1234567890',
        releasedAt: 1766320000000,
      });
      assert.equal(manifest.requiresProgrammerApproval, true);
      assert.equal(manifest.version, '1.0.5');
      assert.match(manifest.id, /^UPD-[A-Z0-9-]+$/);

      const target = path.join(tmpDir, 'nested', 'pending-update.json');
      const res = writeManifestToTargets(manifest, [target]);
      assert.equal(res.written.length, 1);
      assert.equal(res.errors.length, 0);
      const readBack = JSON.parse(fs.readFileSync(target, 'utf8'));
      assert.equal(readBack.title, 'Exam Labels Batch Upgrade');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates imported manifests strictly and rejects incomplete JSON', () => {
    const bad = validateUpdateManifest({ version: '1.0.1' });
    assert.equal(bad.ok, false);

    const good = validateUpdateManifest({
      id: 'UPD-TEST-1',
      version: '2.0.0',
      date: '2026-12-21',
      title: 'Online Update Broadcast',
      summary: 'Cloud broadcast to connected devices.',
      details: '- Added Firestore listener\n- Added offline fallback',
      sourceHash: 'deadbeef1234',
      releasedAt: 1766325000000,
    });
    assert.equal(good.ok, true);
    if (good.ok) {
      assert.equal(good.manifest.details.length, 2);
      assert.equal(good.manifest.sourceHash, 'deadbeef1234');
    }
  });

  it('merges local and cloud updates without duplicates and sorts newest first', () => {
    const local = [
      {
        id: 'UPD-1',
        version: '1.0.1',
        date: '2026-12-20',
        title: 'Local Release',
        featureKey: 'local_rel',
        summary: 'Local summary',
        details: ['one'],
        releasedAt: 1000,
      },
    ];
    const cloud = [
      {
        id: 'UPD-1',
        version: '1.0.1',
        date: '2026-12-20',
        title: 'Local Release',
        featureKey: 'local_rel',
        summary: 'Cloud enriched summary',
        details: ['one', 'two'],
        releasedAt: 1000,
        sourceHash: 'abcdef123456',
      },
      {
        id: 'UPD-2',
        version: '1.0.2',
        date: '2026-12-21',
        title: 'Cloud Release',
        featureKey: 'cloud_rel',
        summary: 'Remote broadcast',
        details: ['Broadcasted online'],
        releasedAt: 2000,
      },
    ];
    const merged = mergeSoftwareUpdates(local, cloud);
    assert.equal(merged.length, 2);
    assert.equal(merged[0].id, 'UPD-2');
    assert.equal(merged[1].details.length, 2);
    assert.equal(merged[1].sourceHash, 'abcdef123456');
  });

  it('resolves AppData and OneDrive shared update directories safely per platform', () => {
    const winDirs = getSharedUpdateDirectories({
      platform: 'win32',
      homeDir: '/Users/Owner',
      env: {
        LOCALAPPDATA: '/Users/Owner/AppData/Local',
        APPDATA: '/Users/Owner/AppData/Roaming',
        OneDrive: '/Users/Owner/OneDrive',
      },
    });
    assert.equal(winDirs.some((d) => d.includes('AppData/Local/BFA Academy')), true);
    assert.equal(winDirs.some((d) => d.includes('AppData/Roaming/BFA Academy')), true);
    assert.equal(winDirs.some((d) => d.includes('OneDrive/Documents/BFA Academy')), true);
    assert.equal(winDirs.some((d) => d.includes('Users/Owner/Documents/BFA Academy')), true);
    assert.equal(winDirs[0].includes('AppData/Local/BFA Academy'), true);

    const linuxDirs = getSharedUpdateDirectories({
      platform: 'linux',
      homeDir: '/home/owner',
      env: { XDG_CONFIG_HOME: '/home/owner/.cfg' },
    });
    assert.equal(linuxDirs.some((d) => d.endsWith('.cfg/bfa-academy')), true);
    assert.equal(linuxDirs.some((d) => d.endsWith('Documents/BFA Academy')), true);

    const macDirs = getSharedUpdateDirectories({
      platform: 'darwin',
      homeDir: '/Users/owner',
      env: {},
    });
    assert.equal(macDirs.some((d) => d.includes('Library/Application Support/BFA Academy')), true);
  });

  it('stages a built dist bundle into pending-dist with metadata and rejects missing index.html', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bfa-stage-test-'));
    try {
      const fakeDist = path.join(tmpRoot, 'dist');
      const targetBase = path.join(tmpRoot, 'target-app');
      fs.mkdirSync(path.join(fakeDist, 'assets'), { recursive: true });

      const missingRes = stageDistBundleToDirs(fakeDist, [targetBase], { id: 'UPD-MISS', version: '1.0.2' });
      assert.equal(missingRes.staged.length, 0);
      assert.equal(missingRes.errors.length, 1);

      fs.writeFileSync(path.join(fakeDist, 'index.html'), '<!doctype html><html><body>Updated</body></html>', 'utf8');
      fs.writeFileSync(path.join(fakeDist, 'assets', 'app.js'), 'console.log("ok");', 'utf8');

      const okRes = stageDistBundleToDirs(fakeDist, [targetBase], {
        id: 'UPD-STAGE-1',
        version: '1.0.3',
        sourceHash: 'abc123',
      });
      assert.equal(okRes.staged.length, 1);
      assert.equal(okRes.errors.length, 0);

      const stagedIndex = path.join(targetBase, 'pending-dist', 'index.html');
      const stagedAsset = path.join(targetBase, 'pending-dist', 'assets', 'app.js');
      const stagedMeta = JSON.parse(fs.readFileSync(path.join(targetBase, 'pending-dist', 'bfa-update-meta.json'), 'utf8'));
      assert.equal(fs.existsSync(stagedIndex), true);
      assert.equal(fs.existsSync(stagedAsset), true);
      assert.equal(stagedMeta.id, 'UPD-STAGE-1');
      assert.equal(stagedMeta.version, '1.0.3');
      assert.equal(stagedMeta.sourceHash, 'abc123');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('tracks hasStagedAppBundle on manifests and parses --no-build flag', () => {
    const cli = parseUpdateCliArgs(['--yes', '--no-build']);
    assert.equal(cli.yes, true);
    assert.equal(cli.noBuild, true);

    const stagedManifest = buildUpdateManifest({
      version: '1.0.4',
      title: 'Hot-swap Release',
      hasStagedAppBundle: true,
    });
    assert.equal(stagedManifest.hasStagedAppBundle, true);

    const notifyOnlyManifest = buildUpdateManifest({
      version: '1.0.4',
      title: 'Notification Only',
    });
    assert.equal(notifyOnlyManifest.hasStagedAppBundle, false);
  });
});

