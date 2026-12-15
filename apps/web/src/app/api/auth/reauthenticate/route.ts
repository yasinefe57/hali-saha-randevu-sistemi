import { NextResponse } from "next/server";
import {
  getAuthService,
  getActorFromRequest,
  reauthenticateSchema,
  extractRequestMeta,
  assertSameOrigin,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await getActorFromRequest(request);
    const body: unknown = await request.json();
    const parsed = reauthenticateSchema.parse(body);
    const meta = extractRequestMeta(request);

    const result = await getAuthService().reauthenticate(actor, parsed, meta);

    return NextResponse.json({
      data: {
        reauthenticatedAt: result.reauthenticatedAt.toISOString(),
        message: "Kimliğiniz yeniden doğrulandı.",
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

