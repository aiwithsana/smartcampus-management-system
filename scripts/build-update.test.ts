import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectWorkspaceSourceChanges,
  mapChangedFileToNote,
} from './build-update-core.mjs';

test('mapChangedFileToNote converts workspace file paths into clear changelog notes', () => {
  assert.match(String(mapChangedFileToNote('src/components/Footer.tsx')), /Footer/i);
  assert.match(String(mapChangedFileToNote('src/components/UpdateCenterModal.tsx')), /Update Center/i);
  assert.match(String(mapChangedFileToNote('src/custom/CustomFeature.tsx')), /Updated CustomFeature module/i);
});

test('detectWorkspaceSourceChanges detects modified files, bumps version, and skips duplicate hash when unchanged', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcampus-upd-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src', 'components'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'smartcampus', version: '1.0.3' }));
    fs.writeFileSync(path.join(tmpDir, 'src', 'components', 'Footer.tsx'), 'export const Footer = () => null;\n');

    const firstScan = detectWorkspaceSourceChanges(tmpDir, {
      previousUpdates: [{ version: '1.0.3', releasedAt: 1000 }],
      nowMs: 5000,
    });

    assert.equal(firstScan.hasNewChanges, true);
    assert.equal(firstScan.alreadyPackaged, false);
    assert.equal(firstScan.manifest.version, '1.0.4');
    assert.ok(firstScan.changedFiles.includes('src/components/Footer.tsx'));
    assert.ok(firstScan.manifest.details.some((d: string) => /Footer/i.test(d)));

    const secondScan = detectWorkspaceSourceChanges(tmpDir, {
      previousUpdates: [{ version: '1.0.4', releasedAt: 5000, sourceHash: firstScan.sourceHash }],
      approvedSourceHashes: [firstScan.sourceHash],
      nowMs: 9000,
    });

    assert.equal(secondScan.hasNewChanges, false);
    assert.equal(secondScan.alreadyPackaged, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
