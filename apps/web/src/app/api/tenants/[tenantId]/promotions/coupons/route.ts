import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@halisaha/database';
import { getAuthenticatedActorFromRequest, requireTenantPermission } from '@/lib/auth';
import {
  createCoupon,
  getCouponPerformanceReport,
  PromotionError,
  toggleCouponActive,
} from '@/lib/promotion/coupon.service';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getAuthenticatedActorFromRequest(request);
    requireTenantPermission(actor, tenantId, 'VENUE_READ');

    const coupons = await getCouponPerformanceReport(prisma, tenantId);
    return NextResponse.json({ coupons });
  } catch (error) {
    const status = error instanceof PromotionError ? error.statusCode : 403;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Yetkisiz erişim' },
      { status },
    );
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getAuthenticatedActorFromRequest(request);
    requireTenantPermission(actor, tenantId, 'VENUE_WRITE');

    const body = await request.json();
    const coupon = await createCoupon(prisma, {
      tenantId,
      actorUserId: actor.userId,
      campaignId: body.campaignId ?? null,
      code: String(body.code ?? ''),
      discountType: body.discountType,
      discountValue: Number(body.discountValue),
      minBookingAmountInCents: body.minBookingAmountInCents != null ? Number(body.minBookingAmountInCents) : 0,
      maxDiscountInCents: body.maxDiscountInCents != null ? Number(body.maxDiscountInCents) : null,
      totalUsageLimit: body.totalUsageLimit != null ? Number(body.totalUsageLimit) : null,
      perUserLimit: body.perUserLimit != null ? Number(body.perUserLimit) : 1,
      startsAt: new Date(body.startsAt),
      endsAt: new Date(body.endsAt),
      isActive: body.isActive !== false,
    });

    return NextResponse.json({ coupon }, { status: 201 });
  } catch (error) {
    const status = error instanceof PromotionError ? error.statusCode : 400;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Kupon oluşturulamadı' },
      { status },
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getAuthenticatedActorFromRequest(request);
    requireTenantPermission(actor, tenantId, 'VENUE_WRITE');

    const body = await request.json();
    const coupon = await toggleCouponActive(
      prisma,
      tenantId,
      String(body.couponId),
      actor.userId,
      Boolean(body.isActive),
    );

    return NextResponse.json({ coupon });
  } catch (error) {
    const status = error instanceof PromotionError ? error.statusCode : 400;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Kupon güncellenemedi' },
      { status },
    );
  }
}
