import { BookingStatus, DepositType } from "@prisma/client";
import {
  PLATFORM_OPEN_OP_MINUTE,
  PLATFORM_CLOSE_OP_MINUTE,
  doSlotsOverlap,
  getDayOfWeekFromYmd,
  getLocalDateTimeParts,
  isSlotOccupiedByStatus,
  isWithinOperatingHours,
  resolveOperationalPoint,
  shiftYmdByDays,
  type TimeSlot,
} from "./booking-validator";
import { isBookingLeaseExpired } from "./booking-state-machine";

const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const BUSINESS_DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export interface OpeningHoursConfigInput {
  pitchId?: string | null | undefined;
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  slotDurationMinutes: number;
  startIntervalMinutes: number;
  bufferDurationMinutes: number;
  isClosed: boolean;
}

export interface PriceRuleInput {
  id?: string | undefined;
  pitchId: string | null;
  dayOfWeek: number | null;
  startHour: number;
  endHour: number;
  priceInCents: number;
  isNightTariff: boolean;
}

export interface BlackoutWindowInput {
  id: string;
  pitchId: string | null;
  startDateTime: Date;
  endDateTime: Date;
  reason: string;
}

export interface ExistingBookingSlotInput {
  id: string;
  pitchId: string;
  startTime: Date;
  endTime: Date;
  status: BookingStatus;
  holdExpiresAt?: Date | null | undefined;
  depositExpiresAt?: Date | null | undefined;
  userFullName?: string | undefined;
}

export interface TenantDepositConfig {
  depositType: DepositType;
  depositValue: number;
}

export type CalendarSlotStatus = "AVAILABLE" | "OCCUPIED" | "BLACKOUT" | "CLOSED";

export interface GeneratedCalendarSlot {
  pitchId: string;
  businessDate: string;
  dayOfWeek: number;
  startTimeUtc: string;
  endTimeUtc: string;
  localStartTime: string;
  localEndTime: string;
  crossesMidnight: boolean;
  durationMinutes: number;
  bufferDurationMinutes: number;
  status: CalendarSlotStatus;
  statusLabel: string;
  isBookable: boolean;
  priceInCents: number | null;
  depositPriceInCents: number | null;
  isNightTariff: boolean;
  blackoutReason?: string | undefined;
  blackoutId?: string | undefined;
  bookingStatus?: BookingStatus | undefined;
  bookingId?: string | undefined;
  bookedByLabel?: string | undefined;
  waitlistEligible?: boolean | undefined;
  waitlistCount?: number | undefined;
  waitlistMaxCapacity?: number | undefined;
}

export function isValidBusinessDate(ymd: string): boolean {
  if (!BUSINESS_DATE_REGEX.test(ymd)) return false;
  const [yStr, mStr, dStr] = ymd.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

/**
 * "HH:MM" dizesini operasyonel dakika eksenine ([720..1740]) çevirir.
 * 05:00 - 12:00 arası kapalı pencereye düşen saatler null döner.
 */
export function parseTimeToOperationalMinute(
  hhmm: string,
  isCloseBoundary: boolean
): number | null {
  const match = TIME_HHMM_REGEX.exec(hhmm);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);

  if (hour >= 12) {
    return hour * 60 + minute; // 720 .. 1439
  }

  if (hour < 5 || (isCloseBoundary && hour === 5 && minute === 0)) {
    return (hour + 24) * 60 + minute; // 1440 .. 1740
  }

  return null;
}

export function formatOperationalMinuteToLocalTime(opMin: number): string {
  const normalized = ((Math.round(opMin) % 1440) + 1440) % 1440;
  const hour = Math.floor(normalized / 60);
  const minute = normalized % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Operasyonel gün (YYYY-MM-DD) ve operasyonel dakikayı (örn. 720 = 12:00, 1500 = ertesi gün 01:00)
 * hedef saat dilimine göre kesin UTC Date nesnesine dönüştürür.
 */
export function operationalMinuteToUtcDate(
  businessDate: string,
  operationalMinute: number,
  timezone = "Europe/Istanbul"
): Date {
  const dayOffset = operationalMinute >= 1440 ? 1 : 0;
  const calendarDate = dayOffset > 0 ? shiftYmdByDays(businessDate, dayOffset) : businessDate;
  const minuteOfDay = operationalMinute - dayOffset * 1440;
  const targetHour = Math.floor(minuteOfDay / 60);
  const targetMinute = minuteOfDay % 60;

  const [yStr, mStr, dStr] = calendarDate.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);

  // İlk tahmin: hedef saati UTC gibi alıp gerçek saat dilimi farkını hesapla (2 geçişli kesin çözüm)
  let guessMs = Date.UTC(year, month - 1, day, targetHour, targetMinute, 0, 0);

  for (let pass = 0; pass < 2; pass++) {
    const actual = getLocalDateTimeParts(new Date(guessMs), timezone);
    const actualAsUtcMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
      0
    );
    const desiredAsUtcMs = Date.UTC(year, month - 1, day, targetHour, targetMinute, 0, 0);
    const diffMs = desiredAsUtcMs - actualAsUtcMs;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }

  return new Date(guessMs);
}

/**
 * Haftalık çalışma saati kuralını sunucu tarafında doğrular (12:00 - ertesi gün 05:00 zorunlu).
 */
export function validateOpeningHoursRule(
  rule: OpeningHoursConfigInput
): { isValid: boolean; reason?: string } {
  if (!Number.isInteger(rule.dayOfWeek) || rule.dayOfWeek < 0 || rule.dayOfWeek > 6) {
    return { isValid: false, reason: "Gün değeri 0 (Pazar) ile 6 (Cumartesi) arasında olmalıdır." };
  }

  if (
    !Number.isInteger(rule.slotDurationMinutes) ||
    rule.slotDurationMinutes < 30 ||
    rule.slotDurationMinutes > 240
  ) {
    return { isValid: false, reason: "Maç süresi 30 ile 240 dakika arasında bir tamsayı olmalıdır." };
  }

  if (
    !Number.isInteger(rule.startIntervalMinutes) ||
    rule.startIntervalMinutes < 15 ||
    rule.startIntervalMinutes > 240
  ) {
    return {
      isValid: false,
      reason: "Seans başlangıç aralığı 15 ile 240 dakika arasında bir tamsayı olmalıdır.",
    };
  }

  if (
    !Number.isInteger(rule.bufferDurationMinutes) ||
    rule.bufferDurationMinutes < 0 ||
    rule.bufferDurationMinutes > 60
  ) {
    return { isValid: false, reason: "Tampon süre 0 ile 60 dakika arasında olmalıdır." };
  }

  if (rule.isClosed) {
    return { isValid: true };
  }

  const openOp = parseTimeToOperationalMinute(rule.openTime, false);
  const closeOp = parseTimeToOperationalMinute(rule.closeTime, true);

  if (openOp === null || closeOp === null) {
    return {
      isValid: false,
      reason:
        "Çalışma saatleri 12:00 – ertesi gün 05:00 aralığında olmalıdır; 05:00–12:00 arası tesis kapalıdır.",
    };
  }

  if (openOp < PLATFORM_OPEN_OP_MINUTE || closeOp > PLATFORM_CLOSE_OP_MINUTE || openOp >= closeOp) {
    return {
      isValid: false,
      reason: "Açılış saati kapanış saatinden önce olmalı ve 12:00–05:00 sınırlarını aşmamalıdır.",
    };
  }

  if (openOp + rule.slotDurationMinutes > closeOp) {
    return {
      isValid: false,
      reason: "Açılış ve kapanış saatleri arasında en az bir tam maç süresi bulunmalıdır.",
    };
  }

  return { isValid: true };
}

function priceHourToStartOp(hour: number): number | null {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  if (hour >= 12) return hour * 60;
  if (hour < 5) return (hour + 24) * 60;
  return null;
}

function priceHourToEndOp(hour: number): number | null {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  if (hour > 12) return hour * 60;
  if (hour <= 5) return (hour + 24) * 60;
  return null;
}

/**
 * Fiyat kuralını sunucu tarafında doğrular (kuruş tamsayı ve 12:00–05:00 penceresi).
 */
export function validatePriceRuleConfig(
  rule: PriceRuleInput
): { isValid: boolean; reason?: string } {
  if (rule.dayOfWeek !== null && (!Number.isInteger(rule.dayOfWeek) || rule.dayOfWeek < 0 || rule.dayOfWeek > 6)) {
    return { isValid: false, reason: "Fiyat kuralı günü null (tüm günler) veya 0–6 arasında olmalıdır." };
  }

  if (!Number.isInteger(rule.priceInCents) || rule.priceInCents <= 0) {
    return { isValid: false, reason: "Fiyat kuruş cinsinden pozitif bir tamsayı olmalıdır." };
  }

  const startOp = priceHourToStartOp(rule.startHour);
  const endOp = priceHourToEndOp(rule.endHour);

  if (startOp === null || endOp === null || startOp >= endOp) {
    return {
      isValid: false,
      reason:
        "Fiyat kuralı saat aralığı 12:00–05:00 çalışma penceresi içinde ve başlangıç < bitiş olacak şekilde tanımlanmalıdır.",
    };
  }

  return { isValid: true };
}

export function calculateDepositFromConfig(
  totalPriceInCents: number,
  depositConfig: TenantDepositConfig
): number {
  if (totalPriceInCents <= 0) return 0;

  if (depositConfig.depositType === DepositType.FIXED) {
    return Math.max(0, Math.min(totalPriceInCents, Math.round(depositConfig.depositValue)));
  }

  const pct = Math.max(0, Math.min(100, depositConfig.depositValue));
  return Math.round((totalPriceInCents * pct) / 100);
}

/**
 * KABUL KRİTERİ 3: Fiyatı sunucu tarafında (gün / saat / saha önceliğine göre) kuruş cinsinden yeniden hesaplar.
 * İstemciden gelen hiçbir fiyat bilgisi hesaplamaya dahil edilmez.
 */
export function calculateServerSideSlotPrice(params: {
  pitchId: string;
  startTimeUtc: Date;
  endTimeUtc: Date;
  priceRules: PriceRuleInput[];
  depositConfig: TenantDepositConfig;
  timezone?: string | undefined;
}):
  | {
      ok: true;
      totalPriceInCents: number;
      depositPriceInCents: number;
      isNightTariff: boolean;
    }
  | {
      ok: false;
      reason: string;
    } {
  const timezone = params.timezone ?? "Europe/Istanbul";
  const operatingCheck = isWithinOperatingHours(params.startTimeUtc, params.endTimeUtc, timezone);
  if (!operatingCheck.isValid) {
    return { ok: false, reason: operatingCheck.reason ?? "Seans kapalı saat aralığındadır." };
  }

  const startPoint = resolveOperationalPoint(params.startTimeUtc, timezone, false);
  const endPoint = resolveOperationalPoint(params.endTimeUtc, timezone, true);
  const dayOfWeek = startPoint.dayOfWeek;

  const startMin = Math.round(startPoint.operationalMinute);
  const endMin = Math.round(endPoint.operationalMinute);
  if (endMin <= startMin) {
    return { ok: false, reason: "Geçersiz seans süresi." };
  }

  const normalizedRules = params.priceRules
    .map((rule) => {
      const ruleStartOp = priceHourToStartOp(rule.startHour);
      const ruleEndOp = priceHourToEndOp(rule.endHour);
      if (ruleStartOp === null || ruleEndOp === null || ruleStartOp >= ruleEndOp) return null;
      if (rule.pitchId !== null && rule.pitchId !== params.pitchId) return null;
      if (rule.dayOfWeek !== null && rule.dayOfWeek !== dayOfWeek) return null;

      const specificity =
        (rule.pitchId === params.pitchId ? 2 : 0) + (rule.dayOfWeek === dayOfWeek ? 1 : 0);

      return {
        ...rule,
        ruleStartOp,
        ruleEndOp,
        specificity,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (normalizedRules.length === 0) {
    return { ok: false, reason: "Bu saha ve gün için tanımlı fiyat kuralı bulunamadı." };
  }

  // Dakika bazında en spesifik fiyat kuralını uygula (kesirli saatleri ve tarife geçişlerini kuruş hassasiyetinde çözer)
  let accumulatedCentsNumerator = 0; // priceInCents * 1 dk (sonunda 60'a bölünüp yuvarlanır)
  let anyNightTariff = false;

  for (let m = startMin; m < endMin; m++) {
    let bestRule: (typeof normalizedRules)[number] | null = null;
    for (const candidate of normalizedRules) {
      if (m >= candidate.ruleStartOp && m < candidate.ruleEndOp) {
        if (!bestRule || candidate.specificity > bestRule.specificity) {
          bestRule = candidate;
        }
      }
    }

    if (!bestRule) {
      return {
        ok: false,
        reason: `${formatOperationalMinuteToLocalTime(m)} saati için tanımlı fiyat tarifesi bulunmuyor.`,
      };
    }

    accumulatedCentsNumerator += bestRule.priceInCents;
    if (bestRule.isNightTariff) {
      anyNightTariff = true;
    }
  }

  const totalPriceInCents = Math.round(accumulatedCentsNumerator / 60);
  const depositPriceInCents = calculateDepositFromConfig(totalPriceInCents, params.depositConfig);

  return {
    ok: true,
    totalPriceInCents,
    depositPriceInCents,
    isNightTariff: anyNightTariff,
  };
}

/**
 * Verilen saha ve gün için geçerli çalışma kuralını çözümler:
 * Saha bazlı kural varsa önceliklidir; yoksa işletme genel kuralı; o da yoksa varsayılan 12:00-05:00 uygulanır.
 */
export function resolveEffectiveOpeningHours(params: {
  pitchId: string;
  dayOfWeek: number;
  openingHours: OpeningHoursConfigInput[];
  defaults?: {
    slotDurationMinutes?: number | undefined;
    startIntervalMinutes?: number | undefined;
    bufferDurationMinutes?: number | undefined;
  } | undefined;
}): OpeningHoursConfigInput {
  const pitchRule = params.openingHours.find(
    (r) => r.pitchId === params.pitchId && r.dayOfWeek === params.dayOfWeek
  );
  if (pitchRule) return pitchRule;

  const tenantRule = params.openingHours.find(
    (r) => (r.pitchId === null || r.pitchId === undefined) && r.dayOfWeek === params.dayOfWeek
  );
  if (tenantRule) return tenantRule;

  return {
    pitchId: null,
    dayOfWeek: params.dayOfWeek,
    openTime: "12:00",
    closeTime: "05:00",
    slotDurationMinutes: params.defaults?.slotDurationMinutes ?? 60,
    startIntervalMinutes: params.defaults?.startIntervalMinutes ?? 60,
    bufferDurationMinutes: params.defaults?.bufferDurationMinutes ?? 0,
    isClosed: false,
  };
}

export function findOverlappingBlackout(
  slot: TimeSlot,
  pitchId: string,
  blackouts: BlackoutWindowInput[]
): BlackoutWindowInput | null {
  for (const b of blackouts) {
    if (b.pitchId !== null && b.pitchId !== pitchId) continue;
    if (doSlotsOverlap(slot, { startTime: b.startDateTime, endTime: b.endDateTime })) {
      return b;
    }
  }
  return null;
}

export function findOverlappingActiveBooking(
  slot: TimeSlot,
  pitchId: string,
  bookings: ExistingBookingSlotInput[],
  bufferDurationMinutes: number,
  nowUtc?: Date | undefined
): ExistingBookingSlotInput | null {
  const bufferMs = Math.max(0, bufferDurationMinutes) * 60 * 1000;
  const candidateWithBuffer: TimeSlot = {
    startTime: slot.startTime,
    endTime: new Date(slot.endTime.getTime() + bufferMs),
  };

  for (const existing of bookings) {
    if (existing.pitchId !== pitchId) continue;
    if (!isSlotOccupiedByStatus(existing.status)) continue;
    if (nowUtc && isBookingLeaseExpired(existing, nowUtc)) continue;
    const existingWithBuffer: TimeSlot = {
      startTime: existing.startTime,
      endTime: new Date(existing.endTime.getTime() + bufferMs),
    };
    if (doSlotsOverlap(candidateWithBuffer, existingWithBuffer)) {
      return existing;
    }
  }
  return null;
}

/**
 * Bir saha ve operasyonel iş günü (YYYY-MM-DD) için tüm takvim slotlarını (açık/kapalı/bloklu/dolu/müsait + fiyat) üretir.
 */
export function generatePitchOperationalDaySlots(params: {
  pitchId: string;
  businessDate: string;
  timezone?: string | undefined;
  openingHours: OpeningHoursConfigInput[];
  blackouts: BlackoutWindowInput[];
  bookings: ExistingBookingSlotInput[];
  priceRules: PriceRuleInput[];
  depositConfig: TenantDepositConfig;
  defaults?: {
    slotDurationMinutes?: number | undefined;
    startIntervalMinutes?: number | undefined;
    bufferDurationMinutes?: number | undefined;
  } | undefined;
  includeAdminDetails?: boolean | undefined;
  nowUtc?: Date | undefined;
}): {
  businessDate: string;
  dayOfWeek: number;
  isDayClosed: boolean;
  openTime: string;
  closeTime: string;
  slotDurationMinutes: number;
  startIntervalMinutes: number;
  bufferDurationMinutes: number;
  slots: GeneratedCalendarSlot[];
} {
  const timezone = params.timezone ?? "Europe/Istanbul";
  const dayOfWeek = getDayOfWeekFromYmd(params.businessDate);
  const effectiveHours = resolveEffectiveOpeningHours({
    pitchId: params.pitchId,
    dayOfWeek,
    openingHours: params.openingHours,
    defaults: params.defaults,
  });

  const openOp =
    parseTimeToOperationalMinute(effectiveHours.openTime, false) ?? PLATFORM_OPEN_OP_MINUTE;
  const closeOp =
    parseTimeToOperationalMinute(effectiveHours.closeTime, true) ?? PLATFORM_CLOSE_OP_MINUTE;
  const duration = effectiveHours.slotDurationMinutes;
  const step = effectiveHours.startIntervalMinutes;
  const buffer = effectiveHours.bufferDurationMinutes;

  const slots: GeneratedCalendarSlot[] = [];

  // Görsel netlik için 12:00 - 05:00 penceresini step adımıyla tarar;
  // çalışma saati dışındaki dilimler CLOSED olarak işaretlenir.
  const gridStart = effectiveHours.isClosed ? PLATFORM_OPEN_OP_MINUTE : Math.min(PLATFORM_OPEN_OP_MINUTE, openOp);
  const gridEnd = effectiveHours.isClosed ? PLATFORM_CLOSE_OP_MINUTE : Math.max(PLATFORM_CLOSE_OP_MINUTE, closeOp);

  // Eğer openTime örn. 12:30 ise başlangıç hizalamasını openOp üzerinden kur, aksi halde 12:00'den başlat
  const anchorStart =
    !effectiveHours.isClosed && (openOp - PLATFORM_OPEN_OP_MINUTE) % step !== 0
      ? openOp
      : gridStart;

  for (let startOp = anchorStart; startOp + duration <= gridEnd; startOp += step) {
    const endOp = startOp + duration;
    const startUtc = operationalMinuteToUtcDate(params.businessDate, startOp, timezone);
    const endUtc = operationalMinuteToUtcDate(params.businessDate, endOp, timezone);
    const localStartTime = formatOperationalMinuteToLocalTime(startOp);
    const localEndTime = formatOperationalMinuteToLocalTime(endOp);
    const crossesMidnight = startOp < 1440 && endOp > 1440;

    const isOutsideConfiguredHours =
      effectiveHours.isClosed || startOp < openOp || endOp > closeOp;

    const pricing = calculateServerSideSlotPrice({
      pitchId: params.pitchId,
      startTimeUtc: startUtc,
      endTimeUtc: endUtc,
      priceRules: params.priceRules,
      depositConfig: params.depositConfig,
      timezone,
    });

    if (isOutsideConfiguredHours) {
      slots.push({
        pitchId: params.pitchId,
        businessDate: params.businessDate,
        dayOfWeek,
        startTimeUtc: startUtc.toISOString(),
        endTimeUtc: endUtc.toISOString(),
        localStartTime,
        localEndTime,
        crossesMidnight,
        durationMinutes: duration,
        bufferDurationMinutes: buffer,
        status: "CLOSED",
        statusLabel: effectiveHours.isClosed ? "Kapalı Gün" : "Kapalı Saat",
        isBookable: false,
        priceInCents: pricing.ok ? pricing.totalPriceInCents : null,
        depositPriceInCents: pricing.ok ? pricing.depositPriceInCents : null,
        isNightTariff: pricing.ok ? pricing.isNightTariff : startOp >= 18 * 60,
      });
      continue;
    }

    const blackout = findOverlappingBlackout(
      { startTime: startUtc, endTime: endUtc },
      params.pitchId,
      params.blackouts
    );

    if (blackout) {
      slots.push({
        pitchId: params.pitchId,
        businessDate: params.businessDate,
        dayOfWeek,
        startTimeUtc: startUtc.toISOString(),
        endTimeUtc: endUtc.toISOString(),
        localStartTime,
        localEndTime,
        crossesMidnight,
        durationMinutes: duration,
        bufferDurationMinutes: buffer,
        status: "BLACKOUT",
        statusLabel: `Kapalı (${blackout.reason})`,
        isBookable: false,
        priceInCents: pricing.ok ? pricing.totalPriceInCents : null,
        depositPriceInCents: pricing.ok ? pricing.depositPriceInCents : null,
        isNightTariff: pricing.ok ? pricing.isNightTariff : startOp >= 18 * 60,
        blackoutReason: blackout.reason,
        ...(params.includeAdminDetails ? { blackoutId: blackout.id } : {}),
      });
      continue;
    }

    const activeBooking = findOverlappingActiveBooking(
      { startTime: startUtc, endTime: endUtc },
      params.pitchId,
      params.bookings,
      buffer,
      params.nowUtc
    );

    if (activeBooking) {
      const bookingLabel =
        activeBooking.status === BookingStatus.DEPOSIT_PENDING
          ? "Dolu (Kapora Bekleniyor)"
          : activeBooking.status === BookingStatus.HOLD
            ? "Dolu (Geçici Kilit)"
            : "Dolu";

      slots.push({
        pitchId: params.pitchId,
        businessDate: params.businessDate,
        dayOfWeek,
        startTimeUtc: startUtc.toISOString(),
        endTimeUtc: endUtc.toISOString(),
        localStartTime,
        localEndTime,
        crossesMidnight,
        durationMinutes: duration,
        bufferDurationMinutes: buffer,
        status: "OCCUPIED",
        statusLabel: bookingLabel,
        isBookable: false,
        priceInCents: pricing.ok ? pricing.totalPriceInCents : null,
        depositPriceInCents: pricing.ok ? pricing.depositPriceInCents : null,
        isNightTariff: pricing.ok ? pricing.isNightTariff : startOp >= 18 * 60,
        bookingStatus: activeBooking.status,
        ...(params.includeAdminDetails
          ? {
              bookingId: activeBooking.id,
              bookedByLabel: activeBooking.userFullName,
            }
          : {}),
      });
      continue;
    }

    if (params.nowUtc && startUtc.getTime() <= params.nowUtc.getTime()) {
      slots.push({
        pitchId: params.pitchId,
        businessDate: params.businessDate,
        dayOfWeek,
        startTimeUtc: startUtc.toISOString(),
        endTimeUtc: endUtc.toISOString(),
        localStartTime,
        localEndTime,
        crossesMidnight,
        durationMinutes: duration,
        bufferDurationMinutes: buffer,
        status: "CLOSED",
        statusLabel: "Geçmiş Saat",
        isBookable: false,
        priceInCents: pricing.ok ? pricing.totalPriceInCents : null,
        depositPriceInCents: pricing.ok ? pricing.depositPriceInCents : null,
        isNightTariff: pricing.ok ? pricing.isNightTariff : startOp >= 18 * 60,
      });
      continue;
    }

    if (!pricing.ok) {
      slots.push({
        pitchId: params.pitchId,
        businessDate: params.businessDate,
        dayOfWeek,
        startTimeUtc: startUtc.toISOString(),
        endTimeUtc: endUtc.toISOString(),
        localStartTime,
        localEndTime,
        crossesMidnight,
        durationMinutes: duration,
        bufferDurationMinutes: buffer,
        status: "CLOSED",
        statusLabel: "Fiyat Tanımsız (Kapalı)",
        isBookable: false,
        priceInCents: null,
        depositPriceInCents: null,
        isNightTariff: startOp >= 18 * 60,
      });
      continue;
    }

    slots.push({
      pitchId: params.pitchId,
      businessDate: params.businessDate,
      dayOfWeek,
      startTimeUtc: startUtc.toISOString(),
      endTimeUtc: endUtc.toISOString(),
      localStartTime,
      localEndTime,
      crossesMidnight,
      durationMinutes: duration,
      bufferDurationMinutes: buffer,
      status: "AVAILABLE",
      statusLabel: "Müsait",
      isBookable: true,
      priceInCents: pricing.totalPriceInCents,
      depositPriceInCents: pricing.depositPriceInCents,
      isNightTariff: pricing.isNightTariff,
    });
  }

  return {
    businessDate: params.businessDate,
    dayOfWeek,
    isDayClosed: effectiveHours.isClosed,
    openTime: effectiveHours.openTime,
    closeTime: effectiveHours.closeTime,
    slotDurationMinutes: duration,
    startIntervalMinutes: step,
    bufferDurationMinutes: buffer,
    slots,
  };
}

/**
 * KABUL KRİTERLERİ 1, 2, 3 DOĞRULAYICISI:
 * Bir rezervasyon isteğinin:
 * 1) 12:00-05:00 genel kuralına ve saha/işletme haftalık çalışma saatlerine uygunluğunu,
 * 2) Özel kapalı zamanlara (Blackout) denk gelmediğini,
 * 3) Aktif başka bir rezervasyon (+ tampon süre) ile çakışmadığını doğrular ve
 * 4) Fiyatı sunucu tarafında kuruş cinsinden yeniden hesaplar.
 */
export function validateSlotAgainstSchedule(params: {
  pitchId: string;
  pitchIsActive: boolean;
  branchIsActive?: boolean | undefined;
  tenantIsActive?: boolean | undefined;
  startTimeUtc: Date;
  endTimeUtc: Date;
  timezone?: string | undefined;
  openingHours: OpeningHoursConfigInput[];
  blackouts: BlackoutWindowInput[];
  bookings: ExistingBookingSlotInput[];
  priceRules: PriceRuleInput[];
  depositConfig: TenantDepositConfig;
  defaults?: {
    slotDurationMinutes?: number | undefined;
    startIntervalMinutes?: number | undefined;
    bufferDurationMinutes?: number | undefined;
  } | undefined;
  nowUtc?: Date | undefined;
}):
  | {
      ok: true;
      businessDate: string;
      totalPriceInCents: number;
      depositPriceInCents: number;
      isNightTariff: boolean;
      bufferDurationMinutes: number;
    }
  | {
      ok: false;
      code:
        | "PITCH_INACTIVE"
        | "OUTSIDE_OPERATING_HOURS"
        | "BLACKOUT_CONFLICT"
        | "BOOKING_CONFLICT"
        | "INVALID_SLOT_ALIGNMENT"
        | "PRICING_UNAVAILABLE"
        | "PAST_SLOT";
      reason: string;
    } {
  if (
    params.tenantIsActive === false ||
    params.branchIsActive === false ||
    !params.pitchIsActive
  ) {
    return {
      ok: false,
      code: "PITCH_INACTIVE",
      reason: "Seçilen saha veya şube şu anda rezervasyona kapalıdır.",
    };
  }

  const timezone = params.timezone ?? "Europe/Istanbul";
  const platformWindow = isWithinOperatingHours(params.startTimeUtc, params.endTimeUtc, timezone);
  if (!platformWindow.isValid) {
    return {
      ok: false,
      code: "OUTSIDE_OPERATING_HOURS",
      reason:
        platformWindow.reason ??
        "Tesis 05:00 ile 12:00 saatleri arasında kapalıdır.",
    };
  }

  const startPoint = resolveOperationalPoint(params.startTimeUtc, timezone, false);
  const endPoint = resolveOperationalPoint(params.endTimeUtc, timezone, true);
  const effectiveHours = resolveEffectiveOpeningHours({
    pitchId: params.pitchId,
    dayOfWeek: startPoint.dayOfWeek,
    openingHours: params.openingHours,
    defaults: params.defaults,
  });

  if (effectiveHours.isClosed) {
    return {
      ok: false,
      code: "OUTSIDE_OPERATING_HOURS",
      reason: "Seçilen günde saha/işletme hizmete kapalıdır.",
    };
  }

  const openOp =
    parseTimeToOperationalMinute(effectiveHours.openTime, false) ?? PLATFORM_OPEN_OP_MINUTE;
  const closeOp =
    parseTimeToOperationalMinute(effectiveHours.closeTime, true) ?? PLATFORM_CLOSE_OP_MINUTE;

  if (startPoint.operationalMinute < openOp || endPoint.operationalMinute > closeOp) {
    return {
      ok: false,
      code: "OUTSIDE_OPERATING_HOURS",
      reason: `Seçilen saat aralığı sahanın çalışma saatleri (${effectiveHours.openTime} – ${effectiveHours.closeTime}) dışındadır.`,
    };
  }

  const requestedDuration = Math.round(endPoint.operationalMinute - startPoint.operationalMinute);
  if (requestedDuration !== effectiveHours.slotDurationMinutes) {
    return {
      ok: false,
      code: "INVALID_SLOT_ALIGNMENT",
      reason: `Seans süresi ${effectiveHours.slotDurationMinutes} dakika olmalıdır.`,
    };
  }

  const offsetFromOpen = Math.round(startPoint.operationalMinute - openOp);
  if (offsetFromOpen % effectiveHours.startIntervalMinutes !== 0) {
    return {
      ok: false,
      code: "INVALID_SLOT_ALIGNMENT",
      reason: `Seans başlangıcı ${effectiveHours.openTime} itibarıyla ${effectiveHours.startIntervalMinutes} dakikalık adımlara uygun olmalıdır.`,
    };
  }

  const overlappingBlackout = findOverlappingBlackout(
    { startTime: params.startTimeUtc, endTime: params.endTimeUtc },
    params.pitchId,
    params.blackouts
  );
  if (overlappingBlackout) {
    return {
      ok: false,
      code: "BLACKOUT_CONFLICT",
      reason: `Seçilen zaman aralığında saha kapalıdır: ${overlappingBlackout.reason}`,
    };
  }

  const overlappingBooking = findOverlappingActiveBooking(
    { startTime: params.startTimeUtc, endTime: params.endTimeUtc },
    params.pitchId,
    params.bookings,
    effectiveHours.bufferDurationMinutes,
    params.nowUtc
  );
  if (overlappingBooking) {
    return {
      ok: false,
      code: "BOOKING_CONFLICT",
      reason: "Seçilen saat aralığı (veya mola/temizlik tampon süresi) başka bir aktif rezervasyonla çakışmaktadır.",
    };
  }

  if (params.nowUtc && params.startTimeUtc.getTime() <= params.nowUtc.getTime()) {
    return {
      ok: false,
      code: "PAST_SLOT",
      reason: "Geçmiş veya başlamış bir saat dilimi için rezervasyon oluşturulamaz.",
    };
  }

  const pricing = calculateServerSideSlotPrice({
    pitchId: params.pitchId,
    startTimeUtc: params.startTimeUtc,
    endTimeUtc: params.endTimeUtc,
    priceRules: params.priceRules,
    depositConfig: params.depositConfig,
    timezone,
  });

  if (!pricing.ok) {
    return {
      ok: false,
      code: "PRICING_UNAVAILABLE",
      reason: pricing.reason,
    };
  }

  return {
    ok: true,
    businessDate: startPoint.businessDate,
    totalPriceInCents: pricing.totalPriceInCents,
    depositPriceInCents: pricing.depositPriceInCents,
    isNightTariff: pricing.isNightTariff,
    bufferDurationMinutes: effectiveHours.bufferDurationMinutes,
  };
}

