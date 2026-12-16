import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getNotificationService, handleNotificationApiError } from "@/lib/notification";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const data = await getNotificationService().getUserPreferencesAndConsents(actor);
    return NextResponse.json({ data });
  } catch (error) {
    return handleNotificationApiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const body = await request.json().catch(() => ({}));
    const data = await getNotificationService().updateUserPreferencesAndConsents(actor, body, {
      ipAddress: request.headers.get("x-forwarded-for") ?? "127.0.0.1",
      userAgent: request.headers.get("user-agent") ?? "unknown",
    });
    return NextResponse.json({ data });
  } catch (error) {
    return handleNotificationApiError(error);
  }
}
