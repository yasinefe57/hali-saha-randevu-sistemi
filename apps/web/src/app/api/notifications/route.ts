import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getWaitlistService, handleWaitlistApiError } from "@/lib/waitlist";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const url = new URL(request.url);
    const rawLimit = Number(url.searchParams.get("limit") ?? "30");
    const limit = Number.isFinite(rawLimit) ? rawLimit : 30;

    const notifications = await getWaitlistService().listUserNotifications(actor, limit);
    return NextResponse.json({ data: { notifications } });
  } catch (error) {
    return handleWaitlistApiError(error);
  }
}
