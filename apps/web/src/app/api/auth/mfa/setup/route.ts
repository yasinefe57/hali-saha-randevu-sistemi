import { NextResponse } from "next/server";
import {
  getAuthService,
  getActorFromRequest,
  extractRequestMeta,
  assertSameOrigin,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await getActorFromRequest(request);
    const meta = extractRequestMeta(request);

    const setupData = await getAuthService().setupMfa(actor, meta);

    return NextResponse.json({
      data: {
        secret: setupData.secret,
        otpauthUri: setupData.otpauthUri,
        message:
          "Authenticator uygulamanıza anahtarı ekledikten sonra 6 haneli doğrulama koduyla etkinleştirin.",
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

