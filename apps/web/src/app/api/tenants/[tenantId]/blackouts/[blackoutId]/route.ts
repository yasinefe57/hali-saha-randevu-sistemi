import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { getVenueService, handleVenueApiError } from "@/lib/venue";

export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tenantId: string; blackoutId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { tenantId, blackoutId } = await context.params;
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    await getVenueService().deleteBlackout(actor, tenantId, blackoutId, ipAddress);
    return NextResponse.json({ data: { deleted: true, blackoutId } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

