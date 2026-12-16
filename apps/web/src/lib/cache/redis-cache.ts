export interface CacheAdapter {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Kısa ömürlü (short-lived) bellek içi / Redis-uyumlu cache adaptörü.
 * DİKKAT: Rezervasyon doğruluğu ve slot çakışma kontrolü ASLA cache'e emanet edilmez;
 * nihai karar her zaman DB transaction / constraint ile verilir.
 */
export class ShortLivedCache implements CacheAdapter {
  private store = new Map<string, CacheEntry<unknown>>();
  private available = true;

  setAvailable(isAvailable: boolean): void {
    this.available = isAvailable;
  }

  async get<T>(key: string): Promise<T | null> {
    if (!this.available) {
      throw new Error("CACHE_UNAVAILABLE");
    }
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    if (!this.available) {
      throw new Error("CACHE_UNAVAILABLE");
    }
    // Kısa ömürlü cache sınırı: maksimum 300 saniye
    const boundedTtl = Math.max(1, Math.min(ttlSeconds, 300));
    this.store.set(key, {
      value,
      expiresAt: Date.now() + boundedTtl * 1000,
    });
  }

  async del(key: string): Promise<void> {
    if (!this.available) return;
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

export const appCache = new ShortLivedCache();

/**
 * Cache kesintisinde (CACHE_UNAVAILABLE) sistemi durdurmadan doğrudan
 * kaynak (DB) yükleyicisine düşer (graceful degradation).
 */
export async function getOrSetCache<T>(
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
  cache: CacheAdapter = appCache
): Promise<{ data: T; fromCache: boolean }> {
  try {
    const cached = await cache.get<T>(key);
    if (cached !== null) {
      return { data: cached, fromCache: true };
    }
  } catch {
    // Cache kesintisinde DB'den devam et
    const fresh = await loader();
    return { data: fresh, fromCache: false };
  }

  const fresh = await loader();
  try {
    await cache.set(key, fresh, ttlSeconds);
  } catch {
    // Yazma hatası akışı bozmaz
  }
  return { data: fresh, fromCache: false };
}
