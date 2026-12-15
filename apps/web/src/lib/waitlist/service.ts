import {
  AuditAction,
  BookingStatus,
  MAX_WAITLIST_ENTRIES_PER_SLOT,
  NotificationChannel,
  NotificationType,
  OFFER_STATUS_LABELS,
  OfferStatus,
  WAITLIST_STATUS_LABELS,
  WaitlistStatus,
  buildWaitlistSlotKey,
  calculateBusinessDate,
  computeActiveQueuePosition,
  doSlotsOverlap,
  getLocalDateTimeParts,
  isActiveWaitlistStatus,
  isBookingLeaseExpired,
  isOfferExpired,
  isSlotOccupiedByStatus,
  validateSlotAgainstSchedule,
} from "@halisaha/database";
import {
  assertUserResourceOwnership,
  requireAuthenticated,
  requireCustomerPermission,
  requirePlatformPermission,
  requireTenantPermission,
  type AuthenticatedActor,
} from "@/lib/auth";
import { getNotificationService } from "@/lib/notification";
import { getVenueService, type VenueRepository } from "@/lib/venue";
import { WaitlistError } from "./errors";
import {
  PrismaWaitlistRepository,
  type NotificationRecord,
  type OfferRecord,
  type WaitlistEntryDetailsRecord,
  type WaitlistEntryRecord,
  type WaitlistRepository,
} from "./repository";
import {
  cancelWaitlistEntrySchema,
  customerWaitlistQuerySchema,
  joinWaitlistSchema,
  processWaitlistSchema,
  rejectOfferSchema,
  tenantWaitlistQuerySchema,
} from "./schemas";

export interface SerializedOfferDto {
  id: string;
  waitlistEntryId: string;
  pitchId: string;
  userId: string;
  bookingId: string | null;
  startTime: string;
  endTime: string;
  expiresAt: string;
  status: OfferStatus;
  statusLabel: string;
  canRespond: boolean;
  respondedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

export interface SerializedWaitlistEntryDto {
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
  bookingId: string | null;
  businessDate: string;
  startTime: string;
  endTime: string;
  localStartTime: string;
  localEndTime: string;
  queuePosition: number;
  activePosition: number | null;
  totalActiveInQueue: number;
  maxQueueCapacity: number;
  status: WaitlistStatus;
  statusLabel: string;
  statusReason: string | null;
  canCancel: boolean;
  latestOffer: SerializedOfferDto | null;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedNotificationDto {
  id: string;
  tenantId: string | null;
  userId: string;
  channel: NotificationChannel;
  type: NotificationType;
  title: string;
  content: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  sentAt: string | null;
  createdAt: string;
}

export interface WaitlistProcessSummary {
  expiredBookingsCount: number;
  expiredOffersCount: number;
  issuedOffersCount: number;
  issuedOfferIds: string[];
  closedEntriesCount: number;
}

function formatLocalHhMm(dateUtc: Date, timezone: string): string {
  const parts = getLocalDateTimeParts(dateUtc, timezone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function serializeOffer(offer: OfferRecord, nowUtc: Date): SerializedOfferDto {
  const canRespond = offer.status === OfferStatus.PENDING && !isOfferExpired(offer, nowUtc);
  return {
    id: offer.id,
    waitlistEntryId: offer.waitlistEntryId,
    pitchId: offer.pitchId,
    userId: offer.userId,
    bookingId: offer.bookingId,
    startTime: offer.startTime.toISOString(),
    endTime: offer.endTime.toISOString(),
    expiresAt: offer.expiresAt.toISOString(),
    status: offer.status,
    statusLabel: OFFER_STATUS_LABELS[offer.status],
    canRespond,
    respondedAt: offer.respondedAt ? offer.respondedAt.toISOString() : null,
    rejectionReason: offer.rejectionReason,
    createdAt: offer.createdAt.toISOString(),
  };
}

function serializeNotification(n: NotificationRecord): SerializedNotificationDto {
  return {
    id: n.id,
    tenantId: n.tenantId,
    userId: n.userId,
    channel: n.channel,
    type: n.type,
    title: n.title,
    content: n.content,
    entityType: n.entityType,
    entityId: n.entityId,
    isRead: n.isRead,
    sentAt: n.sentAt ? n.sentAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}

export class WaitlistService {
  private readonly waitlistRepoOverride?: WaitlistRepository | undefined;
  private readonly venueRepoOverride?: VenueRepository | undefined;
  private readonly clockOverride?: (() => Date) | undefined;

  constructor(options?: {
    waitlistRepo?: WaitlistRepository | undefined;
    venueRepo?: VenueRepository | undefined;
    clock?: (() => Date) | undefined;
  }) {
    this.waitlistRepoOverride = options?.waitlistRepo;
    this.venueRepoOverride = options?.venueRepo;
    this.clockOverride = options?.clock;
  }

  private get waitlistRepo(): WaitlistRepository {
    return this.waitlistRepoOverride ?? new PrismaWaitlistRepository();
  }

  private get venueRepo(): VenueRepository {
    return this.venueRepoOverride ?? getVenueService().getRepository();
  }

  public getRepository(): WaitlistRepository {
    return this.waitlistRepo;
  }

  private now(): Date {
    return this.clockOverride ? this.clockOverride() : getVenueService().getNow();
  }

  private async serializeEntries(
    entries: WaitlistEntryDetailsRecord[],
    nowUtc: Date,
    includeUserFullName: boolean
  ): Promise<SerializedWaitlistEntryDto[]> {
    if (entries.length === 0) return [];

    const offers = await this.waitlistRepo.listOffersByEntryIds(entries.map((e) => e.id));
    const latestOfferByEntry = new Map<string, OfferRecord>();
    for (const offer of offers) {
      if (!latestOfferByEntry.has(offer.waitlistEntryId)) {
        latestOfferByEntry.set(offer.waitlistEntryId, offer);
      }
    }

    // Her benzersiz slotun tüm kayıtlarını okuyarak aktif sıra numarasını hesapla
    const slotEntriesMap = new Map<string, WaitlistEntryRecord[]>();
    const uniqueSlots = new Map<
      string,
      { tenantId: string; pitchId: string; startTime: Date; endTime: Date }
    >();
    for (const entry of entries) {
      const key = buildWaitlistSlotKey(
        entry.tenantId,
        entry.pitchId,
        entry.startTime,
        entry.endTime
      );
      if (!uniqueSlots.has(key)) {
        uniqueSlots.set(key, {
          tenantId: entry.tenantId,
          pitchId: entry.pitchId,
          startTime: entry.startTime,
          endTime: entry.endTime,
        });
      }
    }

    await Promise.all(
      Array.from(uniqueSlots.entries()).map(async ([key, slot]) => {
        const slotList = await this.waitlistRepo.listWaitlistEntriesBySlot(
          slot.tenantId,
          slot.pitchId,
          slot.startTime,
          slot.endTime
        );
        slotEntriesMap.set(key, slotList);
      })
    );

    return entries.map((entry) => {
      const tz = entry.tenantTimezone || "Europe/Istanbul";
      const key = buildWaitlistSlotKey(
        entry.tenantId,
        entry.pitchId,
        entry.startTime,
        entry.endTime
      );
      const slotEntries = slotEntriesMap.get(key) ?? [entry];
      const activePosition = computeActiveQueuePosition(entry, slotEntries);
      const totalActiveInQueue = slotEntries.filter((e) => isActiveWaitlistStatus(e.status)).length;
      const latestOffer = latestOfferByEntry.get(entry.id) ?? null;

      return {
        id: entry.id,
        tenantId: entry.tenantId,
        tenantName: entry.tenantName,
        tenantSlug: entry.tenantSlug,
        branchId: entry.branchId,
        branchName: entry.branchName,
        pitchId: entry.pitchId,
        pitchName: entry.pitchName,
        userId: entry.userId,
        ...(includeUserFullName && entry.userFullName ? { userFullName: entry.userFullName } : {}),
        bookingId: entry.bookingId,
        businessDate: entry.businessDate,
        startTime: entry.startTime.toISOString(),
        endTime: entry.endTime.toISOString(),
        localStartTime: formatLocalHhMm(entry.startTime, tz),
        localEndTime: formatLocalHhMm(entry.endTime, tz),
        queuePosition: entry.queuePosition,
        activePosition,
        totalActiveInQueue,
        maxQueueCapacity: MAX_WAITLIST_ENTRIES_PER_SLOT,
        status: entry.status,
        statusLabel: WAITLIST_STATUS_LABELS[entry.status],
        statusReason: entry.statusReason,
        canCancel: entry.status === WaitlistStatus.WAITING,
        latestOffer: latestOffer ? serializeOffer(latestOffer, nowUtc) : null,
        createdAt: entry.createdAt.toISOString(),
        updatedAt: entry.updatedAt.toISOString(),
      };
    });
  }

  // ---------------------------------------------------------------------------
  // 1. İLK REZERVASYON SAHİBİNE ÖDEME / İPTAL / SÜRE AŞIMI BİLDİRİMİ
  // ---------------------------------------------------------------------------

  async notifyFirstBookingStatus(params: {
    tenantId: string;
    userId: string;
    bookingId: string;
    pitchName: string;
    businessDate: string;
    localStartTime: string;
    localEndTime: string;
    kind: "EXPIRED" | "CANCELLED";
    reason: string;
    now: Date;
  }): Promise<void> {
    const isExpired = params.kind === "EXPIRED";
    await this.waitlistRepo.createNotificationIdempotent({
      tenantId: params.tenantId,
      userId: params.userId,
      channel: NotificationChannel.SYSTEM,
      type: isExpired ? NotificationType.BOOKING_EXPIRED : NotificationType.BOOKING_CANCELLED,
      title: isExpired
        ? "Kapora Süresi Doldu — Rezervasyon Sona Erdi"
        : "Rezervasyon İptal Edildi",
      content: isExpired
        ? `${params.pitchName} (${params.businessDate} ${params.localStartTime}-${params.localEndTime}) rezervasyonunuzun kapora ödeme süresi dolduğu için kayıt sonlandırıldı ve slot serbest bırakıldı/bekleme listesine aktarıldı. (${params.reason})`
        : `${params.pitchName} (${params.businessDate} ${params.localStartTime}-${params.localEndTime}) rezervasyonunuz iptal edildi. (${params.reason})`,
      entityType: "Booking",
      entityId: params.bookingId,
      dedupeKey: `booking_${params.kind.toLowerCase()}:${params.bookingId}`,
      now: params.now,
    });

    const bookingDetails = await this.venueRepo.getBookingDetailsById(params.bookingId);
    if (bookingDetails) {
      await getNotificationService().dispatchBookingOrPaymentNotification({
        type: isExpired ? "BOOKING_EXPIRED" : "BOOKING_CANCELLED",
        tenantId: bookingDetails.tenantId,
        tenantName: bookingDetails.tenantName,
        branchName: bookingDetails.branchName,
        pitchName: bookingDetails.pitchName,
        tenantTimezone: bookingDetails.tenantTimezone,
        userId: bookingDetails.userId,
        bookingId: bookingDetails.id,
        businessDate: bookingDetails.businessDate,
        startTime: bookingDetails.startTime,
        endTime: bookingDetails.endTime,
        totalPriceInCents: bookingDetails.totalPriceInCents,
        depositPriceInCents: bookingDetails.depositPriceInCents,
        reason: params.reason,
        now: params.now,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. BEKLEME LİSTESİNE KATILMA VE TALEBİ İPTAL ETME
  // ---------------------------------------------------------------------------

  async joinWaitlist(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedWaitlistEntryDto> {
    const authed = requireCustomerPermission(actor, "customer:waitlist:join");
    const parsed = joinWaitlistSchema.parse(rawInput);
    const effectiveNow = nowOverride ?? this.now();

    const startUtc = new Date(parsed.startTime);
    const endUtc = new Date(parsed.endTime);

    if (Number.isNaN(startUtc.getTime()) || Number.isNaN(endUtc.getTime()) || endUtc <= startUtc) {
      throw new WaitlistError("VALIDATION_ERROR", "Geçerli bir başlangıç ve bitiş saati belirtiniz.", 400);
    }

    if (startUtc.getTime() <= effectiveNow.getTime()) {
      throw new WaitlistError("SLOT_NOT_ELIGIBLE", "Geçmiş bir seans için bekleme listesine girilemez.", 400);
    }

    const resolved = await this.venueRepo.getPitchByIdGlobal(parsed.pitchId);
    if (!resolved || !resolved.tenant.isActive || !resolved.branch.isActive || !resolved.pitch.isActive) {
      throw new WaitlistError("NOT_FOUND", "Seçilen saha veya işletme bulunamadı.", 404);
    }

    const { tenant, pitch } = resolved;

    // Süresi dolmuş rezervasyon ve teklifleri önce temizle ki güncel slot durumu değerlendirilsin
    await this.processWaitlistQueue(effectiveNow, tenant.id);

    const businessDate = calculateBusinessDate(startUtc, tenant.timezone);

    const { entry, sourceBookingId } = await this.waitlistRepo.createWaitlistEntryAtomic({
      tenantId: tenant.id,
      pitchId: pitch.id,
      userId: authed.userId,
      userFullName: authed.fullName,
      businessDate,
      startTime: startUtc,
      endTime: endUtc,
      now: effectiveNow,
    });

    await this.venueRepo.writeAuditLog({
      tenantId: tenant.id,
      actorId: authed.userId,
      action: AuditAction.WAITLIST_JOINED,
      entityType: "WaitlistEntry",
      entityId: entry.id,
      reason: "Revize (kapora bekleyen) slot için bekleme listesi talebi oluşturuldu",
      details: JSON.stringify({
        pitchId: pitch.id,
        sourceBookingId,
        queuePosition: entry.queuePosition,
        businessDate,
      }),
      ipAddress: ipAddress ?? null,
    });

    const localStart = formatLocalHhMm(startUtc, tenant.timezone);
    const localEnd = formatLocalHhMm(endUtc, tenant.timezone);

    const slotEntries = await this.waitlistRepo.listWaitlistEntriesBySlot(
      tenant.id,
      pitch.id,
      startUtc,
      endUtc
    );
    const activePos = computeActiveQueuePosition(entry, slotEntries) ?? entry.queuePosition;

    await this.waitlistRepo.createNotificationIdempotent({
      tenantId: tenant.id,
      userId: authed.userId,
      channel: NotificationChannel.SYSTEM,
      type: NotificationType.WAITLIST_JOINED,
      title: `Bekleme Listesine Eklendiniz (Sıra #${activePos})`,
      content: `${tenant.name} — ${pitch.name} (${businessDate} ${localStart}-${localEnd}) seansı için yedek sıraya alındınız. Mevcut sıranız: #${activePos}. Mevcut rezervasyonun kaporası süresinde ödenmezse size ${tenant.offerTimeLimitMinutes} dakikalık teklif gönderilecektir.`,
      entityType: "WaitlistEntry",
      entityId: entry.id,
      dedupeKey: `waitlist_joined:${entry.id}`,
      now: effectiveNow,
    });

    await getNotificationService().dispatchWaitlistNotification({
      type: "WAITLIST_JOINED",
      tenantId: tenant.id,
      tenantName: tenant.name,
      pitchName: pitch.name,
      tenantTimezone: tenant.timezone,
      userId: authed.userId,
      entityType: "WaitlistEntry",
      entityId: entry.id,
      businessDate,
      startTime: startUtc,
      endTime: endUtc,
      queuePosition: activePos,
      dedupeBaseKey: `waitlist_joined:${entry.id}`,
      now: effectiveNow,
    });

    const details = await this.waitlistRepo.getWaitlistEntryById(entry.id);
    if (!details) {
      throw new WaitlistError("NOT_FOUND", "Oluşturulan bekleme listesi kaydı okunamadı.", 404);
    }

    const [serialized] = await this.serializeEntries([details], effectiveNow, false);
    if (!serialized) {
      throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı serileştirilemedi.", 500);
    }
    return serialized;
  }

  async cancelCustomerWaitlistEntry(
    actor: AuthenticatedActor | null,
    entryId: string,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedWaitlistEntryDto> {
    const authed = requireCustomerPermission(actor, "customer:waitlist:join");
    const parsed = cancelWaitlistEntrySchema.parse(rawInput ?? {});
    const effectiveNow = nowOverride ?? this.now();

    const existing = await this.waitlistRepo.getWaitlistEntryById(entryId);
    if (!existing) {
      throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı bulunamadı.", 404);
    }
    assertUserResourceOwnership(authed, existing);

    const reason = parsed.reason?.trim() || "Müşteri bekleme listesinden ayrıldı";
    await this.waitlistRepo.cancelWaitlistEntryAtomic({
      entryId: existing.id,
      reason,
      now: effectiveNow,
    });

    await this.venueRepo.writeAuditLog({
      tenantId: existing.tenantId,
      actorId: authed.userId,
      action: AuditAction.WAITLIST_CANCELLED,
      entityType: "WaitlistEntry",
      entityId: existing.id,
      reason,
      ipAddress: ipAddress ?? null,
    });

    const refreshed = await this.waitlistRepo.getWaitlistEntryById(existing.id);
    if (!refreshed) {
      throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı bulunamadı.", 404);
    }
    const [serialized] = await this.serializeEntries([refreshed], effectiveNow, false);
    if (!serialized) {
      throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı okunamadı.", 500);
    }
    return serialized;
  }

  // ---------------------------------------------------------------------------
  // 3. TEKLİF KABUL / RET İŞ AKIŞLARI
  // ---------------------------------------------------------------------------

  async acceptOffer(
    actor: AuthenticatedActor | null,
    offerId: string,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<{
    offer: SerializedOfferDto;
    entry: SerializedWaitlistEntryDto;
    bookingId: string;
    depositExpiresAt: string;
  }> {
    const authed = requireCustomerPermission(actor, "customer:waitlist:join");
    const effectiveNow = nowOverride ?? this.now();

    const existing = await this.waitlistRepo.getOfferById(offerId);
    if (!existing) {
      throw new WaitlistError("NOT_FOUND", "Teklif bulunamadı.", 404);
    }
    assertUserResourceOwnership(authed, existing);

    if (isOfferExpired(existing, effectiveNow)) {
      await this.processWaitlistQueue(effectiveNow, existing.tenantId);
      throw new WaitlistError(
        "OFFER_EXPIRED",
        "Teklif süresi dolmuştur; hak sıradaki takıma devredildi.",
        409
      );
    }

    const accepted = await this.waitlistRepo.acceptOfferAtomic({
      offerId: existing.id,
      userId: authed.userId,
      now: effectiveNow,
    });

    await this.venueRepo.writeAuditLog({
      tenantId: existing.tenantId,
      actorId: authed.userId,
      action: AuditAction.WAITLIST_OFFER_ACCEPTED,
      entityType: "Offer",
      entityId: existing.id,
      reason: "Müşteri bekleme listesi teklifini kabul etti; kapora ödemesi bekleniyor",
      details: JSON.stringify({
        waitlistEntryId: accepted.entry.id,
        bookingId: accepted.bookingId,
        depositExpiresAt: accepted.offer.expiresAt.toISOString(),
      }),
      ipAddress: ipAddress ?? null,
    });

    const entryDetails = await this.waitlistRepo.getWaitlistEntryById(accepted.entry.id);
    if (!entryDetails) {
      throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı okunamadı.", 404);
    }
    const [serializedEntry] = await this.serializeEntries([entryDetails], effectiveNow, false);
    if (!serializedEntry) {
      throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı okunamadı.", 500);
    }

    return {
      offer: serializeOffer(accepted.offer, effectiveNow),
      entry: serializedEntry,
      bookingId: accepted.bookingId,
      depositExpiresAt: accepted.offer.expiresAt.toISOString(),
    };
  }

  async rejectOffer(
    actor: AuthenticatedActor | null,
    offerId: string,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<{
    offer: SerializedOfferDto;
    entry: SerializedWaitlistEntryDto;
    queueAdvanceSummary: WaitlistProcessSummary;
  }> {
    const authed = requireCustomerPermission(actor, "customer:waitlist:join");
    const parsed = rejectOfferSchema.parse(rawInput ?? {});
    const effectiveNow = nowOverride ?? this.now();

    const existing = await this.waitlistRepo.getOfferById(offerId);
    if (!existing) {
      throw new WaitlistError("NOT_FOUND", "Teklif bulunamadı.", 404);
    }
    assertUserResourceOwnership(authed, existing);

    if (isOfferExpired(existing, effectiveNow)) {
      await this.processWaitlistQueue(effectiveNow, existing.tenantId);
      throw new WaitlistError(
        "OFFER_EXPIRED",
        "Teklif süresi zaten dolmuştur; hak sıradaki takıma devredildi.",
        409
      );
    }

    const reason = parsed.reason?.trim() || "Müşteri teklifi reddetti";
    const rejected = await this.waitlistRepo.rejectOfferAtomic({
      offerId: existing.id,
      userId: authed.userId,
      reason,
      now: effectiveNow,
    });

    await this.venueRepo.writeAuditLog({
      tenantId: existing.tenantId,
      actorId: authed.userId,
      action: AuditAction.WAITLIST_OFFER_REJECTED,
      entityType: "Offer",
      entityId: existing.id,
      reason: `Müşteri teklifi reddetti: ${reason}`,
      details: JSON.stringify({
        waitlistEntryId: rejected.entry.id,
        bookingId: rejected.offer.bookingId,
      }),
      ipAddress: ipAddress ?? null,
    });

    // Slot serbest kaldı: vakit kaybetmeden sıradaki uygun takıma teklif gönder
    const queueAdvanceSummary = await this.processWaitlistQueue(effectiveNow, existing.tenantId);

    const entryDetails = await this.waitlistRepo.getWaitlistEntryById(rejected.entry.id);
    if (!entryDetails) {
      throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı okunamadı.", 404);
    }
    const [serializedEntry] = await this.serializeEntries([entryDetails], effectiveNow, false);
    if (!serializedEntry) {
      throw new WaitlistError("NOT_FOUND", "Bekleme listesi kaydı okunamadı.", 500);
    }

    return {
      offer: serializeOffer(rejected.offer, effectiveNow),
      entry: serializedEntry,
      queueAdvanceSummary,
    };
  }

  // ---------------------------------------------------------------------------
  // 4. İDEMPOTENT & YENİDEN BAŞLATMAYA DAYANIKLI KUYRUK VE SÜRE AŞIMI İŞLEYİCİSİ
  // ---------------------------------------------------------------------------

  async processWaitlistQueue(
    nowOverride?: Date,
    tenantId?: string
  ): Promise<WaitlistProcessSummary> {
    const effectiveNow = nowOverride ?? this.now();

    // A) Süresi dolan HOLD ve DEPOSIT_PENDING rezervasyonları atomik olarak EXPIRED yap
    const expiredBookings = await this.venueRepo.expireStaleBookings(effectiveNow, tenantId);
    for (const booking of expiredBookings) {
      const details = await this.venueRepo.getBookingDetailsById(booking.id);
      if (details) {
        const tz = details.tenantTimezone || "Europe/Istanbul";
        await this.notifyFirstBookingStatus({
          tenantId: details.tenantId,
          userId: details.userId,
          bookingId: details.id,
          pitchName: details.pitchName,
          businessDate: details.businessDate,
          localStartTime: formatLocalHhMm(details.startTime, tz),
          localEndTime: formatLocalHhMm(details.endTime, tz),
          kind: "EXPIRED",
          reason: "Belirlenen sürede ödeme tamamlanmadı",
          now: effectiveNow,
        });
      }
    }

    // B) Süresi dolan PENDING teklifleri atomik olarak EXPIRED yap (bağlı HOLD kilidini serbest bırak)
    const expiredOffers = await this.waitlistRepo.expirePendingOffersAtomic(effectiveNow, tenantId);
    for (const exp of expiredOffers) {
      await this.venueRepo.writeAuditLog({
        tenantId: exp.tenantId,
        actorId: null,
        action: AuditAction.WAITLIST_OFFER_EXPIRED,
        entityType: "Offer",
        entityId: exp.offerId,
        reason: "Bekleme listesi teklif süresi doldu; slot sıradaki takıma devredilecek",
        details: JSON.stringify({
          waitlistEntryId: exp.waitlistEntryId,
          bookingId: exp.bookingId,
          pitchId: exp.pitchId,
        }),
        ipAddress: null,
      });

      const resolved = await this.venueRepo.getPitchByIdGlobal(exp.pitchId);
      const tz = resolved?.tenant.timezone ?? "Europe/Istanbul";
      const pitchName = resolved?.pitch.name ?? "Saha";
      const localStart = formatLocalHhMm(exp.startTime, tz);
      const localEnd = formatLocalHhMm(exp.endTime, tz);

      await this.waitlistRepo.createNotificationIdempotent({
        tenantId: exp.tenantId,
        userId: exp.userId,
        channel: NotificationChannel.SYSTEM,
        type: NotificationType.WAITLIST_OFFER_EXPIRED,
        title: "Bekleme Listesi Teklif Süresi Doldu",
        content: `${pitchName} (${exp.businessDate} ${localStart}-${localEnd}) için gönderilen teklifin süresi dolduğu için sıra bir sonraki takıma geçmiştir.`,
        entityType: "Offer",
        entityId: exp.offerId,
        dedupeKey: `waitlist_offer_expired:${exp.offerId}`,
        now: effectiveNow,
      });

      await getNotificationService().dispatchWaitlistNotification({
        type: "WAITLIST_OFFER_EXPIRED",
        tenantId: exp.tenantId,
        tenantName: resolved?.tenant.name ?? "İşletme",
        pitchName,
        tenantTimezone: tz,
        userId: exp.userId,
        entityType: "Offer",
        entityId: exp.offerId,
        businessDate: exp.businessDate,
        startTime: exp.startTime,
        endTime: exp.endTime,
        dedupeBaseKey: `waitlist_offer_expired:${exp.offerId}`,
        now: effectiveNow,
      });
    }

    // C) WAITING kaydı bulunan tüm slotları tara (crash-recovery & idempotency garantisi)
    const waitingSlots = await this.waitlistRepo.listSlotsWithWaitingEntries(tenantId);
    const issuedOfferIds: string[] = [];
    let closedEntriesCount = 0;

    for (const slot of waitingSlots) {
      const resolved = await this.venueRepo.getPitchByIdGlobal(slot.pitchId);
      if (!resolved || !resolved.tenant.isActive || !resolved.branch.isActive || !resolved.pitch.isActive) {
        const closed = await this.waitlistRepo.closeWaitingEntriesForSlotAtomic({
          tenantId: slot.tenantId,
          pitchId: slot.pitchId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          reason: "Saha veya işletme artık aktif olmadığı için bekleme talebi kapatıldı.",
          now: effectiveNow,
        });
        closedEntriesCount += closed.length;
        continue;
      }

      const { tenant, branch, pitch } = resolved;
      const tz = tenant.timezone || "Europe/Istanbul";
      const localStart = formatLocalHhMm(slot.startTime, tz);
      const localEnd = formatLocalHhMm(slot.endTime, tz);

      if (slot.startTime.getTime() <= effectiveNow.getTime()) {
        const closed = await this.waitlistRepo.closeWaitingEntriesForSlotAtomic({
          tenantId: slot.tenantId,
          pitchId: slot.pitchId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          reason: "Maç başlangıç saati geçtiği için bekleme talebi kapatıldı.",
          now: effectiveNow,
        });
        closedEntriesCount += closed.length;
        for (const c of closed) {
          await this.waitlistRepo.createNotificationIdempotent({
            tenantId: tenant.id,
            userId: c.userId,
            channel: NotificationChannel.SYSTEM,
            type: NotificationType.WAITLIST_CLOSED,
            title: "Bekleme Talebi Kapandı",
            content: `${pitch.name} (${slot.businessDate} ${localStart}-${localEnd}) seansının başlangıç saati geçtiği için bekleme talebiniz kapatıldı.`,
            entityType: "WaitlistEntry",
            entityId: c.id,
            dedupeKey: `waitlist_closed:${c.id}`,
            now: effectiveNow,
          });
        }
        continue;
      }

      const marginMs = 2 * 60 * 60 * 1000;
      const queryStart = new Date(slot.startTime.getTime() - marginMs);
      const queryEnd = new Date(slot.endTime.getTime() + marginMs);

      const [openingHours, priceRules, blackouts, bookings] = await Promise.all([
        this.venueRepo.listOpeningHoursByTenant(tenant.id),
        this.venueRepo.listPriceRulesByTenant(tenant.id),
        this.venueRepo.listBlackoutsInWindow(tenant.id, queryStart, queryEnd, pitch.id),
        this.venueRepo.listBookingsInWindow(tenant.id, queryStart, queryEnd, pitch.id),
      ]);

      const overlappingActiveBookings = bookings.filter(
        (b) =>
          b.pitchId === pitch.id &&
          isSlotOccupiedByStatus(b.status) &&
          !isBookingLeaseExpired(b, effectiveNow) &&
          doSlotsOverlap(
            { startTime: slot.startTime, endTime: slot.endTime },
            { startTime: b.startTime, endTime: b.endTime }
          )
      );

      // Asıl (veya kazanan) rezervasyon CONFIRMED olduysa bekleyen tüm talepleri kapat
      const hasConfirmed = overlappingActiveBookings.some(
        (b) => b.status === BookingStatus.CONFIRMED
      );
      if (hasConfirmed) {
        const closed = await this.waitlistRepo.closeWaitingEntriesForSlotAtomic({
          tenantId: slot.tenantId,
          pitchId: slot.pitchId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          reason: "Rezervasyon kapora ödemesi tamamlanarak kesinleştiği için bekleme talebi kapatıldı.",
          now: effectiveNow,
        });
        closedEntriesCount += closed.length;
        for (const c of closed) {
          await this.waitlistRepo.createNotificationIdempotent({
            tenantId: tenant.id,
            userId: c.userId,
            channel: NotificationChannel.SYSTEM,
            type: NotificationType.WAITLIST_CLOSED,
            title: "Slot Kesinleşti — Bekleme Talebiniz Kapandı",
            content: `${tenant.name} — ${pitch.name} (${slot.businessDate} ${localStart}-${localEnd}) seansının kapora ödemesi tamamlanarak kesinleştiği için bekleme talebiniz kapatıldı.`,
            entityType: "WaitlistEntry",
            entityId: c.id,
            dedupeKey: `waitlist_closed:${c.id}`,
            now: effectiveNow,
          });
        }
        continue;
      }

      // Aktif HOLD veya DEPOSIT_PENDING varsa henüz sıradakine teklif zamanı gelmedi (no-op)
      if (overlappingActiveBookings.length > 0) {
        continue;
      }

      // Blackout kontrolü
      const hasBlackout = blackouts.some(
        (bl) =>
          (bl.pitchId === null || bl.pitchId === pitch.id) &&
          doSlotsOverlap(
            { startTime: slot.startTime, endTime: slot.endTime },
            { startTime: bl.startDateTime, endTime: bl.endDateTime }
          )
      );
      if (hasBlackout) {
        const closed = await this.waitlistRepo.closeWaitingEntriesForSlotAtomic({
          tenantId: slot.tenantId,
          pitchId: slot.pitchId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          reason: "Slot işletme tarafından kapatıldığı için bekleme talebi iptal edildi.",
          now: effectiveNow,
        });
        closedEntriesCount += closed.length;
        continue;
      }

      // Sunucu tarafı fiyat & takvim doğrulaması
      const scheduleCheck = validateSlotAgainstSchedule({
        pitchId: pitch.id,
        pitchIsActive: pitch.isActive,
        branchIsActive: branch.isActive,
        tenantIsActive: tenant.isActive,
        startTimeUtc: slot.startTime,
        endTimeUtc: slot.endTime,
        timezone: tz,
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
        continue;
      }

      // Atomik teklif + slot kilidi (HOLD) oluştur
      const issued = await this.waitlistRepo.issueNextOfferForSlotAtomic({
        tenantId: tenant.id,
        pitchId: pitch.id,
        businessDate: scheduleCheck.businessDate,
        startTime: slot.startTime,
        endTime: slot.endTime,
        offerTimeLimitMinutes: tenant.offerTimeLimitMinutes || 10,
        totalPriceInCents: scheduleCheck.totalPriceInCents,
        depositPriceInCents: scheduleCheck.depositPriceInCents,
        bufferDurationMinutes: scheduleCheck.bufferDurationMinutes,
        now: effectiveNow,
      });

      if (issued.outcome === "OFFER_ISSUED") {
        issuedOfferIds.push(issued.offer.id);

        await this.venueRepo.writeAuditLog({
          tenantId: tenant.id,
          actorId: null,
          action: AuditAction.WAITLIST_OFFER_CREATED,
          entityType: "Offer",
          entityId: issued.offer.id,
          reason: `Sıradaki takıma (Sıra #${issued.entry.queuePosition}) ${tenant.offerTimeLimitMinutes} dakikalık atomik teklif gönderildi`,
          details: JSON.stringify({
            waitlistEntryId: issued.entry.id,
            userId: issued.entry.userId,
            holdBookingId: issued.holdBookingId,
            expiresAt: issued.offer.expiresAt.toISOString(),
          }),
          ipAddress: null,
        });

        const expiresLocal = formatLocalHhMm(issued.offer.expiresAt, tz);
        await this.waitlistRepo.createNotificationIdempotent({
          tenantId: tenant.id,
          userId: issued.entry.userId,
          channel: NotificationChannel.SYSTEM,
          type: NotificationType.WAITLIST_OFFER,
          title: "Sıra Size Geldi! Süreli Rezervasyon Teklifiniz Hazır",
          content: `${tenant.name} — ${pitch.name} (${slot.businessDate} ${localStart}-${localEnd}) slotu boşa çıktı ve size özel kilitlendi! Saat ${expiresLocal} (${tenant.offerTimeLimitMinutes} dk) sonuna kadar teklifi kabul edip kapora ödemesini tamamlayabilirsiniz.`,
          entityType: "Offer",
          entityId: issued.offer.id,
          dedupeKey: `waitlist_offer:${issued.offer.id}`,
          now: effectiveNow,
        });

        await getNotificationService().dispatchWaitlistNotification({
          type: "WAITLIST_OFFER",
          tenantId: tenant.id,
          tenantName: tenant.name,
          pitchName: pitch.name,
          tenantTimezone: tz,
          userId: issued.entry.userId,
          entityType: "Offer",
          entityId: issued.offer.id,
          businessDate: slot.businessDate,
          startTime: slot.startTime,
          endTime: slot.endTime,
          depositPriceInCents: scheduleCheck.depositPriceInCents,
          expiresAt: issued.offer.expiresAt,
          dedupeBaseKey: `waitlist_offer:${issued.offer.id}`,
          now: effectiveNow,
        });
      }
    }

    return {
      expiredBookingsCount: expiredBookings.length,
      expiredOffersCount: expiredOffers.length,
      issuedOffersCount: issuedOfferIds.length,
      issuedOfferIds,
      closedEntriesCount,
    };
  }

  async processWaitlistQueueAuthorized(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    options?: { isInternalCron?: boolean | undefined; nowOverride?: Date | undefined }
  ): Promise<WaitlistProcessSummary> {
    const parsed = processWaitlistSchema.parse(rawInput ?? {});
    if (!options?.isInternalCron) {
      if (parsed.tenantId) {
        requireTenantPermission(actor, parsed.tenantId, "tenant:calendar:view");
      } else {
        requirePlatformPermission(actor, "platform:tenants:manage");
      }
    }

    return this.processWaitlistQueue(options?.nowOverride, parsed.tenantId);
  }

  // ---------------------------------------------------------------------------
  // 5. YAŞAM DÖNGÜSÜ KANCA METOTLARI (BOOKING & PAYMENT ENTEGRASYONU)
  // ---------------------------------------------------------------------------

  async handleBookingConfirmed(params: {
    tenantId: string;
    pitchId: string;
    pitchName: string;
    tenantName: string;
    tenantTimezone: string;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    now: Date;
  }): Promise<number> {
    const closed = await this.waitlistRepo.closeWaitingEntriesForSlotAtomic({
      tenantId: params.tenantId,
      pitchId: params.pitchId,
      startTime: params.startTime,
      endTime: params.endTime,
      reason: "Rezervasyon kapora ödemesi tamamlanarak kesinleştiği için bekleme talebi kapatıldı.",
      now: params.now,
    });

    const tz = params.tenantTimezone || "Europe/Istanbul";
    const localStart = formatLocalHhMm(params.startTime, tz);
    const localEnd = formatLocalHhMm(params.endTime, tz);

    for (const c of closed) {
      await this.waitlistRepo.createNotificationIdempotent({
        tenantId: params.tenantId,
        userId: c.userId,
        channel: NotificationChannel.SYSTEM,
        type: NotificationType.WAITLIST_CLOSED,
        title: "Slot Kesinleşti — Bekleme Talebiniz Kapandı",
        content: `${params.tenantName} — ${params.pitchName} (${params.businessDate} ${localStart}-${localEnd}) seansının kapora ödemesi tamamlandığı için bekleme talebiniz kapatıldı.`,
        entityType: "WaitlistEntry",
        entityId: c.id,
        dedupeKey: `waitlist_closed:${c.id}`,
        now: params.now,
      });

      await getNotificationService().dispatchWaitlistNotification({
        type: "WAITLIST_CLOSED",
        tenantId: params.tenantId,
        tenantName: params.tenantName,
        pitchName: params.pitchName,
        tenantTimezone: tz,
        userId: c.userId,
        entityType: "WaitlistEntry",
        entityId: c.id,
        businessDate: params.businessDate,
        startTime: params.startTime,
        endTime: params.endTime,
        reason: "Rezervasyon kapora ödemesi tamamlanarak kesinleşti",
        dedupeBaseKey: `waitlist_closed:${c.id}`,
        now: params.now,
      });
    }

    return closed.length;
  }

  async handleBookingReleasedOrCancelled(params: {
    bookingId: string;
    tenantId: string;
    userId: string;
    pitchName: string;
    tenantTimezone: string;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    kind: "EXPIRED" | "CANCELLED";
    reason: string;
    now: Date;
  }): Promise<WaitlistProcessSummary> {
    const tz = params.tenantTimezone || "Europe/Istanbul";
    await this.waitlistRepo.cancelPendingOfferForBookingAtomic({
      bookingId: params.bookingId,
      reason: params.reason,
      now: params.now,
    });

    await this.notifyFirstBookingStatus({
      tenantId: params.tenantId,
      userId: params.userId,
      bookingId: params.bookingId,
      pitchName: params.pitchName,
      businessDate: params.businessDate,
      localStartTime: formatLocalHhMm(params.startTime, tz),
      localEndTime: formatLocalHhMm(params.endTime, tz),
      kind: params.kind,
      reason: params.reason,
      now: params.now,
    });

    return this.processWaitlistQueue(params.now, params.tenantId);
  }

  // ---------------------------------------------------------------------------
  // 6. MÜŞTERİ, ADMİN VE BİLDİRİM LİSTELEME UÇLARI
  // ---------------------------------------------------------------------------

  async listCustomerWaitlist(
    actor: AuthenticatedActor | null,
    rawQuery: unknown,
    nowOverride?: Date
  ): Promise<{
    entries: SerializedWaitlistEntryDto[];
    notifications: SerializedNotificationDto[];
  }> {
    const authed = requireCustomerPermission(actor, "customer:waitlist:join");
    const query = customerWaitlistQuerySchema.parse(rawQuery ?? {});
    const effectiveNow = nowOverride ?? this.now();

    await this.processWaitlistQueue(effectiveNow);
    const allEntries = await this.waitlistRepo.listWaitlistEntriesByUser(authed.userId);
    const filtered = allEntries.filter((e) => {
      const isActive = isActiveWaitlistStatus(e.status) && e.endTime.getTime() > effectiveNow.getTime();
      if (query.scope === "active") return isActive;
      if (query.scope === "history") return !isActive;
      return true;
    });

    const [serializedEntries, notifications] = await Promise.all([
      this.serializeEntries(filtered, effectiveNow, false),
      this.waitlistRepo.listNotificationsByUser(authed.userId, 30),
    ]);

    return {
      entries: serializedEntries,
      notifications: notifications.map(serializeNotification),
    };
  }

  async listTenantWaitlist(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawQuery: unknown,
    nowOverride?: Date
  ): Promise<SerializedWaitlistEntryDto[]> {
    requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    const query = tenantWaitlistQuerySchema.parse(rawQuery ?? {});
    const effectiveNow = nowOverride ?? this.now();

    await this.processWaitlistQueue(effectiveNow, tenantId);
    const rows = await this.waitlistRepo.listWaitlistEntriesByTenant(tenantId, {
      ...(query.date ? { businessDate: query.date } : {}),
      ...(query.pitchId ? { pitchId: query.pitchId } : {}),
      ...(query.status ? { status: query.status } : {}),
    });

    return this.serializeEntries(rows, effectiveNow, true);
  }

  async listUserNotifications(
    actor: AuthenticatedActor | null,
    limit = 30
  ): Promise<SerializedNotificationDto[]> {
    const authed = requireAuthenticated(actor);
    const rows = await this.waitlistRepo.listNotificationsByUser(authed.userId, limit);
    return rows.map(serializeNotification);
  }

  async markUserNotificationRead(
    actor: AuthenticatedActor | null,
    notificationId: string
  ): Promise<SerializedNotificationDto> {
    const authed = requireAuthenticated(actor);
    const updated = await this.waitlistRepo.markNotificationRead(notificationId, authed.userId);
    if (!updated) {
      throw new WaitlistError("NOT_FOUND", "Bildirim bulunamadı.", 404);
    }
    return serializeNotification(updated);
  }

  async getActiveWaitlistCountsForWindow(
    tenantId: string,
    windowStart: Date,
    windowEnd: Date,
    pitchId?: string
  ): Promise<Map<string, number>> {
    return this.waitlistRepo.getActiveWaitlistCountsInWindow(
      tenantId,
      windowStart,
      windowEnd,
      pitchId
    );
  }
}
