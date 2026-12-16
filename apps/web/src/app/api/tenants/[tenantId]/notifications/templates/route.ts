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
    const templates = await getNotificationService().listTenantTemplates(actor, tenantId);
    return NextResponse.json({ data: { templates } });
  } catch (error) {
    return handleNotificationApiError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    const actor = await getActorFromRequest(request);
    const { tenantId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const template = await getNotificationService().publishTenantTemplate(actor, tenantId, body);
    return NextResponse.json({ data: { template } }, { status: 201 });
  } catch (error) {
    return handleNotificationApiError(error);
  }
}
