import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getWaitlistService, handleWaitlistApiError } from "@/lib/waitlist";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const url = new URL(request.url);
    const date = url.searchParams.get("date") ?? undefined;
    const pitchId = url.searchParams.get("pitchId") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;

    const entries = await getWaitlistService().listTenantWaitlist(actor, tenantId, {
      ...(date ? { date } : {}),
      ...(pitchId ? { pitchId } : {}),
      ...(status ? { status } : {}),
    });

    return NextResponse.json({ data: { entries } });
  } catch (error) {
    return handleWaitlistApiError(error);
  }
}
