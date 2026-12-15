import crypto from "node:crypto";
import {
  AuditAction,
  BOOKING_STATUS_LABELS,
  BookingStatus,
  PAYMENT_STATUS_LABELS,
  PaymentStatus,
  assertTenantOwnership,
  evaluateDepositRefundEligibility,
  findForbiddenCardField,
  getLocalDateTimeParts,
  isBookingLeaseExpired,
  sanitizePaymentPayloadForStorage,
} from "@halisaha/database";
import { logger } from "@halisaha/shared";
import {
  assertUserResourceOwnership,
  requireAuthenticated,
  requireCustomerPermission,
  requirePlatformPermission,
  requireTenantPermission,
  type AuthenticatedActor,
} from "@/lib/auth";
import { getNotificationService } from "@/lib/notification";
import { getVenueService, type BookingDetailsRecord, type VenueRepository } from "@/lib/venue";
import { getWaitlistService } from "@/lib/waitlist";
import {
  MockHostedPaymentAdapter,
  PaymentAdapterRegistry,
  type PaymentProviderAdapter,
} from "./adapters";
import { PaymentError } from "./errors";
import {
  PrismaPaymentRepository,
  type DepositRecord,
  type PaymentAttemptRecord,
  type PaymentRepository,
} from "./repository";
import {
  expirePaymentsRequestSchema,
  initiateDepositPaymentSchema,
  mockCompleteCheckoutSchema,
  paymentProviderNameSchema,
  reconcilePaymentsRequestSchema,
  refundDepositSchema,
  tenantPaymentsQuerySchema,
  type PaymentProviderName,
} from "./schemas";

export interface SerializedDepositDto {
  id: string;
  bookingId: string;
  tenantId: string;
  amountInCents: number;
  status: PaymentStatus;
  statusLabel: string;
  expiresAt: string;
  paidAt: string | null;
  receiptNumber: string | null;
  refundedAt: string | null;
  refundAmountInCents: number;
  refundReason: string | null;
  createdAt: string;
}

export interface SerializedPaymentAttemptDto {
  id: string;
  bookingId: string;
  depositId: string | null;
  idempotencyKey: string;
  provider: string;
  providerTxId: string | null;
  checkoutUrl: string | null;
  amountInCents: number;
  status: PaymentStatus;
  statusLabel: string;
  errorMessage: string | null;
  reconciledAt: string | null;
  createdAt: string;
}

export interface SerializedReceiptDto {
  bookingId: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  branchName: string;
  pitchName: string;
  customerFullName?: string | undefined;
  businessDate: string;
  localStartTime: string;
  localEndTime: string;
  bookingStatus: BookingStatus;
  bookingStatusLabel: string;
  totalPriceInCents: number;
  depositPriceInCents: number;
  remainingBalanceInCents: number;
  deposit: SerializedDepositDto | null;
  attempts: SerializedPaymentAttemptDto[];
  canRefund: boolean;
  refundPolicyNote: string | null;
}

export interface ReconciliationDiscrepancy {
  attemptId: string;
  bookingId: string;
  tenantId: string;
  provider: string;
  providerTxId: string;
  type: "LATE_PAYMENT_CONFLICT" | "AMOUNT_MISMATCH" | "PROVIDER_QUERY_ERROR";
  message: string;
}

export interface ReconciliationSummary {
  checkedCount: number;
  confirmedCount: number;
  failedCount: number;
  discrepancies: ReconciliationDiscrepancy[];
}

function formatLocalHhMm(dateUtc: Date, timezone: string): string {
  const parts = getLocalDateTimeParts(dateUtc, timezone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function serializeDeposit(d: DepositRecord): SerializedDepositDto {
  return {
    id: d.id,
    bookingId: d.bookingId,
    tenantId: d.tenantId,
    amountInCents: d.amountInCents,
    status: d.status,
    statusLabel: PAYMENT_STATUS_LABELS[d.status],
    expiresAt: d.expiresAt.toISOString(),
    paidAt: d.paidAt ? d.paidAt.toISOString() : null,
    receiptNumber: d.receiptNumber,
    refundedAt: d.refundedAt ? d.refundedAt.toISOString() : null,
    refundAmountInCents: d.refundAmountInCents,
    refundReason: d.refundReason,
    createdAt: d.createdAt.toISOString(),
  };
}

function serializeAttempt(a: PaymentAttemptRecord): SerializedPaymentAttemptDto {
  return {
    id: a.id,
    bookingId: a.bookingId,
    depositId: a.depositId,
    idempotencyKey: a.idempotencyKey,
    provider: a.provider,
    providerTxId: a.providerTxId,
    checkoutUrl: a.checkoutUrl,
    amountInCents: a.amountInCents,
    status: a.status,
    statusLabel: PAYMENT_STATUS_LABELS[a.status],
    errorMessage: a.errorMessage,
    reconciledAt: a.reconciledAt ? a.reconciledAt.toISOString() : null,
    createdAt: a.createdAt.toISOString(),
  };
}

export class PaymentService {
  private readonly paymentRepoOverride?: PaymentRepository | undefined;
  private readonly venueRepoOverride?: VenueRepository | undefined;
  private readonly adapters: PaymentAdapterRegistry;
  private readonly clockOverride?: (() => Date) | undefined;

  constructor(options?: {
    paymentRepo?: PaymentRepository | undefined;
    venueRepo?: VenueRepository | undefined;
    adapters?: PaymentAdapterRegistry | undefined;
    clock?: (() => Date) | undefined;
  }) {
    this.paymentRepoOverride = options?.paymentRepo;
    this.venueRepoOverride = options?.venueRepo;
    this.adapters = options?.adapters ?? new PaymentAdapterRegistry();
    this.clockOverride = options?.clock;
  }

  private get paymentRepo(): PaymentRepository {
    return this.paymentRepoOverride ?? new PrismaPaymentRepository();
  }

  private get venueRepo(): VenueRepository {
    return this.venueRepoOverride ?? getVenueService().getRepository();
  }

  private now(): Date {
    return this.clockOverride ? this.clockOverride() : getVenueService().getNow();
  }

  public getAdapter(provider?: PaymentProviderName): PaymentProviderAdapter {
    return this.adapters.get(provider);
  }

  private buildReceiptDto(
    booking: BookingDetailsRecord,
    deposit: DepositRecord | null,
    attempts: PaymentAttemptRecord[],
    nowUtc: Date,
    isAdminView: boolean
  ): SerializedReceiptDto {
    const tz = booking.tenantTimezone || "Europe/Istanbul";
    const depositPaid = deposit?.status === PaymentStatus.SUCCESS;
    const remainingBalanceInCents = depositPaid
      ? Math.max(0, booking.totalPriceInCents - deposit.amountInCents)
      : booking.totalPriceInCents;

    let canRefund = false;
    let refundPolicyNote: string | null = null;
    if (deposit) {
      const eligibility = evaluateDepositRefundEligibility({
        bookingStatus: booking.status,
        businessDate: booking.businessDate,
        startTimeUtc: booking.startTime,
        depositStatus: deposit.status,
        depositAmountInCents: deposit.amountInCents,
        nowUtc,
        timezone: tz,
        isAdminOverride: isAdminView,
      });
      canRefund = eligibility.eligible;
      refundPolicyNote = eligibility.eligible ? eligibility.policyNote : eligibility.reason;
    }

    return {
      bookingId: booking.id,
      tenantId: booking.tenantId,
      tenantName: booking.tenantName,
      tenantSlug: booking.tenantSlug,
      branchName: booking.branchName,
      pitchName: booking.pitchName,
      ...(isAdminView && booking.userFullName ? { customerFullName: booking.userFullName } : {}),
      businessDate: booking.businessDate,
      localStartTime: formatLocalHhMm(booking.startTime, tz),
      localEndTime: formatLocalHhMm(booking.endTime, tz),
      bookingStatus: booking.status,
      bookingStatusLabel: BOOKING_STATUS_LABELS[booking.status],
      totalPriceInCents: booking.totalPriceInCents,
      depositPriceInCents: booking.depositPriceInCents,
      remainingBalanceInCents,
      deposit: deposit ? serializeDeposit(deposit) : null,
      attempts: attempts.map(serializeAttempt),
      canRefund,
      refundPolicyNote,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. KAPORA ÖDEME BAŞLATMA (HOSTED CHECKOUT / PCI-DSS KORUMALI)
  // ---------------------------------------------------------------------------

  async initiateDepositPayment(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<{
    deposit: SerializedDepositDto;
    attempt: SerializedPaymentAttemptDto;
    checkoutUrl: string;
    provider: string;
    expiresAt: string;
  }> {
    const authed = requireCustomerPermission(actor, "customer:bookings:own");

    // PCI-DSS Koruması: Ham kart verisi içeren hiçbir istek kabul edilmez!
    const forbiddenField = findForbiddenCardField(rawInput);
    if (forbiddenField) {
      throw new PaymentError(
        "CARD_DATA_FORBIDDEN",
        `PCI-DSS güvenlik kuralı: Kart verileri (${forbiddenField}) sunucumuza gönderilemez. Yalnızca resmi Hosted Checkout akışını kullanınız.`,
        400
      );
    }

    const parsed = initiateDepositPaymentSchema.parse(rawInput);
    const effectiveNow = nowOverride ?? this.now();

    let booking = await this.venueRepo.getBookingDetailsById(parsed.bookingId);
    if (!booking) {
      throw new PaymentError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }
    assertUserResourceOwnership(authed, booking);

    // Süresi dolmuşsa atomik olarak düşür ve 409 dön
    if (isBookingLeaseExpired(booking, effectiveNow)) {
      await this.expireUnpaidDeposits(effectiveNow, booking.tenantId);
      throw new PaymentError(
        "PAYMENT_EXPIRED",
        "Rezervasyon kilidi veya kapora ödeme süresi dolmuştur. Lütfen takvimden yeniden saat seçiniz.",
        409
      );
    }

    if (booking.status === BookingStatus.CONFIRMED) {
      throw new PaymentError(
        "PAYMENT_ALREADY_PAID",
        "Bu rezervasyonun kaporası zaten ödenmiş ve rezervasyon kesinleşmiştir.",
        409
      );
    }

    // Müşteri henüz HOLD aşamasındaysa atomik olarak DEPOSIT_PENDING (Revize) durumuna geçir
    if (booking.status === BookingStatus.HOLD) {
      const tenant = await this.venueRepo.getTenantById(booking.tenantId);
      const depositLimitMinutes = tenant?.depositTimeLimitMinutes ?? 15;
      const depositExpiresAt = new Date(effectiveNow.getTime() + depositLimitMinutes * 60 * 1000);

      await this.venueRepo.transitionBookingStatusAtomic({
        bookingId: booking.id,
        expectedFromStatuses: [BookingStatus.HOLD],
        toStatus: BookingStatus.DEPOSIT_PENDING,
        actorId: authed.userId,
        reason: "Kapora ödeme adımı başlatıldı; rezervasyon Revize (DEPOSIT_PENDING) durumuna geçti",
        metadata: JSON.stringify({ depositTimeLimitMinutes: depositLimitMinutes }),
        now: effectiveNow,
        rejectIfLeaseExpired: true,
        holdExpiresAt: null,
        depositExpiresAt,
      });

      const refreshed = await this.venueRepo.getBookingDetailsById(booking.id);
      if (!refreshed) {
        throw new PaymentError("NOT_FOUND", "Rezervasyon okunamadı.", 404);
      }
      booking = refreshed;
    }

    if (booking.status !== BookingStatus.DEPOSIT_PENDING) {
      throw new PaymentError(
        "PAYMENT_NOT_ALLOWED",
        `Bu rezervasyon (${BOOKING_STATUS_LABELS[booking.status]}) durumunda olduğu için kapora ödemesi başlatılamaz.`,
        409
      );
    }

    const depositExpiresAt =
      booking.depositExpiresAt ?? new Date(effectiveNow.getTime() + 15 * 60 * 1000);

    const deposit = await this.paymentRepo.upsertPendingDeposit({
      tenantId: booking.tenantId,
      bookingId: booking.id,
      amountInCents: booking.depositPriceInCents,
      expiresAt: depositExpiresAt,
      now: effectiveNow,
    });

    if (deposit.status === PaymentStatus.SUCCESS) {
      throw new PaymentError(
        "PAYMENT_ALREADY_PAID",
        "Bu rezervasyonun kapora ödemesi zaten tamamlanmıştır.",
        409
      );
    }

    const idempotencyKey =
      parsed.idempotencyKey ?? `dep_${booking.id}_${crypto.randomBytes(6).toString("hex")}`;

    // Aynı idempotencyKey ile daha önce PENDING deneme açıldıysa mevcut hosted checkout oturumunu dön
    const existingAttempt = await this.paymentRepo.getAttemptByIdempotencyKey(idempotencyKey);
    if (existingAttempt) {
      if (existingAttempt.bookingId !== booking.id) {
        throw new PaymentError(
          "VALIDATION_ERROR",
          "Bu idempotency anahtarı farklı bir rezervasyon için kullanılmıştır.",
          409
        );
      }
      if (existingAttempt.status === PaymentStatus.PENDING && existingAttempt.checkoutUrl) {
        return {
          deposit: serializeDeposit(deposit),
          attempt: serializeAttempt(existingAttempt),
          checkoutUrl: existingAttempt.checkoutUrl,
          provider: existingAttempt.provider,
          expiresAt: deposit.expiresAt.toISOString(),
        };
      }
    }

    const adapter = this.adapters.get(parsed.provider);

    // Önce PENDING attempt kaydı oluştur, ardından sağlayıcıdan hosted checkout oturumu al
    const draftAttempt = await this.paymentRepo.createAttempt({
      tenantId: booking.tenantId,
      bookingId: booking.id,
      depositId: deposit.id,
      idempotencyKey,
      provider: adapter.providerName,
      providerTxId: null,
      checkoutUrl: null,
      amountInCents: booking.depositPriceInCents,
      rawPayload: null,
      now: effectiveNow,
    });

    const appUrl = (process.env["NEXT_PUBLIC_APP_URL"] ?? "http://localhost:3000").replace(
      /\/$/,
      ""
    );
    const returnUrl = `${appUrl}/odeme/sonuc?bookingId=${encodeURIComponent(booking.id)}`;

    const session = await adapter.createHostedCheckout({
      attemptId: draftAttempt.id,
      bookingId: booking.id,
      tenantId: booking.tenantId,
      amountInCents: booking.depositPriceInCents,
      currency: "TRY",
      customerEmail: authed.email,
      customerFullName: authed.fullName,
      description: `${booking.tenantName} - ${booking.pitchName} (${booking.businessDate}) Kapora Ödemesi`,
      returnUrl,
      expiresAt: deposit.expiresAt,
      idempotencyKey,
    });

    const updatedAttempt = await this.paymentRepo.updateAttempt(draftAttempt.id, {
      providerTxId: session.providerTxId,
      checkoutUrl: session.checkoutUrl,
      rawPayload: JSON.stringify(sanitizePaymentPayloadForStorage(session.rawMetadata)),
      now: effectiveNow,
    });

    await this.venueRepo.writeAuditLog({
      tenantId: booking.tenantId,
      actorId: authed.userId,
      action: AuditAction.PAYMENT_INITIATED,
      entityType: "PaymentAttempt",
      entityId: updatedAttempt.id,
      reason: `Hosted checkout kapora ödemesi başlatıldı (${adapter.providerName})`,
      details: JSON.stringify({
        bookingId: booking.id,
        amountInCents: booking.depositPriceInCents,
        provider: adapter.providerName,
        providerTxId: session.providerTxId,
      }),
      ipAddress: ipAddress ?? null,
    });

    return {
      deposit: serializeDeposit(deposit),
      attempt: serializeAttempt(updatedAttempt),
      checkoutUrl: session.checkoutUrl,
      provider: adapter.providerName,
      expiresAt: deposit.expiresAt.toISOString(),
    };
  }

  // ---------------------------------------------------------------------------
  // 2. DOĞRULANMIŞ WEBHOOK İŞLEME (İMZA + ZAMAN DAMGASI + IDEMPOTENCY)
  // ---------------------------------------------------------------------------

  async handleProviderWebhook(
    rawProvider: string,
    rawBody: string,
    headers: Headers,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<{
    alreadyProcessed: boolean;
    eventId: string;
    eventType: string;
    outcome: string;
    bookingId: string | null;
    bookingStatus: BookingStatus | null;
  }> {
    const provider = paymentProviderNameSchema.parse(rawProvider.toLowerCase());
    const effectiveNow = nowOverride ?? this.now();
    const adapter = this.adapters.get(provider);

    let verified;
    try {
      verified = adapter.verifyWebhook({
        rawBody,
        headers,
        now: effectiveNow,
      });
    } catch (err) {
      await this.venueRepo.writeAuditLog({
        tenantId: null,
        actorId: null,
        action: AuditAction.PAYMENT_WEBHOOK_REJECTED,
        entityType: "PaymentWebhookEvent",
        entityId: `${provider}:rejected`,
        reason: err instanceof Error ? err.message : "Webhook doğrulaması başarısız",
        details: JSON.stringify({ provider }),
        ipAddress: ipAddress ?? null,
      });
      throw err;
    }

    // İlgili ödeme denemesini providerTxId veya attemptId üzerinden bul
    const attempt =
      (verified.attemptId ? await this.paymentRepo.getAttemptById(verified.attemptId) : null) ??
      (await this.paymentRepo.getAttemptByProviderTxId(provider, verified.providerTxId));

    if (!attempt) {
      throw new PaymentError(
        "NOT_FOUND",
        `Webhook olayına karşılık gelen ödeme denemesi bulunamadı (${verified.providerTxId}).`,
        404
      );
    }

    // Tutar manipülasyonu koruması
    if (
      verified.eventType === "payment.succeeded" &&
      verified.amountInCents !== attempt.amountInCents
    ) {
      await this.venueRepo.writeAuditLog({
        tenantId: attempt.tenantId,
        actorId: null,
        action: AuditAction.PAYMENT_WEBHOOK_REJECTED,
        entityType: "PaymentAttempt",
        entityId: attempt.id,
        reason: `Webhook tutar uyuşmazlığı: beklenen=${attempt.amountInCents}, gelen=${verified.amountInCents}`,
        ipAddress: ipAddress ?? null,
      });
      throw new PaymentError(
        "PAYMENT_AMOUNT_MISMATCH",
        "Webhook ödeme tutarı beklenen kapora tutarıyla eşleşmiyor.",
        400
      );
    }

    // DB seviyesinde idempotency kaydı: Aynı (provider, eventId) ikinci kez işlenmez!
    const eventRecord = await this.paymentRepo.recordWebhookEventIdempotent({
      tenantId: attempt.tenantId,
      provider,
      eventId: verified.eventId,
      eventType: verified.eventType,
      providerTxId: verified.providerTxId,
      attemptId: attempt.id,
      signatureVerified: true,
      payloadHash: verified.payloadHash,
      now: effectiveNow,
    });

    if (!eventRecord.inserted) {
      const currentBooking = await this.venueRepo.getBookingDetailsById(attempt.bookingId);
      return {
        alreadyProcessed: true,
        eventId: verified.eventId,
        eventType: verified.eventType,
        outcome: "IDEMPOTENT_DUPLICATE_IGNORED",
        bookingId: attempt.bookingId,
        bookingStatus: currentBooking?.status ?? null,
      };
    }

    const sanitizedPayload = JSON.stringify(sanitizePaymentPayloadForStorage(verified.rawPayload));

    if (verified.eventType === "payment.succeeded") {
      const result = await this.paymentRepo.confirmDepositAndBookingAtomic({
        bookingId: attempt.bookingId,
        attemptId: attempt.id,
        webhookEventId: verified.eventId,
        rawPayload: sanitizedPayload,
        reason: `Kapora ödemesi doğrulanmış webhook (${provider}) ile onaylandı`,
        reconciled: false,
        now: effectiveNow,
      });

      await this.venueRepo.writeAuditLog({
        tenantId: attempt.tenantId,
        actorId: null,
        action:
          result.outcome === "LATE_PAYMENT_CONFLICT"
            ? AuditAction.PAYMENT_FAILED
            : AuditAction.PAYMENT_CONFIRMED,
        entityType: "Booking",
        entityId: attempt.bookingId,
        reason:
          result.outcome === "LATE_PAYMENT_CONFLICT"
            ? `Süre aşımı sonrası geç ödeme webhook'u tespit edildi (${verified.eventId})`
            : `Kapora webhook ile doğrulandı; makbuz=${result.deposit.receiptNumber ?? "-"}`,
        details: JSON.stringify({
          outcome: result.outcome,
          eventId: verified.eventId,
          provider,
          providerTxId: verified.providerTxId,
          amountInCents: attempt.amountInCents,
        }),
        ipAddress: ipAddress ?? null,
      });

      if (result.outcome === "CONFIRMED") {
        const confirmedBooking = await this.venueRepo.getBookingDetailsById(attempt.bookingId);
        if (confirmedBooking) {
          await getWaitlistService().handleBookingConfirmed({
            tenantId: confirmedBooking.tenantId,
            pitchId: confirmedBooking.pitchId,
            pitchName: confirmedBooking.pitchName,
            tenantName: confirmedBooking.tenantName,
            tenantTimezone: confirmedBooking.tenantTimezone,
            businessDate: confirmedBooking.businessDate,
            startTime: confirmedBooking.startTime,
            endTime: confirmedBooking.endTime,
            now: effectiveNow,
          });

          await getNotificationService().dispatchBookingOrPaymentNotification({
            type: "BOOKING_CONFIRMED",
            tenantId: confirmedBooking.tenantId,
            tenantName: confirmedBooking.tenantName,
            branchName: confirmedBooking.branchName,
            pitchName: confirmedBooking.pitchName,
            tenantTimezone: confirmedBooking.tenantTimezone,
            userId: confirmedBooking.userId,
            bookingId: confirmedBooking.id,
            businessDate: confirmedBooking.businessDate,
            startTime: confirmedBooking.startTime,
            endTime: confirmedBooking.endTime,
            totalPriceInCents: confirmedBooking.totalPriceInCents,
            depositPriceInCents: confirmedBooking.depositPriceInCents,
            receiptNumber: result.deposit.receiptNumber,
            now: effectiveNow,
          });
        }
      }

      return {
        alreadyProcessed: false,
        eventId: verified.eventId,
        eventType: verified.eventType,
        outcome: result.outcome,
        bookingId: attempt.bookingId,
        bookingStatus: result.bookingStatus,
      };
    }

    if (verified.eventType === "payment.failed" || verified.eventType === "payment.cancelled") {
      const reason =
        verified.failureReason ??
        (verified.eventType === "payment.cancelled"
          ? "Kullanıcı hosted ödeme ekranında işlemi iptal etti."
          : "Ödeme sağlayıcısı işlemi onaylamadı.");

      const failRes = await this.paymentRepo.failAttemptAndCheckExpiryAtomic({
        bookingId: attempt.bookingId,
        attemptId: attempt.id,
        webhookEventId: verified.eventId,
        errorMessage: reason,
        rawPayload: sanitizedPayload,
        now: effectiveNow,
      });

      await this.venueRepo.writeAuditLog({
        tenantId: attempt.tenantId,
        actorId: null,
        action: AuditAction.PAYMENT_FAILED,
        entityType: "PaymentAttempt",
        entityId: attempt.id,
        reason,
        details: JSON.stringify({
          bookingId: attempt.bookingId,
          eventId: verified.eventId,
          bookingExpired: failRes.bookingExpired,
        }),
        ipAddress: ipAddress ?? null,
      });

      const currentBooking = await this.venueRepo.getBookingDetailsById(attempt.bookingId);
      if (currentBooking) {
        await getNotificationService().dispatchBookingOrPaymentNotification({
          type: "PAYMENT_FAILED",
          tenantId: currentBooking.tenantId,
          tenantName: currentBooking.tenantName,
          branchName: currentBooking.branchName,
          pitchName: currentBooking.pitchName,
          tenantTimezone: currentBooking.tenantTimezone,
          userId: currentBooking.userId,
          bookingId: currentBooking.id,
          businessDate: currentBooking.businessDate,
          startTime: currentBooking.startTime,
          endTime: currentBooking.endTime,
          totalPriceInCents: currentBooking.totalPriceInCents,
          depositPriceInCents: currentBooking.depositPriceInCents,
          reason,
          dedupeKeySuffix: attempt.id,
          now: effectiveNow,
        });
      }
      if (failRes.bookingExpired && currentBooking) {
        await getWaitlistService().handleBookingReleasedOrCancelled({
          bookingId: currentBooking.id,
          tenantId: currentBooking.tenantId,
          userId: currentBooking.userId,
          pitchName: currentBooking.pitchName,
          tenantTimezone: currentBooking.tenantTimezone,
          businessDate: currentBooking.businessDate,
          startTime: currentBooking.startTime,
          endTime: currentBooking.endTime,
          kind: "EXPIRED",
          reason,
          now: effectiveNow,
        });
      }

      return {
        alreadyProcessed: false,
        eventId: verified.eventId,
        eventType: verified.eventType,
        outcome: failRes.bookingExpired ? "FAILED_AND_EXPIRED" : "FAILED",
        bookingId: attempt.bookingId,
        bookingStatus: currentBooking?.status ?? null,
      };
    }

    // payment.refunded webhook
    const deposit = await this.paymentRepo.getDepositByBookingId(attempt.bookingId);
    if (deposit && deposit.status === PaymentStatus.SUCCESS) {
      const refundRes = await this.paymentRepo.refundDepositAndCancelBookingAtomic({
        bookingId: attempt.bookingId,
        depositId: deposit.id,
        actorId: null,
        refundAmountInCents: verified.amountInCents || deposit.amountInCents,
        reason: verified.failureReason ?? `Sağlayıcı iade webhook'u (${provider})`,
        providerRefundId: verified.eventId,
        now: effectiveNow,
      });

      await this.venueRepo.writeAuditLog({
        tenantId: attempt.tenantId,
        actorId: null,
        action: AuditAction.PAYMENT_REFUNDED,
        entityType: "Deposit",
        entityId: deposit.id,
        reason: `Sağlayıcı iade webhook'u işlendi (${verified.eventId})`,
        ipAddress: ipAddress ?? null,
      });

      const refundedBooking = await this.venueRepo.getBookingDetailsById(attempt.bookingId);
      if (refundRes.bookingCancelled && refundedBooking) {
        await getWaitlistService().handleBookingReleasedOrCancelled({
          bookingId: refundedBooking.id,
          tenantId: refundedBooking.tenantId,
          userId: refundedBooking.userId,
          pitchName: refundedBooking.pitchName,
          tenantTimezone: refundedBooking.tenantTimezone,
          businessDate: refundedBooking.businessDate,
          startTime: refundedBooking.startTime,
          endTime: refundedBooking.endTime,
          kind: "CANCELLED",
          reason: verified.failureReason ?? `Sağlayıcı iade webhook'u (${provider})`,
          now: effectiveNow,
        });
      }

      if (refundedBooking) {
        await getNotificationService().dispatchBookingOrPaymentNotification({
          type: "PAYMENT_REFUNDED",
          tenantId: refundedBooking.tenantId,
          tenantName: refundedBooking.tenantName,
          branchName: refundedBooking.branchName,
          pitchName: refundedBooking.pitchName,
          tenantTimezone: refundedBooking.tenantTimezone,
          userId: refundedBooking.userId,
          bookingId: refundedBooking.id,
          businessDate: refundedBooking.businessDate,
          startTime: refundedBooking.startTime,
          endTime: refundedBooking.endTime,
          totalPriceInCents: refundedBooking.totalPriceInCents,
          depositPriceInCents: verified.amountInCents || deposit.amountInCents,
          reason: verified.failureReason ?? `Sağlayıcı iade webhook'u (${provider})`,
          now: effectiveNow,
        });
      }

      return {
        alreadyProcessed: false,
        eventId: verified.eventId,
        eventType: verified.eventType,
        outcome: "REFUNDED",
        bookingId: attempt.bookingId,
        bookingStatus: refundRes.bookingStatus,
      };
    }

    const currentBooking = await this.venueRepo.getBookingDetailsById(attempt.bookingId);
    return {
      alreadyProcessed: false,
      eventId: verified.eventId,
      eventType: verified.eventType,
      outcome: "NOOP",
      bookingId: attempt.bookingId,
      bookingStatus: currentBooking?.status ?? null,
    };
  }

  // ---------------------------------------------------------------------------
  // 3. SANDBOX HOSTED CHECKOUT TAMAMLAMA (YALNIZCA DEV/TEST MOCK ORTAMI)
  // ---------------------------------------------------------------------------

  async completeMockHostedCheckout(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<{
    returnUrl: string;
    webhookResult: {
      alreadyProcessed: boolean;
      eventId: string;
      outcome: string;
      bookingStatus: BookingStatus | null;
    };
  }> {
    if (process.env["NODE_ENV"] === "production") {
      throw new PaymentError(
        "SANDBOX_ONLY",
        "Mock ödeme simülasyonu canlı (production) ortamda kesinlikle kapalıdır.",
        403
      );
    }

    const authed = requireCustomerPermission(actor, "customer:bookings:own");
    const parsed = mockCompleteCheckoutSchema.parse(rawInput);
    const effectiveNow = nowOverride ?? this.now();

    const attempt = await this.paymentRepo.getAttemptById(parsed.attemptId);
    if (!attempt || attempt.provider !== "mock" || !attempt.providerTxId) {
      throw new PaymentError("NOT_FOUND", "Mock ödeme denemesi bulunamadı.", 404);
    }

    const booking = await this.venueRepo.getBookingDetailsById(attempt.bookingId);
    if (!booking) {
      throw new PaymentError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }
    assertUserResourceOwnership(authed, booking);

    const mockAdapter = this.adapters.get("mock");
    if (!(mockAdapter instanceof MockHostedPaymentAdapter)) {
      throw new PaymentError(
        "SANDBOX_ONLY",
        "Mock ödeme adapter'ı etkin değil.",
        400
      );
    }

    const eventType =
      parsed.outcome === "SUCCESS"
        ? "payment.succeeded"
        : parsed.outcome === "CANCELLED"
          ? "payment.cancelled"
          : "payment.failed";

    mockAdapter.setMockTransactionStatus(attempt.providerTxId, parsed.outcome, {
      amountInCents: attempt.amountInCents,
      paidAt: parsed.outcome === "SUCCESS" ? effectiveNow : undefined,
      failureReason: parsed.failureReason,
    });

    const eventPayload = {
      eventId: `mock_evt_${attempt.id}_${parsed.outcome.toLowerCase()}`,
      eventType,
      providerTxId: attempt.providerTxId,
      attemptId: attempt.id,
      amountInCents: attempt.amountInCents,
      ...(parsed.failureReason ? { failureReason: parsed.failureReason } : {}),
      occurredAt: effectiveNow.toISOString(),
    };

    const rawBody = JSON.stringify(eventPayload);
    const { headers } = mockAdapter.signWebhook(rawBody, effectiveNow);

    // Gerçek üretim akışındaki gibi yalnızca HMAC imzalı webhook üzerinden kesinleştirir!
    const webhookResult = await this.handleProviderWebhook(
      "mock",
      rawBody,
      headers,
      ipAddress,
      effectiveNow
    );

    return {
      returnUrl: `/odeme/sonuc?bookingId=${encodeURIComponent(booking.id)}`,
      webhookResult: {
        alreadyProcessed: webhookResult.alreadyProcessed,
        eventId: webhookResult.eventId,
        outcome: webhookResult.outcome,
        bookingStatus: webhookResult.bookingStatus,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 4. SÜRESİ DOLAN KAPORALARIN VE REZERVASYONLARIN ATOMİK TEMİZLİĞİ
  // ---------------------------------------------------------------------------

  async expireUnpaidDeposits(
    nowOverride?: Date,
    tenantId?: string
  ): Promise<{ expiredCount: number; expiredBookingIds: string[] }> {
    const effectiveNow = nowOverride ?? this.now();
    const expired = await this.paymentRepo.expireUnpaidDepositsAndBookingsAtomic(
      effectiveNow,
      tenantId
    );

    for (const item of expired) {
      await this.venueRepo.writeAuditLog({
        tenantId: item.tenantId,
        actorId: null,
        action: AuditAction.STATUS_CHANGE,
        entityType: "Booking",
        entityId: item.bookingId,
        reason:
          item.previousStatus === BookingStatus.HOLD
            ? "HOLD süresi dolduğu için slot serbest bırakıldı"
            : "Kapora ödeme süresi dolduğu için rezervasyon ve kapora otomatik iptal/EXPIRED edildi",
        details: JSON.stringify({
          pitchId: item.pitchId,
          businessDate: item.businessDate,
          depositId: item.depositId,
        }),
        ipAddress: null,
      });

      const details = await this.venueRepo.getBookingDetailsById(item.bookingId);
      if (details) {
        const tz = details.tenantTimezone || "Europe/Istanbul";
        await getWaitlistService().notifyFirstBookingStatus({
          tenantId: details.tenantId,
          userId: details.userId,
          bookingId: details.id,
          pitchName: details.pitchName,
          businessDate: details.businessDate,
          localStartTime: formatLocalHhMm(details.startTime, tz),
          localEndTime: formatLocalHhMm(details.endTime, tz),
          kind: "EXPIRED",
          reason:
            item.previousStatus === BookingStatus.HOLD
              ? "Geçici slot kilidi süresi doldu"
              : "Kapora ödeme süresi doldu",
          now: effectiveNow,
        });
      }
    }

    // Süresi dolan teklifleri temizle ve boşa çıkan slotları bekleme listesindeki sıradaki takıma teklif et
    await getWaitlistService().processWaitlistQueue(effectiveNow, tenantId);

    return {
      expiredCount: expired.length,
      expiredBookingIds: expired.map((i) => i.bookingId),
    };
  }

  async expireUnpaidDepositsAuthorized(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    options?: { isInternalCron?: boolean | undefined; nowOverride?: Date | undefined }
  ): Promise<{ expiredCount: number; expiredBookingIds: string[] }> {
    const parsed = expirePaymentsRequestSchema.parse(rawInput ?? {});
    if (!options?.isInternalCron) {
      if (parsed.tenantId) {
        requireTenantPermission(actor, parsed.tenantId, "tenant:calendar:view");
      } else {
        requirePlatformPermission(actor, "platform:tenants:manage");
      }
    }
    return this.expireUnpaidDeposits(options?.nowOverride, parsed.tenantId);
  }

  // ---------------------------------------------------------------------------
  // 5. ÖDEME SAĞLAYICISI İLE GÜNLÜK UZLAŞTIRMA (RECONCILIATION)
  // ---------------------------------------------------------------------------

  async reconcilePayments(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    options?: {
      isInternalCron?: boolean | undefined;
      ipAddress?: string | undefined;
      nowOverride?: Date | undefined;
    }
  ): Promise<ReconciliationSummary> {
    const parsed = reconcilePaymentsRequestSchema.parse(rawInput ?? {});
    const effectiveNow = options?.nowOverride ?? this.now();

    if (!options?.isInternalCron) {
      if (parsed.tenantId) {
        requireTenantPermission(actor, parsed.tenantId, "tenant:settings:manage");
      } else {
        requirePlatformPermission(actor, "platform:tenants:manage");
      }
    }

    const createdAfter = new Date(effectiveNow.getTime() - parsed.sinceHours * 60 * 60 * 1000);
    const pendingAttempts = await this.paymentRepo.listPendingAttempts({
      tenantId: parsed.tenantId,
      createdAfter,
    });

    let confirmedCount = 0;
    let failedCount = 0;
    const discrepancies: ReconciliationDiscrepancy[] = [];

    for (const attempt of pendingAttempts) {
      if (!attempt.providerTxId) continue;

      const providerName = paymentProviderNameSchema.safeParse(attempt.provider);
      if (!providerName.success) continue;

      try {
        const adapter = this.adapters.get(providerName.data);
        const remote = await adapter.queryPaymentStatus(attempt.providerTxId);

        if (remote.status === "SUCCESS") {
          if (remote.amountInCents > 0 && remote.amountInCents !== attempt.amountInCents) {
            discrepancies.push({
              attemptId: attempt.id,
              bookingId: attempt.bookingId,
              tenantId: attempt.tenantId,
              provider: attempt.provider,
              providerTxId: attempt.providerTxId,
              type: "AMOUNT_MISMATCH",
              message: `Sağlayıcı tutarı (${remote.amountInCents}) yerel tutarla (${attempt.amountInCents}) eşleşmiyor.`,
            });
            continue;
          }

          const res = await this.paymentRepo.confirmDepositAndBookingAtomic({
            bookingId: attempt.bookingId,
            attemptId: attempt.id,
            webhookEventId: null,
            rawPayload: JSON.stringify(sanitizePaymentPayloadForStorage(remote)),
            reason: `Günlük uzlaştırma (reconciliation) ile sağlayıcı ödemesi doğrulandı (${attempt.provider})`,
            reconciled: true,
            now: effectiveNow,
          });

          if (res.outcome === "CONFIRMED") {
            confirmedCount += 1;
            await this.venueRepo.writeAuditLog({
              tenantId: attempt.tenantId,
              actorId: actor?.userId ?? null,
              action: AuditAction.PAYMENT_RECONCILED,
              entityType: "Booking",
              entityId: attempt.bookingId,
              reason: `Uzlaştırma ile rezervasyon kesinleştirildi (${attempt.providerTxId})`,
              ipAddress: options?.ipAddress ?? null,
            });
            const confirmedBooking = await this.venueRepo.getBookingDetailsById(attempt.bookingId);
            if (confirmedBooking) {
              await getWaitlistService().handleBookingConfirmed({
                tenantId: confirmedBooking.tenantId,
                pitchId: confirmedBooking.pitchId,
                pitchName: confirmedBooking.pitchName,
                tenantName: confirmedBooking.tenantName,
                tenantTimezone: confirmedBooking.tenantTimezone,
                businessDate: confirmedBooking.businessDate,
                startTime: confirmedBooking.startTime,
                endTime: confirmedBooking.endTime,
                now: effectiveNow,
              });

              await getNotificationService().dispatchBookingOrPaymentNotification({
                type: "BOOKING_CONFIRMED",
                tenantId: confirmedBooking.tenantId,
                tenantName: confirmedBooking.tenantName,
                branchName: confirmedBooking.branchName,
                pitchName: confirmedBooking.pitchName,
                tenantTimezone: confirmedBooking.tenantTimezone,
                userId: confirmedBooking.userId,
                bookingId: confirmedBooking.id,
                businessDate: confirmedBooking.businessDate,
                startTime: confirmedBooking.startTime,
                endTime: confirmedBooking.endTime,
                totalPriceInCents: confirmedBooking.totalPriceInCents,
                depositPriceInCents: confirmedBooking.depositPriceInCents,
                receiptNumber: res.deposit.receiptNumber,
                now: effectiveNow,
              });
            }
          } else if (res.outcome === "LATE_PAYMENT_CONFLICT") {
            discrepancies.push({
              attemptId: attempt.id,
              bookingId: attempt.bookingId,
              tenantId: attempt.tenantId,
              provider: attempt.provider,
              providerTxId: attempt.providerTxId,
              type: "LATE_PAYMENT_CONFLICT",
              message: `Ödeme sağlayıcıda başarılı ancak rezervasyon zaten ${res.bookingStatus} durumunda; manuel/otomatik iade gerekir.`,
            });
            await this.venueRepo.writeAuditLog({
              tenantId: attempt.tenantId,
              actorId: actor?.userId ?? null,
              action: AuditAction.PAYMENT_RECONCILED,
              entityType: "PaymentAttempt",
              entityId: attempt.id,
              reason: `Uzlaştırma geç ödeme uyuşmazlığı tespit etti (rezervasyon=${res.bookingStatus})`,
              ipAddress: options?.ipAddress ?? null,
            });
          }
        } else if (remote.status === "FAILED" || remote.status === "CANCELLED") {
          await this.paymentRepo.failAttemptAndCheckExpiryAtomic({
            bookingId: attempt.bookingId,
            attemptId: attempt.id,
            webhookEventId: null,
            errorMessage:
              remote.failureReason ?? `Uzlaştırma sonucu sağlayıcı durumu: ${remote.status}`,
            rawPayload: JSON.stringify(sanitizePaymentPayloadForStorage(remote)),
            now: effectiveNow,
          });
          failedCount += 1;
        }
      } catch (err) {
        logger.warn("Ödeme uzlaştırma sorgusu başarısız oldu", {
          attemptId: attempt.id,
          provider: attempt.provider,
          errorMessage: err instanceof Error ? err.message : "unknown",
        });
        discrepancies.push({
          attemptId: attempt.id,
          bookingId: attempt.bookingId,
          tenantId: attempt.tenantId,
          provider: attempt.provider,
          providerTxId: attempt.providerTxId,
          type: "PROVIDER_QUERY_ERROR",
          message: err instanceof Error ? err.message : "Sağlayıcı sorgulanamadı.",
        });
      }
    }

    return {
      checkedCount: pendingAttempts.length,
      confirmedCount,
      failedCount,
      discrepancies,
    };
  }

  // ---------------------------------------------------------------------------
  // 6. İADE AKIŞI (MÜŞTERİ MAÇ ÖNCESİ VEYA YETKİLİ İŞLETME YÖNETİCİSİ)
  // ---------------------------------------------------------------------------

  async refundBookingDeposit(
    actor: AuthenticatedActor | null,
    bookingId: string,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedReceiptDto> {
    const authed = requireAuthenticated(actor);
    const parsed = refundDepositSchema.parse(rawInput);
    const effectiveNow = nowOverride ?? this.now();

    const booking = await this.venueRepo.getBookingDetailsById(bookingId);
    if (!booking) {
      throw new PaymentError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }

    // Aktör bu işletmenin yetkili OWNER/STAFF'ı mı yoksa rezervasyon sahibi müşteri mi?
    const isTenantOperator = authed.memberships.some(
      (m) => m.tenantId === booking.tenantId && m.isActive && m.tenantIsActive
    );

    if (isTenantOperator) {
      requireTenantPermission(authed, booking.tenantId, "tenant:bookings:manual");
      assertTenantOwnership(booking, booking.tenantId);
    } else {
      requireCustomerPermission(authed, "customer:bookings:own");
      assertUserResourceOwnership(authed, booking);
    }

    const deposit = await this.paymentRepo.getDepositByBookingId(booking.id);
    if (!deposit) {
      throw new PaymentError("REFUND_NOT_ALLOWED", "Bu rezervasyona ait kapora kaydı bulunmuyor.", 404);
    }

    const eligibility = evaluateDepositRefundEligibility({
      bookingStatus: booking.status,
      businessDate: booking.businessDate,
      startTimeUtc: booking.startTime,
      depositStatus: deposit.status,
      depositAmountInCents: deposit.amountInCents,
      nowUtc: effectiveNow,
      timezone: booking.tenantTimezone,
      isAdminOverride: isTenantOperator,
    });

    if (!eligibility.eligible) {
      const statusCode =
        eligibility.code === "MATCH_DAY_CANCELLATION_FORBIDDEN" ||
        eligibility.code === "MATCH_ALREADY_STARTED"
          ? 403
          : 409;
      throw new PaymentError("REFUND_NOT_ALLOWED", eligibility.reason, statusCode);
    }

    const attempts = await this.paymentRepo.listAttemptsByBookingId(booking.id);
    const paidAttempt = attempts.find((a) => a.status === PaymentStatus.SUCCESS);

    let providerRefundId = `manual_refund_${crypto.randomBytes(6).toString("hex")}`;
    if (paidAttempt?.providerTxId) {
      const providerName = paymentProviderNameSchema.safeParse(paidAttempt.provider);
      if (providerName.success) {
        const adapter = this.adapters.get(providerName.data);
        const refundResult = await adapter.refundPayment({
          providerTxId: paidAttempt.providerTxId,
          amountInCents: eligibility.refundableAmountInCents,
          reason: parsed.reason,
          idempotencyKey: `refund_${deposit.id}`,
        });
        providerRefundId = refundResult.providerRefundId;
      }
    }

    const refundOutcome = await this.paymentRepo.refundDepositAndCancelBookingAtomic({
      bookingId: booking.id,
      depositId: deposit.id,
      actorId: authed.userId,
      refundAmountInCents: eligibility.refundableAmountInCents,
      reason: parsed.reason,
      providerRefundId,
      now: effectiveNow,
    });

    await this.venueRepo.writeAuditLog({
      tenantId: booking.tenantId,
      actorId: authed.userId,
      action: AuditAction.PAYMENT_REFUNDED,
      entityType: "Deposit",
      entityId: deposit.id,
      reason: `${isTenantOperator ? "İşletme yetkili iadesi" : "Müşteri kapora iadesi"}: ${parsed.reason}`,
      details: JSON.stringify({
        bookingId: booking.id,
        refundAmountInCents: eligibility.refundableAmountInCents,
        providerRefundId,
        bookingCancelled: refundOutcome.bookingCancelled,
      }),
      ipAddress: ipAddress ?? null,
    });

    if (refundOutcome.bookingCancelled) {
      await getWaitlistService().handleBookingReleasedOrCancelled({
        bookingId: booking.id,
        tenantId: booking.tenantId,
        userId: booking.userId,
        pitchName: booking.pitchName,
        tenantTimezone: booking.tenantTimezone,
        businessDate: booking.businessDate,
        startTime: booking.startTime,
        endTime: booking.endTime,
        kind: "CANCELLED",
        reason: parsed.reason,
        now: effectiveNow,
      });
    }

    await getNotificationService().dispatchBookingOrPaymentNotification({
      type: "PAYMENT_REFUNDED",
      tenantId: booking.tenantId,
      tenantName: booking.tenantName,
      branchName: booking.branchName,
      pitchName: booking.pitchName,
      tenantTimezone: booking.tenantTimezone,
      userId: booking.userId,
      bookingId: booking.id,
      businessDate: booking.businessDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      totalPriceInCents: booking.totalPriceInCents,
      depositPriceInCents: eligibility.refundableAmountInCents,
      reason: parsed.reason,
      now: effectiveNow,
    });

    const refreshedBooking = await this.venueRepo.getBookingDetailsById(booking.id);
    const refreshedAttempts = await this.paymentRepo.listAttemptsByBookingId(booking.id);
    return this.buildReceiptDto(
      refreshedBooking ?? booking,
      refundOutcome.deposit,
      refreshedAttempts,
      effectiveNow,
      isTenantOperator
    );
  }

  // ---------------------------------------------------------------------------
  // 7. MAKBUZ, ÖDEME GEÇMİŞİ VE DÖNÜŞ DOĞRULAMA (GÜVENİLİR SUNUCU SORGUSU)
  // ---------------------------------------------------------------------------

  async getBookingReceipt(
    actor: AuthenticatedActor | null,
    bookingId: string,
    nowOverride?: Date
  ): Promise<SerializedReceiptDto> {
    const authed = requireAuthenticated(actor);
    const effectiveNow = nowOverride ?? this.now();

    const booking = await this.venueRepo.getBookingDetailsById(bookingId);
    if (!booking) {
      throw new PaymentError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }

    const isTenantOperator = authed.memberships.some(
      (m) => m.tenantId === booking.tenantId && m.isActive && m.tenantIsActive
    );

    if (isTenantOperator) {
      requireTenantPermission(authed, booking.tenantId, "tenant:calendar:view");
    } else {
      requireCustomerPermission(authed, "customer:bookings:own");
      assertUserResourceOwnership(authed, booking);
    }

    // Süresi dolmuşsa önce temizle ki dönüş ekranı güncel ve doğru durum görsün
    if (isBookingLeaseExpired(booking, effectiveNow)) {
      await this.expireUnpaidDeposits(effectiveNow, booking.tenantId);
    }

    const freshBooking = (await this.venueRepo.getBookingDetailsById(booking.id)) ?? booking;
    const [deposit, attempts] = await Promise.all([
      this.paymentRepo.getDepositByBookingId(freshBooking.id),
      this.paymentRepo.listAttemptsByBookingId(freshBooking.id),
    ]);

    return this.buildReceiptDto(freshBooking, deposit, attempts, effectiveNow, isTenantOperator);
  }

  async listCustomerPaymentHistory(
    actor: AuthenticatedActor | null,
    nowOverride?: Date
  ): Promise<SerializedReceiptDto[]> {
    const authed = requireCustomerPermission(actor, "customer:bookings:own");
    const effectiveNow = nowOverride ?? this.now();

    await this.expireUnpaidDeposits(effectiveNow);
    const bookings = await this.venueRepo.listBookingsByUser(authed.userId);
    const bookingIds = bookings.map((b) => b.id);

    const [deposits, attempts] = await Promise.all([
      this.paymentRepo.listDepositsByBookingIds(bookingIds),
      this.paymentRepo.listAttemptsByBookingIds(bookingIds),
    ]);

    const depositByBooking = new Map(deposits.map((d) => [d.bookingId, d]));
    const attemptsByBooking = new Map<string, PaymentAttemptRecord[]>();
    for (const a of attempts) {
      const list = attemptsByBooking.get(a.bookingId) ?? [];
      list.push(a);
      attemptsByBooking.set(a.bookingId, list);
    }

    return bookings
      .filter((b) => depositByBooking.has(b.id) || (attemptsByBooking.get(b.id)?.length ?? 0) > 0)
      .map((b) =>
        this.buildReceiptDto(
          b,
          depositByBooking.get(b.id) ?? null,
          attemptsByBooking.get(b.id) ?? [],
          effectiveNow,
          false
        )
      );
  }

  async listTenantPayments(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawQuery: unknown,
    nowOverride?: Date
  ): Promise<SerializedReceiptDto[]> {
    requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    const query = tenantPaymentsQuerySchema.parse(rawQuery ?? {});
    const effectiveNow = nowOverride ?? this.now();

    await this.expireUnpaidDeposits(effectiveNow, tenantId);
    const bookings = await this.venueRepo.listBookingsByTenant(tenantId, {
      ...(query.date ? { businessDate: query.date } : {}),
    });
    const bookingIds = bookings.map((b) => b.id);

    const [deposits, attempts] = await Promise.all([
      this.paymentRepo.listDepositsByBookingIds(bookingIds),
      this.paymentRepo.listAttemptsByBookingIds(bookingIds),
    ]);

    const depositByBooking = new Map(deposits.map((d) => [d.bookingId, d]));
    const attemptsByBooking = new Map<string, PaymentAttemptRecord[]>();
    for (const a of attempts) {
      const list = attemptsByBooking.get(a.bookingId) ?? [];
      list.push(a);
      attemptsByBooking.set(a.bookingId, list);
    }

    return bookings
      .filter((b) => {
        const dep = depositByBooking.get(b.id);
        if (!dep) return false;
        if (query.status && dep.status !== query.status) return false;
        return true;
      })
      .map((b) =>
        this.buildReceiptDto(
          b,
          depositByBooking.get(b.id) ?? null,
          attemptsByBooking.get(b.id) ?? [],
          effectiveNow,
          true
        )
      );
  }
}
