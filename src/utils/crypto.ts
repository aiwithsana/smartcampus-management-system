export function sha256(str: string): string {
  const utf8 = unescape(encodeURIComponent(String(str)));
  const words: number[] = [];
  for (let i = 0; i < utf8.length; i++) {
    words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
  }
  const bitLen = utf8.length * 8;
  words[bitLen >> 5] |= 0x80 << (24 - (bitLen % 32));
  words[(((bitLen + 64) >> 9) << 4) + 15] = bitLen;

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < words.length; i += 16) {
    const W = new Array<number>(64);
    for (let t = 0; t < 16; t++) W[t] = words[i + t] | 0;
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[t] + W[t]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0;
    H[1] = (H[1] + b) | 0;
    H[2] = (H[2] + c) | 0;
    H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0;
    H[5] = (H[5] + f) | 0;
    H[6] = (H[6] + g) | 0;
    H[7] = (H[7] + h) | 0;
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

export const DEFAULT_HASH_ITERATIONS = 1500;

export function createSalt(byteLen = 12): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const buf = new Uint8Array(byteLen);
    globalThis.crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let out = '';
  while (out.length < byteLen * 2) {
    out += Math.random().toString(16).slice(2);
  }
  return out.slice(0, byteLen * 2);
}

/**
 * Iterated key-stretched salted hash (PBKDF2-style SHA-256 stretching).
 * When iterations === 1, preserves compatibility with single-round SHA-256 hashes.
 */
export function hashPassword(password: string, salt: string, iterations = DEFAULT_HASH_ITERATIONS): string {
  let digest = sha256(`${salt}:${password}`);
  const rounds = Math.max(1, Math.floor(iterations));
  for (let i = 1; i < rounds; i++) {
    digest = sha256(`${digest}:${salt}:${i}`);
  }
  return digest;
}

export function verifyPassword(
  password: string,
  salt: string,
  expectedHash: string,
  iterations?: number
): boolean {
  if (!expectedHash) return false;
  const rounds = iterations && iterations >= 1 ? iterations : 1;
  const actual = hashPassword(password, salt, rounds);
  // Constant-length comparison
  if (actual.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Derives a Director-exclusive Master Vault Key from the Director's password & vaultSalt.
 * Only held in memory during an active Director session.
 */
export function deriveVaultKey(directorPassword: string, vaultSalt: string): string {
  return hashPassword(`BFA-DIRECTOR-VAULT:${directorPassword}`, vaultSalt, 2000);
}

function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function keystreamBlock(vaultKey: string, iv: string, blockIdx: number): Uint8Array {
  const hex = sha256(`${vaultKey}:CTR:${iv}:${blockIdx}`);
  return hexToBytes(hex) || new Uint8Array(32);
}

/**
 * Authenticated symmetric encryption (SHA-256 CTR + integrity MAC) for the Director's Credential Vault.
 * Format: v1:<iv>:<ciphertextHex>:<mac16>
 */
export function encryptForVault(plaintext: string, vaultKey: string): string {
  if (!plaintext || !vaultKey) return '';
  const iv = createSalt(8);
  const plainBytes = utf8ToBytes(plaintext);
  const cipherBytes = new Uint8Array(plainBytes.length);
  for (let i = 0; i < plainBytes.length; i++) {
    const blockIdx = Math.floor(i / 32);
    const offset = i % 32;
    const stream = keystreamBlock(vaultKey, iv, blockIdx);
    cipherBytes[i] = plainBytes[i] ^ stream[offset];
  }
  const cipherHex = bytesToHex(cipherBytes);
  const mac = sha256(`${vaultKey}:MAC:${iv}:${cipherHex}`).slice(0, 16);
  return `v1:${iv}:${cipherHex}:${mac}`;
}

export function decryptFromVault(vaultCipher: string | undefined, vaultKey: string | null): string | null {
  if (!vaultCipher || !vaultKey) return null;
  const parts = vaultCipher.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  const [, iv, cipherHex, mac] = parts;
  const expectedMac = sha256(`${vaultKey}:MAC:${iv}:${cipherHex}`).slice(0, 16);
  if (mac !== expectedMac) return null;
  const cipherBytes = hexToBytes(cipherHex);
  if (!cipherBytes) return null;
  const plainBytes = new Uint8Array(cipherBytes.length);
  for (let i = 0; i < cipherBytes.length; i++) {
    const blockIdx = Math.floor(i / 32);
    const offset = i % 32;
    const stream = keystreamBlock(vaultKey, iv, blockIdx);
    plainBytes[i] = cipherBytes[i] ^ stream[offset];
  }
  try {
    return bytesToUtf8(plainBytes);
  } catch {
    return null;
  }
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too Short' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  checks: {
    length: boolean;
    upper: boolean;
    lower: boolean;
    number: boolean;
    symbol: boolean;
  };
}

export function evaluatePasswordStrength(password: string): PasswordStrength {
  const checks = {
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    number: /[0-9]/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password),
  };
  if (password.length < 6) {
    return { score: 0, label: 'Too Short', checks };
  }
  const variety = [checks.upper, checks.lower, checks.number, checks.symbol].filter(Boolean).length;
  const rawScore = (checks.length ? 1 : 0) + Math.min(3, variety);
  const score = Math.min(4, Math.max(1, rawScore)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, PasswordStrength['label']> = {
    1: 'Weak',
    2: 'Fair',
    3: 'Good',
    4: 'Strong',
  };
  return { score, label: labels[score], checks };
}

export function generateStrongPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      const arr = new Uint32Array(1);
      globalThis.crypto.getRandomValues(arr);
      return pool[arr[0] % pool.length];
    }
    return pool[Math.floor(Math.random() * pool.length)];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j =
      typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues
        ? (() => {
            const arr = new Uint32Array(1);
            globalThis.crypto.getRandomValues(arr);
            return arr[0] % (i + 1);
          })()
        : Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
