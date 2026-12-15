import { NextResponse } from "next/server";
import {
  getAuthService,
  extractSessionToken,
  extractRequestMeta,
  assertSameOrigin,
  setSessionCookie,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const token = extractSessionToken(request);
    const meta = extractRequestMeta(request);

    const refreshed = await getAuthService().refreshSession(token, meta);

    const response = NextResponse.json({
      data: {
        expiresAt: refreshed.expiresAt.toISOString(),
        user: {
          id: refreshed.actor.userId,
          email: refreshed.actor.email,
          fullName: refreshed.actor.fullName,
          systemRole: refreshed.actor.systemRole,
          memberships: refreshed.actor.memberships,
        },
      },
    });
    setSessionCookie(response, refreshed.rawSessionToken, refreshed.expiresAt);
    return response;
  } catch (error) {
    return handleAuthApiError(error);
  }
}

