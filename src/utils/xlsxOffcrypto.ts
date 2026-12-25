/**
 * Pure TypeScript MS-OFFCRYPTO Agile Encryption (.xlsx inside OLE2/CFBF) +
 * OOXML Workbook/Worksheet Protection + Offline AES-256-GCM HTML Vault Portal.
 *
 * Works identically in Web Browsers (WebCrypto), Electron, and Node.js ($0 Lifetime Free).
 * Zero relative imports so Node --experimental-strip-types / tsx / Vite load cleanly.
 */

export interface AgileEncryptedPackageSession {
  version: 1;
  credentialMode: 'director_username_and_password';
  directorUsername: string;
  encryptionInfoXml: string;
  packageKeyHex: string;
  keyDataSaltHex: string;
  hmacKeyHex: string;
  sheetProtectionAttr: string;
  workbookProtectionAttr: string;
}

export interface DecryptedXlsxPayload {
  xlsxBytes: Uint8Array;
  verifiedIntegrity: boolean;
}

export class EncryptedWorkbookError extends Error {
  code: 'PASSWORD_REQUIRED' | 'INVALID_CREDENTIALS' | 'CORRUPT_CONTAINER';
  constructor(
    message: string,
    code: 'PASSWORD_REQUIRED' | 'INVALID_CREDENTIALS' | 'CORRUPT_CONTAINER' = 'PASSWORD_REQUIRED'
  ) {
    super(message);
    this.name = 'EncryptedWorkbookError';
    this.code = code;
  }
}

const CFBF_MAGIC = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const FREESECT = 0xffffffff;
const ENDOFCHAIN = 0xfffffffe;
const FATSECT = 0xfffffffd;
const NOSTREAM = 0xffffffff;
const SECTOR_SIZE = 512;
const MINI_SECTOR_SIZE = 64;
const MINI_CUTOFF = 4096;

// MS-OFFCRYPTO Section 2.3.4.11 Block Keys
const BLK_VERIFIER_INPUT = new Uint8Array([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]);
const BLK_VERIFIER_VALUE = new Uint8Array([0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e]);
const BLK_KEY_VALUE = new Uint8Array([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]);
const BLK_HMAC_KEY = new Uint8Array([0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6]);
const BLK_HMAC_VALUE = new Uint8Array([0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33]);

function getSubtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) {
    throw new Error('WebCrypto SubtleCrypto API is unavailable in this environment.');
  }
  return s;
}

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  throw new Error('Cryptographically secure random generator unavailable.');
}

export function canonicalDirectorSecret(directorUsername: string, directorPassword: string): string {
  const uname = String(directorUsername || '').trim().toLowerCase();
  return `${uname}:${String(directorPassword || '')}`;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    return new Uint8Array(0);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  }
  return btoa(parts.join(''));
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function le32(n: number): Uint8Array {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, n >>> 0, true);
  return buf;
}

function le64(n: number): Uint8Array {
  const buf = new Uint8Array(8);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, n >>> 0, true);
  dv.setUint32(4, Math.floor(n / 0x100000000) >>> 0, true);
  return buf;
}

function encodeUtf16Le(str: string): Uint8Array {
  const out = new Uint8Array(str.length * 2);
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[i * 2] = code & 0xff;
    out[i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

function toArrayBuffer(u8: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  return copy.buffer;
}

async function digestSha(alg: 'SHA-256' | 'SHA-512', data: Uint8Array): Promise<Uint8Array> {
  const buf = await getSubtle().digest(alg, toArrayBuffer(data));
  return new Uint8Array(buf);
}

/**
 * Raw AES-256-CBC encryption without leaving PKCS#7 extra padding block when
 * input is already a multiple of 16 bytes (per MS-OFFCRYPTO spec, inputs are zero-padded to 16 bytes).
 */
async function aesCbcEncryptZeroPadded(
  keyBytes: Uint8Array,
  ivBytes: Uint8Array,
  plainBytes: Uint8Array
): Promise<Uint8Array> {
  const paddedLen = Math.ceil(Math.max(1, plainBytes.length) / 16) * 16;
  const padded = new Uint8Array(paddedLen);
  padded.set(plainBytes);

  const key = await getSubtle().importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'AES-CBC' },
    false,
    ['encrypt']
  );
  // SubtleCrypto AES-CBC appends one 16-byte PKCS#7 padding block; slicing to paddedLen gives exact zero-padded CBC output.
  const full = new Uint8Array(
    await getSubtle().encrypt(
      { name: 'AES-CBC', iv: toArrayBuffer(ivBytes.subarray(0, 16)) },
      key,
      toArrayBuffer(padded)
    )
  );
  return full.subarray(0, paddedLen);
}

/**
 * Raw AES-256-CBC decryption handling both zero-padded (no PKCS#7 trailing block) and PKCS#7 padded streams.
 */
async function aesCbcDecryptRaw(
  keyBytes: Uint8Array,
  ivBytes: Uint8Array,
  cipherBytes: Uint8Array
): Promise<Uint8Array> {
  if (cipherBytes.length === 0 || cipherBytes.length % 16 !== 0) {
    throw new EncryptedWorkbookError('Invalid encrypted block length.', 'CORRUPT_CONTAINER');
  }
  const key = await getSubtle().importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'AES-CBC' },
    false,
    ['encrypt', 'decrypt']
  );
  // Forge a valid PKCS#7 final padding block using the last ciphertext block as IV so SubtleCrypto accepts non-padded CBC!
  const lastBlock = cipherBytes.subarray(cipherBytes.length - 16);
  const fakePadPlain = new Uint8Array(16).fill(16);
  const encFull = new Uint8Array(
    await getSubtle().encrypt({ name: 'AES-CBC', iv: toArrayBuffer(lastBlock) }, key, toArrayBuffer(fakePadPlain))
  );
  // First 16 bytes of encFull is E_K(fakePadPlain XOR lastBlock), which decrypts back to [16,16,...16] PKCS#7 block!
  const withTrailer = concatBytes(cipherBytes, encFull.subarray(0, 16));
  const decrypted = new Uint8Array(
    await getSubtle().decrypt(
      { name: 'AES-CBC', iv: toArrayBuffer(ivBytes.subarray(0, 16)) },
      key,
      toArrayBuffer(withTrailer)
    )
  );
  return decrypted.subarray(0, cipherBytes.length);
}

async function hmacSha(alg: 'SHA-256' | 'SHA-512', keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await getSubtle().importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'HMAC', hash: alg },
    false,
    ['sign']
  );
  return new Uint8Array(await getSubtle().sign('HMAC', key, toArrayBuffer(data)));
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * MS-OFFCRYPTO Section 2.3.4.11 password key derivation (SHA-512, 100k spins default).
 */
async function deriveAgileIntermediateHash(
  secret: string,
  salt: Uint8Array,
  spinCount: number,
  hashAlg: 'SHA-256' | 'SHA-512' = 'SHA-512'
): Promise<Uint8Array> {
  const pwBytes = encodeUtf16Le(secret);
  let h = await digestSha(hashAlg, concatBytes(salt, pwBytes));
  const iterInput = new Uint8Array(4 + h.length);
  const dv = new DataView(iterInput.buffer);
  for (let i = 0; i < spinCount; i++) {
    dv.setUint32(0, i, true);
    iterInput.set(h, 4);
    h = await digestSha(hashAlg, iterInput);
  }
  return h;
}

async function deriveAgileBlockKey(
  intermediateHash: Uint8Array,
  blockKey: Uint8Array,
  keyByteLen = 32,
  hashAlg: 'SHA-256' | 'SHA-512' = 'SHA-512'
): Promise<Uint8Array> {
  const full = await digestSha(hashAlg, concatBytes(intermediateHash, blockKey));
  if (full.length >= keyByteLen) return full.subarray(0, keyByteLen);
  const out = new Uint8Array(keyByteLen).fill(0x36);
  out.set(full.subarray(0, Math.min(full.length, keyByteLen)));
  return out;
}

async function deriveAgileSegmentIv(
  keyDataSalt: Uint8Array,
  blockIndexOrKey: number | Uint8Array,
  blockSize = 16,
  hashAlg: 'SHA-256' | 'SHA-512' = 'SHA-512'
): Promise<Uint8Array> {
  const suffix = typeof blockIndexOrKey === 'number' ? le32(blockIndexOrKey) : blockIndexOrKey;
  const full = await digestSha(hashAlg, concatBytes(keyDataSalt, suffix));
  return full.subarray(0, blockSize);
}

/**
 * Generates MS-OOXML Agile SHA-512 hash attribute string for <sheetProtection> & <workbookProtection>.
 * Keeps worksheets locked against edits/deletions inside Excel without Director credentials.
 */
export async function buildOoxmlProtectionAttributes(
  directorUsername: string,
  directorPassword: string,
  spinCount = 20000
): Promise<{ sheetProtectionAttr: string; workbookProtectionAttr: string }> {
  const secret = canonicalDirectorSecret(directorUsername, directorPassword);
  const salt = randomBytes(16);
  const hashBytes = await deriveAgileIntermediateHash(secret, salt, spinCount, 'SHA-512');
  const saltB64 = bytesToBase64(salt);
  const hashB64 = bytesToBase64(hashBytes);
  return {
    sheetProtectionAttr: `algorithmName="SHA-512" hashValue="${hashB64}" saltValue="${saltB64}" spinCount="${spinCount}" sheet="1" objects="1" scenarios="1" formatCells="1" formatColumns="1" formatRows="1" insertColumns="1" insertRows="1" insertHyperlinks="1" deleteColumns="1" deleteRows="1"`,
    workbookProtectionAttr: `workbookAlgorithmName="SHA-512" workbookHashValue="${hashB64}" workbookSaltValue="${saltB64}" workbookSpinCount="${spinCount}" lockStructure="1" lockWindows="1"`,
  };
}

/**
 * Checks whether bytes start with the OLE2 CFBF magic signature (D0 CF 11 E0 A1 B1 1A E1).
 */
export function isCfbfContainer(bytes: Uint8Array): boolean {
  if (bytes.length < 512) return false;
  for (let i = 0; i < CFBF_MAGIC.length; i++) {
    if (bytes[i] !== CFBF_MAGIC[i]) return false;
  }
  return true;
}

function writeDirEntry(
  buf: Uint8Array,
  offset: number,
  opts: {
    name: string;
    type: 0 | 1 | 2 | 5;
    color: 0 | 1;
    leftSibling?: number;
    rightSibling?: number;
    child?: number;
    startSector: number;
    size: number;
  }
) {
  const view = new DataView(buf.buffer, buf.byteOffset + offset, 128);
  const nameChars = Math.min(31, opts.name.length);
  for (let i = 0; i < nameChars; i++) {
    view.setUint16(i * 2, opts.name.charCodeAt(i), true);
  }
  view.setUint16(nameChars * 2, 0, true);
  view.setUint16(64, opts.type === 0 ? 0 : (nameChars + 1) * 2, true);
  buf[offset + 66] = opts.type;
  buf[offset + 67] = opts.color;
  view.setUint32(68, opts.leftSibling ?? NOSTREAM, true);
  view.setUint32(72, opts.rightSibling ?? NOSTREAM, true);
  view.setUint32(76, opts.child ?? NOSTREAM, true);
  view.setUint32(116, opts.startSector >>> 0, true);
  view.setUint32(120, opts.size >>> 0, true);
  view.setUint32(124, 0, true);
}

/**
 * Packages EncryptionInfo + EncryptedPackage streams into a compliant MS-CFB (OLE2) file.
 * Supports arbitrary file sizes including DIFAT sectors when > 109 FAT sectors (~6.8 MB).
 */
export function buildCfbfWorkbook(
  encryptionInfoBytes: Uint8Array,
  encryptedPackageBytes: Uint8Array
): Uint8Array {
  const infoInMini = encryptionInfoBytes.length < MINI_CUTOFF;
  const pkgInMini = encryptedPackageBytes.length < MINI_CUTOFF;

  const infoMiniSectors = infoInMini ? Math.max(1, Math.ceil(encryptionInfoBytes.length / MINI_SECTOR_SIZE)) : 0;
  const pkgMiniSectors = pkgInMini ? Math.max(1, Math.ceil(encryptedPackageBytes.length / MINI_SECTOR_SIZE)) : 0;
  const totalMiniSectors = infoMiniSectors + pkgMiniSectors;
  const miniStreamTotalBytes = totalMiniSectors * MINI_SECTOR_SIZE;
  const miniStreamRegularSectors =
    totalMiniSectors > 0 ? Math.max(1, Math.ceil(miniStreamTotalBytes / SECTOR_SIZE)) : 0;
  const miniFatSectors =
    totalMiniSectors > 0 ? Math.max(1, Math.ceil((totalMiniSectors * 4) / SECTOR_SIZE)) : 0;

  const infoRegularSectors = infoInMini ? 0 : Math.max(1, Math.ceil(encryptionInfoBytes.length / SECTOR_SIZE));
  const pkgRegularSectors = pkgInMini ? 0 : Math.max(1, Math.ceil(encryptedPackageBytes.length / SECTOR_SIZE));
  const dirSectors = 1;

  // Iterate until FAT + DIFAT sector count stabilizes
  let fatSectors = 1;
  let difatSectors = 0;
  for (let pass = 0; pass < 6; pass++) {
    const nonFatCount =
      dirSectors + miniFatSectors + miniStreamRegularSectors + infoRegularSectors + pkgRegularSectors + difatSectors;
    const totalNeeded = nonFatCount + fatSectors;
    const nextFat = Math.max(1, Math.ceil((totalNeeded * 4) / SECTOR_SIZE));
    const nextDifat = nextFat > 109 ? Math.ceil((nextFat - 109) / 127) : 0;
    if (nextFat === fatSectors && nextDifat === difatSectors) break;
    fatSectors = nextFat;
    difatSectors = nextDifat;
  }

  let cursor = 0;
  const fatStart = cursor;
  cursor += fatSectors;
  const difatStart = difatSectors > 0 ? cursor : ENDOFCHAIN;
  cursor += difatSectors;
  const dirStart = cursor;
  cursor += dirSectors;
  const miniFatStart = miniFatSectors > 0 ? cursor : ENDOFCHAIN;
  cursor += miniFatSectors;
  const miniStreamStart = miniStreamRegularSectors > 0 ? cursor : ENDOFCHAIN;
  cursor += miniStreamRegularSectors;
  const infoRegularStart = infoRegularSectors > 0 ? cursor : 0;
  cursor += infoRegularSectors;
  const pkgRegularStart = pkgRegularSectors > 0 ? cursor : 0;
  cursor += pkgRegularSectors;
  const totalSectors = cursor;

  const totalBytes = (1 + totalSectors) * SECTOR_SIZE;
  const out = new Uint8Array(totalBytes);
  const headerDv = new DataView(out.buffer, 0, SECTOR_SIZE);

  // Header
  out.set(CFBF_MAGIC, 0);
  headerDv.setUint16(24, 0x003e, true);
  headerDv.setUint16(26, 0x0003, true);
  headerDv.setUint16(28, 0xfffe, true);
  headerDv.setUint16(30, 9, true); // 512 bytes
  headerDv.setUint16(32, 6, true); // 64 bytes
  headerDv.setUint32(44, fatSectors, true);
  headerDv.setUint32(48, dirStart, true);
  headerDv.setUint32(56, MINI_CUTOFF, true);
  headerDv.setUint32(60, miniFatStart, true);
  headerDv.setUint32(64, miniFatSectors, true);
  headerDv.setUint32(68, difatStart, true);
  headerDv.setUint32(72, difatSectors, true);

  // Header DIFAT (109 entries starting at offset 76)
  for (let i = 0; i < 109; i++) {
    headerDv.setUint32(76 + i * 4, i < fatSectors ? fatStart + i : FREESECT, true);
  }

  // Additional DIFAT sectors if > 109 FAT sectors
  for (let d = 0; d < difatSectors; d++) {
    const secOff = (1 + difatStart + d) * SECTOR_SIZE;
    const dv = new DataView(out.buffer, secOff, SECTOR_SIZE);
    for (let j = 0; j < 127; j++) {
      const fIdx = 109 + d * 127 + j;
      dv.setUint32(j * 4, fIdx < fatSectors ? fatStart + fIdx : FREESECT, true);
    }
    dv.setUint32(127 * 4, d + 1 < difatSectors ? difatStart + d + 1 : ENDOFCHAIN, true);
  }

  // FAT table
  const fatEntries = new Uint32Array(fatSectors * (SECTOR_SIZE / 4)).fill(FREESECT);
  for (let i = 0; i < fatSectors; i++) fatEntries[fatStart + i] = FATSECT;
  for (let i = 0; i < difatSectors; i++) fatEntries[difatStart + i] = 0xfffffffc;
  const linkChain = (start: number, count: number) => {
    for (let i = 0; i < count; i++) {
      fatEntries[start + i] = i + 1 < count ? start + i + 1 : ENDOFCHAIN;
    }
  };
  linkChain(dirStart, dirSectors);
  if (miniFatSectors > 0) linkChain(miniFatStart, miniFatSectors);
  if (miniStreamRegularSectors > 0) linkChain(miniStreamStart, miniStreamRegularSectors);
  if (infoRegularSectors > 0) linkChain(infoRegularStart, infoRegularSectors);
  if (pkgRegularSectors > 0) linkChain(pkgRegularStart, pkgRegularSectors);

  for (let i = 0; i < fatSectors; i++) {
    const secOff = (1 + fatStart + i) * SECTOR_SIZE;
    const dv = new DataView(out.buffer, secOff, SECTOR_SIZE);
    for (let j = 0; j < 128; j++) {
      dv.setUint32(j * 4, fatEntries[i * 128 + j], true);
    }
  }

  const infoMiniStart = 0;
  const pkgMiniStart = infoMiniSectors;

  // Directory entries
  const dirOff = (1 + dirStart) * SECTOR_SIZE;
  writeDirEntry(out, dirOff, {
    name: 'Root Entry',
    type: 5,
    color: 1,
    child: 1,
    startSector: totalMiniSectors > 0 ? miniStreamStart : ENDOFCHAIN,
    size: miniStreamTotalBytes,
  });
  writeDirEntry(out, dirOff + 128, {
    name: 'EncryptionInfo',
    type: 2,
    color: 1,
    rightSibling: 2,
    startSector: infoInMini ? infoMiniStart : infoRegularStart,
    size: encryptionInfoBytes.length,
  });
  writeDirEntry(out, dirOff + 256, {
    name: 'EncryptedPackage',
    type: 2,
    color: 0,
    startSector: pkgInMini ? pkgMiniStart : pkgRegularStart,
    size: encryptedPackageBytes.length,
  });
  writeDirEntry(out, dirOff + 384, {
    name: '',
    type: 0,
    color: 0,
    startSector: 0,
    size: 0,
  });

  // MiniFAT + MiniStream
  if (totalMiniSectors > 0) {
    const mfOff = (1 + miniFatStart) * SECTOR_SIZE;
    const mfDv = new DataView(out.buffer, mfOff, miniFatSectors * SECTOR_SIZE);
    const totalMiniSlots = miniFatSectors * (SECTOR_SIZE / 4);
    for (let i = 0; i < totalMiniSlots; i++) mfDv.setUint32(i * 4, FREESECT, true);
    if (infoInMini) {
      for (let i = 0; i < infoMiniSectors; i++) {
        mfDv.setUint32((infoMiniStart + i) * 4, i + 1 < infoMiniSectors ? infoMiniStart + i + 1 : ENDOFCHAIN, true);
      }
      out.set(encryptionInfoBytes, (1 + miniStreamStart) * SECTOR_SIZE + infoMiniStart * MINI_SECTOR_SIZE);
    }
    if (pkgInMini) {
      for (let i = 0; i < pkgMiniSectors; i++) {
        mfDv.setUint32((pkgMiniStart + i) * 4, i + 1 < pkgMiniSectors ? pkgMiniStart + i + 1 : ENDOFCHAIN, true);
      }
      out.set(encryptedPackageBytes, (1 + miniStreamStart) * SECTOR_SIZE + pkgMiniStart * MINI_SECTOR_SIZE);
    }
  }

  if (!infoInMini) {
    out.set(encryptionInfoBytes, (1 + infoRegularStart) * SECTOR_SIZE);
  }
  if (!pkgInMini) {
    out.set(encryptedPackageBytes, (1 + pkgRegularStart) * SECTOR_SIZE);
  }

  return out;
}

/**
 * Parses an OLE2 / CFBF container and extracts named streams (supports both regular FAT and MiniStream).
 */
export function parseCfbfStreams(buf: Uint8Array): Map<string, Uint8Array> {
  if (!isCfbfContainer(buf)) {
    throw new EncryptedWorkbookError('Not a valid encrypted Excel CFBF container.', 'CORRUPT_CONTAINER');
  }
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const sectorShift = dv.getUint16(30, true);
  const miniShift = dv.getUint16(32, true);
  const secSize = 1 << sectorShift;
  const miniSecSize = 1 << miniShift;
  const fatCount = dv.getUint32(44, true);
  const dirStart = dv.getUint32(48, true);
  const miniCutoff = dv.getUint32(56, true) || MINI_CUTOFF;
  const miniFatStart = dv.getUint32(60, true);
  const miniFatCount = dv.getUint32(64, true);
  const difatStart = dv.getUint32(68, true);
  const difatCount = dv.getUint32(72, true);

  const sectorSlice = (secId: number): Uint8Array => {
    const start = (1 + secId) * secSize;
    if (start < 0 || start + secSize > buf.length) {
      throw new EncryptedWorkbookError('Truncated CFBF sector.', 'CORRUPT_CONTAINER');
    }
    return buf.subarray(start, start + secSize);
  };

  // Collect FAT sector IDs from header DIFAT + extra DIFAT chain
  const fatSecIds: number[] = [];
  for (let i = 0; i < 109 && fatSecIds.length < fatCount; i++) {
    const id = dv.getUint32(76 + i * 4, true);
    if (id !== FREESECT) fatSecIds.push(id);
  }
  let curDifat = difatStart;
  for (let d = 0; d < difatCount && curDifat !== ENDOFCHAIN && curDifat !== FREESECT; d++) {
    const sec = sectorSlice(curDifat);
    const sdv = new DataView(sec.buffer, sec.byteOffset, sec.byteLength);
    const slots = secSize / 4 - 1;
    for (let j = 0; j < slots && fatSecIds.length < fatCount; j++) {
      const id = sdv.getUint32(j * 4, true);
      if (id !== FREESECT) fatSecIds.push(id);
    }
    curDifat = sdv.getUint32(slots * 4, true);
  }

  // Read FAT
  const entriesPerSec = secSize / 4;
  const fat = new Uint32Array(fatSecIds.length * entriesPerSec);
  for (let i = 0; i < fatSecIds.length; i++) {
    const sec = sectorSlice(fatSecIds[i]);
    const sdv = new DataView(sec.buffer, sec.byteOffset, sec.byteLength);
    for (let j = 0; j < entriesPerSec; j++) {
      fat[i * entriesPerSec + j] = sdv.getUint32(j * 4, true);
    }
  }

  const readRegularChain = (start: number, expectedSize?: number): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let cur = start;
    const seen = new Set<number>();
    while (cur !== ENDOFCHAIN && cur !== FREESECT && cur < fat.length) {
      if (seen.has(cur)) break;
      seen.add(cur);
      chunks.push(sectorSlice(cur));
      cur = fat[cur];
    }
    const raw = concatBytes(...chunks);
    return typeof expectedSize === 'number' ? raw.subarray(0, expectedSize) : raw;
  };

  // Read Directory
  const dirBytes = readRegularChain(dirStart);
  const entryCount = Math.floor(dirBytes.length / 128);
  const dirs: { name: string; type: number; startSector: number; size: number }[] = [];
  for (let i = 0; i < entryCount; i++) {
    const off = i * 128;
    const edv = new DataView(dirBytes.buffer, dirBytes.byteOffset + off, 128);
    const type = dirBytes[off + 66];
    const nameLenBytes = edv.getUint16(64, true);
    let name = '';
    if (nameLenBytes >= 2) {
      const chars = Math.min(31, Math.floor((nameLenBytes - 2) / 2));
      for (let c = 0; c < chars; c++) {
        name += String.fromCharCode(edv.getUint16(c * 2, true));
      }
    }
    dirs.push({
      name,
      type,
      startSector: edv.getUint32(116, true),
      size: edv.getUint32(120, true),
    });
  }

  const root = dirs[0];
  let miniStream: Uint8Array = new Uint8Array(0);
  let miniFat = new Uint32Array(0);
  if (root && root.startSector !== ENDOFCHAIN && root.size > 0) {
    miniStream = readRegularChain(root.startSector, root.size);
    if (miniFatStart !== ENDOFCHAIN && miniFatCount > 0) {
      const mfBytes = readRegularChain(miniFatStart);
      const mfDv = new DataView(mfBytes.buffer, mfBytes.byteOffset, mfBytes.byteLength);
      miniFat = new Uint32Array(Math.floor(mfBytes.length / 4));
      for (let i = 0; i < miniFat.length; i++) miniFat[i] = mfDv.getUint32(i * 4, true);
    }
  }

  const readMiniChain = (start: number, expectedSize: number): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let cur = start;
    const seen = new Set<number>();
    while (cur !== ENDOFCHAIN && cur !== FREESECT && cur < miniFat.length) {
      if (seen.has(cur)) break;
      seen.add(cur);
      const pos = cur * miniSecSize;
      if (pos + miniSecSize > miniStream.length) break;
      chunks.push(miniStream.subarray(pos, pos + miniSecSize));
      cur = miniFat[cur];
    }
    return concatBytes(...chunks).subarray(0, expectedSize);
  };

  const streams = new Map<string, Uint8Array>();
  for (const d of dirs) {
    if (d.type === 2 && d.name) {
      const data =
        d.size < miniCutoff && miniFat.length > 0
          ? readMiniChain(d.startSector, d.size)
          : readRegularChain(d.startSector, d.size);
      streams.set(d.name, data);
    }
  }
  return streams;
}

/**
 * Generates an Agile Encryption session + key material from Director Username & Director Password ONCE.
 * The resulting session stores ZERO plaintext password and enables fast ~20ms live re-encryption.
 */
export async function createAgileEncryptionSession(
  directorUsername: string,
  directorPassword: string,
  spinCount = 100000
): Promise<AgileEncryptedPackageSession> {
  const secret = canonicalDirectorSecret(directorUsername, directorPassword);
  const keyDataSalt = randomBytes(16);
  const pkeSalt = randomBytes(16);
  const packageKey = randomBytes(32);
  const hmacKey = randomBytes(64);
  const verifierInput = randomBytes(16);

  const intermediateHash = await deriveAgileIntermediateHash(secret, pkeSalt, spinCount, 'SHA-512');
  const verifierInputKey = await deriveAgileBlockKey(intermediateHash, BLK_VERIFIER_INPUT, 32, 'SHA-512');
  const verifierValueKey = await deriveAgileBlockKey(intermediateHash, BLK_VERIFIER_VALUE, 32, 'SHA-512');
  const keyValueKey = await deriveAgileBlockKey(intermediateHash, BLK_KEY_VALUE, 32, 'SHA-512');

  const verifierHashPlain = await digestSha('SHA-512', verifierInput);
  const encryptedVerifierHashInput = await aesCbcEncryptZeroPadded(verifierInputKey, pkeSalt, verifierInput);
  const encryptedVerifierHashValue = await aesCbcEncryptZeroPadded(verifierValueKey, pkeSalt, verifierHashPlain);
  const encryptedKeyValue = await aesCbcEncryptZeroPadded(keyValueKey, pkeSalt, packageKey);

  const hmacKeyIv = await deriveAgileSegmentIv(keyDataSalt, BLK_HMAC_KEY, 16, 'SHA-512');
  const encryptedHmacKey = await aesCbcEncryptZeroPadded(packageKey, hmacKeyIv, hmacKey);

  const protection = await buildOoxmlProtectionAttributes(directorUsername, directorPassword, 20000);

  // Placeholder encryptedHmacValue is populated per workbook inside encryptXlsxWithSession
  const templateXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password">
  <keyData saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${bytesToBase64(keyDataSalt)}"/>
  <dataIntegrity encryptedHmacKey="${bytesToBase64(encryptedHmacKey)}" encryptedHmacValue="__HMAC_VALUE__"/>
  <keyEncryptors>
    <keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password">
      <p:encryptedKey spinCount="${spinCount}" saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${bytesToBase64(pkeSalt)}" encryptedVerifierHashInput="${bytesToBase64(encryptedVerifierHashInput)}" encryptedVerifierHashValue="${bytesToBase64(encryptedVerifierHashValue)}" encryptedKeyValue="${bytesToBase64(encryptedKeyValue)}"/>
    </keyEncryptor>
  </keyEncryptors>
</encryption>`;

  return {
    version: 1,
    credentialMode: 'director_username_and_password',
    directorUsername: directorUsername.trim(),
    encryptionInfoXml: templateXml,
    packageKeyHex: bytesToHex(packageKey),
    keyDataSaltHex: bytesToHex(keyDataSalt),
    hmacKeyHex: bytesToHex(hmacKey),
    sheetProtectionAttr: protection.sheetProtectionAttr,
    workbookProtectionAttr: protection.workbookProtectionAttr,
  };
}

/**
 * Encrypts an unencrypted .xlsx Uint8Array (PK zip bytes) into a password-locked CFBF .xlsx
 * using cached session keys (runs in ~15-25ms, ideal for real-time auto-sync!).
 */
export async function encryptXlsxWithSession(
  xlsxZipBytes: Uint8Array,
  session: AgileEncryptedPackageSession
): Promise<Uint8Array> {
  const packageKey = hexToBytes(session.packageKeyHex);
  const keyDataSalt = hexToBytes(session.keyDataSaltHex);
  const hmacKey = hexToBytes(session.hmacKeyHex);

  const segmentSize = 4096;
  const segmentCount = Math.max(1, Math.ceil(xlsxZipBytes.length / segmentSize));
  const encryptedSegments: Uint8Array[] = [le64(xlsxZipBytes.length)];

  for (let i = 0; i < segmentCount; i++) {
    const start = i * segmentSize;
    const chunk = xlsxZipBytes.subarray(start, Math.min(xlsxZipBytes.length, start + segmentSize));
    const iv = await deriveAgileSegmentIv(keyDataSalt, i, 16, 'SHA-512');
    const encChunk = await aesCbcEncryptZeroPadded(packageKey, iv, chunk);
    encryptedSegments.push(encChunk);
  }

  const encryptedPackageBytes = concatBytes(...encryptedSegments);
  const hmacPlain = await hmacSha('SHA-512', hmacKey, encryptedPackageBytes);
  const hmacValIv = await deriveAgileSegmentIv(keyDataSalt, BLK_HMAC_VALUE, 16, 'SHA-512');
  const encryptedHmacVal = await aesCbcEncryptZeroPadded(packageKey, hmacValIv, hmacPlain);

  const xmlText = session.encryptionInfoXml.replace('__HMAC_VALUE__', bytesToBase64(encryptedHmacVal));
  const xmlBytes = new TextEncoder().encode(xmlText);
  // EncryptionInfo header: 4-byte Agile version (4.4 = 0x00040004) + 4-byte reserved flags (0x00000040)
  const infoHeader = concatBytes(le32(0x00040004), le32(0x00000040));
  const encryptionInfoBytes = concatBytes(infoHeader, xmlBytes);

  return buildCfbfWorkbook(encryptionInfoBytes, encryptedPackageBytes);
}

/**
 * Convenience full one-shot encryption given Director Username + Director Password.
 */
export async function encryptXlsxWithDirectorCredentials(
  xlsxZipBytes: Uint8Array,
  directorUsername: string,
  directorPassword: string,
  spinCount = 100000
): Promise<Uint8Array> {
  const session = await createAgileEncryptionSession(directorUsername, directorPassword, spinCount);
  return encryptXlsxWithSession(xlsxZipBytes, session);
}

function readXmlAttr(xml: string, attrName: string): string {
  const re = new RegExp(`\\b${attrName}="([^"]*)"`, 'i');
  const m = xml.match(re);
  return m ? m[1] : '';
}

/**
 * Decrypts a CFBF MS-OFFCRYPTO Agile `.xlsx` file using Director Username + Director Password.
 * If someone calls without credentials, throws EncryptedWorkbookError('PASSWORD_REQUIRED').
 */
export async function decryptXlsxWithDirectorCredentials(
  cfbfBytes: Uint8Array,
  directorUsername: string,
  directorPassword: string
): Promise<DecryptedXlsxPayload> {
  if (!directorUsername.trim() || !directorPassword) {
    throw new EncryptedWorkbookError(
      'Director Username and Director Password are required to open this encrypted Excel workbook.',
      'PASSWORD_REQUIRED'
    );
  }

  const streams = parseCfbfStreams(cfbfBytes);
  const infoBytes = streams.get('EncryptionInfo');
  const pkgBytes = streams.get('EncryptedPackage');
  if (!infoBytes || !pkgBytes || infoBytes.length < 16 || pkgBytes.length < 24) {
    throw new EncryptedWorkbookError('Missing EncryptionInfo or EncryptedPackage stream.', 'CORRUPT_CONTAINER');
  }

  const infoDv = new DataView(infoBytes.buffer, infoBytes.byteOffset, infoBytes.byteLength);
  const verMajor = infoDv.getUint16(0, true);
  const verMinor = infoDv.getUint16(2, true);
  if (verMajor !== 4 || verMinor !== 4) {
    throw new EncryptedWorkbookError(`Unsupported Excel encryption version (${verMajor}.${verMinor}).`, 'CORRUPT_CONTAINER');
  }

  const xmlText = new TextDecoder().decode(infoBytes.subarray(8));
  const keyDataMatch = xmlText.match(/<keyData\b[^>]*>/i)?.[0] || '';
  const dataIntMatch = xmlText.match(/<dataIntegrity\b[^>]*>/i)?.[0] || '';
  const pkeMatch = xmlText.match(/<p:encryptedKey\b[^>]*>|<encryptedKey\b[^>]*>/i)?.[0] || '';
  if (!keyDataMatch || !pkeMatch) {
    throw new EncryptedWorkbookError('Invalid EncryptionInfo XML metadata.', 'CORRUPT_CONTAINER');
  }

  const kdSalt = base64ToBytes(readXmlAttr(keyDataMatch, 'saltValue'));
  const kdBlockSize = Number(readXmlAttr(keyDataMatch, 'blockSize')) || 16;
  const kdKeyBits = Number(readXmlAttr(keyDataMatch, 'keyBits')) || 256;
  const kdHashAlg = /SHA256/i.test(readXmlAttr(keyDataMatch, 'hashAlgorithm')) ? 'SHA-256' : 'SHA-512';

  const pkeSpin = Number(readXmlAttr(pkeMatch, 'spinCount')) || 100000;
  const pkeSalt = base64ToBytes(readXmlAttr(pkeMatch, 'saltValue'));
  const pkeKeyBits = Number(readXmlAttr(pkeMatch, 'keyBits')) || 256;
  const pkeHashAlg = /SHA256/i.test(readXmlAttr(pkeMatch, 'hashAlgorithm')) ? 'SHA-256' : 'SHA-512';
  const encVerInput = base64ToBytes(readXmlAttr(pkeMatch, 'encryptedVerifierHashInput'));
  const encVerValue = base64ToBytes(readXmlAttr(pkeMatch, 'encryptedVerifierHashValue'));
  const encKeyValue = base64ToBytes(readXmlAttr(pkeMatch, 'encryptedKeyValue'));

  const trySecret = async (secretCandidate: string): Promise<Uint8Array | null> => {
    const intermediate = await deriveAgileIntermediateHash(secretCandidate, pkeSalt, pkeSpin, pkeHashAlg);
    const verInputKey = await deriveAgileBlockKey(intermediate, BLK_VERIFIER_INPUT, pkeKeyBits / 8, pkeHashAlg);
    const verValKey = await deriveAgileBlockKey(intermediate, BLK_VERIFIER_VALUE, pkeKeyBits / 8, pkeHashAlg);

    const verInputPlain = (await aesCbcDecryptRaw(verInputKey, pkeSalt, encVerInput)).subarray(0, pkeSalt.length);
    const verHashActual = await digestSha(pkeHashAlg, verInputPlain);
    const verHashExpected = (await aesCbcDecryptRaw(verValKey, pkeSalt, encVerValue)).subarray(
      0,
      verHashActual.length
    );

    if (!timingSafeEqualBytes(verHashActual, verHashExpected)) {
      return null;
    }

    const keyValKey = await deriveAgileBlockKey(intermediate, BLK_KEY_VALUE, pkeKeyBits / 8, pkeHashAlg);
    return (await aesCbcDecryptRaw(keyValKey, pkeSalt, encKeyValue)).subarray(0, kdKeyBits / 8);
  };

  // Require BOTH Director Username + Director Password binding first; fallback to raw password only if external user typed username:password directly
  let packageKey = await trySecret(canonicalDirectorSecret(directorUsername, directorPassword));
  if (!packageKey && directorPassword.includes(':')) {
    packageKey = await trySecret(directorPassword);
  }
  if (!packageKey) {
    throw new EncryptedWorkbookError(
      'Incorrect Director Username or Director Password for encrypted Excel vault.',
      'INVALID_CREDENTIALS'
    );
  }

  let verifiedIntegrity = false;
  if (dataIntMatch) {
    const encHmacKeyB64 = readXmlAttr(dataIntMatch, 'encryptedHmacKey');
    const encHmacValB64 = readXmlAttr(dataIntMatch, 'encryptedHmacValue');
    if (encHmacKeyB64 && encHmacValB64) {
      const hashLen = kdHashAlg === 'SHA-256' ? 32 : 64;
      const hkIv = await deriveAgileSegmentIv(kdSalt, BLK_HMAC_KEY, kdBlockSize, kdHashAlg);
      const hvIv = await deriveAgileSegmentIv(kdSalt, BLK_HMAC_VALUE, kdBlockSize, kdHashAlg);
      const hmacKeyPlain = (await aesCbcDecryptRaw(packageKey, hkIv, base64ToBytes(encHmacKeyB64))).subarray(
        0,
        hashLen
      );
      const hmacValExpected = (await aesCbcDecryptRaw(packageKey, hvIv, base64ToBytes(encHmacValB64))).subarray(
        0,
        hashLen
      );
      const hmacValActual = await hmacSha(kdHashAlg, hmacKeyPlain, pkgBytes);
      if (!timingSafeEqualBytes(hmacValActual, hmacValExpected)) {
        throw new EncryptedWorkbookError(
          'Encrypted workbook data failed integrity verification (file may have been tampered with).',
          'CORRUPT_CONTAINER'
        );
      }
      verifiedIntegrity = true;
    }
  }

  const pkgDv = new DataView(pkgBytes.buffer, pkgBytes.byteOffset, pkgBytes.byteLength);
  const lowLen = pkgDv.getUint32(0, true);
  const highLen = pkgDv.getUint32(4, true);
  const originalSize = lowLen + highLen * 0x100000000;

  const encryptedBody = pkgBytes.subarray(8);
  const segmentSize = 4096;
  const plainChunks: Uint8Array[] = [];
  let offset = 0;
  let segIdx = 0;
  while (offset < encryptedBody.length) {
    const seg = encryptedBody.subarray(offset, Math.min(encryptedBody.length, offset + segmentSize));
    const iv = await deriveAgileSegmentIv(kdSalt, segIdx, kdBlockSize, kdHashAlg);
    plainChunks.push(await aesCbcDecryptRaw(packageKey, iv, seg));
    offset += segmentSize;
    segIdx++;
  }

  const fullPlain = concatBytes(...plainChunks).subarray(0, originalSize);
  return { xlsxBytes: fullPlain, verifiedIntegrity };
}

/* ===== Standalone Offline AES-256-GCM Portal Generator ===== */

export interface OfflineVaultWorkbookModel {
  academyName: string;
  generatedAt: string;
  sheetCount: number;
  sheets: { name: string; rows: (string | number | boolean)[][] }[];
}

export interface PortalEncryptionBundle {
  version: 1;
  alg: 'AES-GCM-256';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  wrappedKeyIvB64: string;
  wrappedDekB64: string;
  dekRawHex: string;
}

/**
 * Generates a PBKDF2-SHA256 (150k rounds) wrapped Data Encryption Key (DEK) for the
 * standalone offline HTML portal so ANY worker update re-encrypts fast in ~5ms while
 * still requiring Director Username + Password to open or modify!
 */
export async function createPortalEncryptionBundle(
  directorUsername: string,
  directorPassword: string,
  iterations = 150000
): Promise<PortalEncryptionBundle> {
  const secretBytes = new TextEncoder().encode(canonicalDirectorSecret(directorUsername, directorPassword));
  const salt = randomBytes(16);
  const dekRaw = randomBytes(32);
  const wrapIv = randomBytes(12);

  const keyMat = await getSubtle().importKey('raw', toArrayBuffer(secretBytes), 'PBKDF2', false, ['deriveKey']);
  const kek = await getSubtle().deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations, hash: 'SHA-256' },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const wrappedDek = new Uint8Array(
    await getSubtle().encrypt({ name: 'AES-GCM', iv: toArrayBuffer(wrapIv) }, kek, toArrayBuffer(dekRaw))
  );

  return {
    version: 1,
    alg: 'AES-GCM-256',
    kdf: 'PBKDF2-SHA256',
    iterations,
    saltB64: bytesToBase64(salt),
    wrappedKeyIvB64: bytesToBase64(wrapIv),
    wrappedDekB64: bytesToBase64(wrappedDek),
    dekRawHex: bytesToHex(dekRaw),
  };
}

export async function buildStandaloneDirectorVaultHtml(
  model: OfflineVaultWorkbookModel,
  bundle: PortalEncryptionBundle
): Promise<string> {
  const dekBytes = hexToBytes(bundle.dekRawHex);
  const dataIv = randomBytes(12);
  const plainJson = JSON.stringify(model);
  const aesKey = await getSubtle().importKey('raw', toArrayBuffer(dekBytes), { name: 'AES-GCM' }, false, ['encrypt']);
  const cipherBytes = new Uint8Array(
    await getSubtle().encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(dataIv) },
      aesKey,
      toArrayBuffer(new TextEncoder().encode(plainJson))
    )
  );

  const envelope = {
    v: 1,
    kdf: bundle.kdf,
    iter: bundle.iterations,
    salt: bundle.saltB64,
    wkIv: bundle.wrappedKeyIvB64,
    wk: bundle.wrappedDekB64,
    dIv: bytesToBase64(dataIv),
    data: bytesToBase64(cipherBytes),
    academy: model.academyName,
    updated: model.generatedAt,
  };

  // Prevent </script> breakout inside inline JSON script block
  const safeEnvelopeJson = JSON.stringify(envelope).replace(/</g, '\\u003c');
  const safeTitle = model.academyName.replace(/[<>&"]/g, '');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${safeTitle} — Director Encrypted Offline Vault</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0f172a;color:#e2e8f0;min-height:100vh}
  .wrap{max-width:1280px;margin:0 auto;padding:24px}
  .card{background:#1e293b;border:1px solid #334155;border-radius:16px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.35)}
  .gate{max-width:460px;margin:48px auto}
  h1,h2{margin:0 0 8px;color:#f8fafc}
  p{margin:0 0 14px;color:#94a3b8;font-size:13px;line-height:1.5}
  label{display:block;font-size:12px;font-weight:600;color:#cbd5e1;margin:12px 0 6px}
  input{width:100%;padding:10px 12px;border-radius:10px;border:1px solid #475569;background:#0f172a;color:#f8fafc;font-size:14px}
  .btn{cursor:pointer;border:0;border-radius:10px;padding:10px 16px;font-weight:700;font-size:13px;display:inline-flex;align-items:center;gap:6px}
  .btn-primary{background:#2563eb;color:#fff}
  .btn-emerald{background:#059669;color:#fff}
  .btn-amber{background:#d97706;color:#fff}
  .btn-red{background:#dc2626;color:#fff}
  .btn-ghost{background:#334155;color:#e2e8f0}
  .err{margin-top:12px;padding:10px 12px;border-radius:10px;background:rgba(220,38,38,.18);border:1px solid #dc2626;color:#fecaca;font-size:12px;font-weight:600}
  .ok{margin-top:12px;padding:10px 12px;border-radius:10px;background:rgba(16,185,129,.16);border:1px solid #10b981;color:#a7f3d0;font-size:12px;font-weight:600}
  .row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
  .tabs{display:flex;flex-wrap:wrap;gap:6px;margin:16px 0}
  .tab{padding:7px 12px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#cbd5e1;cursor:pointer;font-size:12px;font-weight:600}
  .tab.active{background:#2563eb;border-color:#2563eb;color:#fff}
  .tbl-wrap{overflow:auto;border:1px solid #334155;border-radius:12px;background:#0f172a;max-height:64vh}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th,td{padding:8px 10px;border-bottom:1px solid #1e293b;text-align:left;white-space:nowrap}
  th{position:sticky;top:0;background:#1d4ed8;color:#fff;font-weight:700}
  tr:hover td{background:#1e293b}
  .hidden{display:none!important}
  .modal-bg{position:fixed;inset:0;background:rgba(2,6,23,.8);display:flex;align-items:center;justify-content:center;padding:16px;z-index:40}
</style>
</head>
<body>
<div class="wrap">
  <div id="gateBox" class="card gate">
    <h2>Director Encrypted Offline Vault</h2>
    <p>This standalone file works 100% offline forever even if the app is uninstalled. Enter the <strong>Director Username</strong> and <strong>Director Password</strong> to decrypt all academy spreadsheets &amp; staff credentials.</p>
    <form id="unlockForm">
      <label for="uInput">Director Username</label>
      <input id="uInput" autocomplete="username" required placeholder="e.g. director"/>
      <label for="pInput">Director Password</label>
      <input id="pInput" type="password" autocomplete="current-password" required placeholder="Enter Director Password"/>
      <div style="margin-top:16px;display:flex;gap:10px">
        <button type="submit" class="btn btn-primary" style="width:100%;justify-content:center">Decrypt &amp; Open Vault</button>
      </div>
      <div id="gateErr" class="err hidden"></div>
    </form>
  </div>

  <div id="vaultApp" class="hidden">
    <div class="card">
      <div class="row">
        <div>
          <h1 id="acadTitle" style="font-size:20px"></h1>
          <p id="vaultMeta" style="margin:0"></p>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <input id="searchInput" placeholder="Search current sheet..." style="width:220px;padding:8px 10px;font-size:12px"/>
          <button id="toggleEditBtn" type="button" class="btn btn-amber">Unlock Edit / Delete Mode</button>
          <button id="exportExcelBtn" type="button" class="btn btn-emerald">Export Unlocked Excel (.xls)</button>
          <button id="savePortalBtn" type="button" class="btn btn-primary hidden">Save Updated Encrypted Vault (.html)</button>
          <button id="lockBtn" type="button" class="btn btn-ghost">Lock Vault</button>
        </div>
      </div>
      <div id="vaultBanner" class="ok hidden"></div>
      <div id="tabsBar" class="tabs"></div>
      <div class="tbl-wrap">
        <table id="dataTable"></table>
      </div>
    </div>
  </div>
</div>

<div id="reauthModal" class="modal-bg hidden">
  <div class="card" style="max-width:420px;width:100%">
    <h2 style="font-size:16px">Director Verification Required</h2>
    <p id="reauthDesc">Confirm Director Username &amp; Password to modify, delete, or export decrypted data.</p>
    <form id="reauthForm">
      <label for="ruInput">Director Username</label>
      <input id="ruInput" required/>
      <label for="rpInput">Director Password</label>
      <input id="rpInput" type="password" required/>
      <div id="reauthErr" class="err hidden"></div>
      <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end">
        <button id="reauthCancel" type="button" class="btn btn-ghost">Cancel</button>
        <button type="submit" class="btn btn-primary">Authorize</button>
      </div>
    </form>
  </div>
</div>

<script id="vaultPayload" type="application/json">${safeEnvelopeJson}</script>
<script>
(function(){
  const env = JSON.parse(document.getElementById('vaultPayload').textContent);
  let model = null;
  let activeDek = null;
  let activeIdx = 0;
  let editUnlocked = false;
  let pendingAuthCb = null;

  const b64ToU8 = (s) => {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  const u8ToB64 = (u8) => {
    let s = '';
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s);
  };

  async function deriveUnwrappedDek(username, password) {
    const secret = new TextEncoder().encode(String(username || '').trim().toLowerCase() + ':' + String(password || ''));
    const km = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey']);
    const kek = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: b64ToU8(env.salt), iterations: env.iter, hash: 'SHA-256' },
      km,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const rawDek = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToU8(env.wkIv) },
      kek,
      b64ToU8(env.wk)
    );
    return new Uint8Array(rawDek);
  }

  function showBanner(msg, isErr) {
    const b = document.getElementById('vaultBanner');
    b.textContent = msg;
    b.className = isErr ? 'err' : 'ok';
    b.classList.remove('hidden');
  }

  function requestDirectorAuth(desc, onVerified) {
    document.getElementById('reauthDesc').textContent = desc;
    document.getElementById('reauthErr').classList.add('hidden');
    document.getElementById('ruInput').value = '';
    document.getElementById('rpInput').value = '';
    pendingAuthCb = onVerified;
    document.getElementById('reauthModal').classList.remove('hidden');
  }

  function renderTable() {
    if (!model || !model.sheets.length) return;
    const sheet = model.sheets[activeIdx] || model.sheets[0];
    const query = (document.getElementById('searchInput').value || '').trim().toLowerCase();
    const tbl = document.getElementById('dataTable');
    tbl.replaceChildren();

    const rows = sheet.rows || [];
    if (!rows.length) return;
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    rows[0].forEach((h) => {
      const th = document.createElement('th');
      th.textContent = String(h == null ? '' : h);
      hr.appendChild(th);
    });
    if (editUnlocked) {
      const th = document.createElement('th');
      th.textContent = 'Actions';
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    rows.slice(1).forEach((r, rOffset) => {
      const rowIdx = rOffset + 1;
      if (query && !r.some((c) => String(c == null ? '' : c).toLowerCase().includes(query))) return;
      const tr = document.createElement('tr');
      rows[0].forEach((_, cIdx) => {
        const td = document.createElement('td');
        const val = r[cIdx] == null ? '' : String(r[cIdx]);
        if (editUnlocked) {
          const inp = document.createElement('input');
          inp.value = val;
          inp.style.padding = '4px 6px';
          inp.style.fontSize = '12px';
          inp.style.minWidth = '110px';
          inp.addEventListener('change', () => {
            sheet.rows[rowIdx][cIdx] = inp.value;
            document.getElementById('savePortalBtn').classList.remove('hidden');
            showBanner('Cell edited in memory. Click "Save Updated Encrypted Vault (.html)" to persist changes.');
          });
          td.appendChild(inp);
        } else {
          td.textContent = val;
        }
        tr.appendChild(td);
      });
      if (editUnlocked) {
        const td = document.createElement('td');
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-red';
        del.style.padding = '4px 8px';
        del.style.fontSize = '11px';
        del.textContent = 'Delete Row';
        del.addEventListener('click', () => {
          requestDirectorAuth('Enter Director Username & Password again to delete this row:', () => {
            sheet.rows.splice(rowIdx, 1);
            document.getElementById('savePortalBtn').classList.remove('hidden');
            renderTable();
            showBanner('Row deleted. Save Updated Encrypted Vault to keep changes.');
          });
        });
        td.appendChild(del);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
  }

  function renderTabs() {
    const bar = document.getElementById('tabsBar');
    bar.replaceChildren();
    model.sheets.forEach((s, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tab' + (idx === activeIdx ? ' active' : '');
      btn.textContent = s.name + ' (' + Math.max(0, (s.rows || []).length - 1) + ')';
      btn.addEventListener('click', () => {
        activeIdx = idx;
        renderTabs();
        renderTable();
      });
      bar.appendChild(btn);
    });
  }

  document.getElementById('unlockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('gateErr');
    errEl.classList.add('hidden');
    try {
      const dekRaw = await deriveUnwrappedDek(document.getElementById('uInput').value, document.getElementById('pInput').value);
      const aesKey = await crypto.subtle.importKey('raw', dekRaw, { name: 'AES-GCM' }, false, ['decrypt']);
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: b64ToU8(env.dIv) },
        aesKey,
        b64ToU8(env.data)
      );
      model = JSON.parse(new TextDecoder().decode(plainBuf));
      activeDek = dekRaw;
      document.getElementById('uInput').value = '';
      document.getElementById('pInput').value = '';
      document.getElementById('gateBox').classList.add('hidden');
      document.getElementById('vaultApp').classList.remove('hidden');
      document.getElementById('acadTitle').textContent = model.academyName + ' — Offline Director Vault';
      document.getElementById('vaultMeta').textContent = 'Synced: ' + model.generatedAt + ' · ' + model.sheets.length + ' sheets (AES-256-GCM Encrypted)';
      renderTabs();
      renderTable();
    } catch {
      errEl.textContent = 'Access denied: Director Username or Password is incorrect.';
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('reauthCancel').addEventListener('click', () => {
    document.getElementById('reauthModal').classList.add('hidden');
    pendingAuthCb = null;
  });

  document.getElementById('reauthForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('reauthErr');
    errEl.classList.add('hidden');
    try {
      await deriveUnwrappedDek(document.getElementById('ruInput').value, document.getElementById('rpInput').value);
      document.getElementById('reauthModal').classList.add('hidden');
      const cb = pendingAuthCb;
      pendingAuthCb = null;
      if (cb) cb();
    } catch {
      errEl.textContent = 'Verification failed: Wrong Director Username or Password.';
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('searchInput').addEventListener('input', renderTable);

  document.getElementById('toggleEditBtn').addEventListener('click', () => {
    if (editUnlocked) {
      editUnlocked = false;
      document.getElementById('toggleEditBtn').textContent = 'Unlock Edit / Delete Mode';
      renderTable();
      return;
    }
    requestDirectorAuth('Re-enter Director Username & Password to edit or delete vault records:', () => {
      editUnlocked = true;
      document.getElementById('toggleEditBtn').textContent = 'Lock Read-Only Mode';
      renderTable();
      showBanner('Edit / Delete mode authorized for Director.');
    });
  });

  document.getElementById('exportExcelBtn').addEventListener('click', () => {
    requestDirectorAuth('Verify Director Username & Password to export an unencrypted Excel (.xls) copy:', () => {
      const esc = (v) => String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      const wsXml = model.sheets.map((s) =>
        '<Worksheet ss:Name="' + esc(s.name.slice(0,31)) + '"><Table>' +
        s.rows.map((r) => '<Row>' + r.map((c) => '<Cell><Data ss:Type="String">' + esc(c) + '</Data></Cell>').join('') + '</Row>').join('') +
        '</Table></Worksheet>'
      ).join('');
      const xml = '<?xml version="1.0" encoding="UTF-8"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' + wsXml + '</Workbook>';
      const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'BFA_Director_Vault_Export.xls';
      a.click();
      URL.revokeObjectURL(a.href);
    });
  });

  document.getElementById('savePortalBtn').addEventListener('click', async () => {
    if (!activeDek || !model) return;
    model.generatedAt = new Date().toLocaleString();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey('raw', activeDek, { name: 'AES-GCM' }, false, ['encrypt']);
    const ciph = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(model))));
    const updatedEnv = Object.assign({}, env, { dIv: u8ToB64(iv), data: u8ToB64(ciph), updated: model.generatedAt });
    const clone = document.documentElement.cloneNode(true);
    clone.querySelector('#vaultPayload').textContent = JSON.stringify(updatedEnv).replace(/</g, '\\u003c');
    clone.querySelector('#gateBox').classList.remove('hidden');
    clone.querySelector('#vaultApp').classList.add('hidden');
    clone.querySelector('#reauthModal').classList.add('hidden');
    clone.querySelector('#dataTable').replaceChildren();
    clone.querySelector('#tabsBar').replaceChildren();
    const html = '<!doctype html>\\n' + clone.outerHTML;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'BFA_Director_Vault_Portal.html';
    a.click();
    URL.revokeObjectURL(a.href);
    showBanner('Freshly re-encrypted BFA_Director_Vault_Portal.html downloaded.');
  });

  document.getElementById('lockBtn').addEventListener('click', () => {
    model = null;
    activeDek = null;
    editUnlocked = false;
    document.getElementById('vaultApp').classList.add('hidden');
    document.getElementById('gateBox').classList.remove('hidden');
  });
})();
</script>
</body>
</html>`;
}
