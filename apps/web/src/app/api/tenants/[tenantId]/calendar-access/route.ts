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
    const access = await getAuthService().listTenantCalendarAccessCheck(actor, tenantId);

    return NextResponse.json({
      data: {
        tenantId: access.tenantId,
        role: access.role,
        authorized: true,
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

