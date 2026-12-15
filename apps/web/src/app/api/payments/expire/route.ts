import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { assertSameOrigin, getActorFromRequest } from "@/lib/auth";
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
 * Kapora süresi dolan rezervasyonları ve bekleyen kapora/deneme kayıtlarını
 * atomik ve idempotent olarak sonlandıran kuyruk/cron ucu.
 */
export async function POST(request: Request) {
  try {
    const isInternalCron = hasValidCronAuthorization(request);
    const actor = isInternalCron ? null : await getActorFromRequest(request);
    if (!isInternalCron) {
      assertSameOrigin(request);
    }

    const body = await parseOptionalJsonBody(request);
    const result = await getPaymentService().expireUnpaidDepositsAuthorized(actor, body, {
      isInternalCron,
    });

    return NextResponse.json({ data: result });
  } catch (error) {
    return handlePaymentApiError(error);
  }
}
