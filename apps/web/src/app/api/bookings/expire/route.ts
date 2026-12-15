import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { assertSameOrigin, getActorFromRequest } from "@/lib/auth";
import { handleVenueApiError, parseOptionalJsonBody } from "@/lib/venue";
import { expireBookingsRequestSchema, getBookingService } from "@/lib/booking";

export const dynamic = "force-dynamic";

function hasValidCronAuthorization(request: Request): boolean {
  const configuredSecret = process.env.INTERNAL_CRON_SECRET?.trim();
  if (!configuredSecret) return false;

  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;

  const provided = authHeader.slice("Bearer ".length).trim();
  const expectedBuf = Buffer.from(configuredSecret, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");

  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * İdempotent Süre Aşımı Temizleme Ucu (HOLD & DEPOSIT_PENDING).
 * - Sunucu cron/scheduler: `Authorization: Bearer <INTERNAL_CRON_SECRET>` ile çağırabilir.
 * - Platform Yöneticisi: tüm işletmeler veya belirli `tenantId` için çağırabilir.
 * - İşletme Yöneticisi / Personeli: yalnızca kendi `tenantId`'si için çağırabilir.
 */
export async function POST(request: Request) {
  try {
    const isInternalCron = hasValidCronAuthorization(request);
    const actor = isInternalCron ? null : await getActorFromRequest(request);
    if (!isInternalCron) {
      assertSameOrigin(request);
    }

    const rawBody = await parseOptionalJsonBody(request);
    const parsed = expireBookingsRequestSchema.parse(rawBody ?? {});

    const result = await getBookingService().expireStaleBookingsAuthorized(actor, {
      isInternalCron,
      ...(parsed.tenantId ? { tenantId: parsed.tenantId } : {}),
    });

    return NextResponse.json({ data: result });
  } catch (error) {
    return handleVenueApiError(error);
  }
}
