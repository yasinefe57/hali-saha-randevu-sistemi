import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { parseOptionalJsonBody } from "@/lib/venue";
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
    const body = await parseOptionalJsonBody(request);

    const result = await getWaitlistService().rejectOffer(actor, offerId, body, ipAddress);
    return NextResponse.json({ data: result });
  } catch (error) {
    return handleWaitlistApiError(error);
  }
}
