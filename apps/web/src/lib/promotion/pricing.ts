import { DepositType, DiscountType } from '@prisma/client';

export interface DiscountCalculationInput {
  originalTotalPriceInCents: number;
  discountType: DiscountType;
  discountValue: number;
  maxDiscountInCents?: number | null;
}

export interface BookingPriceBreakdown {
  originalTotalPriceInCents: number;
  discountAmountInCents: number;
  totalPriceInCents: number;
  depositPriceInCents: number;
}

/**
 * Computes discount in kurus (integer cents) on the server, clamping to [0, originalTotalPriceInCents].
 */
export function calculateDiscountInCents(input: DiscountCalculationInput): number {
  const { originalTotalPriceInCents, discountType, discountValue, maxDiscountInCents } = input;
  if (originalTotalPriceInCents <= 0 || discountValue <= 0) {
    return 0;
  }

  let rawDiscount =
    discountType === 'PERCENTAGE'
      ? Math.floor((originalTotalPriceInCents * discountValue) / 100)
      : discountValue;

  if (maxDiscountInCents != null && maxDiscountInCents >= 0) {
    rawDiscount = Math.min(rawDiscount, maxDiscountInCents);
  }

  return Math.max(0, Math.min(rawDiscount, originalTotalPriceInCents));
}

/**
 * Computes discounted net total and deposit amount in kurus.
 * Enforces ADR 0006: totalPriceInCents > 0 and depositPriceInCents > 0 (no 100% free coupons),
 * and fixed deposit cannot exceed discounted net total.
 */
export function calculateDiscountedBookingAmounts(
  originalTotalPriceInCents: number,
  discountAmountInCents: number,
  depositType: DepositType,
  depositValue: number,
): BookingPriceBreakdown {
  const clampedDiscount = Math.max(0, Math.min(discountAmountInCents, originalTotalPriceInCents));
  const totalPriceInCents = originalTotalPriceInCents - clampedDiscount;

  if (totalPriceInCents <= 0) {
    throw new Error('COUPON_ZERO_TOTAL_NOT_ALLOWED');
  }

  const depositPriceInCents =
    depositType === 'PERCENTAGE'
      ? Math.floor((totalPriceInCents * depositValue) / 100)
      : Math.min(depositValue, totalPriceInCents);

  if (depositPriceInCents <= 0) {
    throw new Error('COUPON_ZERO_DEPOSIT_NOT_ALLOWED');
  }

  return {
    originalTotalPriceInCents,
    discountAmountInCents: clampedDiscount,
    totalPriceInCents,
    depositPriceInCents,
  };
}

/**
 * Refund amount can never exceed actually collected kurus amount.
 */
export function calculateMaxRefundableInCents(paidAmountInCents: number): number {
  return Math.max(0, Math.trunc(paidAmountInCents));
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getLocalDayAndHour(
  utcDate: Date,
  timeZone = 'Europe/Istanbul',
): { dayOfWeek: number; hour: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(utcDate);

  const weekdayStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '0';
  const hour = Number(hourStr) % 24;

  return {
    dayOfWeek: WEEKDAY_MAP[weekdayStr] ?? 0,
    hour,
  };
}

export interface ScheduleConstraint {
  startsAt: Date;
  endsAt: Date;
  isActive: boolean;
  applicablePitchIds?: string[];
  applicableDaysOfWeek?: number[];
  startHour?: number | null;
  endHour?: number | null;
}

/**
 * Validates UTC validity window and Europe/Istanbul pitch/day/hour constraints.
 */
export function isWithinScheduleConstraints(
  constraint: ScheduleConstraint,
  pitchId: string,
  bookingStartTimeUtc: Date,
  nowUtc: Date = new Date(),
  timeZone = 'Europe/Istanbul',
): boolean {
  if (!constraint.isActive) return false;
  if (nowUtc < constraint.startsAt || nowUtc > constraint.endsAt) return false;

  if (
    constraint.applicablePitchIds &&
    constraint.applicablePitchIds.length > 0 &&
    !constraint.applicablePitchIds.includes(pitchId)
  ) {
    return false;
  }

  const { dayOfWeek, hour } = getLocalDayAndHour(bookingStartTimeUtc, timeZone);

  if (
    constraint.applicableDaysOfWeek &&
    constraint.applicableDaysOfWeek.length > 0 &&
    !constraint.applicableDaysOfWeek.includes(dayOfWeek)
  ) {
    return false;
  }

  if (constraint.startHour != null && constraint.endHour != null) {
    if (constraint.startHour <= constraint.endHour) {
      if (hour < constraint.startHour || hour >= constraint.endHour) return false;
    } else {
      // Overnight window e.g. 22:00 - 04:00
      if (hour < constraint.startHour && hour >= constraint.endHour) return false;
    }
  }

  return true;
}
