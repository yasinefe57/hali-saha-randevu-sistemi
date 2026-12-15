import { NextResponse } from "next/server";
import {
  getAuthService,
  getActorFromRequest,
  handleAuthApiError,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const events = await getAuthService().listMySecurityEvents(actor);

    return NextResponse.json({
      data: {
        events: events.map((e) => ({
          id: e.id,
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

