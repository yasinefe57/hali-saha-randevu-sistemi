import { describe, it, expect } from "vitest";
import { BookingStatus, DepositType, OfferStatus, WaitlistStatus } from "@prisma/client";
import {
  assertTenantOwnership,
  createTenantFilter,
  sanitizeTenantPayload,
  TenantAccessDeniedError,
} from "./tenant";
import {
  isSlotOccupiedByStatus,
  doSlotsOverlap,
  hasConflictingBooking,
  calculateBusinessDate,
  isWithinOperatingHours,
  ACTIVE_OCCUPYING_STATUSES,
} from "./booking-validator";
import {
  validateOpeningHoursRule,
  validatePriceRuleConfig,
  calculateServerSideSlotPrice,
  generatePitchOperationalDaySlots,
  validateSlotAgainstSchedule,
} from "./calendar-pricing";
import {
  canTransitionBookingStatus,
  isBookingLeaseExpired,
  isTerminalBookingStatus,
  validateCustomerCancellationWindow,
} from "./booking-state-machine";
import {
  evaluateDepositRefundEligibility,
  findForbiddenCardField,
  generateReceiptNumber,
  sanitizePaymentPayloadForStorage,
} from "./payment-helpers";
import {
  MAX_WAITLIST_ENTRIES_PER_SLOT,
  buildWaitlistSlotKey,
  computeActiveQueuePosition,
  isActiveWaitlistStatus,
  isOfferExpired,
} from "./waitlist-helpers";
import {
  DEFAULT_USER_NOTIFICATION_PREFERENCES,
  calculateOutboxRetryDelaySeconds,
  evaluateDueMatchReminders,
  evaluateNotificationDeliveryPolicy,
  evaluateQuietHours,
  getDefaultNotificationTemplate,
  maskSensitiveNotificationBody,
  renderNotificationTemplate,
} from "./notification-helpers";
import {
  ConsentAction,
  NotificationCategory,
  NotificationChannel,
  NotificationType,
  PaymentStatus,
} from "@prisma/client";

describe("Faz 2 - Multi-Tenant İzolasyon Güvenliği", () => {
  const tenantA = "tenant-111-aaa";
  const tenantB = "tenant-222-bbb";

  it("aynı tenant için sahiplik doğrulamasını başarıyla geçmelidir", () => {
    const record = { id: "pitch-1", tenantId: tenantA, name: "Saha 1" };
    expect(() => assertTenantOwnership(record, tenantA)).not.toThrow();
  });

  it("farklı tenant verisine erişmeye çalışıldığında TenantAccessDeniedError fırlatmalıdır", () => {
    const record = { id: "pitch-2", tenantId: tenantB, name: "Saha 2" };
    expect(() => assertTenantOwnership(record, tenantA)).toThrow(TenantAccessDeniedError);
  });

  it("tenantId eksik veya boş olduğunda erişimi engellemelidir", () => {
    expect(() => assertTenantOwnership(null, tenantA)).toThrow(TenantAccessDeniedError);
    expect(() => assertTenantOwnership({ tenantId: undefined }, tenantA)).toThrow(
      TenantAccessDeniedError
    );
    expect(() => createTenantFilter("")).toThrow(TenantAccessDeniedError);
  });

  it("createTenantFilter geçerli tenantId ile filtre objesi oluşturmalıdır", () => {
    const filter = createTenantFilter(tenantA);
    expect(filter).toEqual({ tenantId: tenantA });
  });

  it("sanitizeTenantPayload istemciden gelen sahte tenantId'yi ezerek güvenli tenantId enjekte etmelidir", () => {
    const untrustedInput = { name: "Yeni Saha", tenantId: "hacker-tenant" };
    const sanitized = sanitizeTenantPayload(untrustedInput, tenantA);
    expect(sanitized.tenantId).toBe(tenantA);
  });
});

describe("Faz 2 - Rezervasyon Çakışma Önleme Mantığı (Exclusion Logic)", () => {
  const pitch1 = "pitch-alpha";
  const pitch2 = "pitch-beta";

  it("HOLD, DEPOSIT_PENDING ve CONFIRMED durumları slotu işgal etmelidir", () => {
    expect(ACTIVE_OCCUPYING_STATUSES).toContain(BookingStatus.HOLD);
    expect(ACTIVE_OCCUPYING_STATUSES).toContain(BookingStatus.DEPOSIT_PENDING);
    expect(ACTIVE_OCCUPYING_STATUSES).toContain(BookingStatus.CONFIRMED);

    expect(isSlotOccupiedByStatus(BookingStatus.HOLD)).toBe(true);
    expect(isSlotOccupiedByStatus(BookingStatus.DEPOSIT_PENDING)).toBe(true);
    expect(isSlotOccupiedByStatus(BookingStatus.CONFIRMED)).toBe(true);

    // İptal, süre aşımı veya tamamlananlar slotu işgal etmemeli
    expect(isSlotOccupiedByStatus(BookingStatus.CANCELLED)).toBe(false);
    expect(isSlotOccupiedByStatus(BookingStatus.EXPIRED)).toBe(false);
    expect(isSlotOccupiedByStatus(BookingStatus.COMPLETED)).toBe(false);
    expect(isSlotOccupiedByStatus(BookingStatus.NO_SHOW)).toBe(false);
  });

  it("çakışan zaman aralıklarını doğru tespit etmelidir", () => {
    const slotA = {
      startTime: new Date("2026-11-04T18:00:00Z"),
      endTime: new Date("2026-11-04T19:00:00Z"),
    };
    // Tam örtüşen
    const overlapping = {
      startTime: new Date("2026-11-04T18:30:00Z"),
      endTime: new Date("2026-11-04T19:30:00Z"),
    };
    // Bitişik ardışık slot (19:00 - 20:00 çakışmamalıdır)
    const adjacentAfter = {
      startTime: new Date("2026-11-04T19:00:00Z"),
      endTime: new Date("2026-11-04T20:00:00Z"),
    };

    expect(doSlotsOverlap(slotA, overlapping)).toBe(true);
    expect(doSlotsOverlap(slotA, adjacentAfter)).toBe(false);
  });

  it("aynı sahada aktif rezervasyon varken çakışmayı tespit etmelidir", () => {
    const existing = [
      {
        pitchId: pitch1,
        startTime: new Date("2026-11-04T18:00:00Z"),
        endTime: new Date("2026-11-04T19:00:00Z"),
        status: BookingStatus.CONFIRMED,
      },
    ];

    const candidateSamePitch = {
      startTime: new Date("2026-11-04T18:30:00Z"),
      endTime: new Date("2026-11-04T19:30:00Z"),
    };

    const candidateDiffPitch = {
      startTime: new Date("2026-11-04T18:30:00Z"),
      endTime: new Date("2026-11-04T19:30:00Z"),
    };

    // Aynı sahada çakışma var
    expect(hasConflictingBooking(candidateSamePitch, existing, pitch1)).toBe(true);
    // Farklı sahada çakışma olmamalı
    expect(hasConflictingBooking(candidateDiffPitch, existing, pitch2)).toBe(false);
  });

  it("iptal edilmiş veya süresi dolmuş rezervasyon çakışma yaratmamalıdır", () => {
    const existing = [
      {
        pitchId: pitch1,
        startTime: new Date("2026-11-04T18:00:00Z"),
        endTime: new Date("2026-11-04T19:00:00Z"),
        status: BookingStatus.CANCELLED,
      },
      {
        pitchId: pitch1,
        startTime: new Date("2026-11-04T19:00:00Z"),
        endTime: new Date("2026-11-04T20:00:00Z"),
        status: BookingStatus.EXPIRED,
      },
    ];

    const candidate = {
      startTime: new Date("2026-11-04T18:00:00Z"),
      endTime: new Date("2026-11-04T19:00:00Z"),
    };

    expect(hasConflictingBooking(candidate, existing, pitch1)).toBe(false);
  });
});

describe("Faz 2 - Gece Seansları ve Çalışma Saatleri (12:00 - 05:00)", () => {
  it("00:00 - 05:00 arasındaki gece seanslarını bir önceki günün futbol gecesine (businessDate) bağlamalıdır", () => {
    // 4 Kasım akşamı saat 21:00 UTC (TSİ 5 Kasım 00:00) -> 4 Kasım gecesidir
    const midnightTsi = new Date("2026-11-04T21:00:00Z");
    expect(calculateBusinessDate(midnightTsi, "Europe/Istanbul")).toBe("2026-11-04");

    // 4 Kasım gece 23:30 UTC (TSİ 5 Kasım 02:30) -> 4 Kasım gecesidir
    const lateNightTsi = new Date("2026-11-04T23:30:00Z");
    expect(calculateBusinessDate(lateNightTsi, "Europe/Istanbul")).toBe("2026-11-04");

    // TSİ 5 Kasım 13:00 (10:00 UTC) -> Artık 5 Kasım iş günüdür
    const afternoonTsi = new Date("2026-11-05T10:00:00Z");
    expect(calculateBusinessDate(afternoonTsi, "Europe/Istanbul")).toBe("2026-11-05");
  });

  it("12:00 - 05:00 çalışma aralığı kontrolü geçerli ve geçersiz seansları doğrulamalıdır", () => {
    // Geçerli öğleden sonra seansı (TSİ 15:00 - 16:00 => UTC 12:00 - 13:00)
    const validDaySlot = isWithinOperatingHours(
      new Date("2026-11-04T12:00:00Z"),
      new Date("2026-11-04T13:00:00Z"),
      "Europe/Istanbul"
    );
    expect(validDaySlot.isValid).toBe(true);

    // Geçerli gece seansı (TSİ 01:00 - 02:00 => UTC 22:00 - 23:00)
    const validNightSlot = isWithinOperatingHours(
      new Date("2026-11-04T22:00:00Z"),
      new Date("2026-11-04T23:00:00Z"),
      "Europe/Istanbul"
    );
    expect(validNightSlot.isValid).toBe(true);

    // Kapalı saat aralığında seans (TSİ 08:00 - 09:00 => UTC 05:00 - 06:00)
    const closedWindowSlot = isWithinOperatingHours(
      new Date("2026-11-05T05:00:00Z"),
      new Date("2026-11-05T06:00:00Z"),
      "Europe/Istanbul"
    );
    expect(closedWindowSlot.isValid).toBe(false);
    expect(closedWindowSlot.reason).toContain("kapalıdır");
  });
});

describe("Faz 4 - Sınır Çalışma Saatleri, Fiyat Motoru ve Özel Kapalı Zamanlar", () => {
  it("04:00-05:00 son seansını kabul etmeli; 04:30-05:30, 11:00-12:00 ve kapalı pencereyi aşan seansları reddetmelidir", () => {
    // TSİ 04:00 - 05:00 (UTC 01:00 - 02:00) -> GEÇERLİ son seans
    expect(
      isWithinOperatingHours(
        new Date("2026-11-05T01:00:00Z"),
        new Date("2026-11-05T02:00:00Z"),
        "Europe/Istanbul"
      ).isValid
    ).toBe(true);

    // TSİ 04:30 - 05:30 (UTC 01:30 - 02:30) -> GEÇERSİZ (05:00 sonrası)
    expect(
      isWithinOperatingHours(
        new Date("2026-11-05T01:30:00Z"),
        new Date("2026-11-05T02:30:00Z"),
        "Europe/Istanbul"
      ).isValid
    ).toBe(false);

    // TSİ 11:00 - 12:00 (UTC 08:00 - 09:00) -> GEÇERSİZ (12:00 öncesi)
    expect(
      isWithinOperatingHours(
        new Date("2026-11-04T08:00:00Z"),
        new Date("2026-11-04T09:00:00Z"),
        "Europe/Istanbul"
      ).isValid
    ).toBe(false);

    // TSİ 23:30 - 00:30 (UTC 20:30 - 21:30) -> GEÇERLİ gece yarısı geçişi
    expect(
      isWithinOperatingHours(
        new Date("2026-11-04T20:30:00Z"),
        new Date("2026-11-04T21:30:00Z"),
        "Europe/Istanbul"
      ).isValid
    ).toBe(true);

    // Ertesi gün kapalı pencereyi (05:00-12:00) aşan 25 saatlik sahte istek -> GEÇERSİZ
    expect(
      isWithinOperatingHours(
        new Date("2026-11-04T10:00:00Z"), // TSİ 13:00
        new Date("2026-11-05T11:00:00Z"), // Ertesi gün TSİ 14:00
        "Europe/Istanbul"
      ).isValid
    ).toBe(false);

    // Saniye / milisaniye kaydırma ile slot sınırını manipüle etme denemesi -> GEÇERSİZ
    expect(
      isWithinOperatingHours(
        new Date("2026-11-04T15:00:15.000Z"),
        new Date("2026-11-04T16:00:15.000Z"),
        "Europe/Istanbul"
      ).isValid
    ).toBe(false);
    expect(
      isWithinOperatingHours(
        new Date("2026-11-04T15:00:00.250Z"),
        new Date("2026-11-04T16:00:00.000Z"),
        "Europe/Istanbul"
      ).isValid
    ).toBe(false);
  });

  it("haftalık çalışma saati kuralında 05:00-12:00 kapalı penceresini sunucu tarafında reddetmelidir", () => {
    expect(
      validateOpeningHoursRule({
        dayOfWeek: 1,
        openTime: "12:00",
        closeTime: "05:00",
        slotDurationMinutes: 60,
        startIntervalMinutes: 60,
        bufferDurationMinutes: 0,
        isClosed: false,
      }).isValid
    ).toBe(true);

    expect(
      validateOpeningHoursRule({
        dayOfWeek: 1,
        openTime: "09:00", // Geçersiz: 12:00 öncesi
        closeTime: "23:00",
        slotDurationMinutes: 60,
        startIntervalMinutes: 60,
        bufferDurationMinutes: 0,
        isClosed: false,
      }).isValid
    ).toBe(false);

    expect(
      validateOpeningHoursRule({
        dayOfWeek: 1,
        openTime: "12:00",
        closeTime: "06:00", // Geçersiz: 05:00 sonrası
        slotDurationMinutes: 60,
        startIntervalMinutes: 60,
        bufferDurationMinutes: 0,
        isClosed: false,
      }).isValid
    ).toBe(false);

    expect(
      validatePriceRuleConfig({
        pitchId: null,
        dayOfWeek: null,
        startHour: 8, // Geçersiz: 08:00 kapalı saat
        endHour: 12,
        priceInCents: 150000,
        isNightTariff: false,
      }).isValid
    ).toBe(false);
  });

  it("gün/saat/saha önceliğine göre fiyatı ve kaporayı kuruş tamsayı olarak yeniden hesaplamalıdır", () => {
    const priceRules = [
      // Genel gündüz: 1500 TL
      { pitchId: null, dayOfWeek: null, startHour: 12, endHour: 18, priceInCents: 150000, isNightTariff: false },
      // Genel gece: 2000 TL
      { pitchId: null, dayOfWeek: null, startHour: 18, endHour: 5, priceInCents: 200000, isNightTariff: true },
      // Saha-2 özel akşam tarifesi: 2400 TL
      { pitchId: "pitch-vip", dayOfWeek: null, startHour: 18, endHour: 5, priceInCents: 240000, isNightTariff: true },
      // Saha-2 Çarşamba (dayOfWeek=3) özel kampanya gecesi: 2200 TL
      { pitchId: "pitch-vip", dayOfWeek: 3, startHour: 18, endHour: 5, priceInCents: 220000, isNightTariff: true },
    ];

    // 2026-11-04 Çarşamba gecesi TSİ 01:00 - 02:00 (UTC 2026-11-04T22:00Z - 23:00Z)
    // Çarşamba futbol gecesine aittir (dayOfWeek = 3) -> Saha-2 + Çarşamba kuralı (2200 TL = 220000 kuruş) kazanmalı!
    const wedNightVip = calculateServerSideSlotPrice({
      pitchId: "pitch-vip",
      startTimeUtc: new Date("2026-11-04T22:00:00Z"),
      endTimeUtc: new Date("2026-11-04T23:00:00Z"),
      priceRules,
      depositConfig: { depositType: DepositType.PERCENTAGE, depositValue: 30 },
    });

    expect(wedNightVip.ok).toBe(true);
    if (wedNightVip.ok) {
      expect(wedNightVip.totalPriceInCents).toBe(220000);
      expect(wedNightVip.depositPriceInCents).toBe(66000); // %30
      expect(wedNightVip.isNightTariff).toBe(true);
    }

    // 2026-11-05 Perşembe akşamı TSİ 20:00 - 21:00 (UTC 17:00 - 18:00) -> Saha-2 genel gece kuralı (2400 TL)
    const thuNightVip = calculateServerSideSlotPrice({
      pitchId: "pitch-vip",
      startTimeUtc: new Date("2026-11-05T17:00:00Z"),
      endTimeUtc: new Date("2026-11-05T18:00:00Z"),
      priceRules,
      depositConfig: { depositType: DepositType.FIXED, depositValue: 50000 },
    });

    expect(thuNightVip.ok).toBe(true);
    if (thuNightVip.ok) {
      expect(thuNightVip.totalPriceInCents).toBe(240000);
      expect(thuNightVip.depositPriceInCents).toBe(50000); // Sabit 500 TL
    }
  });

  it("özel kapalı zamanları (Blackout) ve tampon süreleri müsaitlik takvimine ve doğrulamaya yansıtmalıdır", () => {
    const openingHours = [
      {
        pitchId: "pitch-1",
        dayOfWeek: 3, // Çarşamba
        openTime: "12:00",
        closeTime: "05:00",
        slotDurationMinutes: 60,
        startIntervalMinutes: 60,
        bufferDurationMinutes: 15, // 15 dk temizlik tamponu
        isClosed: false,
      },
    ];
    const blackouts = [
      {
        id: "blk-1",
        pitchId: "pitch-1",
        startDateTime: new Date("2026-11-04T11:00:00Z"), // TSİ 14:00
        endDateTime: new Date("2026-11-04T13:00:00Z"),   // TSİ 16:00
        reason: "Çim Bakımı",
      },
    ];
    const bookings = [
      {
        id: "bk-1",
        pitchId: "pitch-1",
        startTime: new Date("2026-11-04T15:00:00Z"), // TSİ 18:00
        endTime: new Date("2026-11-04T16:00:00Z"),   // TSİ 19:00 (+15 dk tampon -> 19:15'e kadar meşgul!)
        status: BookingStatus.CONFIRMED,
      },
    ];
    const priceRules = [
      { pitchId: null, dayOfWeek: null, startHour: 12, endHour: 5, priceInCents: 180000, isNightTariff: false },
    ];

    const daySchedule = generatePitchOperationalDaySlots({
      pitchId: "pitch-1",
      businessDate: "2026-11-04",
      openingHours,
      blackouts,
      bookings,
      priceRules,
      depositConfig: { depositType: DepositType.PERCENTAGE, depositValue: 30 },
    });

    const slot14 = daySchedule.slots.find((s) => s.localStartTime === "14:00");
    expect(slot14?.status).toBe("BLACKOUT");
    expect(slot14?.isBookable).toBe(false);
    expect(slot14?.blackoutReason).toBe("Çim Bakımı");

    const slot18 = daySchedule.slots.find((s) => s.localStartTime === "18:00");
    expect(slot18?.status).toBe("OCCUPIED");

    // 19:00 - 20:00 slotu, 18:00-19:00 maçının 15 dk tamponu (19:15) ile çakıştığı için meşgul olmalı!
    const slot19 = daySchedule.slots.find((s) => s.localStartTime === "19:00");
    expect(slot19?.status).toBe("OCCUPIED");

    const slot20 = daySchedule.slots.find((s) => s.localStartTime === "20:00");
    expect(slot20?.status).toBe("AVAILABLE");
    expect(slot20?.isBookable).toBe(true);

    // Blackout anına doğrudan rezervasyon denemesi reddedilmeli
    const blackoutAttempt = validateSlotAgainstSchedule({
      pitchId: "pitch-1",
      pitchIsActive: true,
      startTimeUtc: new Date("2026-11-04T11:00:00Z"),
      endTimeUtc: new Date("2026-11-04T12:00:00Z"),
      openingHours,
      blackouts,
      bookings,
      priceRules,
      depositConfig: { depositType: DepositType.PERCENTAGE, depositValue: 30 },
    });
    expect(blackoutAttempt.ok).toBe(false);
    if (!blackoutAttempt.ok) {
      expect(blackoutAttempt.code).toBe("BLACKOUT_CONFLICT");
    }
  });
});

describe("Faz 5 - Durum Makinesi, Geçici Kilit Süresi ve İptal Penceresi Kuralları", () => {
  it("durum geçişlerini (HOLD -> DEPOSIT_PENDING -> CONFIRMED -> COMPLETED/NO_SHOW/CANCELLED/EXPIRED) katı kurallarla doğrulamalıdır", () => {
    expect(canTransitionBookingStatus(BookingStatus.HOLD, BookingStatus.DEPOSIT_PENDING)).toBe(true);
    expect(canTransitionBookingStatus(BookingStatus.HOLD, BookingStatus.EXPIRED)).toBe(true);
    expect(canTransitionBookingStatus(BookingStatus.HOLD, BookingStatus.CANCELLED)).toBe(true);
    // Müşteri kapora adımı olmadan doğrudan HOLD -> CONFIRMED geçemez
    expect(canTransitionBookingStatus(BookingStatus.HOLD, BookingStatus.CONFIRMED)).toBe(false);

    expect(
      canTransitionBookingStatus(BookingStatus.DEPOSIT_PENDING, BookingStatus.CONFIRMED)
    ).toBe(true);
    expect(
      canTransitionBookingStatus(BookingStatus.DEPOSIT_PENDING, BookingStatus.EXPIRED)
    ).toBe(true);
    expect(
      canTransitionBookingStatus(BookingStatus.DEPOSIT_PENDING, BookingStatus.CANCELLED)
    ).toBe(true);

    expect(canTransitionBookingStatus(BookingStatus.CONFIRMED, BookingStatus.COMPLETED)).toBe(true);
    expect(canTransitionBookingStatus(BookingStatus.CONFIRMED, BookingStatus.NO_SHOW)).toBe(true);
    expect(canTransitionBookingStatus(BookingStatus.CONFIRMED, BookingStatus.CANCELLED)).toBe(true);
    expect(canTransitionBookingStatus(BookingStatus.CONFIRMED, BookingStatus.EXPIRED)).toBe(false);

    // Sonlanmış (terminal) durumlardan hiçbir duruma geri dönülemez
    for (const terminal of [
      BookingStatus.CANCELLED,
      BookingStatus.EXPIRED,
      BookingStatus.COMPLETED,
      BookingStatus.NO_SHOW,
    ]) {
      expect(isTerminalBookingStatus(terminal)).toBe(true);
      expect(canTransitionBookingStatus(terminal, BookingStatus.CONFIRMED)).toBe(false);
      expect(canTransitionBookingStatus(terminal, BookingStatus.HOLD)).toBe(false);
    }
  });

  it("HOLD ve DEPOSIT_PENDING süre aşımını (lease expiry) milisaniye hassasiyetinde tespit etmelidir", () => {
    const holdExpiry = new Date("2026-11-06T12:05:00.000Z");
    const holdBooking = {
      status: BookingStatus.HOLD,
      holdExpiresAt: holdExpiry,
      depositExpiresAt: null,
    };

    expect(isBookingLeaseExpired(holdBooking, new Date("2026-11-06T12:04:59.999Z"))).toBe(false);
    expect(isBookingLeaseExpired(holdBooking, new Date("2026-11-06T12:05:00.000Z"))).toBe(true);

    const depositExpiry = new Date("2026-11-06T12:20:00.000Z");
    const pendingBooking = {
      status: BookingStatus.DEPOSIT_PENDING,
      holdExpiresAt: null,
      depositExpiresAt: depositExpiry,
    };

    expect(isBookingLeaseExpired(pendingBooking, new Date("2026-11-06T12:19:59.000Z"))).toBe(false);
    expect(isBookingLeaseExpired(pendingBooking, new Date("2026-11-06T12:20:00.000Z"))).toBe(true);
  });

  it("maç gününden önceki gün 23:59'a kadar iptale izin vermeli; maç günü 00:00 itibarıyla (gece yarısı sonrası seanslar dahil) reddetmelidir", () => {
    // 10 Kasım akşamı 21:00-22:00 TSİ (18:00-19:00 UTC) maçı -> businessDate = 2026-11-10
    const eveningMatchUtc = new Date("2026-11-10T18:00:00.000Z");

    // 9 Kasım 23:59 TSİ (20:59 UTC) -> İZİN VERİLMELİ
    const prevDayLate = validateCustomerCancellationWindow({
      businessDate: "2026-11-10",
      startTimeUtc: eveningMatchUtc,
      nowUtc: new Date("2026-11-09T20:59:00.000Z"),
      timezone: "Europe/Istanbul",
    });
    expect(prevDayLate.ok).toBe(true);

    // 10 Kasım 00:00 TSİ (9 Kasım 21:00 UTC) -> MAÇ GÜNÜ GİRDİ, YASAK
    const matchDayMidnight = validateCustomerCancellationWindow({
      businessDate: "2026-11-10",
      startTimeUtc: eveningMatchUtc,
      nowUtc: new Date("2026-11-09T21:00:00.000Z"),
      timezone: "Europe/Istanbul",
    });
    expect(matchDayMidnight.ok).toBe(false);
    if (!matchDayMidnight.ok) {
      expect(matchDayMidnight.code).toBe("MATCH_DAY_CANCELLATION_FORBIDDEN");
    }

    // Gece seansı: 11 Kasım 01:00 TSİ (10 Kasım 22:00 UTC), businessDate = "2026-11-10"
    // 10 Kasım öğleden sonra 15:00 TSİ (12:00 UTC) iptal denemesi -> MAÇ GÜNÜ OLDUĞU İÇİN YASAK
    const nightSessionUtc = new Date("2026-11-10T22:00:00.000Z");
    const nightSessionSameDayAttempt = validateCustomerCancellationWindow({
      businessDate: "2026-11-10",
      startTimeUtc: nightSessionUtc,
      nowUtc: new Date("2026-11-10T12:00:00.000Z"),
      timezone: "Europe/Istanbul",
    });
    expect(nightSessionSameDayAttempt.ok).toBe(false);
    if (!nightSessionSameDayAttempt.ok) {
      expect(nightSessionSameDayAttempt.code).toBe("MATCH_DAY_CANCELLATION_FORBIDDEN");
    }

    // Başlamış/geçmiş maç iptal denemesi -> MATCH_ALREADY_STARTED
    const startedAttempt = validateCustomerCancellationWindow({
      businessDate: "2026-11-10",
      startTimeUtc: eveningMatchUtc,
      nowUtc: new Date("2026-11-10T18:05:00.000Z"),
      timezone: "Europe/Istanbul",
    });
    expect(startedAttempt.ok).toBe(false);
    if (!startedAttempt.ok) {
      expect(startedAttempt.code).toBe("MATCH_ALREADY_STARTED");
    }
  });

  it("nowUtc verildiğinde geçmiş saatleri (PAST_SLOT) kapatmalı ve süresi dolmuş HOLD kilitlerini yok saymalıdır", () => {
    const priceRules = [
      { pitchId: null, dayOfWeek: null, startHour: 12, endHour: 5, priceInCents: 200000, isNightTariff: false },
    ];
    // Şu an: 4 Kasım TSİ 15:30 (UTC 12:30)
    const nowUtc = new Date("2026-11-04T12:30:00.000Z");
    const bookings = [
      {
        id: "stale-hold",
        pitchId: "pitch-1",
        startTime: new Date("2026-11-04T15:00:00.000Z"), // TSİ 18:00
        endTime: new Date("2026-11-04T16:00:00.000Z"),
        status: BookingStatus.HOLD,
        holdExpiresAt: new Date("2026-11-04T12:25:00.000Z"), // 5 dk önce dolmuş!
      },
    ];

    const schedule = generatePitchOperationalDaySlots({
      pitchId: "pitch-1",
      businessDate: "2026-11-04",
      openingHours: [],
      blackouts: [],
      bookings,
      priceRules,
      depositConfig: { depositType: DepositType.PERCENTAGE, depositValue: 30 },
      nowUtc,
    });

    // TSİ 14:00 (UTC 11:00) geçmişte kaldığı için CLOSED & isBookable=false olmalı
    const pastSlot14 = schedule.slots.find((s) => s.localStartTime === "14:00");
    expect(pastSlot14?.status).toBe("CLOSED");
    expect(pastSlot14?.isBookable).toBe(false);

    // TSİ 18:00 (UTC 15:00) üzerindeki HOLD süresi dolduğu için AVAILABLE olmalı
    const futureSlot18 = schedule.slots.find((s) => s.localStartTime === "18:00");
    expect(futureSlot18?.status).toBe("AVAILABLE");
    expect(futureSlot18?.isBookable).toBe(true);

    // Geçmiş saate doğrudan API validasyonu PAST_SLOT dönmeli
    const pastValidation = validateSlotAgainstSchedule({
      pitchId: "pitch-1",
      pitchIsActive: true,
      startTimeUtc: new Date("2026-11-04T11:00:00.000Z"),
      endTimeUtc: new Date("2026-11-04T12:00:00.000Z"),
      openingHours: [],
      blackouts: [],
      bookings,
      priceRules,
      depositConfig: { depositType: DepositType.PERCENTAGE, depositValue: 30 },
      nowUtc,
    });
    expect(pastValidation.ok).toBe(false);
    if (!pastValidation.ok) {
      expect(pastValidation.code).toBe("PAST_SLOT");
    }
  });
});

describe("Faz 6 - PCI-DSS Kart Koruması, Makbuz ve İade Uygunluk Yardımcıları", () => {
  it("ham kart verisi alanlarını iç içe nesnelerde dahi tespit edip saklama öncesi temizlemelidir", () => {
    expect(findForbiddenCardField({ bookingId: "b-1", provider: "mock" })).toBeNull();
    expect(
      findForbiddenCardField({ bookingId: "b-1", nested: { cardNumber: "4111111111111111" } })
    ).toBe("nested.cardNumber");
    expect(findForbiddenCardField({ cvv: "123" })).toBe("cvv");

    const sanitized = sanitizePaymentPayloadForStorage({
      providerTxId: "tx_1",
      cvc: "999",
      note: "Kart 4111 1111 1111 1111 ile denendi",
    }) as { providerTxId: string; cvc: string; note: string };
    expect(sanitized.providerTxId).toBe("tx_1");
    expect(sanitized.cvc).toBe("***REDACTED***");
    expect(sanitized.note).toContain("****MASKED_PAN****");
  });

  it("makbuz numarası üretmeli ve maç öncesi / maç günü iade kurallarını doğru değerlendirmelidir", () => {
    const paidAt = new Date("2026-11-04T09:15:00.000Z");
    const receiptNo = generateReceiptNumber({
      businessDate: "2026-11-08",
      bookingId: "bk-12345678-abcd",
      paidAt,
    });
    expect(receiptNo).toBe("MKB-20261108-BK123456-0915");

    // Maçtan önceki gün -> müşteri iadesi uygun
    const prevDay = evaluateDepositRefundEligibility({
      bookingStatus: BookingStatus.CONFIRMED,
      businessDate: "2026-11-08",
      startTimeUtc: new Date("2026-11-08T17:00:00.000Z"),
      depositStatus: PaymentStatus.SUCCESS,
      depositAmountInCents: 60000,
      nowUtc: new Date("2026-11-07T15:00:00.000Z"),
    });
    expect(prevDay.eligible).toBe(true);

    // Maç günü -> müşteri iadesi yasak, admin gerekçeli iadesi açık
    const matchDayCustomer = evaluateDepositRefundEligibility({
      bookingStatus: BookingStatus.CONFIRMED,
      businessDate: "2026-11-08",
      startTimeUtc: new Date("2026-11-08T17:00:00.000Z"),
      depositStatus: PaymentStatus.SUCCESS,
      depositAmountInCents: 60000,
      nowUtc: new Date("2026-11-08T10:00:00.000Z"),
      isAdminOverride: false,
    });
    expect(matchDayCustomer.eligible).toBe(false);
    if (!matchDayCustomer.eligible) {
      expect(matchDayCustomer.code).toBe("MATCH_DAY_CANCELLATION_FORBIDDEN");
    }

    const matchDayAdmin = evaluateDepositRefundEligibility({
      bookingStatus: BookingStatus.CONFIRMED,
      businessDate: "2026-11-08",
      startTimeUtc: new Date("2026-11-08T17:00:00.000Z"),
      depositStatus: PaymentStatus.SUCCESS,
      depositAmountInCents: 60000,
      nowUtc: new Date("2026-11-08T10:00:00.000Z"),
      isAdminOverride: true,
    });
    expect(matchDayAdmin.eligible).toBe(true);
  });

  it("Faz 7: bekleme listesi sıra hesaplama ve teklif süre aşımı yardımcılarını doğru değerlendirmelidir", () => {
    expect(MAX_WAITLIST_ENTRIES_PER_SLOT).toBe(3);
    expect(isActiveWaitlistStatus(WaitlistStatus.WAITING)).toBe(true);
    expect(isActiveWaitlistStatus(WaitlistStatus.OFFERED)).toBe(true);
    expect(isActiveWaitlistStatus(WaitlistStatus.EXPIRED)).toBe(false);
    expect(isActiveWaitlistStatus(WaitlistStatus.CANCELLED)).toBe(false);

    const slotEntries = [
      { id: "w1", queuePosition: 1, status: WaitlistStatus.EXPIRED },
      { id: "w2", queuePosition: 2, status: WaitlistStatus.OFFERED },
      { id: "w3", queuePosition: 3, status: WaitlistStatus.WAITING },
      { id: "w4", queuePosition: 4, status: WaitlistStatus.WAITING },
    ];
    expect(computeActiveQueuePosition(slotEntries[0]!, slotEntries)).toBeNull();
    expect(computeActiveQueuePosition(slotEntries[1]!, slotEntries)).toBe(1);
    expect(computeActiveQueuePosition(slotEntries[2]!, slotEntries)).toBe(2);
    expect(computeActiveQueuePosition(slotEntries[3]!, slotEntries)).toBe(3);

    const now = new Date("2026-12-10T10:10:00.000Z");
    expect(
      isOfferExpired(
        { status: OfferStatus.PENDING, expiresAt: new Date("2026-12-10T10:09:59.000Z") },
        now
      )
    ).toBe(true);
    expect(
      isOfferExpired(
        { status: OfferStatus.PENDING, expiresAt: new Date("2026-12-10T10:15:00.000Z") },
        now
      )
    ).toBe(false);
    expect(
      isOfferExpired(
        { status: OfferStatus.ACCEPTED, expiresAt: new Date("2026-12-10T10:00:00.000Z") },
        now
      )
    ).toBe(false);

    const key = buildWaitlistSlotKey(
      "t1",
      "p1",
      new Date("2026-12-10T17:00:00.000Z"),
      new Date("2026-12-10T18:00:00.000Z")
    );
    expect(key).toBe("t1:p1:2026-12-10T17:00:00.000Z:2026-12-10T18:00:00.000Z");
  });

  it("Faz 8: şablon render, backoff, sessiz saatler, yasal izin ve hatırlatma pencerelerini doğru hesaplamalıdır", () => {
    const tpl = getDefaultNotificationTemplate(
      NotificationType.BOOKING_CONFIRMED,
      NotificationChannel.EMAIL
    );
    expect(tpl).not.toBeNull();
    const rendered = renderNotificationTemplate(tpl!.bodyTemplate, {
      userName: "Ahmet",
      tenantName: "Kadıköy Spor",
      branchName: "Moda",
      pitchName: "Saha 1",
      businessDate: "2026-12-10",
      localStartTime: "20:00",
      localEndTime: "21:00",
      depositPrice: "600,00 TL",
      remainingBalance: "1.400,00 TL",
      receiptNumber: "MKB-123",
    });
    expect(rendered).toContain("Kadıköy Spor");
    expect(rendered).toContain("MKB-123");

    expect(calculateOutboxRetryDelaySeconds(1)).toBe(30);
    expect(calculateOutboxRetryDelaySeconds(2)).toBe(60);
    expect(calculateOutboxRetryDelaySeconds(5)).toBe(480);
    expect(calculateOutboxRetryDelaySeconds(20)).toBe(3600);

    // TSİ 01:30 = UTC 22:30 (23:00-08:00 sessiz saatler içinde)
    const quietCheck = evaluateQuietHours(
      new Date("2026-12-09T22:30:00.000Z"),
      "Europe/Istanbul",
      "23:00",
      "08:00"
    );
    expect(quietCheck.inQuietHours).toBe(true);
    expect(quietCheck.resumeAtUtc?.toISOString()).toBe("2026-12-10T05:00:00.000Z"); // TSİ 08:00

    // WhatsApp ve Pazarlama için açık rıza / İYS kontrolü
    const noConsentWa = evaluateNotificationDeliveryPolicy({
      type: NotificationType.BOOKING_CONFIRMED,
      channel: NotificationChannel.WHATSAPP,
      category: NotificationCategory.TRANSACTIONAL,
      preferences: { ...DEFAULT_USER_NOTIFICATION_PREFERENCES, whatsappTransactional: true },
      consents: [],
      templateApproved: true,
      providerTemplateId: "halisaha_booking_confirmed_v1",
    });
    expect(noConsentWa.allowed).toBe(false);

    const withConsentWa = evaluateNotificationDeliveryPolicy({
      type: NotificationType.BOOKING_CONFIRMED,
      channel: NotificationChannel.WHATSAPP,
      category: NotificationCategory.TRANSACTIONAL,
      preferences: { ...DEFAULT_USER_NOTIFICATION_PREFERENCES, whatsappTransactional: true },
      consents: [
        {
          channel: NotificationChannel.WHATSAPP,
          category: NotificationCategory.TRANSACTIONAL,
          action: ConsentAction.GRANTED,
          recordedAt: new Date("2026-12-09T10:00:00.000Z"),
        },
      ],
      templateApproved: true,
      providerTemplateId: "halisaha_booking_confirmed_v1",
    });
    expect(withConsentWa.allowed).toBe(true);

    // Maç öncesi 24 saat ve 2 saat hatırlatma pencereleri
    const matchStart = new Date("2026-12-10T17:00:00.000Z");
    expect(
      evaluateDueMatchReminders({
        status: BookingStatus.CONFIRMED,
        startTime: matchStart,
        nowUtc: new Date("2026-12-09T17:00:00.000Z"), // tam 24h önce
      })
    ).toEqual(["REMINDER_24H"]);
    expect(
      evaluateDueMatchReminders({
        status: BookingStatus.CONFIRMED,
        startTime: matchStart,
        nowUtc: new Date("2026-12-10T15:10:00.000Z"), // 1h 50m önce
      })
    ).toEqual(["REMINDER_2H"]);
    expect(
      evaluateDueMatchReminders({
        status: BookingStatus.DEPOSIT_PENDING,
        startTime: matchStart,
        nowUtc: new Date("2026-12-10T15:10:00.000Z"),
      })
    ).toEqual([]);

    expect(
      maskSensitiveNotificationBody(NotificationType.AUTH_VERIFICATION, "Kodunuz: 123456")
    ).not.toContain("123456");
  });
});
