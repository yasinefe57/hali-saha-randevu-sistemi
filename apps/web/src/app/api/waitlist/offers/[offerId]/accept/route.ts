import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { getWaitlistService, handleWaitlistApiError } from "@/lib/waitlist";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ offerId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { offerId } = await context.params;
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);

    const result = await getWaitlistService().acceptOffer(actor, offerId, ipAddress);
    return NextResponse.json({ data: result });
  } catch (error) {
    return handleWaitlistApiError(error);
  }
}
