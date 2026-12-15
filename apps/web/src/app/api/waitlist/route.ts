import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { parseJsonBody } from "@/lib/venue";
import { getWaitlistService, handleWaitlistApiError } from "@/lib/waitlist";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const url = new URL(request.url);
    const scope = url.searchParams.get("scope") ?? "all";

    const data = await getWaitlistService().listCustomerWaitlist(actor, { scope });
    return NextResponse.json({ data });
  } catch (error) {
    return handleWaitlistApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await getActorFromRequest(request);
    const { ipAddress } = extractRequestMeta(request);
    const body = await parseJsonBody(request);
    const entry = await getWaitlistService().joinWaitlist(actor, body, ipAddress);

    return NextResponse.json({ data: { entry } }, { status: 201 });
  } catch (error) {
    return handleWaitlistApiError(error);
  }
}
