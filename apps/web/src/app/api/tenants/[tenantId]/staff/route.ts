import { NextResponse } from "next/server";
import {
  getAuthService,
  getActorFromRequest,
  handleAuthApiError,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> }
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const staff = await getAuthService().listTenantStaffForAdmin(actor, tenantId);

    return NextResponse.json({
      data: {
        tenantId,
        staff: staff.map((s) => ({
          membershipId: s.membershipId,
          userId: s.userId,
          email: s.email,
          phone: s.phone,
          fullName: s.fullName,
          role: s.role,
          isActive: s.isActive,
          mfaEnabled: s.mfaEnabled,
          createdAt: s.createdAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

