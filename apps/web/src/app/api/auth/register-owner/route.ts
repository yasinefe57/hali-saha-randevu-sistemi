import { NextResponse } from "next/server";
import {
  getAuthService,
  registerOwnerSchema,
  extractRequestMeta,
  assertSameOrigin,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = registerOwnerSchema.parse(body);
    const meta = extractRequestMeta(request);

    const result = await getAuthService().registerOwner(parsed, meta);

    return NextResponse.json(
      {
        data: {
          userId: result.userId,
          tenantId: result.tenantId,
          tenantSlug: result.tenantSlug,
          verificationChannel: result.verificationChannel,
          expiresAt: result.expiresAt.toISOString(),
          ...(result.devOtpCode ? { devOtpCode: result.devOtpCode } : {}),
          message:
            result.verificationChannel === "PHONE"
              ? "İşletme hesabınız oluşturuldu. Telefonunuza gönderilen doğrulama kodunu onayladıktan sonra İşletme Paneliniz kullanıma hazır olacaktır."
              : "İşletme hesabınız oluşturuldu. E-posta adresinize gönderilen doğrulama kodunu onayladıktan sonra İşletme Paneliniz kullanıma hazır olacaktır.",
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return handleAuthApiError(error);
  }
}
