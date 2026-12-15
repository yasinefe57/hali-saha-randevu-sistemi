import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { getVenueService, handleVenueApiError, parseJsonBody } from "@/lib/venue";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tenantId: string; branchId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { tenantId, branchId } = await context.params;
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseJsonBody(request);
    const branch = await getVenueService().updateBranch(
      actor,
      tenantId,
      branchId,
      body,
      ipAddress
    );
    return NextResponse.json({ data: { branch } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

