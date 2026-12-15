import { NextResponse } from "next/server";
import {
  getAuthService,
  verifyMfaChallengeSchema,
  extractRequestMeta,
  assertSameOrigin,
  setSessionCookie,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = verifyMfaChallengeSchema.parse(body);
    const meta = extractRequestMeta(request);

    const result = await getAuthService().verifyMfaChallenge(parsed, meta);

    const response = NextResponse.json({
      data: {
        status: "AUTHENTICATED",
        user: {
          id: result.actor.userId,
          email: result.actor.email,
          fullName: result.actor.fullName,
          systemRole: result.actor.systemRole,
          mfaEnabled: result.actor.mfaEnabled,
          mfaVerified: result.actor.mfaVerified,
          memberships: result.actor.memberships,
        },
      },
    });

    setSessionCookie(response, result.rawSessionToken, result.expiresAt);
    return response;
  } catch (error) {
    return handleAuthApiError(error);
  }
}

