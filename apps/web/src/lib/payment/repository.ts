import crypto from "node:crypto";
import {
  BookingStatus,
  PaymentStatus,
  canTransitionBookingStatus,
  createTenantFilter,
  generateReceiptNumber,
  isBookingLeaseExpired,
  prisma,
  type PrismaClient,
} from "@halisaha/database";
import type { BookingDetailsRecord, InMemoryVenueRepository } from "@/lib/venue";
import { PaymentError } from "./errors";

export interface DepositRecord {
  id: string;
  tenantId: string;
  bookingId: string;
  amountInCents: number;
  status: PaymentStatus;
  expiresAt: Date;
  paidAt: Date | null;
  receiptNumber: string | null;
  refundedAt: Date | null;
  refundAmountInCents: number;
  refundReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentAttemptRecord {
  id: string;
  tenantId: string;
  bookingId: string;
  depositId: string | null;
  idempotencyKey: string;
  provider: string;
  providerTxId: string | null;
  checkoutUrl: string | null;
  webhookEventId: string | null;
  amountInCents: number;
  status: PaymentStatus;
  errorMessage: string | null;
  rawPayload: string | null;
  reconciledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentWebhookEventRecord {
  id: string;
  tenantId: string | null;
  provider: string;
  eventId: string;
  eventType: string;
  providerTxId: string | null;
  attemptId: string | null;
  signatureVerified: boolean;
  payloadHash: string;
  processedAt: Date;
  createdAt: Date;
}

export interface ConfirmDepositAtomicResult {
  outcome: "CONFIRMED" | "ALREADY_CONFIRMED" | "LATE_PAYMENT_CONFLICT";
  bookingStatus: BookingStatus;
  deposit: DepositRecord;
  attempt: PaymentAttemptRecord;
}

export interface ExpiredDepositItem {
  bookingId: string;
  tenantId: string;
  pitchId: string;
  businessDate: string;
  previousStatus: BookingStatus;
  depositId: string | null;
}

export interface PaymentRepository {
  getDepositByBookingId(bookingId: string): Promise<DepositRecord | null>;
  upsertPendingDeposit(input: {
    tenantId: string;
    bookingId: string;
    amountInCents: number;
    expiresAt: Date;
    now: Date;
  }): Promise<DepositRecord>;
  listDepositsByBookingIds(bookingIds: string[]): Promise<DepositRecord[]>;
  listDepositsByTenant(
    tenantId: string,
    filters?: { status?: PaymentStatus | undefined }
  ): Promise<DepositRecord[]>;

  getAttemptById(attemptId: string): Promise<PaymentAttemptRecord | null>;
  getAttemptByIdempotencyKey(idempotencyKey: string): Promise<PaymentAttemptRecord | null>;
  getAttemptByProviderTxId(
    provider: string,
    providerTxId: string
  ): Promise<PaymentAttemptRecord | null>;
  listAttemptsByBookingId(bookingId: string): Promise<PaymentAttemptRecord[]>;
  listAttemptsByBookingIds(bookingIds: string[]): Promise<PaymentAttemptRecord[]>;
  listPendingAttempts(filters?: {
    tenantId?: string | undefined;
    createdAfter?: Date | undefined;
  }): Promise<PaymentAttemptRecord[]>;

  createAttempt(input: {
    tenantId: string;
    bookingId: string;
    depositId: string;
    idempotencyKey: string;
    provider: string;
    providerTxId: string | null;
    checkoutUrl: string | null;
    amountInCents: number;
    rawPayload: string | null;
    now: Date;
  }): Promise<PaymentAttemptRecord>;

  updateAttempt(
    attemptId: string,
    patch: {
      providerTxId?: string | null | undefined;
      checkoutUrl?: string | null | undefined;
      webhookEventId?: string | null | undefined;
      status?: PaymentStatus | undefined;
      errorMessage?: string | null | undefined;
      rawPayload?: string | null | undefined;
      reconciledAt?: Date | null | undefined;
      now: Date;
    }
  ): Promise<PaymentAttemptRecord>;

  recordWebhookEventIdempotent(input: {
    tenantId: string | null;
    provider: string;
    eventId: string;
    eventType: string;
    providerTxId: string | null;
    attemptId: string | null;
    signatureVerified: boolean;
    payloadHash: string;
    now: Date;
  }): Promise<{ inserted: boolean; record: PaymentWebhookEventRecord }>;

  confirmDepositAndBookingAtomic(input: {
    bookingId: string;
    attemptId: string;
    webhookEventId: string | null;
    rawPayload: string | null;
    reason: string;
    reconciled: boolean;
    now: Date;
  }): Promise<ConfirmDepositAtomicResult>;

  failAttemptAndCheckExpiryAtomic(input: {
    bookingId: string;
    attemptId: string;
    webhookEventId: string | null;
    errorMessage: string;
    rawPayload: string | null;
    now: Date;
  }): Promise<{
    attempt: PaymentAttemptRecord;
    bookingExpired: boolean;
  }>;

  expireUnpaidDepositsAndBookingsAtomic(
    now: Date,
    tenantId?: string
  ): Promise<ExpiredDepositItem[]>;

  refundDepositAndCancelBookingAtomic(input: {
    bookingId: string;
    depositId: string;
    actorId: string | null;
    refundAmountInCents: number;
    reason: string;
    providerRefundId: string;
    now: Date;
  }): Promise<{
    deposit: DepositRecord;
    bookingCancelled: boolean;
    bookingStatus: BookingStatus;
  }>;
}

export class PrismaPaymentRepository implements PaymentRepository {
  private readonly db: PrismaClient;

  constructor(db: PrismaClient = prisma) {
    this.db = db;
  }

  async getDepositByBookingId(bookingId: string): Promise<DepositRecord | null> {
    return this.db.deposit.findUnique({ where: { bookingId } });
  }

  async upsertPendingDeposit(input: {
    tenantId: string;
    bookingId: string;
    amountInCents: number;
    expiresAt: Date;
    now: Date;
  }): Promise<DepositRecord> {
    return this.db.deposit.upsert({
      where: { bookingId: input.bookingId },
      create: {
        tenantId: input.tenantId,
        bookingId: input.bookingId,
        amountInCents: input.amountInCents,
        status: PaymentStatus.PENDING,
        expiresAt: input.expiresAt,
      },
      update: {
        expiresAt: input.expiresAt,
      },
    });
  }

  async listDepositsByBookingIds(bookingIds: string[]): Promise<DepositRecord[]> {
    if (bookingIds.length === 0) return [];
    return this.db.deposit.findMany({
      where: { bookingId: { in: bookingIds } },
      orderBy: { createdAt: "desc" },
    });
  }

  async listDepositsByTenant(
    tenantId: string,
    filters?: { status?: PaymentStatus | undefined }
  ): Promise<DepositRecord[]> {
    return this.db.deposit.findMany({
      where: {
        ...createTenantFilter(tenantId),
        ...(filters?.status ? { status: filters.status } : {}),
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async getAttemptById(attemptId: string): Promise<PaymentAttemptRecord | null> {
    return this.db.paymentAttempt.findUnique({ where: { id: attemptId } });
  }

  async getAttemptByIdempotencyKey(idempotencyKey: string): Promise<PaymentAttemptRecord | null> {
    return this.db.paymentAttempt.findUnique({ where: { idempotencyKey } });
  }

  async getAttemptByProviderTxId(
    provider: string,
    providerTxId: string
  ): Promise<PaymentAttemptRecord | null> {
    return this.db.paymentAttempt.findFirst({
      where: { provider, providerTxId },
      orderBy: { createdAt: "desc" },
    });
  }

  async listAttemptsByBookingId(bookingId: string): Promise<PaymentAttemptRecord[]> {
    return this.db.paymentAttempt.findMany({
      where: { bookingId },
      orderBy: { createdAt: "desc" },
    });
  }

  async listAttemptsByBookingIds(bookingIds: string[]): Promise<PaymentAttemptRecord[]> {
    if (bookingIds.length === 0) return [];
    return this.db.paymentAttempt.findMany({
      where: { bookingId: { in: bookingIds } },
      orderBy: { createdAt: "desc" },
    });
  }

  async listPendingAttempts(filters?: {
    tenantId?: string | undefined;
    createdAfter?: Date | undefined;
  }): Promise<PaymentAttemptRecord[]> {
    return this.db.paymentAttempt.findMany({
      where: {
        ...(filters?.tenantId ? createTenantFilter(filters.tenantId) : {}),
        status: PaymentStatus.PENDING,
        providerTxId: { not: null },
        ...(filters?.createdAfter ? { createdAt: { gte: filters.createdAfter } } : {}),
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async createAttempt(input: {
    tenantId: string;
    bookingId: string;
    depositId: string;
    idempotencyKey: string;
    provider: string;
    providerTxId: string | null;
    checkoutUrl: string | null;
    amountInCents: number;
    rawPayload: string | null;
    now: Date;
  }): Promise<PaymentAttemptRecord> {
    return this.db.paymentAttempt.create({
      data: {
        tenantId: input.tenantId,
        bookingId: input.bookingId,
        depositId: input.depositId,
        idempotencyKey: input.idempotencyKey,
        provider: input.provider,
        providerTxId: input.providerTxId,
        checkoutUrl: input.checkoutUrl,
        amountInCents: input.amountInCents,
        status: PaymentStatus.PENDING,
        rawPayload: input.rawPayload,
      },
    });
  }

  async updateAttempt(
    attemptId: string,
    patch: {
      providerTxId?: string | null | undefined;
      checkoutUrl?: string | null | undefined;
      webhookEventId?: string | null | undefined;
      status?: PaymentStatus | undefined;
      errorMessage?: string | null | undefined;
      rawPayload?: string | null | undefined;
      reconciledAt?: Date | null | undefined;
      now: Date;
    }
  ): Promise<PaymentAttemptRecord> {
    const data: Record<string, unknown> = {};
    if (patch.providerTxId !== undefined) data["providerTxId"] = patch.providerTxId;
    if (patch.checkoutUrl !== undefined) data["checkoutUrl"] = patch.checkoutUrl;
    if (patch.webhookEventId !== undefined) data["webhookEventId"] = patch.webhookEventId;
    if (patch.status !== undefined) data["status"] = patch.status;
    if (patch.errorMessage !== undefined) data["errorMessage"] = patch.errorMessage;
    if (patch.rawPayload !== undefined) data["rawPayload"] = patch.rawPayload;
    if (patch.reconciledAt !== undefined) data["reconciledAt"] = patch.reconciledAt;

    return this.db.paymentAttempt.update({
      where: { id: attemptId },
      data,
    });
  }

  async recordWebhookEventIdempotent(input: {
    tenantId: string | null;
    provider: string;
    eventId: string;
    eventType: string;
    providerTxId: string | null;
    attemptId: string | null;
    signatureVerified: boolean;
    payloadHash: string;
    now: Date;
  }): Promise<{ inserted: boolean; record: PaymentWebhookEventRecord }> {
    try {
      const created = await this.db.paymentWebhookEvent.create({
        data: {
          tenantId: input.tenantId,
          provider: input.provider,
          eventId: input.eventId,
          eventType: input.eventType,
          providerTxId: input.providerTxId,
          attemptId: input.attemptId,
          signatureVerified: input.signatureVerified,
          payloadHash: input.payloadHash,
          processedAt: input.now,
        },
      });
      return { inserted: true, record: created };
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code)
          : "";
      if (code === "P2002") {
        const existing = await this.db.paymentWebhookEvent.findUnique({
          where: {
            provider_eventId: {
              provider: input.provider,
              eventId: input.eventId,
            },
          },
        });
        if (existing) {
          return { inserted: false, record: existing };
        }
      }
      throw err;
    }
  }

  async confirmDepositAndBookingAtomic(input: {
    bookingId: string;
    attemptId: string;
    webhookEventId: string | null;
    rawPayload: string | null;
    reason: string;
    reconciled: boolean;
    now: Date;
  }): Promise<ConfirmDepositAtomicResult> {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${input.bookingId} FOR UPDATE`;

      const booking = await tx.booking.findUnique({ where: { id: input.bookingId } });
      if (!booking) {
        throw new PaymentError("NOT_FOUND", "Rezervasyon kaydı bulunamadı.", 404);
      }

      const attempt = await tx.paymentAttempt.findUnique({ where: { id: input.attemptId } });
      if (!attempt) {
        throw new PaymentError("NOT_FOUND", "Ödeme denemesi bulunamadı.", 404);
      }

      let deposit = await tx.deposit.findUnique({ where: { bookingId: booking.id } });
      if (!deposit) {
        deposit = await tx.deposit.create({
          data: {
            tenantId: booking.tenantId,
            bookingId: booking.id,
            amountInCents: booking.depositPriceInCents,
            status: PaymentStatus.PENDING,
            expiresAt: booking.depositExpiresAt ?? input.now,
          },
        });
      }

      // Zaten kesinleşmiş ve kapora ödenmişse idempotent yanıt dön
      if (
        booking.status === BookingStatus.CONFIRMED &&
        deposit.status === PaymentStatus.SUCCESS
      ) {
        const updatedAttempt = await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: PaymentStatus.SUCCESS,
            webhookEventId: input.webhookEventId ?? attempt.webhookEventId,
            reconciledAt: input.reconciled ? input.now : attempt.reconciledAt,
          },
        });
        return {
          outcome: "ALREADY_CONFIRMED",
          bookingStatus: booking.status,
          deposit,
          attempt: updatedAttempt,
        };
      }

      // Süre aşımı sonrası geç gelen ödeme (EXPIRED veya CANCELLED) -> Slotu bozma, uyuşmazlık işaretle!
      if (booking.status !== BookingStatus.DEPOSIT_PENDING) {
        const updatedAttempt = await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: PaymentStatus.SUCCESS,
            webhookEventId: input.webhookEventId ?? attempt.webhookEventId,
            errorMessage: `Geç ödeme uyuşmazlığı: rezervasyon ${booking.status} durumundaydı.`,
            rawPayload: input.rawPayload ?? attempt.rawPayload,
            reconciledAt: input.reconciled ? input.now : attempt.reconciledAt,
          },
        });
        return {
          outcome: "LATE_PAYMENT_CONFLICT",
          bookingStatus: booking.status,
          deposit,
          attempt: updatedAttempt,
        };
      }

      const receiptNumber =
        deposit.receiptNumber ??
        generateReceiptNumber({
          businessDate: booking.businessDate,
          bookingId: booking.id,
          paidAt: input.now,
        });

      const updatedAttempt = await tx.paymentAttempt.update({
        where: { id: attempt.id },
        data: {
          status: PaymentStatus.SUCCESS,
          webhookEventId: input.webhookEventId ?? attempt.webhookEventId,
          rawPayload: input.rawPayload ?? attempt.rawPayload,
          errorMessage: null,
          reconciledAt: input.reconciled ? input.now : attempt.reconciledAt,
        },
      });

      const updatedDeposit = await tx.deposit.update({
        where: { id: deposit.id },
        data: {
          status: PaymentStatus.SUCCESS,
          paidAt: input.now,
          receiptNumber,
        },
      });

      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.CONFIRMED,
          holdExpiresAt: null,
          depositExpiresAt: null,
        },
      });

      await tx.bookingEvent.create({
        data: {
          tenantId: booking.tenantId,
          bookingId: booking.id,
          actorId: null,
          fromStatus: BookingStatus.DEPOSIT_PENDING,
          toStatus: BookingStatus.CONFIRMED,
          reason: input.reason,
          metadata: JSON.stringify({
            attemptId: attempt.id,
            provider: attempt.provider,
            providerTxId: attempt.providerTxId,
            receiptNumber,
            reconciled: input.reconciled,
          }),
          createdAt: input.now,
        },
      });

      return {
        outcome: "CONFIRMED",
        bookingStatus: BookingStatus.CONFIRMED,
        deposit: updatedDeposit,
        attempt: updatedAttempt,
      };
    });
  }

  async failAttemptAndCheckExpiryAtomic(input: {
    bookingId: string;
    attemptId: string;
    webhookEventId: string | null;
    errorMessage: string;
    rawPayload: string | null;
    now: Date;
  }): Promise<{ attempt: PaymentAttemptRecord; bookingExpired: boolean }> {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${input.bookingId} FOR UPDATE`;

      const attempt = await tx.paymentAttempt.update({
        where: { id: input.attemptId },
        data: {
          status: PaymentStatus.FAILED,
          webhookEventId: input.webhookEventId,
          errorMessage: input.errorMessage,
          rawPayload: input.rawPayload,
        },
      });

      const booking = await tx.booking.findUnique({ where: { id: input.bookingId } });
      if (booking && isBookingLeaseExpired(booking, input.now)) {
        const previousStatus = booking.status;
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: BookingStatus.EXPIRED,
            holdExpiresAt: null,
            depositExpiresAt: null,
          },
        });
        await tx.deposit.updateMany({
          where: { bookingId: booking.id, status: PaymentStatus.PENDING },
          data: { status: PaymentStatus.FAILED },
        });
        await tx.bookingEvent.create({
          data: {
            tenantId: booking.tenantId,
            bookingId: booking.id,
            actorId: null,
            fromStatus: previousStatus,
            toStatus: BookingStatus.EXPIRED,
            reason: "Kapora ödeme süresi doldu ve ödeme başarısız oldu",
            createdAt: input.now,
          },
        });
        return { attempt, bookingExpired: true };
      }

      return { attempt, bookingExpired: false };
    });
  }

  async expireUnpaidDepositsAndBookingsAtomic(
    now: Date,
    tenantId?: string
  ): Promise<ExpiredDepositItem[]> {
    const candidates = await this.db.booking.findMany({
      where: {
        ...(tenantId ? createTenantFilter(tenantId) : {}),
        OR: [
          { status: BookingStatus.HOLD, holdExpiresAt: { lte: now } },
          { status: BookingStatus.DEPOSIT_PENDING, depositExpiresAt: { lte: now } },
        ],
      },
    });

    const results: ExpiredDepositItem[] = [];
    for (const candidate of candidates) {
      const expired = await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${candidate.id} FOR UPDATE`;
        const fresh = await tx.booking.findUnique({ where: { id: candidate.id } });
        if (!fresh || !isBookingLeaseExpired(fresh, now)) return null;

        const previousStatus = fresh.status;
        await tx.booking.update({
          where: { id: fresh.id },
          data: {
            status: BookingStatus.EXPIRED,
            holdExpiresAt: null,
            depositExpiresAt: null,
          },
        });

        const deposit = await tx.deposit.findUnique({ where: { bookingId: fresh.id } });
        if (deposit && deposit.status === PaymentStatus.PENDING) {
          await tx.deposit.update({
            where: { id: deposit.id },
            data: { status: PaymentStatus.FAILED },
          });
        }

        await tx.paymentAttempt.updateMany({
          where: { bookingId: fresh.id, status: PaymentStatus.PENDING },
          data: {
            status: PaymentStatus.FAILED,
            errorMessage: "Kapora ödeme süresi dolduğu için deneme sonlandırıldı.",
          },
        });

        await tx.bookingEvent.create({
          data: {
            tenantId: fresh.tenantId,
            bookingId: fresh.id,
            actorId: null,
            fromStatus: previousStatus,
            toStatus: BookingStatus.EXPIRED,
            reason:
              previousStatus === BookingStatus.HOLD
                ? "Geçici slot kilidi (HOLD) süresi doldu"
                : "Kapora ödeme süresi doldu; slot serbest bırakıldı",
            createdAt: now,
          },
        });

        return {
          bookingId: fresh.id,
          tenantId: fresh.tenantId,
          pitchId: fresh.pitchId,
          businessDate: fresh.businessDate,
          previousStatus,
          depositId: deposit?.id ?? null,
        } satisfies ExpiredDepositItem;
      });

      if (expired) {
        results.push(expired);
      }
    }

    return results;
  }

  async refundDepositAndCancelBookingAtomic(input: {
    bookingId: string;
    depositId: string;
    actorId: string | null;
    refundAmountInCents: number;
    reason: string;
    providerRefundId: string;
    now: Date;
  }): Promise<{
    deposit: DepositRecord;
    bookingCancelled: boolean;
    bookingStatus: BookingStatus;
  }> {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${input.bookingId} FOR UPDATE`;

      const booking = await tx.booking.findUnique({ where: { id: input.bookingId } });
      if (!booking) {
        throw new PaymentError("NOT_FOUND", "Rezervasyon kaydı bulunamadı.", 404);
      }

      const deposit = await tx.deposit.findUnique({ where: { id: input.depositId } });
      if (!deposit) {
        throw new PaymentError("NOT_FOUND", "Kapora kaydı bulunamadı.", 404);
      }

      const updatedDeposit = await tx.deposit.update({
        where: { id: deposit.id },
        data: {
          status: PaymentStatus.REFUNDED,
          refundedAt: input.now,
          refundAmountInCents: input.refundAmountInCents,
          refundReason: input.reason,
        },
      });

      await tx.paymentAttempt.updateMany({
        where: { bookingId: booking.id, status: PaymentStatus.SUCCESS },
        data: { status: PaymentStatus.REFUNDED },
      });

      let bookingCancelled = false;
      let finalStatus = booking.status;

      if (canTransitionBookingStatus(booking.status, BookingStatus.CANCELLED)) {
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: BookingStatus.CANCELLED,
            cancellationReason: input.reason,
            cancelledAt: input.now,
            holdExpiresAt: null,
            depositExpiresAt: null,
          },
        });

        await tx.bookingEvent.create({
          data: {
            tenantId: booking.tenantId,
            bookingId: booking.id,
            actorId: input.actorId,
            fromStatus: booking.status,
            toStatus: BookingStatus.CANCELLED,
            reason: `Kapora iadesi ve iptal: ${input.reason}`,
            metadata: JSON.stringify({
              providerRefundId: input.providerRefundId,
              refundAmountInCents: input.refundAmountInCents,
            }),
            createdAt: input.now,
          },
        });
        bookingCancelled = true;
        finalStatus = BookingStatus.CANCELLED;
      }

      return {
        deposit: updatedDeposit,
        bookingCancelled,
        bookingStatus: finalStatus,
      };
    });
  }
}

/**
 * Birim ve entegrasyon testleri için In-Memory PaymentRepository.
 * InMemoryVenueRepository ile aynı rezervasyon/event havuzunu paylaşır ve satır kilidi serileştirmesini uygular.
 */
export class InMemoryPaymentRepository implements PaymentRepository {
  public readonly deposits = new Map<string, DepositRecord>(); // key: depositId
  public readonly attempts = new Map<string, PaymentAttemptRecord>(); // key: attemptId
  public readonly webhookEvents = new Map<string, PaymentWebhookEventRecord>(); // key: `${provider}:${eventId}`
  private readonly bookingLocks = new Map<string, Promise<void>>();

  constructor(private readonly venueRepo: InMemoryVenueRepository) {}

  private async withBookingLock<T>(bookingId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.bookingLocks.get(bookingId) ?? Promise.resolve();
    let releaseLock!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    const chained = previous.then(() => current);
    this.bookingLocks.set(bookingId, chained);

    await previous;
    try {
      return await fn();
    } finally {
      releaseLock();
      if (this.bookingLocks.get(bookingId) === chained) {
        this.bookingLocks.delete(bookingId);
      }
    }
  }

  async getDepositByBookingId(bookingId: string): Promise<DepositRecord | null> {
    for (const d of this.deposits.values()) {
      if (d.bookingId === bookingId) return d;
    }
    return null;
  }

  async upsertPendingDeposit(input: {
    tenantId: string;
    bookingId: string;
    amountInCents: number;
    expiresAt: Date;
    now: Date;
  }): Promise<DepositRecord> {
    const existing = await this.getDepositByBookingId(input.bookingId);
    if (existing) {
      const updated: DepositRecord = {
        ...existing,
        expiresAt: input.expiresAt,
        updatedAt: input.now,
      };
      this.deposits.set(updated.id, updated);
      return updated;
    }

    const created: DepositRecord = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      bookingId: input.bookingId,
      amountInCents: input.amountInCents,
      status: PaymentStatus.PENDING,
      expiresAt: input.expiresAt,
      paidAt: null,
      receiptNumber: null,
      refundedAt: null,
      refundAmountInCents: 0,
      refundReason: null,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.deposits.set(created.id, created);
    return created;
  }

  async listDepositsByBookingIds(bookingIds: string[]): Promise<DepositRecord[]> {
    const idSet = new Set(bookingIds);
    return Array.from(this.deposits.values())
      .filter((d) => idSet.has(d.bookingId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async listDepositsByTenant(
    tenantId: string,
    filters?: { status?: PaymentStatus | undefined }
  ): Promise<DepositRecord[]> {
    createTenantFilter(tenantId);
    return Array.from(this.deposits.values())
      .filter((d) => {
        if (d.tenantId !== tenantId) return false;
        if (filters?.status && d.status !== filters.status) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async getAttemptById(attemptId: string): Promise<PaymentAttemptRecord | null> {
    return this.attempts.get(attemptId) ?? null;
  }

  async getAttemptByIdempotencyKey(idempotencyKey: string): Promise<PaymentAttemptRecord | null> {
    for (const a of this.attempts.values()) {
      if (a.idempotencyKey === idempotencyKey) return a;
    }
    return null;
  }

  async getAttemptByProviderTxId(
    provider: string,
    providerTxId: string
  ): Promise<PaymentAttemptRecord | null> {
    const matches = Array.from(this.attempts.values())
      .filter((a) => a.provider === provider && a.providerTxId === providerTxId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matches[0] ?? null;
  }

  async listAttemptsByBookingId(bookingId: string): Promise<PaymentAttemptRecord[]> {
    return Array.from(this.attempts.values())
      .filter((a) => a.bookingId === bookingId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async listAttemptsByBookingIds(bookingIds: string[]): Promise<PaymentAttemptRecord[]> {
    const idSet = new Set(bookingIds);
    return Array.from(this.attempts.values())
      .filter((a) => idSet.has(a.bookingId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async listPendingAttempts(filters?: {
    tenantId?: string | undefined;
    createdAfter?: Date | undefined;
  }): Promise<PaymentAttemptRecord[]> {
    if (filters?.tenantId) createTenantFilter(filters.tenantId);
    return Array.from(this.attempts.values())
      .filter((a) => {
        if (filters?.tenantId && a.tenantId !== filters.tenantId) return false;
        if (a.status !== PaymentStatus.PENDING) return false;
        if (!a.providerTxId) return false;
        if (filters?.createdAfter && a.createdAt < filters.createdAfter) return false;
        return true;
      })
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async createAttempt(input: {
    tenantId: string;
    bookingId: string;
    depositId: string;
    idempotencyKey: string;
    provider: string;
    providerTxId: string | null;
    checkoutUrl: string | null;
    amountInCents: number;
    rawPayload: string | null;
    now: Date;
  }): Promise<PaymentAttemptRecord> {
    const existing = await this.getAttemptByIdempotencyKey(input.idempotencyKey);
    if (existing) return existing;

    const record: PaymentAttemptRecord = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      bookingId: input.bookingId,
      depositId: input.depositId,
      idempotencyKey: input.idempotencyKey,
      provider: input.provider,
      providerTxId: input.providerTxId,
      checkoutUrl: input.checkoutUrl,
      webhookEventId: null,
      amountInCents: input.amountInCents,
      status: PaymentStatus.PENDING,
      errorMessage: null,
      rawPayload: input.rawPayload,
      reconciledAt: null,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.attempts.set(record.id, record);
    return record;
  }

  async updateAttempt(
    attemptId: string,
    patch: {
      providerTxId?: string | null | undefined;
      checkoutUrl?: string | null | undefined;
      webhookEventId?: string | null | undefined;
      status?: PaymentStatus | undefined;
      errorMessage?: string | null | undefined;
      rawPayload?: string | null | undefined;
      reconciledAt?: Date | null | undefined;
      now: Date;
    }
  ): Promise<PaymentAttemptRecord> {
    const current = this.attempts.get(attemptId);
    if (!current) {
      throw new PaymentError("NOT_FOUND", "Ödeme denemesi bulunamadı.", 404);
    }
    const updated: PaymentAttemptRecord = {
      ...current,
      providerTxId: patch.providerTxId !== undefined ? patch.providerTxId : current.providerTxId,
      checkoutUrl: patch.checkoutUrl !== undefined ? patch.checkoutUrl : current.checkoutUrl,
      webhookEventId:
        patch.webhookEventId !== undefined ? patch.webhookEventId : current.webhookEventId,
      status: patch.status !== undefined ? patch.status : current.status,
      errorMessage: patch.errorMessage !== undefined ? patch.errorMessage : current.errorMessage,
      rawPayload: patch.rawPayload !== undefined ? patch.rawPayload : current.rawPayload,
      reconciledAt: patch.reconciledAt !== undefined ? patch.reconciledAt : current.reconciledAt,
      updatedAt: patch.now,
    };
    this.attempts.set(attemptId, updated);
    return updated;
  }

  async recordWebhookEventIdempotent(input: {
    tenantId: string | null;
    provider: string;
    eventId: string;
    eventType: string;
    providerTxId: string | null;
    attemptId: string | null;
    signatureVerified: boolean;
    payloadHash: string;
    now: Date;
  }): Promise<{ inserted: boolean; record: PaymentWebhookEventRecord }> {
    const key = `${input.provider}:${input.eventId}`;
    const existing = this.webhookEvents.get(key);
    if (existing) {
      return { inserted: false, record: existing };
    }
    const created: PaymentWebhookEventRecord = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      provider: input.provider,
      eventId: input.eventId,
      eventType: input.eventType,
      providerTxId: input.providerTxId,
      attemptId: input.attemptId,
      signatureVerified: input.signatureVerified,
      payloadHash: input.payloadHash,
      processedAt: input.now,
      createdAt: input.now,
    };
    this.webhookEvents.set(key, created);
    return { inserted: true, record: created };
  }

  async confirmDepositAndBookingAtomic(input: {
    bookingId: string;
    attemptId: string;
    webhookEventId: string | null;
    rawPayload: string | null;
    reason: string;
    reconciled: boolean;
    now: Date;
  }): Promise<ConfirmDepositAtomicResult> {
    return this.withBookingLock(input.bookingId, async () => {
      const booking = this.venueRepo.bookings.get(input.bookingId);
      if (!booking) {
        throw new PaymentError("NOT_FOUND", "Rezervasyon kaydı bulunamadı.", 404);
      }

      const attempt = this.attempts.get(input.attemptId);
      if (!attempt) {
        throw new PaymentError("NOT_FOUND", "Ödeme denemesi bulunamadı.", 404);
      }

      let deposit = await this.getDepositByBookingId(booking.id);
      if (!deposit) {
        deposit = await this.upsertPendingDeposit({
          tenantId: booking.tenantId,
          bookingId: booking.id,
          amountInCents: booking.depositPriceInCents,
          expiresAt: booking.depositExpiresAt ?? input.now,
          now: input.now,
        });
      }

      if (
        booking.status === BookingStatus.CONFIRMED &&
        deposit.status === PaymentStatus.SUCCESS
      ) {
        const updatedAttempt = await this.updateAttempt(attempt.id, {
          status: PaymentStatus.SUCCESS,
          webhookEventId: input.webhookEventId ?? attempt.webhookEventId,
          reconciledAt: input.reconciled ? input.now : attempt.reconciledAt,
          now: input.now,
        });
        return {
          outcome: "ALREADY_CONFIRMED",
          bookingStatus: booking.status,
          deposit,
          attempt: updatedAttempt,
        };
      }

      if (booking.status !== BookingStatus.DEPOSIT_PENDING) {
        const updatedAttempt = await this.updateAttempt(attempt.id, {
          status: PaymentStatus.SUCCESS,
          webhookEventId: input.webhookEventId ?? attempt.webhookEventId,
          errorMessage: `Geç ödeme uyuşmazlığı: rezervasyon ${booking.status} durumundaydı.`,
          rawPayload: input.rawPayload ?? attempt.rawPayload,
          reconciledAt: input.reconciled ? input.now : attempt.reconciledAt,
          now: input.now,
        });
        return {
          outcome: "LATE_PAYMENT_CONFLICT",
          bookingStatus: booking.status,
          deposit,
          attempt: updatedAttempt,
        };
      }

      const receiptNumber =
        deposit.receiptNumber ??
        generateReceiptNumber({
          businessDate: booking.businessDate,
          bookingId: booking.id,
          paidAt: input.now,
        });

      const updatedAttempt = await this.updateAttempt(attempt.id, {
        status: PaymentStatus.SUCCESS,
        webhookEventId: input.webhookEventId ?? attempt.webhookEventId,
        rawPayload: input.rawPayload ?? attempt.rawPayload,
        errorMessage: null,
        reconciledAt: input.reconciled ? input.now : attempt.reconciledAt,
        now: input.now,
      });

      const updatedDeposit: DepositRecord = {
        ...deposit,
        status: PaymentStatus.SUCCESS,
        paidAt: input.now,
        receiptNumber,
        updatedAt: input.now,
      };
      this.deposits.set(updatedDeposit.id, updatedDeposit);

      await this.venueRepo.transitionBookingStatusAtomic({
        bookingId: booking.id,
        expectedFromStatuses: [BookingStatus.DEPOSIT_PENDING],
        toStatus: BookingStatus.CONFIRMED,
        actorId: null,
        reason: input.reason,
        metadata: JSON.stringify({
          attemptId: attempt.id,
          provider: attempt.provider,
          providerTxId: attempt.providerTxId,
          receiptNumber,
          reconciled: input.reconciled,
        }),
        now: input.now,
        holdExpiresAt: null,
        depositExpiresAt: null,
      });

      return {
        outcome: "CONFIRMED",
        bookingStatus: BookingStatus.CONFIRMED,
        deposit: updatedDeposit,
        attempt: updatedAttempt,
      };
    });
  }

  async failAttemptAndCheckExpiryAtomic(input: {
    bookingId: string;
    attemptId: string;
    webhookEventId: string | null;
    errorMessage: string;
    rawPayload: string | null;
    now: Date;
  }): Promise<{ attempt: PaymentAttemptRecord; bookingExpired: boolean }> {
    return this.withBookingLock(input.bookingId, async () => {
      const attempt = await this.updateAttempt(input.attemptId, {
        status: PaymentStatus.FAILED,
        webhookEventId: input.webhookEventId,
        errorMessage: input.errorMessage,
        rawPayload: input.rawPayload,
        now: input.now,
      });

      const booking = this.venueRepo.bookings.get(input.bookingId);
      if (booking && isBookingLeaseExpired(booking, input.now)) {
        await this.venueRepo.transitionBookingStatusAtomic({
          bookingId: booking.id,
          toStatus: BookingStatus.EXPIRED,
          actorId: null,
          reason: "Kapora ödeme süresi doldu ve ödeme başarısız oldu",
          now: input.now,
          holdExpiresAt: null,
          depositExpiresAt: null,
        });
        const deposit = await this.getDepositByBookingId(booking.id);
        if (deposit && deposit.status === PaymentStatus.PENDING) {
          this.deposits.set(deposit.id, {
            ...deposit,
            status: PaymentStatus.FAILED,
            updatedAt: input.now,
          });
        }
        return { attempt, bookingExpired: true };
      }

      return { attempt, bookingExpired: false };
    });
  }

  async expireUnpaidDepositsAndBookingsAtomic(
    now: Date,
    tenantId?: string
  ): Promise<ExpiredDepositItem[]> {
    if (tenantId) createTenantFilter(tenantId);
    const candidates: Array<{ id: string; previousStatus: BookingStatus }> = [];
    for (const b of this.venueRepo.bookings.values()) {
      if (tenantId && b.tenantId !== tenantId) continue;
      if (isBookingLeaseExpired(b, now)) {
        candidates.push({ id: b.id, previousStatus: b.status });
      }
    }

    const expiredItems: ExpiredDepositItem[] = [];
    for (const c of candidates) {
      const item = await this.withBookingLock(c.id, async () => {
        const fresh = this.venueRepo.bookings.get(c.id);
        if (!fresh || !isBookingLeaseExpired(fresh, now)) return null;

        const previousStatus = fresh.status;
        await this.venueRepo.transitionBookingStatusAtomic({
          bookingId: fresh.id,
          expectedFromStatuses: [previousStatus],
          toStatus: BookingStatus.EXPIRED,
          actorId: null,
          reason:
            previousStatus === BookingStatus.HOLD
              ? "Geçici slot kilidi (HOLD) süresi doldu"
              : "Kapora ödeme süresi doldu; slot serbest bırakıldı",
          now,
          holdExpiresAt: null,
          depositExpiresAt: null,
        });

        const deposit = await this.getDepositByBookingId(fresh.id);
        if (deposit && deposit.status === PaymentStatus.PENDING) {
          this.deposits.set(deposit.id, {
            ...deposit,
            status: PaymentStatus.FAILED,
            updatedAt: now,
          });
        }

        for (const a of this.attempts.values()) {
          if (a.bookingId === fresh.id && a.status === PaymentStatus.PENDING) {
            this.attempts.set(a.id, {
              ...a,
              status: PaymentStatus.FAILED,
              errorMessage: "Kapora ödeme süresi dolduğu için deneme sonlandırıldı.",
              updatedAt: now,
            });
          }
        }

        return {
          bookingId: fresh.id,
          tenantId: fresh.tenantId,
          pitchId: fresh.pitchId,
          businessDate: fresh.businessDate,
          previousStatus,
          depositId: deposit?.id ?? null,
        } satisfies ExpiredDepositItem;
      });

      if (item) {
        expiredItems.push(item);
      }
    }

    return expiredItems;
  }

  async refundDepositAndCancelBookingAtomic(input: {
    bookingId: string;
    depositId: string;
    actorId: string | null;
    refundAmountInCents: number;
    reason: string;
    providerRefundId: string;
    now: Date;
  }): Promise<{
    deposit: DepositRecord;
    bookingCancelled: boolean;
    bookingStatus: BookingStatus;
  }> {
    return this.withBookingLock(input.bookingId, async () => {
      const booking = this.venueRepo.bookings.get(input.bookingId);
      if (!booking) {
        throw new PaymentError("NOT_FOUND", "Rezervasyon kaydı bulunamadı.", 404);
      }

      const deposit = this.deposits.get(input.depositId);
      if (!deposit) {
        throw new PaymentError("NOT_FOUND", "Kapora kaydı bulunamadı.", 404);
      }

      const updatedDeposit: DepositRecord = {
        ...deposit,
        status: PaymentStatus.REFUNDED,
        refundedAt: input.now,
        refundAmountInCents: input.refundAmountInCents,
        refundReason: input.reason,
        updatedAt: input.now,
      };
      this.deposits.set(updatedDeposit.id, updatedDeposit);

      for (const a of this.attempts.values()) {
        if (a.bookingId === booking.id && a.status === PaymentStatus.SUCCESS) {
          this.attempts.set(a.id, {
            ...a,
            status: PaymentStatus.REFUNDED,
            updatedAt: input.now,
          });
        }
      }

      let bookingCancelled = false;
      let finalStatus = booking.status;

      if (canTransitionBookingStatus(booking.status, BookingStatus.CANCELLED)) {
        await this.venueRepo.transitionBookingStatusAtomic({
          bookingId: booking.id,
          toStatus: BookingStatus.CANCELLED,
          actorId: input.actorId,
          reason: `Kapora iadesi ve iptal: ${input.reason}`,
          metadata: JSON.stringify({
            providerRefundId: input.providerRefundId,
            refundAmountInCents: input.refundAmountInCents,
          }),
          now: input.now,
          holdExpiresAt: null,
          depositExpiresAt: null,
          cancellationReason: input.reason,
          cancelledAt: input.now,
        });
        bookingCancelled = true;
        finalStatus = BookingStatus.CANCELLED;
      }

      return {
        deposit: updatedDeposit,
        bookingCancelled,
        bookingStatus: finalStatus,
      };
    });
  }
}

export type BookingSummaryForPayment = Pick<
  BookingDetailsRecord,
  | "id"
  | "tenantId"
  | "tenantName"
  | "tenantSlug"
  | "branchName"
  | "pitchName"
  | "userId"
  | "userFullName"
  | "businessDate"
  | "startTime"
  | "endTime"
  | "status"
  | "totalPriceInCents"
  | "depositPriceInCents"
>;
