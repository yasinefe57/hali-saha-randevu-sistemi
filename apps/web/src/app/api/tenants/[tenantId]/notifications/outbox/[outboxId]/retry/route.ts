import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getNotificationService, handleNotificationApiError } from "@/lib/notification";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ tenantId: string; outboxId: string }> }
) {
  try {
    const actor = await getActorFromRequest(request);
    const { tenantId, outboxId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const entry = await getNotificationService().retryTenantOutboxEntry(
      actor,
      tenantId,
      outboxId,
      body
    );
    return NextResponse.json({ data: { entry } });
  } catch (error) {
    return handleNotificationApiError(error);
  }
}
