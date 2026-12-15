import {
  AuditAction,
  BOOKING_STATUS_LABELS,
  BookingStatus,
  CUSTOMER_CANCELLABLE_STATUSES,
  PLATFORM_CLOSE_OP_MINUTE,
  PLATFORM_OPEN_OP_MINUTE,
  assertTenantOwnership,
  generatePitchOperationalDaySlots,
  getLocalDateTimeParts,
  isBookingLeaseExpired,
  isTerminalBookingStatus,
  operationalMinuteToUtcDate,
  validateCustomerCancellationWindow,
  validateSlotAgainstSchedule,
  type PitchType,
} from "@halisaha/database";
import { getNotificationService } from "@/lib/notification";
import { getWaitlistService } from "@/lib/waitlist";
import {
  assertUserResourceOwnership,
  requireCustomerPermission,
  requirePlatformPermission,
  requireTenantPermission,
  type AuthenticatedActor,
} from "@/lib/auth";
import {
  VenueError,
  createBookingRequestSchema,
  getVenueService,
  type BookingDetailsRecord,
  type BookingEventRecord,
  type VenueRepository,
} from "@/lib/venue";
import {
  adminBookingStatusTransitionSchema,
  availabilityQuerySchema,
  cancelBookingRequestSchema,
  confirmHoldRequestSchema,
  createManualBookingSchema,
  customerBookingsQuerySchema,
  tenantBookingsQuerySchema,
} from "./schemas";

export interface AvailableSlotDto {
  pitchId: string;
  pitchName: string;
  pitchType: PitchType;
  capacity: number;
  branchId: string;
  branchName: string;
  businessDate: string;
  startTimeUtc: string;
  endTimeUtc: string;
  localStartTime: string;
  localEndTime: string;
  crossesMidnight: boolean;
  durationMinutes: number;
  bufferDurationMinutes: number;
  priceInCents: number;
  depositPriceInCents: number;
  isNightTariff: boolean;
}

export interface SerializedBookingDto {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  branchId: string;
  branchName: string;
  pitchId: string;
  pitchName: string;
  userId: string;
  userFullName?: string | undefined;
  businessDate: string;
  startTime: string;
  endTime: string;
  localStartTime: string;
  localEndTime: string;
  status: BookingStatus;
  statusLabel: string;
  totalPriceInCents: number;
  depositPriceInCents: number;
  notes: string | null;
  cancellationReason: string | null;
  cancelledAt: string | null;
  holdExpiresAt: string | null;
  depositExpiresAt: string | null;
  canCancel: boolean;
  cancellationDeadlineYmd: string;
  cancellationBlockedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedBookingEventDto {
  id: string;
  bookingId: string;
  actorId: string | null;
  fromStatus: BookingStatus;
  fromStatusLabel: string;
  toStatus: BookingStatus;
  toStatusLabel: string;
  reason: string;
  metadata: string | null;
  createdAt: string;
}

function formatLocalHhMm(dateUtc: Date, timezone: string): string {
  const parts = getLocalDateTimeParts(dateUtc, timezone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function serializeBooking(
  record: BookingDetailsRecord,
  nowUtc: Date,
  includeUserFullName = false
): SerializedBookingDto {
  const tz = record.tenantTimezone || "Europe/Istanbul";
  const cancelCheck = validateCustomerCancellationWindow({
    businessDate: record.businessDate,
    startTimeUtc: record.startTime,
    nowUtc,
    timezone: tz,
  });

  const isStatusCancellable = CUSTOMER_CANCELLABLE_STATUSES.includes(record.status);
  const canCancel = isStatusCancellable && cancelCheck.ok;

  let cancellationBlockedReason: string | null = null;
  if (!isStatusCancellable) {
    cancellationBlockedReason = `Bu rezervasyon (${BOOKING_STATUS_LABELS[record.status]}) durumunda olduğu için iptal edilemez.`;
  } else if (!cancelCheck.ok) {
    cancellationBlockedReason = cancelCheck.reason;
  }

  return {
    id: record.id,
    tenantId: record.tenantId,
    tenantName: record.tenantName,
    tenantSlug: record.tenantSlug,
    branchId: record.branchId,
    branchName: record.branchName,
    pitchId: record.pitchId,
    pitchName: record.pitchName,
    userId: record.userId,
    ...(includeUserFullName && record.userFullName ? { userFullName: record.userFullName } : {}),
    businessDate: record.businessDate,
    startTime: record.startTime.toISOString(),
    endTime: record.endTime.toISOString(),
    localStartTime: formatLocalHhMm(record.startTime, tz),
    localEndTime: formatLocalHhMm(record.endTime, tz),
    status: record.status,
    statusLabel: BOOKING_STATUS_LABELS[record.status],
    totalPriceInCents: record.totalPriceInCents,
    depositPriceInCents: record.depositPriceInCents,
    notes: record.notes,
    cancellationReason: record.cancellationReason,
    cancelledAt: record.cancelledAt ? record.cancelledAt.toISOString() : null,
    holdExpiresAt: record.holdExpiresAt ? record.holdExpiresAt.toISOString() : null,
    depositExpiresAt: record.depositExpiresAt ? record.depositExpiresAt.toISOString() : null,
    canCancel,
    cancellationDeadlineYmd: cancelCheck.deadlineYmd,
    cancellationBlockedReason,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function serializeBookingEvent(ev: BookingEventRecord): SerializedBookingEventDto {
  return {
    id: ev.id,
    bookingId: ev.bookingId,
    actorId: ev.actorId,
    fromStatus: ev.fromStatus,
    fromStatusLabel: BOOKING_STATUS_LABELS[ev.fromStatus],
    toStatus: ev.toStatus,
    toStatusLabel: BOOKING_STATUS_LABELS[ev.toStatus],
    reason: ev.reason,
    metadata: ev.metadata,
    createdAt: ev.createdAt.toISOString(),
  };
}

export class BookingService {
  private readonly repoOverride?: VenueRepository | undefined;
  private readonly clockOverride?: (() => Date) | undefined;

  constructor(repo?: VenueRepository, clock?: () => Date) {
    this.repoOverride = repo;
    this.clockOverride = clock;
  }

  private get repo(): VenueRepository {
    return this.repoOverride ?? getVenueService().getRepository();
  }

  private now(): Date {
    return this.clockOverride ? this.clockOverride() : getVenueService().getNow();
  }

  // ---------------------------------------------------------------------------
  // 1. SÜRESİ DOLAN GEÇİCİ KİLİTLERİN (HOLD / DEPOSIT_PENDING) TEMİZLENMESİ
  // ---------------------------------------------------------------------------

  async expireStaleBookings(
    nowOverride?: Date,
    tenantId?: string
  ): Promise<{ expiredCount: number; expiredIds: string[] }> {
    const effectiveNow = nowOverride ?? this.now();
    const expired = await this.repo.expireStaleBookings(effectiveNow, tenantId);

    for (const item of expired) {
      await this.repo.writeAuditLog({
        tenantId: item.tenantId,
        actorId: null,
        action: AuditAction.STATUS_CHANGE,
        entityType: "Booking",
        entityId: item.id,
        reason: "Süresi dolan rezervasyon kilidi otomatik olarak EXPIRED durumuna geçirildi",
        details: JSON.stringify({
          pitchId: item.pitchId,
          businessDate: item.businessDate,
        }),
        ipAddress: null,
      });

      const details = await this.repo.getBookingDetailsById(item.id);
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
          reason: "Rezervasyon veya kapora ödeme süresi doldu",
          now: effectiveNow,
        });
      }
    }

    // Süresi dolan teklifleri temizle ve boşa çıkan slotlarda sıradaki takıma atomik teklif gönder
    await getWaitlistService().processWaitlistQueue(effectiveNow, tenantId);

    return {
      expiredCount: expired.length,
      expiredIds: expired.map((b) => b.id),
    };
  }

  async expireStaleBookingsAuthorized(
    actor: AuthenticatedActor | null,
    options?: {
      tenantId?: string | undefined;
      isInternalCron?: boolean | undefined;
      nowOverride?: Date | undefined;
    }
  ): Promise<{ expiredCount: number; expiredIds: string[] }> {
    if (!options?.isInternalCron) {
      if (options?.tenantId) {
        requireTenantPermission(actor, options.tenantId, "tenant:calendar:view");
      } else {
        requirePlatformPermission(actor, "platform:tenants:manage");
      }
    }

    return this.expireStaleBookings(options?.nowOverride, options?.tenantId);
  }

  // ---------------------------------------------------------------------------
  // 2. MÜSAİTLİK MOTORU: YALNIZCA GERÇEKTEN UYGUN SLOTLARI SÜRE & FİYATLA SUNMA
  // ---------------------------------------------------------------------------

  async getAvailableSlots(rawQuery: unknown, nowOverride?: Date) {
    const query = availabilityQuerySchema.parse(rawQuery);
    const effectiveNow = nowOverride ?? this.now();

    const tenant = await this.repo.getTenantBySlug(query.slug);
    if (!tenant || !tenant.isActive) {
      throw new VenueError("NOT_FOUND", "İşletme bulunamadı.", 404);
    }

    await this.expireStaleBookings(effectiveNow, tenant.id);

    const windowStartUtc = operationalMinuteToUtcDate(
      query.date,
      PLATFORM_OPEN_OP_MINUTE,
      tenant.timezone
    );
    const windowEndUtc = operationalMinuteToUtcDate(
      query.date,
      PLATFORM_CLOSE_OP_MINUTE,
      tenant.timezone
    );

    const [branches, allPitches, openingHours, priceRules, blackouts, bookings] =
      await Promise.all([
        this.repo.listBranchesByTenant(tenant.id),
        this.repo.listPitchesByTenant(tenant.id),
        this.repo.listOpeningHoursByTenant(tenant.id),
        this.repo.listPriceRulesByTenant(tenant.id),
        this.repo.listBlackoutsInWindow(tenant.id, windowStartUtc, windowEndUtc, query.pitchId),
        this.repo.listBookingsInWindow(tenant.id, windowStartUtc, windowEndUtc, query.pitchId),
      ]);

    const activeBranches = branches.filter(
      (b) => b.isActive && (!query.branchId || b.id === query.branchId)
    );
    const activeBranchMap = new Map(activeBranches.map((b) => [b.id, b.name]));

    const targetPitches = allPitches.filter(
      (p) =>
        p.isActive &&
        activeBranchMap.has(p.branchId) &&
        (!query.pitchId || p.id === query.pitchId)
    );

    const availableSlots: AvailableSlotDto[] = [];

    for (const pitch of targetPitches) {
      const dayView = generatePitchOperationalDaySlots({
        pitchId: pitch.id,
        businessDate: query.date,
        timezone: tenant.timezone,
        openingHours,
        blackouts,
        bookings,
        priceRules,
        depositConfig: {
          depositType: tenant.depositType,
          depositValue: tenant.depositValue,
        },
        defaults: {
          slotDurationMinutes: tenant.defaultSlotDurationMinutes,
          startIntervalMinutes: tenant.defaultStartIntervalMinutes,
          bufferDurationMinutes: tenant.defaultBufferMinutes,
        },
        includeAdminDetails: false,
        nowUtc: effectiveNow,
      });

      for (const slot of dayView.slots) {
        if (!slot.isBookable || slot.status !== "AVAILABLE") continue;
        if (slot.priceInCents === null || slot.depositPriceInCents === null) continue;
        if (
          query.durationMinutes !== undefined &&
          slot.durationMinutes !== query.durationMinutes
        ) {
          continue;
        }

        availableSlots.push({
          pitchId: pitch.id,
          pitchName: pitch.name,
          pitchType: pitch.pitchType,
          capacity: pitch.capacity,
          branchId: pitch.branchId,
          branchName: activeBranchMap.get(pitch.branchId) ?? "Ana Şube",
          businessDate: slot.businessDate,
          startTimeUtc: slot.startTimeUtc,
          endTimeUtc: slot.endTimeUtc,
          localStartTime: slot.localStartTime,
          localEndTime: slot.localEndTime,
          crossesMidnight: slot.crossesMidnight,
          durationMinutes: slot.durationMinutes,
          bufferDurationMinutes: slot.bufferDurationMinutes,
          priceInCents: slot.priceInCents,
          depositPriceInCents: slot.depositPriceInCents,
          isNightTariff: slot.isNightTariff,
        });
      }
    }

    return {
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        city: tenant.city,
        district: tenant.district,
        depositType: tenant.depositType,
        depositValue: tenant.depositValue,
        holdTimeLimitMinutes: tenant.holdTimeLimitMinutes,
        depositTimeLimitMinutes: tenant.depositTimeLimitMinutes,
        timezone: tenant.timezone,
      },
      date: query.date,
      availableSlots,
    };
  }

  // ---------------------------------------------------------------------------
  // 3. MÜŞTERİ SLOT KİLİTLEME (HOLD), REVİZEYE GEÇİŞ, SERBEST BIRAKMA & İPTAL
  // ---------------------------------------------------------------------------

  async createCustomerHold(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedBookingDto> {
    const authed = requireCustomerPermission(actor, "customer:bookings:create");
    const parsed = createBookingRequestSchema.parse(rawInput);
    const effectiveNow = nowOverride ?? this.now();

    const resolved = await this.repo.getPitchByIdGlobal(parsed.pitchId);
    if (!resolved) {
      throw new VenueError("NOT_FOUND", "Seçilen saha bulunamadı.", 404);
    }

    const { pitch, branch, tenant } = resolved;
    await this.expireStaleBookings(effectiveNow, tenant.id);

    const startUtc = new Date(parsed.startTime);
    const endUtc = new Date(parsed.endTime);

    const marginMs = 2 * 60 * 60 * 1000;
    const queryStart = new Date(startUtc.getTime() - marginMs);
    const queryEnd = new Date(endUtc.getTime() + marginMs);

    const [openingHours, priceRules, blackouts, bookings] = await Promise.all([
      this.repo.listOpeningHoursByTenant(tenant.id),
      this.repo.listPriceRulesByTenant(tenant.id),
      this.repo.listBlackoutsInWindow(tenant.id, queryStart, queryEnd, pitch.id),
      this.repo.listBookingsInWindow(tenant.id, queryStart, queryEnd, pitch.id),
    ]);

    const scheduleCheck = validateSlotAgainstSchedule({
      pitchId: pitch.id,
      pitchIsActive: pitch.isActive,
      branchIsActive: branch.isActive,
      tenantIsActive: tenant.isActive,
      startTimeUtc: startUtc,
      endTimeUtc: endUtc,
      timezone: tenant.timezone,
      openingHours,
      blackouts,
      bookings,
      priceRules,
      depositConfig: {
        depositType: tenant.depositType,
        depositValue: tenant.depositValue,
      },
      defaults: {
        slotDurationMinutes: tenant.defaultSlotDurationMinutes,
        startIntervalMinutes: tenant.defaultStartIntervalMinutes,
        bufferDurationMinutes: tenant.defaultBufferMinutes,
      },
      nowUtc: effectiveNow,
    });

    if (!scheduleCheck.ok) {
      const statusMap: Record<typeof scheduleCheck.code, number> = {
        OUTSIDE_OPERATING_HOURS: 400,
        INVALID_SLOT_ALIGNMENT: 400,
        PITCH_INACTIVE: 400,
        PAST_SLOT: 400,
        PRICING_UNAVAILABLE: 422,
        BLACKOUT_CONFLICT: 409,
        BOOKING_CONFLICT: 409,
      };
      throw new VenueError(
        scheduleCheck.code,
        scheduleCheck.reason,
        statusMap[scheduleCheck.code]
      );
    }

    const holdExpiresAt = new Date(
      effectiveNow.getTime() + tenant.holdTimeLimitMinutes * 60 * 1000
    );

    const created = await this.repo.createBookingAtomic({
      tenantId: tenant.id,
      pitchId: pitch.id,
      userId: authed.userId,
      userFullName: authed.fullName,
      businessDate: scheduleCheck.businessDate,
      startTime: startUtc,
      endTime: endUtc,
      status: BookingStatus.HOLD,
      totalPriceInCents: scheduleCheck.totalPriceInCents,
      depositPriceInCents: scheduleCheck.depositPriceInCents,
      notes: parsed.notes ?? null,
      holdExpiresAt,
      depositExpiresAt: null,
      bufferDurationMinutes: scheduleCheck.bufferDurationMinutes,
      now: effectiveNow,
      actorId: authed.userId,
      eventReason: "Müşteri geçici slot kilidi (HOLD) oluşturdu",
      eventMetadata: JSON.stringify({
        holdTimeLimitMinutes: tenant.holdTimeLimitMinutes,
        totalPriceInCents: scheduleCheck.totalPriceInCents,
        depositPriceInCents: scheduleCheck.depositPriceInCents,
      }),
    });

    await this.repo.writeAuditLog({
      tenantId: tenant.id,
      actorId: authed.userId,
      action: AuditAction.CREATE,
      entityType: "Booking",
      entityId: created.id,
      reason: "Rezervasyon geçici kilidi (HOLD) oluşturuldu",
      details: JSON.stringify({
        pitchId: pitch.id,
        businessDate: created.businessDate,
        totalPriceInCents: created.totalPriceInCents,
        depositPriceInCents: created.depositPriceInCents,
      }),
      ipAddress: ipAddress ?? null,
    });

    const details = await this.repo.getBookingDetailsById(created.id);
    if (!details) {
      throw new VenueError("NOT_FOUND", "Oluşturulan rezervasyon okunamadı.", 404);
    }

    await getNotificationService().dispatchBookingOrPaymentNotification({
      type: "BOOKING_HOLD",
      tenantId: details.tenantId,
      tenantName: details.tenantName,
      branchName: details.branchName,
      pitchName: details.pitchName,
      tenantTimezone: details.tenantTimezone,
      userId: details.userId,
      bookingId: details.id,
      businessDate: details.businessDate,
      startTime: details.startTime,
      endTime: details.endTime,
      totalPriceInCents: details.totalPriceInCents,
      depositPriceInCents: details.depositPriceInCents,
      expiresAt: details.holdExpiresAt,
      now: effectiveNow,
    });

    return serializeBooking(details, effectiveNow);
  }

  async confirmHoldToDepositPending(
    actor: AuthenticatedActor | null,
    bookingId: string,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedBookingDto> {
    const authed = requireCustomerPermission(actor, "customer:bookings:own");
    const parsed = confirmHoldRequestSchema.parse(rawInput ?? {});
    const effectiveNow = nowOverride ?? this.now();

    const existing = await this.repo.getBookingDetailsById(bookingId);
    if (!existing) {
      throw new VenueError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }
    assertUserResourceOwnership(authed, existing);

    // İdempotent davranış: Zaten DEPOSIT_PENDING ise ve süresi dolmamışsa mevcut kaydı döndür
    if (
      existing.status === BookingStatus.DEPOSIT_PENDING &&
      !isBookingLeaseExpired(existing, effectiveNow)
    ) {
      return serializeBooking(existing, effectiveNow);
    }

    if (
      existing.status === BookingStatus.HOLD &&
      isBookingLeaseExpired(existing, effectiveNow)
    ) {
      await this.expireStaleBookings(effectiveNow, existing.tenantId);
      throw new VenueError(
        "HOLD_EXPIRED",
        "Geçici slot kilidinizin süresi doldu. Lütfen takvimden yeniden saat seçiniz.",
        409
      );
    }

    if (existing.status !== BookingStatus.HOLD) {
      throw new VenueError(
        "INVALID_STATE_TRANSITION",
        `Bu rezervasyon (${BOOKING_STATUS_LABELS[existing.status]}) durumunda olduğu için kapora adımına geçirilemez.`,
        409
      );
    }

    const tenant = await this.repo.getTenantById(existing.tenantId);
    const depositLimitMinutes = tenant?.depositTimeLimitMinutes ?? 15;
    const depositExpiresAt = new Date(effectiveNow.getTime() + depositLimitMinutes * 60 * 1000);

    await this.repo.transitionBookingStatusAtomic({
      bookingId: existing.id,
      expectedFromStatuses: [BookingStatus.HOLD],
      toStatus: BookingStatus.DEPOSIT_PENDING,
      actorId: authed.userId,
      reason: "Müşteri rezervasyonu onayladı; kapora ödemesi bekleniyor (Revize)",
      metadata: JSON.stringify({ depositTimeLimitMinutes: depositLimitMinutes }),
      now: effectiveNow,
      rejectIfLeaseExpired: true,
      holdExpiresAt: null,
      depositExpiresAt,
      ...(parsed.notes !== undefined ? { notes: parsed.notes || null } : {}),
    });

    await this.repo.writeAuditLog({
      tenantId: existing.tenantId,
      actorId: authed.userId,
      action: AuditAction.STATUS_CHANGE,
      entityType: "Booking",
      entityId: existing.id,
      reason: "HOLD durumundan DEPOSIT_PENDING (Revize) durumuna geçildi",
      ipAddress: ipAddress ?? null,
    });

    const updated = await this.repo.getBookingDetailsById(existing.id);
    if (!updated) {
      throw new VenueError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }

    await getNotificationService().dispatchBookingOrPaymentNotification({
      type: "DEPOSIT_REQUIRED",
      tenantId: updated.tenantId,
      tenantName: updated.tenantName,
      branchName: updated.branchName,
      pitchName: updated.pitchName,
      tenantTimezone: updated.tenantTimezone,
      userId: updated.userId,
      bookingId: updated.id,
      businessDate: updated.businessDate,
      startTime: updated.startTime,
      endTime: updated.endTime,
      totalPriceInCents: updated.totalPriceInCents,
      depositPriceInCents: updated.depositPriceInCents,
      expiresAt: updated.depositExpiresAt,
      now: effectiveNow,
    });

    return serializeBooking(updated, effectiveNow);
  }

  async releaseCustomerHold(
    actor: AuthenticatedActor | null,
    bookingId: string,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedBookingDto> {
    const authed = requireCustomerPermission(actor, "customer:bookings:own");
    const effectiveNow = nowOverride ?? this.now();

    const existing = await this.repo.getBookingDetailsById(bookingId);
    if (!existing) {
      throw new VenueError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }
    assertUserResourceOwnership(authed, existing);

    if (existing.status === BookingStatus.EXPIRED) {
      return serializeBooking(existing, effectiveNow);
    }

    if (existing.status !== BookingStatus.HOLD) {
      throw new VenueError(
        "INVALID_STATE_TRANSITION",
        "Yalnızca geçici kilit (HOLD) aşamasındaki seçimler serbest bırakılabilir.",
        409
      );
    }

    await this.repo.transitionBookingStatusAtomic({
      bookingId: existing.id,
      expectedFromStatuses: [BookingStatus.HOLD],
      toStatus: BookingStatus.EXPIRED,
      actorId: authed.userId,
      reason: "Müşteri geçici slot kilidini serbest bıraktı",
      now: effectiveNow,
      holdExpiresAt: null,
      depositExpiresAt: null,
    });

    await this.repo.writeAuditLog({
      tenantId: existing.tenantId,
      actorId: authed.userId,
      action: AuditAction.STATUS_CHANGE,
      entityType: "Booking",
      entityId: existing.id,
      reason: "Müşteri geçici slot kilidini serbest bıraktı",
      ipAddress: ipAddress ?? null,
    });

    await getWaitlistService().handleBookingReleasedOrCancelled({
      bookingId: existing.id,
      tenantId: existing.tenantId,
      userId: existing.userId,
      pitchName: existing.pitchName,
      tenantTimezone: existing.tenantTimezone,
      businessDate: existing.businessDate,
      startTime: existing.startTime,
      endTime: existing.endTime,
      kind: "EXPIRED",
      reason: "Müşteri geçici slot kilidini serbest bıraktı",
      now: effectiveNow,
    });

    const updated = await this.repo.getBookingDetailsById(existing.id);
    if (!updated) {
      throw new VenueError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }

    return serializeBooking(updated, effectiveNow);
  }

  async cancelCustomerBooking(
    actor: AuthenticatedActor | null,
    bookingId: string,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedBookingDto> {
    const authed = requireCustomerPermission(actor, "customer:bookings:own");
    const parsed = cancelBookingRequestSchema.parse(rawInput ?? {});
    const effectiveNow = nowOverride ?? this.now();

    const existing = await this.repo.getBookingDetailsById(bookingId);
    if (!existing) {
      throw new VenueError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }
    assertUserResourceOwnership(authed, existing);

    if (isBookingLeaseExpired(existing, effectiveNow)) {
      await this.expireStaleBookings(effectiveNow, existing.tenantId);
      throw new VenueError(
        "INVALID_STATE_TRANSITION",
        "Rezervasyon süresi zaten dolduğu için iptal edilemez.",
        409
      );
    }

    if (isTerminalBookingStatus(existing.status)) {
      throw new VenueError(
        "INVALID_STATE_TRANSITION",
        `Bu rezervasyon zaten sonlanmış (${BOOKING_STATUS_LABELS[existing.status]}) durumdadır.`,
        409
      );
    }

    // KABUL KRİTERİ 2: Maç günü iptal kuralı her API isteğinde sunucu tarafında doğrulanır (403 Forbidden)
    const windowCheck = validateCustomerCancellationWindow({
      businessDate: existing.businessDate,
      startTimeUtc: existing.startTime,
      nowUtc: effectiveNow,
      timezone: existing.tenantTimezone,
    });

    if (!windowCheck.ok) {
      await this.repo.writeAuditLog({
        tenantId: existing.tenantId,
        actorId: authed.userId,
        action: AuditAction.AUTH_ACCESS_DENIED,
        entityType: "Booking",
        entityId: existing.id,
        reason: windowCheck.reason,
        ipAddress: ipAddress ?? null,
      });
      throw new VenueError(windowCheck.code, windowCheck.reason, 403);
    }

    await this.repo.transitionBookingStatusAtomic({
      bookingId: existing.id,
      expectedFromStatuses: CUSTOMER_CANCELLABLE_STATUSES,
      toStatus: BookingStatus.CANCELLED,
      actorId: authed.userId,
      reason: parsed.reason,
      metadata: JSON.stringify({
        deadlineYmd: windowCheck.deadlineYmd,
        hoursUntilMatch: Math.round(windowCheck.hoursUntilMatch * 100) / 100,
        is24hPlusBeforeMatch: windowCheck.is24hPlusBeforeMatch,
      }),
      now: effectiveNow,
      rejectIfLeaseExpired: true,
      holdExpiresAt: null,
      depositExpiresAt: null,
      cancellationReason: parsed.reason,
      cancelledAt: effectiveNow,
    });

    await this.repo.writeAuditLog({
      tenantId: existing.tenantId,
      actorId: authed.userId,
      action: AuditAction.STATUS_CHANGE,
      entityType: "Booking",
      entityId: existing.id,
      reason: `Müşteri iptali: ${parsed.reason}`,
      ipAddress: ipAddress ?? null,
    });

    await getWaitlistService().handleBookingReleasedOrCancelled({
      bookingId: existing.id,
      tenantId: existing.tenantId,
      userId: existing.userId,
      pitchName: existing.pitchName,
      tenantTimezone: existing.tenantTimezone,
      businessDate: existing.businessDate,
      startTime: existing.startTime,
      endTime: existing.endTime,
      kind: "CANCELLED",
      reason: parsed.reason,
      now: effectiveNow,
    });

    const updated = await this.repo.getBookingDetailsById(existing.id);
    if (!updated) {
      throw new VenueError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }

    return serializeBooking(updated, effectiveNow);
  }

  // ---------------------------------------------------------------------------
  // 4. MÜŞTERİ REZERVASYON LİSTESİ, DETAYI VE DEĞİŞTİRİLEMEZ DENETİM GEÇMİŞİ
  // ---------------------------------------------------------------------------

  async listCustomerBookings(
    actor: AuthenticatedActor | null,
    rawQuery: unknown,
    nowOverride?: Date
  ): Promise<SerializedBookingDto[]> {
    const authed = requireCustomerPermission(actor, "customer:bookings:own");
    const query = customerBookingsQuerySchema.parse(rawQuery ?? {});
    const effectiveNow = nowOverride ?? this.now();

    await this.expireStaleBookings(effectiveNow);
    const list = await this.repo.listBookingsByUser(authed.userId);

    const filtered = list.filter((b) => {
      const isActive = !isTerminalBookingStatus(b.status) && b.endTime.getTime() > effectiveNow.getTime();
      if (query.scope === "active") return isActive;
      if (query.scope === "history") return !isActive;
      return true;
    });

    return filtered.map((b) => serializeBooking(b, effectiveNow));
  }

  async getCustomerBookingDetail(
    actor: AuthenticatedActor | null,
    bookingId: string,
    nowOverride?: Date
  ): Promise<{
    booking: SerializedBookingDto;
    events: SerializedBookingEventDto[];
  }> {
    const authed = requireCustomerPermission(actor, "customer:bookings:own");
    const effectiveNow = nowOverride ?? this.now();

    await this.expireStaleBookings(effectiveNow);
    const existing = await this.repo.getBookingDetailsById(bookingId);
    if (!existing) {
      throw new VenueError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }
    assertUserResourceOwnership(authed, existing);

    const events = await this.repo.listBookingEvents(existing.tenantId, existing.id);
    return {
      booking: serializeBooking(existing, effectiveNow),
      events: events.map(serializeBookingEvent),
    };
  }

  // ---------------------------------------------------------------------------
  // 5. ADMİN / PERSONEL MANUEL REZERVASYON VE DURUM YÖNETİMİ
  // ---------------------------------------------------------------------------

  async listTenantBookings(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawQuery: unknown,
    nowOverride?: Date
  ): Promise<
    Array<{
      booking: SerializedBookingDto;
      events: SerializedBookingEventDto[];
    }>
  > {
    requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    const query = tenantBookingsQuerySchema.parse(rawQuery ?? {});
    const effectiveNow = nowOverride ?? this.now();

    await this.expireStaleBookings(effectiveNow, tenantId);
    const rows = await this.repo.listBookingsByTenant(tenantId, {
      ...(query.date ? { businessDate: query.date } : {}),
      ...(query.pitchId ? { pitchId: query.pitchId } : {}),
      ...(query.status ? { status: query.status } : {}),
    });

    const results = await Promise.all(
      rows.map(async (row) => {
        const events = await this.repo.listBookingEvents(tenantId, row.id);
        return {
          booking: serializeBooking(row, effectiveNow, true),
          events: events.map(serializeBookingEvent),
        };
      })
    );

    return results;
  }

  async createAdminManualBooking(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedBookingDto> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:bookings:manual");
    const parsed = createManualBookingSchema.parse(rawInput);
    const effectiveNow = nowOverride ?? this.now();

    const resolved = await this.repo.getPitchByIdGlobal(parsed.pitchId);
    if (!resolved) {
      throw new VenueError("NOT_FOUND", "Seçilen saha bulunamadı.", 404);
    }
    assertTenantOwnership(resolved.pitch, tenantId);

    const { pitch, branch, tenant } = resolved;
    await this.expireStaleBookings(effectiveNow, tenantId);

    const startUtc = new Date(parsed.startTime);
    const endUtc = new Date(parsed.endTime);

    const marginMs = 2 * 60 * 60 * 1000;
    const queryStart = new Date(startUtc.getTime() - marginMs);
    const queryEnd = new Date(endUtc.getTime() + marginMs);

    const [openingHours, priceRules, blackouts, bookings] = await Promise.all([
      this.repo.listOpeningHoursByTenant(tenantId),
      this.repo.listPriceRulesByTenant(tenantId),
      this.repo.listBlackoutsInWindow(tenantId, queryStart, queryEnd, pitch.id),
      this.repo.listBookingsInWindow(tenantId, queryStart, queryEnd, pitch.id),
    ]);

    const scheduleCheck = validateSlotAgainstSchedule({
      pitchId: pitch.id,
      pitchIsActive: pitch.isActive,
      branchIsActive: branch.isActive,
      tenantIsActive: tenant.isActive,
      startTimeUtc: startUtc,
      endTimeUtc: endUtc,
      timezone: tenant.timezone,
      openingHours,
      blackouts,
      bookings,
      priceRules,
      depositConfig: {
        depositType: tenant.depositType,
        depositValue: tenant.depositValue,
      },
      defaults: {
        slotDurationMinutes: tenant.defaultSlotDurationMinutes,
        startIntervalMinutes: tenant.defaultStartIntervalMinutes,
        bufferDurationMinutes: tenant.defaultBufferMinutes,
      },
      nowUtc: effectiveNow,
    });

    if (!scheduleCheck.ok) {
      const statusMap: Record<typeof scheduleCheck.code, number> = {
        OUTSIDE_OPERATING_HOURS: 400,
        INVALID_SLOT_ALIGNMENT: 400,
        PITCH_INACTIVE: 400,
        PAST_SLOT: 400,
        PRICING_UNAVAILABLE: 422,
        BLACKOUT_CONFLICT: 409,
        BOOKING_CONFLICT: 409,
      };
      throw new VenueError(
        scheduleCheck.code,
        scheduleCheck.reason,
        statusMap[scheduleCheck.code]
      );
    }

    const targetStatus =
      parsed.initialStatus === "CONFIRMED"
        ? BookingStatus.CONFIRMED
        : BookingStatus.DEPOSIT_PENDING;
    const depositExpiresAt =
      targetStatus === BookingStatus.DEPOSIT_PENDING
        ? new Date(effectiveNow.getTime() + tenant.depositTimeLimitMinutes * 60 * 1000)
        : null;

    const guestLabel = `${parsed.customerName}${parsed.customerPhone ? ` (${parsed.customerPhone})` : ""}`;
    const combinedNotes = `[Manuel Kayıt: ${guestLabel}]${parsed.notes ? ` ${parsed.notes}` : ""}`;

    const created = await this.repo.createBookingAtomic({
      tenantId,
      pitchId: pitch.id,
      userId: authed.userId,
      userFullName: guestLabel,
      businessDate: scheduleCheck.businessDate,
      startTime: startUtc,
      endTime: endUtc,
      status: targetStatus,
      totalPriceInCents: scheduleCheck.totalPriceInCents,
      depositPriceInCents: scheduleCheck.depositPriceInCents,
      notes: combinedNotes,
      holdExpiresAt: null,
      depositExpiresAt,
      bufferDurationMinutes: scheduleCheck.bufferDurationMinutes,
      now: effectiveNow,
      actorId: authed.userId,
      eventReason: `Manuel rezervasyon oluşturuldu: ${parsed.reason}`,
      eventMetadata: JSON.stringify({
        manual: true,
        customerName: parsed.customerName,
        customerPhone: parsed.customerPhone ?? null,
      }),
    });

    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.MANUAL_OVERRIDE,
      entityType: "Booking",
      entityId: created.id,
      reason: parsed.reason,
      details: JSON.stringify({
        pitchId: pitch.id,
        businessDate: created.businessDate,
        initialStatus: targetStatus,
        customerName: parsed.customerName,
      }),
      ipAddress: ipAddress ?? null,
    });

    const details = await this.repo.getBookingDetailsById(created.id);
    if (!details) {
      throw new VenueError("NOT_FOUND", "Oluşturulan manuel rezervasyon okunamadı.", 404);
    }

    await getNotificationService().dispatchBookingOrPaymentNotification({
      type: targetStatus === BookingStatus.CONFIRMED ? "BOOKING_CONFIRMED" : "DEPOSIT_REQUIRED",
      tenantId: details.tenantId,
      tenantName: details.tenantName,
      branchName: details.branchName,
      pitchName: details.pitchName,
      tenantTimezone: details.tenantTimezone,
      userId: details.userId,
      bookingId: details.id,
      businessDate: details.businessDate,
      startTime: details.startTime,
      endTime: details.endTime,
      totalPriceInCents: details.totalPriceInCents,
      depositPriceInCents: details.depositPriceInCents,
      expiresAt: details.depositExpiresAt,
      now: effectiveNow,
    });

    return serializeBooking(details, effectiveNow, true);
  }

  async transitionTenantBookingStatus(
    actor: AuthenticatedActor | null,
    tenantId: string,
    bookingId: string,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedBookingDto> {
    const parsed = adminBookingStatusTransitionSchema.parse(rawInput);
    const requiredPermission =
      parsed.status === "COMPLETED" || parsed.status === "NO_SHOW"
        ? "tenant:bookings:checkin"
        : "tenant:bookings:manual";
    const { actor: authed } = requireTenantPermission(actor, tenantId, requiredPermission);
    const effectiveNow = nowOverride ?? this.now();

    await this.expireStaleBookings(effectiveNow, tenantId);
    const existing = await this.repo.getBookingDetailsById(bookingId);
    if (!existing) {
      throw new VenueError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }
    assertTenantOwnership(existing, tenantId);

    const targetStatus = BookingStatus[parsed.status];

    if (
      (targetStatus === BookingStatus.COMPLETED || targetStatus === BookingStatus.NO_SHOW) &&
      effectiveNow.getTime() < existing.startTime.getTime()
    ) {
      throw new VenueError(
        "VALIDATION_ERROR",
        "Henüz başlama zamanı gelmemiş bir maç Tamamlandı veya Gelinmedi olarak işaretlenemez.",
        400
      );
    }

    await this.repo.transitionBookingStatusAtomic({
      bookingId: existing.id,
      toStatus: targetStatus,
      actorId: authed.userId,
      reason: parsed.reason,
      metadata: JSON.stringify({ adminTransition: true }),
      now: effectiveNow,
      holdExpiresAt: null,
      depositExpiresAt: null,
      ...(targetStatus === BookingStatus.CANCELLED
        ? {
            cancellationReason: parsed.reason,
            cancelledAt: effectiveNow,
          }
        : {}),
    });

    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action:
        targetStatus === BookingStatus.COMPLETED || targetStatus === BookingStatus.NO_SHOW
          ? AuditAction.STATUS_CHANGE
          : AuditAction.MANUAL_OVERRIDE,
      entityType: "Booking",
      entityId: existing.id,
      reason: parsed.reason,
      details: JSON.stringify({
        fromStatus: existing.status,
        toStatus: targetStatus,
      }),
      ipAddress: ipAddress ?? null,
    });

    if (targetStatus === BookingStatus.CANCELLED) {
      await getWaitlistService().handleBookingReleasedOrCancelled({
        bookingId: existing.id,
        tenantId: existing.tenantId,
        userId: existing.userId,
        pitchName: existing.pitchName,
        tenantTimezone: existing.tenantTimezone,
        businessDate: existing.businessDate,
        startTime: existing.startTime,
        endTime: existing.endTime,
        kind: "CANCELLED",
        reason: parsed.reason,
        now: effectiveNow,
      });
    } else if (targetStatus === BookingStatus.CONFIRMED) {
      await getWaitlistService().handleBookingConfirmed({
        tenantId: existing.tenantId,
        pitchId: existing.pitchId,
        pitchName: existing.pitchName,
        tenantName: existing.tenantName,
        tenantTimezone: existing.tenantTimezone,
        businessDate: existing.businessDate,
        startTime: existing.startTime,
        endTime: existing.endTime,
        now: effectiveNow,
      });

      await getNotificationService().dispatchBookingOrPaymentNotification({
        type: "BOOKING_CONFIRMED",
        tenantId: existing.tenantId,
        tenantName: existing.tenantName,
        branchName: existing.branchName,
        pitchName: existing.pitchName,
        tenantTimezone: existing.tenantTimezone,
        userId: existing.userId,
        bookingId: existing.id,
        businessDate: existing.businessDate,
        startTime: existing.startTime,
        endTime: existing.endTime,
        totalPriceInCents: existing.totalPriceInCents,
        depositPriceInCents: existing.depositPriceInCents,
        now: effectiveNow,
      });
    }

    const updated = await this.repo.getBookingDetailsById(existing.id);
    if (!updated) {
      throw new VenueError("NOT_FOUND", "Rezervasyon bulunamadı.", 404);
    }
    return serializeBooking(updated, effectiveNow, true);
  }
}
