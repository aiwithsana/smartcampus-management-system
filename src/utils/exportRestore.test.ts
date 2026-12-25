import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedDB } from './academyLogic';
import {
  buildExcelXmlBlob,
  buildParentVCard,
  buildXlsxBlob,
  buildXlsxUint8Array,
  parseCSV,
  parseUniversalBackup,
  sanitizeFilename,
  uint8ToBase64,
  unzipEntries,
} from './exportRestore';

test('buildXlsxBlob puts Students in Sheet 1, Admissions in Sheet 2, Summary after tables, and optional Full Backup JSON', async () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const bytes = buildXlsxUint8Array(db, true);
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const b64 = uint8ToBase64(bytes);
  assert.ok(b64.startsWith('UEsDB'));

  const blob = buildXlsxBlob(db, true);
  const buf = await blob.arrayBuffer();
  const entries = await unzipEntries(buf);

  assert.ok(entries['[Content_Types].xml']);
  assert.ok(entries['xl/workbook.xml']);
  assert.ok(entries['xl/worksheets/sheet1.xml']);

  const wbXml = await entries['xl/workbook.xml']();
  assert.ok(wbXml.includes('<sheet name="Students" sheetId="1"'));
  assert.ok(wbXml.includes('<sheet name="Admissions" sheetId="2"'));
  assert.ok(wbXml.includes('<sheet name="Attendance" sheetId="3"'));
  assert.ok(wbXml.includes('Biometric Profiles'));
  assert.ok(wbXml.includes('Biometric Logs'));
  assert.ok(wbXml.includes('Summary'));
  assert.ok(wbXml.includes('Full Backup JSON'));

  const s1 = await entries['xl/worksheets/sheet1.xml']();
  const s2 = await entries['xl/worksheets/sheet2.xml']();
  assert.ok(s1.includes('Ayesha Khan'));
  assert.ok(s2.includes('ADM-'));
});

test('buildExcelXmlBlob generates SpreadsheetML workbook containing all tables', async () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const xml = await buildExcelXmlBlob(db).text();

  assert.ok(xml.includes('<Workbook'));
  assert.ok(xml.includes('ss:Name="Students"'));
  assert.ok(xml.includes('ss:Name="Staff"'));
  assert.ok(xml.includes('ss:Name="Timetable"'));
  assert.ok(xml.includes('Ayesha Khan'));
});

test('parseCSV handles quoted fields, escaped quotes, and CRLF newlines', () => {
  const raw = 'id,name,notes\r\nSTU-1,"Khan, Ayesha","Paid ""full"" tuition"\r\nSTU-2,Bilal,OK';
  const rows = parseCSV(raw);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], ['STU-1', 'Khan, Ayesha', 'Paid "full" tuition']);
  assert.deepEqual(rows[2], ['STU-2', 'Bilal', 'OK']);
});

test('buildParentVCard generates valid VCF contact cards for parents', () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const vcf = buildParentVCard(db.students, 'Swat Science College');
  assert.ok(vcf.includes('BEGIN:VCARD'));
  assert.ok(vcf.includes('VERSION:3.0'));
  assert.ok(vcf.includes('TEL;TYPE=CELL:'));
  assert.ok(vcf.includes('ORG:Swat Science College'));
  assert.ok(vcf.includes('END:VCARD'));
});

test('parseUniversalBackup restores full JSON backups and auto-detects CSV tables', async () => {
  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const jsonText = JSON.stringify(db);
  const enc = new TextEncoder();

  const jsonRes = await parseUniversalBackup({
    name: 'backup.json',
    arrayBuffer: async () => enc.encode(jsonText).buffer,
  });
  assert.equal(jsonRes.kind, 'full');
  assert.ok(jsonRes.foundKeys.includes('students'));
  assert.equal(jsonRes.data.students?.length, db.students.length);

  const csvText = 'id,name,guardian,className,phone,status\nSTU-99,Test Student,Test Guardian,Class 5,0300-1112233,Active';
  const csvRes = await parseUniversalBackup({
    name: 'students.csv',
    arrayBuffer: async () => enc.encode(csvText).buffer,
  });
  assert.equal(csvRes.kind, 'partial');
  assert.deepEqual(csvRes.foundKeys, ['students']);
  assert.equal(csvRes.data.students?.[0]?.name, 'Test Student');

  assert.equal(sanitizeFilename('Receipt: #10 / Ayesha?'), 'Receipt- #10 - Ayesha-');
});

test('Director encrypted XLSX export includes decrypted Staff & User Passwords, Security Logs, and sheet protection', async () => {
  const { createAgileEncryptionSession, decryptXlsxWithDirectorCredentials, encryptXlsxWithSession, isCfbfContainer } =
    await import('./xlsxOffcrypto');
  const { deriveVaultKey, encryptForVault } = await import('./crypto');

  const db = createSeedDB(new Date('2026-11-16T10:00:00'), { directorRegistered: true });
  const vaultKey = deriveVaultKey('DirPass#99', db.securityConfig.vaultSalt);
  db.users[0] = {
    ...db.users[0],
    vaultCipher: encryptForVault('DirPass#99', vaultKey),
  };

  const session = await createAgileEncryptionSession(db.users[0].username, 'DirPass#99', 1500);
  const plainXlsx = buildXlsxUint8Array(db, true, {
    directorVaultKey: vaultKey,
    includeSecuritySheets: true,
    sheetProtectionAttr: session.sheetProtectionAttr,
    workbookProtectionAttr: session.workbookProtectionAttr,
  });

  const encBytes = await encryptXlsxWithSession(plainXlsx, session);
  assert.equal(isCfbfContainer(encBytes), true);

  const dec = await decryptXlsxWithDirectorCredentials(encBytes, db.users[0].username, 'DirPass#99');
  const entries = await unzipEntries(
    dec.xlsxBytes.buffer.slice(dec.xlsxBytes.byteOffset, dec.xlsxBytes.byteOffset + dec.xlsxBytes.byteLength) as ArrayBuffer
  );

  const wbXml = await entries['xl/workbook.xml']();
  assert.ok(wbXml.includes('<workbookProtection '));
  assert.ok(wbXml.includes('Staff &amp; User Passwords'));
  assert.ok(wbXml.includes('Role Connection Passwords'));
  assert.ok(wbXml.includes('Security &amp; Audit Logs'));

  const s1 = await entries['xl/worksheets/sheet1.xml']();
  assert.ok(s1.includes('<sheetProtection '));
  assert.ok(s1.includes('algorithmName="SHA-512"'));

  const allXmlTexts = await Promise.all(Object.values(entries).map((fn) => fn()));
  assert.ok(allXmlTexts.some((txt) => txt.includes('DirPass#99')));
});

