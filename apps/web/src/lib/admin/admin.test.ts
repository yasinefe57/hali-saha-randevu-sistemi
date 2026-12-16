import { describe, it, expect, beforeEach } from "vitest";
import { UserSystemRole, TenantRole } from "@halisaha/database";
import {
  getAuthService,
  setAuthServiceForTesting,
  AuthService,
  InMemoryAuthRepository,
  type AuthenticatedActor,
} from "@/lib/auth";
import { InMemoryVenueRepository, setVenueServiceForTesting, VenueService } from "@/lib/venue";
import { setBookingServiceForTesting, BookingService } from "@/lib/booking";
import { InMemoryPaymentRepository, setPaymentServiceForTesting, PaymentService } from "@/lib/payment";
import {
  createPlatformTenant,
  setPlatformTenantStatus,
  updatePlatformSettingsState,
  getPlatformMetrics,
  listPlatformUsers,
  updatePlatformUserStatus,
} from "./platform-service";
import {
  generateTenantReport,
  formatTenantReportCsv,
  formatTenantReportExcelHtml,
  recordManualIntervention,
  listTenantAuditLogs,
} from "./tenant-reports";

function makeActor(overrides: Partial<AuthenticatedActor> = {}): AuthenticatedActor {
  return {
    userId: overrides.userId ?? crypto.randomUUID(),
    sessionId: crypto.randomUUID(),
    email: overrides.email ?? "actor@example.com",
    fullName: overrides.fullName ?? "Test Actor",
    systemRole: overrides.systemRole ?? UserSystemRole.USER,
    isActive: true,
    isEmailVerified: true,
    isPhoneVerified: true,
    mfaEnabled: false,
    mfaVerified: true,
    lastAuthenticatedAt: new Date(),
    memberships: overrides.memberships ?? [],
  };
}

describe("Faz 9 — Admin ve İşletme Paneli Testleri", () => {
  beforeEach(() => {
    const authRepo = new InMemoryAuthRepository();
    setAuthServiceForTesting(new AuthService({ repo: authRepo }));
    const venueRepo = new InMemoryVenueRepository();
    setVenueServiceForTesting(new VenueService(venueRepo));
    const paymentRepo = new InMemoryPaymentRepository(venueRepo);
    setPaymentServiceForTesting(new PaymentService({ paymentRepo, venueRepo }));
    setBookingServiceForTesting(new BookingService(venueRepo, () => new Date()));
  });

  it("Platform Admin işletme oluşturabilmeli, askıya alabilmeli, ayarları ve metrikleri yönetebilmelidir", async () => {
    const platformAdmin = makeActor({
      systemRole: UserSystemRole.PLATFORM_ADMIN,
      email: "admin@halisaha.local",
    });

    const created = await createPlatformTenant(platformAdmin, {
      name: "Yıldız Halı Saha",
      slug: "yildiz-halisaha",
      reason: "Yeni işletme başvurusu onaylandı",
    });

    expect(created.name).toBe("Yıldız Halı Saha");
    expect(created.slug).toBe("yildiz-halisaha");
    expect(created.isActive).toBe(true);

    const suspended = await setPlatformTenantStatus(
      platformAdmin,
      created.id,
      false,
      "Ödeme ihlali nedeniyle askıya alındı",
    );
    expect(suspended.isActive).toBe(false);

    const settings = await updatePlatformSettingsState(
      platformAdmin,
      { defaultDepositPercentage: 40, maintenanceMode: false },
      "Kapora oranı güncellendi",
    );
    expect(settings.defaultDepositPercentage).toBe(40);

    const metrics = await getPlatformMetrics(platformAdmin);
    expect(metrics.tenants.total).toBeGreaterThanOrEqual(1);
    expect(metrics.tenants.suspended).toBeGreaterThanOrEqual(1);
    expect(metrics.health.status).toBe("ok");
  });

  it("Müşteri ve İşletme Yöneticisi platform admin uçlarına erişememelidir (403)", async () => {
    const customer = makeActor({ systemRole: UserSystemRole.USER });
    const owner = makeActor({
      systemRole: UserSystemRole.USER,
      memberships: [
        {
          tenantId: "tenant-a",
          tenantIsActive: true,
          role: TenantRole.OWNER,
          isActive: true,
        },
      ],
    });

    await expect(
      createPlatformTenant(customer, { name: "Test", slug: "test-1" }),
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(getPlatformMetrics(owner)).rejects.toMatchObject({ statusCode: 403 });
    await expect(listPlatformUsers(owner)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("Platform Admin kullanıcı listesini görebilmeli ve kullanıcı durumunu güncelleyebilmelidir", async () => {
    const platformAdmin = makeActor({ systemRole: UserSystemRole.PLATFORM_ADMIN });
    const repo = getAuthService().getRepository();
    const user = await repo.createUser({
      email: "uye@example.com",
      phone: "+905550001122",
      fullName: "Üye Kullanıcı",
      passwordHash: "hash",
      systemRole: UserSystemRole.USER,
    });

    const users = await listPlatformUsers(platformAdmin);
    expect(users.some((u) => u.id === user.id)).toBe(true);

    const updated = await updatePlatformUserStatus(platformAdmin, user.id, {
      isActive: false,
      reason: "Kural ihlali",
    });
    expect(updated.isActive).toBe(false);
  });

  it("KABUL KRİTERİ: İşletme paneli yalnızca o işletmenin verisini gösterir; başka işletmeye erişim 403 döner", async () => {
    const ownerA = makeActor({
      memberships: [
        {
          tenantId: "tenant-a",
          tenantIsActive: true,
          role: TenantRole.OWNER,
          isActive: true,
        },
      ],
    });

    const reportA = await generateTenantReport(ownerA, "tenant-a");
    expect(reportA.tenantId).toBe("tenant-a");

    const csv = formatTenantReportCsv(reportA);
    expect(csv).toContain("Rezervasyon ID,Tarih");

    const xls = formatTenantReportExcelHtml(reportA);
    expect(xls).toContain("<table>");

    await expect(generateTenantReport(ownerA, "tenant-b")).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(listTenantAuditLogs(ownerA, "tenant-b")).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it("KABUL KRİTERİ: Manuel müdahale için gerekçe zorunludur ve denetim kaydına yazılır", async () => {
    const ownerA = makeActor({
      memberships: [
        {
          tenantId: "tenant-a",
          tenantIsActive: true,
          role: TenantRole.OWNER,
          isActive: true,
        },
      ],
    });

    await expect(
      recordManualIntervention(ownerA, "tenant-a", {
        targetType: "Booking",
        targetId: "booking-1",
        operation: "MANUAL_CONFIRM",
        reason: " ",
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    const log = await recordManualIntervention(ownerA, "tenant-a", {
      targetType: "Booking",
      targetId: "booking-1",
      operation: "MANUAL_CONFIRM",
      reason: "Müşteri nakit kapora ödedi",
    });

    expect(log.tenantId).toBe("tenant-a");
    expect(log.action).toBe("MANUAL_OVERRIDE");

    const logs = await listTenantAuditLogs(ownerA, "tenant-a");
    expect(logs.some((l) => l.id === log.id)).toBe(true);
  });
});
