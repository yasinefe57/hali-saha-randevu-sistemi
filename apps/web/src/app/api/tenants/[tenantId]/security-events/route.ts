import { NextResponse } from "next/server";
import {
  getAuthService,
  getActorFromRequest,
  handleAuthApiError,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const events = await getAuthService().listTenantSecurityEvents(actor, tenantId);

    return NextResponse.json({
      data: {
        tenantId,
        events: events.map((e) => ({
          id: e.id,
          actorId: e.actorId,
          action: e.action,
          entityType: e.entityType,
          reason: e.reason,
          ipAddress: e.ipAddress,
          createdAt: e.createdAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

