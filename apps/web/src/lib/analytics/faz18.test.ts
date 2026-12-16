import { describe, expect, it } from 'vitest';
import {
  InMemoryReviewStore,
  ReviewError,
  ReviewService,
} from '../review/review-service';
import {
  AnalyticsError,
  AnalyticsService,
  InMemoryAnalyticsStore,
  resolveFootballBusinessDateAndHour,
} from './analytics-service';
import {
  AnalyticsCacheStore,
  AnalyticsJobQueue,
  AnalyticsWorkerService,
} from './analytics-worker';

describe('Faz 18 — Yorum, Puanlama, Analitik ve Dinamik Fiyat Önerileri', () => {
  it('1. Yalnızca COMPLETED rezervasyona ve rezervasyon başına tek yorum izin vermeli, XSS ve KVKK uygulamalıdır', () => {
    const service = new ReviewService(new InMemoryReviewStore());
    const customer = { userId: 'u1', tenantId: 't1', role: 'CUSTOMER' as const };

    expect(() =>
      service.createReview({
        actor: customer,
        booking: {
          id: 'b-pending',
          tenantId: 't1',
          pitchId: 'p1',
          userId: 'u1',
          status: 'CONFIRMED',
        },
        authorFullName: 'Ahmet Yılmaz',
        rating: 5,
        comment: 'Harika saha',
      })
    ).toThrowError(ReviewError);

    const review = service.createReview({
      actor: customer,
      booking: {
        id: 'b-completed',
        tenantId: 't1',
        pitchId: 'p1',
        userId: 'u1',
        status: 'COMPLETED',
      },
      authorFullName: 'Ahmet Yılmaz',
      rating: 5,
      comment: '<script>alert(1)</script> Çok temiz zemin ve aydınlatma.',
    });

    expect(review.authorDisplayName).toBe('Ahmet Y.');
    expect(review.comment).toBe('alert(1) Çok temiz zemin ve aydınlatma.');
    expect(review.moderationStatus).toBe('PUBLISHED');

    expect(() =>
      service.createReview({
        actor: customer,
        booking: {
          id: 'b-completed',
          tenantId: 't1',
          pitchId: 'p1',
          userId: 'u1',
          status: 'COMPLETED',
        },
        authorFullName: 'Ahmet Yılmaz',
        rating: 4,
        comment: 'İkinci yorum denemesi',
      })
    ).toThrowError(/zaten yorum yapılmış/);
  });

  it('2. İşletme yanıtı, şikayet/moderasyon akışı ve cross-tenant izolasyonu sağlamalıdır', () => {
    const service = new ReviewService(new InMemoryReviewStore());
    const customer = { userId: 'u1', tenantId: 't1', role: 'CUSTOMER' as const };
    const reporter = { userId: 'u2', tenantId: 't1', role: 'CUSTOMER' as const };
    const ownerT1 = { userId: 'owner1', tenantId: 't1', role: 'TENANT_OWNER' as const };
    const ownerT2 = { userId: 'owner2', tenantId: 't2', role: 'TENANT_OWNER' as const };

    const review = service.createReview({
      actor: customer,
      booking: {
        id: 'b1',
        tenantId: 't1',
        pitchId: 'p1',
        userId: 'u1',
        status: 'COMPLETED',
      },
      authorFullName: 'Mehmet Demir',
      rating: 2,
      comment: 'Soyunma odası soğuktu.',
    });

    const replied = service.replyToReview({
      actor: ownerT1,
      reviewId: review.id,
      reply: 'Geri bildiriminiz için teşekkürler, ısıtma kontrol edildi.',
    });
    expect(replied.ownerReply).toContain('teşekkürler');

    expect(() =>
      service.moderateReview({
        actor: ownerT2,
        reviewId: review.id,
        status: 'HIDDEN',
        reason: 'Başka işletme müdahalesi',
      })
    ).toThrowError(ReviewError);

    const report = service.reportReview({
      actor: reporter,
      reviewId: review.id,
      reason: 'Uygunsuz ifade',
    });
    expect(report.status).toBe('OPEN');

    const moderated = service.moderateReview({
      actor: ownerT1,
      reviewId: review.id,
      status: 'HIDDEN',
      reason: 'Topluluk kuralları ihlali',
    });
    expect(moderated.moderationStatus).toBe('HIDDEN');
    expect(service.listPitchReviews({ tenantId: 't1', pitchId: 'p1' })).toHaveLength(0);
    expect(service.getAuditLogs('t1').length).toBeGreaterThanOrEqual(2);
  });

  it('3. Gece yarısını aşan (00:00–05:00) seansları doğru business_date ve saat kovasına gruplamalıdır', () => {
    // 2026-11-11 01:00 Europe/Istanbul == 2026-11-10 22:00 UTC
    const lateNight = resolveFootballBusinessDateAndHour(new Date('2026-11-10T22:00:00Z'));
    expect(lateNight.businessDate).toBe('2026-11-10');
    expect(lateNight.operationalHour).toBe(1);

    // 2026-11-10 21:00 Europe/Istanbul == 2026-11-10 18:00 UTC
    const primeTime = resolveFootballBusinessDateAndHour(new Date('2026-11-10T18:00:00Z'));
    expect(primeTime.businessDate).toBe('2026-11-10');
    expect(primeTime.operationalHour).toBe(21);

    const store = new InMemoryAnalyticsStore();
    const service = new AnalyticsService(store);
    service.aggregateDailyPitchMetrics(
      [
        {
          id: 'b1',
          tenantId: 't1',
          pitchId: 'p1',
          startsAtUtc: new Date('2026-11-10T22:00:00Z'),
          status: 'COMPLETED',
          grossAmountInCents: 150000,
          netAmountInCents: 140000,
        },
        {
          id: 'b2',
          tenantId: 't1',
          pitchId: 'p1',
          startsAtUtc: new Date('2026-11-10T18:00:00Z'),
          status: 'NO_SHOW',
          grossAmountInCents: 0,
          netAmountInCents: 0,
        },
      ],
      1
    );

    const ownerT1 = { userId: 'owner1', tenantId: 't1', role: 'TENANT_OWNER' as const };
    const ownerT2 = { userId: 'owner2', tenantId: 't2', role: 'TENANT_OWNER' as const };

    const summaryT1 = service.getTenantAnalyticsSummary(ownerT1, { businessDate: '2026-11-10' });
    expect(summaryT1.completedSlots).toBe(1);
    expect(summaryT1.noShowSlots).toBe(1);
    expect(summaryT1.grossRevenueInCents).toBe(150000);
    expect(summaryT1.topRevenueHours[0]?.operationalHour).toBe(1);

    const summaryT2 = service.getTenantAnalyticsSummary(ownerT2, { businessDate: '2026-11-10' });
    expect(summaryT2.totalSlots).toBe(0);
    expect(summaryT2.grossRevenueInCents).toBe(0);
  });

  it('4. Dinamik fiyat önerisi onaylanmadan PriceRule değiştirmemeli ve onayda AuditLog yazmalıdır', () => {
    const store = new InMemoryAnalyticsStore();
    const service = new AnalyticsService(store);

    // 4 consecutive Fridays at 21:00 Istanbul (18:00 UTC) with 100% occupancy
    const fridays = [
      '2026-10-16T18:00:00Z',
      '2026-10-23T18:00:00Z',
      '2026-10-30T18:00:00Z',
      '2026-11-06T18:00:00Z',
    ];
    service.aggregateDailyPitchMetrics(
      fridays.map((iso, idx) => ({
        id: `bf-${idx}`,
        tenantId: 't1',
        pitchId: 'p1',
        startsAtUtc: new Date(iso),
        status: 'COMPLETED',
        grossAmountInCents: 100000,
        netAmountInCents: 95000,
      })),
      1
    );

    const suggestion = service.generatePriceSuggestions({
      tenantId: 't1',
      pitchId: 'p1',
      dayOfWeek: 5, // Friday
      operationalHour: 21,
      currentPriceInCents: 100000,
    });

    expect(suggestion).not.toBeNull();
    expect(suggestion!.status).toBe('PENDING');
    expect(suggestion!.suggestedPriceInCents).toBe(110000);
    expect(suggestion!.rationale).toContain('%100');
    expect(store.priceRules.size).toBe(0);

    const ownerT2 = { userId: 'owner2', tenantId: 't2', role: 'TENANT_OWNER' as const };
    expect(() =>
      service.reviewPriceSuggestion({
        actor: ownerT2,
        suggestionId: suggestion!.id,
        decision: 'APPROVED',
      })
    ).toThrowError(AnalyticsError);

    const ownerT1 = { userId: 'owner1', tenantId: 't1', role: 'TENANT_OWNER' as const };
    const result = service.reviewPriceSuggestion({
      actor: ownerT1,
      suggestionId: suggestion!.id,
      decision: 'APPROVED',
    });

    expect(result.suggestion.status).toBe('APPROVED');
    expect(result.appliedPriceRule?.priceInCents).toBe(110000);
    expect(store.priceRules.size).toBe(1);
    expect(store.auditLogs).toHaveLength(1);
    expect(store.auditLogs[0]?.action).toBe('PRICE_SUGGESTION_APPROVED');
  });

  it('5. BullMQ worker ve Redis cache entegrasyonu çalışmalıdır', async () => {
    const store = new InMemoryAnalyticsStore();
    const service = new AnalyticsService(store);
    const enqueued: Array<{ jobName: string; payload: Record<string, unknown> }> = [];
    const cacheMap = new Map<string, unknown>();

    const queue: AnalyticsJobQueue = {
      async enqueue(jobName, payload) {
        enqueued.push({ jobName, payload });
        return `job-${enqueued.length}`;
      },
    };
    const cache: AnalyticsCacheStore = {
      async get<T>(key: string) {
        return (cacheMap.get(key) as T | undefined) ?? null;
      },
      async set<T>(key: string, value: T) {
        cacheMap.set(key, value);
      },
      async del(key: string) {
        cacheMap.delete(key);
      },
    };

    const worker = new AnalyticsWorkerService(service, queue, cache, 60);
    const jobId = await worker.enqueueMetricAggregation('t1', '2026-11-10');
    expect(jobId).toBe('job-1');

    await worker.processMetricAggregation([
      {
        id: 'b1',
        tenantId: 't1',
        pitchId: 'p1',
        startsAtUtc: new Date('2026-11-10T18:00:00Z'),
        status: 'COMPLETED',
        grossAmountInCents: 120000,
        netAmountInCents: 110000,
      },
    ]);

    const ownerT1 = { userId: 'owner1', tenantId: 't1', role: 'TENANT_OWNER' as const };
    const first = await worker.getCachedTenantSummary(ownerT1);
    expect(first.cacheHit).toBe(false);
    expect(first.summary.grossRevenueInCents).toBe(120000);

    const second = await worker.getCachedTenantSummary(ownerT1);
    expect(second.cacheHit).toBe(true);
    expect(second.summary.grossRevenueInCents).toBe(120000);
  });
});
