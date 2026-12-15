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
    const branches = await getVenueService().listBranches(actor, tenantId);
    return NextResponse.json({ data: { branches } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseJsonBody(request);
    const branch = await getVenueService().createBranch(actor, tenantId, body, ipAddress);
    return NextResponse.json({ data: { branch } }, { status: 201 });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

