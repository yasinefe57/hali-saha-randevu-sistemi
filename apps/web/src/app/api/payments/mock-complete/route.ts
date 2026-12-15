import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { parseJsonBody } from "@/lib/venue";
import { getPaymentService, handlePaymentApiError } from "@/lib/payment";

export const dynamic = "force-dynamic";

/**
 * Yalnızca geliştirme/test sandbox ortamında Hosted Checkout sonucunu simüle eder
 * ve kendi imzalı webhook ucumuzu tetikler. Canlı (production) ortamda 403 döner.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseJsonBody(request);

    const result = await getPaymentService().completeMockHostedCheckout(actor, body, ipAddress);
    return NextResponse.json({ data: result });
  } catch (error) {
    return handlePaymentApiError(error);
  }
}
