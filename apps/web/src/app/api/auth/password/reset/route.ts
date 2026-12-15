import { NextResponse } from "next/server";
import {
  getAuthService,
  resetPasswordSchema,
  extractRequestMeta,
  assertSameOrigin,
  clearSessionCookie,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = resetPasswordSchema.parse(body);
    const meta = extractRequestMeta(request);

    await getAuthService().resetPassword(parsed, meta);

    const response = NextResponse.json({
      data: {
        message:
          "Parolanız başarıyla güncellendi ve mevcut oturumlarınız güvenlik nedeniyle sonlandırıldı.",
      },
    });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return handleAuthApiError(error);
  }
}

