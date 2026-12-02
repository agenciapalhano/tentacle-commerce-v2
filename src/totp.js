// TOTP (RFC 6238, HMAC-SHA1, passo 30 s, 6 digitos) com node:crypto. Sem dependencias.
import crypto from 'node:crypto';

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf) {
  let bits = 0; let value = 0; let out = '';
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += ALPHA[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(str) {
  let bits = 0; let value = 0; const out = [];
  for (const c of str.replace(/=+$/, '').toUpperCase()) {
    const i = ALPHA.indexOf(c); if (i < 0) throw new Error('base32 invalido');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export const newSecret = () => base32Encode(crypto.randomBytes(20));

export function hotp(secretBuf, counter, digits = 6) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', secretBuf).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}
export const counterAt = (ms, step = 30) => Math.floor(ms / 1000 / step);
export const totpAt = (secretB32, ms, digits = 6) => hotp(base32Decode(secretB32), counterAt(ms), digits);

// Devolve o contador aceito (para impedir reuso do mesmo codigo) ou null.
export function verifyTotp(secretB32, code, ms, { window = 1, lastCounter = 0 } = {}) {
  if (!/^\d{6}$/.test(String(code))) return null;
  const key = base32Decode(secretB32); const c0 = counterAt(ms);
  for (let d = -window; d <= window; d += 1) {
    const c = c0 + d;
    if (c <= lastCounter) continue;
    const expected = Buffer.from(hotp(key, c)); const got = Buffer.from(String(code));
    if (crypto.timingSafeEqual(expected, got)) return c;
  }
  return null;
}
