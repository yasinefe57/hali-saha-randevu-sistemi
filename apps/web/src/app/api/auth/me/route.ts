import { NextResponse } from "next/server";
import {
  getActorFromRequest,
  requireAuthenticated,
  handleAuthApiError,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const authed = requireAuthenticated(actor);

    return NextResponse.json({
      data: {
        userId: authed.userId,
        email: authed.email,
        fullName: authed.fullName,
        systemRole: authed.systemRole,
        isEmailVerified: authed.isEmailVerified,
        isPhoneVerified: authed.isPhoneVerified,
        mfaEnabled: authed.mfaEnabled,
        mfaVerified: authed.mfaVerified,
        memberships: authed.memberships,
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

