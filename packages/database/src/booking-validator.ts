import { BookingStatus } from "@prisma/client";

/**
 * Slotu aktif olarak işgal eden ve çakışma kontrolüne dahil edilmesi gereken durumlar.
 * Proje Kuralları: HOLD, DEPOSIT_PENDING ve CONFIRMED durumları çakışma kontrolüne dahildir.
 */
export const ACTIVE_OCCUPYING_STATUSES: readonly BookingStatus[] = [
  BookingStatus.HOLD,
  BookingStatus.DEPOSIT_PENDING,
  BookingStatus.CONFIRMED,
] as const;

/**
 * Platform çalışma penceresi sabitleri (Operasyonel gün ekseni: 12:00 = 720. dk, ertesi gün 05:00 = 1740. dk).
 */
export const PLATFORM_OPEN_OP_MINUTE = 12 * 60; // 720 (12:00)
export const PLATFORM_CLOSE_OP_MINUTE = (24 + 5) * 60; // 1740 (ertesi gün 05:00)

/**
 * Verilen rezervasyon durumunun slotu meşgul edip etmediğini kontrol eder.
 */
export function isSlotOccupiedByStatus(status: BookingStatus): boolean {
  return ACTIVE_OCCUPYING_STATUSES.includes(status);
}

export interface TimeSlot {
  startTime: Date;
  endTime: Date;
}

/**
 * İki zaman aralığının çakışıp çakışmadığını doğrular.
 * Kural: [startA, endA) ve [startB, endB) yarı-açık aralıklardır.
 * Çakışma koşulu: startA < endB && endA > startB
 */
export function doSlotsOverlap(slotA: TimeSlot, slotB: TimeSlot): boolean {
  return slotA.startTime < slotB.endTime && slotA.endTime > slotB.startTime;
}

/**
 * Verilen rezervasyonun mevcut aktif rezervasyonlarla (ve varsa tampon süreleriyle) çakışıp çakışmadığını denetler.
 */
export function hasConflictingBooking(
  candidate: TimeSlot,
  existingBookings: Array<TimeSlot & { status: BookingStatus; pitchId: string }>,
  targetPitchId: string,
  bufferDurationMinutes = 0
): boolean {
  const bufferMs = Math.max(0, bufferDurationMinutes) * 60 * 1000;
  const candidateWithBuffer: TimeSlot = {
    startTime: candidate.startTime,
    endTime: new Date(candidate.endTime.getTime() + bufferMs),
  };

  return existingBookings.some((existing) => {
    if (existing.pitchId !== targetPitchId) return false;
    if (!isSlotOccupiedByStatus(existing.status)) return false;
    const existingWithBuffer: TimeSlot = {
      startTime: existing.startTime,
      endTime: new Date(existing.endTime.getTime() + bufferMs),
    };
    return doSlotsOverlap(candidateWithBuffer, existingWithBuffer);
  });
}

export interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/**
 * Verilen UTC tarihini hedef saat dilimindeki (varsayılan Europe/Istanbul) yerel bileşenlerine ayırır.
 * hourCycle: "h23" kullanılarak gece yarısının "24" yerine daima "00" dönmesi garanti edilir.
 */
export function getLocalDateTimeParts(
  dateUtc: Date,
  timezone = "Europe/Istanbul"
): LocalDateTimeParts {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(dateUtc);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value ?? "0";

  const rawHour = parseInt(getPart("hour"), 10);
  return {
    year: parseInt(getPart("year"), 10),
    month: parseInt(getPart("month"), 10),
    day: parseInt(getPart("day"), 10),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: parseInt(getPart("minute"), 10),
    second: parseInt(getPart("second"), 10),
  };
}

export function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function shiftYmdByDays(ymd: string, deltaDays: number): string {
  const [yStr, mStr, dStr] = ymd.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return formatYmd(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate()
  );
}

export function getDayOfWeekFromYmd(ymd: string): number {
  const [yStr, mStr, dStr] = ymd.split("-");
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));
  return dt.getUTCDay(); // 0=Pazar ... 6=Cumartesi
}

/**
 * Türkiye saati (UTC+3) ve gece yarısını aşan seanslar için operasyonel iş gününü (businessDate) hesaplar.
 *
 * Kural:
 * - Günlük çalışma aralığı: 12:00 - ertesi gün 05:00.
 * - 00:00 - 05:00 arasındaki seanslar takvim günü olarak bir sonraki güne aittir,
 *   ancak iş mantığında aynı futbol gecesi olarak ele alınır ve bir önceki günün tarihi döner (YYYY-MM-DD).
 */
export function calculateBusinessDate(dateUtc: Date, timezone = "Europe/Istanbul"): string {
  const { year, month, day, hour } = getLocalDateTimeParts(dateUtc, timezone);
  const baseYmd = formatYmd(year, month, day);
  if (hour < 5) {
    return shiftYmdByDays(baseYmd, -1);
  }
  return baseYmd;
}

/**
 * Bir UTC anını operasyonel iş günü (businessDate) ve operasyonel dakika [720..1740] cinsinden çözümler.
 * isEndBoundary=true ise tam 05:00 anı bir önceki iş gününün kapanış sınırı (1740) olarak kabul edilir.
 */
export function resolveOperationalPoint(
  dateUtc: Date,
  timezone = "Europe/Istanbul",
  isEndBoundary = false
): {
  isValid: boolean;
  businessDate: string;
  dayOfWeek: number;
  operationalMinute: number;
  localTime: string;
} {
  const { year, month, day, hour, minute, second } = getLocalDateTimeParts(dateUtc, timezone);
  const localTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  const calendarYmd = formatYmd(year, month, day);

  if (second !== 0 || dateUtc.getUTCMilliseconds() !== 0) {
    return {
      isValid: false,
      businessDate: calendarYmd,
      dayOfWeek: getDayOfWeekFromYmd(calendarYmd),
      operationalMinute: hour * 60 + minute + second / 60,
      localTime,
    };
  }

  // Öğleden sonra / akşam [12:00, 23:59]
  if (hour >= 12) {
    const opMin = hour * 60 + minute + second / 60;
    return {
      isValid: true,
      businessDate: calendarYmd,
      dayOfWeek: getDayOfWeekFromYmd(calendarYmd),
      operationalMinute: opMin,
      localTime,
    };
  }

  // Gece yarısı sonrası [00:00, 05:00]
  if (hour < 5 || (isEndBoundary && hour === 5 && minute === 0 && second === 0)) {
    const prevBusinessDate = shiftYmdByDays(calendarYmd, -1);
    const opMin = (hour + 24) * 60 + minute + second / 60;
    return {
      isValid: true,
      businessDate: prevBusinessDate,
      dayOfWeek: getDayOfWeekFromYmd(prevBusinessDate),
      operationalMinute: opMin,
      localTime,
    };
  }

  // [05:00, 12:00) kapalı pencere
  return {
    isValid: false,
    businessDate: calendarYmd,
    dayOfWeek: getDayOfWeekFromYmd(calendarYmd),
    operationalMinute: hour * 60 + minute,
    localTime,
  };
}

/**
 * 12:00 - ertesi gün 05:00 kuralını sunucu tarafında doğrular.
 * 05:00 ile 12:00 arasındaki veya kapalı pencereyi aşan seanslar kesinlikle geçersizdir.
 */
export function isWithinOperatingHours(
  startTimeUtc: Date,
  endTimeUtc: Date,
  timezone = "Europe/Istanbul"
): { isValid: boolean; reason?: string } {
  if (
    Number.isNaN(startTimeUtc.getTime()) ||
    Number.isNaN(endTimeUtc.getTime()) ||
    startTimeUtc >= endTimeUtc
  ) {
    return { isValid: false, reason: "Başlangıç zamanı bitiş zamanından önce olmalıdır." };
  }

  // Maksimum tek operasyonel pencere süresi: 17 saat (12:00 -> 05:00)
  const durationMinutes = (endTimeUtc.getTime() - startTimeUtc.getTime()) / (60 * 1000);
  if (durationMinutes > PLATFORM_CLOSE_OP_MINUTE - PLATFORM_OPEN_OP_MINUTE) {
    return {
      isValid: false,
      reason:
        "Tesis 05:00 ile 12:00 saatleri arasında kapalıdır. Bir seans kapalı saat aralığını aşamaz.",
    };
  }

  const startPoint = resolveOperationalPoint(startTimeUtc, timezone, false);
  const endPoint = resolveOperationalPoint(endTimeUtc, timezone, true);

  if (
    !startPoint.isValid ||
    !endPoint.isValid ||
    startPoint.businessDate !== endPoint.businessDate ||
    startPoint.operationalMinute < PLATFORM_OPEN_OP_MINUTE ||
    endPoint.operationalMinute > PLATFORM_CLOSE_OP_MINUTE ||
    startPoint.operationalMinute >= endPoint.operationalMinute
  ) {
    return {
      isValid: false,
      reason:
        "Tesis 05:00 ile 12:00 saatleri arasında kapalıdır. Rezervasyonlar 12:00 - 05:00 aralığında olmalıdır.",
    };
  }

  return { isValid: true };
}
