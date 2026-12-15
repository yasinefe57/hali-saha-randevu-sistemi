import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getAuthService,
  getActorFromRequest,
  extractRequestMeta,
  assertSameOrigin,
  handleAuthApiError,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const sessions = await getAuthService().listMySessions(actor);

    return NextResponse.json({
      data: {
        sessions: sessions.map((s) => ({
          id: s.id,
          deviceName: s.deviceName,
          ipAddress: s.ipAddress,
          lastActiveAt: s.lastActiveAt.toISOString(),
          createdAt: s.createdAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
          isCurrent: s.isCurrent,
        })),
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await getActorFromRequest(request);
    const meta = extractRequestMeta(request);
    const url = new URL(request.url);

    const allOthers = url.searchParams.get("allOthers") === "true";
    if (allOthers) {
      const res = await getAuthService().revokeOtherSessions(actor, meta);
      return NextResponse.json({
        data: {
          revokedCount: res.revokedCount,
          message: "Diğer cihazlardaki aktif oturumlarınız sonlandırıldı.",
        },
      });
    }

    const sessionId = z
      .string()
      .uuid("Geçerli bir oturum kimliği belirtilmelidir.")
      .parse(url.searchParams.get("sessionId"));

    await getAuthService().revokeMySession(actor, sessionId, meta);
    return NextResponse.json({
      data: {
        revoked: true,
        message: "Belirtilen oturum sonlandırıldı.",
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

