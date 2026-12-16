import {
  AnalyticsActor,
  AnalyticsService,
  BookingMetricInput,
  TenantAnalyticsSummary,
} from './analytics-service';

export interface AnalyticsJobQueue {
  enqueue(jobName: string, payload: Record<string, unknown>): Promise<string>;
}

export interface AnalyticsCacheStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

export class AnalyticsWorkerService {
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly queue: AnalyticsJobQueue,
    private readonly cache: AnalyticsCacheStore,
    private readonly cacheTtlSeconds = 60
  ) {}

  async enqueueMetricAggregation(tenantId: string, businessDate: string): Promise<string> {
    return this.queue.enqueue('analytics.aggregate-daily-metrics', {
      tenantId,
      businessDate,
    });
  }

  async enqueuePriceSuggestionJob(tenantId: string, pitchId: string): Promise<string> {
    return this.queue.enqueue('analytics.generate-price-suggestions', {
      tenantId,
      pitchId,
    });
  }

  async processMetricAggregation(
    bookings: BookingMetricInput[],
    totalSlotsPerHour = 1
  ): Promise<number> {
    const metrics = this.analyticsService.aggregateDailyPitchMetrics(bookings, totalSlotsPerHour);
    const affectedTenants = new Set(metrics.map((m) => m.tenantId));
    for (const tenantId of affectedTenants) {
      await this.cache.del(this.summaryCacheKey(tenantId));
    }
    return metrics.length;
  }

  async getCachedTenantSummary(
    actor: AnalyticsActor,
    filter?: { pitchId?: string; businessDate?: string }
  ): Promise<{ summary: TenantAnalyticsSummary; cacheHit: boolean }> {
    const key = this.summaryCacheKey(actor.tenantId, filter?.pitchId, filter?.businessDate);
    const cached = await this.cache.get<TenantAnalyticsSummary>(key);
    if (cached && cached.tenantId === actor.tenantId) {
      return { summary: cached, cacheHit: true };
    }

    const summary = this.analyticsService.getTenantAnalyticsSummary(actor, filter);
    await this.cache.set(key, summary, this.cacheTtlSeconds);
    return { summary, cacheHit: false };
  }

  private summaryCacheKey(tenantId: string, pitchId?: string, businessDate?: string): string {
    return `analytics:summary:${tenantId}:${pitchId ?? 'all'}:${businessDate ?? 'all'}`;
  }
}
