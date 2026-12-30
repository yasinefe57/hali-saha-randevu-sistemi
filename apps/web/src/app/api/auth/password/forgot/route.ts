import { NextResponse } from "next/server";
import {
  getAuthService,
  forgotPasswordSchema,
  extractRequestMeta,
  assertSameOrigin,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = forgotPasswordSchema.parse(body);
    const meta = extractRequestMeta(request);

    const result = await getAuthService().requestPasswordReset(parsed, meta);

    return NextResponse.json({
      data: {
        channel: result.channel,
        expiresAt: result.expiresAt.toISOString(),
        ...(result.devOtpCode ? { devOtpCode: result.devOtpCode } : {}),
        message:
          result.channel === "PHONE"
            ? "Eğer bu telefon numarası sistemimizde kayıtlıysa, 6 haneli parola sıfırlama kodu SMS ile gönderilmiştir."
            : "Eğer bu e-posta adresi sistemimizde kayıtlıysa, parola sıfırlama kodu gönderilmiştir.",
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

