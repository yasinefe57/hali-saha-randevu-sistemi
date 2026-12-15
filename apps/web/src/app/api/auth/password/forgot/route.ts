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

    await getAuthService().requestPasswordReset(parsed, meta);

    return NextResponse.json({
      data: {
        message:
          "Eğer bu e-posta adresi sistemimizde kayıtlıysa, parola sıfırlama bağlantısı gönderilmiştir.",
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

