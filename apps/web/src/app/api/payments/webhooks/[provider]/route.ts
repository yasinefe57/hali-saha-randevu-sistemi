import { NextResponse } from "next/server";
import { extractRequestMeta } from "@/lib/auth";
import { getPaymentService, handlePaymentApiError } from "@/lib/payment";

export const dynamic = "force-dynamic";

/**
 * Ödeme Sağlayıcısı Webhook Ucu (mock | iyzico | paytr).
 * - Tarayıcı çerezi veya Same-Origin kullanmaz; yalnızca HMAC-SHA256 imza,
 *   zaman damgası (replay koruması) ve kaynak sağlayıcı doğrulaması ile kabul edilir.
 * - Aynı eventId birden fazla kez gelse de idempotent olarak tek kez işlenir.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider } = await context.params;
    const rawBody = await request.text();
    const { ipAddress } = extractRequestMeta(request);

    const result = await getPaymentService().handleProviderWebhook(
      provider,
      rawBody,
      request.headers,
      ipAddress
    );

    return NextResponse.json({ data: result }, { status: 200 });
  } catch (error) {
    return handlePaymentApiError(error);
  }
}
