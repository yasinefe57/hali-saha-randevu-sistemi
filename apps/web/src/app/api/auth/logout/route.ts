import { NextResponse } from "next/server";
import {
  getAuthService,
  extractSessionToken,
  extractRequestMeta,
  assertSameOrigin,
  clearSessionCookie,
  handleAuthApiError,
} from "@/lib/auth";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const token = extractSessionToken(request);
    const meta = extractRequestMeta(request);

    await getAuthService().logout(token, meta);

    const response = NextResponse.json({
      data: { message: "Oturumunuz güvenli bir şekilde sonlandırıldı." },
    });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return handleAuthApiError(error);
  }
}

