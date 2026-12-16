import { NextResponse } from "next/server";
import { getActorFromRequest, handleAuthApiError } from "@/lib/auth";
import { requirePlatformPermission } from "@/lib/auth/rbac";
import {
  getPlatformSettingsState,
  updatePlatformSettingsState,
} from "@/lib/admin/platform-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    if (!actor) {
      return NextResponse.json({ error: "Yetkisiz erişim." }, { status: 401 });
    }
    requirePlatformPermission(actor, "platform:tenants:read");
    return NextResponse.json({ data: { settings: getPlatformSettingsState() } });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    if (!actor) {
      return NextResponse.json({ error: "Yetkisiz erişim." }, { status: 401 });
    }
    const body = (await request.json()) as {
      maintenanceMode?: boolean;
      allowNewTenantRegistrations?: boolean;
      defaultDepositPercentage?: number;
      defaultHoldMinutes?: number;
      platformSupportEmail?: string;
      reason?: string;
    };

    const settings = await updatePlatformSettingsState(
      actor,
      {
        ...(body.maintenanceMode !== undefined ? { maintenanceMode: body.maintenanceMode } : {}),
        ...(body.allowNewTenantRegistrations !== undefined
          ? { allowNewTenantRegistrations: body.allowNewTenantRegistrations }
          : {}),
        ...(body.defaultDepositPercentage !== undefined
          ? { defaultDepositPercentage: Number(body.defaultDepositPercentage) }
          : {}),
        ...(body.defaultHoldMinutes !== undefined
          ? { defaultHoldMinutes: Number(body.defaultHoldMinutes) }
          : {}),
        ...(body.platformSupportEmail !== undefined
          ? { platformSupportEmail: body.platformSupportEmail }
          : {}),
      },
      body.reason,
    );

    return NextResponse.json({ data: { settings } });
  } catch (error) {
    return handleAuthApiError(error);
  }
}
