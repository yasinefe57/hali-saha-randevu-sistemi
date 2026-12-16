import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@halisaha/database';
import { getActorFromRequest, requireCustomerPermission } from '@/lib/auth';
import { getUserLoyaltyHistory } from '@/lib/promotion/loyalty.service';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    requireCustomerPermission(actor, 'customer:bookings:create');

    const data = await getUserLoyaltyHistory(prisma, tenantId, actor!.userId);
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Yetkisiz erişim' },
      { status: 403 },
    );
  }
}
