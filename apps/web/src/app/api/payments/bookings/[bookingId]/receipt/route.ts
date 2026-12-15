import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getPaymentService, handlePaymentApiError } from "@/lib/payment";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ bookingId: string }> }
) {
  try {
    const { bookingId } = await context.params;
    const actor = await getActorFromRequest(request);
    const receipt = await getPaymentService().getBookingReceipt(actor, bookingId);
    return NextResponse.json({ data: { receipt } });
  } catch (error) {
    return handlePaymentApiError(error);
  }
}
