import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { assertSameOrigin, getActorFromRequest } from "@/lib/auth";
import { parseOptionalJsonBody } from "@/lib/venue";
import { getWaitlistService, handleWaitlistApiError } from "@/lib/waitlist";

export const dynamic = "force-dynamic";

function hasValidCronAuthorization(request: Request): boolean {
  const configuredSecret = process.env["INTERNAL_CRON_SECRET"]?.trim();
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
 * İdempotent & Yeniden Başlatmaya Dayanıklı Bekleme Listesi ve Teklif İşleyicisi.
 * - Sunucu cron/worker: `Authorization: Bearer <INTERNAL_CRON_SECRET>` ile çağırabilir.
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

    const body = await parseOptionalJsonBody(request);
    const result = await getWaitlistService().processWaitlistQueueAuthorized(actor, body, {
      isInternalCron,
    });

    return NextResponse.json({ data: result });
  } catch (error) {
    return handleWaitlistApiError(error);
  }
}
