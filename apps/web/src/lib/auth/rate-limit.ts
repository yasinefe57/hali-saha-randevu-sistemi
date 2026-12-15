import { AuthError } from "./errors";

/**
 * Rate Limiting ve Kontrollü Gecikme (Progressive Delay / Brute-Force Koruması).
 * Faz 3 Kuralı: "Hesap kilitleme yerine kontrollü gecikme ve kötüye kullanım koruması."
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimitPolicy {
  limit: number;
  windowMs: number;
}

export const AUTH_RATE_LIMITS = {
  loginByIp: { limit: 15, windowMs: 15 * 60 * 1000 },
  loginByIdentifier: { limit: 7, windowMs: 15 * 60 * 1000 },
  registerByIp: { limit: 5, windowMs: 15 * 60 * 1000 },
  verifyByIp: { limit: 8, windowMs: 15 * 60 * 1000 },
  passwordResetByIp: { limit: 5, windowMs: 15 * 60 * 1000 },
  passwordResetByEmail: { limit: 3, windowMs: 15 * 60 * 1000 },
  mfaVerify: { limit: 6, windowMs: 10 * 60 * 1000 },
} as const satisfies Record<string, RateLimitPolicy>;

interface WindowEntry {
  count: number;
  resetAtMs: number;
}

export class InMemoryRateLimiter {
  private readonly store = new Map<string, WindowEntry>();
  private readonly maxEntries: number;

  constructor(maxEntries = 10_000) {
    this.maxEntries = maxEntries;
  }

  public consume(key: string, policy: RateLimitPolicy, nowMs = Date.now()): RateLimitResult {
    if (this.store.size >= this.maxEntries) {
      this.pruneExpired(nowMs);
    }

    const existing = this.store.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      this.store.set(key, {
        count: 1,
        resetAtMs: nowMs + policy.windowMs,
      });
      return {
        allowed: true,
        remaining: Math.max(0, policy.limit - 1),
        retryAfterSeconds: 0,
      };
    }

    if (existing.count >= policy.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000));
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, policy.limit - existing.count),
      retryAfterSeconds: 0,
    };
  }

  public assertAllowed(
    key: string,
    policy: RateLimitPolicy,
    nowMs = Date.now(),
    message = "Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin."
  ): void {
    const res = this.consume(key, policy, nowMs);
    if (!res.allowed) {
      throw new AuthError("RATE_LIMITED", message, 429, {
        retryAfterSeconds: res.retryAfterSeconds,
      });
    }
  }

  public reset(key: string): void {
    this.store.delete(key);
  }

  public clearAll(): void {
    this.store.clear();
  }

  private pruneExpired(nowMs: number): void {
    for (const [k, entry] of this.store.entries()) {
      if (entry.resetAtMs <= nowMs) {
        this.store.delete(k);
      }
    }
  }
}

export const defaultRateLimiter = new InMemoryRateLimiter();

/**
 * Hesabı kalıcı olarak kilitlemek yerine (DoS riskini önlemek için)
 * ardışık hatalı giriş denemelerinde üstel kontrollü bekleme süresi (saniye) hesaplar.
 * - 1 ve 2. hata: 0 sn
 * - 3. hata: 2 sn
 * - 4. hata: 4 sn
 * - 5. hata: 8 sn
 * - 6. hata: 16 sn
 * - 7. hata: 32 sn
 * - 8 ve 9. hata: 60 sn
 * - 10+ hata: maksimum 300 sn (5 dk geçici soğuma)
 */
export function calculateProgressiveDelaySeconds(failedAttempts: number): number {
  if (failedAttempts < 3) {
    return 0;
  }
  if (failedAttempts >= 10) {
    return 300;
  }
  const exponential = 2 ** (failedAttempts - 2);
  return Math.min(60, exponential);
}

