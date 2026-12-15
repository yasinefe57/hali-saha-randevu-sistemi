import { NextResponse } from "next/server";
import { getActorFromRequest } from "@/lib/auth";
import { getPaymentService, handlePaymentApiError } from "@/lib/payment";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const url = new URL(request.url);
    const status = url.searchParams.get("status") ?? undefined;
    const date = url.searchParams.get("date") ?? undefined;

    const payments = await getPaymentService().listTenantPayments(actor, tenantId, {
      ...(status ? { status } : {}),
      ...(date ? { date } : {}),
    });

    return NextResponse.json({ data: { payments } });
  } catch (error) {
    return handlePaymentApiError(error);
  }
}
