import crypto from "node:crypto";

/**
 * RFC 6238 / RFC 4226 uyumlu TOTP (Time-Based One-Time Password) modülü.
 * Google Authenticator, Authy, 1Password, Microsoft Authenticator ile tam uyumludur.
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31] ?? "";
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31] ?? "";
  }

  return output;
}

export function decodeBase32(encoded: string): Buffer {
  const cleaned = encoded.toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const char of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) {
      throw new Error("Geçersiz Base32 karakteri.");
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * 160-bit (20 byte) kriptografik rastgele Base32 TOTP sırrı üretir.
 */
export function generateTotpSecret(byteLength = 20): string {
  return encodeBase32(crypto.randomBytes(byteLength));
}

/**
 * Authenticator uygulamalarında QR kod veya manuel giriş için otpauth:// URI üretir.
 */
export function buildTotpUri(params: {
  secret: string;
  accountName: string;
  issuer?: string;
}): string {
  const issuer = params.issuer ?? "HaliSahaPlatformu";
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.accountName)}`;
  const query = new URLSearchParams({
    secret: params.secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

function generateHotp(secretBytes: Buffer, counter: bigint): string {
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(counter, 0);

  const hmac = crypto.createHmac("sha1", secretBytes).update(counterBuffer).digest();
  const lastByte = hmac[hmac.length - 1] ?? 0;
  const offset = lastByte & 0x0f;

  const b0 = (hmac[offset] ?? 0) & 0x7f;
  const b1 = (hmac[offset + 1] ?? 0) & 0xff;
  const b2 = (hmac[offset + 2] ?? 0) & 0xff;
  const b3 = (hmac[offset + 3] ?? 0) & 0xff;

  const binaryCode = (b0 << 24) | (b1 << 16) | (b2 << 8) | b3;
  const otp = binaryCode % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, "0");
}

export function generateTotpCode(secretBase32: string, timestampMs = Date.now()): string {
  const secretBytes = decodeBase32(secretBase32);
  const counter = BigInt(Math.floor(timestampMs / 1000 / TOTP_STEP_SECONDS));
  return generateHotp(secretBytes, counter);
}

/**
 * TOTP kodunu saat kayması toleransı (±window adım, varsayılan ±30 sn) ve
 * sabit zamanlı karşılaştırma ile doğrular.
 */
export function verifyTotpCode(
  secretBase32: string,
  candidateCode: string,
  timestampMs = Date.now(),
  windowSteps = 1
): boolean {
  const normalized = candidateCode.trim();
  if (!/^\d{6}$/.test(normalized)) {
    return false;
  }

  let secretBytes: Buffer;
  try {
    secretBytes = decodeBase32(secretBase32);
  } catch {
    return false;
  }

  const currentCounter = BigInt(Math.floor(timestampMs / 1000 / TOTP_STEP_SECONDS));
  const candidateBuf = Buffer.from(normalized, "utf8");
  let matched = false;

  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const stepCounter = currentCounter + BigInt(offset);
    if (stepCounter < 0n) continue;
    const expectedBuf = Buffer.from(generateHotp(secretBytes, stepCounter), "utf8");
    if (
      expectedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(expectedBuf, candidateBuf)
    ) {
      matched = true;
    }
  }

  return matched;
}

