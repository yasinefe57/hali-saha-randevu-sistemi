import { NextResponse } from "next/server";
import {
  getAuthService,
  acceptInvitationSchema,
  extractRequestMeta,
  assertSameOrigin,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body: unknown = await request.json();
    const parsed = acceptInvitationSchema.parse(body);
    const meta = extractRequestMeta(request);

    const accepted = await getAuthService().acceptInvitation(parsed, meta);

    return NextResponse.json({
      data: {
        userId: accepted.userId,
        tenantId: accepted.tenantId,
        role: accepted.role,
        message: "Davet kabul edildi ve işletme yetkiniz tanımlandı.",
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

