import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@halisaha/database';
import { getAuthenticatedActorFromRequest, requireTenantPermission } from '@/lib/auth';
import { PromotionError } from '@/lib/promotion/coupon.service';
import { adminAdjustLoyaltyPoints, getTenantLoyaltyReport } from '@/lib/promotion/loyalty.service';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getAuthenticatedActorFromRequest(request);
    requireTenantPermission(actor, tenantId, 'VENUE_READ');

    const summary = await getTenantLoyaltyReport(prisma, tenantId);
    return NextResponse.json({ summary });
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
    const entry = await adminAdjustLoyaltyPoints(prisma, {
      tenantId,
      userId: String(body.userId),
      actorUserId: actor.userId,
      pointsDelta: Number(body.pointsDelta),
      reason: String(body.reason ?? 'Admin manuel puan düzeltmesi'),
    });

    return NextResponse.json({ entry }, { status: 201 });
  } catch (error) {
    const status = error instanceof PromotionError ? error.statusCode : 400;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Puan düzeltmesi yapılamadı' },
      { status },
    );
  }
}
