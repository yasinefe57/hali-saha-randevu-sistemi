import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { assertSameOrigin, extractRequestMeta, getActorFromRequest } from "@/lib/auth";
import { parseOptionalJsonBody } from "@/lib/venue";
import { getPaymentService, handlePaymentApiError } from "@/lib/payment";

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
 * Ödeme sağlayıcısı ile günlük/anlık uzlaştırma (reconciliation) ucu.
 * - Cron (INTERNAL_CRON_SECRET), Platform Yöneticisi veya ilgili İşletme Yöneticisi (OWNER) çağırabilir.
 */
export async function POST(request: Request) {
  try {
    const isInternalCron = hasValidCronAuthorization(request);
    const actor = isInternalCron ? null : await getActorFromRequest(request);
    if (!isInternalCron) {
      assertSameOrigin(request);
    }

    const { ipAddress } = extractRequestMeta(request);
    const body = await parseOptionalJsonBody(request);
    const summary = await getPaymentService().reconcilePayments(actor, body, {
      isInternalCron,
      ipAddress,
    });

    return NextResponse.json({ data: summary });
  } catch (error) {
    return handlePaymentApiError(error);
  }
}
