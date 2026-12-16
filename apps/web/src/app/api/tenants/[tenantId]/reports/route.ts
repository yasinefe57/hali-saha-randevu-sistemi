import { NextResponse } from "next/server";
import { getActorFromRequest, handleAuthApiError } from "@/lib/auth";
import { generateTenantReport } from "@/lib/admin/tenant-reports";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    if (!actor) {
      return NextResponse.json({ error: "Yetkisiz erişim." }, { status: 401 });
    }
    const url = new URL(request.url);
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;

    const report = await generateTenantReport(actor, tenantId, {
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
    });
    return NextResponse.json({ data: { report } });
  } catch (error) {
    return handleAuthApiError(error);
  }
}
