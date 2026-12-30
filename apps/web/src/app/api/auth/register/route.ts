import { NextResponse } from "next/server";
import {
  getAuthService,
  registerCustomerSchema,
  extractRequestMeta,
  assertSameOrigin,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = registerCustomerSchema.parse(body);
    const meta = extractRequestMeta(request);

    const result = await getAuthService().registerCustomer(parsed, meta);

    return NextResponse.json(
      {
        data: {
          userId: result.userId,
          verificationChannel: result.verificationChannel,
          expiresAt: result.expiresAt.toISOString(),
          ...(result.devOtpCode ? { devOtpCode: result.devOtpCode } : {}),
          message:
            result.verificationChannel === "PHONE"
              ? "Kaydınız oluşturuldu. Telefonunuza gönderilen doğrulama kodunu onaylayın."
              : "Kaydınız oluşturuldu. E-posta adresinize gönderilen doğrulama kodunu onaylayın.",
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return handleAuthApiError(error);
  }
}

