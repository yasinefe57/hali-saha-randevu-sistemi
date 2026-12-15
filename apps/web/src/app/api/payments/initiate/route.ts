import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { parseJsonBody } from "@/lib/venue";
import { getPaymentService, handlePaymentApiError } from "@/lib/payment";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseJsonBody(request);

    const session = await getPaymentService().initiateDepositPayment(actor, body, ipAddress);
    return NextResponse.json({ data: session }, { status: 201 });
  } catch (error) {
    return handlePaymentApiError(error);
  }
}
