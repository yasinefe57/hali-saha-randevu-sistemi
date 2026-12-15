import { NextResponse } from "next/server";
import {
  getAuthService,
  getActorFromRequest,
  createInvitationSchema,
  extractRequestMeta,
  assertSameOrigin,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await getActorFromRequest(request);
    const body: unknown = await request.json();
    const parsed = createInvitationSchema.parse(body);
    const meta = extractRequestMeta(request);

    const invitation = await getAuthService().createInvitation(actor, parsed, meta);

    return NextResponse.json(
      {
        data: {
          invitationId: invitation.invitationId,
          tenantId: invitation.tenantId,
          role: invitation.role,
          expiresAt: invitation.expiresAt.toISOString(),
          message: "Davet bağlantısı başarıyla oluşturuldu ve alıcıya iletildi.",
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return handleAuthApiError(error);
  }
}

