import {
  AuditAction,
  CouponRedemptionStatus,
  DepositType,
  DiscountType,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  BookingPriceBreakdown,
  calculateDiscountInCents,
  calculateDiscountedBookingAmounts,
  isWithinScheduleConstraints,
} from './pricing';

export type TxClient = Prisma.TransactionClient;

export class PromotionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message);
    this.name = 'PromotionError';
  }
}

export function normalizeCouponCode(code: string): string {
  return code.trim().toUpperCase();
}

export interface CreateCampaignInput {
  tenantId: string;
  actorUserId: string;
  name: string;
  description?: string;
  discountType: DiscountType;
  discountValue: number;
  startsAt: Date;
  endsAt: Date;
  applicablePitchIds?: string[];
  applicableDaysOfWeek?: number[];
  startHour?: number | null;
  endHour?: number | null;
  isActive?: boolean;
}

export async function createCampaign(prisma: PrismaClient, input: CreateCampaignInput) {
  if (input.discountValue <= 0) {
    throw new PromotionError('INVALID_DISCOUNT_VALUE', 'İndirim değeri 0’dan büyük olmalıdır.');
  }
  if (input.discountType === 'PERCENTAGE' && input.discountValue > 99) {
    throw new PromotionError('INVALID_PERCENTAGE', 'Yüzde indirim 1 ile 99 arasında olmalıdır.');
  }
  if (input.startsAt >= input.endsAt) {
    throw new PromotionError('INVALID_DATE_RANGE', 'Başlangıç tarihi bitiş tarihinden önce olmalıdır.');
  }

  return prisma.$transaction(async (tx) => {
    const campaign = await tx.campaign.create({
      data: {
        tenantId: input.tenantId,
        name: input.name.trim(),
        description: input.description?.trim() ?? null,
        discountType: input.discountType,
        discountValue: input.discountValue,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        applicablePitchIds: input.applicablePitchIds ?? [],
        applicableDaysOfWeek: input.applicableDaysOfWeek ?? [],
        startHour: input.startHour ?? null,
        endHour: input.endHour ?? null,
        isActive: input.isActive ?? true,
      },
    });

    await tx.auditLog.create({
      data: {
        tenantId: input.tenantId,
        actorId: input.actorUserId,
        action: AuditAction.CAMPAIGN_CREATED,
        entityType: 'Campaign',
        entityId: campaign.id,
        details: JSON.stringify({ name: campaign.name, discountType: campaign.discountType, discountValue: campaign.discountValue }),
      },
    });

    return campaign;
  });
}

export interface CreateCouponInput {
  tenantId: string;
  actorUserId: string;
  campaignId?: string | null;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  minBookingAmountInCents?: number;
  maxDiscountInCents?: number | null;
  totalUsageLimit?: number | null;
  perUserLimit?: number;
  startsAt: Date;
  endsAt: Date;
  isActive?: boolean;
}

export async function createCoupon(prisma: PrismaClient, input: CreateCouponInput) {
  const code = normalizeCouponCode(input.code);
  if (!code) {
    throw new PromotionError('INVALID_COUPON_CODE', 'Kupon kodu boş olamaz.');
  }
  if (input.discountValue <= 0) {
    throw new PromotionError('INVALID_DISCOUNT_VALUE', 'İndirim değeri 0’dan büyük olmalıdır.');
  }
  if (input.discountType === 'PERCENTAGE' && input.discountValue > 99) {
    throw new PromotionError('INVALID_PERCENTAGE', 'Yüzde indirim 1 ile 99 arasında olmalıdır.');
  }
  if (input.startsAt >= input.endsAt) {
    throw new PromotionError('INVALID_DATE_RANGE', 'Başlangıç tarihi bitiş tarihinden önce olmalıdır.');
  }

  return prisma.$transaction(async (tx) => {
    if (input.campaignId) {
      const campaign = await tx.campaign.findFirst({
        where: { id: input.campaignId, tenantId: input.tenantId },
      });
      if (!campaign) {
        throw new PromotionError('CAMPAIGN_NOT_FOUND', 'Kampanya bulunamadı.', 404);
      }
    }

    const coupon = await tx.coupon.create({
      data: {
        tenantId: input.tenantId,
        campaignId: input.campaignId ?? null,
        code,
        discountType: input.discountType,
        discountValue: input.discountValue,
        minBookingAmountInCents: input.minBookingAmountInCents ?? 0,
        maxDiscountInCents: input.maxDiscountInCents ?? null,
        totalUsageLimit: input.totalUsageLimit ?? null,
        perUserLimit: input.perUserLimit ?? 1,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        isActive: input.isActive ?? true,
      },
    });

    await tx.auditLog.create({
      data: {
        tenantId: input.tenantId,
        actorId: input.actorUserId,
        action: AuditAction.COUPON_CREATED,
        entityType: 'Coupon',
        entityId: coupon.id,
        details: JSON.stringify({ code: coupon.code, discountType: coupon.discountType, discountValue: coupon.discountValue }),
      },
    });

    return coupon;
  });
}

export async function toggleCouponActive(
  prisma: PrismaClient,
  tenantId: string,
  couponId: string,
  actorUserId: string,
  isActive: boolean,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.coupon.findFirst({
      where: { id: couponId, tenantId },
    });
    if (!existing) {
      throw new PromotionError('COUPON_NOT_FOUND', 'Kupon bulunamadı.', 404);
    }
    const updated = await tx.coupon.update({
      where: { id: couponId },
      data: { isActive },
    });
    await tx.auditLog.create({
      data: {
        tenantId,
        actorId: actorUserId,
        action: AuditAction.COUPON_UPDATED,
        entityType: 'Coupon',
        entityId: couponId,
        details: JSON.stringify({ oldIsActive: existing.isActive, isActive }),
      },
    });
    return updated;
  });
}

export interface ReserveCouponParams {
  tenantId: string;
  userId: string;
  pitchId: string;
  bookingId: string;
  bookingStartTimeUtc: Date;
  couponCode: string;
  originalTotalPriceInCents: number;
  depositType: DepositType;
  depositValue: number;
  nowUtc?: Date;
}

/**
 * Locks the coupon row with FOR UPDATE, validates limits/schedule/tenant,
 * computes discounted price & deposit on the server, increments usedCount,
 * and creates a RESERVED CouponRedemption.
 */
export async function reserveCouponForBookingTx(
  tx: TxClient,
  params: ReserveCouponParams,
): Promise<BookingPriceBreakdown & { couponId: string; redemptionId: string }> {
  const normalizedCode = normalizeCouponCode(params.couponCode);
  const nowUtc = params.nowUtc ?? new Date();

  const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "coupons"
    WHERE "tenantId" = ${params.tenantId} AND "code" = ${normalizedCode}
    FOR UPDATE
  `;

  const lockedId = lockedRows[0]?.id;
  if (!lockedId) {
    throw new PromotionError('COUPON_NOT_FOUND', 'Geçersiz kupon kodu.', 404);
  }

  const coupon = await tx.coupon.findUnique({
    where: { id: lockedId },
    include: { campaign: true },
  });

  if (!coupon || coupon.tenantId !== params.tenantId) {
    throw new PromotionError('COUPON_NOT_FOUND', 'Geçersiz kupon kodu.', 404);
  }

  if (!coupon.isActive) {
    throw new PromotionError('COUPON_INACTIVE', 'Kupon aktif değil.');
  }

  if (nowUtc < coupon.startsAt || nowUtc > coupon.endsAt) {
    throw new PromotionError('COUPON_EXPIRED', 'Kuponun geçerlilik süresi dolmuş veya henüz başlamamış.');
  }

  if (params.originalTotalPriceInCents < coupon.minBookingAmountInCents) {
    throw new PromotionError(
      'COUPON_MIN_AMOUNT_NOT_MET',
      'Rezervasyon tutarı kupon minimum tutarının altında.',
    );
  }

  if (coupon.campaign) {
    const scheduleOk = isWithinScheduleConstraints(
      coupon.campaign,
      params.pitchId,
      params.bookingStartTimeUtc,
      nowUtc,
      'Europe/Istanbul',
    );
    if (!scheduleOk) {
      throw new PromotionError(
        'COUPON_OUT_OF_SCOPE',
        'Kupon seçilen saha, gün veya saat aralığı için geçerli değil.',
      );
    }
  }

  if (coupon.totalUsageLimit != null && coupon.usedCount >= coupon.totalUsageLimit) {
    throw new PromotionError('COUPON_TOTAL_LIMIT_REACHED', 'Kupon toplam kullanım limitine ulaştı.');
  }

  const userUsedCount = await tx.couponRedemption.count({
    where: {
      tenantId: params.tenantId,
      couponId: coupon.id,
      userId: params.userId,
      status: { not: CouponRedemptionStatus.RELEASED },
    },
  });

  if (userUsedCount >= coupon.perUserLimit) {
    throw new PromotionError(
      'COUPON_USER_LIMIT_REACHED',
      'Bu kupon için kullanıcı başı kullanım limitinize ulaştınız.',
    );
  }

  const discountAmountInCents = calculateDiscountInCents({
    originalTotalPriceInCents: params.originalTotalPriceInCents,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    maxDiscountInCents: coupon.maxDiscountInCents,
  });

  const breakdown = calculateDiscountedBookingAmounts(
    params.originalTotalPriceInCents,
    discountAmountInCents,
    params.depositType,
    params.depositValue,
  );

  await tx.coupon.update({
    where: { id: coupon.id },
    data: { usedCount: { increment: 1 } },
  });

  const redemption = await tx.couponRedemption.create({
    data: {
      tenantId: params.tenantId,
      couponId: coupon.id,
      bookingId: params.bookingId,
      userId: params.userId,
      discountAmountInCents: breakdown.discountAmountInCents,
      status: CouponRedemptionStatus.RESERVED,
    },
  });

  return {
    ...breakdown,
    couponId: coupon.id,
    redemptionId: redemption.id,
  };
}

/**
 * Releases a RESERVED or APPLIED coupon redemption when a booking expires or is cancelled.
 */
export async function releaseCouponRedemptionTx(tx: TxClient, bookingId: string): Promise<void> {
  const redemption = await tx.couponRedemption.findUnique({
    where: { bookingId },
  });
  if (!redemption || redemption.status === CouponRedemptionStatus.RELEASED) {
    return;
  }

  await tx.couponRedemption.update({
    where: { id: redemption.id },
    data: { status: CouponRedemptionStatus.RELEASED },
  });

  await tx.$executeRaw`
    UPDATE "coupons"
    SET "usedCount" = GREATEST(0, "usedCount" - 1)
    WHERE "id" = ${redemption.couponId}
  `;
}

/**
 * Marks a RESERVED coupon redemption as APPLIED when a booking is CONFIRMED.
 */
export async function applyCouponRedemptionTx(tx: TxClient, bookingId: string): Promise<void> {
  await tx.couponRedemption.updateMany({
    where: {
      bookingId,
      status: CouponRedemptionStatus.RESERVED,
    },
    data: { status: CouponRedemptionStatus.APPLIED },
  });
}

export async function getCouponPerformanceReport(prisma: PrismaClient, tenantId: string) {
  const coupons = await prisma.coupon.findMany({
    where: { tenantId },
    orderBy: { createdAt: 'desc' },
    include: {
      campaign: { select: { id: true, name: true } },
      redemptions: {
        where: { status: { not: CouponRedemptionStatus.RELEASED } },
        select: { discountAmountInCents: true, status: true },
      },
    },
  });

  return coupons.map((c) => ({
    id: c.id,
    code: c.code,
    campaignName: c.campaign?.name ?? null,
    discountType: c.discountType,
    discountValue: c.discountValue,
    usedCount: c.usedCount,
    totalUsageLimit: c.totalUsageLimit,
    isActive: c.isActive,
    totalDiscountGivenInCents: c.redemptions.reduce((sum, r) => sum + r.discountAmountInCents, 0),
  }));
}
