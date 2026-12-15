import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { parseOptionalJsonBody } from "@/lib/venue";
import { getWaitlistService, handleWaitlistApiError } from "@/lib/waitlist";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ entryId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { entryId } = await context.params;
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseOptionalJsonBody(request);

    const entry = await getWaitlistService().cancelCustomerWaitlistEntry(
      actor,
      entryId,
      body,
      ipAddress
    );

    return NextResponse.json({ data: { entry } });
  } catch (error) {
    return handleWaitlistApiError(error);
  }
}
