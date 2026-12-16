import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getNotificationService, handleNotificationApiError } from "@/lib/notification";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    const actor = await getActorFromRequest(request);
    const { tenantId } = await context.params;
    const url = new URL(request.url);
    const query = {
      status: url.searchParams.get("status") ?? undefined,
      channel: url.searchParams.get("channel") ?? undefined,
      type: url.searchParams.get("type") ?? undefined,
      limit: url.searchParams.get("limit") ? Number(url.searchParams.get("limit")) : undefined,
    };
    const entries = await getNotificationService().listTenantOutbox(actor, tenantId, query);
    return NextResponse.json({ data: { entries } });
  } catch (error) {
    return handleNotificationApiError(error);
  }
}
