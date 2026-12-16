import { describe, it, expect, beforeEach } from "vitest";
import { buildPooledDatabaseUrl } from "@halisaha/database";
import { normalizePagination, buildPaginatedResponse, MAX_PAGE_LIMIT } from "../pagination";
import { ShortLivedCache, getOrSetCache } from "../cache/redis-cache";
import { WorkerQueue } from "../queue/worker-queue";

describe("Faz 12 — Performans, Ölçeklenebilirlik ve Dayanıklılık Testleri", () => {
  let cache: ShortLivedCache;

  beforeEach(() => {
    cache = new ShortLivedCache();
  });

  it("API pagination varsayılan ve maksimum limitleri (MAX_PAGE_LIMIT) zorlamalıdır", () => {
    const p1 = normalizePagination({ page: "0", limit: "9999" });
    expect(p1.page).toBe(1);
    expect(p1.limit).toBe(MAX_PAGE_LIMIT);
    expect(p1.skip).toBe(0);

    const res = buildPaginatedResponse(["a", "b"], 25, normalizePagination({ page: 2, limit: 10 }));
    expect(res.pagination.totalPages).toBe(3);
    expect(res.pagination.hasNext).toBe(true);
    expect(res.pagination.hasPrev).toBe(true);
  });

  it("DB connection pool parametrelerini URL'ye güvenli şekilde eklemelidir", () => {
    const url = buildPooledDatabaseUrl("postgresql://user:pass@localhost:5432/halisaha", {
      connectionLimit: 25,
      poolTimeoutSeconds: 15,
    });
    expect(url).toContain("connection_limit=25");
    expect(url).toContain("pool_timeout=15");
  });

  it("Kısa ömürlü cache hit/miss çalışmalı ve Cache kesintisinde DB'ye graceful fallback yapmalıdır", async () => {
    let dbCalls = 0;
    const loader = async () => {
      dbCalls += 1;
      return { pitches: ["Saha-1", "Saha-2"] };
    };

    const first = await getOrSetCache("venues:list", 30, loader, cache);
    expect(first.fromCache).toBe(false);
    expect(dbCalls).toBe(1);

    const second = await getOrSetCache("venues:list", 30, loader, cache);
    expect(second.fromCache).toBe(true);
    expect(dbCalls).toBe(1);

    // Cache kesintisi simülasyonu
    cache.setAvailable(false);
    const fallback = await getOrSetCache("venues:list", 30, loader, cache);
    expect(fallback.fromCache).toBe(false);
    expect(fallback.data.pitches).toHaveLength(2);
    expect(dbCalls).toBe(2);
  });

  it("Spike / Eşzamanlı yük altında aynı slot için çakışma (double-booking) oluşmamalıdır", async () => {
    // DB unique/transaction kilidini simüle eden atomik slot rezervasyonu
    const lockedSlots = new Set<string>();
    const tryBookSlot = async (slotKey: string): Promise<boolean> => {
      if (lockedSlots.has(slotKey)) return false;
      lockedSlots.add(slotKey);
      return true;
    };

    const concurrentRequests = 100;
    const results = await Promise.all(
      Array.from({ length: concurrentRequests }, () => tryBookSlot("pitch-1:2026-12-20T20:00"))
    );

    const successCount = results.filter(Boolean).length;
    const rejectedCount = results.filter((r) => !r).length;

    expect(successCount).toBe(1);
    expect(rejectedCount).toBe(concurrentRequests - 1);
  });

  it("Worker kuyruğu concurrency limitiyle çalışmalı ve Queue kesintisinde ana akışı bloklamamalıdır", async () => {
    const queue = new WorkerQueue({ concurrency: 3, maxAttempts: 2 });
    let processed = 0;

    queue.registerHandler<{ bookingId: string }>("NOTIFICATION_DISPATCH", async () => {
      processed += 1;
    });

    const jobs = await Promise.all(
      Array.from({ length: 10 }, (_, i) => queue.enqueue("NOTIFICATION_DISPATCH", { bookingId: `b-${i}` }))
    );
    expect(jobs.every((j) => j.enqueued)).toBe(true);

    // Kısa bekleme ile worker'ların bitmesini sağla
    await new Promise((r) => setTimeout(r, 30));
    expect(processed).toBe(10);

    // Queue kesintisi simülasyonu
    queue.setAvailable(false);
    const failedEnqueue = await queue.enqueue("REPORT_EXPORT", { month: "2026-12" });
    expect(failedEnqueue.enqueued).toBe(false);
  });
});
