import { AuditAction, LoyaltyEntryType, Prisma, PrismaClient } from '@prisma/client';
import { PromotionError, TxClient } from './coupon.service';

/**
 * 1 loyalty point per 10 TL (1000 kurus) of net paid amount.
 */
export function calculateEarnedPoints(netPaidAmountInCents: number): number {
  if (netPaidAmountInCents <= 0) return 0;
  return Math.floor(netPaidAmountInCents / 1000);
}

export async function earnLoyaltyPointsForBookingTx(
  tx: TxClient,
  params: {
    tenantId: string;
    userId: string;
    bookingId: string;
    netPaidAmountInCents: number;
  },
) {
  const points = calculateEarnedPoints(params.netPaidAmountInCents);
  if (points <= 0) return null;

  const existing = await tx.loyaltyLedger.findFirst({
    where: {
      tenantId: params.tenantId,
      bookingId: params.bookingId,
      entryType: LoyaltyEntryType.EARN,
    },
  });

  if (existing) {
    return existing;
  }

  return tx.loyaltyLedger.create({
    data: {
      tenantId: params.tenantId,
      userId: params.userId,
      bookingId: params.bookingId,
      entryType: LoyaltyEntryType.EARN,
      pointsDelta: points,
      reason: 'Tamamlanan rezervasyon sadakat puanı kazanımı',
    },
  });
}

export async function reverseLoyaltyPointsForBookingTx(
  tx: TxClient,
  params: {
    tenantId: string;
    bookingId: string;
    reason?: string;
  },
) {
  const earnEntry = await tx.loyaltyLedger.findFirst({
    where: {
      tenantId: params.tenantId,
      bookingId: params.bookingId,
      entryType: LoyaltyEntryType.EARN,
    },
  });

  if (!earnEntry) {
    return null;
  }

  const existingReversal = await tx.loyaltyLedger.findFirst({
    where: {
      tenantId: params.tenantId,
      bookingId: params.bookingId,
      entryType: LoyaltyEntryType.REVERSAL,
    },
  });

  if (existingReversal) {
    return existingReversal;
  }

  return tx.loyaltyLedger.create({
    data: {
      tenantId: params.tenantId,
      userId: earnEntry.userId,
      bookingId: params.bookingId,
      entryType: LoyaltyEntryType.REVERSAL,
      pointsDelta: -earnEntry.pointsDelta,
      referenceLedgerId: earnEntry.id,
      reason: params.reason ?? 'Rezervasyon iptal/iade puan geri alımı',
    },
  });
}

export async function adminAdjustLoyaltyPoints(
  prisma: PrismaClient,
  params: {
    tenantId: string;
    userId: string;
    actorUserId: string;
    pointsDelta: number;
    reason: string;
  },
) {
  if (!Number.isInteger(params.pointsDelta) || params.pointsDelta === 0) {
    throw new PromotionError('INVALID_POINTS_DELTA', 'Puan değişimi sıfır olmayan bir tamsayı olmalıdır.');
  }

  return prisma.$transaction(async (tx) => {
    const entry = await tx.loyaltyLedger.create({
      data: {
        tenantId: params.tenantId,
        userId: params.userId,
        entryType: LoyaltyEntryType.ADMIN_ADJUST,
        pointsDelta: params.pointsDelta,
        reason: params.reason.trim(),
      },
    });

    await tx.auditLog.create({
      data: {
        tenantId: params.tenantId,
        actorId: params.actorUserId,
        action: AuditAction.LOYALTY_ADMIN_ADJUSTED,
        entityType: 'LoyaltyLedger',
        entityId: entry.id,
        details: JSON.stringify({
          targetUserId: params.userId,
          pointsDelta: params.pointsDelta,
          reason: params.reason,
        }),
      },
    });

    return entry;
  });
}

export async function getUserLoyaltyBalance(
  prisma: PrismaClient | Prisma.TransactionClient,
  tenantId: string,
  userId: string,
): Promise<number> {
  const agg = await prisma.loyaltyLedger.aggregate({
    where: { tenantId, userId },
    _sum: { pointsDelta: true },
  });
  return agg._sum.pointsDelta ?? 0;
}

export async function getUserLoyaltyHistory(
  prisma: PrismaClient,
  tenantId: string,
  userId: string,
) {
  const [balance, entries] = await Promise.all([
    getUserLoyaltyBalance(prisma, tenantId, userId),
    prisma.loyaltyLedger.findMany({
      where: { tenantId, userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  ]);

  return { balance, entries };
}

export async function getTenantLoyaltyReport(prisma: PrismaClient, tenantId: string) {
  const grouped = await prisma.loyaltyLedger.groupBy({
    by: ['entryType'],
    where: { tenantId },
    _sum: { pointsDelta: true },
    _count: { id: true },
  });

  return grouped.map((g) => ({
    entryType: g.entryType,
    count: g._count.id,
    totalPointsDelta: g._sum.pointsDelta ?? 0,
  }));
}
