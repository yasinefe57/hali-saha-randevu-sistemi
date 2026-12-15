import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { getVenueService, handleVenueApiError, parseJsonBody } from "@/lib/venue";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tenantId: string; pitchId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { tenantId, pitchId } = await context.params;
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseJsonBody(request);
    const pitch = await getVenueService().updatePitch(actor, tenantId, pitchId, body, ipAddress);
    return NextResponse.json({ data: { pitch } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

