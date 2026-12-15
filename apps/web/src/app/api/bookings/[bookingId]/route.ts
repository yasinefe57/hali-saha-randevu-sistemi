import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { handleVenueApiError } from "@/lib/venue";
import { getBookingService } from "@/lib/booking";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    const { bookingId } = await context.params;
    const actor = await getActorFromRequest(request);
    const detail = await getBookingService().getCustomerBookingDetail(actor, bookingId);

    return NextResponse.json({ data: detail });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

