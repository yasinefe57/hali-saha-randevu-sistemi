import {
  AuditAction,
  BookingStatus,
  PLATFORM_CLOSE_OP_MINUTE,
  PLATFORM_OPEN_OP_MINUTE,
  doSlotsOverlap,
  generatePitchOperationalDaySlots,
  isSlotOccupiedByStatus,
  operationalMinuteToUtcDate,
  shiftYmdByDays,
  validateOpeningHoursRule,
  validatePriceRuleConfig,
  validateSlotAgainstSchedule,
  type GeneratedCalendarSlot,
} from "@halisaha/database";
import {
  requireCustomerPermission,
  requireTenantPermission,
  type AuthenticatedActor,
} from "@/lib/auth";
import { getOrSetCache } from "@/lib/cache/redis-cache";
import { VenueError } from "./errors";
import {
  PrismaVenueRepository,
  type BlackoutRecord,
  type BookingRecord,
  type BranchRecord,
  type OpeningHoursRecord,
  type PitchRecord,
  type PriceRuleRecord,
  type TenantProfileRecord,
  type VenueRepository,
} from "./repository";
import {
  calendarQuerySchema,
  createBlackoutSchema,
  createBookingRequestSchema,
  createBranchSchema,
  createPitchSchema,
  replacePriceRulesSchema,
  updateBranchSchema,
  updatePitchSchema,
  updateTenantProfileSchema,
  upsertOpeningHoursSchema,
} from "./schemas";

export interface PitchCalendarDayView {
  businessDate: string;
  dayOfWeek: number;
  isDayClosed: boolean;
  openTime: string;
  closeTime: string;
  slotDurationMinutes: number;
  startIntervalMinutes: number;
  bufferDurationMinutes: number;
  slots: GeneratedCalendarSlot[];
}

export interface PitchCalendarSchedule {
  pitch: PitchRecord;
  branchName: string;
  days: PitchCalendarDayView[];
}

export class VenueService {
  private readonly repo: VenueRepository;
  private readonly clock: () => Date;

  constructor(repo?: VenueRepository, clock: () => Date = () => new Date()) {
    this.repo = repo ?? new PrismaVenueRepository();
    this.clock = clock;
  }

  public getRepository(): VenueRepository {
    return this.repo;
  }

  public getNow(): Date {
    return this.clock();
  }

  // ---------------------------------------------------------------------------
  // 1. İŞLETME PROFİLİ YÖNETİMİ
  // ---------------------------------------------------------------------------

  async getTenantProfile(
    actor: AuthenticatedActor | null,
    tenantId: string
  ): Promise<TenantProfileRecord> {
    requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    const tenant = await this.repo.getTenantById(tenantId);
    if (!tenant) {
      throw new VenueError("NOT_FOUND", "İşletme bulunamadı.", 404);
    }
    return tenant;
  }

  async updateTenantProfile(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawInput: unknown,
    ipAddress?: string
  ): Promise<TenantProfileRecord> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const parsed = updateTenantProfileSchema.parse(rawInput);

    const current = await this.repo.getTenantById(tenantId);
    if (!current) {
      throw new VenueError("NOT_FOUND", "İşletme bulunamadı.", 404);
    }

    const effectiveDepositType = parsed.depositType ?? current.depositType;
    const effectiveDepositValue = parsed.depositValue ?? current.depositValue;
    if (effectiveDepositType === "PERCENTAGE" && (effectiveDepositValue < 1 || effectiveDepositValue > 100)) {
      throw new VenueError(
        "VALIDATION_ERROR",
        "Yüzdelik kapora oranı 1 ile 100 arasında olmalıdır.",
        400
      );
    }

    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v !== undefined) {
        patch[k] = v;
      }
    }

    const updated = await this.repo.updateTenantProfile(tenantId, patch);
    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.UPDATE,
      entityType: "Tenant",
      entityId: tenantId,
      reason: "İşletme profili ve varsayılan seans ayarları güncellendi",
      details: JSON.stringify({ updatedFields: Object.keys(patch) }),
      ipAddress: ipAddress ?? null,
    });

    return updated;
  }

  // ---------------------------------------------------------------------------
  // 2. ŞUBE YÖNETİMİ
  // ---------------------------------------------------------------------------

  async listBranches(
    actor: AuthenticatedActor | null,
    tenantId: string
  ): Promise<BranchRecord[]> {
    requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    return this.repo.listBranchesByTenant(tenantId);
  }

  async createBranch(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawInput: unknown,
    ipAddress?: string
  ): Promise<BranchRecord> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const parsed = createBranchSchema.parse(rawInput);

    const branch = await this.repo.createBranch(tenantId, parsed);
    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.CREATE,
      entityType: "Branch",
      entityId: branch.id,
      reason: "Yeni şube oluşturuldu",
      details: JSON.stringify({ name: branch.name, city: branch.city, district: branch.district }),
      ipAddress: ipAddress ?? null,
    });

    return branch;
  }

  async updateBranch(
    actor: AuthenticatedActor | null,
    tenantId: string,
    branchId: string,
    rawInput: unknown,
    ipAddress?: string
  ): Promise<BranchRecord> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const parsed = updateBranchSchema.parse(rawInput);

    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v !== undefined) patch[k] = v;
    }

    const updated = await this.repo.updateBranch(tenantId, branchId, patch);
    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.UPDATE,
      entityType: "Branch",
      entityId: branchId,
      reason: "Şube bilgileri güncellendi",
      details: JSON.stringify({ updatedFields: Object.keys(patch) }),
      ipAddress: ipAddress ?? null,
    });

    return updated;
  }

  // ---------------------------------------------------------------------------
  // 3. SAHA (PITCH) YÖNETİMİ
  // ---------------------------------------------------------------------------

  async listPitches(
    actor: AuthenticatedActor | null,
    tenantId: string
  ): Promise<PitchRecord[]> {
    requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    return this.repo.listPitchesByTenant(tenantId);
  }

  async createPitch(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawInput: unknown,
    ipAddress?: string
  ): Promise<PitchRecord> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const parsed = createPitchSchema.parse(rawInput);

    const pitch = await this.repo.createPitch(tenantId, {
      branchId: parsed.branchId,
      name: parsed.name,
      description: parsed.description ?? null,
      dimensions: parsed.dimensions ?? null,
      pitchType: parsed.pitchType,
      capacity: parsed.capacity,
      hasLighting: parsed.hasLighting,
      features: parsed.features,
      photoUrls: parsed.photoUrls,
      isActive: parsed.isActive,
    });

    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.CREATE,
      entityType: "Pitch",
      entityId: pitch.id,
      reason: "Yeni saha tanımlandı",
      details: JSON.stringify({
        name: pitch.name,
        branchId: pitch.branchId,
        capacity: pitch.capacity,
        pitchType: pitch.pitchType,
      }),
      ipAddress: ipAddress ?? null,
    });

    return pitch;
  }

  async updatePitch(
    actor: AuthenticatedActor | null,
    tenantId: string,
    pitchId: string,
    rawInput: unknown,
    ipAddress?: string
  ): Promise<PitchRecord> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const parsed = updatePitchSchema.parse(rawInput);

    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v !== undefined) patch[k] = v;
    }

    const updated = await this.repo.updatePitch(tenantId, pitchId, patch);
    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.UPDATE,
      entityType: "Pitch",
      entityId: pitchId,
      reason: "Saha özellikleri güncellendi",
      details: JSON.stringify({ updatedFields: Object.keys(patch) }),
      ipAddress: ipAddress ?? null,
    });

    return updated;
  }

  // ---------------------------------------------------------------------------
  // 4. HAFTALIK ÇALIŞMA SAATLERİ VE SEANS/TAMPON AYARLARI (12:00 - 05:00 ZORUNLU)
  // ---------------------------------------------------------------------------

  async getOpeningHours(
    actor: AuthenticatedActor | null,
    tenantId: string
  ): Promise<OpeningHoursRecord[]> {
    requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    return this.repo.listOpeningHoursByTenant(tenantId);
  }

  async upsertOpeningHours(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawInput: unknown,
    ipAddress?: string
  ): Promise<OpeningHoursRecord[]> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const parsed = upsertOpeningHoursSchema.parse(rawInput);

    const seenDays = new Set<number>();
    for (const rule of parsed.rules) {
      if (seenDays.has(rule.dayOfWeek)) {
        throw new VenueError(
          "VALIDATION_ERROR",
          `Aynı gün (${rule.dayOfWeek}) için birden fazla çalışma kuralı gönderilemez.`,
          400
        );
      }
      seenDays.add(rule.dayOfWeek);

      const check = validateOpeningHoursRule(rule);
      if (!check.isValid) {
        throw new VenueError(
          "OUTSIDE_OPERATING_HOURS",
          check.reason ?? "Geçersiz çalışma saati kuralı.",
          400
        );
      }
    }

    const updated = await this.repo.replaceOpeningHoursScope(
      tenantId,
      parsed.pitchId ?? null,
      parsed.rules
    );

    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.UPDATE,
      entityType: "OpeningHours",
      entityId: parsed.pitchId ?? tenantId,
      reason: "Haftalık çalışma saatleri ve seans ayarları güncellendi",
      details: JSON.stringify({ pitchId: parsed.pitchId, daysUpdated: Array.from(seenDays) }),
      ipAddress: ipAddress ?? null,
    });

    return updated;
  }

  // ---------------------------------------------------------------------------
  // 5. GÜN / SAAT / SAHA BAZLI FİYATLANDIRMA
  // ---------------------------------------------------------------------------

  async getPriceRules(
    actor: AuthenticatedActor | null,
    tenantId: string
  ): Promise<PriceRuleRecord[]> {
    requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    return this.repo.listPriceRulesByTenant(tenantId);
  }

  async replacePriceRules(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawInput: unknown,
    ipAddress?: string
  ): Promise<PriceRuleRecord[]> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const parsed = replacePriceRulesSchema.parse(rawInput);

    const pitchScope = parsed.pitchId ?? null;

    // Her kuralın 12:00-05:00 penceresine ve pozitif kuruş kuralına uyduğunu doğrula
    const validatedSegments: Array<{
      dayOfWeek: number | null;
      startOp: number;
      endOp: number;
    }> = [];

    for (const rule of parsed.rules) {
      const check = validatePriceRuleConfig({
        pitchId: pitchScope,
        dayOfWeek: rule.dayOfWeek,
        startHour: rule.startHour,
        endHour: rule.endHour,
        priceInCents: rule.priceInCents,
        isNightTariff: rule.isNightTariff,
      });

      if (!check.isValid) {
        throw new VenueError(
          "VALIDATION_ERROR",
          check.reason ?? "Geçersiz fiyatlandırma kuralı.",
          400
        );
      }

      const startOp = rule.startHour >= 12 ? rule.startHour * 60 : (rule.startHour + 24) * 60;
      const endOp = rule.endHour > 12 ? rule.endHour * 60 : (rule.endHour + 24) * 60;

      // Aynı dayOfWeek kapsamında çakışan iki fiyat aralığı olmasını engelle
      const conflictingSameDay = validatedSegments.find(
        (seg) =>
          seg.dayOfWeek === rule.dayOfWeek && startOp < seg.endOp && endOp > seg.startOp
      );
      if (conflictingSameDay) {
        throw new VenueError(
          "CONFLICT",
          "Aynı gün ve saha kapsamında birbiriyle çakışan iki fiyat saat aralığı tanımlanamaz.",
          409
        );
      }

      validatedSegments.push({ dayOfWeek: rule.dayOfWeek, startOp, endOp });
    }

    const updated = await this.repo.replacePriceRulesScope(tenantId, pitchScope, parsed.rules);

    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.UPDATE,
      entityType: "PriceRule",
      entityId: pitchScope ?? tenantId,
      reason: "Gün/saat/saha fiyat kuralları güncellendi",
      details: JSON.stringify({ pitchId: pitchScope, ruleCount: parsed.rules.length }),
      ipAddress: ipAddress ?? null,
    });

    return updated;
  }

  // ---------------------------------------------------------------------------
  // 6. MANUEL SAHA BLOKLAMA (BAKIM / ÖZEL ETKİNLİK)
  // ---------------------------------------------------------------------------

  async listBlackouts(
    actor: AuthenticatedActor | null,
    tenantId: string,
    fromDateUtc?: Date,
    toDateUtc?: Date
  ): Promise<BlackoutRecord[]> {
    requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    const start = fromDateUtc ?? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const end = toDateUtc ?? new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    return this.repo.listBlackoutsInWindow(tenantId, start, end);
  }

  async createBlackout(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawInput: unknown,
    ipAddress?: string
  ): Promise<BlackoutRecord> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:calendar:block");
    const parsed = createBlackoutSchema.parse(rawInput);

    const startUtc = new Date(parsed.startDateTime);
    const endUtc = new Date(parsed.endDateTime);
    const pitchScope = parsed.pitchId ?? null;

    // Aktif rezervasyon çakışma kontrolü: mevcut aktif rezervasyonları sessizce ezme
    const existingBookings = await this.repo.listBookingsInWindow(
      tenantId,
      startUtc,
      endUtc,
      pitchScope ?? undefined
    );
    const hasActiveConflict = existingBookings.some(
      (b) =>
        isSlotOccupiedByStatus(b.status) &&
        doSlotsOverlap(
          { startTime: startUtc, endTime: endUtc },
          { startTime: b.startTime, endTime: b.endTime }
        )
    );

    if (hasActiveConflict) {
      throw new VenueError(
        "BOOKING_CONFLICT",
        "Bloklanmak istenen zaman aralığında aktif rezervasyon bulunmaktadır. Önce ilgili rezervasyonu yönetiniz.",
        409
      );
    }

    const blackout = await this.repo.createBlackout(tenantId, {
      pitchId: pitchScope,
      startDateTime: startUtc,
      endDateTime: endUtc,
      reason: parsed.reason,
    });

    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.MANUAL_OVERRIDE,
      entityType: "Blackout",
      entityId: blackout.id,
      reason: parsed.reason,
      details: JSON.stringify({
        pitchId: pitchScope,
        startDateTime: startUtc.toISOString(),
        endDateTime: endUtc.toISOString(),
      }),
      ipAddress: ipAddress ?? null,
    });

    return blackout;
  }

  async deleteBlackout(
    actor: AuthenticatedActor | null,
    tenantId: string,
    blackoutId: string,
    ipAddress?: string
  ): Promise<void> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:calendar:block");
    const deleted = await this.repo.deleteBlackout(tenantId, blackoutId);

    await this.repo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.DELETE,
      entityType: "Blackout",
      entityId: blackoutId,
      reason: `Saha blokajı kaldırıldı (${deleted.reason})`,
      ipAddress: ipAddress ?? null,
    });
  }

  // ---------------------------------------------------------------------------
  // 7. ADMİN GÜNLÜK / HAFTALIK TAKVİM GÖRÜNÜMÜ
  // ---------------------------------------------------------------------------

  async getAdminCalendar(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawQuery: unknown
  ): Promise<{
    tenant: TenantProfileRecord;
    view: "day" | "week";
    startDate: string;
    endDate: string;
    pitches: PitchCalendarSchedule[];
    blackouts: BlackoutRecord[];
  }> {
    requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    const query = calendarQuerySchema.parse(rawQuery);

    const tenant = await this.repo.getTenantById(tenantId);
    if (!tenant) {
      throw new VenueError("NOT_FOUND", "İşletme bulunamadı.", 404);
    }

    const dayCount = query.view === "week" ? 7 : 1;
    const dates: string[] = [];
    for (let i = 0; i < dayCount; i++) {
      dates.push(shiftYmdByDays(query.date, i));
    }

    const firstDate = dates[0]!;
    const lastDate = dates[dates.length - 1]!;
    const windowStartUtc = operationalMinuteToUtcDate(
      firstDate,
      PLATFORM_OPEN_OP_MINUTE,
      tenant.timezone
    );
    const windowEndUtc = operationalMinuteToUtcDate(
      lastDate,
      PLATFORM_CLOSE_OP_MINUTE,
      tenant.timezone
    );

    const now = this.clock();
    await this.repo.expireStaleBookings(now, tenantId);

    const [branches, allPitches, openingHours, priceRules, blackouts, bookings] =
      await Promise.all([
        this.repo.listBranchesByTenant(tenantId),
        this.repo.listPitchesByTenant(tenantId),
        this.repo.listOpeningHoursByTenant(tenantId),
        this.repo.listPriceRulesByTenant(tenantId),
        this.repo.listBlackoutsInWindow(tenantId, windowStartUtc, windowEndUtc, query.pitchId),
        this.repo.listBookingsInWindow(tenantId, windowStartUtc, windowEndUtc, query.pitchId),
      ]);

    const branchMap = new Map(branches.map((b) => [b.id, b.name]));
    const targetPitches = query.pitchId
      ? allPitches.filter((p) => p.id === query.pitchId)
      : allPitches;

    const pitchSchedules: PitchCalendarSchedule[] = targetPitches.map((pitch) => {
      const days: PitchCalendarDayView[] = dates.map((businessDate) =>
        generatePitchOperationalDaySlots({
          pitchId: pitch.id,
          businessDate,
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
          includeAdminDetails: true,
          nowUtc: now,
        })
      );

      return {
        pitch,
        branchName: branchMap.get(pitch.branchId) ?? "Ana Şube",
        days,
      };
    });

    return {
      tenant,
      view: query.view,
      startDate: firstDate,
      endDate: lastDate,
      pitches: pitchSchedules,
      blackouts,
    };
  }

  // ---------------------------------------------------------------------------
  // 8. MÜŞTERİ / HERKESE AÇIK SAHA VİTRİNİ VE TAKVİM MÜSAİTLİĞİ
  // ---------------------------------------------------------------------------

  async listPublicVenues(): Promise<
    Array<{
      tenant: Pick<
        TenantProfileRecord,
        | "id"
        | "name"
        | "slug"
        | "description"
        | "city"
        | "district"
        | "address"
        | "contactPhone"
        | "contactEmail"
        | "logoUrl"
        | "depositType"
        | "depositValue"
        | "holdTimeLimitMinutes"
        | "depositTimeLimitMinutes"
        | "offerTimeLimitMinutes"
        | "timezone"
      >;
      branches: BranchRecord[];
      pitches: PitchRecord[];
    }>
  > {
    const { data } = await getOrSetCache("venues:public:list", 15, async () => {
      const tenants = await this.repo.listActivePublicTenants();
      const results = await Promise.all(
        tenants.map(async (tenant) => {
          const [branches, pitches] = await Promise.all([
            this.repo.listBranchesByTenant(tenant.id),
            this.repo.listPitchesByTenant(tenant.id),
          ]);
          const activeBranches = branches.filter((b) => b.isActive);
          const activeBranchIds = new Set(activeBranches.map((b) => b.id));
          const activePitches = pitches.filter(
            (p) => p.isActive && activeBranchIds.has(p.branchId)
          );

          return {
            tenant: {
              id: tenant.id,
              name: tenant.name,
              slug: tenant.slug,
              description: tenant.description,
              city: tenant.city,
              district: tenant.district,
              address: tenant.address,
              contactPhone: tenant.contactPhone,
              contactEmail: tenant.contactEmail,
              logoUrl: tenant.logoUrl,
              depositType: tenant.depositType,
              depositValue: tenant.depositValue,
              holdTimeLimitMinutes: tenant.holdTimeLimitMinutes,
              depositTimeLimitMinutes: tenant.depositTimeLimitMinutes,
              offerTimeLimitMinutes: tenant.offerTimeLimitMinutes,
              timezone: tenant.timezone,
            },
            branches: activeBranches,
            pitches: activePitches,
          };
        })
      );

      return results;
    });

    return data;
  }

  async getPublicVenueSchedule(
    slug: string,
    rawQuery: unknown
  ): Promise<{
    tenant: Pick<
      TenantProfileRecord,
      | "id"
      | "name"
      | "slug"
      | "description"
      | "city"
      | "district"
      | "address"
      | "contactPhone"
      | "contactEmail"
      | "logoUrl"
      | "depositType"
      | "depositValue"
      | "holdTimeLimitMinutes"
      | "depositTimeLimitMinutes"
      | "offerTimeLimitMinutes"
      | "timezone"
    >;
    branches: BranchRecord[];
    view: "day" | "week";
    startDate: string;
    endDate: string;
    pitches: PitchCalendarSchedule[];
  }> {
    const query = calendarQuerySchema.parse(rawQuery);
    const tenant = await this.repo.getTenantBySlug(slug);
    if (!tenant || !tenant.isActive) {
      throw new VenueError("NOT_FOUND", "İşletme bulunamadı.", 404);
    }

    const dayCount = query.view === "week" ? 7 : 1;
    const dates: string[] = [];
    for (let i = 0; i < dayCount; i++) {
      dates.push(shiftYmdByDays(query.date, i));
    }

    const firstDate = dates[0]!;
    const lastDate = dates[dates.length - 1]!;
    const windowStartUtc = operationalMinuteToUtcDate(
      firstDate,
      PLATFORM_OPEN_OP_MINUTE,
      tenant.timezone
    );
    const windowEndUtc = operationalMinuteToUtcDate(
      lastDate,
      PLATFORM_CLOSE_OP_MINUTE,
      tenant.timezone
    );

    const now = this.clock();
    await this.repo.expireStaleBookings(now, tenant.id);

    const [branches, allPitches, openingHours, priceRules, blackouts, bookings] =
      await Promise.all([
        this.repo.listBranchesByTenant(tenant.id),
        this.repo.listPitchesByTenant(tenant.id),
        this.repo.listOpeningHoursByTenant(tenant.id),
        this.repo.listPriceRulesByTenant(tenant.id),
        this.repo.listBlackoutsInWindow(tenant.id, windowStartUtc, windowEndUtc, query.pitchId),
        this.repo.listBookingsInWindow(tenant.id, windowStartUtc, windowEndUtc, query.pitchId),
      ]);

    const activeBranches = branches.filter((b) => b.isActive);
    const activeBranchMap = new Map(activeBranches.map((b) => [b.id, b.name]));
    const activePitches = allPitches.filter(
      (p) => p.isActive && activeBranchMap.has(p.branchId) && (!query.pitchId || p.id === query.pitchId)
    );

    const pitchSchedules: PitchCalendarSchedule[] = activePitches.map((pitch) => {
      const days: PitchCalendarDayView[] = dates.map((businessDate) =>
        generatePitchOperationalDaySlots({
          pitchId: pitch.id,
          businessDate,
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
          // Kişisel veri sızıntısını önlemek için müşteri ekranında admin detayları kesinlikle kapalıdır
          includeAdminDetails: false,
          nowUtc: now,
        })
      );

      return {
        pitch,
        branchName: activeBranchMap.get(pitch.branchId) ?? "Ana Şube",
        days,
      };
    });

    return {
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        description: tenant.description,
        city: tenant.city,
        district: tenant.district,
        address: tenant.address,
        contactPhone: tenant.contactPhone,
        contactEmail: tenant.contactEmail,
        logoUrl: tenant.logoUrl,
        depositType: tenant.depositType,
        depositValue: tenant.depositValue,
        holdTimeLimitMinutes: tenant.holdTimeLimitMinutes,
        depositTimeLimitMinutes: tenant.depositTimeLimitMinutes,
        offerTimeLimitMinutes: tenant.offerTimeLimitMinutes,
        timezone: tenant.timezone,
      },
      branches: activeBranches,
      view: query.view,
      startDate: firstDate,
      endDate: lastDate,
      pitches: pitchSchedules,
    };
  }

  // ---------------------------------------------------------------------------
  // 9. SUNUCU TARAFI REZERVASYON DOĞRULAMA VE YENİDEN FİYAT HESAPLAMA
  //    (Faz 4 Kabul Kriterleri 1, 2 ve 3)
  // ---------------------------------------------------------------------------

  async createBookingWithServerPricing(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    ipAddress?: string,
    now: Date = this.clock()
  ): Promise<BookingRecord> {
    const authed = requireCustomerPermission(actor, "customer:bookings:create");
    const parsed = createBookingRequestSchema.parse(rawInput);

    const resolved = await this.repo.getPitchByIdGlobal(parsed.pitchId);
    if (!resolved) {
      throw new VenueError("NOT_FOUND", "Seçilen saha bulunamadı.", 404);
    }

    const { pitch, branch, tenant } = resolved;
    await this.repo.expireStaleBookings(now, tenant.id);
    const startUtc = new Date(parsed.startTime);
    const endUtc = new Date(parsed.endTime);

    // Tampon marjıyla birlikte çakışma penceresini sorgula (+2 saat güvenlik marjı; maksimum 60 dk tamponu kapsar)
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
      nowUtc: now,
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

    const holdExpiresAt = new Date(now.getTime() + tenant.holdTimeLimitMinutes * 60 * 1000);

    // KABUL KRİTERİ 3: İstemciden gelen clientPriceInCents tamamen yok sayılır;
    // sunucunun hesapladığı totalPriceInCents ve depositPriceInCents kaydedilir.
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
      now,
      actorId: authed.userId,
      eventReason: "Müşteri geçici slot kilidi (HOLD) oluşturdu",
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

    return created;
  }
}

