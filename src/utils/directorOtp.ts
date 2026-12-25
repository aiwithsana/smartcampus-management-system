export interface DirectorOtpMeta {
  maskedPhone?: string;
  ntfyEnabled?: boolean;
  telegramEnabled?: boolean;
  totpEnabled?: boolean;
  updatedAt?: string;
}

export function normalizeDirectorPhoneDigits(phone: string, cc = '92'): string {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  const cleanCc = String(cc || '92').replace(/\D/g, '') || '92';
  if (d.startsWith('0')) d = cleanCc + d.slice(1);
  else if (d.length === 10 && !d.startsWith(cleanCc)) d = cleanCc + d;
  return d;
}

export function maskDirectorPhone(phone: string): string {
  const raw = String(phone || '').replace(/\D/g, '');
  if (!raw) return '';
  if (raw.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, raw.length - 4))}${raw.slice(-4)}`;
}

export function directorPhonesMatch(savedPhone: string, enteredPhone: string, cc = '92'): boolean {
  const aRaw = String(savedPhone || '').replace(/\D/g, '');
  const bRaw = String(enteredPhone || '').replace(/\D/g, '');
  if (!aRaw || !bRaw || aRaw.length < 6 || bRaw.length < 6) return false;
  if (aRaw === bRaw) return true;
  const aNorm = normalizeDirectorPhoneDigits(aRaw, cc);
  const bNorm = normalizeDirectorPhoneDigits(bRaw, cc);
  return Boolean(aNorm && bNorm && aNorm === bNorm);
}

export function generateNumericOtp(digits = 6): string {
  const len = Math.max(4, Math.min(8, Math.floor(digits)));
  const mod = 10 ** len;
  const limit = Math.floor(0xffffffff / mod) * mod;
  let value = 0;
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    do {
      globalThis.crypto.getRandomValues(arr);
      value = arr[0];
    } while (value >= limit);
  } else {
    value = Math.floor(Math.random() * mod);
  }
  return String(value % mod).padStart(len, '0');
}

export function sanitizeNtfyTopic(input: string): string {
  const raw = String(input || '').trim();
  if (!raw) return '';
  let slug = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (parsed.hostname.toLowerCase() !== 'ntfy.sh') return '';
      slug = parsed.pathname.replace(/^\/+|\/+$/g, '');
    } catch {
      return '';
    }
  }
  return /^[A-Za-z0-9_-]{8,80}$/.test(slug) ? slug : '';
}

export function sanitizeTelegramConfig(
  botToken: string,
  chatId: string
): { ok: true; botToken: string; chatId: string } | { ok: false; error: string } {
  const t = String(botToken || '').trim();
  const c = String(chatId || '').trim();
  if (!t && !c) return { ok: true, botToken: '', chatId: '' };
  if (!/^\d{6,15}:[A-Za-z0-9_-]{20,64}$/.test(t)) {
    return { ok: false, error: 'Telegram Bot Token format looks invalid (expected 12345678:ABC...).' };
  }
  if (!/^-?\d{5,20}$/.test(c)) {
    return { ok: false, error: 'Telegram Chat ID must be numeric (e.g. 987654321).' };
  }
  return { ok: true, botToken: t, chatId: c };
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(byteLen = 20): string {
  const bytes = new Uint8Array(Math.max(10, byteLen));
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32ToBytes(secret: string): Uint8Array {
  const clean = String(secret || '')
    .toUpperCase()
    .replace(/=+$/g, '')
    .replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function sha1Bytes(data: Uint8Array): Uint8Array {
  const msgLen = data.length;
  const bitLen = msgLen * 8;
  const paddedLen = Math.ceil((msgLen + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data, 0);
  padded[msgLen] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Uint32Array(80);
  const rotl = (x: number, n: number) => ((x << n) | (x >>> (32 - n))) >>> 0;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i++) {
      w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i++) {
      let f = 0;
      let k = 0;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, h0, false);
  outDv.setUint32(4, h1, false);
  outDv.setUint32(8, h2, false);
  outDv.setUint32(12, h3, false);
  outDv.setUint32(16, h4, false);
  return out;
}

function hmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  let k = key;
  if (k.length > blockSize) {
    k = sha1Bytes(k);
  }
  const keyPad = new Uint8Array(blockSize);
  keyPad.set(k, 0);

  const ipad = new Uint8Array(blockSize + message.length);
  const opad = new Uint8Array(blockSize + 20);
  for (let i = 0; i < blockSize; i++) {
    ipad[i] = keyPad[i] ^ 0x36;
    opad[i] = keyPad[i] ^ 0x5c;
  }
  ipad.set(message, blockSize);
  const innerHash = sha1Bytes(ipad);
  opad.set(innerHash, blockSize);
  return sha1Bytes(opad);
}

export function computeTotpCode(
  base32Secret: string,
  timeMs = Date.now(),
  stepSec = 30,
  digits = 6
): string {
  const key = base32ToBytes(base32Secret);
  if (key.length === 0) return '';
  const counter = Math.floor(timeMs / 1000 / stepSec);
  const msg = new Uint8Array(8);
  const dv = new DataView(msg.buffer);
  dv.setUint32(0, Math.floor(counter / 0x100000000), false);
  dv.setUint32(4, counter >>> 0, false);

  const hmac = hmacSha1(key, msg);
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return String(binCode % mod).padStart(digits, '0');
}

export function verifyTotpCode(
  base32Secret: string,
  inputCode: string,
  timeMs = Date.now(),
  windowSteps = 1,
  stepSec = 30,
  digits = 6
): boolean {
  const cleanCode = String(inputCode || '').replace(/\s+/g, '');
  if (!/^\d+$/.test(cleanCode) || cleanCode.length !== digits) return false;
  if (!base32Secret) return false;
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = computeTotpCode(base32Secret, timeMs + delta * stepSec * 1000, stepSec, digits);
    if (candidate.length === cleanCode.length) {
      let diff = 0;
      for (let i = 0; i < candidate.length; i++) {
        diff |= candidate.charCodeAt(i) ^ cleanCode.charCodeAt(i);
      }
      if (diff === 0) return true;
    }
  }
  return false;
}

export function buildTotpOtpAuthUri(opts: {
  secret: string;
  accountName: string;
  issuer?: string;
}): string {
  const issuer = (opts.issuer || 'SmartCampus').trim();
  const label = encodeURIComponent(`${issuer}:${opts.accountName || 'director'}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(opts.secret)}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
}
