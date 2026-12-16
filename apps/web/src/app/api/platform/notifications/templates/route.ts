import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getNotificationService, handleNotificationApiError } from "@/lib/notification";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const templates = await getNotificationService().listPlatformTemplates(actor);
    return NextResponse.json({ data: { templates } });
  } catch (error) {
    return handleNotificationApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const body = await request.json().catch(() => ({}));
    const template = await getNotificationService().publishPlatformTemplate(actor, body);
    return NextResponse.json({ data: { template } }, { status: 201 });
  } catch (error) {
    return handleNotificationApiError(error);
  }
}
