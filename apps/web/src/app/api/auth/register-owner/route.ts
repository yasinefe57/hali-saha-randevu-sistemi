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
          message:
            result.verificationChannel === "PHONE"
              ? "İşletme başvurunuz alındı. Telefonunuza gönderilen doğrulama kodunu onaylayın; işletmeniz Platform Yöneticisi onayından sonra aktif edilecektir."
              : "İşletme başvurunuz alındı. E-posta adresinize gönderilen doğrulama kodunu onaylayın; işletmeniz Platform Yöneticisi onayından sonra aktif edilecektir.",
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return handleAuthApiError(error);
  }
}
