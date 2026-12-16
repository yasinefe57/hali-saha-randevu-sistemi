import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getNotificationService, handleNotificationApiError } from "@/lib/notification";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ outboxId: string }> }
) {
  try {
    const actor = await getActorFromRequest(request);
    const { outboxId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const entry = await getNotificationService().retryPlatformOutboxEntry(actor, outboxId, body);
    return NextResponse.json({ data: { entry } });
  } catch (error) {
    return handleNotificationApiError(error);
  }
}
