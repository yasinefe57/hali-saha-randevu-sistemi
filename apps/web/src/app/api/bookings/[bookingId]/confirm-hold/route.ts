import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { handleVenueApiError, parseOptionalJsonBody } from "@/lib/venue";
import { getBookingService } from "@/lib/booking";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { bookingId } = await context.params;
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseOptionalJsonBody(request);

    const booking = await getBookingService().confirmHoldToDepositPending(
      actor,
      bookingId,
      body,
      ipAddress
    );

    return NextResponse.json({ data: { booking } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}