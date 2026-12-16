import { describe, it, expect, beforeEach } from 'vitest';
import {
  RecurringBookingService,
  RecurringBookingError,
  generateWeeklyOccurrenceSlots,
  type ActorContext,
} from './recurring';

describe('Faz 16 — Haftalık Tekrarlayan Rezervasyon (BookingSeries)', () => {
  let service: RecurringBookingService;
  const tenantA = 'tenant-a';
  const tenantB = 'tenant-b';
  const pitch1 = 'pitch-1';
  const user1 = 'user-1';

  const actorA: ActorContext = {
    userId: user1,
    tenantId: tenantA,
    role: 'USER',
  };

  const actorB: ActorContext = {
    userId: 'user-b',
    tenantId: tenantB,
    role: 'USER',
  };

  beforeEach(() => {
    service = new RecurringBookingService();
  });

  it('1. İdempotent çift üretim: aynı idempotencyKey ile iki kez çağrıldığında çift seri veya çift booking oluşturmaz', () => {
    const input = {
      tenantId: tenantA,
      pitchId: pitch1,
      userId: user1,
      dayOfWeek: 3, // Çarşamba
      localStartTime: '21:00',
      durationMinutes: 60,
      startBusinessDate: '2026-12-16', // Çarşamba
      endBusinessDate: '2027-01-06',
      maxOccurrences: 4,
      idempotencyKey: 'idem-series-001',
      pricePerOccurrenceInCents: 150000,
      depositPerOccurrenceInCents: 50000,
    };

    const first = service.createSeries(input, actorA);
    expect(first.idempotentReplay).toBe(false);
    expect(first.createdBookings).toHaveLength(4);
    expect(first.totalDepositInCents).toBe(200000);

    const second = service.createSeries(input, actorA);
    expect(second.idempotentReplay).toBe(true);
    expect(second.series.id).toBe(first.series.id);
    expect(second.createdBookings).toHaveLength(4);
    expect(service.listSeriesBookings(first.series.id, tenantA)).toHaveLength(4);
  });

  it('2. Kısmi çakışma ve Blackout raporlama: çakışan veya kapalı haftalar atlanır, uygun haftalar oluşturulur', () => {
    // 2. hafta (2026-12-23 21:00-22:00 Istanbul = 18:00-19:00 UTC) için Blackout ekle
    service.addBlackout({
      tenantId: tenantA,
      pitchId: pitch1,
      startTime: new Date('2026-12-23T18:00:00.000Z'),
      endTime: new Date('2026-12-23T19:00:00.000Z'),
      reason: 'Saha bakımı',
    });

    // 3. hafta (2026-12-30 21:00-22:00 Istanbul = 18:00-19:00 UTC) için mevcut rezervasyon ekle
    service.addExistingBooking({
      id: 'existing-booking-3',
      tenantId: tenantA,
      pitchId: pitch1,
      userId: 'other-user',
      teamId: null,
      seriesId: 'other-series',
      occurrenceIndex: 1,
      businessDate: '2026-12-30',
      startTime: new Date('2026-12-30T18:00:00.000Z'),
      endTime: new Date('2026-12-30T19:00:00.000Z'),
      status: 'CONFIRMED',
      totalPriceInCents: 150000,
      depositPriceInCents: 50000,
      cancellationReason: null,
      cancelledAt: null,
      createdAt: new Date(),
    });

    const result = service.createSeries(
      {
        tenantId: tenantA,
        pitchId: pitch1,
        userId: user1,
        dayOfWeek: 3,
        localStartTime: '21:00',
        durationMinutes: 60,
        startBusinessDate: '2026-12-16',
        endBusinessDate: '2027-01-06',
        maxOccurrences: 4,
        idempotencyKey: 'idem-partial-002',
        pricePerOccurrenceInCents: 150000,
        depositPerOccurrenceInCents: 50000,
      },
      actorA
    );

    expect(result.createdBookings.map((b) => b.businessDate)).toEqual([
      '2026-12-16',
      '2027-01-06',
    ]);
    expect(result.skippedOccurrences).toEqual([
      {
        occurrenceIndex: 2,
        businessDate: '2026-12-23',
        reason: 'BLACKOUT',
        detail: 'Saha bakımı',
      },
      {
        occurrenceIndex: 3,
        businessDate: '2026-12-30',
        reason: 'CONFLICT',
        detail: 'Çakışan rezervasyon: existing-booking-3',
      },
    ]);
  });

  it('3. Tekil iptal, kalan seriyi iptal ve Faz 5 maç günü iptal yasağı', () => {
    const result = service.createSeries(
      {
        tenantId: tenantA,
        pitchId: pitch1,
        userId: user1,
        dayOfWeek: 3,
        localStartTime: '20:00',
        durationMinutes: 60,
        startBusinessDate: '2026-12-16',
        endBusinessDate: '2027-01-06',
        maxOccurrences: 4,
        idempotencyKey: 'idem-cancel-003',
        pricePerOccurrenceInCents: 120000,
        depositPerOccurrenceInCents: 40000,
      },
      actorA
    );

    // Maç günü iptal yasağı (Faz 5)
    expect(() =>
      service.cancelOccurrence({
        tenantId: tenantA,
        seriesId: result.series.id,
        bookingId: result.createdBookings[0]!.id,
        currentBusinessDate: '2026-12-16',
        reason: 'Vazgeçtim',
        actor: actorA,
      })
    ).toThrow(RecurringBookingError);

    // 2. haftayı maç gününden önce iptal et -> diğerleri etkilenmemeli
    const cancelled2 = service.cancelOccurrence({
      tenantId: tenantA,
      seriesId: result.series.id,
      bookingId: result.createdBookings[1]!.id,
      currentBusinessDate: '2026-12-16',
      reason: 'Oyuncu eksik',
      actor: actorA,
    });
    expect(cancelled2.status).toBe('CANCELLED');
    expect(service.getSeriesById(result.series.id, tenantA)?.status).toBe('PARTIALLY_CANCELLED');
    expect(service.getBookingEvents(cancelled2.id).some((e) => e.toStatus === 'CANCELLED')).toBe(true);

    // Kalan seriyi iptal et (2026-12-16 maç günü olduğu için atlanır, 3. ve 4. hafta iptal edilir)
    const remaining = service.cancelRemainingSeries({
      tenantId: tenantA,
      seriesId: result.series.id,
      currentBusinessDate: '2026-12-16',
      reason: 'Seri sonlandırıldı',
      actor: actorA,
    });
    expect(remaining.cancelledBookings).toHaveLength(2);
    expect(remaining.skippedMatchDay).toHaveLength(1);
    expect(remaining.skippedMatchDay[0]!.businessDate).toBe('2026-12-16');
  });

  it('4. Gece yarısını aşan (00:00–05:00) haftalık seanslar doğru businessDate, UTC timestamp ve kronolojik sırada üretilir', () => {
    const slots = generateWeeklyOccurrenceSlots({
      startBusinessDate: '2026-12-18', // Cuma futbol günü
      endBusinessDate: '2027-01-01',
      dayOfWeek: 5, // Cuma
      localStartTime: '01:00', // Cumartesi sabaha karşı 01:00 Istanbul = Cuma 22:00 UTC
      durationMinutes: 60,
      maxOccurrences: 3,
    });

    expect(slots).toHaveLength(3);
    expect(slots[0]!.businessDate).toBe('2026-12-18');
    // 2026-12-19 01:00 Europe/Istanbul (UTC+3) = 2026-12-18 22:00 UTC
    expect(slots[0]!.startTime.toISOString()).toBe('2026-12-18T22:00:00.000Z');
    expect(slots[0]!.endTime.toISOString()).toBe('2026-12-18T23:00:00.000Z');

    expect(slots[1]!.startTime.getTime()).toBeGreaterThan(slots[0]!.startTime.getTime());
    expect(slots[2]!.startTime.getTime()).toBeGreaterThan(slots[1]!.startTime.getTime());
  });

  it('5. Tenant izolasyonu ve ADR 0005 kapora webhook onayı', () => {
    const created = service.createSeries(
      {
        tenantId: tenantA,
        pitchId: pitch1,
        userId: user1,
        dayOfWeek: 4,
        localStartTime: '19:00',
        durationMinutes: 60,
        startBusinessDate: '2026-12-17',
        endBusinessDate: '2026-12-24',
        maxOccurrences: 2,
        depositPolicy: 'UPFRONT_BATCH',
        idempotencyKey: 'idem-tenant-005',
        pricePerOccurrenceInCents: 100000,
        depositPerOccurrenceInCents: 30000,
      },
      actorA
    );

    // Tenant B kullanıcısı Tenant A serisine erişemez (403)
    expect(() =>
      service.cancelRemainingSeries({
        tenantId: tenantA,
        seriesId: created.series.id,
        currentBusinessDate: '2026-12-16',
        reason: 'Yetkisiz',
        actor: actorB,
      })
    ).toThrow(RecurringBookingError);

    // Webhook olmadan hiçbir tekrar CONFIRMED değildir
    expect(created.createdBookings.every((b) => b.status === 'DEPOSIT_PENDING')).toBe(true);

    // Doğrulanmış webhook sonrası tüm DEPOSIT_PENDING tekrarlar CONFIRMED olur
    const confirmed = service.confirmSeriesDepositWebhook({
      tenantId: tenantA,
      seriesId: created.series.id,
    });
    expect(confirmed).toHaveLength(2);
    expect(confirmed.every((b) => b.status === 'CONFIRMED')).toBe(true);
  });
});
