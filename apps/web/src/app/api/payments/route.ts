import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getPaymentService, handlePaymentApiError } from "@/lib/payment";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const payments = await getPaymentService().listCustomerPaymentHistory(actor);
    return NextResponse.json({ data: { payments } });
  } catch (error) {
    return handlePaymentApiError(error);
  }
}
