import { NextResponse } from "next/server";
import { getActorFromRequest, handleAuthApiError } from "@/lib/auth";
import { setPlatformTenantStatus } from "@/lib/admin/platform-service";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const actor = await getActorFromRequest(request);
    if (!actor) {
      return NextResponse.json({ error: "Yetkisiz erişim." }, { status: 401 });
    }
    const { tenantId } = await context.params;
    const body = (await request.json()) as {
      isActive?: boolean;
      reason?: string;
    };

    const tenant = await setPlatformTenantStatus(
      actor,
      tenantId,
      Boolean(body.isActive),
      body.reason ?? "",
    );

    return NextResponse.json({ data: { tenant } });
  } catch (error) {
    return handleAuthApiError(error);
  }
}
