import { NextResponse } from "next/server";
import {
  getAuthService,
  loginSchema,
  extractRequestMeta,
  assertSameOrigin,
  setSessionCookie,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = loginSchema.parse(body);
    const meta = extractRequestMeta(request);

    const result = await getAuthService().login(parsed, meta);

    if (result.status === "MFA_REQUIRED") {
      return NextResponse.json({
        data: {
          status: "MFA_REQUIRED",
          challengeToken: result.challengeToken,
          expiresAt: result.expiresAt.toISOString(),
          message: "Devam etmek için iki aşamalı doğrulama (MFA) kodunuzu giriniz.",
        },
      });
    }

    const response = NextResponse.json({
      data: {
        status: "AUTHENTICATED",
        user: {
          id: result.actor.userId,
          email: result.actor.email,
          fullName: result.actor.fullName,
          systemRole: result.actor.systemRole,
          mfaEnabled: result.actor.mfaEnabled,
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

