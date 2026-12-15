import crypto from "node:crypto";
import {
  BookingStatus,
  MAX_WAITLIST_ENTRIES_PER_SLOT,
  NotificationChannel,
  NotificationType,
  OfferStatus,
  WaitlistStatus,
  buildWaitlistSlotKey,
  createTenantFilter,
  doSlotsOverlap,
  isActiveWaitlistStatus,
  isBookingLeaseExpired,
  isSlotOccupiedByStatus,
  prisma,
  type Prisma,
  type PrismaClient,
} from "@halisaha/database";
import type { InMemoryVenueRepository } from "@/lib/venue";
import { WaitlistError } from "./errors";

export interface WaitlistEntryRecord {
  id: string;
  tenantId: string;
  pitchId: string;
  userId: string;
  userFullName?: string | undefined;
  bookingId: string | null;
  businessDate: string;
  startTime: Date;
  endTime: Date;
  queuePosition: number;
  status: WaitlistStatus;
  statusReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WaitlistEntryDetailsRecord extends WaitlistEntryRecord {
  pitchName: string;
  branchId: string;
  branchName: string;
  tenantName: string;
  tenantSlug: string;
  tenantTimezone: string;
}

export interface OfferRecord {
  id: string;
  tenantId: string;
  waitlistEntryId: string;
  pitchId: string;
  userId: string;
  bookingId: string | null;
  startTime: Date;
  endTime: Date;
  expiresAt: Date;
  status: OfferStatus;
  respondedAt: Date | null;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NotificationRecord {
  id: string;
  tenantId: string | null;
  userId: string;
  channel: NotificationChannel;
  type: NotificationType;
  title: string;
  content: string;
  entityType: string | null;
  entityId: string | null;
  dedupeKey: string | null;
  isRead: boolean;
  sentAt: Date | null;
  createdAt: Date;
}

export interface WaitlistSlotDescriptor {
  tenantId: string;
  pitchId: string;
  businessDate: string;
  startTime: Date;
  endTime: Date;
}

export interface ExpiredOfferResult {
  offerId: string;
  waitlistEntryId: string;
  bookingId: string | null;
  tenantId: string;
  pitchId: string;
  userId: string;
  businessDate: string;
  startTime: Date;
  endTime: Date;
}

export type IssueNextOfferResult =
  | {
      outcome: "OFFER_ISSUED";
      offer: OfferRecord;
      entry: WaitlistEntryRecord;
      holdBookingId: string;
    }
  | {
      outcome: "NO_WAITING_ENTRIES" | "SLOT_BUSY_OR_ALREADY_OFFERED";
    };

export interface WaitlistRepository {
  createWaitlistEntryAtomic(input: {
    tenantId: string;
    pitchId: string;
    userId: string;
    userFullName?: string | undefined;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    now: Date;
  }): Promise<{ entry: WaitlistEntryRecord; sourceBookingId: string }>;

  cancelWaitlistEntryAtomic(input: {
    entryId: string;
    reason: string;
    now: Date;
  }): Promise<WaitlistEntryRecord>;

  getWaitlistEntryById(entryId: string): Promise<WaitlistEntryDetailsRecord | null>;

  listWaitlistEntriesByUser(userId: string): Promise<WaitlistEntryDetailsRecord[]>;

  listWaitlistEntriesByTenant(
    tenantId: string,
    filters?: {
      businessDate?: string | undefined;
      pitchId?: string | undefined;
      status?: WaitlistStatus | undefined;
    }
  ): Promise<WaitlistEntryDetailsRecord[]>;

  listWaitlistEntriesBySlot(
    tenantId: string,
    pitchId: string,
    startTime: Date,
    endTime: Date
  ): Promise<WaitlistEntryRecord[]>;

  listSlotsWithWaitingEntries(tenantId?: string): Promise<WaitlistSlotDescriptor[]>;

  getActiveWaitlistCountsInWindow(
    tenantId: string,
    windowStart: Date,
    windowEnd: Date,
    pitchId?: string
  ): Promise<Map<string, number>>;

  getOfferById(offerId: string): Promise<OfferRecord | null>;

  getOfferByBookingId(bookingId: string): Promise<OfferRecord | null>;

  listOffersByEntryIds(entryIds: string[]): Promise<OfferRecord[]>;

  expirePendingOffersAtomic(now: Date, tenantId?: string): Promise<ExpiredOfferResult[]>;

  closeWaitingEntriesForSlotAtomic(input: {
    tenantId: string;
    pitchId: string;
    startTime: Date;
    endTime: Date;
    reason: string;
    now: Date;
  }): Promise<WaitlistEntryRecord[]>;

  issueNextOfferForSlotAtomic(input: {
    tenantId: string;
    pitchId: string;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    offerTimeLimitMinutes: number;
    totalPriceInCents: number;
    depositPriceInCents: number;
    bufferDurationMinutes: number;
    now: Date;
  }): Promise<IssueNextOfferResult>;

  acceptOfferAtomic(input: {
    offerId: string;
    userId: string;
    now: Date;
  }): Promise<{ offer: OfferRecord; entry: WaitlistEntryRecord; bookingId: string }>;

  rejectOfferAtomic(input: {
    offerId: string;
    userId: string;
    reason: string;
    now: Date;
  }): Promise<{
    offer: OfferRecord;
    entry: WaitlistEntryRecord;
    businessDate: string;
  }>;

  cancelPendingOfferForBookingAtomic(input: {
    bookingId: string;
    reason: string;
    now: Date;
  }): Promise<OfferRecord | null>;

  createNotificationIdempotent(input: {
    tenantId: string;
    userId: string;
    channel: NotificationChannel;
    type: NotificationType;
    title: string;
    content: string;
    entityType?: string | null | undefined;
    entityId?: string | null | undefined;
    dedupeKey?: string | null | undefined;
    now: Date;
  }): Promise<{ inserted: boolean; notification: NotificationRecord }>;

  listNotificationsByUser(userId: string, limit?: number): Promise<NotificationRecord[]>;

  markNotificationRead(notificationId: string, userId: string): Promise<NotificationRecord | null>;
}

function isPgConflictError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string; meta?: { code?: string } };
  if (e.code === "P2002" || e.code === "P2034") return true;
  if (e.meta?.code === "23P01" || e.meta?.code === "23505" || e.meta?.code === "40001") return true;
  const msg = e.message ?? "";
  return (
    msg.includes("no_overlapping_active_bookings") ||
    msg.includes("no_overlapping_pending_offers") ||
    msg.includes("waitlist_entries_unique_active_user_slot") ||
    msg.includes("waitlist_entries_slot_queue_position_key") ||
    msg.includes("23P01")
  );
}

// -----------------------------------------------------------------------------
// PRISMA REPOSITORY (PRODUCTION POSTGRESQL)
// -----------------------------------------------------------------------------

export class PrismaWaitlistRepository implements WaitlistRepository {
  private readonly db: PrismaClient;

  constructor(db: PrismaClient = prisma) {
    this.db = db;
  }

  private mapEntryDetails(
    row: Prisma.WaitlistEntryGetPayload<{
      include: {
        user: { select: { fullName: true } };
        pitch: {
          select: {
            name: true;
            branchId: true;
            branch: { select: { name: true } };
            tenant: { select: { name: true; slug: true; timezone: true } };
          };
        };
      };
    }>
  ): WaitlistEntryDetailsRecord {
    return {
      id: row.id,
      tenantId: row.tenantId,
      pitchId: row.pitchId,
      userId: row.userId,
      userFullName: row.user.fullName,
      bookingId: row.bookingId,
      businessDate: row.businessDate,
      startTime: row.startTime,
      endTime: row.endTime,
      queuePosition: row.queuePosition,
      status: row.status,
      statusReason: row.statusReason,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      pitchName: row.pitch.name,
      branchId: row.pitch.branchId,
      branchName: row.pitch.branch.name,
      tenantName: row.pitch.tenant.name,
      tenantSlug: row.pitch.tenant.slug,
      tenantTimezone: row.pitch.tenant.timezone,
    };
  }

  async createWaitlistEntryAtomic(input: {
    tenantId: string;
    pitchId: string;
    userId: string;
    userFullName?: string | undefined;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    now: Date;
  }): Promise<{ entry: WaitlistEntryRecord; sourceBookingId: string }> {
    createTenantFilter(input.tenantId);
    try {
      return await this.db.$transaction(async (tx) => {
        // Slot satırlarını kilitlemek için ilgili aktif rezervasyonu oku
        const activeBookings = await tx.booking.findMany({
          where: {
            tenantId: input.tenantId,
            pitchId: input.pitchId,
            startTime: input.startTime,
            endTime: input.endTime,
            status: {
              in: [BookingStatus.HOLD, BookingStatus.DEPOSIT_PENDING, BookingStatus.CONFIRMED],
            },
          },
        });

        const depositPending = activeBookings.find(
          (b) => b.status === BookingStatus.DEPOSIT_PENDING && !isBookingLeaseExpired(b, input.now)
        );

        if (!depositPending) {
          throw new WaitlistError(
            "SLOT_NOT_ELIGIBLE",
            "Bekleme listesine yalnızca kapora ödemesi bekleyen (Revize) ve süresi dolmamış slotlar için katılabilirsiniz.",
            409
          );
        }

        if (depositPending.userId === input.userId) {
          throw new WaitlistError(
            "OWN_BOOKING_FORBIDDEN",
            "Kendi kapora bekleyen rezervasyonunuzun bekleme listesine katılamazsınız.",
            409
          );
        }

        const existingEntries = await tx.waitlistEntry.findMany({
          where: {
            tenantId: input.tenantId,
            pitchId: input.pitchId,
            startTime: input.startTime,
            endTime: input.endTime,
          },
          orderBy: { queuePosition: "asc" },
        });

        const activeEntries = existingEntries.filter((e) => isActiveWaitlistStatus(e.status));
        if (activeEntries.some((e) => e.userId === input.userId)) {
          throw new WaitlistError(
            "DUPLICATE_WAITLIST_ENTRY",
            "Bu slot için zaten aktif bir bekleme listesi talebiniz bulunmaktadır.",
            409
          );
        }

        if (activeEntries.length >= MAX_WAITLIST_ENTRIES_PER_SLOT) {
          throw new WaitlistError(
            "WAITLIST_FULL",
            `Bu slot için bekleme listesi kapasitesi dolmuştur (en fazla ${MAX_WAITLIST_ENTRIES_PER_SLOT} takım).`,
            409
          );
        }

        const maxPos = existingEntries.reduce(
          (max, item) => (item.queuePosition > max ? item.queuePosition : max),
          0
        );

        const created = await tx.waitlistEntry.create({
          data: {
            tenantId: input.tenantId,
            pitchId: input.pitchId,
            userId: input.userId,
            bookingId: depositPending.id,
            businessDate: input.businessDate,
            startTime: input.startTime,
            endTime: input.endTime,
            queuePosition: maxPos + 1,
            status: WaitlistStatus.WAITING,
          },
        });

        return { entry: created, sourceBookingId: depositPending.id };
      });
    } catch (error) {
      if (error instanceof WaitlistError) throw error;
      if (isPgConflictError(error)) {
        throw new WaitlistError(
          "DUPLICATE_WAITLIST_ENTRY",
          "Aynı slot için mükerrer veya çakışan bekleme listesi talebi engellendi.",
          409
        );
      }
      throw error;
    }
  }

  async cancelWaitlistEntryAtomic(input: {
    entryId: string;
    reason: string;
    now: Date;
  }): Promise<WaitlistEntryRecord> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.waitlistEntry.findUnique({ where: { id: input.entryId } });
      if (!existing) {
        throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı bulunamadı.", 404);
      }
      if (existing.status !== WaitlistStatus.WAITING) {
        throw new WaitlistError(
          "INVALID_STATE_TRANSITION",
          "Yalnızca sırada bekleyen (WAITING) talepler iptal edilebilir. Aktif teklifinizi reddetmek için teklif ret işlemini kullanın.",
          409
        );
      }

      const res = await tx.waitlistEntry.updateMany({
        where: { id: input.entryId, status: WaitlistStatus.WAITING },
        data: {
          status: WaitlistStatus.CANCELLED,
          statusReason: input.reason,
          updatedAt: input.now,
        },
      });
      if (res.count === 0) {
        throw new WaitlistError(
          "INVALID_STATE_TRANSITION",
          "Bekleme listesi kaydı eşzamanlı olarak güncellendi; iptal edilemedi.",
          409
        );
      }

      const updated = await tx.waitlistEntry.findUnique({ where: { id: input.entryId } });
      if (!updated) {
        throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı bulunamadı.", 404);
      }
      return updated;
    });
  }

  async getWaitlistEntryById(entryId: string): Promise<WaitlistEntryDetailsRecord | null> {
    const row = await this.db.waitlistEntry.findUnique({
      where: { id: entryId },
      include: {
        user: { select: { fullName: true } },
        pitch: {
          select: {
            name: true,
            branchId: true,
            branch: { select: { name: true } },
            tenant: { select: { name: true, slug: true, timezone: true } },
          },
        },
      },
    });
    return row ? this.mapEntryDetails(row) : null;
  }

  async listWaitlistEntriesByUser(userId: string): Promise<WaitlistEntryDetailsRecord[]> {
    const rows = await this.db.waitlistEntry.findMany({
      where: { userId },
      include: {
        user: { select: { fullName: true } },
        pitch: {
          select: {
            name: true,
            branchId: true,
            branch: { select: { name: true } },
            tenant: { select: { name: true, slug: true, timezone: true } },
          },
        },
      },
      orderBy: [{ startTime: "asc" }, { createdAt: "desc" }],
    });
    return rows.map((r) => this.mapEntryDetails(r));
  }

  async listWaitlistEntriesByTenant(
    tenantId: string,
    filters?: {
      businessDate?: string | undefined;
      pitchId?: string | undefined;
      status?: WaitlistStatus | undefined;
    }
  ): Promise<WaitlistEntryDetailsRecord[]> {
    const rows = await this.db.waitlistEntry.findMany({
      where: {
        ...createTenantFilter(tenantId),
        ...(filters?.businessDate ? { businessDate: filters.businessDate } : {}),
        ...(filters?.pitchId ? { pitchId: filters.pitchId } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
      },
      include: {
        user: { select: { fullName: true } },
        pitch: {
          select: {
            name: true,
            branchId: true,
            branch: { select: { name: true } },
            tenant: { select: { name: true, slug: true, timezone: true } },
          },
        },
      },
      orderBy: [{ startTime: "asc" }, { queuePosition: "asc" }],
    });
    return rows.map((r) => this.mapEntryDetails(r));
  }

  async listWaitlistEntriesBySlot(
    tenantId: string,
    pitchId: string,
    startTime: Date,
    endTime: Date
  ): Promise<WaitlistEntryRecord[]> {
    return this.db.waitlistEntry.findMany({
      where: {
        ...createTenantFilter(tenantId),
        pitchId,
        startTime,
        endTime,
      },
      orderBy: { queuePosition: "asc" },
    });
  }

  async listSlotsWithWaitingEntries(tenantId?: string): Promise<WaitlistSlotDescriptor[]> {
    const rows = await this.db.waitlistEntry.findMany({
      where: {
        ...(tenantId ? createTenantFilter(tenantId) : {}),
        status: WaitlistStatus.WAITING,
      },
      select: {
        tenantId: true,
        pitchId: true,
        businessDate: true,
        startTime: true,
        endTime: true,
      },
      orderBy: [{ startTime: "asc" }, { queuePosition: "asc" }],
    });

    const unique = new Map<string, WaitlistSlotDescriptor>();
    for (const row of rows) {
      const key = buildWaitlistSlotKey(row.tenantId, row.pitchId, row.startTime, row.endTime);
      if (!unique.has(key)) {
        unique.set(key, row);
      }
    }
    return Array.from(unique.values());
  }

  async getActiveWaitlistCountsInWindow(
    tenantId: string,
    windowStart: Date,
    windowEnd: Date,
    pitchId?: string
  ): Promise<Map<string, number>> {
    const rows = await this.db.waitlistEntry.findMany({
      where: {
        ...createTenantFilter(tenantId),
        ...(pitchId ? { pitchId } : {}),
        status: { in: [WaitlistStatus.WAITING, WaitlistStatus.OFFERED] },
        startTime: { lt: windowEnd },
        endTime: { gt: windowStart },
      },
      select: {
        tenantId: true,
        pitchId: true,
        startTime: true,
        endTime: true,
      },
    });

    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = buildWaitlistSlotKey(row.tenantId, row.pitchId, row.startTime, row.endTime);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }

  async getOfferById(offerId: string): Promise<OfferRecord | null> {
    return this.db.offer.findUnique({ where: { id: offerId } });
  }

  async getOfferByBookingId(bookingId: string): Promise<OfferRecord | null> {
    return this.db.offer.findUnique({ where: { bookingId } });
  }

  async listOffersByEntryIds(entryIds: string[]): Promise<OfferRecord[]> {
    if (entryIds.length === 0) return [];
    return this.db.offer.findMany({
      where: { waitlistEntryId: { in: entryIds } },
      orderBy: { createdAt: "desc" },
    });
  }

  async expirePendingOffersAtomic(now: Date, tenantId?: string): Promise<ExpiredOfferResult[]> {
    const expiredCandidates = await this.db.offer.findMany({
      where: {
        ...(tenantId ? createTenantFilter(tenantId) : {}),
        status: OfferStatus.PENDING,
        expiresAt: { lte: now },
      },
      include: {
        waitlistEntry: { select: { businessDate: true } },
      },
    });

    const results: ExpiredOfferResult[] = [];
    for (const offer of expiredCandidates) {
      const processed = await this.db.$transaction(async (tx) => {
        const updatedOffer = await tx.offer.updateMany({
          where: { id: offer.id, status: OfferStatus.PENDING },
          data: { status: OfferStatus.EXPIRED, updatedAt: now },
        });
        if (updatedOffer.count === 0) return null;

        await tx.waitlistEntry.updateMany({
          where: { id: offer.waitlistEntryId, status: WaitlistStatus.OFFERED },
          data: {
            status: WaitlistStatus.EXPIRED,
            statusReason: "Teklif süresi dolduğu için hak sıradaki takıma devredildi.",
            updatedAt: now,
          },
        });

        if (offer.bookingId) {
          const booking = await tx.booking.findUnique({ where: { id: offer.bookingId } });
          if (booking && booking.status === BookingStatus.HOLD) {
            const bUpd = await tx.booking.updateMany({
              where: { id: booking.id, status: BookingStatus.HOLD },
              data: {
                status: BookingStatus.EXPIRED,
                holdExpiresAt: null,
                depositExpiresAt: null,
                updatedAt: now,
              },
            });
            if (bUpd.count > 0) {
              await tx.bookingEvent.create({
                data: {
                  tenantId: booking.tenantId,
                  bookingId: booking.id,
                  actorId: null,
                  fromStatus: BookingStatus.HOLD,
                  toStatus: BookingStatus.EXPIRED,
                  reason: "Bekleme listesi teklif süresi dolduğu için geçici kilit serbest bırakıldı",
                  metadata: JSON.stringify({ offerId: offer.id }),
                  createdAt: now,
                },
              });
            }
          }
        }

        return {
          offerId: offer.id,
          waitlistEntryId: offer.waitlistEntryId,
          bookingId: offer.bookingId,
          tenantId: offer.tenantId,
          pitchId: offer.pitchId,
          userId: offer.userId,
          businessDate: offer.waitlistEntry.businessDate,
          startTime: offer.startTime,
          endTime: offer.endTime,
        } satisfies ExpiredOfferResult;
      });

      if (processed) {
        results.push(processed);
      }
    }

    return results;
  }

  async closeWaitingEntriesForSlotAtomic(input: {
    tenantId: string;
    pitchId: string;
    startTime: Date;
    endTime: Date;
    reason: string;
    now: Date;
  }): Promise<WaitlistEntryRecord[]> {
    createTenantFilter(input.tenantId);
    return this.db.$transaction(async (tx) => {
      const waiting = await tx.waitlistEntry.findMany({
        where: {
          tenantId: input.tenantId,
          pitchId: input.pitchId,
          startTime: input.startTime,
          endTime: input.endTime,
          status: WaitlistStatus.WAITING,
        },
        orderBy: { queuePosition: "asc" },
      });

      if (waiting.length === 0) return [];

      await tx.waitlistEntry.updateMany({
        where: {
          id: { in: waiting.map((w) => w.id) },
          status: WaitlistStatus.WAITING,
        },
        data: {
          status: WaitlistStatus.CANCELLED,
          statusReason: input.reason,
          updatedAt: input.now,
        },
      });

      return waiting.map((w) => ({
        ...w,
        status: WaitlistStatus.CANCELLED,
        statusReason: input.reason,
        updatedAt: input.now,
      }));
    });
  }

  async issueNextOfferForSlotAtomic(input: {
    tenantId: string;
    pitchId: string;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    offerTimeLimitMinutes: number;
    totalPriceInCents: number;
    depositPriceInCents: number;
    bufferDurationMinutes: number;
    now: Date;
  }): Promise<IssueNextOfferResult> {
    createTenantFilter(input.tenantId);
    const bufferMs = Math.max(0, input.bufferDurationMinutes) * 60 * 1000;
    const checkStart = new Date(input.startTime.getTime() - bufferMs);
    const checkEnd = new Date(input.endTime.getTime() + bufferMs);
    const offerExpiresAt = new Date(
      input.now.getTime() + Math.max(1, input.offerTimeLimitMinutes) * 60 * 1000
    );

    try {
      return await this.db.$transaction(async (tx) => {
        // 1. Çakışan aktif rezervasyon var mı?
        const overlappingBookings = await tx.booking.findMany({
          where: {
            pitchId: input.pitchId,
            status: {
              in: [BookingStatus.HOLD, BookingStatus.DEPOSIT_PENDING, BookingStatus.CONFIRMED],
            },
            startTime: { lt: checkEnd },
            endTime: { gt: checkStart },
          },
        });
        const activeBooking = overlappingBookings.find((b) => !isBookingLeaseExpired(b, input.now));
        if (activeBooking) {
          return { outcome: "SLOT_BUSY_OR_ALREADY_OFFERED" } as const;
        }

        // 2. Çakışan PENDING teklif var mı?
        const overlappingPendingOffer = await tx.offer.findFirst({
          where: {
            pitchId: input.pitchId,
            status: OfferStatus.PENDING,
            startTime: { lt: input.endTime },
            endTime: { gt: input.startTime },
          },
        });
        if (overlappingPendingOffer) {
          return { outcome: "SLOT_BUSY_OR_ALREADY_OFFERED" } as const;
        }

        // 3. Sıradaki ilk WAITING kaydı seç
        const nextEntry = await tx.waitlistEntry.findFirst({
          where: {
            tenantId: input.tenantId,
            pitchId: input.pitchId,
            startTime: input.startTime,
            endTime: input.endTime,
            status: WaitlistStatus.WAITING,
          },
          orderBy: [{ queuePosition: "asc" }, { createdAt: "asc" }],
        });

        if (!nextEntry) {
          return { outcome: "NO_WAITING_ENTRIES" } as const;
        }

        // 4. Bekleme kaydını koşullu olarak OFFERED yap
        const claimRes = await tx.waitlistEntry.updateMany({
          where: { id: nextEntry.id, status: WaitlistStatus.WAITING },
          data: {
            status: WaitlistStatus.OFFERED,
            statusReason: "Sıradaki takıma süreli teklif gönderildi.",
            updatedAt: input.now,
          },
        });
        if (claimRes.count === 0) {
          return { outcome: "SLOT_BUSY_OR_ALREADY_OFFERED" } as const;
        }

        // 5. Atomik slot kilidi (HOLD rezervasyon) oluştur — no_overlapping_active_bookings korumalı
        const holdBooking = await tx.booking.create({
          data: {
            tenantId: input.tenantId,
            pitchId: input.pitchId,
            userId: nextEntry.userId,
            businessDate: input.businessDate,
            startTime: input.startTime,
            endTime: input.endTime,
            status: BookingStatus.HOLD,
            totalPriceInCents: input.totalPriceInCents,
            depositPriceInCents: input.depositPriceInCents,
            notes: "[Bekleme Listesi Teklifi]",
            holdExpiresAt: offerExpiresAt,
            depositExpiresAt: null,
          },
        });

        await tx.bookingEvent.create({
          data: {
            tenantId: input.tenantId,
            bookingId: holdBooking.id,
            actorId: null,
            fromStatus: BookingStatus.HOLD,
            toStatus: BookingStatus.HOLD,
            reason: "Bekleme listesi teklifi için atomik slot kilidi (HOLD) oluşturuldu",
            metadata: JSON.stringify({
              waitlistEntryId: nextEntry.id,
              queuePosition: nextEntry.queuePosition,
              offerExpiresAt: offerExpiresAt.toISOString(),
            }),
            createdAt: input.now,
          },
        });

        // 6. Teklifi oluştur — no_overlapping_pending_offers korumalı
        const offer = await tx.offer.create({
          data: {
            tenantId: input.tenantId,
            waitlistEntryId: nextEntry.id,
            pitchId: input.pitchId,
            userId: nextEntry.userId,
            bookingId: holdBooking.id,
            startTime: input.startTime,
            endTime: input.endTime,
            expiresAt: offerExpiresAt,
            status: OfferStatus.PENDING,
          },
        });

        return {
          outcome: "OFFER_ISSUED",
          offer,
          entry: {
            ...nextEntry,
            status: WaitlistStatus.OFFERED,
            statusReason: "Sıradaki takıma süreli teklif gönderildi.",
            updatedAt: input.now,
          },
          holdBookingId: holdBooking.id,
        } as const;
      });
    } catch (error) {
      if (isPgConflictError(error)) {
        return { outcome: "SLOT_BUSY_OR_ALREADY_OFFERED" };
      }
      throw error;
    }
  }

  async acceptOfferAtomic(input: {
    offerId: string;
    userId: string;
    now: Date;
  }): Promise<{ offer: OfferRecord; entry: WaitlistEntryRecord; bookingId: string }> {
    return this.db.$transaction(async (tx) => {
      const offer = await tx.offer.findUnique({ where: { id: input.offerId } });
      if (!offer) {
        throw new WaitlistError("NOT_FOUND", "Teklif bulunamadı.", 404);
      }
      if (offer.userId !== input.userId) {
        throw new WaitlistError("INVALID_STATE_TRANSITION", "Bu teklife erişim yetkiniz yok.", 403);
      }
      if (offer.status !== OfferStatus.PENDING) {
        throw new WaitlistError(
          "INVALID_STATE_TRANSITION",
          `Bu teklif artık yanıtlanamaz (mevcut durum: ${offer.status}).`,
          409
        );
      }
      if (offer.expiresAt.getTime() <= input.now.getTime()) {
        throw new WaitlistError(
          "OFFER_EXPIRED",
          "Teklifin yanıt süresi dolmuştur; slot sıradaki takıma devredilmektedir.",
          409
        );
      }
      if (!offer.bookingId) {
        throw new WaitlistError(
          "INVALID_STATE_TRANSITION",
          "Teklife bağlı geçici rezervasyon kilidi bulunamadı.",
          409
        );
      }

      const offerUpdate = await tx.offer.updateMany({
        where: { id: offer.id, status: OfferStatus.PENDING },
        data: {
          status: OfferStatus.ACCEPTED,
          respondedAt: input.now,
          updatedAt: input.now,
        },
      });
      if (offerUpdate.count === 0) {
        throw new WaitlistError("INVALID_STATE_TRANSITION", "Teklif eşzamanlı olarak güncellendi.", 409);
      }

      const bookingUpdate = await tx.booking.updateMany({
        where: { id: offer.bookingId, status: BookingStatus.HOLD },
        data: {
          status: BookingStatus.DEPOSIT_PENDING,
          holdExpiresAt: null,
          depositExpiresAt: offer.expiresAt,
          updatedAt: input.now,
        },
      });
      if (bookingUpdate.count === 0) {
        throw new WaitlistError(
          "OFFER_EXPIRED",
          "Teklife bağlı geçici slot kilidi artık geçerli değil.",
          409
        );
      }

      await tx.bookingEvent.create({
        data: {
          tenantId: offer.tenantId,
          bookingId: offer.bookingId,
          actorId: input.userId,
          fromStatus: BookingStatus.HOLD,
          toStatus: BookingStatus.DEPOSIT_PENDING,
          reason: "Bekleme listesi teklifi kabul edildi; kapora ödemesi bekleniyor",
          metadata: JSON.stringify({
            offerId: offer.id,
            depositExpiresAt: offer.expiresAt.toISOString(),
          }),
          createdAt: input.now,
        },
      });

      const entry = await tx.waitlistEntry.update({
        where: { id: offer.waitlistEntryId },
        data: {
          status: WaitlistStatus.ACCEPTED,
          statusReason: "Teklif kabul edildi; kapora ödemesi bekleniyor.",
          updatedAt: input.now,
        },
      });

      const updatedOffer = await tx.offer.findUnique({ where: { id: offer.id } });
      if (!updatedOffer) {
        throw new WaitlistError("NOT_FOUND", "Teklif okunamadı.", 404);
      }

      return { offer: updatedOffer, entry, bookingId: offer.bookingId };
    });
  }

  async rejectOfferAtomic(input: {
    offerId: string;
    userId: string;
    reason: string;
    now: Date;
  }): Promise<{
    offer: OfferRecord;
    entry: WaitlistEntryRecord;
    businessDate: string;
  }> {
    return this.db.$transaction(async (tx) => {
      const offer = await tx.offer.findUnique({ where: { id: input.offerId } });
      if (!offer) {
        throw new WaitlistError("NOT_FOUND", "Teklif bulunamadı.", 404);
      }
      if (offer.userId !== input.userId) {
        throw new WaitlistError("INVALID_STATE_TRANSITION", "Bu teklife erişim yetkiniz yok.", 403);
      }
      if (offer.status !== OfferStatus.PENDING) {
        throw new WaitlistError(
          "INVALID_STATE_TRANSITION",
          `Bu teklif zaten sonuçlanmış (${offer.status}).`,
          409
        );
      }

      const offerUpdate = await tx.offer.updateMany({
        where: { id: offer.id, status: OfferStatus.PENDING },
        data: {
          status: OfferStatus.REJECTED,
          respondedAt: input.now,
          rejectionReason: input.reason,
          updatedAt: input.now,
        },
      });
      if (offerUpdate.count === 0) {
        throw new WaitlistError("INVALID_STATE_TRANSITION", "Teklif eşzamanlı olarak güncellendi.", 409);
      }

      const entry = await tx.waitlistEntry.update({
        where: { id: offer.waitlistEntryId },
        data: {
          status: WaitlistStatus.CANCELLED,
          statusReason: `Teklif reddedildi: ${input.reason}`,
          updatedAt: input.now,
        },
      });

      if (offer.bookingId) {
        const bUpd = await tx.booking.updateMany({
          where: { id: offer.bookingId, status: BookingStatus.HOLD },
          data: {
            status: BookingStatus.EXPIRED,
            holdExpiresAt: null,
            depositExpiresAt: null,
            updatedAt: input.now,
          },
        });
        if (bUpd.count > 0) {
          await tx.bookingEvent.create({
            data: {
              tenantId: offer.tenantId,
              bookingId: offer.bookingId,
              actorId: input.userId,
              fromStatus: BookingStatus.HOLD,
              toStatus: BookingStatus.EXPIRED,
              reason: `Bekleme listesi teklifi reddedildi: ${input.reason}`,
              metadata: JSON.stringify({ offerId: offer.id }),
              createdAt: input.now,
            },
          });
        }
      }

      const updatedOffer = await tx.offer.findUnique({ where: { id: offer.id } });
      if (!updatedOffer) {
        throw new WaitlistError("NOT_FOUND", "Teklif okunamadı.", 404);
      }

      return { offer: updatedOffer, entry, businessDate: entry.businessDate };
    });
  }

  async cancelPendingOfferForBookingAtomic(input: {
    bookingId: string;
    reason: string;
    now: Date;
  }): Promise<OfferRecord | null> {
    return this.db.$transaction(async (tx) => {
      const offer = await tx.offer.findUnique({ where: { bookingId: input.bookingId } });
      if (!offer || offer.status !== OfferStatus.PENDING) return null;

      const updated = await tx.offer.update({
        where: { id: offer.id },
        data: {
          status: OfferStatus.REJECTED,
          respondedAt: input.now,
          rejectionReason: input.reason,
          updatedAt: input.now,
        },
      });

      await tx.waitlistEntry.updateMany({
        where: { id: offer.waitlistEntryId, status: WaitlistStatus.OFFERED },
        data: {
          status: WaitlistStatus.CANCELLED,
          statusReason: input.reason,
          updatedAt: input.now,
        },
      });

      return updated;
    });
  }

  async createNotificationIdempotent(input: {
    tenantId: string;
    userId: string;
    channel: NotificationChannel;
    type: NotificationType;
    title: string;
    content: string;
    entityType?: string | null | undefined;
    entityId?: string | null | undefined;
    dedupeKey?: string | null | undefined;
    now: Date;
  }): Promise<{ inserted: boolean; notification: NotificationRecord }> {
    createTenantFilter(input.tenantId);
    if (input.dedupeKey) {
      const existing = await this.db.notification.findUnique({
        where: { dedupeKey: input.dedupeKey },
      });
      if (existing) {
        return { inserted: false, notification: existing };
      }
    }

    try {
      const created = await this.db.notification.create({
        data: {
          tenantId: input.tenantId,
          userId: input.userId,
          channel: input.channel,
          type: input.type,
          title: input.title,
          content: input.content,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          dedupeKey: input.dedupeKey ?? null,
          isRead: false,
          sentAt: input.now,
          createdAt: input.now,
        },
      });
      return { inserted: true, notification: created };
    } catch (error) {
      if (input.dedupeKey && isPgConflictError(error)) {
        const existing = await this.db.notification.findUnique({
          where: { dedupeKey: input.dedupeKey },
        });
        if (existing) {
          return { inserted: false, notification: existing };
        }
      }
      throw error;
    }
  }

  async listNotificationsByUser(userId: string, limit = 50): Promise<NotificationRecord[]> {
    return this.db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: Math.max(1, Math.min(200, limit)),
    });
  }

  async markNotificationRead(
    notificationId: string,
    userId: string
  ): Promise<NotificationRecord | null> {
    const existing = await this.db.notification.findUnique({ where: { id: notificationId } });
    if (!existing || existing.userId !== userId) return null;
    if (existing.isRead) return existing;
    return this.db.notification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });
  }
}

// -----------------------------------------------------------------------------
// IN-MEMORY REPOSITORY (FAZ 7 UNIT / INTEGRATION / CONCURRENCY TESTS)
// -----------------------------------------------------------------------------

export class InMemoryWaitlistRepository implements WaitlistRepository {
  public readonly entries = new Map<string, WaitlistEntryRecord>();
  public readonly offers = new Map<string, OfferRecord>();
  public readonly notifications = new Map<string, NotificationRecord>();
  private readonly dedupeIndex = new Map<string, string>();
  private readonly slotLocks = new Map<string, Promise<void>>();
  private readonly venueRepo: InMemoryVenueRepository;

  constructor(venueRepo: InMemoryVenueRepository) {
    this.venueRepo = venueRepo;
  }

  private async withSlotLock<T>(slotKey: string, task: () => Promise<T>): Promise<T> {
    const prev = this.slotLocks.get(slotKey) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next);
    this.slotLocks.set(slotKey, chained);

    await prev;
    try {
      return await task();
    } finally {
      release();
      if (this.slotLocks.get(slotKey) === chained) {
        this.slotLocks.delete(slotKey);
      }
    }
  }

  private enrichEntry(entry: WaitlistEntryRecord): WaitlistEntryDetailsRecord {
    const pitch = this.venueRepo.pitches.get(entry.pitchId);
    const branch = pitch ? this.venueRepo.branches.get(pitch.branchId) : undefined;
    const tenant = this.venueRepo.tenants.get(entry.tenantId);

    return {
      ...entry,
      pitchName: pitch?.name ?? "Saha",
      branchId: branch?.id ?? pitch?.branchId ?? "",
      branchName: branch?.name ?? "Şube",
      tenantName: tenant?.name ?? "İşletme",
      tenantSlug: tenant?.slug ?? "",
      tenantTimezone: tenant?.timezone ?? "Europe/Istanbul",
    };
  }

  async createWaitlistEntryAtomic(input: {
    tenantId: string;
    pitchId: string;
    userId: string;
    userFullName?: string | undefined;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    now: Date;
  }): Promise<{ entry: WaitlistEntryRecord; sourceBookingId: string }> {
    createTenantFilter(input.tenantId);
    const slotKey = buildWaitlistSlotKey(
      input.tenantId,
      input.pitchId,
      input.startTime,
      input.endTime
    );

    return this.withSlotLock(slotKey, async () => {
      const bookings = Array.from(this.venueRepo.bookings.values()).filter(
        (b) =>
          b.tenantId === input.tenantId &&
          b.pitchId === input.pitchId &&
          b.startTime.getTime() === input.startTime.getTime() &&
          b.endTime.getTime() === input.endTime.getTime()
      );

      const depositPending = bookings.find(
        (b) => b.status === BookingStatus.DEPOSIT_PENDING && !isBookingLeaseExpired(b, input.now)
      );

      if (!depositPending) {
        throw new WaitlistError(
          "SLOT_NOT_ELIGIBLE",
          "Bekleme listesine yalnızca kapora ödemesi bekleyen (Revize) ve süresi dolmamış slotlar için katılabilirsiniz.",
          409
        );
      }

      if (depositPending.userId === input.userId) {
        throw new WaitlistError(
          "OWN_BOOKING_FORBIDDEN",
          "Kendi kapora bekleyen rezervasyonunuzun bekleme listesine katılamazsınız.",
          409
        );
      }

      const slotEntries = Array.from(this.entries.values()).filter(
        (e) =>
          e.tenantId === input.tenantId &&
          e.pitchId === input.pitchId &&
          e.startTime.getTime() === input.startTime.getTime() &&
          e.endTime.getTime() === input.endTime.getTime()
      );

      const activeEntries = slotEntries.filter((e) => isActiveWaitlistStatus(e.status));
      if (activeEntries.some((e) => e.userId === input.userId)) {
        throw new WaitlistError(
          "DUPLICATE_WAITLIST_ENTRY",
          "Bu slot için zaten aktif bir bekleme listesi talebiniz bulunmaktadır.",
          409
        );
      }

      if (activeEntries.length >= MAX_WAITLIST_ENTRIES_PER_SLOT) {
        throw new WaitlistError(
          "WAITLIST_FULL",
          `Bu slot için bekleme listesi kapasitesi dolmuştur (en fazla ${MAX_WAITLIST_ENTRIES_PER_SLOT} takım).`,
          409
        );
      }

      const maxPos = slotEntries.reduce(
        (max, item) => (item.queuePosition > max ? item.queuePosition : max),
        0
      );

      const created: WaitlistEntryRecord = {
        id: crypto.randomUUID(),
        tenantId: input.tenantId,
        pitchId: input.pitchId,
        userId: input.userId,
        userFullName: input.userFullName,
        bookingId: depositPending.id,
        businessDate: input.businessDate,
        startTime: input.startTime,
        endTime: input.endTime,
        queuePosition: maxPos + 1,
        status: WaitlistStatus.WAITING,
        statusReason: null,
        createdAt: input.now,
        updatedAt: input.now,
      };
      this.entries.set(created.id, created);
      return { entry: created, sourceBookingId: depositPending.id };
    });
  }

  async cancelWaitlistEntryAtomic(input: {
    entryId: string;
    reason: string;
    now: Date;
  }): Promise<WaitlistEntryRecord> {
    const existing = this.entries.get(input.entryId);
    if (!existing) {
      throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı bulunamadı.", 404);
    }

    const slotKey = buildWaitlistSlotKey(
      existing.tenantId,
      existing.pitchId,
      existing.startTime,
      existing.endTime
    );

    return this.withSlotLock(slotKey, async () => {
      const fresh = this.entries.get(input.entryId);
      if (!fresh) {
        throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı bulunamadı.", 404);
      }
      if (fresh.status !== WaitlistStatus.WAITING) {
        throw new WaitlistError(
          "INVALID_STATE_TRANSITION",
          "Yalnızca sırada bekleyen (WAITING) talepler iptal edilebilir. Aktif teklifinizi reddetmek için teklif ret işlemini kullanın.",
          409
        );
      }

      const updated: WaitlistEntryRecord = {
        ...fresh,
        status: WaitlistStatus.CANCELLED,
        statusReason: input.reason,
        updatedAt: input.now,
      };
      this.entries.set(updated.id, updated);
      return updated;
    });
  }

  async getWaitlistEntryById(entryId: string): Promise<WaitlistEntryDetailsRecord | null> {
    const entry = this.entries.get(entryId);
    return entry ? this.enrichEntry(entry) : null;
  }

  async listWaitlistEntriesByUser(userId: string): Promise<WaitlistEntryDetailsRecord[]> {
    return Array.from(this.entries.values())
      .filter((e) => e.userId === userId)
      .sort(
        (a, b) =>
          a.startTime.getTime() - b.startTime.getTime() ||
          b.createdAt.getTime() - a.createdAt.getTime()
      )
      .map((e) => this.enrichEntry(e));
  }

  async listWaitlistEntriesByTenant(
    tenantId: string,
    filters?: {
      businessDate?: string | undefined;
      pitchId?: string | undefined;
      status?: WaitlistStatus | undefined;
    }
  ): Promise<WaitlistEntryDetailsRecord[]> {
    createTenantFilter(tenantId);
    return Array.from(this.entries.values())
      .filter((e) => {
        if (e.tenantId !== tenantId) return false;
        if (filters?.businessDate && e.businessDate !== filters.businessDate) return false;
        if (filters?.pitchId && e.pitchId !== filters.pitchId) return false;
        if (filters?.status && e.status !== filters.status) return false;
        return true;
      })
      .sort(
        (a, b) =>
          a.startTime.getTime() - b.startTime.getTime() || a.queuePosition - b.queuePosition
      )
      .map((e) => this.enrichEntry(e));
  }

  async listWaitlistEntriesBySlot(
    tenantId: string,
    pitchId: string,
    startTime: Date,
    endTime: Date
  ): Promise<WaitlistEntryRecord[]> {
    createTenantFilter(tenantId);
    return Array.from(this.entries.values())
      .filter(
        (e) =>
          e.tenantId === tenantId &&
          e.pitchId === pitchId &&
          e.startTime.getTime() === startTime.getTime() &&
          e.endTime.getTime() === endTime.getTime()
      )
      .sort((a, b) => a.queuePosition - b.queuePosition);
  }

  async listSlotsWithWaitingEntries(tenantId?: string): Promise<WaitlistSlotDescriptor[]> {
    if (tenantId) createTenantFilter(tenantId);
    const unique = new Map<string, WaitlistSlotDescriptor>();
    const waiting = Array.from(this.entries.values())
      .filter((e) => e.status === WaitlistStatus.WAITING && (!tenantId || e.tenantId === tenantId))
      .sort(
        (a, b) =>
          a.startTime.getTime() - b.startTime.getTime() || a.queuePosition - b.queuePosition
      );

    for (const entry of waiting) {
      const key = buildWaitlistSlotKey(
        entry.tenantId,
        entry.pitchId,
        entry.startTime,
        entry.endTime
      );
      if (!unique.has(key)) {
        unique.set(key, {
          tenantId: entry.tenantId,
          pitchId: entry.pitchId,
          businessDate: entry.businessDate,
          startTime: entry.startTime,
          endTime: entry.endTime,
        });
      }
    }
    return Array.from(unique.values());
  }

  async getActiveWaitlistCountsInWindow(
    tenantId: string,
    windowStart: Date,
    windowEnd: Date,
    pitchId?: string
  ): Promise<Map<string, number>> {
    createTenantFilter(tenantId);
    const counts = new Map<string, number>();
    for (const entry of this.entries.values()) {
      if (entry.tenantId !== tenantId) continue;
      if (pitchId && entry.pitchId !== pitchId) continue;
      if (!isActiveWaitlistStatus(entry.status)) continue;
      if (entry.startTime >= windowEnd || entry.endTime <= windowStart) continue;
      const key = buildWaitlistSlotKey(
        entry.tenantId,
        entry.pitchId,
        entry.startTime,
        entry.endTime
      );
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }

  async getOfferById(offerId: string): Promise<OfferRecord | null> {
    return this.offers.get(offerId) ?? null;
  }

  async getOfferByBookingId(bookingId: string): Promise<OfferRecord | null> {
    for (const offer of this.offers.values()) {
      if (offer.bookingId === bookingId) return offer;
    }
    return null;
  }

  async listOffersByEntryIds(entryIds: string[]): Promise<OfferRecord[]> {
    const idSet = new Set(entryIds);
    return Array.from(this.offers.values())
      .filter((o) => idSet.has(o.waitlistEntryId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async expirePendingOffersAtomic(now: Date, tenantId?: string): Promise<ExpiredOfferResult[]> {
    if (tenantId) createTenantFilter(tenantId);
    const candidates = Array.from(this.offers.values()).filter(
      (o) =>
        o.status === OfferStatus.PENDING &&
        o.expiresAt.getTime() <= now.getTime() &&
        (!tenantId || o.tenantId === tenantId)
    );

    const results: ExpiredOfferResult[] = [];
    for (const candidate of candidates) {
      const slotKey = buildWaitlistSlotKey(
        candidate.tenantId,
        candidate.pitchId,
        candidate.startTime,
        candidate.endTime
      );
      const item = await this.withSlotLock(slotKey, async () => {
        const fresh = this.offers.get(candidate.id);
        if (!fresh || fresh.status !== OfferStatus.PENDING || fresh.expiresAt.getTime() > now.getTime()) {
          return null;
        }

        const expiredOffer: OfferRecord = {
          ...fresh,
          status: OfferStatus.EXPIRED,
          updatedAt: now,
        };
        this.offers.set(expiredOffer.id, expiredOffer);

        const entry = this.entries.get(fresh.waitlistEntryId);
        if (entry && entry.status === WaitlistStatus.OFFERED) {
          this.entries.set(entry.id, {
            ...entry,
            status: WaitlistStatus.EXPIRED,
            statusReason: "Teklif süresi dolduğu için hak sıradaki takıma devredildi.",
            updatedAt: now,
          });
        }

        if (fresh.bookingId) {
          const booking = this.venueRepo.bookings.get(fresh.bookingId);
          if (booking && booking.status === BookingStatus.HOLD) {
            await this.venueRepo.transitionBookingStatusAtomic({
              bookingId: booking.id,
              expectedFromStatuses: [BookingStatus.HOLD],
              toStatus: BookingStatus.EXPIRED,
              actorId: null,
              reason: "Bekleme listesi teklif süresi dolduğu için geçici kilit serbest bırakıldı",
              metadata: JSON.stringify({ offerId: fresh.id }),
              now,
              holdExpiresAt: null,
              depositExpiresAt: null,
            });
          }
        }

        return {
          offerId: fresh.id,
          waitlistEntryId: fresh.waitlistEntryId,
          bookingId: fresh.bookingId,
          tenantId: fresh.tenantId,
          pitchId: fresh.pitchId,
          userId: fresh.userId,
          businessDate: entry?.businessDate ?? "",
          startTime: fresh.startTime,
          endTime: fresh.endTime,
        } satisfies ExpiredOfferResult;
      });

      if (item) {
        results.push(item);
      }
    }

    return results;
  }

  async closeWaitingEntriesForSlotAtomic(input: {
    tenantId: string;
    pitchId: string;
    startTime: Date;
    endTime: Date;
    reason: string;
    now: Date;
  }): Promise<WaitlistEntryRecord[]> {
    createTenantFilter(input.tenantId);
    const slotKey = buildWaitlistSlotKey(
      input.tenantId,
      input.pitchId,
      input.startTime,
      input.endTime
    );

    return this.withSlotLock(slotKey, async () => {
      const closed: WaitlistEntryRecord[] = [];
      for (const entry of this.entries.values()) {
        if (
          entry.tenantId === input.tenantId &&
          entry.pitchId === input.pitchId &&
          entry.startTime.getTime() === input.startTime.getTime() &&
          entry.endTime.getTime() === input.endTime.getTime() &&
          entry.status === WaitlistStatus.WAITING
        ) {
          const updated: WaitlistEntryRecord = {
            ...entry,
            status: WaitlistStatus.CANCELLED,
            statusReason: input.reason,
            updatedAt: input.now,
          };
          this.entries.set(updated.id, updated);
          closed.push(updated);
        }
      }
      return closed.sort((a, b) => a.queuePosition - b.queuePosition);
    });
  }

  async issueNextOfferForSlotAtomic(input: {
    tenantId: string;
    pitchId: string;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    offerTimeLimitMinutes: number;
    totalPriceInCents: number;
    depositPriceInCents: number;
    bufferDurationMinutes: number;
    now: Date;
  }): Promise<IssueNextOfferResult> {
    createTenantFilter(input.tenantId);
    const slotKey = buildWaitlistSlotKey(
      input.tenantId,
      input.pitchId,
      input.startTime,
      input.endTime
    );

    return this.withSlotLock(slotKey, async () => {
      const bufferMs = Math.max(0, input.bufferDurationMinutes) * 60 * 1000;
      const candidateSlot = { startTime: input.startTime, endTime: input.endTime };

      // 1. Aktif çakışan rezervasyon var mı?
      for (const b of this.venueRepo.bookings.values()) {
        if (b.pitchId !== input.pitchId) continue;
        if (!isSlotOccupiedByStatus(b.status)) continue;
        if (isBookingLeaseExpired(b, input.now)) continue;
        const expanded = {
          startTime: new Date(b.startTime.getTime() - bufferMs),
          endTime: new Date(b.endTime.getTime() + bufferMs),
        };
        if (doSlotsOverlap(candidateSlot, expanded)) {
          return { outcome: "SLOT_BUSY_OR_ALREADY_OFFERED" } as const;
        }
      }

      // 2. Çakışan PENDING teklif var mı? (no_overlapping_pending_offers eşdeğeri)
      for (const o of this.offers.values()) {
        if (o.pitchId !== input.pitchId) continue;
        if (o.status !== OfferStatus.PENDING) continue;
        if (doSlotsOverlap(candidateSlot, { startTime: o.startTime, endTime: o.endTime })) {
          return { outcome: "SLOT_BUSY_OR_ALREADY_OFFERED" } as const;
        }
      }

      // 3. Sıradaki WAITING kaydı seç
      const nextEntry = Array.from(this.entries.values())
        .filter(
          (e) =>
            e.tenantId === input.tenantId &&
            e.pitchId === input.pitchId &&
            e.startTime.getTime() === input.startTime.getTime() &&
            e.endTime.getTime() === input.endTime.getTime() &&
            e.status === WaitlistStatus.WAITING
        )
        .sort(
          (a, b) =>
            a.queuePosition - b.queuePosition || a.createdAt.getTime() - b.createdAt.getTime()
        )[0];

      if (!nextEntry) {
        return { outcome: "NO_WAITING_ENTRIES" } as const;
      }

      const offerExpiresAt = new Date(
        input.now.getTime() + Math.max(1, input.offerTimeLimitMinutes) * 60 * 1000
      );

      // 4. Atomik HOLD rezervasyonu oluştur
      let holdBookingId: string;
      try {
        const holdBooking = await this.venueRepo.createBookingAtomic({
          tenantId: input.tenantId,
          pitchId: input.pitchId,
          userId: nextEntry.userId,
          userFullName: nextEntry.userFullName,
          businessDate: input.businessDate,
          startTime: input.startTime,
          endTime: input.endTime,
          status: BookingStatus.HOLD,
          totalPriceInCents: input.totalPriceInCents,
          depositPriceInCents: input.depositPriceInCents,
          notes: "[Bekleme Listesi Teklifi]",
          holdExpiresAt: offerExpiresAt,
          depositExpiresAt: null,
          bufferDurationMinutes: input.bufferDurationMinutes,
          now: input.now,
          actorId: null,
          eventReason: "Bekleme listesi teklifi için atomik slot kilidi (HOLD) oluşturuldu",
          eventMetadata: JSON.stringify({
            waitlistEntryId: nextEntry.id,
            queuePosition: nextEntry.queuePosition,
            offerExpiresAt: offerExpiresAt.toISOString(),
          }),
        });
        holdBookingId = holdBooking.id;
      } catch {
        return { outcome: "SLOT_BUSY_OR_ALREADY_OFFERED" } as const;
      }

      // 5. Bekleme kaydını OFFERED yap ve Offer oluştur
      const updatedEntry: WaitlistEntryRecord = {
        ...nextEntry,
        status: WaitlistStatus.OFFERED,
        statusReason: "Sıradaki takıma süreli teklif gönderildi.",
        updatedAt: input.now,
      };
      this.entries.set(updatedEntry.id, updatedEntry);

      const offer: OfferRecord = {
        id: crypto.randomUUID(),
        tenantId: input.tenantId,
        waitlistEntryId: updatedEntry.id,
        pitchId: input.pitchId,
        userId: updatedEntry.userId,
        bookingId: holdBookingId,
        startTime: input.startTime,
        endTime: input.endTime,
        expiresAt: offerExpiresAt,
        status: OfferStatus.PENDING,
        respondedAt: null,
        rejectionReason: null,
        createdAt: input.now,
        updatedAt: input.now,
      };
      this.offers.set(offer.id, offer);

      return {
        outcome: "OFFER_ISSUED",
        offer,
        entry: updatedEntry,
        holdBookingId,
      } as const;
    });
  }

  async acceptOfferAtomic(input: {
    offerId: string;
    userId: string;
    now: Date;
  }): Promise<{ offer: OfferRecord; entry: WaitlistEntryRecord; bookingId: string }> {
    const existing = this.offers.get(input.offerId);
    if (!existing) {
      throw new WaitlistError("NOT_FOUND", "Teklif bulunamadı.", 404);
    }

    const slotKey = buildWaitlistSlotKey(
      existing.tenantId,
      existing.pitchId,
      existing.startTime,
      existing.endTime
    );

    return this.withSlotLock(slotKey, async () => {
      const offer = this.offers.get(input.offerId);
      if (!offer) {
        throw new WaitlistError("NOT_FOUND", "Teklif bulunamadı.", 404);
      }
      if (offer.userId !== input.userId) {
        throw new WaitlistError("INVALID_STATE_TRANSITION", "Bu teklife erişim yetkiniz yok.", 403);
      }
      if (offer.status !== OfferStatus.PENDING) {
        throw new WaitlistError(
          "INVALID_STATE_TRANSITION",
          `Bu teklif artık yanıtlanamaz (mevcut durum: ${offer.status}).`,
          409
        );
      }
      if (offer.expiresAt.getTime() <= input.now.getTime()) {
        throw new WaitlistError(
          "OFFER_EXPIRED",
          "Teklifin yanıt süresi dolmuştur; slot sıradaki takıma devredilmektedir.",
          409
        );
      }
      if (!offer.bookingId) {
        throw new WaitlistError(
          "INVALID_STATE_TRANSITION",
          "Teklife bağlı geçici rezervasyon kilidi bulunamadı.",
          409
        );
      }

      await this.venueRepo.transitionBookingStatusAtomic({
        bookingId: offer.bookingId,
        expectedFromStatuses: [BookingStatus.HOLD],
        toStatus: BookingStatus.DEPOSIT_PENDING,
        actorId: input.userId,
        reason: "Bekleme listesi teklifi kabul edildi; kapora ödemesi bekleniyor",
        metadata: JSON.stringify({
          offerId: offer.id,
          depositExpiresAt: offer.expiresAt.toISOString(),
        }),
        now: input.now,
        rejectIfLeaseExpired: true,
        holdExpiresAt: null,
        depositExpiresAt: offer.expiresAt,
      });

      const updatedOffer: OfferRecord = {
        ...offer,
        status: OfferStatus.ACCEPTED,
        respondedAt: input.now,
        updatedAt: input.now,
      };
      this.offers.set(updatedOffer.id, updatedOffer);

      const entry = this.entries.get(offer.waitlistEntryId);
      if (!entry) {
        throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı bulunamadı.", 404);
      }
      const updatedEntry: WaitlistEntryRecord = {
        ...entry,
        status: WaitlistStatus.ACCEPTED,
        statusReason: "Teklif kabul edildi; kapora ödemesi bekleniyor.",
        updatedAt: input.now,
      };
      this.entries.set(updatedEntry.id, updatedEntry);

      return { offer: updatedOffer, entry: updatedEntry, bookingId: offer.bookingId };
    });
  }

  async rejectOfferAtomic(input: {
    offerId: string;
    userId: string;
    reason: string;
    now: Date;
  }): Promise<{
    offer: OfferRecord;
    entry: WaitlistEntryRecord;
    businessDate: string;
  }> {
    const existing = this.offers.get(input.offerId);
    if (!existing) {
      throw new WaitlistError("NOT_FOUND", "Teklif bulunamadı.", 404);
    }

    const slotKey = buildWaitlistSlotKey(
      existing.tenantId,
      existing.pitchId,
      existing.startTime,
      existing.endTime
    );

    return this.withSlotLock(slotKey, async () => {
      const offer = this.offers.get(input.offerId);
      if (!offer) {
        throw new WaitlistError("NOT_FOUND", "Teklif bulunamadı.", 404);
      }
      if (offer.userId !== input.userId) {
        throw new WaitlistError("INVALID_STATE_TRANSITION", "Bu teklife erişim yetkiniz yok.", 403);
      }
      if (offer.status !== OfferStatus.PENDING) {
        throw new WaitlistError(
          "INVALID_STATE_TRANSITION",
          `Bu teklif zaten sonuçlanmış (${offer.status}).`,
          409
        );
      }

      const updatedOffer: OfferRecord = {
        ...offer,
        status: OfferStatus.REJECTED,
        respondedAt: input.now,
        rejectionReason: input.reason,
        updatedAt: input.now,
      };
      this.offers.set(updatedOffer.id, updatedOffer);

      const entry = this.entries.get(offer.waitlistEntryId);
      if (!entry) {
        throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı bulunamadı.", 404);
      }
      const updatedEntry: WaitlistEntryRecord = {
        ...entry,
        status: WaitlistStatus.CANCELLED,
        statusReason: `Teklif reddedildi: ${input.reason}`,
        updatedAt: input.now,
      };
      this.entries.set(updatedEntry.id, updatedEntry);

      if (offer.bookingId) {
        const booking = this.venueRepo.bookings.get(offer.bookingId);
        if (booking && booking.status === BookingStatus.HOLD) {
          await this.venueRepo.transitionBookingStatusAtomic({
            bookingId: booking.id,
            expectedFromStatuses: [BookingStatus.HOLD],
            toStatus: BookingStatus.EXPIRED,
            actorId: input.userId,
            reason: `Bekleme listesi teklifi reddedildi: ${input.reason}`,
            metadata: JSON.stringify({ offerId: offer.id }),
            now: input.now,
            holdExpiresAt: null,
            depositExpiresAt: null,
          });
        }
      }

      return { offer: updatedOffer, entry: updatedEntry, businessDate: entry.businessDate };
    });
  }

  async cancelPendingOfferForBookingAtomic(input: {
    bookingId: string;
    reason: string;
    now: Date;
  }): Promise<OfferRecord | null> {
    const offer = await this.getOfferByBookingId(input.bookingId);
    if (!offer || offer.status !== OfferStatus.PENDING) return null;

    const updatedOffer: OfferRecord = {
      ...offer,
      status: OfferStatus.REJECTED,
      respondedAt: input.now,
      rejectionReason: input.reason,
      updatedAt: input.now,
    };
    this.offers.set(updatedOffer.id, updatedOffer);

    const entry = this.entries.get(offer.waitlistEntryId);
    if (entry && entry.status === WaitlistStatus.OFFERED) {
      this.entries.set(entry.id, {
        ...entry,
        status: WaitlistStatus.CANCELLED,
        statusReason: input.reason,
        updatedAt: input.now,
      });
    }

    return updatedOffer;
  }

  async createNotificationIdempotent(input: {
    tenantId: string;
    userId: string;
    channel: NotificationChannel;
    type: NotificationType;
    title: string;
    content: string;
    entityType?: string | null | undefined;
    entityId?: string | null | undefined;
    dedupeKey?: string | null | undefined;
    now: Date;
  }): Promise<{ inserted: boolean; notification: NotificationRecord }> {
    createTenantFilter(input.tenantId);
    if (input.dedupeKey) {
      const existingId = this.dedupeIndex.get(input.dedupeKey);
      if (existingId) {
        const existing = this.notifications.get(existingId);
        if (existing) {
          return { inserted: false, notification: existing };
        }
      }
    }

    const record: NotificationRecord = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      userId: input.userId,
      channel: input.channel,
      type: input.type,
      title: input.title,
      content: input.content,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      dedupeKey: input.dedupeKey ?? null,
      isRead: false,
      sentAt: input.now,
      createdAt: input.now,
    };
    this.notifications.set(record.id, record);
    if (input.dedupeKey) {
      this.dedupeIndex.set(input.dedupeKey, record.id);
    }
    return { inserted: true, notification: record };
  }

  async listNotificationsByUser(userId: string, limit = 50): Promise<NotificationRecord[]> {
    return Array.from(this.notifications.values())
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, Math.max(1, Math.min(200, limit)));
  }

  async markNotificationRead(
    notificationId: string,
    userId: string
  ): Promise<NotificationRecord | null> {
    const existing = this.notifications.get(notificationId);
    if (!existing || existing.userId !== userId) return null;
    if (existing.isRead) return existing;
    const updated: NotificationRecord = { ...existing, isRead: true };
    this.notifications.set(updated.id, updated);
    return updated;
  }
}
