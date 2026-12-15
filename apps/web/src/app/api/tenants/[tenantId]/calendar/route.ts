import { NextResponse } from "next/server";
import { calculateBusinessDate } from "@halisaha/database";
import { getActorFromRequest } from "@/lib/auth";
import { getVenueService, handleVenueApiError } from "@/lib/venue";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const url = new URL(request.url);
    const view = url.searchParams.get("view") ?? "day";
    const date = url.searchParams.get("date") ?? calculateBusinessDate(new Date());
    const pitchId = url.searchParams.get("pitchId") ?? undefined;

    const calendar = await getVenueService().getAdminCalendar(actor, tenantId, {
      view,
      date,
      ...(pitchId ? { pitchId } : {}),
    });

    return NextResponse.json({ data: calendar });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

