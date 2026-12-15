import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { parseJsonBody } from "@/lib/venue";
import { getPaymentService, handlePaymentApiError } from "@/lib/payment";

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
    const body = await parseJsonBody(request);

    const receipt = await getPaymentService().refundBookingDeposit(
      actor,
      bookingId,
      body,
      ipAddress
    );
    return NextResponse.json({ data: { receipt } });
  } catch (error) {
    return handlePaymentApiError(error);
  }
}
