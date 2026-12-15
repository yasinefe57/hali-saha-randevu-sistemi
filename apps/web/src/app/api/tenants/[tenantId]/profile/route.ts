import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { getVenueService, handleVenueApiError, parseJsonBody } from "@/lib/venue";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const profile = await getVenueService().getTenantProfile(actor, tenantId);
    return NextResponse.json({ data: { profile } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseJsonBody(request);
    const profile = await getVenueService().updateTenantProfile(actor, tenantId, body, ipAddress);
    return NextResponse.json({ data: { profile } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

