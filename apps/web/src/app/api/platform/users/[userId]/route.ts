import { NextResponse } from "next/server";
import { UserSystemRole } from "@halisaha/database";
import { getActorFromRequest, handleAuthApiError } from "@/lib/auth";
import { updatePlatformUserStatus } from "@/lib/admin/platform-service";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    const actor = await getActorFromRequest(request);
    if (!actor) {
      return NextResponse.json({ error: "Yetkisiz erişim." }, { status: 401 });
    }
    const { userId } = await context.params;
    const body = (await request.json()) as {
      isActive?: boolean;
      systemRole?: UserSystemRole;
      reason?: string;
    };

    const user = await updatePlatformUserStatus(actor, userId, {
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      ...(body.systemRole !== undefined ? { systemRole: body.systemRole } : {}),
      reason: body.reason ?? "",
    });

    return NextResponse.json({ data: { user } });
  } catch (error) {
    return handleAuthApiError(error);
  }
}
