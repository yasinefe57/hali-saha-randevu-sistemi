import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { handleVenueApiError, parseJsonBody } from "@/lib/venue";
import { getBookingService } from "@/lib/booking";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tenantId: string; bookingId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { tenantId, bookingId } = await context.params;
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseJsonBody(request);

    const booking = await getBookingService().transitionTenantBookingStatus(
      actor,
      tenantId,
      bookingId,
      body,
      ipAddress
    );

    return NextResponse.json({ data: { booking } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

