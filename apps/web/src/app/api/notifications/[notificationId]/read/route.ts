import { NextResponse } from "next/server";
import { assertSameOrigin, getActorFromRequest } from "@/lib/auth";
import { getWaitlistService, handleWaitlistApiError } from "@/lib/waitlist";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ notificationId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { notificationId } = await context.params;
    const actor = await getActorFromRequest(request);

    const notification = await getWaitlistService().markUserNotificationRead(actor, notificationId);
    return NextResponse.json({ data: { notification } });
  } catch (error) {
    return handleWaitlistApiError(error);
  }
}
