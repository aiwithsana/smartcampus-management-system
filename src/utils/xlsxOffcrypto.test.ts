import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCfbfWorkbook,
  buildStandaloneDirectorVaultHtml,
  createAgileEncryptionSession,
  createPortalEncryptionBundle,
  decryptXlsxWithDirectorCredentials,
  EncryptedWorkbookError,
  encryptXlsxWithDirectorCredentials,
  encryptXlsxWithSession,
  isCfbfContainer,
  parseCfbfStreams,
} from './xlsxOffcrypto';

test('CFBF builder/parser handles MiniStream EncryptionInfo and large regular FAT streams', () => {
  const smallInfo = new Uint8Array(900).fill(0x41);
  const largePkg = new Uint8Array(64 * 1024 + 137);
  for (let i = 0; i < largePkg.length; i++) {
    largePkg[i] = (i * 131 + 17) & 0xff;
  }
  const cfbf = buildCfbfWorkbook(smallInfo, largePkg);
  assert.equal(isCfbfContainer(cfbf), true);
  assert.equal(cfbf[0], 0xd0);
  assert.equal(cfbf[1], 0xcf);
  assert.equal(cfbf[2], 0x11);
  assert.equal(cfbf[3], 0xe0);

  const streams = parseCfbfStreams(cfbf);
  assert.deepEqual(streams.get('EncryptionInfo'), smallInfo);
  assert.deepEqual(streams.get('EncryptedPackage'), largePkg);
});

test('MS-OFFCRYPTO Agile encryption binds strictly to Director Username + Password and detects tampering', async () => {
  const sampleZip = new Uint8Array(12345);
  sampleZip[0] = 0x50;
  sampleZip[1] = 0x4b;
  sampleZip[2] = 0x03;
  sampleZip[3] = 0x04;
  for (let i = 4; i < sampleZip.length; i++) sampleZip[i] = (i * 73) & 0xff;

  const encrypted = await encryptXlsxWithDirectorCredentials(sampleZip, 'DirectorAli', 'StrongVault!2026', 2000);
  assert.equal(isCfbfContainer(encrypted), true);
  // Plaintext PK header must NOT appear in plaintext at byte 0
  assert.notEqual(encrypted[0], 0x50);

  // Decrypt succeeds with case-insensitive Director Username + exact Director Password
  const decrypted = await decryptXlsxWithDirectorCredentials(encrypted, 'directorali', 'StrongVault!2026');
  assert.equal(decrypted.verifiedIntegrity, true);
  assert.deepEqual(decrypted.xlsxBytes, sampleZip);

  // Fails with wrong username even if password is right
  await assert.rejects(
    () => decryptXlsxWithDirectorCredentials(encrypted, 'wronguser', 'StrongVault!2026'),
    (err: unknown) => err instanceof EncryptedWorkbookError && err.code === 'INVALID_CREDENTIALS'
  );

  // Fails with wrong password
  await assert.rejects(
    () => decryptXlsxWithDirectorCredentials(encrypted, 'DirectorAli', 'WrongPass'),
    (err: unknown) => err instanceof EncryptedWorkbookError && err.code === 'INVALID_CREDENTIALS'
  );

  // Fails if missing credentials
  await assert.rejects(
    () => decryptXlsxWithDirectorCredentials(encrypted, '', ''),
    (err: unknown) => err instanceof EncryptedWorkbookError && err.code === 'PASSWORD_REQUIRED'
  );

  // Tampering a byte in the EncryptedPackage triggers HMAC failure
  const tampered = new Uint8Array(encrypted);
  tampered[Math.floor(tampered.length / 2)] ^= 0xff;
  await assert.rejects(
    () => decryptXlsxWithDirectorCredentials(tampered, 'DirectorAli', 'StrongVault!2026'),
    (err: unknown) => err instanceof EncryptedWorkbookError && err.code === 'CORRUPT_CONTAINER'
  );
});

test('Cached Agile session re-encrypts rapidly for background updates while keeping credentials required', async () => {
  const session = await createAgileEncryptionSession('dir_main', 'Master#9911', 2000);
  assert.ok(session.packageKeyHex.length === 64);
  assert.ok(!session.encryptionInfoXml.includes('Master#9911'));
  assert.ok(session.sheetProtectionAttr.includes('algorithmName="SHA-512"'));
  assert.ok(session.workbookProtectionAttr.includes('lockStructure="1"'));

  const payload = new TextEncoder().encode('PK\x03\x04dummy-workbook-content-updated-live');
  const enc = await encryptXlsxWithSession(payload, session);
  const dec = await decryptXlsxWithDirectorCredentials(enc, 'dir_main', 'Master#9911');
  assert.deepEqual(dec.xlsxBytes, payload);
});

test('Standalone Offline Director Vault HTML encrypts payload with AES-GCM and omits plaintext secrets', async () => {
  const bundle = await createPortalEncryptionBundle('director', 'TopSecret!88', 5000);
  const html = await buildStandaloneDirectorVaultHtml(
    {
      academyName: 'BFA Swat Academy',
      generatedAt: '2026-12-10 10:00:00',
      sheetCount: 2,
      sheets: [
        {
          name: 'Staff & User Passwords',
          rows: [
            ['Username', 'Role', 'Password'],
            ['teacher1', 'teacher', 'TeacherSecret#42'],
          ],
        },
        {
          name: 'Students',
          rows: [
            ['ID', 'Name'],
            ['STU-1', 'Ayesha Khan'],
          ],
        },
      ],
    },
    bundle
  );

  assert.ok(html.includes('Director Encrypted Offline Vault'));
  assert.ok(html.includes('BFA Swat Academy'));
  // Plaintext staff password and student name must NOT exist anywhere in HTML source!
  assert.equal(html.includes('TeacherSecret#42'), false);
  assert.equal(html.includes('Ayesha Khan'), false);
  assert.equal(html.includes('TopSecret!88'), false);
});
