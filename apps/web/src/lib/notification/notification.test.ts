import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BookingStatus,
  DepositType,
  NotificationChannel,
  NotificationOutboxStatus,
  NotificationType,
  PitchType,
  TenantRole,
  UserSystemRole,
} from "@halisaha/database";
import {
  AuthService,
  DEV_SESSION_COOKIE_NAME,
  InMemoryAuthRepository,
  InMemoryRateLimiter,
  generateOpaqueToken,
  getActorFromRequest,
  hashToken,
  setAuthServiceForTesting,
} from "@/lib/auth";
import {
  InMemoryVenueRepository,
  VenueService,
  setVenueServiceForTesting,
} from "@/lib/venue";
import { BookingService, setBookingServiceForTesting } from "@/lib/booking";
import {
  InMemoryNotificationRepository,
  MockEmailAdapter,
  MockSmsAdapter,
  MockWhatsAppAdapter,
  NotificationAdapterRegistry,
  NotificationService,
  setNotificationServiceForTesting,
} from "@/lib/notification";

import {
  GET as getPreferencesRoute,
  PUT as putPreferencesRoute,
} from "@/app/api/notifications/preferences/route";
import { POST as postProcessNotificationsRoute } from "@/app/api/notifications/process/route";

describe("Faz 8 — Bildirimler, Outbox Pattern, Şablon Sürümleme, İzinler ve Hatırlatmalar", () => {
  let currentNow: Date;
  let authRepo: InMemoryAuthRepository;
  let authService: AuthService;
  let venueRepo: InMemoryVenueRepository;
  let venueService: VenueService;
  let bookingService: BookingService;
  let notificationRepo: InMemoryNotificationRepository;
  let emailAdapter: MockEmailAdapter;
  let smsAdapter: MockSmsAdapter;
  let whatsappAdapter: MockWhatsAppAdapter;
  let notificationService: NotificationService;

  let tenantId: string;
  let otherTenantId: string;
  let pitchId: string;
  let adminUserId: string;
  let adminCookie: string;
  let customerUserId: string;
  let customerCookie: string;

  function makeAuthRequest(url: string, cookie: string, init?: RequestInit): Request {
    const parsed = new URL(url);
    const headers = new Headers(init?.headers);
    headers.set("host", parsed.host);
    headers.set("origin", parsed.origin);
    headers.set("cookie", `${DEV_SESSION_COOKIE_NAME}=${cookie}`);
    if (init?.body && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    return new Request(url, { ...init, headers });
  }

  async function createSessionCookieForUser(userId: string): Promise<string> {
    const rawToken = generateOpaqueToken(32);
    await authRepo.createSession({
      userId,
      tokenHash: hashToken(rawToken),
      ipAddress: "127.0.0.1",
      userAgent: "vitest",
      deviceName: "Test",
      mfaVerified: true,
      lastAuthenticatedAt: new Date(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    return rawToken;
  }

  beforeEach(async () => {
    currentNow = new Date("2026-12-15T10:00:00.000Z");

    authRepo = new InMemoryAuthRepository();
    authService = new AuthService({
      repo: authRepo,
      rateLimiter: new InMemoryRateLimiter(),
    });
    setAuthServiceForTesting(authService);

    venueRepo = new InMemoryVenueRepository();
    venueService = new VenueService(venueRepo, () => currentNow);
    setVenueServiceForTesting(venueService);

    bookingService = new BookingService(venueRepo, () => currentNow);
    setBookingServiceForTesting(bookingService);

    notificationRepo = new InMemoryNotificationRepository({
      venueRepo,
      authRepo,
    });
    emailAdapter = new MockEmailAdapter();
    smsAdapter = new MockSmsAdapter();
    whatsappAdapter = new MockWhatsAppAdapter();
    notificationService = new NotificationService({
      notificationRepo,
      venueRepo,
      adapters: new NotificationAdapterRegistry({
        email: emailAdapter,
        sms: smsAdapter,
        whatsapp: whatsappAdapter,
      }),
      clock: () => currentNow,
    });
    setNotificationServiceForTesting(notificationService);

    const adminUser = await authRepo.createUser({
      email: "admin@arena.test",
      phone: "+905551112233",
      passwordHash: "hash",
      fullName: "Arena Admin",
      systemRole: UserSystemRole.PLATFORM_ADMIN,
      isEmailVerified: true,
      kvkkAcceptedAt: currentNow,
    });
    adminUserId = adminUser.id;
    adminCookie = await createSessionCookieForUser(adminUserId);

    const otherAdmin = await authRepo.createUser({
      email: "other@arena.test",
      phone: "+905559998877",
      passwordHash: "hash",
      fullName: "Other Admin",
      systemRole: UserSystemRole.PLATFORM_ADMIN,
      isEmailVerified: true,
      kvkkAcceptedAt: currentNow,
    });
    const otherAdminId = otherAdmin.id;

    const customerUser = await authRepo.createUser({
      email: "kaptan@takim.test",
      phone: "+905554445566",
      passwordHash: "hash",
      fullName: "Takım Kaptanı",
      systemRole: UserSystemRole.PLATFORM_ADMIN,
      isEmailVerified: true,
      kvkkAcceptedAt: currentNow,
    });
    customerUserId = customerUser.id;
    customerCookie = await createSessionCookieForUser(customerUserId);

    tenantId = "tenant-yildiz";
    venueRepo.tenants.set(tenantId, {
      id: tenantId,
      name: "Yıldız Halı Saha",
      slug: "yildiz-hali-saha",
      description: null,
      contactEmail: null,
      contactPhone: null,
      logoUrl: null,
      address: null,
      city: "İstanbul",
      district: "Kadıköy",
      timezone: "Europe/Istanbul",
      isActive: true,
      depositType: DepositType.FIXED,
      depositValue: 50000,
      depositTimeLimitMinutes: 60,
      holdTimeLimitMinutes: 10,
      offerTimeLimitMinutes: 30,
      defaultSlotDurationMinutes: 60,
      defaultStartIntervalMinutes: 60,
      defaultBufferMinutes: 0,
      createdAt: currentNow,
      updatedAt: currentNow,
    });

    otherTenantId = "tenant-rakip";
    venueRepo.tenants.set(otherTenantId, {
      id: otherTenantId,
      name: "Rakip Halı Saha",
      slug: "rakip-hali-saha",
      description: null,
      contactEmail: null,
      contactPhone: null,
      logoUrl: null,
      address: null,
      city: "İstanbul",
      district: "Beşiktaş",
      timezone: "Europe/Istanbul",
      isActive: true,
      depositType: DepositType.PERCENTAGE,
      depositValue: 30,
      depositTimeLimitMinutes: 60,
      holdTimeLimitMinutes: 10,
      offerTimeLimitMinutes: 30,
      defaultSlotDurationMinutes: 60,
      defaultStartIntervalMinutes: 60,
      defaultBufferMinutes: 0,
      createdAt: currentNow,
      updatedAt: currentNow,
    });

    await authRepo.upsertMembership({
      tenantId,
      userId: adminUserId,
      role: TenantRole.OWNER,
      isActive: true,
    });
    await authRepo.upsertMembership({
      tenantId: otherTenantId,
      userId: otherAdminId,
      role: TenantRole.OWNER,
      isActive: true,
    });

    const branch = await venueRepo.createBranch(tenantId, {
      name: "Merkez Şube",
      city: "İstanbul",
      district: "Kadıköy",
    });

    const pitch = await venueRepo.createPitch(tenantId, {
      branchId: branch.id,
      name: "Saha 1",
      pitchType: PitchType.OUTDOOR_SYNTHETIC,
      capacity: 14,
      hasLighting: true,
      features: [],
      photoUrls: [],
      isActive: true,
    });
    pitchId = pitch.id;

    await venueRepo.replaceOpeningHoursScope(
      tenantId,
      pitch.id,
      [
        { dayOfWeek: 0, openTime: "12:00", closeTime: "05:00", slotDurationMinutes: 60, startIntervalMinutes: 60, bufferDurationMinutes: 0, isClosed: false },
        { dayOfWeek: 1, openTime: "12:00", closeTime: "05:00", slotDurationMinutes: 60, startIntervalMinutes: 60, bufferDurationMinutes: 0, isClosed: false },
        { dayOfWeek: 2, openTime: "12:00", closeTime: "05:00", slotDurationMinutes: 60, startIntervalMinutes: 60, bufferDurationMinutes: 0, isClosed: false },
        { dayOfWeek: 3, openTime: "12:00", closeTime: "05:00", slotDurationMinutes: 60, startIntervalMinutes: 60, bufferDurationMinutes: 0, isClosed: false },
        { dayOfWeek: 4, openTime: "12:00", closeTime: "05:00", slotDurationMinutes: 60, startIntervalMinutes: 60, bufferDurationMinutes: 0, isClosed: false },
        { dayOfWeek: 5, openTime: "12:00", closeTime: "05:00", slotDurationMinutes: 60, startIntervalMinutes: 60, bufferDurationMinutes: 0, isClosed: false },
        { dayOfWeek: 6, openTime: "12:00", closeTime: "05:00", slotDurationMinutes: 60, startIntervalMinutes: 60, bufferDurationMinutes: 0, isClosed: false },
      ]
    );
  });

  afterEach(() => {
    setAuthServiceForTesting(null);
    setVenueServiceForTesting(null);
    setBookingServiceForTesting(null);
    setNotificationServiceForTesting(null);
  });

  it("KABUL KRİTERİ: Sağlayıcı geçici olarak kapalı olsa bile rezervasyon verisi kaybolmaz; outbox sonradan güvenle tekrar denenir", async () => {
    emailAdapter.setSimulatedFailure({
      code: "SMTP_TEMP_UNAVAILABLE",
      message: "E-posta sağlayıcısı geçici olarak erişilemiyor.",
      isRetryable: true,
    });

    await notificationService.dispatchBookingOrPaymentNotification({
      type: NotificationType.DEPOSIT_REQUIRED,
      tenantId,
      tenantName: "Yıldız Halı Saha",
      branchName: "Merkez Şube",
      tenantTimezone: "Europe/Istanbul",
      userId: customerUserId,
      bookingId: "booking-outbox-1",
      pitchName: "Saha 1",
      businessDate: "2026-12-16",
      startTime: new Date("2026-12-16T15:00:00.000Z"),
      endTime: new Date("2026-12-16T16:00:00.000Z"),
      totalPriceInCents: 150000,
      depositPriceInCents: 50000,
      dedupeKeySuffix: "outbox-resilience",
    });
    expect(emailAdapter.sentMessages).toHaveLength(0);

    const adminActor = await getActorFromRequest(
      makeAuthRequest("http://localhost/api/auth/me", adminCookie)
    );

    const outboxEntries = await notificationService.listPlatformOutbox(adminActor, {
      status: NotificationOutboxStatus.FAILED,
      limit: 20,
    });
    expect(outboxEntries.length).toBeGreaterThanOrEqual(1);
    const entry = outboxEntries[0]!;
    expect(entry.status).toBe(NotificationOutboxStatus.FAILED);
    expect(entry.lastErrorCode).toBe("SMTP_TEMP_UNAVAILABLE");

    // Sağlayıcı düzelir ve zamanı gelince outbox tekrar işlenir
    emailAdapter.setSimulatedFailure(null);
    currentNow = new Date(new Date(entry.nextAttemptAt).getTime() + 1000);

    const processRes = await postProcessNotificationsRoute(
      makeAuthRequest("http://localhost/api/notifications/process", adminCookie, {
        method: "POST",
        body: JSON.stringify({ includeReminders: false, limit: 20 }),
      })
    );
    expect(processRes.status).toBe(200);
    const processJson = await processRes.json();
    expect(processJson.data.sentCount).toBeGreaterThanOrEqual(1);
    expect(emailAdapter.sentMessages.length).toBeGreaterThanOrEqual(1);

    const sentEntries = await notificationService.listPlatformOutbox(adminActor, {
      status: NotificationOutboxStatus.SENT,
      limit: 20,
    });
    expect(sentEntries.some((item) => item.id === entry.id)).toBe(true);
  });

  it("Kullanıcı iletişim tercihleri ve yasal izin kayıtlarını yönetebilmelidir", async () => {
    const getRes = await getPreferencesRoute(
      makeAuthRequest("http://localhost/api/notifications/preferences", customerCookie)
    );
    expect(getRes.status).toBe(200);
    const initial = await getRes.json();
    expect(initial.data.preferences.emailTransactional).toBe(true);

    const putRes = await putPreferencesRoute(
      makeAuthRequest("http://localhost/api/notifications/preferences", customerCookie, {
        method: "PUT",
        body: JSON.stringify({
          emailTransactional: true,
          smsTransactional: true,
          whatsappTransactional: true,
          emailMarketing: true,
          quietHoursEnabled: false,
          policyVersion: "kvkk-iys-v1.0",
        }),
      })
    );
    expect(putRes.status).toBe(200);
    const updated = await putRes.json();
    expect(updated.data.preferences.smsTransactional).toBe(true);
    expect(updated.data.preferences.whatsappTransactional).toBe(true);
    expect(updated.data.preferences.emailMarketing).toBe(true);
    expect(updated.data.consents.length).toBeGreaterThanOrEqual(1);
  });

  it("Şablon sürümleme, kişiselleştirme ve tenant izolasyonu çalışmalıdır", async () => {
    await expect(
      notificationService.listTenantTemplates(
        {
          userId: "other-admin",
          email: "other@arena.test",
          fullName: "Other Admin",
          systemRole: UserSystemRole.USER,
          isActive: true,
          isEmailVerified: true,
          isPhoneVerified: false,
          mfaEnabled: false,
          mfaVerified: false,
          sessionId: "sess-other",
          lastAuthenticatedAt: currentNow,
          memberships: [{ tenantId: otherTenantId, role: TenantRole.OWNER, isActive: true, tenantIsActive: true }],
        },
        tenantId
      )
    ).rejects.toThrow();

    const adminActor = await getActorFromRequest(
      makeAuthRequest("http://localhost/api/auth/me", adminCookie)
    );
    const published = await notificationService.publishPlatformTemplate(adminActor, {
        type: NotificationType.BOOKING_CONFIRMED,
        channel: NotificationChannel.EMAIL,
        subjectTemplate: "[{{tenantName}}] Maç Onayı {{bookingCode}}",
        bodyTemplate:
          "Merhaba {{customerName}}, {{pitchName}} sahasındaki {{bookingCode}} rezervasyonunuz onaylandı.",
        isApproved: true,
      }
    );
    expect(published.version).toBe(1);

    await notificationService.dispatchBookingOrPaymentNotification({
      type: NotificationType.BOOKING_CONFIRMED,
      tenantId,
      tenantName: "Yıldız Halı Saha",
      branchName: "Merkez Şube",
      tenantTimezone: "Europe/Istanbul",
      userId: customerUserId,
      bookingId: "booking-123",
      pitchName: "Saha 1",
      businessDate: "2026-12-16",
      startTime: new Date("2026-12-16T15:00:00.000Z"),
      endTime: new Date("2026-12-16T16:00:00.000Z"),
      totalPriceInCents: 150000,
      depositPriceInCents: 50000,
      dedupeKeySuffix: "v2-test",
    });

    expect(emailAdapter.sentMessages.some((m) => m.subject?.includes("[Yıldız Halı Saha]"))).toBe(
      true
    );
  });

  it("Maç öncesi hatırlatma (24 saat ve 2 saat) ve manuel outbox tekrar denemesi çalışmalıdır", async () => {
    const matchStart = new Date(currentNow.getTime() + 90 * 60 * 1000);
    const matchEnd = new Date(matchStart.getTime() + 60 * 60 * 1000);

    venueRepo.bookings.set("booking-rem-1", {
      id: "booking-rem-1",
      tenantId,
      pitchId,
      userId: customerUserId,
      businessDate: "2026-12-15",
      startTime: matchStart,
      endTime: matchEnd,
      status: BookingStatus.CONFIRMED,
      totalPriceInCents: 150000,
      depositPriceInCents: 50000,
      holdExpiresAt: null,
      depositExpiresAt: null,
      cancelledAt: null,
      cancellationReason: null,
      notes: null,
      createdAt: currentNow,
      updatedAt: currentNow,
    });

    const processRes = await postProcessNotificationsRoute(
      makeAuthRequest("http://localhost/api/notifications/process", adminCookie, {
        method: "POST",
        body: JSON.stringify({ includeReminders: true, limit: 20 }),
      })
    );
    expect(processRes.status).toBe(200);
    const processJson = await processRes.json();
    expect(processJson.data.remindersScheduledCount).toBeGreaterThanOrEqual(1);

    expect(
      emailAdapter.sentMessages.some((m) => m.type === NotificationType.REMINDER_2H)
    ).toBe(true);

    // Manuel tekrar deneme (retry)
    emailAdapter.setSimulatedFailure({
      code: "PROVIDER_DOWN",
      message: "Geçici hata",
      isRetryable: true,
    });
    await notificationService.dispatchBookingOrPaymentNotification({
      type: NotificationType.BOOKING_CANCELLED,
      tenantId,
      tenantName: "Yıldız Halı Saha",
      branchName: "Merkez Şube",
      tenantTimezone: "Europe/Istanbul",
      userId: customerUserId,
      bookingId: "booking-retry",
      pitchName: "Saha 1",
      businessDate: "2026-12-15",
      startTime: matchStart,
      endTime: matchEnd,
      totalPriceInCents: 150000,
      depositPriceInCents: 50000,
      dedupeKeySuffix: "manual-retry",
    });

    const adminActor = await getActorFromRequest(
      makeAuthRequest("http://localhost/api/auth/me", adminCookie)
    );

    const failedEntries = await notificationService.listPlatformOutbox(adminActor, {
      status: NotificationOutboxStatus.FAILED,
      limit: 20,
    });
    const targetOutboxId = failedEntries[0]!.id;

    emailAdapter.setSimulatedFailure(null);
    const retried = await notificationService.retryPlatformOutboxEntry(
      adminActor,
      targetOutboxId,
      { reason: "Sağlayıcı düzeldi" }
    );
    expect(retried.status).toBe(NotificationOutboxStatus.SENT);
  });
});
