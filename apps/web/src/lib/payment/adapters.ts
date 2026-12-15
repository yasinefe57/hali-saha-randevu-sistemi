import crypto from "node:crypto";
import { findForbiddenCardField } from "@halisaha/database";
import { PaymentError } from "./errors";
import { webhookPayloadSchema, type PaymentProviderName } from "./schemas";

export interface HostedCheckoutInput {
  attemptId: string;
  bookingId: string;
  tenantId: string;
  amountInCents: number;
  currency: "TRY";
  customerEmail: string;
  customerFullName: string;
  description: string;
  returnUrl: string;
  expiresAt: Date;
  idempotencyKey: string;
}

export interface HostedCheckoutSession {
  provider: PaymentProviderName;
  providerTxId: string;
  checkoutUrl: string;
  expiresAt: Date;
  rawMetadata: Record<string, unknown>;
}

export type NormalizedWebhookEventType =
  | "payment.succeeded"
  | "payment.failed"
  | "payment.cancelled"
  | "payment.refunded";

export interface VerifiedWebhookEvent {
  provider: PaymentProviderName;
  eventId: string;
  eventType: NormalizedWebhookEventType;
  providerTxId: string;
  attemptId?: string | undefined;
  amountInCents: number;
  failureReason?: string | undefined;
  occurredAt: Date;
  payloadHash: string;
  rawPayload: Record<string, unknown>;
}

export interface ProviderPaymentStatusResult {
  provider: PaymentProviderName;
  providerTxId: string;
  status: "PENDING" | "SUCCESS" | "FAILED" | "CANCELLED" | "REFUNDED";
  amountInCents: number;
  paidAt?: Date | undefined;
  failureReason?: string | undefined;
}

export interface ProviderRefundInput {
  providerTxId: string;
  amountInCents: number;
  reason: string;
  idempotencyKey: string;
}

export interface ProviderRefundResult {
  provider: PaymentProviderName;
  providerRefundId: string;
  status: "REFUNDED";
  refundedAmountInCents: number;
  refundedAt: Date;
}

/**
 * Sağlayıcıdan bağımsız Ödeme Adapter Sözleşmesi (Faz 6).
 * İş mantığı hiçbir zaman doğrudan Iyzico / PayTR / Mock detaylarına bağlanmaz.
 */
export interface PaymentProviderAdapter {
  readonly providerName: PaymentProviderName;
  createHostedCheckout(input: HostedCheckoutInput): Promise<HostedCheckoutSession>;
  verifyWebhook(params: {
    rawBody: string;
    headers: Headers;
    now: Date;
  }): VerifiedWebhookEvent;
  queryPaymentStatus(providerTxId: string): Promise<ProviderPaymentStatusResult>;
  refundPayment(input: ProviderRefundInput): Promise<ProviderRefundResult>;
}

const MAX_WEBHOOK_AGE_SECONDS = 300; // 5 dakikalık replay saldırısı penceresi

function getWebhookSecretForProvider(provider: PaymentProviderName): string {
  const configured = process.env["PAYMENT_WEBHOOK_SECRET"]?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env["NODE_ENV"] === "production") {
    throw new PaymentError(
      "PROVIDER_NOT_CONFIGURED",
      `${provider} webhook gizli anahtarı (PAYMENT_WEBHOOK_SECRET) üretim ortamında tanımlı değil.`,
      500
    );
  }
  return `dev-sandbox-${provider}-webhook-secret-key-2026`;
}

export function computeHmacWebhookSignature(
  secret: string,
  timestampSeconds: string,
  rawBody: string
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestampSeconds}.${rawBody}`, "utf8")
    .digest("hex");
}

function verifySignedWebhookBase(params: {
  provider: PaymentProviderName;
  rawBody: string;
  headers: Headers;
  now: Date;
  secret: string;
}): VerifiedWebhookEvent {
  const sourceHeader = params.headers.get("x-payment-provider")?.trim().toLowerCase();
  if (sourceHeader && sourceHeader !== params.provider) {
    throw new PaymentError(
      "WEBHOOK_SOURCE_INVALID",
      "Webhook kaynak sağlayıcı başlığı beklenen sağlayıcı ile eşleşmiyor.",
      401
    );
  }

  const timestampHeader = params.headers.get("x-payment-timestamp")?.trim();
  const signatureHeader = params.headers.get("x-payment-signature")?.trim();

  if (!timestampHeader || !signatureHeader) {
    throw new PaymentError(
      "WEBHOOK_SIGNATURE_INVALID",
      "Webhook imza veya zaman damgası başlıkları eksik.",
      401
    );
  }

  const timestampSec = Number(timestampHeader);
  if (!Number.isFinite(timestampSec) || !Number.isInteger(timestampSec)) {
    throw new PaymentError(
      "WEBHOOK_TIMESTAMP_EXPIRED",
      "Geçersiz webhook zaman damgası.",
      401
    );
  }

  const nowSec = Math.floor(params.now.getTime() / 1000);
  if (Math.abs(nowSec - timestampSec) > MAX_WEBHOOK_AGE_SECONDS) {
    throw new PaymentError(
      "WEBHOOK_TIMESTAMP_EXPIRED",
      "Webhook zaman damgası izin verilen güvenlik penceresi dışında (replay koruması).",
      401
    );
  }

  const expectedSignature = computeHmacWebhookSignature(
    params.secret,
    timestampHeader,
    params.rawBody
  );

  const expectedBuf = Buffer.from(expectedSignature, "utf8");
  const providedBuf = Buffer.from(signatureHeader, "utf8");
  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    throw new PaymentError(
      "WEBHOOK_SIGNATURE_INVALID",
      "Webhook HMAC imzası doğrulanamadı.",
      401
    );
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(params.rawBody);
  } catch {
    throw new PaymentError("VALIDATION_ERROR", "Webhook gövdesi geçerli JSON olmalıdır.", 400);
  }

  const forbiddenField = findForbiddenCardField(jsonBody);
  if (forbiddenField) {
    throw new PaymentError(
      "CARD_DATA_FORBIDDEN",
      `PCI-DSS ihlali: Webhook yükünde ham kart alanı (${forbiddenField}) kabul edilmez.`,
      400
    );
  }

  const parsed = webhookPayloadSchema.parse(jsonBody);
  const payloadHash = crypto.createHash("sha256").update(params.rawBody, "utf8").digest("hex");

  return {
    provider: params.provider,
    eventId: parsed.eventId,
    eventType: parsed.eventType,
    providerTxId: parsed.providerTxId,
    attemptId: parsed.attemptId,
    amountInCents: parsed.amountInCents,
    failureReason: parsed.failureReason,
    occurredAt: parsed.occurredAt ? new Date(parsed.occurredAt) : params.now,
    payloadHash,
    rawPayload: jsonBody as Record<string, unknown>,
  };
}

interface MockProviderTxState {
  providerTxId: string;
  attemptId: string;
  bookingId: string;
  amountInCents: number;
  status: "PENDING" | "SUCCESS" | "FAILED" | "CANCELLED" | "REFUNDED";
  paidAt?: Date | undefined;
  failureReason?: string | undefined;
  refundId?: string | undefined;
}

/**
 * Geliştirme, test ve sandbox ortamları için Hosted Checkout destekli Mock Ödeme Adapter'ı.
 * Gerçek kart verisi almaz; hosted checkout sayfası + HMAC imzalı webhook + uzlaştırma sorgusu simüle eder.
 */
export class MockHostedPaymentAdapter implements PaymentProviderAdapter {
  public readonly providerName: PaymentProviderName = "mock";
  private readonly ledger = new Map<string, MockProviderTxState>();
  private readonly webhookSecretOverride?: string | undefined;

  constructor(webhookSecret?: string) {
    this.webhookSecretOverride = webhookSecret;
  }

  public getWebhookSecret(): string {
    return this.webhookSecretOverride ?? getWebhookSecretForProvider("mock");
  }

  public signWebhook(rawBody: string, now: Date): {
    signature: string;
    timestamp: string;
    headers: Headers;
  } {
    const timestamp = String(Math.floor(now.getTime() / 1000));
    const signature = computeHmacWebhookSignature(this.getWebhookSecret(), timestamp, rawBody);
    const headers = new Headers({
      "content-type": "application/json",
      "x-payment-provider": "mock",
      "x-payment-timestamp": timestamp,
      "x-payment-signature": signature,
    });
    return { signature, timestamp, headers };
  }

  async createHostedCheckout(input: HostedCheckoutInput): Promise<HostedCheckoutSession> {
    const providerTxId = `mock_tx_${crypto.randomBytes(8).toString("hex")}`;
    const checkoutToken = crypto.randomBytes(16).toString("hex");

    this.ledger.set(providerTxId, {
      providerTxId,
      attemptId: input.attemptId,
      bookingId: input.bookingId,
      amountInCents: input.amountInCents,
      status: "PENDING",
    });

    const params = new URLSearchParams({
      attemptId: input.attemptId,
      bookingId: input.bookingId,
      providerTxId,
      token: checkoutToken,
    });

    return {
      provider: "mock",
      providerTxId,
      checkoutUrl: `/odeme/checkout?${params.toString()}`,
      expiresAt: input.expiresAt,
      rawMetadata: {
        mode: "hosted_sandbox",
        tokenPreview: `${checkoutToken.slice(0, 6)}...`,
        returnUrl: input.returnUrl,
      },
    };
  }

  public setMockTransactionStatus(
    providerTxId: string,
    status: "PENDING" | "SUCCESS" | "FAILED" | "CANCELLED" | "REFUNDED",
    options?: {
      amountInCents?: number | undefined;
      paidAt?: Date | undefined;
      failureReason?: string | undefined;
    }
  ): void {
    const existing = this.ledger.get(providerTxId);
    if (existing) {
      existing.status = status;
      if (options?.paidAt !== undefined) existing.paidAt = options.paidAt;
      if (options?.failureReason !== undefined) existing.failureReason = options.failureReason;
      return;
    }

    this.ledger.set(providerTxId, {
      providerTxId,
      attemptId: "",
      bookingId: "",
      amountInCents: options?.amountInCents ?? 0,
      status,
      paidAt: options?.paidAt,
      failureReason: options?.failureReason,
    });
  }

  verifyWebhook(params: {
    rawBody: string;
    headers: Headers;
    now: Date;
  }): VerifiedWebhookEvent {
    return verifySignedWebhookBase({
      provider: "mock",
      rawBody: params.rawBody,
      headers: params.headers,
      now: params.now,
      secret: this.getWebhookSecret(),
    });
  }

  async queryPaymentStatus(providerTxId: string): Promise<ProviderPaymentStatusResult> {
    const record = this.ledger.get(providerTxId);
    if (!record) {
      return {
        provider: "mock",
        providerTxId,
        status: "FAILED",
        amountInCents: 0,
        failureReason: "Sağlayıcı kayıtlarında işlem bulunamadı.",
      };
    }

    return {
      provider: "mock",
      providerTxId: record.providerTxId,
      status: record.status,
      amountInCents: record.amountInCents,
      paidAt: record.paidAt,
      failureReason: record.failureReason,
    };
  }

  async refundPayment(input: ProviderRefundInput): Promise<ProviderRefundResult> {
    const existing = this.ledger.get(input.providerTxId);
    if (existing) {
      existing.status = "REFUNDED";
      existing.refundId = existing.refundId ?? `mock_ref_${crypto.randomBytes(6).toString("hex")}`;
    }
    return {
      provider: "mock",
      providerRefundId: existing?.refundId ?? `mock_ref_${crypto.randomBytes(6).toString("hex")}`,
      status: "REFUNDED",
      refundedAmountInCents: input.amountInCents,
      refundedAt: new Date(),
    };
  }
}

/**
 * Iyzico Resmi Hosted Checkout Form Adapter İskeleti.
 * Canlı API anahtarları olmadan gerçek ödeme çağrısı başlatmaz; webhook doğrulamasını HMAC ile uygular.
 */
export class IyzicoPaymentAdapter implements PaymentProviderAdapter {
  public readonly providerName: PaymentProviderName = "iyzico";

  async createHostedCheckout(_input: HostedCheckoutInput): Promise<HostedCheckoutSession> {
    if (!process.env["PAYMENT_API_KEY"] || !process.env["PAYMENT_SECRET_KEY"]) {
      throw new PaymentError(
        "PROVIDER_NOT_CONFIGURED",
        "Iyzico API anahtarları tanımlı değil. Geliştirme/test ortamında PAYMENT_PROVIDER=mock kullanın.",
        503
      );
    }
    throw new PaymentError(
      "PROVIDER_NOT_CONFIGURED",
      "Iyzico canlı hosted checkout entegrasyonu staging/production gizli anahtarları ve onay sonrası etkinleştirilir.",
      503
    );
  }

  verifyWebhook(params: {
    rawBody: string;
    headers: Headers;
    now: Date;
  }): VerifiedWebhookEvent {
    return verifySignedWebhookBase({
      provider: "iyzico",
      rawBody: params.rawBody,
      headers: params.headers,
      now: params.now,
      secret: getWebhookSecretForProvider("iyzico"),
    });
  }

  async queryPaymentStatus(_providerTxId: string): Promise<ProviderPaymentStatusResult> {
    throw new PaymentError(
      "PROVIDER_NOT_CONFIGURED",
      "Iyzico sunucu sorgusu yalnızca yapılandırılmış staging/production ortamında çalışır.",
      503
    );
  }

  async refundPayment(_input: ProviderRefundInput): Promise<ProviderRefundResult> {
    throw new PaymentError(
      "PROVIDER_NOT_CONFIGURED",
      "Iyzico iade API'si yalnızca yapılandırılmış staging/production ortamında çalışır.",
      503
    );
  }
}

/**
 * PayTR iFrame / Hosted Checkout Adapter İskeleti.
 */
export class PaytrPaymentAdapter implements PaymentProviderAdapter {
  public readonly providerName: PaymentProviderName = "paytr";

  async createHostedCheckout(_input: HostedCheckoutInput): Promise<HostedCheckoutSession> {
    if (!process.env["PAYMENT_API_KEY"] || !process.env["PAYMENT_SECRET_KEY"]) {
      throw new PaymentError(
        "PROVIDER_NOT_CONFIGURED",
        "PayTR API anahtarları tanımlı değil. Geliştirme/test ortamında PAYMENT_PROVIDER=mock kullanın.",
        503
      );
    }
    throw new PaymentError(
      "PROVIDER_NOT_CONFIGURED",
      "PayTR canlı iFrame entegrasyonu staging/production gizli anahtarları ve onay sonrası etkinleştirilir.",
      503
    );
  }

  verifyWebhook(params: {
    rawBody: string;
    headers: Headers;
    now: Date;
  }): VerifiedWebhookEvent {
    return verifySignedWebhookBase({
      provider: "paytr",
      rawBody: params.rawBody,
      headers: params.headers,
      now: params.now,
      secret: getWebhookSecretForProvider("paytr"),
    });
  }

  async queryPaymentStatus(_providerTxId: string): Promise<ProviderPaymentStatusResult> {
    throw new PaymentError(
      "PROVIDER_NOT_CONFIGURED",
      "PayTR sunucu sorgusu yalnızca yapılandırılmış staging/production ortamında çalışır.",
      503
    );
  }

  async refundPayment(_input: ProviderRefundInput): Promise<ProviderRefundResult> {
    throw new PaymentError(
      "PROVIDER_NOT_CONFIGURED",
      "PayTR iade API'si yalnızca yapılandırılmış staging/production ortamında çalışır.",
      503
    );
  }
}

export class PaymentAdapterRegistry {
  private readonly adapters = new Map<PaymentProviderName, PaymentProviderAdapter>();

  constructor(initialAdapters?: PaymentProviderAdapter[]) {
    const defaults: PaymentProviderAdapter[] = initialAdapters ?? [
      new MockHostedPaymentAdapter(),
      new IyzicoPaymentAdapter(),
      new PaytrPaymentAdapter(),
    ];
    for (const adapter of defaults) {
      this.adapters.set(adapter.providerName, adapter);
    }
  }

  get(provider?: PaymentProviderName): PaymentProviderAdapter {
    const configuredDefault = (process.env["PAYMENT_PROVIDER"] ?? "mock").toLowerCase();
    const effectiveName: PaymentProviderName =
      provider ??
      (configuredDefault === "iyzico" || configuredDefault === "paytr"
        ? configuredDefault
        : "mock");

    const adapter = this.adapters.get(effectiveName);
    if (!adapter) {
      throw new PaymentError(
        "PROVIDER_NOT_CONFIGURED",
        `Desteklenmeyen ödeme sağlayıcısı: ${effectiveName}`,
        400
      );
    }
    return adapter;
  }

  register(adapter: PaymentProviderAdapter): void {
    this.adapters.set(adapter.providerName, adapter);
  }
}
