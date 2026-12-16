import { randomUUID } from 'node:crypto';

export type PriceSuggestionStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';

export interface AnalyticsActor {
  userId: string;
  tenantId: string;
  role: 'CUSTOMER' | 'STAFF' | 'TENANT_ADMIN' | 'TENANT_OWNER' | 'PLATFORM_ADMIN';
}

export interface BookingMetricInput {
  id: string;
  tenantId: string;
  pitchId: string;
  startsAtUtc: Date;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
  grossAmountInCents: number;
  netAmountInCents: number;
}

export interface DailyPitchMetricRecord {
  id: string;
  tenantId: string;
  pitchId: string;
  businessDate: string; // YYYY-MM-DD (Europe/Istanbul football day)
  operationalHour: number; // 12..23 and 0..4
  totalSlots: number;
  bookedSlots: number;
  completedSlots: number;
  cancelledSlots: number;
  noShowSlots: number;
  grossRevenueInCents: number;
  netRevenueInCents: number;
  computedAt: Date;
}

export interface PriceRuleRecord {
  id: string;
  tenantId: string;
  pitchId: string | null;
  dayOfWeek: number; // 0 (Sunday) .. 6 (Saturday)
  startHour: number;
  endHour: number;
  priceInCents: number;
  updatedAt: Date;
}

export interface PriceSuggestionRecord {
  id: string;
  tenantId: string;
  pitchId: string | null;
  dayOfWeek: number;
  startHour: number;
  endHour: number;
  currentPriceInCents: number;
  suggestedPriceInCents: number;
  rationale: string;
  status: PriceSuggestionStatus;
  reviewedById: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

export interface AnalyticsAuditEntry {
  id: string;
  tenantId: string;
  actorUserId: string;
  action: string;
  entityType: 'PriceSuggestion' | 'PriceRule';
  entityId: string;
  details: string;
  createdAt: Date;
}

export interface TenantAnalyticsSummary {
  tenantId: string;
  totalSlots: number;
  bookedSlots: number;
  emptySlots: number;
  completedSlots: number;
  cancelledSlots: number;
  noShowSlots: number;
  occupancyRate: number;
  cancellationRate: number;
  noShowRate: number;
  grossRevenueInCents: number;
  netRevenueInCents: number;
  topRevenueHours: Array<{
    operationalHour: number;
    grossRevenueInCents: number;
    bookedSlots: number;
  }>;
}

export class AnalyticsError extends Error {
  constructor(
    public readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'INVALID_STATE' | 'VALIDATION_ERROR',
    message: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'AnalyticsError';
  }
}

const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;

/**
 * Converts a UTC timestamp into Europe/Istanbul football businessDate (YYYY-MM-DD)
 * and operationalHour (12..23, 0..4). Sessions between 00:00 and 04:59 belong to
 * the previous calendar day's football night.
 */
export function resolveFootballBusinessDateAndHour(utcDate: Date): {
  businessDate: string;
  operationalHour: number;
  dayOfWeek: number;
} {
  const istanbulTime = new Date(utcDate.getTime() + ISTANBUL_OFFSET_MS);
  const hour = istanbulTime.getUTCHours();

  const businessDayDate = new Date(istanbulTime.getTime());
  if (hour >= 0 && hour <= 4) {
    businessDayDate.setUTCDate(businessDayDate.getUTCDate() - 1);
  }

  const year = businessDayDate.getUTCFullYear();
  const month = String(businessDayDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(businessDayDate.getUTCDate()).padStart(2, '0');

  return {
    businessDate: `${year}-${month}-${day}`,
    operationalHour: hour,
    dayOfWeek: businessDayDate.getUTCDay(),
  };
}

export class InMemoryAnalyticsStore {
  readonly metrics = new Map<string, DailyPitchMetricRecord>();
  readonly priceRules = new Map<string, PriceRuleRecord>();
  readonly suggestions = new Map<string, PriceSuggestionRecord>();
  readonly auditLogs: AnalyticsAuditEntry[] = [];
}

export class AnalyticsService {
  constructor(private readonly store: InMemoryAnalyticsStore = new InMemoryAnalyticsStore()) {}

  aggregateDailyPitchMetrics(
    bookings: BookingMetricInput[],
    totalSlotsPerHour = 1
  ): DailyPitchMetricRecord[] {
    const grouped = new Map<string, DailyPitchMetricRecord>();

    for (const booking of bookings) {
      const { businessDate, operationalHour } = resolveFootballBusinessDateAndHour(
        booking.startsAtUtc
      );
      const key = `${booking.tenantId}:${booking.pitchId}:${businessDate}:${operationalHour}`;

      let record = grouped.get(key);
      if (!record) {
        record = {
          id: randomUUID(),
          tenantId: booking.tenantId,
          pitchId: booking.pitchId,
          businessDate,
          operationalHour,
          totalSlots: totalSlotsPerHour,
          bookedSlots: 0,
          completedSlots: 0,
          cancelledSlots: 0,
          noShowSlots: 0,
          grossRevenueInCents: 0,
          netRevenueInCents: 0,
          computedAt: new Date(),
        };
        grouped.set(key, record);
      }

      if (booking.status === 'CONFIRMED' || booking.status === 'COMPLETED') {
        record.bookedSlots += 1;
        record.grossRevenueInCents += booking.grossAmountInCents;
        record.netRevenueInCents += booking.netAmountInCents;
      }
      if (booking.status === 'COMPLETED') {
        record.completedSlots += 1;
      } else if (booking.status === 'CANCELLED') {
        record.cancelledSlots += 1;
      } else if (booking.status === 'NO_SHOW') {
        record.noShowSlots += 1;
      }
    }

    for (const [key, record] of grouped.entries()) {
      this.store.metrics.set(key, record);
    }

    return Array.from(grouped.values());
  }

  getTenantAnalyticsSummary(
    actor: AnalyticsActor,
    filter?: { pitchId?: string; businessDate?: string }
  ): TenantAnalyticsSummary {
    this.assertTenantManager(actor);

    const rows = Array.from(this.store.metrics.values()).filter(
      (m) =>
        m.tenantId === actor.tenantId &&
        (!filter?.pitchId || m.pitchId === filter.pitchId) &&
        (!filter?.businessDate || m.businessDate === filter.businessDate)
    );

    let totalSlots = 0;
    let bookedSlots = 0;
    let completedSlots = 0;
    let cancelledSlots = 0;
    let noShowSlots = 0;
    let grossRevenueInCents = 0;
    let netRevenueInCents = 0;

    const hourMap = new Map<number, { grossRevenueInCents: number; bookedSlots: number }>();

    for (const row of rows) {
      totalSlots += row.totalSlots;
      bookedSlots += row.bookedSlots;
      completedSlots += row.completedSlots;
      cancelledSlots += row.cancelledSlots;
      noShowSlots += row.noShowSlots;
      grossRevenueInCents += row.grossRevenueInCents;
      netRevenueInCents += row.netRevenueInCents;

      const currentHour = hourMap.get(row.operationalHour) ?? {
        grossRevenueInCents: 0,
        bookedSlots: 0,
      };
      currentHour.grossRevenueInCents += row.grossRevenueInCents;
      currentHour.bookedSlots += row.bookedSlots;
      hourMap.set(row.operationalHour, currentHour);
    }

    const totalAttempts = bookedSlots + cancelledSlots + noShowSlots;
    const emptySlots = Math.max(0, totalSlots - bookedSlots);

    const topRevenueHours = Array.from(hourMap.entries())
      .map(([operationalHour, stats]) => ({
        operationalHour,
        grossRevenueInCents: stats.grossRevenueInCents,
        bookedSlots: stats.bookedSlots,
      }))
      .sort((a, b) => b.grossRevenueInCents - a.grossRevenueInCents)
      .slice(0, 5);

    return {
      tenantId: actor.tenantId,
      totalSlots,
      bookedSlots,
      emptySlots,
      completedSlots,
      cancelledSlots,
      noShowSlots,
      occupancyRate: totalSlots > 0 ? Number((bookedSlots / totalSlots).toFixed(4)) : 0,
      cancellationRate: totalAttempts > 0 ? Number((cancelledSlots / totalAttempts).toFixed(4)) : 0,
      noShowRate: totalAttempts > 0 ? Number((noShowSlots / totalAttempts).toFixed(4)) : 0,
      grossRevenueInCents,
      netRevenueInCents,
      topRevenueHours,
    };
  }

  generatePriceSuggestions(params: {
    tenantId: string;
    pitchId: string;
    dayOfWeek: number;
    operationalHour: number;
    currentPriceInCents: number;
    minPriceInCents?: number;
    maxPriceInCents?: number;
    weeksWindow?: number;
  }): PriceSuggestionRecord | null {
    const {
      tenantId,
      pitchId,
      dayOfWeek,
      operationalHour,
      currentPriceInCents,
      minPriceInCents = 10000,
      maxPriceInCents = 500000,
      weeksWindow = 4,
    } = params;

    const matchingMetrics = Array.from(this.store.metrics.values())
      .filter((m) => {
        if (m.tenantId !== tenantId || m.pitchId !== pitchId || m.operationalHour !== operationalHour) {
          return false;
        }
        const dateObj = new Date(`${m.businessDate}T12:00:00Z`);
        return dateObj.getUTCDay() === dayOfWeek;
      })
      .sort((a, b) => b.businessDate.localeCompare(a.businessDate))
      .slice(0, weeksWindow);

    if (matchingMetrics.length === 0) {
      return null;
    }

    const totalSlots = matchingMetrics.reduce((sum, m) => sum + m.totalSlots, 0);
    const bookedSlots = matchingMetrics.reduce((sum, m) => sum + m.bookedSlots, 0);
    const occupancy = totalSlots > 0 ? bookedSlots / totalSlots : 0;
    const occupancyPercent = Math.round(occupancy * 100);

    let suggestedPriceInCents = currentPriceInCents;
    let rationale = '';

    if (occupancy >= 0.85) {
      suggestedPriceInCents = Math.min(maxPriceInCents, Math.round(currentPriceInCents * 1.1));
      rationale = `Son ${matchingMetrics.length} haftada aynı gün ${String(operationalHour).padStart(2, '0')}:00 doluluğu %${occupancyPercent}; %10 artış önerildi.`;
    } else if (occupancy < 0.35) {
      suggestedPriceInCents = Math.max(minPriceInCents, Math.round(currentPriceInCents * 0.9));
      rationale = `Son ${matchingMetrics.length} haftada aynı gün ${String(operationalHour).padStart(2, '0')}:00 doluluğu %${occupancyPercent}; %10 indirim önerildi.`;
    } else {
      return null;
    }

    if (suggestedPriceInCents <= 0 || suggestedPriceInCents === currentPriceInCents) {
      return null;
    }

    const suggestion: PriceSuggestionRecord = {
      id: randomUUID(),
      tenantId,
      pitchId,
      dayOfWeek,
      startHour: operationalHour,
      endHour: (operationalHour + 1) % 24,
      currentPriceInCents,
      suggestedPriceInCents,
      rationale,
      status: 'PENDING',
      reviewedById: null,
      reviewedAt: null,
      createdAt: new Date(),
    };

    this.store.suggestions.set(suggestion.id, suggestion);
    return suggestion;
  }

  reviewPriceSuggestion(params: {
    actor: AnalyticsActor;
    suggestionId: string;
    decision: 'APPROVED' | 'REJECTED';
  }): { suggestion: PriceSuggestionRecord; appliedPriceRule: PriceRuleRecord | null } {
    const { actor, suggestionId, decision } = params;
    this.assertTenantManager(actor);

    const suggestion = this.store.suggestions.get(suggestionId);
    if (!suggestion || suggestion.tenantId !== actor.tenantId) {
      throw new AnalyticsError('NOT_FOUND', 'Fiyat önerisi bulunamadı.', 404);
    }

    if (suggestion.status !== 'PENDING') {
      throw new AnalyticsError('INVALID_STATE', 'Yalnızca PENDING durumundaki öneriler değerlendirilebilir.', 409);
    }

    suggestion.status = decision;
    suggestion.reviewedById = actor.userId;
    suggestion.reviewedAt = new Date();

    let appliedPriceRule: PriceRuleRecord | null = null;
    if (decision === 'APPROVED') {
      const ruleKey = `${suggestion.tenantId}:${suggestion.pitchId ?? 'ALL'}:${suggestion.dayOfWeek}:${suggestion.startHour}`;
      const existingRule = this.store.priceRules.get(ruleKey);
      appliedPriceRule = {
        id: existingRule?.id ?? randomUUID(),
        tenantId: suggestion.tenantId,
        pitchId: suggestion.pitchId,
        dayOfWeek: suggestion.dayOfWeek,
        startHour: suggestion.startHour,
        endHour: suggestion.endHour,
        priceInCents: suggestion.suggestedPriceInCents,
        updatedAt: new Date(),
      };
      this.store.priceRules.set(ruleKey, appliedPriceRule);

      this.store.auditLogs.push({
        id: randomUUID(),
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'PRICE_SUGGESTION_APPROVED',
        entityType: 'PriceSuggestion',
        entityId: suggestion.id,
        details: `Fiyat ${suggestion.currentPriceInCents} -> ${suggestion.suggestedPriceInCents} kuruş olarak onaylandı.`,
        createdAt: new Date(),
      });
    } else {
      this.store.auditLogs.push({
        id: randomUUID(),
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'PRICE_SUGGESTION_REJECTED',
        entityType: 'PriceSuggestion',
        entityId: suggestion.id,
        details: 'Fiyat önerisi reddedildi.',
        createdAt: new Date(),
      });
    }

    return { suggestion, appliedPriceRule };
  }

  private assertTenantManager(actor: AnalyticsActor): void {
    if (!['STAFF', 'TENANT_ADMIN', 'TENANT_OWNER', 'PLATFORM_ADMIN'].includes(actor.role)) {
      throw new AnalyticsError('FORBIDDEN', 'Bu işlem için işletme yöneticisi yetkisi gereklidir.', 403);
    }
  }
}
