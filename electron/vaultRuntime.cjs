var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/utils/electronVaultRuntime.ts
var electronVaultRuntime_exports = {};
__export(electronVaultRuntime_exports, {
  buildOfflineVaultModel: () => buildOfflineVaultModel,
  buildStandaloneDirectorVaultHtml: () => buildStandaloneDirectorVaultHtml,
  buildTotpOtpAuthUri: () => buildTotpOtpAuthUri,
  buildXlsxUint8Array: () => buildXlsxUint8Array,
  createAgileEncryptionSession: () => createAgileEncryptionSession,
  createPortalEncryptionBundle: () => createPortalEncryptionBundle,
  createSalt: () => createSalt,
  deriveVaultKey: () => deriveVaultKey,
  directorPhonesMatch: () => directorPhonesMatch,
  encryptXlsxWithSession: () => encryptXlsxWithSession,
  evaluatePasswordStrength: () => evaluatePasswordStrength,
  generateBase32Secret: () => generateBase32Secret,
  hashPassword: () => hashPassword,
  maskDirectorPhone: () => maskDirectorPhone,
  rotateDirectorPassword: () => rotateDirectorPassword,
  sanitizeNtfyTopic: () => sanitizeNtfyTopic,
  sanitizeTelegramConfig: () => sanitizeTelegramConfig,
  verifyPassword: () => verifyPassword,
  verifyTotpCode: () => verifyTotpCode
});
module.exports = __toCommonJS(electronVaultRuntime_exports);

// src/utils/crypto.ts
function sha256(str) {
  const utf8 = unescape(encodeURIComponent(String(str)));
  const words = [];
  for (let i = 0; i < utf8.length; i++) {
    words[i >> 2] |= (utf8.charCodeAt(i) & 255) << 24 - i % 4 * 8;
  }
  const bitLen = utf8.length * 8;
  words[bitLen >> 5] |= 128 << 24 - bitLen % 32;
  words[(bitLen + 64 >> 9 << 4) + 15] = bitLen;
  const K = [
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ];
  const H = [
    1779033703,
    3144134277,
    1013904242,
    2773480762,
    1359893119,
    2600822924,
    528734635,
    1541459225
  ];
  const rotr = (x, n) => x >>> n | x << 32 - n;
  for (let i = 0; i < words.length; i += 16) {
    const W = new Array(64);
    for (let t = 0; t < 16; t++) W[t] = words[i + t] | 0;
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ W[t - 15] >>> 3;
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ W[t - 2] >>> 10;
      W[t] = W[t - 16] + s0 + W[t - 7] + s1 | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = e & f ^ ~e & g;
      const t1 = h + S1 + ch + K[t] + W[t] | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = a & b ^ a & c ^ b & c;
      const t2 = S0 + maj | 0;
      h = g;
      g = f;
      f = e;
      e = d + t1 | 0;
      d = c;
      c = b;
      b = a;
      a = t1 + t2 | 0;
    }
    H[0] = H[0] + a | 0;
    H[1] = H[1] + b | 0;
    H[2] = H[2] + c | 0;
    H[3] = H[3] + d | 0;
    H[4] = H[4] + e | 0;
    H[5] = H[5] + f | 0;
    H[6] = H[6] + g | 0;
    H[7] = H[7] + h | 0;
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
var DEFAULT_HASH_ITERATIONS = 1500;
function createSalt(byteLen = 12) {
  if (typeof globalThis !== "undefined" && globalThis.crypto?.getRandomValues) {
    const buf = new Uint8Array(byteLen);
    globalThis.crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  let out = "";
  while (out.length < byteLen * 2) {
    out += Math.random().toString(16).slice(2);
  }
  return out.slice(0, byteLen * 2);
}
function hashPassword(password, salt, iterations = DEFAULT_HASH_ITERATIONS) {
  let digest = sha256(`${salt}:${password}`);
  const rounds = Math.max(1, Math.floor(iterations));
  for (let i = 1; i < rounds; i++) {
    digest = sha256(`${digest}:${salt}:${i}`);
  }
  return digest;
}
function verifyPassword(password, salt, expectedHash, iterations) {
  if (!expectedHash) return false;
  const rounds = iterations && iterations >= 1 ? iterations : 1;
  const actual = hashPassword(password, salt, rounds);
  if (actual.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}
function deriveVaultKey(directorPassword, vaultSalt) {
  return hashPassword(`BFA-DIRECTOR-VAULT:${directorPassword}`, vaultSalt, 2e3);
}
function utf8ToBytes(str) {
  return new TextEncoder().encode(str);
}
function bytesToUtf8(bytes) {
  return new TextDecoder().decode(bytes);
}
function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function hexToBytes(hex) {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
function keystreamBlock(vaultKey, iv, blockIdx) {
  const hex = sha256(`${vaultKey}:CTR:${iv}:${blockIdx}`);
  return hexToBytes(hex) || new Uint8Array(32);
}
function encryptForVault(plaintext, vaultKey) {
  if (!plaintext || !vaultKey) return "";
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
function decryptFromVault(vaultCipher, vaultKey) {
  if (!vaultCipher || !vaultKey) return null;
  const parts = vaultCipher.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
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
function evaluatePasswordStrength(password) {
  const checks = {
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    number: /[0-9]/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password)
  };
  if (password.length < 6) {
    return { score: 0, label: "Too Short", checks };
  }
  const variety = [checks.upper, checks.lower, checks.number, checks.symbol].filter(Boolean).length;
  const rawScore = (checks.length ? 1 : 0) + Math.min(3, variety);
  const score = Math.min(4, Math.max(1, rawScore));
  const labels = {
    1: "Weak",
    2: "Fair",
    3: "Good",
    4: "Strong"
  };
  return { score, label: labels[score], checks };
}

// src/utils/directorOtp.ts
function normalizeDirectorPhoneDigits(phone, cc = "92") {
  let d = String(phone || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("00")) d = d.slice(2);
  const cleanCc = String(cc || "92").replace(/\D/g, "") || "92";
  if (d.startsWith("0")) d = cleanCc + d.slice(1);
  else if (d.length === 10 && !d.startsWith(cleanCc)) d = cleanCc + d;
  return d;
}
function maskDirectorPhone(phone) {
  const raw = String(phone || "").replace(/\D/g, "");
  if (!raw) return "";
  if (raw.length <= 4) return "\u2022\u2022\u2022\u2022";
  return `${"\u2022".repeat(Math.min(8, raw.length - 4))}${raw.slice(-4)}`;
}
function directorPhonesMatch(savedPhone, enteredPhone, cc = "92") {
  const aRaw = String(savedPhone || "").replace(/\D/g, "");
  const bRaw = String(enteredPhone || "").replace(/\D/g, "");
  if (!aRaw || !bRaw || aRaw.length < 6 || bRaw.length < 6) return false;
  if (aRaw === bRaw) return true;
  const aNorm = normalizeDirectorPhoneDigits(aRaw, cc);
  const bNorm = normalizeDirectorPhoneDigits(bRaw, cc);
  return Boolean(aNorm && bNorm && aNorm === bNorm);
}
function sanitizeNtfyTopic(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  let slug = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (parsed.hostname.toLowerCase() !== "ntfy.sh") return "";
      slug = parsed.pathname.replace(/^\/+|\/+$/g, "");
    } catch {
      return "";
    }
  }
  return /^[A-Za-z0-9_-]{8,80}$/.test(slug) ? slug : "";
}
function sanitizeTelegramConfig(botToken, chatId) {
  const t = String(botToken || "").trim();
  const c = String(chatId || "").trim();
  if (!t && !c) return { ok: true, botToken: "", chatId: "" };
  if (!/^\d{6,15}:[A-Za-z0-9_-]{20,64}$/.test(t)) {
    return { ok: false, error: "Telegram Bot Token format looks invalid (expected 12345678:ABC...)." };
  }
  if (!/^-?\d{5,20}$/.test(c)) {
    return { ok: false, error: "Telegram Chat ID must be numeric (e.g. 987654321)." };
  }
  return { ok: true, botToken: t, chatId: c };
}
var BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function generateBase32Secret(byteLen = 20) {
  const bytes = new Uint8Array(Math.max(10, byteLen));
  if (typeof globalThis !== "undefined" && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let bits = 0;
  let value = 0;
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    value = value << 8 | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[value >>> bits - 5 & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[value << 5 - bits & 31];
  }
  return out;
}
function base32ToBytes(secret) {
  const clean = String(secret || "").toUpperCase().replace(/=+$/g, "").replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx < 0) continue;
    value = value << 5 | idx;
    bits += 5;
    if (bits >= 8) {
      out.push(value >>> bits - 8 & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}
function sha1Bytes(data) {
  const msgLen = data.length;
  const bitLen = msgLen * 8;
  const paddedLen = Math.ceil((msgLen + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data, 0);
  padded[msgLen] = 128;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 4294967296), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);
  let h0 = 1732584193;
  let h1 = 4023233417;
  let h2 = 2562383102;
  let h3 = 271733878;
  let h4 = 3285377520;
  const w = new Uint32Array(80);
  const rotl = (x, n) => (x << n | x >>> 32 - n) >>> 0;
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
        f = b & c | ~b & d;
        k = 1518500249;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 1859775393;
      } else if (i < 60) {
        f = b & c | b & d | c & d;
        k = 2400959708;
      } else {
        f = b ^ c ^ d;
        k = 3395469782;
      }
      const temp = rotl(a, 5) + f + e + k + w[i] >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }
    h0 = h0 + a >>> 0;
    h1 = h1 + b >>> 0;
    h2 = h2 + c >>> 0;
    h3 = h3 + d >>> 0;
    h4 = h4 + e >>> 0;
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
function hmacSha1(key, message) {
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
    ipad[i] = keyPad[i] ^ 54;
    opad[i] = keyPad[i] ^ 92;
  }
  ipad.set(message, blockSize);
  const innerHash = sha1Bytes(ipad);
  opad.set(innerHash, blockSize);
  return sha1Bytes(opad);
}
function computeTotpCode(base32Secret, timeMs = Date.now(), stepSec = 30, digits = 6) {
  const key = base32ToBytes(base32Secret);
  if (key.length === 0) return "";
  const counter = Math.floor(timeMs / 1e3 / stepSec);
  const msg = new Uint8Array(8);
  const dv = new DataView(msg.buffer);
  dv.setUint32(0, Math.floor(counter / 4294967296), false);
  dv.setUint32(4, counter >>> 0, false);
  const hmac = hmacSha1(key, msg);
  const offset = hmac[hmac.length - 1] & 15;
  const binCode = (hmac[offset] & 127) << 24 | (hmac[offset + 1] & 255) << 16 | (hmac[offset + 2] & 255) << 8 | hmac[offset + 3] & 255;
  const mod = 10 ** digits;
  return String(binCode % mod).padStart(digits, "0");
}
function verifyTotpCode(base32Secret, inputCode, timeMs = Date.now(), windowSteps = 1, stepSec = 30, digits = 6) {
  const cleanCode = String(inputCode || "").replace(/\s+/g, "");
  if (!/^\d+$/.test(cleanCode) || cleanCode.length !== digits) return false;
  if (!base32Secret) return false;
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = computeTotpCode(base32Secret, timeMs + delta * stepSec * 1e3, stepSec, digits);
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
function buildTotpOtpAuthUri(opts) {
  const issuer = (opts.issuer || "SmartCampus").trim();
  const label = encodeURIComponent(`${issuer}:${opts.accountName || "director"}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(opts.secret)}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
}

// src/utils/academyLogic.ts
function todayISO(now = /* @__PURE__ */ new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function formatTime12h(now = /* @__PURE__ */ new Date()) {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dayName = days[now.getDay()];
  const monthName = months[now.getMonth()];
  const day = now.getDate();
  const year = now.getFullYear();
  let hours = now.getHours();
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  if (hours === 0) hours = 12;
  const hh = String(hours).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `${dayName}, ${monthName} ${day}, ${year} \xB7 ${hh}:${mm}:${ss} ${ampm}`;
}
function uid(prefix) {
  return `${prefix}-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}
function createSecurityEvent(actor, role, action, status, target) {
  return {
    id: uid("SEC"),
    timestamp: formatTime12h(/* @__PURE__ */ new Date()),
    actor,
    role,
    action,
    target,
    status
  };
}
function rotateDirectorPassword(db, directorId, oldVaultKey, newPassword) {
  const newVaultSalt = createSalt(16);
  const newVaultKey = deriveVaultKey(newPassword, newVaultSalt);
  const newDirSalt = createSalt();
  const iterations = DEFAULT_HASH_ITERATIONS;
  const updatedUsers = db.users.map((u) => {
    if (u.id === directorId) {
      return {
        ...u,
        salt: newDirSalt,
        passwordHash: hashPassword(newPassword, newDirSalt, iterations),
        hashIterations: iterations,
        passwordUpdatedAt: todayISO()
      };
    }
    if (u.vaultCipher && oldVaultKey) {
      const plain = decryptFromVault(u.vaultCipher, oldVaultKey);
      if (plain !== null) {
        return {
          ...u,
          vaultCipher: encryptForVault(plain, newVaultKey)
        };
      }
    }
    return u;
  });
  const dir = updatedUsers.find((u) => u.id === directorId);
  const event = createSecurityEvent(
    dir?.name || "Director",
    "director",
    "Rotated Master Password & re-encrypted credential vault",
    "success"
  );
  const nextRoleConn = db.securityConfig?.roleConnectionPasswords ? Object.fromEntries(
    Object.entries(db.securityConfig.roleConnectionPasswords).map(([r, cred]) => {
      if (!cred) return [r, cred];
      if (cred.vaultCipher && oldVaultKey) {
        const plain = decryptFromVault(cred.vaultCipher, oldVaultKey);
        if (plain !== null) {
          return [r, { ...cred, vaultCipher: encryptForVault(plain, newVaultKey) }];
        }
      }
      return [r, cred];
    })
  ) : void 0;
  return {
    db: {
      ...db,
      users: updatedUsers,
      securityConfig: {
        ...db.securityConfig,
        vaultSalt: newVaultSalt,
        ...nextRoleConn ? { roleConnectionPasswords: nextRoleConn } : {}
      },
      securityLogs: [event, ...db.securityLogs || []].slice(0, 100)
    },
    newVaultKey
  };
}

// src/utils/xlsxOffcrypto.ts
var CFBF_MAGIC = new Uint8Array([208, 207, 17, 224, 161, 177, 26, 225]);
var FREESECT = 4294967295;
var ENDOFCHAIN = 4294967294;
var FATSECT = 4294967293;
var NOSTREAM = 4294967295;
var SECTOR_SIZE = 512;
var MINI_SECTOR_SIZE = 64;
var MINI_CUTOFF = 4096;
var BLK_VERIFIER_INPUT = new Uint8Array([254, 167, 210, 118, 59, 75, 158, 121]);
var BLK_VERIFIER_VALUE = new Uint8Array([215, 170, 15, 109, 48, 97, 52, 78]);
var BLK_KEY_VALUE = new Uint8Array([20, 110, 11, 231, 171, 172, 208, 214]);
var BLK_HMAC_KEY = new Uint8Array([95, 178, 173, 1, 12, 185, 225, 246]);
var BLK_HMAC_VALUE = new Uint8Array([160, 103, 127, 2, 178, 44, 132, 51]);
function getSubtle() {
  const s = globalThis.crypto?.subtle;
  if (!s) {
    throw new Error("WebCrypto SubtleCrypto API is unavailable in this environment.");
  }
  return s;
}
function randomBytes(length) {
  const out = new Uint8Array(length);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  throw new Error("Cryptographically secure random generator unavailable.");
}
function canonicalDirectorSecret(directorUsername, directorPassword) {
  const uname = String(directorUsername || "").trim().toLowerCase();
  return `${uname}:${String(directorPassword || "")}`;
}
function bytesToHex2(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function hexToBytes2(hex) {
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
function bytesToBase64(bytes) {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  const CHUNK = 32768;
  const parts = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  }
  return btoa(parts.join(""));
}
function concatBytes(...chunks) {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}
function le32(n) {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, n >>> 0, true);
  return buf;
}
function le64(n) {
  const buf = new Uint8Array(8);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, n >>> 0, true);
  dv.setUint32(4, Math.floor(n / 4294967296) >>> 0, true);
  return buf;
}
function encodeUtf16Le(str) {
  const out = new Uint8Array(str.length * 2);
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[i * 2] = code & 255;
    out[i * 2 + 1] = code >> 8 & 255;
  }
  return out;
}
function toArrayBuffer(u8) {
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  return copy.buffer;
}
async function digestSha(alg, data) {
  const buf = await getSubtle().digest(alg, toArrayBuffer(data));
  return new Uint8Array(buf);
}
async function aesCbcEncryptZeroPadded(keyBytes, ivBytes, plainBytes) {
  const paddedLen = Math.ceil(Math.max(1, plainBytes.length) / 16) * 16;
  const padded = new Uint8Array(paddedLen);
  padded.set(plainBytes);
  const key = await getSubtle().importKey(
    "raw",
    toArrayBuffer(keyBytes),
    { name: "AES-CBC" },
    false,
    ["encrypt"]
  );
  const full = new Uint8Array(
    await getSubtle().encrypt(
      { name: "AES-CBC", iv: toArrayBuffer(ivBytes.subarray(0, 16)) },
      key,
      toArrayBuffer(padded)
    )
  );
  return full.subarray(0, paddedLen);
}
async function hmacSha(alg, keyBytes, data) {
  const key = await getSubtle().importKey(
    "raw",
    toArrayBuffer(keyBytes),
    { name: "HMAC", hash: alg },
    false,
    ["sign"]
  );
  return new Uint8Array(await getSubtle().sign("HMAC", key, toArrayBuffer(data)));
}
async function deriveAgileIntermediateHash(secret, salt, spinCount, hashAlg = "SHA-512") {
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
async function deriveAgileBlockKey(intermediateHash, blockKey, keyByteLen = 32, hashAlg = "SHA-512") {
  const full = await digestSha(hashAlg, concatBytes(intermediateHash, blockKey));
  if (full.length >= keyByteLen) return full.subarray(0, keyByteLen);
  const out = new Uint8Array(keyByteLen).fill(54);
  out.set(full.subarray(0, Math.min(full.length, keyByteLen)));
  return out;
}
async function deriveAgileSegmentIv(keyDataSalt, blockIndexOrKey, blockSize = 16, hashAlg = "SHA-512") {
  const suffix = typeof blockIndexOrKey === "number" ? le32(blockIndexOrKey) : blockIndexOrKey;
  const full = await digestSha(hashAlg, concatBytes(keyDataSalt, suffix));
  return full.subarray(0, blockSize);
}
async function buildOoxmlProtectionAttributes(directorUsername, directorPassword, spinCount = 2e4) {
  const secret = canonicalDirectorSecret(directorUsername, directorPassword);
  const salt = randomBytes(16);
  const hashBytes = await deriveAgileIntermediateHash(secret, salt, spinCount, "SHA-512");
  const saltB64 = bytesToBase64(salt);
  const hashB64 = bytesToBase64(hashBytes);
  return {
    sheetProtectionAttr: `algorithmName="SHA-512" hashValue="${hashB64}" saltValue="${saltB64}" spinCount="${spinCount}" sheet="1" objects="1" scenarios="1" formatCells="1" formatColumns="1" formatRows="1" insertColumns="1" insertRows="1" insertHyperlinks="1" deleteColumns="1" deleteRows="1"`,
    workbookProtectionAttr: `workbookAlgorithmName="SHA-512" workbookHashValue="${hashB64}" workbookSaltValue="${saltB64}" workbookSpinCount="${spinCount}" lockStructure="1" lockWindows="1"`
  };
}
function writeDirEntry(buf, offset, opts) {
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
function buildCfbfWorkbook(encryptionInfoBytes, encryptedPackageBytes) {
  const infoInMini = encryptionInfoBytes.length < MINI_CUTOFF;
  const pkgInMini = encryptedPackageBytes.length < MINI_CUTOFF;
  const infoMiniSectors = infoInMini ? Math.max(1, Math.ceil(encryptionInfoBytes.length / MINI_SECTOR_SIZE)) : 0;
  const pkgMiniSectors = pkgInMini ? Math.max(1, Math.ceil(encryptedPackageBytes.length / MINI_SECTOR_SIZE)) : 0;
  const totalMiniSectors = infoMiniSectors + pkgMiniSectors;
  const miniStreamTotalBytes = totalMiniSectors * MINI_SECTOR_SIZE;
  const miniStreamRegularSectors = totalMiniSectors > 0 ? Math.max(1, Math.ceil(miniStreamTotalBytes / SECTOR_SIZE)) : 0;
  const miniFatSectors = totalMiniSectors > 0 ? Math.max(1, Math.ceil(totalMiniSectors * 4 / SECTOR_SIZE)) : 0;
  const infoRegularSectors = infoInMini ? 0 : Math.max(1, Math.ceil(encryptionInfoBytes.length / SECTOR_SIZE));
  const pkgRegularSectors = pkgInMini ? 0 : Math.max(1, Math.ceil(encryptedPackageBytes.length / SECTOR_SIZE));
  const dirSectors = 1;
  let fatSectors = 1;
  let difatSectors = 0;
  for (let pass = 0; pass < 6; pass++) {
    const nonFatCount = dirSectors + miniFatSectors + miniStreamRegularSectors + infoRegularSectors + pkgRegularSectors + difatSectors;
    const totalNeeded = nonFatCount + fatSectors;
    const nextFat = Math.max(1, Math.ceil(totalNeeded * 4 / SECTOR_SIZE));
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
  out.set(CFBF_MAGIC, 0);
  headerDv.setUint16(24, 62, true);
  headerDv.setUint16(26, 3, true);
  headerDv.setUint16(28, 65534, true);
  headerDv.setUint16(30, 9, true);
  headerDv.setUint16(32, 6, true);
  headerDv.setUint32(44, fatSectors, true);
  headerDv.setUint32(48, dirStart, true);
  headerDv.setUint32(56, MINI_CUTOFF, true);
  headerDv.setUint32(60, miniFatStart, true);
  headerDv.setUint32(64, miniFatSectors, true);
  headerDv.setUint32(68, difatStart, true);
  headerDv.setUint32(72, difatSectors, true);
  for (let i = 0; i < 109; i++) {
    headerDv.setUint32(76 + i * 4, i < fatSectors ? fatStart + i : FREESECT, true);
  }
  for (let d = 0; d < difatSectors; d++) {
    const secOff = (1 + difatStart + d) * SECTOR_SIZE;
    const dv = new DataView(out.buffer, secOff, SECTOR_SIZE);
    for (let j = 0; j < 127; j++) {
      const fIdx = 109 + d * 127 + j;
      dv.setUint32(j * 4, fIdx < fatSectors ? fatStart + fIdx : FREESECT, true);
    }
    dv.setUint32(127 * 4, d + 1 < difatSectors ? difatStart + d + 1 : ENDOFCHAIN, true);
  }
  const fatEntries = new Uint32Array(fatSectors * (SECTOR_SIZE / 4)).fill(FREESECT);
  for (let i = 0; i < fatSectors; i++) fatEntries[fatStart + i] = FATSECT;
  for (let i = 0; i < difatSectors; i++) fatEntries[difatStart + i] = 4294967292;
  const linkChain = (start, count) => {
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
  const dirOff = (1 + dirStart) * SECTOR_SIZE;
  writeDirEntry(out, dirOff, {
    name: "Root Entry",
    type: 5,
    color: 1,
    child: 1,
    startSector: totalMiniSectors > 0 ? miniStreamStart : ENDOFCHAIN,
    size: miniStreamTotalBytes
  });
  writeDirEntry(out, dirOff + 128, {
    name: "EncryptionInfo",
    type: 2,
    color: 1,
    rightSibling: 2,
    startSector: infoInMini ? infoMiniStart : infoRegularStart,
    size: encryptionInfoBytes.length
  });
  writeDirEntry(out, dirOff + 256, {
    name: "EncryptedPackage",
    type: 2,
    color: 0,
    startSector: pkgInMini ? pkgMiniStart : pkgRegularStart,
    size: encryptedPackageBytes.length
  });
  writeDirEntry(out, dirOff + 384, {
    name: "",
    type: 0,
    color: 0,
    startSector: 0,
    size: 0
  });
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
async function createAgileEncryptionSession(directorUsername, directorPassword, spinCount = 1e5) {
  const secret = canonicalDirectorSecret(directorUsername, directorPassword);
  const keyDataSalt = randomBytes(16);
  const pkeSalt = randomBytes(16);
  const packageKey = randomBytes(32);
  const hmacKey = randomBytes(64);
  const verifierInput = randomBytes(16);
  const intermediateHash = await deriveAgileIntermediateHash(secret, pkeSalt, spinCount, "SHA-512");
  const verifierInputKey = await deriveAgileBlockKey(intermediateHash, BLK_VERIFIER_INPUT, 32, "SHA-512");
  const verifierValueKey = await deriveAgileBlockKey(intermediateHash, BLK_VERIFIER_VALUE, 32, "SHA-512");
  const keyValueKey = await deriveAgileBlockKey(intermediateHash, BLK_KEY_VALUE, 32, "SHA-512");
  const verifierHashPlain = await digestSha("SHA-512", verifierInput);
  const encryptedVerifierHashInput = await aesCbcEncryptZeroPadded(verifierInputKey, pkeSalt, verifierInput);
  const encryptedVerifierHashValue = await aesCbcEncryptZeroPadded(verifierValueKey, pkeSalt, verifierHashPlain);
  const encryptedKeyValue = await aesCbcEncryptZeroPadded(keyValueKey, pkeSalt, packageKey);
  const hmacKeyIv = await deriveAgileSegmentIv(keyDataSalt, BLK_HMAC_KEY, 16, "SHA-512");
  const encryptedHmacKey = await aesCbcEncryptZeroPadded(packageKey, hmacKeyIv, hmacKey);
  const protection = await buildOoxmlProtectionAttributes(directorUsername, directorPassword, 2e4);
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
    credentialMode: "director_username_and_password",
    directorUsername: directorUsername.trim(),
    encryptionInfoXml: templateXml,
    packageKeyHex: bytesToHex2(packageKey),
    keyDataSaltHex: bytesToHex2(keyDataSalt),
    hmacKeyHex: bytesToHex2(hmacKey),
    sheetProtectionAttr: protection.sheetProtectionAttr,
    workbookProtectionAttr: protection.workbookProtectionAttr
  };
}
async function encryptXlsxWithSession(xlsxZipBytes, session) {
  const packageKey = hexToBytes2(session.packageKeyHex);
  const keyDataSalt = hexToBytes2(session.keyDataSaltHex);
  const hmacKey = hexToBytes2(session.hmacKeyHex);
  const segmentSize = 4096;
  const segmentCount = Math.max(1, Math.ceil(xlsxZipBytes.length / segmentSize));
  const encryptedSegments = [le64(xlsxZipBytes.length)];
  for (let i = 0; i < segmentCount; i++) {
    const start = i * segmentSize;
    const chunk = xlsxZipBytes.subarray(start, Math.min(xlsxZipBytes.length, start + segmentSize));
    const iv = await deriveAgileSegmentIv(keyDataSalt, i, 16, "SHA-512");
    const encChunk = await aesCbcEncryptZeroPadded(packageKey, iv, chunk);
    encryptedSegments.push(encChunk);
  }
  const encryptedPackageBytes = concatBytes(...encryptedSegments);
  const hmacPlain = await hmacSha("SHA-512", hmacKey, encryptedPackageBytes);
  const hmacValIv = await deriveAgileSegmentIv(keyDataSalt, BLK_HMAC_VALUE, 16, "SHA-512");
  const encryptedHmacVal = await aesCbcEncryptZeroPadded(packageKey, hmacValIv, hmacPlain);
  const xmlText = session.encryptionInfoXml.replace("__HMAC_VALUE__", bytesToBase64(encryptedHmacVal));
  const xmlBytes = new TextEncoder().encode(xmlText);
  const infoHeader = concatBytes(le32(262148), le32(64));
  const encryptionInfoBytes = concatBytes(infoHeader, xmlBytes);
  return buildCfbfWorkbook(encryptionInfoBytes, encryptedPackageBytes);
}
async function createPortalEncryptionBundle(directorUsername, directorPassword, iterations = 15e4) {
  const secretBytes = new TextEncoder().encode(canonicalDirectorSecret(directorUsername, directorPassword));
  const salt = randomBytes(16);
  const dekRaw = randomBytes(32);
  const wrapIv = randomBytes(12);
  const keyMat = await getSubtle().importKey("raw", toArrayBuffer(secretBytes), "PBKDF2", false, ["deriveKey"]);
  const kek = await getSubtle().deriveKey(
    { name: "PBKDF2", salt: toArrayBuffer(salt), iterations, hash: "SHA-256" },
    keyMat,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );
  const wrappedDek = new Uint8Array(
    await getSubtle().encrypt({ name: "AES-GCM", iv: toArrayBuffer(wrapIv) }, kek, toArrayBuffer(dekRaw))
  );
  return {
    version: 1,
    alg: "AES-GCM-256",
    kdf: "PBKDF2-SHA256",
    iterations,
    saltB64: bytesToBase64(salt),
    wrappedKeyIvB64: bytesToBase64(wrapIv),
    wrappedDekB64: bytesToBase64(wrappedDek),
    dekRawHex: bytesToHex2(dekRaw)
  };
}
async function buildStandaloneDirectorVaultHtml(model, bundle) {
  const dekBytes = hexToBytes2(bundle.dekRawHex);
  const dataIv = randomBytes(12);
  const plainJson = JSON.stringify(model);
  const aesKey = await getSubtle().importKey("raw", toArrayBuffer(dekBytes), { name: "AES-GCM" }, false, ["encrypt"]);
  const cipherBytes = new Uint8Array(
    await getSubtle().encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(dataIv) },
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
    updated: model.generatedAt
  };
  const safeEnvelopeJson = JSON.stringify(envelope).replace(/</g, "\\u003c");
  const safeTitle = model.academyName.replace(/[<>&"]/g, "");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${safeTitle} \u2014 Director Encrypted Offline Vault</title>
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
      document.getElementById('acadTitle').textContent = model.academyName + ' \u2014 Offline Director Vault';
      document.getElementById('vaultMeta').textContent = 'Synced: ' + model.generatedAt + ' \xB7 ' + model.sheets.length + ' sheets (AES-256-GCM Encrypted)';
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

// src/utils/exportRestore.ts
var CRC_TABLE = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(u8) {
  let c = -1;
  for (let i = 0; i < u8.length; i++) {
    c = CRC_TABLE[(c ^ u8[i]) & 255] ^ c >>> 8;
  }
  return ~c >>> 0;
}
function zipStoreBytes(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const d = /* @__PURE__ */ new Date();
  const dt = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1;
  const dd = Math.max(1980, d.getFullYear()) - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
  for (const f of files) {
    const nm = enc.encode(f.name);
    const data = enc.encode(f.text);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 67324752, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 2048, true);
    local.setUint16(10, dt, true);
    local.setUint16(12, dd, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nm.length, true);
    parts.push(new Uint8Array(local.buffer), nm, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 33639248, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 2048, true);
    cen.setUint16(12, dt, true);
    cen.setUint16(14, dd, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, nm.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nm);
    offset += 30 + nm.length + data.length;
  }
  const csz = central.reduce((n, b) => n + b.byteLength, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 101010256, true);
  eocd.setUint16(8, files.length, true);
  eocd.setUint16(10, files.length, true);
  eocd.setUint32(12, csz, true);
  eocd.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(eocd.buffer)];
  const total = all.reduce((n, b) => n + b.byteLength, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of all) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}
function xmlEsc(v) {
  return String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function colLetter(i) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    s = String.fromCharCode(65 + (n - 1) % 26) + s;
  }
  return s;
}
function sheetXml(rows, sheetProtectionAttr) {
  const nc = Math.max(1, ...rows.map((r) => r.length));
  const widths = Array.from(
    { length: nc },
    (_, c) => Math.min(50, Math.max(10, ...rows.slice(0, 200).map((r) => String(r[c] ?? "").length + 2)))
  );
  const data = rows.map(
    (r, i) => `<row r="${i + 1}">` + r.map((v, c) => {
      if (v === null || v === void 0 || v === "") return "";
      const ref = colLetter(c) + (i + 1);
      const s = i ? "" : ' s="1"';
      return typeof v === "number" && Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    }).join("") + "</row>"
  ).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((x, i) => `<col min="${i + 1}" max="${i + 1}" width="${x}" customWidth="1"/>`).join("")}</cols><sheetData>${data}</sheetData>${sheetProtectionAttr ? `<sheetProtection ${sheetProtectionAttr}/>` : ""}${rows.length > 1 ? `<autoFilter ref="A1:${colLetter(nc - 1)}${rows.length}"/>` : ""}</worksheet>`;
}
var SHEET_LABELS = {
  students: "Students",
  admissions: "Admissions",
  attendance: "Attendance",
  exams: "Exams",
  results: "Results",
  fees: "Payments",
  expenses: "Expenses",
  guardians: "Guardians",
  subjects: "Subjects",
  staff: "Staff",
  staffAttendance: "Staff Attendance",
  timetable: "Timetable",
  notices: "Notices",
  staffTasks: "Staff Tasks",
  gateLogs: "Gate Logs",
  classes: "Classes",
  feeStructureColumns: "Fee Columns",
  feeStructures: "Fee Structure",
  feeTypes: "Fee Types",
  salaryRecords: "Salary Increments",
  biometricProfiles: "Biometric Profiles",
  biometricLogs: "Biometric Logs"
};
var EXPORTABLE_ARRAY_KEYS = [
  "students",
  "admissions",
  "attendance",
  "exams",
  "results",
  "fees",
  "expenses",
  "guardians",
  "subjects",
  "staff",
  "staffAttendance",
  "timetable",
  "notices",
  "staffTasks",
  "gateLogs",
  "classes",
  "feeStructureColumns",
  "feeStructures",
  "feeTypes",
  "salaryRecords",
  "biometricProfiles",
  "biometricLogs"
];
function getTableRows(db, key) {
  const arr = db[key] || [];
  if (!arr.length) {
    return [[key === "classes" || key === "feeTypes" ? "name" : "id"]];
  }
  if (typeof arr[0] === "string") {
    return [["name"], ...arr.map((x) => [x])];
  }
  const recs = arr;
  const keys = Array.from(new Set(recs.flatMap((r) => Object.keys(r || {})))).filter((k) => k !== "photo" && k !== "rollCls" && k !== "customFields").sort((x, y) => x === "id" ? -1 : y === "id" ? 1 : 0);
  const schemaFields = db.customFieldSchemas?.[String(key)] || [];
  const customKeys = Array.from(
    /* @__PURE__ */ new Set([
      ...schemaFields.map((f) => f.key),
      ...recs.flatMap(
        (r) => r?.customFields && typeof r.customFields === "object" ? Object.keys(r.customFields) : []
      )
    ])
  );
  const customHeaderMap = new Map(schemaFields.map((f) => [f.key, f.label]));
  const hasStudentId = keys.includes("studentId");
  const studentById = new Map(db.students.map((s) => [s.id, s]));
  return [
    [
      ...keys,
      ...customKeys.map((ck) => customHeaderMap.get(ck) || ck),
      ...hasStudentId ? ["Student Name (info)", "Class (info)"] : []
    ],
    ...recs.map((r) => {
      const stu = hasStudentId ? studentById.get(String(r.studentId || "")) : void 0;
      const cf = r.customFields && typeof r.customFields === "object" ? r.customFields : {};
      return [
        ...keys.map((c) => {
          const v = r[c];
          return v && typeof v === "object" ? JSON.stringify(v) : v;
        }),
        ...customKeys.map((ck) => {
          const cv = cf[ck];
          if (cv === void 0 || cv === null) return "";
          if (typeof cv === "boolean") return cv ? "Yes" : "No";
          return cv;
        }),
        ...hasStudentId ? [stu?.name || "Unknown", stu?.className || ""] : []
      ];
    })
  ];
}
function buildDirectorSheetCollection(db, includeFullJsonSheet = false, opts) {
  const used = /* @__PURE__ */ new Set();
  const sheets = [];
  const addSheet = (rawName, rows) => {
    let s = String(rawName).replace(/[[\]*?:/\\]/g, " ").trim().slice(0, 31) || "Sheet";
    const base = s;
    let i = 2;
    while (used.has(s.toLowerCase())) {
      s = `${base.slice(0, 28)} ${i++}`;
    }
    used.add(s.toLowerCase());
    sheets.push({ name: s, rows });
  };
  for (const k of EXPORTABLE_ARRAY_KEYS) {
    addSheet(SHEET_LABELS[String(k)] || String(k), getTableRows(db, k));
  }
  if (opts?.includeSecuritySheets) {
    const vk = opts.directorVaultKey || null;
    addSheet("Staff & User Passwords", [
      [
        "User ID",
        "Name",
        "Username",
        "Role",
        "Phone",
        "Password (Director Vault)",
        "Active",
        "Designation",
        "Shift",
        "Classes",
        "Student ID",
        "Password Updated",
        "Created At"
      ],
      ...(db.users || []).map((u) => {
        const plainPw = u.vaultCipher ? decryptFromVault(u.vaultCipher, vk) : null;
        return [
          u.id,
          u.name,
          u.username,
          u.role,
          u.phone || "",
          plainPw || (u.passwordHash ? "[Salted Hash Only \u2014 Reset Password to Store in Vault]" : ""),
          u.active ? "Active" : "Disabled",
          u.designation || "",
          u.shift || "",
          Array.isArray(u.classes) ? u.classes.join(", ") : "",
          u.studentId || "",
          u.passwordUpdatedAt || "",
          u.createdAt || ""
        ];
      })
    ]);
    const roleMap = db.securityConfig?.roleConnectionPasswords || {};
    addSheet("Role Connection Passwords", [
      ["Role", "Portal Connection Password (Director Vault)", "Updated At"],
      ...Object.entries(roleMap).map(([roleKey, cred]) => {
        const plainConn = cred?.vaultCipher ? decryptFromVault(cred.vaultCipher, vk) : null;
        return [
          roleKey,
          plainConn || "[Salted Hash Only]",
          cred?.updatedAt || ""
        ];
      })
    ]);
    addSheet("Security & Audit Logs", [
      ["Event ID", "Timestamp", "Actor", "Role", "Action", "Target", "Status"],
      ...(db.securityLogs || []).map((ev) => [
        ev.id,
        ev.timestamp,
        ev.actor,
        ev.role,
        ev.action,
        ev.target || "",
        ev.status
      ])
    ]);
    addSheet("App Configuration", [
      ["Setting Key", "Value"],
      ["Academy Name", db.securityConfig?.academyName || "SmartCampus"],
      ["Institution Level", db.securityConfig?.institutionLevel || "all"],
      ["Auto Lock (Minutes)", db.securityConfig?.autoLockMinutes ?? 15],
      ["Max Failed Login Attempts", db.securityConfig?.maxFailedAttempts ?? 5],
      ["Director Phone (Masked)", db.securityConfig?.otpMeta?.maskedPhone || "Not Set"],
      ["OTP Notifications (ntfy / Telegram / Authenticator)", `${Boolean(db.securityConfig?.otpMeta?.ntfyEnabled)} / ${Boolean(db.securityConfig?.otpMeta?.telegramEnabled)} / ${Boolean(db.securityConfig?.otpMeta?.totpEnabled)}`],
      ["Encrypted Vault Folder", db.securityConfig?.directorVaultMeta?.serverFolderPath || db.securityConfig?.directorVaultMeta?.folderLabel || "Not Configured"],
      ["Last Vault Sync", db.securityConfig?.directorVaultMeta?.lastVaultSyncAt || "Pending"],
      ["WhatsApp Country Code", db.autoSettings?.cc || "92"],
      ["Default Language", db.autoSettings?.lang || "rur"]
    ]);
  }
  const now = (/* @__PURE__ */ new Date()).toLocaleString();
  addSheet("Summary", [
    ["Sheet No", "Table", "Records", "Last Updated"],
    ...EXPORTABLE_ARRAY_KEYS.map((k, idx) => [
      idx + 1,
      SHEET_LABELS[String(k)] || String(k),
      Array.isArray(db[k]) ? db[k].length : 0,
      now
    ])
  ]);
  if (includeFullJsonSheet) {
    const raw = JSON.stringify({ ...db, restorePoints: [] });
    const chunks = [["chunk", "json"]];
    for (let i = 0; i < raw.length; i += 24e3) {
      chunks.push([Math.floor(i / 24e3), raw.slice(i, i + 24e3)]);
    }
    addSheet("Full Backup JSON", chunks);
  }
  return sheets;
}
function buildOfflineVaultModel(db, directorVaultKey) {
  const sheets = buildDirectorSheetCollection(db, false, {
    directorVaultKey,
    includeSecuritySheets: true
  });
  return {
    academyName: db.securityConfig?.academyName || "SmartCampus",
    generatedAt: (/* @__PURE__ */ new Date()).toLocaleString(),
    sheetCount: sheets.length,
    sheets: sheets.map((s) => ({
      name: s.name,
      rows: s.rows.map(
        (r) => r.map((cell) => typeof cell === "number" || typeof cell === "boolean" ? cell : String(cell ?? ""))
      )
    }))
  };
}
function buildXlsxFiles(db, includeFullJsonSheet = false, opts) {
  const sheets = buildDirectorSheetCollection(db, includeFullJsonSheet, opts);
  const M = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const files = [
    {
      name: "[Content_Types].xml",
      text: H + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map(
        (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      ).join("")}</Types>`
    },
    {
      name: "_rels/.rels",
      text: H + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`
    },
    {
      name: "xl/workbook.xml",
      text: H + `<workbook xmlns="${M}" xmlns:r="${R}">${opts?.workbookProtectionAttr ? `<workbookProtection ${opts.workbookProtectionAttr}/>` : ""}<sheets>${sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      text: H + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`
    },
    {
      name: "xl/styles.xml",
      text: H + `<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
    },
    ...sheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      text: sheetXml(s.rows, opts?.sheetProtectionAttr)
    }))
  ];
  return files;
}
function buildXlsxUint8Array(db, includeFullJsonSheet = false, opts) {
  return zipStoreBytes(buildXlsxFiles(db, includeFullJsonSheet, opts));
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  buildOfflineVaultModel,
  buildStandaloneDirectorVaultHtml,
  buildTotpOtpAuthUri,
  buildXlsxUint8Array,
  createAgileEncryptionSession,
  createPortalEncryptionBundle,
  createSalt,
  deriveVaultKey,
  directorPhonesMatch,
  encryptXlsxWithSession,
  evaluatePasswordStrength,
  generateBase32Secret,
  hashPassword,
  maskDirectorPhone,
  rotateDirectorPassword,
  sanitizeNtfyTopic,
  sanitizeTelegramConfig,
  verifyPassword,
  verifyTotpCode
});
