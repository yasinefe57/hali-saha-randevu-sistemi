import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { handleVenueApiError, parseJsonBody } from "@/lib/venue";
import { getBookingService } from "@/lib/booking";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const url = new URL(request.url);
    const scope = url.searchParams.get("scope") ?? "all";

    const bookings = await getBookingService().listCustomerBookings(actor, { scope });
    return NextResponse.json({ data: { bookings } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseJsonBody(request);
    const booking = await getBookingService().createCustomerHold(actor, body, ipAddress);

    return NextResponse.json({ data: { booking } }, { status: 201 });
  } catch (error) {
    return handleVenueApiError(error);
  }
}
