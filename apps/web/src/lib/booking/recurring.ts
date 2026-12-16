import { randomUUID } from 'node:crypto';

export type DepositPolicy = 'UPFRONT_BATCH' | 'PER_OCCURRENCE';
export type SeriesStatus = 'ACTIVE' | 'PARTIALLY_CANCELLED' | 'CANCELLED' | 'COMPLETED';
export type OccurrenceBookingStatus =
  | 'HOLD'
  | 'DEPOSIT_PENDING'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface OccurrenceSlot {
  occurrenceIndex: number;
  businessDate: string; // YYYY-MM-DD (Europe/Istanbul football day)
  startTime: Date; // UTC
  endTime: Date; // UTC
}

export interface SeriesBookingRecord {
  id: string;
  tenantId: string;
  pitchId: string;
  userId: string;
  teamId: string | null;
  seriesId: string;
  occurrenceIndex: number;
  businessDate: string;
  startTime: Date;
  endTime: Date;
  status: OccurrenceBookingStatus;
  totalPriceInCents: number;
  depositPriceInCents: number;
  cancellationReason: string | null;
  cancelledAt: Date | null;
  createdAt: Date;
}

export interface BookingSeriesRecord {
  id: string;
  tenantId: string;
  pitchId: string;
  userId: string;
  teamId: string | null;
  dayOfWeek: number; // 0-6
  localStartTime: string; // HH:mm
  durationMinutes: number;
  startBusinessDate: string;
  endBusinessDate: string;
  maxOccurrences: number;
  depositPolicy: DepositPolicy;
  status: SeriesStatus;
  idempotencyKey: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SkippedOccurrence {
  occurrenceIndex: number;
  businessDate: string;
  reason: 'BLACKOUT' | 'CONFLICT';
  detail: string;
}

export interface BookingEventRecord {
  id: string;
  tenantId: string;
  bookingId: string;
  actorId: string | null;
  fromStatus: OccurrenceBookingStatus;
  toStatus: OccurrenceBookingStatus;
  reason: string;
  createdAt: Date;
}

export interface AuditLogRecord {
  id: string;
  tenantId: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: Date;
}

export interface BlackoutWindow {
  tenantId: string;
  pitchId: string;
  startTime: Date;
  endTime: Date;
  reason: string;
}

export interface CreateSeriesInput {
  tenantId: string;
  pitchId: string;
  userId: string;
  teamId?: string | null;
  dayOfWeek: number;
  localStartTime: string;
  durationMinutes: number;
  startBusinessDate: string;
  endBusinessDate: string;
  maxOccurrences: number;
  depositPolicy?: DepositPolicy;
  idempotencyKey: string;
  pricePerOccurrenceInCents: number;
  depositPerOccurrenceInCents: number;
}

export interface ActorContext {
  userId: string;
  tenantId: string;
  role: 'USER' | 'STAFF' | 'OWNER' | 'PLATFORM_ADMIN';
}

export class RecurringBookingError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'RecurringBookingError';
  }
}

const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000; // Europe/Istanbul is permanently UTC+3
const MAX_ALLOWED_OCCURRENCES = 52;

function parseBusinessDate(dateStr: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new RecurringBookingError('INVALID_DATE', `Geçersiz tarih formatı: ${dateStr}`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function formatDateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysToBusinessDate(dateStr: string, days: number): string {
  const { year, month, day } = parseBusinessDate(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return formatDateUTC(dt);
}

function getDayOfWeekForBusinessDate(dateStr: string): number {
  const { year, month, day } = parseBusinessDate(dateStr);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function validateLocalStartTime(localStartTime: string, durationMinutes: number): {
  hour: number;
  minute: number;
  isAfterMidnight: boolean;
} {
  const match = /^(\d{2}):(\d{2})$/.exec(localStartTime);
  if (!match) {
    throw new RecurringBookingError('INVALID_TIME', `Geçersiz saat formatı: ${localStartTime}`);
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    throw new RecurringBookingError('INVALID_TIME', `Geçersiz saat: ${localStartTime}`);
  }
  if (durationMinutes < 30 || durationMinutes > 180) {
    throw new RecurringBookingError('INVALID_DURATION', 'Süre 30 ile 180 dakika arasında olmalıdır');
  }

  // Operational window: 12:00 to 05:00 (next calendar day)
  const isAfterMidnight = hour < 12;
  if (isAfterMidnight && hour >= 5) {
    throw new RecurringBookingError(
      'OUTSIDE_OPERATING_HOURS',
      'Rezervasyon saati 12:00–05:00 çalışma aralığı dışında'
    );
  }

  const startOffsetFromNoon = isAfterMidnight
    ? (hour + 24 - 12) * 60 + minute
    : (hour - 12) * 60 + minute;
  const endOffsetFromNoon = startOffsetFromNoon + durationMinutes;
  const maxOffsetFromNoon = (29 - 12) * 60; // 05:00 next day = 17 * 60 = 1020 mins

  if (endOffsetFromNoon > maxOffsetFromNoon) {
    throw new RecurringBookingError(
      'OUTSIDE_OPERATING_HOURS',
      'Seans bitiş saati 05:00 sınırını aşamaz'
    );
  }

  return { hour, minute, isAfterMidnight };
}

/**
 * Deterministically generates weekly occurrence slots in UTC for Europe/Istanbul
 * including after-midnight (00:00–05:00) sessions.
 */
export function generateWeeklyOccurrenceSlots(params: {
  startBusinessDate: string;
  endBusinessDate: string;
  dayOfWeek: number;
  localStartTime: string;
  durationMinutes: number;
  maxOccurrences: number;
}): OccurrenceSlot[] {
  const {
    startBusinessDate,
    endBusinessDate,
    dayOfWeek,
    localStartTime,
    durationMinutes,
    maxOccurrences,
  } = params;

  if (dayOfWeek < 0 || dayOfWeek > 6 || !Number.isInteger(dayOfWeek)) {
    throw new RecurringBookingError('INVALID_DAY_OF_WEEK', 'Haftanın günü 0–6 arasında olmalıdır');
  }
  if (maxOccurrences < 1 || maxOccurrences > MAX_ALLOWED_OCCURRENCES || !Number.isInteger(maxOccurrences)) {
    throw new RecurringBookingError(
      'INVALID_MAX_OCCURRENCES',
      `Tekrar sayısı 1 ile ${MAX_ALLOWED_OCCURRENCES} arasında olmalıdır`
    );
  }
  if (endBusinessDate < startBusinessDate) {
    throw new RecurringBookingError('INVALID_DATE_RANGE', 'Bitiş tarihi başlangıç tarihinden önce olamaz');
  }

  const { hour, minute, isAfterMidnight } = validateLocalStartTime(localStartTime, durationMinutes);

  // Find first matching dayOfWeek >= startBusinessDate
  const startDow = getDayOfWeekForBusinessDate(startBusinessDate);
  const deltaDays = (dayOfWeek - startDow + 7) % 7;
  let currentBusinessDate = addDaysToBusinessDate(startBusinessDate, deltaDays);

  const slots: OccurrenceSlot[] = [];
  let occurrenceIndex = 1;

  while (currentBusinessDate <= endBusinessDate && slots.length < maxOccurrences) {
    // If localStartTime is 00:00-04:59, the actual calendar date is businessDate + 1 day
    const calendarDate = isAfterMidnight
      ? addDaysToBusinessDate(currentBusinessDate, 1)
      : currentBusinessDate;
    const { year, month, day } = parseBusinessDate(calendarDate);

    // Local Europe/Istanbul timestamp in UTC ms, then subtract 3 hours to get true UTC
    const localAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
    const startTime = new Date(localAsUtcMs - ISTANBUL_OFFSET_MS);
    const endTime = new Date(startTime.getTime() + durationMinutes * 60 * 1000);

    slots.push({
      occurrenceIndex,
      businessDate: currentBusinessDate,
      startTime,
      endTime,
    });

    occurrenceIndex += 1;
    currentBusinessDate = addDaysToBusinessDate(currentBusinessDate, 7);
  }

  return slots;
}

export class RecurringBookingService {
  private seriesMap = new Map<string, BookingSeriesRecord>();
  private idempotencyIndex = new Map<string, string>(); // `${tenantId}:${idempotencyKey}` -> seriesId
  private bookings: SeriesBookingRecord[] = [];
  private blackouts: BlackoutWindow[] = [];
  private bookingEvents: BookingEventRecord[] = [];
  private auditLogs: AuditLogRecord[] = [];
  private skippedBySeries = new Map<string, SkippedOccurrence[]>();

  addBlackout(blackout: BlackoutWindow): void {
    this.blackouts.push(blackout);
  }

  addExistingBooking(booking: SeriesBookingRecord): void {
    this.bookings.push(booking);
  }

  getSeriesById(seriesId: string, tenantId: string): BookingSeriesRecord | null {
    const series = this.seriesMap.get(seriesId);
    if (!series || series.tenantId !== tenantId) return null;
    return series;
  }

  listSeriesBookings(seriesId: string, tenantId: string): SeriesBookingRecord[] {
    return this.bookings
      .filter((b) => b.seriesId === seriesId && b.tenantId === tenantId)
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  }

  getBookingEvents(bookingId: string): BookingEventRecord[] {
    return this.bookingEvents.filter((e) => e.bookingId === bookingId);
  }

  getAuditLogs(tenantId: string): AuditLogRecord[] {
    return this.auditLogs.filter((l) => l.tenantId === tenantId);
  }

  private assertTenantAccess(actor: ActorContext, targetTenantId: string): void {
    if (actor.role !== 'PLATFORM_ADMIN' && actor.tenantId !== targetTenantId) {
      throw new RecurringBookingError('FORBIDDEN_TENANT_ACCESS', 'Bu işletmeye erişim yetkiniz yok', 403);
    }
  }

  private hasOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
    return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
  }

  createSeries(input: CreateSeriesInput, actor: ActorContext): {
    series: BookingSeriesRecord;
    createdBookings: SeriesBookingRecord[];
    skippedOccurrences: SkippedOccurrence[];
    totalDepositInCents: number;
    idempotentReplay: boolean;
  } {
    this.assertTenantAccess(actor, input.tenantId);

    const idemKey = `${input.tenantId}:${input.idempotencyKey}`;
    const existingSeriesId = this.idempotencyIndex.get(idemKey);
    if (existingSeriesId) {
      const existingSeries = this.seriesMap.get(existingSeriesId)!;
      const existingBookings = this.listSeriesBookings(existingSeriesId, input.tenantId);
      const skipped = this.skippedBySeries.get(existingSeriesId) ?? [];
      const totalDepositInCents = existingBookings
        .filter((b) => b.status === 'DEPOSIT_PENDING' || b.status === 'CONFIRMED')
        .reduce((sum, b) => sum + b.depositPriceInCents, 0);
      return {
        series: existingSeries,
        createdBookings: existingBookings,
        skippedOccurrences: skipped,
        totalDepositInCents,
        idempotentReplay: true,
      };
    }

    const slots = generateWeeklyOccurrenceSlots({
      startBusinessDate: input.startBusinessDate,
      endBusinessDate: input.endBusinessDate,
      dayOfWeek: input.dayOfWeek,
      localStartTime: input.localStartTime,
      durationMinutes: input.durationMinutes,
      maxOccurrences: input.maxOccurrences,
    });

    const now = new Date();
    const depositPolicy: DepositPolicy = input.depositPolicy ?? 'UPFRONT_BATCH';
    const seriesId = randomUUID();

    const series: BookingSeriesRecord = {
      id: seriesId,
      tenantId: input.tenantId,
      pitchId: input.pitchId,
      userId: input.userId,
      teamId: input.teamId ?? null,
      dayOfWeek: input.dayOfWeek,
      localStartTime: input.localStartTime,
      durationMinutes: input.durationMinutes,
      startBusinessDate: input.startBusinessDate,
      endBusinessDate: input.endBusinessDate,
      maxOccurrences: input.maxOccurrences,
      depositPolicy,
      status: 'ACTIVE',
      idempotencyKey: input.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    };

    const createdBookings: SeriesBookingRecord[] = [];
    const skippedOccurrences: SkippedOccurrence[] = [];

    for (const slot of slots) {
      // Check blackout
      const blackout = this.blackouts.find(
        (bl) =>
          bl.tenantId === input.tenantId &&
          bl.pitchId === input.pitchId &&
          this.hasOverlap(slot.startTime, slot.endTime, bl.startTime, bl.endTime)
      );
      if (blackout) {
        skippedOccurrences.push({
          occurrenceIndex: slot.occurrenceIndex,
          businessDate: slot.businessDate,
          reason: 'BLACKOUT',
          detail: blackout.reason,
        });
        continue;
      }

      // Check overlapping active bookings
      const conflict = this.bookings.find(
        (b) =>
          b.tenantId === input.tenantId &&
          b.pitchId === input.pitchId &&
          (b.status === 'HOLD' || b.status === 'DEPOSIT_PENDING' || b.status === 'CONFIRMED') &&
          this.hasOverlap(slot.startTime, slot.endTime, b.startTime, b.endTime)
      );
      if (conflict) {
        skippedOccurrences.push({
          occurrenceIndex: slot.occurrenceIndex,
          businessDate: slot.businessDate,
          reason: 'CONFLICT',
          detail: `Çakışan rezervasyon: ${conflict.id}`,
        });
        continue;
      }

      // Per ADR 0005: UPFRONT_BATCH opens all as DEPOSIT_PENDING; PER_OCCURRENCE opens first as DEPOSIT_PENDING
      const initialStatus: OccurrenceBookingStatus =
        depositPolicy === 'UPFRONT_BATCH' || createdBookings.length === 0
          ? 'DEPOSIT_PENDING'
          : 'HOLD';

      const bookingId = randomUUID();
      const booking: SeriesBookingRecord = {
        id: bookingId,
        tenantId: input.tenantId,
        pitchId: input.pitchId,
        userId: input.userId,
        teamId: input.teamId ?? null,
        seriesId,
        occurrenceIndex: slot.occurrenceIndex,
        businessDate: slot.businessDate,
        startTime: slot.startTime,
        endTime: slot.endTime,
        status: initialStatus,
        totalPriceInCents: input.pricePerOccurrenceInCents,
        depositPriceInCents: input.depositPerOccurrenceInCents,
        cancellationReason: null,
        cancelledAt: null,
        createdAt: now,
      };

      this.bookings.push(booking);
      createdBookings.push(booking);

      this.bookingEvents.push({
        id: randomUUID(),
        tenantId: input.tenantId,
        bookingId,
        actorId: actor.userId,
        fromStatus: 'HOLD',
        toStatus: initialStatus,
        reason: `Seri oluşturuldu (hafta #${slot.occurrenceIndex})`,
        createdAt: now,
      });
    }

    this.seriesMap.set(seriesId, series);
    this.idempotencyIndex.set(idemKey, seriesId);
    this.skippedBySeries.set(seriesId, skippedOccurrences);

    this.auditLogs.push({
      id: randomUUID(),
      tenantId: input.tenantId,
      actorId: actor.userId,
      action: 'CREATE',
      entityType: 'BookingSeries',
      entityId: seriesId,
      details: {
        createdCount: createdBookings.length,
        skippedCount: skippedOccurrences.length,
        depositPolicy,
      },
      createdAt: now,
    });

    const totalDepositInCents = createdBookings
      .filter((b) => b.status === 'DEPOSIT_PENDING')
      .reduce((sum, b) => sum + b.depositPriceInCents, 0);

    return {
      series,
      createdBookings,
      skippedOccurrences,
      totalDepositInCents,
      idempotentReplay: false,
    };
  }

  confirmSeriesDepositWebhook(params: {
    tenantId: string;
    seriesId: string;
    actorId?: string;
  }): SeriesBookingRecord[] {
    const series = this.getSeriesById(params.seriesId, params.tenantId);
    if (!series) {
      throw new RecurringBookingError('SERIES_NOT_FOUND', 'Rezervasyon serisi bulunamadı', 404);
    }

    const now = new Date();
    const confirmed: SeriesBookingRecord[] = [];
    for (const b of this.bookings) {
      if (b.seriesId === params.seriesId && b.tenantId === params.tenantId && b.status === 'DEPOSIT_PENDING') {
        b.status = 'CONFIRMED';
        confirmed.push(b);
        this.bookingEvents.push({
          id: randomUUID(),
          tenantId: params.tenantId,
          bookingId: b.id,
          actorId: params.actorId ?? null,
          fromStatus: 'DEPOSIT_PENDING',
          toStatus: 'CONFIRMED',
          reason: 'Doğrulanmış kapora webhooku ile seri onaylandı',
          createdAt: now,
        });
      }
    }
    return confirmed;
  }

  cancelOccurrence(params: {
    tenantId: string;
    seriesId: string;
    bookingId: string;
    currentBusinessDate: string;
    reason: string;
    actor: ActorContext;
  }): SeriesBookingRecord {
    this.assertTenantAccess(params.actor, params.tenantId);

    const series = this.getSeriesById(params.seriesId, params.tenantId);
    if (!series) {
      throw new RecurringBookingError('SERIES_NOT_FOUND', 'Rezervasyon serisi bulunamadı', 404);
    }

    const booking = this.bookings.find(
      (b) => b.id === params.bookingId && b.seriesId === params.seriesId && b.tenantId === params.tenantId
    );
    if (!booking) {
      throw new RecurringBookingError('BOOKING_NOT_FOUND', 'Tekrar rezervasyonu bulunamadı', 404);
    }

    // Faz 5 match-day cancellation rule
    if (params.currentBusinessDate >= booking.businessDate) {
      throw new RecurringBookingError(
        'MATCH_DAY_CANCELLATION_FORBIDDEN',
        'Maç günü veya geçmiş tarihli rezervasyonlar iptal edilemez',
        400
      );
    }

    if (booking.status === 'CANCELLED') {
      return booking;
    }

    const prevStatus = booking.status;
    const now = new Date();
    booking.status = 'CANCELLED';
    booking.cancellationReason = params.reason;
    booking.cancelledAt = now;

    this.bookingEvents.push({
      id: randomUUID(),
      tenantId: params.tenantId,
      bookingId: booking.id,
      actorId: params.actor.userId,
      fromStatus: prevStatus,
      toStatus: 'CANCELLED',
      reason: params.reason,
      createdAt: now,
    });

    this.auditLogs.push({
      id: randomUUID(),
      tenantId: params.tenantId,
      actorId: params.actor.userId,
      action: 'STATUS_CHANGE',
      entityType: 'Booking',
      entityId: booking.id,
      details: { seriesId: params.seriesId, fromStatus: prevStatus, toStatus: 'CANCELLED' },
      createdAt: now,
    });

    const seriesBookings = this.listSeriesBookings(params.seriesId, params.tenantId);
    const allCancelled = seriesBookings.every((b) => b.status === 'CANCELLED');
    series.status = allCancelled ? 'CANCELLED' : 'PARTIALLY_CANCELLED';
    series.updatedAt = now;

    return booking;
  }

  cancelRemainingSeries(params: {
    tenantId: string;
    seriesId: string;
    currentBusinessDate: string;
    reason: string;
    actor: ActorContext;
  }): { cancelledBookings: SeriesBookingRecord[]; skippedMatchDay: SeriesBookingRecord[] } {
    this.assertTenantAccess(params.actor, params.tenantId);

    const series = this.getSeriesById(params.seriesId, params.tenantId);
    if (!series) {
      throw new RecurringBookingError('SERIES_NOT_FOUND', 'Rezervasyon serisi bulunamadı', 404);
    }

    const now = new Date();
    const cancelledBookings: SeriesBookingRecord[] = [];
    const skippedMatchDay: SeriesBookingRecord[] = [];

    for (const b of this.listSeriesBookings(params.seriesId, params.tenantId)) {
      if (b.status === 'CANCELLED' || b.status === 'EXPIRED') continue;
      if (params.currentBusinessDate >= b.businessDate) {
        skippedMatchDay.push(b);
        continue;
      }

      const prevStatus = b.status;
      b.status = 'CANCELLED';
      b.cancellationReason = params.reason;
      b.cancelledAt = now;
      cancelledBookings.push(b);

      this.bookingEvents.push({
        id: randomUUID(),
        tenantId: params.tenantId,
        bookingId: b.id,
        actorId: params.actor.userId,
        fromStatus: prevStatus,
        toStatus: 'CANCELLED',
        reason: params.reason,
        createdAt: now,
      });
    }

    const allCancelled = this.listSeriesBookings(params.seriesId, params.tenantId).every(
      (b) => b.status === 'CANCELLED'
    );
    series.status = allCancelled ? 'CANCELLED' : 'PARTIALLY_CANCELLED';
    series.updatedAt = now;

    this.auditLogs.push({
      id: randomUUID(),
      tenantId: params.tenantId,
      actorId: params.actor.userId,
      action: 'STATUS_CHANGE',
      entityType: 'BookingSeries',
      entityId: params.seriesId,
      details: {
        cancelledCount: cancelledBookings.length,
        skippedMatchDayCount: skippedMatchDay.length,
      },
      createdAt: now,
    });

    return { cancelledBookings, skippedMatchDay };
  }
}
