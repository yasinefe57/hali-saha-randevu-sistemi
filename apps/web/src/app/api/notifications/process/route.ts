import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getNotificationService, handleNotificationApiError } from "@/lib/notification";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const body = await request.json().catch(() => ({}));
    const data = await getNotificationService().processNotificationsAuthorized(actor, body);
    return NextResponse.json({ data });
  } catch (error) {
    return handleNotificationApiError(error);
  }
}
