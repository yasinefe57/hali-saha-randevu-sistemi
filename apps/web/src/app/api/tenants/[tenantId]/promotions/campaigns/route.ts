import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@halisaha/database';
import { requireTenantPermission, getAuthenticatedActorFromRequest } from '@/lib/auth';
import { createCampaign, PromotionError } from '@/lib/promotion/coupon.service';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getAuthenticatedActorFromRequest(request);
    requireTenantPermission(actor, tenantId, 'VENUE_READ');

    const campaigns = await prisma.campaign.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ campaigns });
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
    const campaign = await createCampaign(prisma, {
      tenantId,
      actorUserId: actor.userId,
      name: String(body.name ?? ''),
      description: body.description ? String(body.description) : undefined,
      discountType: body.discountType,
      discountValue: Number(body.discountValue),
      startsAt: new Date(body.startsAt),
      endsAt: new Date(body.endsAt),
      applicablePitchIds: Array.isArray(body.applicablePitchIds) ? body.applicablePitchIds : [],
      applicableDaysOfWeek: Array.isArray(body.applicableDaysOfWeek) ? body.applicableDaysOfWeek : [],
      startHour: body.startHour != null ? Number(body.startHour) : null,
      endHour: body.endHour != null ? Number(body.endHour) : null,
      isActive: body.isActive !== false,
    });

    return NextResponse.json({ campaign }, { status: 201 });
  } catch (error) {
    const status = error instanceof PromotionError ? error.statusCode : 400;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Kampanya oluşturulamadı' },
      { status },
    );
  }
}
