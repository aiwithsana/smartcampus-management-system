import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTotpOtpAuthUri,
  computeTotpCode,
  directorPhonesMatch,
  generateBase32Secret,
  generateNumericOtp,
  maskDirectorPhone,
  sanitizeNtfyTopic,
  sanitizeTelegramConfig,
  verifyTotpCode,
} from './directorOtp';

test('directorPhonesMatch compares local 03xx, +92, and 0092 formats accurately and masks safely', () => {
  assert.equal(directorPhonesMatch('+92 300 1234567', '03001234567'), true);
  assert.equal(directorPhonesMatch('0300-1234567', '00923001234567'), true);
  assert.equal(directorPhonesMatch('03001234567', '03009999999'), false);
  assert.equal(directorPhonesMatch('', '03001234567'), false);

  assert.equal(maskDirectorPhone('+92 300 1234567'), '••••••••4567');
  assert.equal(maskDirectorPhone('1234'), '••••');
});

test('generateNumericOtp returns cryptographic fixed-width numeric codes', () => {
  for (let i = 0; i < 20; i++) {
    const code = generateNumericOtp(6);
    assert.match(code, /^\d{6}$/);
  }
});

test('RFC 6238 TOTP compute & verify match official SHA-1 test vectors and reject invalid codes', () => {
  // Official RFC 6238 ASCII secret "12345678901234567890" in Base32 = GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
  const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  // RFC 6238 Appendix B: T=59s -> 8-digit 94287082, 6-digit = 287082
  assert.equal(computeTotpCode(rfcSecret, 59 * 1000, 30, 6), '287082');
  // T=1111111109s -> 8-digit 07081804, 6-digit = 081804
  assert.equal(computeTotpCode(rfcSecret, 1111111109 * 1000, 30, 6), '081804');

  const secret = generateBase32Secret(20);
  const now = 1796900000000;
  const codeNow = computeTotpCode(secret, now);
  assert.equal(verifyTotpCode(secret, codeNow, now), true);
  assert.equal(verifyTotpCode(secret, codeNow, now + 29000), true);
  assert.equal(verifyTotpCode(secret, '000000', now), codeNow === '000000');
  assert.equal(verifyTotpCode(secret, 'abc123', now), false);

  const uri = buildTotpOtpAuthUri({ secret, accountName: 'director', issuer: 'BFA Academy' });
  assert.ok(uri.startsWith('otpauth://totp/BFA%20Academy%3Adirector?secret='));
});

test('sanitizeNtfyTopic and sanitizeTelegramConfig enforce SSRF-safe formats', () => {
  assert.equal(sanitizeNtfyTopic('bfa-director-9912'), 'bfa-director-9912');
  assert.equal(sanitizeNtfyTopic('https://ntfy.sh/bfa-director-9912'), 'bfa-director-9912');
  assert.equal(sanitizeNtfyTopic('https://evil.example.com/hook'), '');
  assert.equal(sanitizeNtfyTopic('short'), '');

  assert.deepEqual(sanitizeTelegramConfig('', ''), { ok: true, botToken: '', chatId: '' });
  assert.equal(
    sanitizeTelegramConfig('123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ1234', '987654321').ok,
    true
  );
  assert.equal(sanitizeTelegramConfig('http://evil.local/bot', '123456').ok, false);
});
