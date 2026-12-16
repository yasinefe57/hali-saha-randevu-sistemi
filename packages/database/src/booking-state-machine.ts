import { BookingStatus } from "@prisma/client";
import { formatYmd, getLocalDateTimeParts, shiftYmdByDays } from "./booking-validator";

/**
 * Faz 0 ve Faz 5 Rezervasyon Durum Makinesi (State Machine).
 *
 * Durumlar:
 * - HOLD: Geçici slot kilidi (varsayılan 5 dk)
 * - DEPOSIT_PENDING: Revize / Kapora ödemesi bekleniyor (varsayılan 15 dk)
 * - CONFIRMED: Kapora doğrulandı, kesinleşmiş rezervasyon
 * - CANCELLED: İptal edildi (son durum)
 * - EXPIRED: Süre aşımına uğradı veya kilit bırakıldı (son durum)
 * - COMPLETED: Maç tamamlandı (son durum)
 * - NO_SHOW: Sahaya gelinmedi (son durum)
 */
export const ALLOWED_BOOKING_TRANSITIONS: Readonly<
  Record<BookingStatus, readonly BookingStatus[]>
> = {
  [BookingStatus.HOLD]: [
    BookingStatus.DEPOSIT_PENDING,
    BookingStatus.EXPIRED,
    BookingStatus.CANCELLED,
  ],
  [BookingStatus.DEPOSIT_PENDING]: [
    BookingStatus.CONFIRMED,
    BookingStatus.EXPIRED,
    BookingStatus.CANCELLED,
  ],
  [BookingStatus.CONFIRMED]: [
    BookingStatus.CANCELLED,
    BookingStatus.COMPLETED,
    BookingStatus.NO_SHOW,
  ],
  [BookingStatus.CANCELLED]: [],
  [BookingStatus.EXPIRED]: [],
  [BookingStatus.COMPLETED]: [],
  [BookingStatus.NO_SHOW]: [],
};

export const TERMINAL_BOOKING_STATUSES: readonly BookingStatus[] = [
  BookingStatus.CANCELLED,
  BookingStatus.EXPIRED,
  BookingStatus.COMPLETED,
  BookingStatus.NO_SHOW,
] as const;

export const CUSTOMER_CANCELLABLE_STATUSES: readonly BookingStatus[] = [
  BookingStatus.HOLD,
  BookingStatus.DEPOSIT_PENDING,
  BookingStatus.CONFIRMED,
] as const;

export const BOOKING_STATUS_LABELS: Readonly<Record<BookingStatus, string>> = {
  [BookingStatus.HOLD]: "Geçici Kilit (Hold)",
  [BookingStatus.DEPOSIT_PENDING]: "Revize (Kapora Bekleniyor)",
  [BookingStatus.CONFIRMED]: "Kesinleşti",
  [BookingStatus.CANCELLED]: "İptal Edildi",
  [BookingStatus.EXPIRED]: "Süresi Doldu",
  [BookingStatus.COMPLETED]: "Tamamlandı",
  [BookingStatus.NO_SHOW]: "Gelinmedi (No-Show)",
};

export function isTerminalBookingStatus(status: BookingStatus): boolean {
  return TERMINAL_BOOKING_STATUSES.includes(status);
}

export function canTransitionBookingStatus(
  fromStatus: BookingStatus,
  toStatus: BookingStatus
): boolean {
  return ALLOWED_BOOKING_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}

/**
 * Bir rezervasyonun geçici kilit (HOLD) veya kapora ödeme (DEPOSIT_PENDING) süresinin
 * verilen an itibarıyla dolup dolmadığını kontrol eder.
 */
export function isBookingLeaseExpired(
  booking: {
    status: BookingStatus;
    holdExpiresAt?: Date | null | undefined;
    depositExpiresAt?: Date | null | undefined;
  },
  nowUtc: Date
): boolean {
  const nowMs = nowUtc.getTime();
  if (
    booking.status === BookingStatus.HOLD &&
    booking.holdExpiresAt !== null &&
    booking.holdExpiresAt !== undefined &&
    booking.holdExpiresAt.getTime() <= nowMs
  ) {
    return true;
  }

  if (
    booking.status === BookingStatus.DEPOSIT_PENDING &&
    booking.depositExpiresAt !== null &&
    booking.depositExpiresAt !== undefined &&
    booking.depositExpiresAt.getTime() <= nowMs
  ) {
    return true;
  }

  return false;
}

export type CancellationWindowCheckResult =
  | {
    ok: true;
    deadlineYmd: string;
    hoursUntilMatch: number;
    is24hPlusBeforeMatch: boolean;
  }
  | {
    ok: false;
    code: "MATCH_DAY_CANCELLATION_FORBIDDEN" | "MATCH_ALREADY_STARTED";
    deadlineYmd: string;
    reason: string;
  };

/**
 * Müşteri iptal zamanı kuralını sunucu tarafında doğrular (Faz 5 Kabul Kriteri 2):
 * - Müşteri en geç maç gününden (businessDate) önceki takvim günü sonuna (23:59:59 Europe/Istanbul) kadar iptal edebilir.
 * - Maç gününde (businessDate 00:00 itibarıyla, gece yarısı sonrası seanslar dahil) müşteri iptali kesinlikle kapalıdır.
 */
export function validateCustomerCancellationWindow(params: {
  businessDate: string;
  startTimeUtc: Date;
  nowUtc: Date;
  timezone?: string | undefined;
}): CancellationWindowCheckResult {
  const timezone = params.timezone ?? "Europe/Istanbul";
  const deadlineYmd = shiftYmdByDays(params.businessDate, -1);

  if (params.nowUtc.getTime() >= params.startTimeUtc.getTime()) {
    return {
      ok: false,
      code: "MATCH_ALREADY_STARTED",
      deadlineYmd,
      reason: "Başlamış veya geçmiş tarihli bir maç için iptal işlemi yapılamaz.",
    };
  }

  const nowParts = getLocalDateTimeParts(params.nowUtc, timezone);
  const currentLocalYmd = formatYmd(nowParts.year, nowParts.month, nowParts.day);

  if (currentLocalYmd >= params.businessDate) {
    return {
      ok: false,
      code: "MATCH_DAY_CANCELLATION_FORBIDDEN",
      deadlineYmd,
      reason: `Maç gününde (${params.businessDate}) rezervasyon iptali kapalıdır. İptal işlemleri en geç bir önceki gün (${deadlineYmd} 23:59) sonuna kadar yapılabilir.`,
    };
  }

  const hoursUntilMatch =
    (params.startTimeUtc.getTime() - params.nowUtc.getTime()) / (60 * 60 * 1000);

  return {
    ok: true,
    deadlineYmd,
    hoursUntilMatch,
    is24hPlusBeforeMatch: hoursUntilMatch >= 24,
  };
}

