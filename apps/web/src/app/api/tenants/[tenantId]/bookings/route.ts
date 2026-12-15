import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { handleVenueApiError, parseJsonBody } from "@/lib/venue";
import { getBookingService } from "@/lib/booking";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const url = new URL(request.url);
    const date = url.searchParams.get("date") ?? undefined;
    const pitchId = url.searchParams.get("pitchId") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;

    const items = await getBookingService().listTenantBookings(actor, tenantId, {
      ...(date ? { date } : {}),
      ...(pitchId ? { pitchId } : {}),
      ...(status ? { status } : {}),
    });

    return NextResponse.json({ data: { items } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseJsonBody(request);

    const booking = await getBookingService().createAdminManualBooking(
      actor,
      tenantId,
      body,
      ipAddress
    );

    return NextResponse.json({ data: { booking } }, { status: 201 });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

