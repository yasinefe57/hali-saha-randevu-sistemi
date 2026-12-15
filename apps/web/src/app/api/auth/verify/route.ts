import { NextResponse } from "next/server";
import {
  getAuthService,
  verifyContactSchema,
  extractRequestMeta,
  assertSameOrigin,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = verifyContactSchema.parse(body);
    const meta = extractRequestMeta(request);

    const result = await getAuthService().verifyContact(parsed, meta);

    return NextResponse.json({
      data: {
        verified: result.verified,
        channel: result.channel,
        message: "Doğrulama işlemi başarıyla tamamlandı.",
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

