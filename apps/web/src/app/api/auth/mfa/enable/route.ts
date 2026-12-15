import { NextResponse } from "next/server";
import {
  getAuthService,
  getActorFromRequest,
  enableMfaSchema,
  extractRequestMeta,
  assertSameOrigin,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await getActorFromRequest(request);
    const body: unknown = await request.json();
    const parsed = enableMfaSchema.parse(body);
    const meta = extractRequestMeta(request);

    const result = await getAuthService().enableMfa(actor, parsed, meta);

    return NextResponse.json({
      data: {
        mfaEnabled: result.mfaEnabled,
        message: "İki aşamalı doğrulama (MFA) başarıyla etkinleştirildi.",
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

