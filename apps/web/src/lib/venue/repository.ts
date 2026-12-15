import crypto from "node:crypto";
import {
  prisma,
  assertTenantOwnership,
  createTenantFilter,
  sanitizeTenantPayload,
  doSlotsOverlap,
  isSlotOccupiedByStatus,
  canTransitionBookingStatus,
  isBookingLeaseExpired,
  AuditAction,
  BookingStatus,
  DepositType,
  PitchType,
  type PrismaClient,
} from "@halisaha/database";
import { VenueError } from "./errors";

export interface TenantProfileRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  city: string | null;
  district: string | null;
  address: string | null;
  logoUrl: string | null;
  isActive: boolean;
  depositType: DepositType;
  depositValue: number;
  depositTimeLimitMinutes: number;
  holdTimeLimitMinutes: number;
  offerTimeLimitMinutes: number;
  defaultSlotDurationMinutes: number;
  defaultStartIntervalMinutes: number;
  defaultBufferMinutes: number;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface BranchRecord {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  city: string;
  district: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PitchRecord {
  id: string;
  tenantId: string;
  branchId: string;
  name: string;
  description: string | null;
  dimensions: string | null;
  pitchType: PitchType;
  capacity: number;
  hasLighting: boolean;
  features: string[];
  photoUrls: string[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface OpeningHoursRecord {
  id: string;
  tenantId: string;
  pitchId: string | null;
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  slotDurationMinutes: number;
  startIntervalMinutes: number;
  bufferDurationMinutes: number;
  isClosed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PriceRuleRecord {
  id: string;
  tenantId: string;
  pitchId: string | null;
  dayOfWeek: number | null;
  startHour: number;
  endHour: number;
  priceInCents: number;
  isNightTariff: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface BlackoutRecord {
  id: string;
  tenantId: string;
  pitchId: string | null;
  startDateTime: Date;
  endDateTime: Date;
  reason: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface BookingRecord {
  id: string;
  tenantId: string;
  pitchId: string;
  userId: string;
  userFullName?: string | undefined;
  businessDate: string;
  startTime: Date;
  endTime: Date;
  status: BookingStatus;
  totalPriceInCents: number;
  depositPriceInCents: number;
  notes: string | null;
  cancellationReason: string | null;
  cancelledAt: Date | null;
  holdExpiresAt: Date | null;
  depositExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BookingDetailsRecord extends BookingRecord {
  pitchName: string;
  branchId: string;
  branchName: string;
  tenantName: string;
  tenantSlug: string;
  tenantTimezone: string;
}

export interface BookingEventRecord {
  readonly id: string;
  readonly tenantId: string;
  readonly bookingId: string;
  readonly actorId: string | null;
  readonly fromStatus: BookingStatus;
  readonly toStatus: BookingStatus;
  readonly reason: string;
  readonly metadata: string | null;
  readonly createdAt: Date;
}

export interface AuditLogInput {
  tenantId: string | null;
  actorId: string | null;
  action: AuditAction;
  entityType: string;
  entityId: string;
  reason?: string | null | undefined;
  details?: string | null | undefined;
  ipAddress?: string | null | undefined;
}

export interface VenueRepository {
  getTenantById(tenantId: string): Promise<TenantProfileRecord | null>;
  getTenantBySlug(slug: string): Promise<TenantProfileRecord | null>;
  listActivePublicTenants(): Promise<TenantProfileRecord[]>;
  updateTenantProfile(
    tenantId: string,
    patch: Partial<
      Omit<TenantProfileRecord, "id" | "slug" | "createdAt" | "updatedAt" | "isActive" | "timezone">
    >
  ): Promise<TenantProfileRecord>;

  listBranchesByTenant(tenantId: string): Promise<BranchRecord[]>;
  getBranchById(tenantId: string, branchId: string): Promise<BranchRecord | null>;
  createBranch(
    tenantId: string,
    input: {
      name: string;
      description?: string | null | undefined;
      city: string;
      district: string;
      address?: string | null | undefined;
      phone?: string | null | undefined;
      email?: string | null | undefined;
      isActive?: boolean | undefined;
    }
  ): Promise<BranchRecord>;
  updateBranch(
    tenantId: string,
    branchId: string,
    patch: Partial<Omit<BranchRecord, "id" | "tenantId" | "createdAt" | "updatedAt">>
  ): Promise<BranchRecord>;

  listPitchesByTenant(tenantId: string): Promise<PitchRecord[]>;
  getPitchByIdGlobal(pitchId: string): Promise<{
    pitch: PitchRecord;
    branch: BranchRecord;
    tenant: TenantProfileRecord;
  } | null>;
  getPitchById(tenantId: string, pitchId: string): Promise<PitchRecord | null>;
  createPitch(
    tenantId: string,
    input: {
      branchId: string;
      name: string;
      description?: string | null | undefined;
      dimensions?: string | null | undefined;
      pitchType: PitchType;
      capacity: number;
      hasLighting: boolean;
      features: string[];
      photoUrls: string[];
      isActive: boolean;
    }
  ): Promise<PitchRecord>;
  updatePitch(
    tenantId: string,
    pitchId: string,
    patch: Partial<Omit<PitchRecord, "id" | "tenantId" | "createdAt" | "updatedAt">>
  ): Promise<PitchRecord>;

  listOpeningHoursByTenant(tenantId: string): Promise<OpeningHoursRecord[]>;
  replaceOpeningHoursScope(
    tenantId: string,
    pitchId: string | null,
    rules: Array<{
      dayOfWeek: number;
      openTime: string;
      closeTime: string;
      slotDurationMinutes: number;
      startIntervalMinutes: number;
      bufferDurationMinutes: number;
      isClosed: boolean;
    }>
  ): Promise<OpeningHoursRecord[]>;

  listPriceRulesByTenant(tenantId: string): Promise<PriceRuleRecord[]>;
  replacePriceRulesScope(
    tenantId: string,
    pitchId: string | null,
    rules: Array<{
      dayOfWeek: number | null;
      startHour: number;
      endHour: number;
      priceInCents: number;
      isNightTariff: boolean;
    }>
  ): Promise<PriceRuleRecord[]>;

  listBlackoutsInWindow(
    tenantId: string,
    windowStartUtc: Date,
    windowEndUtc: Date,
    pitchId?: string | undefined
  ): Promise<BlackoutRecord[]>;
  createBlackout(
    tenantId: string,
    input: {
      pitchId: string | null;
      startDateTime: Date;
      endDateTime: Date;
      reason: string;
    }
  ): Promise<BlackoutRecord>;
  deleteBlackout(tenantId: string, blackoutId: string): Promise<BlackoutRecord>;

  listBookingsInWindow(
    tenantId: string,
    windowStartUtc: Date,
    windowEndUtc: Date,
    pitchId?: string | undefined
  ): Promise<BookingRecord[]>;
  createBookingAtomic(input: {
    tenantId: string;
    pitchId: string;
    userId: string;
    userFullName?: string | undefined;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    status: BookingStatus;
    totalPriceInCents: number;
    depositPriceInCents: number;
    notes: string | null;
    holdExpiresAt: Date | null;
    depositExpiresAt?: Date | null | undefined;
    bufferDurationMinutes: number;
    now?: Date | undefined;
    actorId?: string | null | undefined;
    eventReason?: string | undefined;
    eventMetadata?: string | null | undefined;
  }): Promise<BookingRecord>;
  expireStaleBookings(now: Date, tenantId?: string): Promise<BookingRecord[]>;
  transitionBookingStatusAtomic(input: {
    bookingId: string;
    expectedFromStatuses?: readonly BookingStatus[] | undefined;
    toStatus: BookingStatus;
    actorId: string | null;
    reason: string;
    metadata?: string | null | undefined;
    now: Date;
    rejectIfLeaseExpired?: boolean | undefined;
    holdExpiresAt?: Date | null | undefined;
    depositExpiresAt?: Date | null | undefined;
    cancellationReason?: string | null | undefined;
    cancelledAt?: Date | null | undefined;
    notes?: string | null | undefined;
  }): Promise<BookingRecord>;
  getBookingDetailsById(bookingId: string): Promise<BookingDetailsRecord | null>;
  listBookingsByUser(userId: string): Promise<BookingDetailsRecord[]>;
  listBookingsByTenant(
    tenantId: string,
    filters?: {
      businessDate?: string | undefined;
      pitchId?: string | undefined;
      status?: BookingStatus | undefined;
    }
  ): Promise<BookingDetailsRecord[]>;
  listBookingEvents(tenantId: string, bookingId: string): Promise<BookingEventRecord[]>;

  writeAuditLog(entry: AuditLogInput): Promise<void>;
}

export class PrismaVenueRepository implements VenueRepository {
  private readonly db: PrismaClient;

  constructor(db: PrismaClient = prisma) {
    this.db = db;
  }

  async getTenantById(tenantId: string): Promise<TenantProfileRecord | null> {
    return this.db.tenant.findUnique({ where: { id: tenantId } });
  }

  async getTenantBySlug(slug: string): Promise<TenantProfileRecord | null> {
    return this.db.tenant.findUnique({ where: { slug } });
  }

  async listActivePublicTenants(): Promise<TenantProfileRecord[]> {
    return this.db.tenant.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });
  }

  async updateTenantProfile(
    tenantId: string,
    patch: Partial<
      Omit<TenantProfileRecord, "id" | "slug" | "createdAt" | "updatedAt" | "isActive" | "timezone">
    >
  ): Promise<TenantProfileRecord> {
    return this.db.tenant.update({
      where: { id: tenantId },
      data: patch,
    });
  }

  async listBranchesByTenant(tenantId: string): Promise<BranchRecord[]> {
    return this.db.branch.findMany({
      where: createTenantFilter(tenantId),
      orderBy: { createdAt: "asc" },
    });
  }

  async getBranchById(tenantId: string, branchId: string): Promise<BranchRecord | null> {
    const branch = await this.db.branch.findUnique({ where: { id: branchId } });
    if (!branch) return null;
    assertTenantOwnership(branch, tenantId);
    return branch;
  }

  async createBranch(
    tenantId: string,
    input: {
      name: string;
      description?: string | null | undefined;
      city: string;
      district: string;
      address?: string | null | undefined;
      phone?: string | null | undefined;
      email?: string | null | undefined;
      isActive?: boolean | undefined;
    }
  ): Promise<BranchRecord> {
    const payload = sanitizeTenantPayload(
      {
        name: input.name,
        description: input.description ?? null,
        city: input.city,
        district: input.district,
        address: input.address ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        isActive: input.isActive ?? true,
      },
      tenantId
    );
    return this.db.branch.create({ data: payload });
  }

  async updateBranch(
    tenantId: string,
    branchId: string,
    patch: Partial<Omit<BranchRecord, "id" | "tenantId" | "createdAt" | "updatedAt">>
  ): Promise<BranchRecord> {
    const existing = await this.db.branch.findUnique({ where: { id: branchId } });
    if (!existing) {
      throw new VenueError("NOT_FOUND", "Şube bulunamadı.", 404);
    }
    assertTenantOwnership(existing, tenantId);

    return this.db.branch.update({
      where: { id: branchId },
      data: patch,
    });
  }

  async listPitchesByTenant(tenantId: string): Promise<PitchRecord[]> {
    return this.db.pitch.findMany({
      where: createTenantFilter(tenantId),
      orderBy: { createdAt: "asc" },
    });
  }

  async getPitchByIdGlobal(pitchId: string): Promise<{
    pitch: PitchRecord;
    branch: BranchRecord;
    tenant: TenantProfileRecord;
  } | null> {
    const pitch = await this.db.pitch.findUnique({
      where: { id: pitchId },
      include: { branch: true, tenant: true },
    });
    if (!pitch) return null;
    const { branch, tenant, ...pitchFields } = pitch;
    return { pitch: pitchFields, branch, tenant };
  }

  async getPitchById(tenantId: string, pitchId: string): Promise<PitchRecord | null> {
    const pitch = await this.db.pitch.findUnique({ where: { id: pitchId } });
    if (!pitch) return null;
    assertTenantOwnership(pitch, tenantId);
    return pitch;
  }

  async createPitch(
    tenantId: string,
    input: {
      branchId: string;
      name: string;
      description?: string | null | undefined;
      dimensions?: string | null | undefined;
      pitchType: PitchType;
      capacity: number;
      hasLighting: boolean;
      features: string[];
      photoUrls: string[];
      isActive: boolean;
    }
  ): Promise<PitchRecord> {
    const branch = await this.db.branch.findUnique({ where: { id: input.branchId } });
    if (!branch) {
      throw new VenueError("NOT_FOUND", "Seçilen şube bulunamadı.", 404);
    }
    assertTenantOwnership(branch, tenantId);

    const payload = sanitizeTenantPayload(
      {
        branchId: input.branchId,
        name: input.name,
        description: input.description ?? null,
        dimensions: input.dimensions ?? null,
        pitchType: input.pitchType,
        capacity: input.capacity,
        hasLighting: input.hasLighting,
        features: input.features,
        photoUrls: input.photoUrls,
        isActive: input.isActive,
      },
      tenantId
    );
    return this.db.pitch.create({ data: payload });
  }

  async updatePitch(
    tenantId: string,
    pitchId: string,
    patch: Partial<Omit<PitchRecord, "id" | "tenantId" | "createdAt" | "updatedAt">>
  ): Promise<PitchRecord> {
    const existing = await this.db.pitch.findUnique({ where: { id: pitchId } });
    if (!existing) {
      throw new VenueError("NOT_FOUND", "Saha bulunamadı.", 404);
    }
    assertTenantOwnership(existing, tenantId);

    if (patch.branchId !== undefined) {
      const targetBranch = await this.db.branch.findUnique({ where: { id: patch.branchId } });
      if (!targetBranch) {
        throw new VenueError("NOT_FOUND", "Hedef şube bulunamadı.", 404);
      }
      assertTenantOwnership(targetBranch, tenantId);
    }

    return this.db.pitch.update({
      where: { id: pitchId },
      data: patch,
    });
  }

  async listOpeningHoursByTenant(tenantId: string): Promise<OpeningHoursRecord[]> {
    return this.db.openingHours.findMany({
      where: createTenantFilter(tenantId),
      orderBy: [{ pitchId: "asc" }, { dayOfWeek: "asc" }],
    });
  }

  async replaceOpeningHoursScope(
    tenantId: string,
    pitchId: string | null,
    rules: Array<{
      dayOfWeek: number;
      openTime: string;
      closeTime: string;
      slotDurationMinutes: number;
      startIntervalMinutes: number;
      bufferDurationMinutes: number;
      isClosed: boolean;
    }>
  ): Promise<OpeningHoursRecord[]> {
    if (pitchId !== null) {
      const pitch = await this.db.pitch.findUnique({ where: { id: pitchId } });
      if (!pitch) throw new VenueError("NOT_FOUND", "Saha bulunamadı.", 404);
      assertTenantOwnership(pitch, tenantId);
    }

    const days = rules.map((r) => r.dayOfWeek);
    await this.db.$transaction(async (tx) => {
      await tx.openingHours.deleteMany({
        where: {
          ...createTenantFilter(tenantId),
          pitchId,
          dayOfWeek: { in: days },
        },
      });

      if (rules.length > 0) {
        await tx.openingHours.createMany({
          data: rules.map((r) => ({
            tenantId,
            pitchId,
            dayOfWeek: r.dayOfWeek,
            openTime: r.openTime,
            closeTime: r.closeTime,
            slotDurationMinutes: r.slotDurationMinutes,
            startIntervalMinutes: r.startIntervalMinutes,
            bufferDurationMinutes: r.bufferDurationMinutes,
            isClosed: r.isClosed,
          })),
        });
      }
    });

    return this.listOpeningHoursByTenant(tenantId);
  }

  async listPriceRulesByTenant(tenantId: string): Promise<PriceRuleRecord[]> {
    return this.db.priceRule.findMany({
      where: createTenantFilter(tenantId),
      orderBy: [{ pitchId: "asc" }, { startHour: "asc" }],
    });
  }

  async replacePriceRulesScope(
    tenantId: string,
    pitchId: string | null,
    rules: Array<{
      dayOfWeek: number | null;
      startHour: number;
      endHour: number;
      priceInCents: number;
      isNightTariff: boolean;
    }>
  ): Promise<PriceRuleRecord[]> {
    if (pitchId !== null) {
      const pitch = await this.db.pitch.findUnique({ where: { id: pitchId } });
      if (!pitch) throw new VenueError("NOT_FOUND", "Saha bulunamadı.", 404);
      assertTenantOwnership(pitch, tenantId);
    }

    await this.db.$transaction(async (tx) => {
      await tx.priceRule.deleteMany({
        where: {
          ...createTenantFilter(tenantId),
          pitchId,
        },
      });

      await tx.priceRule.createMany({
        data: rules.map((r) => ({
          tenantId,
          pitchId,
          dayOfWeek: r.dayOfWeek,
          startHour: r.startHour,
          endHour: r.endHour,
          priceInCents: r.priceInCents,
          isNightTariff: r.isNightTariff,
        })),
      });
    });

    return this.listPriceRulesByTenant(tenantId);
  }

  async listBlackoutsInWindow(
    tenantId: string,
    windowStartUtc: Date,
    windowEndUtc: Date,
    pitchId?: string | undefined
  ): Promise<BlackoutRecord[]> {
    return this.db.blackout.findMany({
      where: {
        ...createTenantFilter(tenantId),
        startDateTime: { lt: windowEndUtc },
        endDateTime: { gt: windowStartUtc },
        ...(pitchId ? { OR: [{ pitchId: null }, { pitchId }] } : {}),
      },
      orderBy: { startDateTime: "asc" },
    });
  }

  async createBlackout(
    tenantId: string,
    input: {
      pitchId: string | null;
      startDateTime: Date;
      endDateTime: Date;
      reason: string;
    }
  ): Promise<BlackoutRecord> {
    if (input.pitchId !== null) {
      const pitch = await this.db.pitch.findUnique({ where: { id: input.pitchId } });
      if (!pitch) throw new VenueError("NOT_FOUND", "Saha bulunamadı.", 404);
      assertTenantOwnership(pitch, tenantId);
    }

    const payload = sanitizeTenantPayload(
      {
        pitchId: input.pitchId,
        startDateTime: input.startDateTime,
        endDateTime: input.endDateTime,
        reason: input.reason,
      },
      tenantId
    );
    return this.db.blackout.create({ data: payload });
  }

  async deleteBlackout(tenantId: string, blackoutId: string): Promise<BlackoutRecord> {
    const existing = await this.db.blackout.findUnique({ where: { id: blackoutId } });
    if (!existing) {
      throw new VenueError("NOT_FOUND", "Bloklama kaydı bulunamadı.", 404);
    }
    assertTenantOwnership(existing, tenantId);
    return this.db.blackout.delete({ where: { id: blackoutId } });
  }

  async listBookingsInWindow(
    tenantId: string,
    windowStartUtc: Date,
    windowEndUtc: Date,
    pitchId?: string | undefined
  ): Promise<BookingRecord[]> {
    const rows = await this.db.booking.findMany({
      where: {
        ...createTenantFilter(tenantId),
        ...(pitchId ? { pitchId } : {}),
        startTime: { lt: windowEndUtc },
        endTime: { gt: windowStartUtc },
      },
      include: {
        user: { select: { fullName: true } },
      },
      orderBy: { startTime: "asc" },
    });

    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenantId,
      pitchId: r.pitchId,
      userId: r.userId,
      userFullName: r.user.fullName,
      businessDate: r.businessDate,
      startTime: r.startTime,
      endTime: r.endTime,
      status: r.status,
      totalPriceInCents: r.totalPriceInCents,
      depositPriceInCents: r.depositPriceInCents,
      notes: r.notes,
      cancellationReason: r.cancellationReason,
      cancelledAt: r.cancelledAt,
      holdExpiresAt: r.holdExpiresAt,
      depositExpiresAt: r.depositExpiresAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  async createBookingAtomic(input: {
    tenantId: string;
    pitchId: string;
    userId: string;
    userFullName?: string | undefined;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    status: BookingStatus;
    totalPriceInCents: number;
    depositPriceInCents: number;
    notes: string | null;
    holdExpiresAt: Date | null;
    depositExpiresAt?: Date | null | undefined;
    bufferDurationMinutes: number;
    now?: Date | undefined;
    actorId?: string | null | undefined;
    eventReason?: string | undefined;
    eventMetadata?: string | null | undefined;
  }): Promise<BookingRecord> {
    const now = input.now ?? new Date();
    try {
      return await this.db.$transaction(async (tx) => {
        // Saha satırını kilitleyerek aynı saha için eşzamanlı yarış koşullarını (race condition) serileştir
        await tx.$queryRaw`SELECT "id" FROM "pitches" WHERE "id" = ${input.pitchId} FOR UPDATE`;

        const bufferMs = Math.max(0, input.bufferDurationMinutes) * 60 * 1000;
        const checkStart = new Date(input.startTime.getTime() - bufferMs);
        const checkEnd = new Date(input.endTime.getTime() + bufferMs);

        // Aynı pencerede süresi dolmuş HOLD / DEPOSIT_PENDING kayıtlarını atomik olarak EXPIRED yap
        const staleInWindow = await tx.booking.findMany({
          where: {
            tenantId: input.tenantId,
            pitchId: input.pitchId,
            startTime: { lt: checkEnd },
            endTime: { gt: checkStart },
            OR: [
              { status: BookingStatus.HOLD, holdExpiresAt: { lte: now } },
              { status: BookingStatus.DEPOSIT_PENDING, depositExpiresAt: { lte: now } },
            ],
          },
        });

        for (const stale of staleInWindow) {
          const upd = await tx.booking.updateMany({
            where: { id: stale.id, status: stale.status },
            data: {
              status: BookingStatus.EXPIRED,
              holdExpiresAt: null,
              depositExpiresAt: null,
            },
          });
          if (upd.count === 1) {
            await tx.bookingEvent.create({
              data: {
                tenantId: stale.tenantId,
                bookingId: stale.id,
                actorId: null,
                fromStatus: stale.status,
                toStatus: BookingStatus.EXPIRED,
                reason:
                  stale.status === BookingStatus.HOLD
                    ? "Geçici slot kilidi (HOLD) süresi doldu"
                    : "Kapora ödeme süresi doldu",
                createdAt: now,
              },
            });
          }
        }

        // İşlem anında saha blokajı (blackout) kontrolü
        const conflictingBlackout = await tx.blackout.findFirst({
          where: {
            tenantId: input.tenantId,
            startDateTime: { lt: input.endTime },
            endDateTime: { gt: input.startTime },
            OR: [{ pitchId: null }, { pitchId: input.pitchId }],
          },
        });

        if (conflictingBlackout) {
          throw new VenueError(
            "BLACKOUT_CONFLICT",
            `Seçilen zaman aralığında saha kapalıdır: ${conflictingBlackout.reason}`,
            409
          );
        }

        const conflicting = await tx.booking.findFirst({
          where: {
            tenantId: input.tenantId,
            pitchId: input.pitchId,
            status: {
              in: [BookingStatus.HOLD, BookingStatus.DEPOSIT_PENDING, BookingStatus.CONFIRMED],
            },
            startTime: { lt: checkEnd },
            endTime: { gt: checkStart },
          },
        });

        if (conflicting) {
          throw new VenueError(
            "BOOKING_CONFLICT",
            "Seçilen saat aralığı başka bir aktif rezervasyonla çakışmaktadır.",
            409
          );
        }

        const created = await tx.booking.create({
          data: {
            tenantId: input.tenantId,
            pitchId: input.pitchId,
            userId: input.userId,
            businessDate: input.businessDate,
            startTime: input.startTime,
            endTime: input.endTime,
            status: input.status,
            totalPriceInCents: input.totalPriceInCents,
            depositPriceInCents: input.depositPriceInCents,
            notes: input.notes,
            holdExpiresAt: input.holdExpiresAt,
            depositExpiresAt: input.depositExpiresAt ?? null,
          },
        });

        await tx.bookingEvent.create({
          data: {
            tenantId: input.tenantId,
            bookingId: created.id,
            actorId: input.actorId === undefined ? input.userId : input.actorId,
            fromStatus: input.status,
            toStatus: input.status,
            reason: input.eventReason ?? "Rezervasyon kaydı oluşturuldu",
            metadata: input.eventMetadata ?? null,
            createdAt: now,
          },
        });

        return created;
      });
    } catch (err) {
      if (err instanceof VenueError) throw err;
      const msg = err instanceof Error ? err.message : "";
      const pgCode =
        typeof err === "object" &&
        err !== null &&
        "meta" in err &&
        typeof (err as { meta?: { code?: unknown } }).meta?.code === "string"
          ? (err as { meta: { code: string } }).meta.code
          : "";
      if (
        msg.includes("no_overlapping_active_bookings") ||
        msg.includes("23P01") ||
        pgCode === "23P01"
      ) {
        throw new VenueError(
          "BOOKING_CONFLICT",
          "Seçilen saat aralığı başka bir aktif rezervasyonla çakışmaktadır.",
          409
        );
      }
      throw err;
    }
  }

  async expireStaleBookings(now: Date, tenantId?: string): Promise<BookingRecord[]> {
    const candidates = await this.db.booking.findMany({
      where: {
        ...(tenantId ? createTenantFilter(tenantId) : {}),
        OR: [
          { status: BookingStatus.HOLD, holdExpiresAt: { lte: now } },
          { status: BookingStatus.DEPOSIT_PENDING, depositExpiresAt: { lte: now } },
        ],
      },
    });

    if (candidates.length === 0) return [];

    const expiredRecords: BookingRecord[] = [];
    for (const candidate of candidates) {
      const result = await this.db.$transaction(async (tx) => {
        const upd = await tx.booking.updateMany({
          where: { id: candidate.id, status: candidate.status },
          data: {
            status: BookingStatus.EXPIRED,
            holdExpiresAt: null,
            depositExpiresAt: null,
          },
        });
        if (upd.count !== 1) return null;

        await tx.bookingEvent.create({
          data: {
            tenantId: candidate.tenantId,
            bookingId: candidate.id,
            actorId: null,
            fromStatus: candidate.status,
            toStatus: BookingStatus.EXPIRED,
            reason:
              candidate.status === BookingStatus.HOLD
                ? "Geçici slot kilidi (HOLD) süresi doldu"
                : "Kapora ödeme süresi doldu",
            createdAt: now,
          },
        });

        return tx.booking.findUnique({ where: { id: candidate.id } });
      });

      if (result) {
        expiredRecords.push(result);
      }
    }

    return expiredRecords;
  }

  async transitionBookingStatusAtomic(input: {
    bookingId: string;
    expectedFromStatuses?: readonly BookingStatus[] | undefined;
    toStatus: BookingStatus;
    actorId: string | null;
    reason: string;
    metadata?: string | null | undefined;
    now: Date;
    rejectIfLeaseExpired?: boolean | undefined;
    holdExpiresAt?: Date | null | undefined;
    depositExpiresAt?: Date | null | undefined;
    cancellationReason?: string | null | undefined;
    cancelledAt?: Date | null | undefined;
    notes?: string | null | undefined;
  }): Promise<BookingRecord> {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "bookings" WHERE "id" = ${input.bookingId} FOR UPDATE`;

      const current = await tx.booking.findUnique({ where: { id: input.bookingId } });
      if (!current) {
        throw new VenueError("NOT_FOUND", "Rezervasyon kaydı bulunamadı.", 404);
      }

      if (input.rejectIfLeaseExpired && isBookingLeaseExpired(current, input.now)) {
        throw new VenueError(
          current.status === BookingStatus.HOLD ? "HOLD_EXPIRED" : "DEPOSIT_EXPIRED",
          current.status === BookingStatus.HOLD
            ? "Geçici slot kilidinizin süresi doldu. Lütfen takvimden yeniden saat seçiniz."
            : "Kapora ödeme süresi dolduğu için bu işlem tamamlanamadı.",
          409
        );
      }

      if (
        input.expectedFromStatuses &&
        !input.expectedFromStatuses.includes(current.status)
      ) {
        throw new VenueError(
          "INVALID_STATE_TRANSITION",
          `Rezervasyon durumu (${current.status}) bu işlem için uygun değil.`,
          409
        );
      }

      if (!canTransitionBookingStatus(current.status, input.toStatus)) {
        throw new VenueError(
          "INVALID_STATE_TRANSITION",
          `${current.status} durumundan ${input.toStatus} durumuna geçiş yapılamaz.`,
          409
        );
      }

      const updateData: {
        status: BookingStatus;
        holdExpiresAt?: Date | null;
        depositExpiresAt?: Date | null;
        cancellationReason?: string | null;
        cancelledAt?: Date | null;
        notes?: string | null;
      } = {
        status: input.toStatus,
      };

      if (input.holdExpiresAt !== undefined) updateData.holdExpiresAt = input.holdExpiresAt;
      if (input.depositExpiresAt !== undefined) updateData.depositExpiresAt = input.depositExpiresAt;
      if (input.cancellationReason !== undefined) updateData.cancellationReason = input.cancellationReason;
      if (input.cancelledAt !== undefined) updateData.cancelledAt = input.cancelledAt;
      if (input.notes !== undefined) updateData.notes = input.notes;

      const updated = await tx.booking.update({
        where: { id: input.bookingId },
        data: updateData,
      });

      await tx.bookingEvent.create({
        data: {
          tenantId: current.tenantId,
          bookingId: current.id,
          actorId: input.actorId,
          fromStatus: current.status,
          toStatus: input.toStatus,
          reason: input.reason,
          metadata: input.metadata ?? null,
          createdAt: input.now,
        },
      });

      return updated;
    });
  }

  async getBookingDetailsById(bookingId: string): Promise<BookingDetailsRecord | null> {
    const row = await this.db.booking.findUnique({
      where: { id: bookingId },
      include: {
        user: { select: { fullName: true } },
        pitch: { include: { branch: true } },
        tenant: { select: { name: true, slug: true, timezone: true } },
      },
    });
    if (!row) return null;

    return {
      id: row.id,
      tenantId: row.tenantId,
      pitchId: row.pitchId,
      userId: row.userId,
      userFullName: row.user.fullName,
      businessDate: row.businessDate,
      startTime: row.startTime,
      endTime: row.endTime,
      status: row.status,
      totalPriceInCents: row.totalPriceInCents,
      depositPriceInCents: row.depositPriceInCents,
      notes: row.notes,
      cancellationReason: row.cancellationReason,
      cancelledAt: row.cancelledAt,
      holdExpiresAt: row.holdExpiresAt,
      depositExpiresAt: row.depositExpiresAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      pitchName: row.pitch.name,
      branchId: row.pitch.branchId,
      branchName: row.pitch.branch.name,
      tenantName: row.tenant.name,
      tenantSlug: row.tenant.slug,
      tenantTimezone: row.tenant.timezone,
    };
  }

  async listBookingsByUser(userId: string): Promise<BookingDetailsRecord[]> {
    const rows = await this.db.booking.findMany({
      where: { userId },
      include: {
        user: { select: { fullName: true } },
        pitch: { include: { branch: true } },
        tenant: { select: { name: true, slug: true, timezone: true } },
      },
      orderBy: [{ startTime: "desc" }],
    });

    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      pitchId: row.pitchId,
      userId: row.userId,
      userFullName: row.user.fullName,
      businessDate: row.businessDate,
      startTime: row.startTime,
      endTime: row.endTime,
      status: row.status,
      totalPriceInCents: row.totalPriceInCents,
      depositPriceInCents: row.depositPriceInCents,
      notes: row.notes,
      cancellationReason: row.cancellationReason,
      cancelledAt: row.cancelledAt,
      holdExpiresAt: row.holdExpiresAt,
      depositExpiresAt: row.depositExpiresAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      pitchName: row.pitch.name,
      branchId: row.pitch.branchId,
      branchName: row.pitch.branch.name,
      tenantName: row.tenant.name,
      tenantSlug: row.tenant.slug,
      tenantTimezone: row.tenant.timezone,
    }));
  }

  async listBookingsByTenant(
    tenantId: string,
    filters?: {
      businessDate?: string | undefined;
      pitchId?: string | undefined;
      status?: BookingStatus | undefined;
    }
  ): Promise<BookingDetailsRecord[]> {
    const rows = await this.db.booking.findMany({
      where: {
        ...createTenantFilter(tenantId),
        ...(filters?.businessDate ? { businessDate: filters.businessDate } : {}),
        ...(filters?.pitchId ? { pitchId: filters.pitchId } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
      },
      include: {
        user: { select: { fullName: true } },
        pitch: { include: { branch: true } },
        tenant: { select: { name: true, slug: true, timezone: true } },
      },
      orderBy: [{ startTime: "asc" }],
    });

    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      pitchId: row.pitchId,
      userId: row.userId,
      userFullName: row.user.fullName,
      businessDate: row.businessDate,
      startTime: row.startTime,
      endTime: row.endTime,
      status: row.status,
      totalPriceInCents: row.totalPriceInCents,
      depositPriceInCents: row.depositPriceInCents,
      notes: row.notes,
      cancellationReason: row.cancellationReason,
      cancelledAt: row.cancelledAt,
      holdExpiresAt: row.holdExpiresAt,
      depositExpiresAt: row.depositExpiresAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      pitchName: row.pitch.name,
      branchId: row.pitch.branchId,
      branchName: row.pitch.branch.name,
      tenantName: row.tenant.name,
      tenantSlug: row.tenant.slug,
      tenantTimezone: row.tenant.timezone,
    }));
  }

  async listBookingEvents(tenantId: string, bookingId: string): Promise<BookingEventRecord[]> {
    const events = await this.db.bookingEvent.findMany({
      where: {
        ...createTenantFilter(tenantId),
        bookingId,
      },
      orderBy: { createdAt: "asc" },
    });

    return events.map((ev) => Object.freeze({ ...ev }));
  }

  async writeAuditLog(entry: AuditLogInput): Promise<void> {
    await this.db.auditLog.create({
      data: {
        tenantId: entry.tenantId,
        actorId: entry.actorId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        reason: entry.reason ?? null,
        details: entry.details ?? null,
        ipAddress: entry.ipAddress ?? null,
      },
    });
  }
}

/**
 * Hızlı birim ve entegrasyon testleri için bellek içi (In-Memory) VenueRepository.
 * Multi-tenant izolasyonunu, sahiplik doğrulamasını ve atomik çakışma kontrolünü birebir uygular.
 */
export class InMemoryVenueRepository implements VenueRepository {
  public readonly tenants = new Map<string, TenantProfileRecord>();
  public readonly branches = new Map<string, BranchRecord>();
  public readonly pitches = new Map<string, PitchRecord>();
  public openingHours: OpeningHoursRecord[] = [];
  public priceRules: PriceRuleRecord[] = [];
  public readonly blackouts = new Map<string, BlackoutRecord>();
  public readonly bookings = new Map<string, BookingRecord>();
  public readonly bookingEvents: BookingEventRecord[] = [];
  public readonly auditLogs: Array<AuditLogInput & { id: string; createdAt: Date }> = [];
  private readonly pitchLocks = new Map<string, Promise<void>>();

  private async withPitchLock<T>(pitchId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.pitchLocks.get(pitchId) ?? Promise.resolve();
    let releaseLock!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    const chained = previous.then(() => current);
    this.pitchLocks.set(pitchId, chained);

    await previous;
    try {
      return await fn();
    } finally {
      releaseLock();
      if (this.pitchLocks.get(pitchId) === chained) {
        this.pitchLocks.delete(pitchId);
      }
    }
  }

  private appendImmutableBookingEvent(entry: {
    tenantId: string;
    bookingId: string;
    actorId: string | null;
    fromStatus: BookingStatus;
    toStatus: BookingStatus;
    reason: string;
    metadata?: string | null | undefined;
    createdAt: Date;
  }): BookingEventRecord {
    const frozen = Object.freeze({
      id: crypto.randomUUID(),
      tenantId: entry.tenantId,
      bookingId: entry.bookingId,
      actorId: entry.actorId,
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      reason: entry.reason,
      metadata: entry.metadata ?? null,
      createdAt: entry.createdAt,
    });
    this.bookingEvents.push(frozen);
    return frozen;
  }

  private toBookingDetails(b: BookingRecord): BookingDetailsRecord {
    const pitch = this.pitches.get(b.pitchId);
    const branch = pitch ? this.branches.get(pitch.branchId) : undefined;
    const tenant = this.tenants.get(b.tenantId);
    return {
      ...b,
      pitchName: pitch?.name ?? "Saha",
      branchId: pitch?.branchId ?? "",
      branchName: branch?.name ?? "Ana Şube",
      tenantName: tenant?.name ?? "İşletme",
      tenantSlug: tenant?.slug ?? "",
      tenantTimezone: tenant?.timezone ?? "Europe/Istanbul",
    };
  }

  seedTenant(
    input: Partial<TenantProfileRecord> & Pick<TenantProfileRecord, "id" | "name" | "slug">
  ): TenantProfileRecord {
    const now = new Date();
    const record: TenantProfileRecord = {
      id: input.id,
      name: input.name,
      slug: input.slug,
      description: input.description ?? null,
      contactEmail: input.contactEmail ?? null,
      contactPhone: input.contactPhone ?? null,
      city: input.city ?? null,
      district: input.district ?? null,
      address: input.address ?? null,
      logoUrl: input.logoUrl ?? null,
      isActive: input.isActive ?? true,
      depositType: input.depositType ?? DepositType.PERCENTAGE,
      depositValue: input.depositValue ?? 30,
      depositTimeLimitMinutes: input.depositTimeLimitMinutes ?? 15,
      holdTimeLimitMinutes: input.holdTimeLimitMinutes ?? 5,
      offerTimeLimitMinutes: input.offerTimeLimitMinutes ?? 10,
      defaultSlotDurationMinutes: input.defaultSlotDurationMinutes ?? 60,
      defaultStartIntervalMinutes: input.defaultStartIntervalMinutes ?? 60,
      defaultBufferMinutes: input.defaultBufferMinutes ?? 0,
      timezone: input.timezone ?? "Europe/Istanbul",
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    this.tenants.set(record.id, record);
    return record;
  }

  async getTenantById(tenantId: string): Promise<TenantProfileRecord | null> {
    return this.tenants.get(tenantId) ?? null;
  }

  async getTenantBySlug(slug: string): Promise<TenantProfileRecord | null> {
    for (const t of this.tenants.values()) {
      if (t.slug === slug) return t;
    }
    return null;
  }

  async listActivePublicTenants(): Promise<TenantProfileRecord[]> {
    return Array.from(this.tenants.values()).filter((t) => t.isActive);
  }

  async updateTenantProfile(
    tenantId: string,
    patch: Partial<
      Omit<TenantProfileRecord, "id" | "slug" | "createdAt" | "updatedAt" | "isActive" | "timezone">
    >
  ): Promise<TenantProfileRecord> {
    const existing = this.tenants.get(tenantId);
    if (!existing) throw new VenueError("NOT_FOUND", "İşletme bulunamadı.", 404);
    const updated: TenantProfileRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.tenants.set(tenantId, updated);
    return updated;
  }

  async listBranchesByTenant(tenantId: string): Promise<BranchRecord[]> {
    createTenantFilter(tenantId);
    return Array.from(this.branches.values()).filter((b) => b.tenantId === tenantId);
  }

  async getBranchById(tenantId: string, branchId: string): Promise<BranchRecord | null> {
    const branch = this.branches.get(branchId);
    if (!branch) return null;
    assertTenantOwnership(branch, tenantId);
    return branch;
  }

  async createBranch(
    tenantId: string,
    input: {
      name: string;
      description?: string | null | undefined;
      city: string;
      district: string;
      address?: string | null | undefined;
      phone?: string | null | undefined;
      email?: string | null | undefined;
      isActive?: boolean | undefined;
    }
  ): Promise<BranchRecord> {
    createTenantFilter(tenantId);
    const now = new Date();
    const record: BranchRecord = {
      id: crypto.randomUUID(),
      tenantId,
      name: input.name,
      description: input.description ?? null,
      city: input.city,
      district: input.district,
      address: input.address ?? null,
      phone: input.phone ?? null,
      email: input.email ?? null,
      isActive: input.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };
    this.branches.set(record.id, record);
    return record;
  }

  async updateBranch(
    tenantId: string,
    branchId: string,
    patch: Partial<Omit<BranchRecord, "id" | "tenantId" | "createdAt" | "updatedAt">>
  ): Promise<BranchRecord> {
    const existing = this.branches.get(branchId);
    if (!existing) throw new VenueError("NOT_FOUND", "Şube bulunamadı.", 404);
    assertTenantOwnership(existing, tenantId);

    const updated: BranchRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.branches.set(branchId, updated);
    return updated;
  }

  async listPitchesByTenant(tenantId: string): Promise<PitchRecord[]> {
    createTenantFilter(tenantId);
    return Array.from(this.pitches.values()).filter((p) => p.tenantId === tenantId);
  }

  async getPitchByIdGlobal(pitchId: string): Promise<{
    pitch: PitchRecord;
    branch: BranchRecord;
    tenant: TenantProfileRecord;
  } | null> {
    const pitch = this.pitches.get(pitchId);
    if (!pitch) return null;
    const branch = this.branches.get(pitch.branchId);
    const tenant = this.tenants.get(pitch.tenantId);
    if (!branch || !tenant) return null;
    return { pitch, branch, tenant };
  }

  async getPitchById(tenantId: string, pitchId: string): Promise<PitchRecord | null> {
    const pitch = this.pitches.get(pitchId);
    if (!pitch) return null;
    assertTenantOwnership(pitch, tenantId);
    return pitch;
  }

  async createPitch(
    tenantId: string,
    input: {
      branchId: string;
      name: string;
      description?: string | null | undefined;
      dimensions?: string | null | undefined;
      pitchType: PitchType;
      capacity: number;
      hasLighting: boolean;
      features: string[];
      photoUrls: string[];
      isActive: boolean;
    }
  ): Promise<PitchRecord> {
    const branch = this.branches.get(input.branchId);
    if (!branch) throw new VenueError("NOT_FOUND", "Seçilen şube bulunamadı.", 404);
    assertTenantOwnership(branch, tenantId);

    const now = new Date();
    const record: PitchRecord = {
      id: crypto.randomUUID(),
      tenantId,
      branchId: input.branchId,
      name: input.name,
      description: input.description ?? null,
      dimensions: input.dimensions ?? null,
      pitchType: input.pitchType,
      capacity: input.capacity,
      hasLighting: input.hasLighting,
      features: [...input.features],
      photoUrls: [...input.photoUrls],
      isActive: input.isActive,
      createdAt: now,
      updatedAt: now,
    };
    this.pitches.set(record.id, record);
    return record;
  }

  async updatePitch(
    tenantId: string,
    pitchId: string,
    patch: Partial<Omit<PitchRecord, "id" | "tenantId" | "createdAt" | "updatedAt">>
  ): Promise<PitchRecord> {
    const existing = this.pitches.get(pitchId);
    if (!existing) throw new VenueError("NOT_FOUND", "Saha bulunamadı.", 404);
    assertTenantOwnership(existing, tenantId);

    if (patch.branchId !== undefined) {
      const targetBranch = this.branches.get(patch.branchId);
      if (!targetBranch) throw new VenueError("NOT_FOUND", "Hedef şube bulunamadı.", 404);
      assertTenantOwnership(targetBranch, tenantId);
    }

    const updated: PitchRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.pitches.set(pitchId, updated);
    return updated;
  }

  async listOpeningHoursByTenant(tenantId: string): Promise<OpeningHoursRecord[]> {
    createTenantFilter(tenantId);
    return this.openingHours.filter((r) => r.tenantId === tenantId);
  }

  async replaceOpeningHoursScope(
    tenantId: string,
    pitchId: string | null,
    rules: Array<{
      dayOfWeek: number;
      openTime: string;
      closeTime: string;
      slotDurationMinutes: number;
      startIntervalMinutes: number;
      bufferDurationMinutes: number;
      isClosed: boolean;
    }>
  ): Promise<OpeningHoursRecord[]> {
    if (pitchId !== null) {
      const pitch = this.pitches.get(pitchId);
      if (!pitch) throw new VenueError("NOT_FOUND", "Saha bulunamadı.", 404);
      assertTenantOwnership(pitch, tenantId);
    }

    const days = new Set(rules.map((r) => r.dayOfWeek));
    this.openingHours = this.openingHours.filter(
      (r) => !(r.tenantId === tenantId && r.pitchId === pitchId && days.has(r.dayOfWeek))
    );

    const now = new Date();
    for (const r of rules) {
      this.openingHours.push({
        id: crypto.randomUUID(),
        tenantId,
        pitchId,
        dayOfWeek: r.dayOfWeek,
        openTime: r.openTime,
        closeTime: r.closeTime,
        slotDurationMinutes: r.slotDurationMinutes,
        startIntervalMinutes: r.startIntervalMinutes,
        bufferDurationMinutes: r.bufferDurationMinutes,
        isClosed: r.isClosed,
        createdAt: now,
        updatedAt: now,
      });
    }

    return this.listOpeningHoursByTenant(tenantId);
  }

  async listPriceRulesByTenant(tenantId: string): Promise<PriceRuleRecord[]> {
    createTenantFilter(tenantId);
    return this.priceRules.filter((r) => r.tenantId === tenantId);
  }

  async replacePriceRulesScope(
    tenantId: string,
    pitchId: string | null,
    rules: Array<{
      dayOfWeek: number | null;
      startHour: number;
      endHour: number;
      priceInCents: number;
      isNightTariff: boolean;
    }>
  ): Promise<PriceRuleRecord[]> {
    if (pitchId !== null) {
      const pitch = this.pitches.get(pitchId);
      if (!pitch) throw new VenueError("NOT_FOUND", "Saha bulunamadı.", 404);
      assertTenantOwnership(pitch, tenantId);
    }

    this.priceRules = this.priceRules.filter(
      (r) => !(r.tenantId === tenantId && r.pitchId === pitchId)
    );

    const now = new Date();
    for (const r of rules) {
      this.priceRules.push({
        id: crypto.randomUUID(),
        tenantId,
        pitchId,
        dayOfWeek: r.dayOfWeek,
        startHour: r.startHour,
        endHour: r.endHour,
        priceInCents: r.priceInCents,
        isNightTariff: r.isNightTariff,
        createdAt: now,
        updatedAt: now,
      });
    }

    return this.listPriceRulesByTenant(tenantId);
  }

  async listBlackoutsInWindow(
    tenantId: string,
    windowStartUtc: Date,
    windowEndUtc: Date,
    pitchId?: string | undefined
  ): Promise<BlackoutRecord[]> {
    createTenantFilter(tenantId);
    return Array.from(this.blackouts.values())
      .filter((b) => {
        if (b.tenantId !== tenantId) return false;
        if (pitchId && b.pitchId !== null && b.pitchId !== pitchId) return false;
        return doSlotsOverlap(
          { startTime: b.startDateTime, endTime: b.endDateTime },
          { startTime: windowStartUtc, endTime: windowEndUtc }
        );
      })
      .sort((a, b) => a.startDateTime.getTime() - b.startDateTime.getTime());
  }

  async createBlackout(
    tenantId: string,
    input: {
      pitchId: string | null;
      startDateTime: Date;
      endDateTime: Date;
      reason: string;
    }
  ): Promise<BlackoutRecord> {
    if (input.pitchId !== null) {
      const pitch = this.pitches.get(input.pitchId);
      if (!pitch) throw new VenueError("NOT_FOUND", "Saha bulunamadı.", 404);
      assertTenantOwnership(pitch, tenantId);
    }

    const now = new Date();
    const record: BlackoutRecord = {
      id: crypto.randomUUID(),
      tenantId,
      pitchId: input.pitchId,
      startDateTime: input.startDateTime,
      endDateTime: input.endDateTime,
      reason: input.reason,
      createdAt: now,
      updatedAt: now,
    };
    this.blackouts.set(record.id, record);
    return record;
  }

  async deleteBlackout(tenantId: string, blackoutId: string): Promise<BlackoutRecord> {
    const existing = this.blackouts.get(blackoutId);
    if (!existing) throw new VenueError("NOT_FOUND", "Bloklama kaydı bulunamadı.", 404);
    assertTenantOwnership(existing, tenantId);
    this.blackouts.delete(blackoutId);
    return existing;
  }

  async listBookingsInWindow(
    tenantId: string,
    windowStartUtc: Date,
    windowEndUtc: Date,
    pitchId?: string | undefined
  ): Promise<BookingRecord[]> {
    createTenantFilter(tenantId);
    return Array.from(this.bookings.values())
      .filter((b) => {
        if (b.tenantId !== tenantId) return false;
        if (pitchId && b.pitchId !== pitchId) return false;
        return doSlotsOverlap(
          { startTime: b.startTime, endTime: b.endTime },
          { startTime: windowStartUtc, endTime: windowEndUtc }
        );
      })
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  }

  async createBookingAtomic(input: {
    tenantId: string;
    pitchId: string;
    userId: string;
    userFullName?: string | undefined;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    status: BookingStatus;
    totalPriceInCents: number;
    depositPriceInCents: number;
    notes: string | null;
    holdExpiresAt: Date | null;
    depositExpiresAt?: Date | null | undefined;
    bufferDurationMinutes: number;
    now?: Date | undefined;
    actorId?: string | null | undefined;
    eventReason?: string | undefined;
    eventMetadata?: string | null | undefined;
  }): Promise<BookingRecord> {
    return this.withPitchLock(input.pitchId, async () => {
      const now = input.now ?? new Date();
      const bufferMs = Math.max(0, input.bufferDurationMinutes) * 60 * 1000;
      const candidateRange = {
        startTime: input.startTime,
        endTime: new Date(input.endTime.getTime() + bufferMs),
      };

      // Süresi dolmuş kilitleri atomik temizle
      for (const existing of this.bookings.values()) {
        if (existing.pitchId !== input.pitchId) continue;
        if (!isBookingLeaseExpired(existing, now)) continue;
        const previousStatus = existing.status;
        const expiredRecord: BookingRecord = {
          ...existing,
          status: BookingStatus.EXPIRED,
          holdExpiresAt: null,
          depositExpiresAt: null,
          updatedAt: now,
        };
        this.bookings.set(existing.id, expiredRecord);
        this.appendImmutableBookingEvent({
          tenantId: existing.tenantId,
          bookingId: existing.id,
          actorId: null,
          fromStatus: previousStatus,
          toStatus: BookingStatus.EXPIRED,
          reason:
            previousStatus === BookingStatus.HOLD
              ? "Geçici slot kilidi (HOLD) süresi doldu"
              : "Kapora ödeme süresi doldu",
          createdAt: now,
        });
      }

      // Aktif saha blokajı (blackout) kontrolü
      for (const blk of this.blackouts.values()) {
        if (blk.tenantId !== input.tenantId) continue;
        if (blk.pitchId !== null && blk.pitchId !== input.pitchId) continue;
        if (
          doSlotsOverlap(
            { startTime: input.startTime, endTime: input.endTime },
            { startTime: blk.startDateTime, endTime: blk.endDateTime }
          )
        ) {
          throw new VenueError(
            "BLACKOUT_CONFLICT",
            `Seçilen zaman aralığında saha kapalıdır: ${blk.reason}`,
            409
          );
        }
      }

      for (const existing of this.bookings.values()) {
        if (existing.pitchId !== input.pitchId) continue;
        if (!isSlotOccupiedByStatus(existing.status)) continue;
        const existingRange = {
          startTime: existing.startTime,
          endTime: new Date(existing.endTime.getTime() + bufferMs),
        };
        if (doSlotsOverlap(candidateRange, existingRange)) {
          throw new VenueError(
            "BOOKING_CONFLICT",
            "Seçilen saat aralığı başka bir aktif rezervasyonla çakışmaktadır.",
            409
          );
        }
      }

      const record: BookingRecord = {
        id: crypto.randomUUID(),
        tenantId: input.tenantId,
        pitchId: input.pitchId,
        userId: input.userId,
        ...(input.userFullName ? { userFullName: input.userFullName } : {}),
        businessDate: input.businessDate,
        startTime: input.startTime,
        endTime: input.endTime,
        status: input.status,
        totalPriceInCents: input.totalPriceInCents,
        depositPriceInCents: input.depositPriceInCents,
        notes: input.notes,
        cancellationReason: null,
        cancelledAt: null,
        holdExpiresAt: input.holdExpiresAt,
        depositExpiresAt: input.depositExpiresAt ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.bookings.set(record.id, record);

      this.appendImmutableBookingEvent({
        tenantId: input.tenantId,
        bookingId: record.id,
        actorId: input.actorId === undefined ? input.userId : input.actorId,
        fromStatus: input.status,
        toStatus: input.status,
        reason: input.eventReason ?? "Rezervasyon kaydı oluşturuldu",
        metadata: input.eventMetadata ?? null,
        createdAt: now,
      });

      return record;
    });
  }

  async expireStaleBookings(now: Date, tenantId?: string): Promise<BookingRecord[]> {
    if (tenantId) createTenantFilter(tenantId);
    const candidateIds: Array<{ id: string; pitchId: string }> = [];

    for (const existing of this.bookings.values()) {
      if (tenantId && existing.tenantId !== tenantId) continue;
      if (!isBookingLeaseExpired(existing, now)) continue;
      candidateIds.push({ id: existing.id, pitchId: existing.pitchId });
    }

    const expired: BookingRecord[] = [];
    for (const candidate of candidateIds) {
      const updated = await this.withPitchLock(candidate.pitchId, async () => {
        const fresh = this.bookings.get(candidate.id);
        if (!fresh || !isBookingLeaseExpired(fresh, now)) return null;

        const previousStatus = fresh.status;
        const next: BookingRecord = {
          ...fresh,
          status: BookingStatus.EXPIRED,
          holdExpiresAt: null,
          depositExpiresAt: null,
          updatedAt: now,
        };
        this.bookings.set(fresh.id, next);
        this.appendImmutableBookingEvent({
          tenantId: fresh.tenantId,
          bookingId: fresh.id,
          actorId: null,
          fromStatus: previousStatus,
          toStatus: BookingStatus.EXPIRED,
          reason:
            previousStatus === BookingStatus.HOLD
              ? "Geçici slot kilidi (HOLD) süresi doldu"
              : "Kapora ödeme süresi doldu",
          createdAt: now,
        });
        return next;
      });

      if (updated) {
        expired.push(updated);
      }
    }

    return expired;
  }

  async transitionBookingStatusAtomic(input: {
    bookingId: string;
    expectedFromStatuses?: readonly BookingStatus[] | undefined;
    toStatus: BookingStatus;
    actorId: string | null;
    reason: string;
    metadata?: string | null | undefined;
    now: Date;
    rejectIfLeaseExpired?: boolean | undefined;
    holdExpiresAt?: Date | null | undefined;
    depositExpiresAt?: Date | null | undefined;
    cancellationReason?: string | null | undefined;
    cancelledAt?: Date | null | undefined;
    notes?: string | null | undefined;
  }): Promise<BookingRecord> {
    const current = this.bookings.get(input.bookingId);
    if (!current) {
      throw new VenueError("NOT_FOUND", "Rezervasyon kaydı bulunamadı.", 404);
    }

    return this.withPitchLock(current.pitchId, async () => {
      const fresh = this.bookings.get(input.bookingId);
      if (!fresh) {
        throw new VenueError("NOT_FOUND", "Rezervasyon kaydı bulunamadı.", 404);
      }

      if (input.rejectIfLeaseExpired && isBookingLeaseExpired(fresh, input.now)) {
        throw new VenueError(
          fresh.status === BookingStatus.HOLD ? "HOLD_EXPIRED" : "DEPOSIT_EXPIRED",
          fresh.status === BookingStatus.HOLD
            ? "Geçici slot kilidinizin süresi doldu. Lütfen takvimden yeniden saat seçiniz."
            : "Kapora ödeme süresi dolduğu için bu işlem tamamlanamadı.",
          409
        );
      }

      if (
        input.expectedFromStatuses &&
        !input.expectedFromStatuses.includes(fresh.status)
      ) {
        throw new VenueError(
          "INVALID_STATE_TRANSITION",
          `Rezervasyon durumu (${fresh.status}) bu işlem için uygun değil.`,
          409
        );
      }

      if (!canTransitionBookingStatus(fresh.status, input.toStatus)) {
        throw new VenueError(
          "INVALID_STATE_TRANSITION",
          `${fresh.status} durumundan ${input.toStatus} durumuna geçiş yapılamaz.`,
          409
        );
      }

      const updated: BookingRecord = {
        ...fresh,
        status: input.toStatus,
        holdExpiresAt:
          input.holdExpiresAt !== undefined ? input.holdExpiresAt : fresh.holdExpiresAt,
        depositExpiresAt:
          input.depositExpiresAt !== undefined ? input.depositExpiresAt : fresh.depositExpiresAt,
        cancellationReason:
          input.cancellationReason !== undefined
            ? input.cancellationReason
            : fresh.cancellationReason,
        cancelledAt: input.cancelledAt !== undefined ? input.cancelledAt : fresh.cancelledAt,
        notes: input.notes !== undefined ? input.notes : fresh.notes,
        updatedAt: input.now,
      };
      this.bookings.set(updated.id, updated);

      this.appendImmutableBookingEvent({
        tenantId: fresh.tenantId,
        bookingId: fresh.id,
        actorId: input.actorId,
        fromStatus: fresh.status,
        toStatus: input.toStatus,
        reason: input.reason,
        metadata: input.metadata ?? null,
        createdAt: input.now,
      });

      return updated;
    });
  }

  async getBookingDetailsById(bookingId: string): Promise<BookingDetailsRecord | null> {
    const b = this.bookings.get(bookingId);
    if (!b) return null;
    return this.toBookingDetails(b);
  }

  async listBookingsByUser(userId: string): Promise<BookingDetailsRecord[]> {
    return Array.from(this.bookings.values())
      .filter((b) => b.userId === userId)
      .sort((a, b) => b.startTime.getTime() - a.startTime.getTime())
      .map((b) => this.toBookingDetails(b));
  }

  async listBookingsByTenant(
    tenantId: string,
    filters?: {
      businessDate?: string | undefined;
      pitchId?: string | undefined;
      status?: BookingStatus | undefined;
    }
  ): Promise<BookingDetailsRecord[]> {
    createTenantFilter(tenantId);
    return Array.from(this.bookings.values())
      .filter((b) => {
        if (b.tenantId !== tenantId) return false;
        if (filters?.businessDate && b.businessDate !== filters.businessDate) return false;
        if (filters?.pitchId && b.pitchId !== filters.pitchId) return false;
        if (filters?.status && b.status !== filters.status) return false;
        return true;
      })
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime())
      .map((b) => this.toBookingDetails(b));
  }

  async listBookingEvents(tenantId: string, bookingId: string): Promise<BookingEventRecord[]> {
    createTenantFilter(tenantId);
    return this.bookingEvents
      .filter((ev) => ev.tenantId === tenantId && ev.bookingId === bookingId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async writeAuditLog(entry: AuditLogInput): Promise<void> {
    this.auditLogs.push({
      ...entry,
      id: crypto.randomUUID(),
      createdAt: new Date(),
    });
  }
}

