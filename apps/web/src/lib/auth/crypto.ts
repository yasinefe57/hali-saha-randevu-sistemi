import crypto from "node:crypto";

/**
 * Parola hashleme, güvenli token üretimi ve veri şifreleme modülü.
 * Node.js OpenSSL yerleşik kriptografisini kullanır (kendi kriptografimizi yazmıyoruz).
 * Node 24+ ortamında OpenSSL Argon2id, daha eski Node sürümlerinde (örn. Node 20 CI) OpenSSL scrypt kullanır.
 */

type Argon2Callback = (err: Error | null, derivedKey: Buffer) => void;
type Argon2Fn = (
  algorithm: "argon2d" | "argon2i" | "argon2id",
  parameters: {
    message: string | Buffer;
    nonce: Buffer;
    parallelism: number;
    tagLength: number;
    memory: number;
    passes: number;
  },
  callback: Argon2Callback
) => void;

const cryptoWithOptionalArgon2 = crypto as typeof crypto & {
  argon2?: Argon2Fn;
};

const ARGON2_MEMORY_KIB = 65536; // 64 MiB (OWASP önerisi)
const ARGON2_PASSES = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;

const SCRYPT_N = 16384; // 2^14
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 32 * 1024 * 1024;

function runArgon2id(
  password: string,
  salt: Buffer,
  options: { memory: number; passes: number; parallelism: number; tagLength: number }
): Promise<Buffer> {
  const fn = cryptoWithOptionalArgon2.argon2;
  if (typeof fn !== "function") {
    return Promise.reject(new Error("Argon2 bu Node.js çalışma zamanında desteklenmiyor."));
  }
  return new Promise((resolve, reject) => {
    fn(
      "argon2id",
      {
        message: password,
        nonce: salt,
        parallelism: options.parallelism,
        tagLength: options.tagLength,
        memory: options.memory,
        passes: options.passes,
      },
      (err, derivedKey) => {
        if (err) reject(err);
        else resolve(derivedKey);
      }
    );
  });
}

function runScrypt(
  password: string,
  salt: Buffer,
  options: { N: number; r: number; p: number; keylen: number }
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      options.keylen,
      { N: options.N, r: options.r, p: options.p, maxmem: SCRYPT_MAXMEM },
      (err, derivedKey) => {
        if (err) reject(err);
        else resolve(derivedKey);
      }
    );
  });
}

export function supportsNativeArgon2id(): boolean {
  return typeof cryptoWithOptionalArgon2.argon2 === "function";
}

/**
 * Parolayı Argon2id (destekleniyorsa) veya scrypt ile güvenli biçimde hashler.
 */
export async function hashPassword(
  password: string,
  options?: { forceAlgorithm?: "argon2id" | "scrypt" }
): Promise<string> {
  const salt = crypto.randomBytes(16);
  const useArgon2 =
    options?.forceAlgorithm === "argon2id" ||
    (options?.forceAlgorithm !== "scrypt" && supportsNativeArgon2id());

  if (useArgon2) {
    const derived = await runArgon2id(password, salt, {
      memory: ARGON2_MEMORY_KIB,
      passes: ARGON2_PASSES,
      parallelism: ARGON2_PARALLELISM,
      tagLength: ARGON2_TAG_LENGTH,
    });
    return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
  }

  const derived = await runScrypt(password, salt, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    keylen: SCRYPT_KEYLEN,
  });
  return `$scrypt$ln=14,r=${SCRYPT_R},p=${SCRYPT_P}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

/**
 * Saklanan parola hash'ini sabit zamanlı (timing-safe) karşılaştırma ile doğrular.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || typeof storedHash !== "string") {
    return false;
  }

  const parts = storedHash.split("$");
  // Format: ["", alg, ...params, salt, hash]
  const alg = parts[1];

  try {
    if (alg === "argon2id" && parts.length === 6) {
      if (!supportsNativeArgon2id()) {
        return false;
      }
      const paramStr = parts[3] ?? "";
      const saltB64 = parts[4] ?? "";
      const hashB64 = parts[5] ?? "";
      const paramMap = Object.fromEntries(
        paramStr.split(",").map((kv) => {
          const [k, v] = kv.split("=");
          return [k ?? "", Number(v)];
        })
      );
      const memory = paramMap["m"];
      const passes = paramMap["t"];
      const parallelism = paramMap["p"];
      if (!memory || !passes || !parallelism) return false;

      const salt = Buffer.from(saltB64, "base64url");
      const expected = Buffer.from(hashB64, "base64url");
      if (salt.length < 8 || expected.length < 16) return false;

      const actual = await runArgon2id(password, salt, {
        memory,
        passes,
        parallelism,
        tagLength: expected.length,
      });

      return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    }

    if (alg === "scrypt" && parts.length === 5) {
      const paramStr = parts[2] ?? "";
      const saltB64 = parts[3] ?? "";
      const hashB64 = parts[4] ?? "";
      const paramMap = Object.fromEntries(
        paramStr.split(",").map((kv) => {
          const [k, v] = kv.split("=");
          return [k ?? "", Number(v)];
        })
      );
      const ln = paramMap["ln"];
      const r = paramMap["r"];
      const p = paramMap["p"];
      if (!ln || !r || !p || ln > 20) return false;

      const salt = Buffer.from(saltB64, "base64url");
      const expected = Buffer.from(hashB64, "base64url");
      if (salt.length < 8 || expected.length < 16) return false;

      const actual = await runScrypt(password, salt, {
        N: 2 ** ln,
        r,
        p,
        keylen: expected.length,
      });

      return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    }
  } catch {
    return false;
  }

  return false;
}

let cachedDummyHashPromise: Promise<string> | null = null;

function getDummyHash(): Promise<string> {
  if (!cachedDummyHashPromise) {
    cachedDummyHashPromise = hashPassword("dummy-timing-equalizer-password-!2026");
  }
  return cachedDummyHashPromise;
}

/**
 * Kullanıcı bulunamadığında bile sahte hash doğrulaması çalıştırarak
 * zamanlama saldırısı (user enumeration via timing) riskini önler.
 */
export async function verifyPasswordTimingSafe(
  password: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (!storedHash) {
    const dummy = await getDummyHash();
    await verifyPassword(password, dummy);
    return false;
  }
  return verifyPassword(password, storedHash);
}

/**
 * Yüksek entropili opak token üretir (varsayılan 256-bit).
 */
export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString("base64url");
}

/**
 * E-posta/SMS doğrulaması için kriptografik rastgele 6 haneli kod üretir.
 */
export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Ham token/kod değerini veritabanında güvenle saklamak için SHA-256 ile özetler.
 * Ham token veritabanında asla düz metin tutulmaz.
 */
export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

function getMasterEncryptionKey(secretOverride?: string): Buffer {
  const rawSecret =
    secretOverride ||
    process.env["NEXTAUTH_SECRET"] ||
    "dev-fallback-secret-only-for-non-prod-environments-32ch";

  if (process.env["NODE_ENV"] === "production" && !process.env["NEXTAUTH_SECRET"]) {
    throw new Error("Production ortamında NEXTAUTH_SECRET zorunludur.");
  }

  return crypto.createHash("sha256").update(rawSecret, "utf8").digest();
}

/**
 * Hassas sırları (ör. TOTP mfaSecret) veritabanında AES-256-GCM ile şifreli saklar.
 */
export function encryptSecret(plaintext: string, secretOverride?: string): string {
  const key = getMasterEncryptionKey(secretOverride);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${authTag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload: string, secretOverride?: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Geçersiz şifreli veri formatı.");
  }
  const iv = Buffer.from(parts[1] ?? "", "base64url");
  const authTag = Buffer.from(parts[2] ?? "", "base64url");
  const ciphertext = Buffer.from(parts[3] ?? "", "base64url");
  const key = getMasterEncryptionKey(secretOverride);

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

