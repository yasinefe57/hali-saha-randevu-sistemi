import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BookingStatus,
  DepositType,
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
  hashToken,
  setAuthServiceForTesting,
} from "@/lib/auth";
import {
  InMemoryVenueRepository,
  VenueService,
  setVenueServiceForTesting,
} from "@/lib/venue";
import { BookingService, setBookingServiceForTesting } from "@/lib/booking";

import { GET as getAvailabilityRoute } from "@/app/api/availability/route";
import {
  GET as getCustomerBookingsRoute,
  POST as postBookingRoute,
} from "@/app/api/bookings/route";
import { GET as getBookingDetailRoute } from "@/app/api/bookings/[bookingId]/route";
import { POST as postConfirmHoldRoute } from "@/app/api/bookings/[bookingId]/confirm-hold/route";
import { POST as postReleaseHoldRoute } from "@/app/api/bookings/[bookingId]/release/route";
import { POST as postCancelBookingRoute } from "@/app/api/bookings/[bookingId]/cancel/route";
import {
  GET as getTenantBookingsRoute,
  POST as postTenantManualBookingRoute,
} from "@/app/api/tenants/[tenantId]/bookings/route";
import { PATCH as patchTenantBookingStatusRoute } from "@/app/api/tenants/[tenantId]/bookings/[bookingId]/status/route";
import { POST as postExpireBookingsRoute } from "@/app/api/bookings/expire/route";

describe("Faz 5 — Rezervasyon ve Müsaitlik Motoru Testleri", () => {
  let currentNow: Date;
  let authRepo: InMemoryAuthRepository;
  let authService: AuthService;
  let venueRepo: InMemoryVenueRepository;
  let venueService: VenueService;
  let bookingService: BookingService;

  let tenantAId: string;
  let tenantBId: string;
  let pitchAId: string;
  let pitchBId: string;

  let ownerACookie: string;
  let staffACookie: string;
  let ownerBCookie: string;
  let customer1Cookie: string;
  let customer2Cookie: string;

  async function seedAuthenticatedUser(params: {
    email: string;
    phone: string;
    fullName: string;
    membership?: { tenantId: string; role: TenantRole };
  }): Promise<string> {
    const now = new Date();
    const user = await authRepo.createUser({
      email: params.email,
      phone: params.phone,
      fullName: params.fullName,
      passwordHash: "prehashed-test-placeholder",
      systemRole: UserSystemRole.USER,
      isEmailVerified: true,
      kvkkAcceptedAt: now,
    });

    if (params.membership) {
      await authRepo.upsertMembership({
        tenantId: params.membership.tenantId,
        userId: user.id,
        role: params.membership.role,
        isActive: true,
      });
    }

    const rawToken = generateOpaqueToken(32);
    await authRepo.createSession({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      ipAddress: "127.0.0.1",
      userAgent: "Vitest",
      deviceName: "Test",
      mfaVerified: true,
      lastAuthenticatedAt: now,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    return `${DEV_SESSION_COOKIE_NAME}=${rawToken}`;
  }

  function makeRequest(
    url: string,
    method: string,
    cookie?: string,
    body?: unknown
  ): Request {
    const headers: Record<string, string> = {
      host: "localhost:3000",
      origin: "http://localhost:3000",
    };
    if (cookie) headers["cookie"] = cookie;
    if (body !== undefined) headers["content-type"] = "application/json";

    return new Request(url, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  beforeEach(async () => {
    // Başlangıç saati: 4 Kasım 2026 Çarşamba TSİ 11:00 (UTC 08:00)
    currentNow = new Date("2026-11-04T08:00:00.000Z");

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

    const tA = authRepo.seedTenant({ name: "Kadıköy Spor Tesisleri", slug: "kadikoy-spor" });
    const tB = authRepo.seedTenant({ name: "Beşiktaş Arena", slug: "besiktas-arena" });
    tenantAId = tA.id;
    tenantBId = tB.id;

    venueRepo.seedTenant({
      id: tenantAId,
      name: tA.name,
      slug: tA.slug,
      depositType: DepositType.PERCENTAGE,
      depositValue: 30,
      holdTimeLimitMinutes: 5,
      depositTimeLimitMinutes: 15,
    });
    venueRepo.seedTenant({
      id: tenantBId,
      name: tB.name,
      slug: tB.slug,
      depositType: DepositType.PERCENTAGE,
      depositValue: 25,
      holdTimeLimitMinutes: 5,
      depositTimeLimitMinutes: 15,
    });

    const branchA = await venueRepo.createBranch(tenantAId, {
      name: "Moda Merkez",
      city: "İstanbul",
      district: "Kadıköy",
    });
    const pitchA = await venueRepo.createPitch(tenantAId, {
      branchId: branchA.id,
      name: "Saha 1 (Açık)",
      pitchType: PitchType.OUTDOOR_SYNTHETIC,
      capacity: 14,
      hasLighting: true,
      features: ["Duş", "Otopark"],
      photoUrls: [],
      isActive: true,
    });
    pitchAId = pitchA.id;

    await venueRepo.replacePriceRulesScope(tenantAId, null, [
      { dayOfWeek: null, startHour: 12, endHour: 18, priceInCents: 180000, isNightTariff: false },
      { dayOfWeek: null, startHour: 18, endHour: 5, priceInCents: 240000, isNightTariff: true },
    ]);

    const branchB = await venueRepo.createBranch(tenantBId, {
      name: "Beşiktaş Merkez",
      city: "İstanbul",
      district: "Beşiktaş",
    });
    const pitchB = await venueRepo.createPitch(tenantBId, {
      branchId: branchB.id,
      name: "Arena Saha 1",
      pitchType: PitchType.INDOOR_SYNTHETIC,
      capacity: 14,
      hasLighting: true,
      features: [],
      photoUrls: [],
      isActive: true,
    });
    pitchBId = pitchB.id;

    await venueRepo.replacePriceRulesScope(tenantBId, null, [
      { dayOfWeek: null, startHour: 12, endHour: 5, priceInCents: 200000, isNightTariff: false },
    ]);

    ownerACookie = await seedAuthenticatedUser({
      email: "owner-a@kadikoyspor.com",
      phone: "+905551000001",
      fullName: "Kemal Yönetici",
      membership: { tenantId: tenantAId, role: TenantRole.OWNER },
    });

    staffACookie = await seedAuthenticatedUser({
      email: "staff-a@kadikoyspor.com",
      phone: "+905551000002",
      fullName: "Mehmet Personel",
      membership: { tenantId: tenantAId, role: TenantRole.STAFF },
    });

    ownerBCookie = await seedAuthenticatedUser({
      email: "owner-b@besiktasarena.com",
      phone: "+905551000003",
      fullName: "Burak Yönetici",
      membership: { tenantId: tenantBId, role: TenantRole.OWNER },
    });

    customer1Cookie = await seedAuthenticatedUser({
      email: "kaptan1@ornek.com",
      phone: "+905551000011",
      fullName: "Ahmet Kaptan",
    });

    customer2Cookie = await seedAuthenticatedUser({
      email: "kaptan2@ornek.com",
      phone: "+905551000012",
      fullName: "Selim Kaptan",
    });
  });

  afterEach(() => {
    setBookingServiceForTesting(null);
    setVenueServiceForTesting(null);
    setAuthServiceForTesting(null);
  });

  it("1. Müsaitlik motoru (/api/availability) yalnızca gerçekten uygun ve gelecekteki slotları süre ve sunucu fiyatıyla sunmalıdır", async () => {
    // Saat TSİ 15:30'a (UTC 12:30) ilerlesin -> 12:00, 13:00, 14:00, 15:00 geçmişte kaldı!
    currentNow = new Date("2026-11-04T12:30:00.000Z");

    // 19:00 - 20:00 TSİ (UTC 16:00 - 17:00) arası bakım blokajı ekle
    await venueRepo.createBlackout(tenantAId, {
      pitchId: pitchAId,
      startDateTime: new Date("2026-11-04T16:00:00.000Z"),
      endDateTime: new Date("2026-11-04T17:00:00.000Z"),
      reason: "Aydınlatma testi",
    });

    const availRes = await getAvailabilityRoute(
      new Request("http://localhost:3000/api/availability?slug=kadikoy-spor&date=2026-11-04")
    );
    expect(availRes.status).toBe(200);
    const availJson = (await availRes.json()) as {
      data: {
        availableSlots: Array<{
          localStartTime: string;
          durationMinutes: number;
          priceInCents: number;
          depositPriceInCents: number;
          isNightTariff: boolean;
        }>;
      };
    };

    const startTimes = availJson.data.availableSlots.map((s) => s.localStartTime);
    // Geçmiş saatler (12:00..15:00) ve bloklu saat (19:00) listede kesinlikle olmamalı!
    expect(startTimes).not.toContain("12:00");
    expect(startTimes).not.toContain("15:00");
    expect(startTimes).not.toContain("19:00");

    // 16:00 (gündüz 1800 TL) ve 20:00 (gece 2400 TL) uygun olmalı
    const slot16 = availJson.data.availableSlots.find((s) => s.localStartTime === "16:00");
    expect(slot16).toBeDefined();
    expect(slot16?.durationMinutes).toBe(60);
    expect(slot16?.priceInCents).toBe(180000);
    expect(slot16?.depositPriceInCents).toBe(54000);
    expect(slot16?.isNightTariff).toBe(false);

    const slot20 = availJson.data.availableSlots.find((s) => s.localStartTime === "20:00");
    expect(slot20).toBeDefined();
    expect(slot20?.priceInCents).toBe(240000);
    expect(slot20?.depositPriceInCents).toBe(72000);
    expect(slot20?.isNightTariff).toBe(true);
  });

  it("2. KABUL KRİTERİ 1 (Race Condition): Aynı saha ve saate eşzamanlı gelen 10 istekten yalnızca 1 tanesi başarılı (201) olmalı, 9 tanesi 409 BOOKING_CONFLICT almalıdır", async () => {
    const targetPayload = {
      pitchId: pitchAId,
      startTime: "2026-11-06T17:00:00.000Z", // TSİ 20:00
      endTime: "2026-11-06T18:00:00.000Z",   // TSİ 21:00
    };

    // 10 paralel isteği Promise.all ile aynı anda ateşle (5'i Kaptan 1, 5'i Kaptan 2)
    const concurrentPromises = Array.from({ length: 10 }, (_, idx) => {
      const cookie = idx % 2 === 0 ? customer1Cookie : customer2Cookie;
      return postBookingRoute(
        makeRequest("http://localhost:3000/api/bookings", "POST", cookie, targetPayload)
      );
    });

    const responses = await Promise.all(concurrentPromises);
    const statuses = responses.map((r) => r.status);

    const createdCount = statuses.filter((s) => s === 201).length;
    const conflictCount = statuses.filter((s) => s === 409).length;

    expect(createdCount).toBe(1);
    expect(conflictCount).toBe(9);

    // Veritabanında (repository) bu slotta aktif yalnızca 1 rezervasyon olmalı
    const activeInWindow = await venueRepo.listBookingsInWindow(
      tenantAId,
      new Date("2026-11-06T16:00:00.000Z"),
      new Date("2026-11-06T19:00:00.000Z"),
      pitchAId
    );
    expect(activeInWindow).toHaveLength(1);
    expect(activeInWindow[0]?.status).toBe(BookingStatus.HOLD);
  });

  it("3. KABUL KRİTERİ 3 (Hold & Süre Aşımı): Geçici kilit (HOLD) süresi dolduğunda slot otomatik olarak tekrar müsait olmalı ve başka müşteri tarafından alınabilmelidir", async () => {
    // 1. Kaptan 1, 6 Kasım TSİ 21:00-22:00 (UTC 18:00-19:00) slotunu kilitler (5 dk HOLD)
    const holdRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-06T18:00:00.000Z",
        endTime: "2026-11-06T19:00:00.000Z",
      })
    );
    expect(holdRes.status).toBe(201);
    const holdJson = (await holdRes.json()) as { data: { booking: { id: string; status: string } } };
    const firstHoldId = holdJson.data.booking.id;
    expect(holdJson.data.booking.status).toBe("HOLD");

    // 2. Kilit aktifken (2 dk sonra) /api/availability sorgusunda 21:00 slotu görünmemeli ve Kaptan 2 alamamalı
    currentNow = new Date("2026-11-04T08:02:00.000Z");
    const availDuringHold = await getAvailabilityRoute(
      new Request("http://localhost:3000/api/availability?slug=kadikoy-spor&date=2026-11-06")
    );
    const duringSlots = ((await availDuringHold.json()) as {
      data: { availableSlots: Array<{ localStartTime: string }> };
    }).data.availableSlots;
    expect(duringSlots.some((s) => s.localStartTime === "21:00")).toBe(false);

    const secondAttemptWhileLocked = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer2Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-06T18:00:00.000Z",
        endTime: "2026-11-06T19:00:00.000Z",
      })
    );
    expect(secondAttemptWhileLocked.status).toBe(409);

    // 3. 5 dakikalık HOLD süresi dolsun (6 dk ileri sar: 08:06 UTC)
    currentNow = new Date("2026-11-04T08:06:00.000Z");

    // Kaptan 1 süresi dolmuş HOLD'u onaylamaya çalışırsa 409 HOLD_EXPIRED almalı
    const lateConfirmRes = await postConfirmHoldRoute(
      makeRequest(
        `http://localhost:3000/api/bookings/${firstHoldId}/confirm-hold`,
        "POST",
        customer1Cookie,
        {}
      ),
      { params: Promise.resolve({ bookingId: firstHoldId }) }
    );
    expect(lateConfirmRes.status).toBe(409);
    const lateConfirmBody = (await lateConfirmRes.json()) as { error: { code: string } };
    expect(lateConfirmBody.error.code).toBe("HOLD_EXPIRED");

    // 4. /api/availability sorgusunda 21:00 slotu yeniden müsait görünmeli
    const availAfterExpiry = await getAvailabilityRoute(
      new Request("http://localhost:3000/api/availability?slug=kadikoy-spor&date=2026-11-06")
    );
    const afterSlots = ((await availAfterExpiry.json()) as {
      data: { availableSlots: Array<{ localStartTime: string }> };
    }).data.availableSlots;
    expect(afterSlots.some((s) => s.localStartTime === "21:00")).toBe(true);

    // 5. Kaptan 2 aynı slotu başarıyla HOLD yapıp DEPOSIT_PENDING (Revize) adımına geçirebilmeli
    const customer2HoldRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer2Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-06T18:00:00.000Z",
        endTime: "2026-11-06T19:00:00.000Z",
      })
    );
    expect(customer2HoldRes.status).toBe(201);
    const customer2HoldId = ((await customer2HoldRes.json()) as {
      data: { booking: { id: string } };
    }).data.booking.id;

    const confirmRes = await postConfirmHoldRoute(
      makeRequest(
        `http://localhost:3000/api/bookings/${customer2HoldId}/confirm-hold`,
        "POST",
        customer2Cookie,
        { notes: "Yelek rica ediyoruz" }
      ),
      { params: Promise.resolve({ bookingId: customer2HoldId }) }
    );
    expect(confirmRes.status).toBe(200);
    const confirmJson = (await confirmRes.json()) as {
      data: { booking: { status: string; depositExpiresAt: string | null } };
    };
    expect(confirmJson.data.booking.status).toBe("DEPOSIT_PENDING");
    expect(confirmJson.data.booking.depositExpiresAt).not.toBeNull();

    // Ayrıca gönüllü kilit bırakma (/release) slotu anında boşaltmalı
    const tempHoldRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-06T19:00:00.000Z",
        endTime: "2026-11-06T20:00:00.000Z",
      })
    );
    expect(tempHoldRes.status).toBe(201);
    const tempHoldId = ((await tempHoldRes.json()) as {
      data: { booking: { id: string } };
    }).data.booking.id;

    const releaseRes = await postReleaseHoldRoute(
      makeRequest(
        `http://localhost:3000/api/bookings/${tempHoldId}/release`,
        "POST",
        customer1Cookie
      ),
      { params: Promise.resolve({ bookingId: tempHoldId }) }
    );
    expect(releaseRes.status).toBe(200);
    const releaseJson = (await releaseRes.json()) as { data: { booking: { status: string } } };
    expect(releaseJson.data.booking.status).toBe("EXPIRED");
  });

  it("4. KABUL KRİTERİ 2 (İptal Kuralı): Önceki gün 23:59'a kadar iptal başarılı olmalı; maç gününde (gece seansı dahil) backend API 403 Forbidden dönmelidir", async () => {
    // Senaryo A: 8 Kasım 2026 maçı (TSİ 20:00 - 21:00 => UTC 17:00 - 18:00) oluştur, revizeye al ve kapora süresi içinde kesinleştir
    const b1Res = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-08T17:00:00.000Z",
        endTime: "2026-11-08T18:00:00.000Z",
      })
    );
    expect(b1Res.status).toBe(201);
    const b1Id = ((await b1Res.json()) as { data: { booking: { id: string } } }).data.booking.id;

    const b1HoldConfirmRes = await postConfirmHoldRoute(
      makeRequest(`http://localhost:3000/api/bookings/${b1Id}/confirm-hold`, "POST", customer1Cookie, {}),
      { params: Promise.resolve({ bookingId: b1Id }) }
    );
    expect(b1HoldConfirmRes.status).toBe(200);

    // Kapora süresi dolmadan (2 dk sonra) kesinleştir (DEPOSIT_PENDING -> CONFIRMED)
    currentNow = new Date("2026-11-04T08:02:00.000Z");
    const b1StaffConfirmRes = await patchTenantBookingStatusRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings/${b1Id}/status`,
        "PATCH",
        staffACookie,
        { status: "CONFIRMED", reason: "EFT kapora dekontu kontrol edildi" }
      ),
      { params: Promise.resolve({ tenantId: tenantAId, bookingId: b1Id }) }
    );
    expect(b1StaffConfirmRes.status).toBe(200);

    // 7 Kasım 23:58 TSİ (UTC 20:58) -> Maçtan önceki gün son dakikalar: İPTAL BAŞARILI OLMALI (200)
    currentNow = new Date("2026-11-07T20:58:00.000Z");

    const validCancelRes = await postCancelBookingRoute(
      makeRequest(
        `http://localhost:3000/api/bookings/${b1Id}/cancel`,
        "POST",
        customer1Cookie,
        { reason: "Oyuncu sakatlığı nedeniyle iptal" }
      ),
      { params: Promise.resolve({ bookingId: b1Id }) }
    );
    expect(validCancelRes.status).toBe(200);
    const validCancelJson = (await validCancelRes.json()) as {
      data: { booking: { status: string } };
    };
    expect(validCancelJson.data.booking.status).toBe("CANCELLED");

    // Senaryo B: 10 Kasım futbol gecesi gece yarısı sonrası seansı (11 Kasım TSİ 01:00 - 02:00 => UTC 10 Kasım 22:00 - 23:00, businessDate = 2026-11-10)
    currentNow = new Date("2026-11-08T10:00:00.000Z");
    const b2Res = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-10T22:00:00.000Z",
        endTime: "2026-11-10T23:00:00.000Z",
      })
    );
    expect(b2Res.status).toBe(201);
    const b2Data = ((await b2Res.json()) as { data: { booking: { id: string; businessDate: string } } })
      .data.booking;
    const b2Id = b2Data.id;
    expect(b2Data.businessDate).toBe("2026-11-10");

    const b2HoldConfirmRes = await postConfirmHoldRoute(
      makeRequest(`http://localhost:3000/api/bookings/${b2Id}/confirm-hold`, "POST", customer1Cookie, {}),
      { params: Promise.resolve({ bookingId: b2Id }) }
    );
    expect(b2HoldConfirmRes.status).toBe(200);

    const b2StaffConfirmRes = await patchTenantBookingStatusRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings/${b2Id}/status`,
        "PATCH",
        staffACookie,
        { status: "CONFIRMED", reason: "Kapora nakit alındı" }
      ),
      { params: Promise.resolve({ tenantId: tenantAId, bookingId: b2Id }) }
    );
    expect(b2StaffConfirmRes.status).toBe(200);

    // Zaman 10 Kasım TSİ 00:05'e (UTC 9 Kasım 21:05) gelsin -> Maç gününe girildi!
    currentNow = new Date("2026-11-09T21:05:00.000Z");

    // Müşteri listesinde canCancel=false olmalı
    const listRes = await getCustomerBookingsRoute(
      makeRequest("http://localhost:3000/api/bookings?scope=active", "GET", customer1Cookie)
    );
    const listJson = (await listRes.json()) as {
      data: { bookings: Array<{ id: string; canCancel: boolean; cancellationBlockedReason: string | null }> };
    };
    const listedB2 = listJson.data.bookings.find((b) => b.id === b2Id);
    expect(listedB2?.canCancel).toBe(false);
    expect(listedB2?.cancellationBlockedReason).toContain("Maç gününde");

    // Müşteri UI'ı atlayıp doğrudan POST /api/bookings/[id]/cancel çağırırsa 403 Forbidden dönmeli!
    const matchDayCancelRes = await postCancelBookingRoute(
      makeRequest(
        `http://localhost:3000/api/bookings/${b2Id}/cancel`,
        "POST",
        customer1Cookie,
        { reason: "Son dakika vazgeçtik" }
      ),
      { params: Promise.resolve({ bookingId: b2Id }) }
    );
    expect(matchDayCancelRes.status).toBe(403);
    const matchDayErr = (await matchDayCancelRes.json()) as { error: { code: string } };
    expect(matchDayErr.error.code).toBe("MATCH_DAY_CANCELLATION_FORBIDDEN");
  });

  it("5. Admin manuel rezervasyon, durum geçişleri (COMPLETED / NO_SHOW) ve değiştirilemez denetim kaydı (BookingEvent) eksiksiz çalışmalıdır", async () => {
    // Gerekçesiz manuel rezervasyon reddedilmeli (400)
    const missingReasonRes = await postTenantManualBookingRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings`,
        "POST",
        staffACookie,
        {
          pitchId: pitchAId,
          startTime: "2026-11-05T15:00:00.000Z",
          endTime: "2026-11-05T16:00:00.000Z",
          customerName: "Telefon Müşterisi",
          initialStatus: "CONFIRMED",
          reason: "ab", // Çok kısa (<4)
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(missingReasonRes.status).toBe(400);

    // Geçerli manuel rezervasyon (DEPOSIT_PENDING olarak açalım, sonra CONFIRMED -> COMPLETED yapalım)
    const manualRes = await postTenantManualBookingRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings`,
        "POST",
        staffACookie,
        {
          pitchId: pitchAId,
          startTime: "2026-11-05T15:00:00.000Z", // 5 Kasım TSİ 18:00
          endTime: "2026-11-05T16:00:00.000Z",   // 5 Kasım TSİ 19:00
          customerName: "Yıldız Takımı",
          customerPhone: "+905321112233",
          initialStatus: "DEPOSIT_PENDING",
          reason: "Telefonla arayan abone takım için revize açıldı",
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(manualRes.status).toBe(201);
    const manualBookingId = ((await manualRes.json()) as {
      data: { booking: { id: string } };
    }).data.booking.id;

    // DEPOSIT_PENDING -> CONFIRMED
    const confirmByStaffRes = await patchTenantBookingStatusRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings/${manualBookingId}/status`,
        "PATCH",
        staffACookie,
        { status: "CONFIRMED", reason: "Kasadan nakit kapora tahsil edildi" }
      ),
      { params: Promise.resolve({ tenantId: tenantAId, bookingId: manualBookingId }) }
    );
    expect(confirmByStaffRes.status).toBe(200);

    // Maç başlamadan önce COMPLETED işaretlenmeye çalışılırsa reddedilmeli (400)
    const prematureCompleteRes = await patchTenantBookingStatusRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings/${manualBookingId}/status`,
        "PATCH",
        staffACookie,
        { status: "COMPLETED", reason: "Erken kapatma denemesi" }
      ),
      { params: Promise.resolve({ tenantId: tenantAId, bookingId: manualBookingId }) }
    );
    expect(prematureCompleteRes.status).toBe(400);

    // Maç saatine ilerle (5 Kasım UTC 16:05) ve COMPLETED işaretle
    currentNow = new Date("2026-11-05T16:05:00.000Z");
    const completeRes = await patchTenantBookingStatusRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings/${manualBookingId}/status`,
        "PATCH",
        staffACookie,
        { status: "COMPLETED", reason: "Maç sorunsuz tamamlandı, kalan bakiye alındı" }
      ),
      { params: Promise.resolve({ tenantId: tenantAId, bookingId: manualBookingId }) }
    );
    expect(completeRes.status).toBe(200);

    // Sonlanmış (COMPLETED) rezervasyon tekrar CANCELLED yapılamaz (409 INVALID_STATE_TRANSITION)
    const invalidFromTerminalRes = await patchTenantBookingStatusRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings/${manualBookingId}/status`,
        "PATCH",
        ownerACookie,
        { status: "CANCELLED", reason: "Tamamlanmış maçı iptal denemesi" }
      ),
      { params: Promise.resolve({ tenantId: tenantAId, bookingId: manualBookingId }) }
    );
    expect(invalidFromTerminalRes.status).toBe(409);

    // Denetim kaydı (BookingEvent) kronolojik ve değiştirilemez (frozen) olarak oluşmuş olmalı
    const tenantBookingsRes = await getTenantBookingsRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings?date=2026-11-05`,
        "GET",
        ownerACookie
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(tenantBookingsRes.status).toBe(200);
    const tenantBookingsJson = (await tenantBookingsRes.json()) as {
      data: {
        items: Array<{
          booking: { id: string; status: string };
          events: Array<{
            actorId: string | null;
            fromStatus: string;
            toStatus: string;
            reason: string;
          }>;
        }>;
      };
    };

    const targetItem = tenantBookingsJson.data.items.find((i) => i.booking.id === manualBookingId);
    expect(targetItem).toBeDefined();
    expect(targetItem!.events).toHaveLength(3);
    expect(targetItem!.events[0]?.toStatus).toBe("DEPOSIT_PENDING");
    expect(targetItem!.events[1]?.fromStatus).toBe("DEPOSIT_PENDING");
    expect(targetItem!.events[1]?.toStatus).toBe("CONFIRMED");
    expect(targetItem!.events[2]?.fromStatus).toBe("CONFIRMED");
    expect(targetItem!.events[2]?.toStatus).toBe("COMPLETED");
    expect(targetItem!.events.every((ev) => Boolean(ev.actorId) && ev.reason.length > 0)).toBe(true);

    // In-memory BookingEvent kaydının Object.freeze ile değiştirilemez olduğunu doğrula
    const rawEvents = await venueRepo.listBookingEvents(tenantAId, manualBookingId);
    expect(Object.isFrozen(rawEvents[0])).toBe(true);
    expect(() => {
      (rawEvents[0] as { reason: string }).reason = "Sonradan tahrifat denemesi";
    }).toThrow();
  });

  it("6. NEGATİF GÜVENLİK VE İZOLASYON: Başkasının rezervasyonuna erişim/iptal ve işletmeler arası müdahale 403 ile engellenmelidir", async () => {
    // Kaptan 1 kendi rezervasyonunu oluşturur
    const createRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-09T16:00:00.000Z",
        endTime: "2026-11-09T17:00:00.000Z",
      })
    );
    const bookingAId = ((await createRes.json()) as { data: { booking: { id: string } } }).data
      .booking.id;

    // 1. Kaptan 2, Kaptan 1'in rezervasyon detayını göremez, onaylayamaz ve iptal edemez (403)
    const crossCustomerRead = await getBookingDetailRoute(
      makeRequest(`http://localhost:3000/api/bookings/${bookingAId}`, "GET", customer2Cookie),
      { params: Promise.resolve({ bookingId: bookingAId }) }
    );
    expect(crossCustomerRead.status).toBe(403);

    const crossCustomerConfirm = await postConfirmHoldRoute(
      makeRequest(
        `http://localhost:3000/api/bookings/${bookingAId}/confirm-hold`,
        "POST",
        customer2Cookie,
        {}
      ),
      { params: Promise.resolve({ bookingId: bookingAId }) }
    );
    expect(crossCustomerConfirm.status).toBe(403);

    const crossCustomerCancel = await postCancelBookingRoute(
      makeRequest(
        `http://localhost:3000/api/bookings/${bookingAId}/cancel`,
        "POST",
        customer2Cookie,
        { reason: "Rakip takımın maçını gizlice iptal etme denemesi" }
      ),
      { params: Promise.resolve({ bookingId: bookingAId }) }
    );
    expect(crossCustomerCancel.status).toBe(403);

    // 2. İşletme B Yöneticisi (ownerB), İşletme A'nın rezervasyonlarını listeleyemez ve durumunu değiştiremez (403)
    const crossTenantList = await getTenantBookingsRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings`,
        "GET",
        ownerBCookie
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(crossTenantList.status).toBe(403);

    const crossTenantStatusPatch = await patchTenantBookingStatusRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantBId}/bookings/${bookingAId}/status`,
        "PATCH",
        ownerBCookie,
        { status: "CANCELLED", reason: "Başka işletmenin maçını kendi tenantId'm ile iptal denemesi" }
      ),
      { params: Promise.resolve({ tenantId: tenantBId, bookingId: bookingAId }) }
    );
    expect(crossTenantStatusPatch.status).toBe(403);

    // 3. İşletme A Yöneticisi kendi tenant endpoint'inden İşletme B'nin sahasına (pitchBId) manuel rezervasyon açamaz (403)
    const crossTenantPitchManual = await postTenantManualBookingRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings`,
        "POST",
        ownerACookie,
        {
          pitchId: pitchBId,
          startTime: "2026-11-09T16:00:00.000Z",
          endTime: "2026-11-09T17:00:00.000Z",
          customerName: "Korsan Kayıt",
          initialStatus: "CONFIRMED",
          reason: "Farklı işletme sahasına kayıt denemesi",
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(crossTenantPitchManual.status).toBe(403);

    // 4. Müşteri admin rezervasyon endpoint'ine erişemez (403)
    const customerAdminAttempt = await getTenantBookingsRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings`,
        "GET",
        customer1Cookie
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(customerAdminAttempt.status).toBe(403);
  });

  it("7. Süresi dolan DEPOSIT_PENDING kayıtları ve idempotent /api/bookings/expire cron ucu güvenli çalışmalıdır", async () => {
    const prevCronSecret = process.env.INTERNAL_CRON_SECRET;
    process.env.INTERNAL_CRON_SECRET = "test-cron-secret-key-32-characters-long";

    try {
      // Kaptan 1 HOLD oluşturup DEPOSIT_PENDING (15 dk) durumuna geçirir
      const createRes = await postBookingRoute(
        makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
          pitchId: pitchAId,
          startTime: "2026-11-07T16:00:00.000Z", // TSİ 19:00
          endTime: "2026-11-07T17:00:00.000Z",
        })
      );
      expect(createRes.status).toBe(201);
      const bookingId = ((await createRes.json()) as { data: { booking: { id: string } } }).data
        .booking.id;

      // confirm-hold idempotent olmalı: 2 kez çağrıldığında yalnızca 1 DEPOSIT_PENDING geçiş kaydı oluşmalı
      const firstConfirm = await postConfirmHoldRoute(
        makeRequest(`http://localhost:3000/api/bookings/${bookingId}/confirm-hold`, "POST", customer1Cookie, {}),
        { params: Promise.resolve({ bookingId }) }
      );
      const secondConfirm = await postConfirmHoldRoute(
        makeRequest(`http://localhost:3000/api/bookings/${bookingId}/confirm-hold`, "POST", customer1Cookie, {}),
        { params: Promise.resolve({ bookingId }) }
      );
      expect(firstConfirm.status).toBe(200);
      expect(secondConfirm.status).toBe(200);
      const eventsBeforeExpire = await venueRepo.listBookingEvents(tenantAId, bookingId);
      expect(eventsBeforeExpire).toHaveLength(2); // HOLD -> HOLD + HOLD -> DEPOSIT_PENDING

      // Yetkisiz çağrılar reddedilmeli (oturumsuz 401, müşteri 403, yanlış tenant 403)
      const unauthExpire = await postExpireBookingsRoute(
        makeRequest("http://localhost:3000/api/bookings/expire", "POST", undefined, {})
      );
      expect(unauthExpire.status).toBe(401);

      const customerExpire = await postExpireBookingsRoute(
        makeRequest("http://localhost:3000/api/bookings/expire", "POST", customer1Cookie, {})
      );
      expect(customerExpire.status).toBe(403);

      const crossTenantExpire = await postExpireBookingsRoute(
        makeRequest("http://localhost:3000/api/bookings/expire", "POST", ownerBCookie, {
          tenantId: tenantAId,
        })
      );
      expect(crossTenantExpire.status).toBe(403);

      // 16 dakika ileri sar -> DEPOSIT_PENDING (15 dk) süresi doldu
      currentNow = new Date("2026-11-04T08:16:00.000Z");

      // Geçerli INTERNAL_CRON_SECRET Bearer ile ilk çağrı: 1 kayıt EXPIRED yapılır
      const cronReq1 = new Request("http://localhost:3000/api/bookings/expire", {
        method: "POST",
        headers: {
          authorization: "Bearer test-cron-secret-key-32-characters-long",
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      });
      const cronRes1 = await postExpireBookingsRoute(cronReq1);
      expect(cronRes1.status).toBe(200);
      const cronJson1 = (await cronRes1.json()) as {
        data: { expiredCount: number; expiredIds: string[] };
      };
      expect(cronJson1.data.expiredCount).toBe(1);
      expect(cronJson1.data.expiredIds).toEqual([bookingId]);

      // İkinci çağrı idempotent olmalı: 0 kayıt, yinelenen BookingEvent üretilmemeli
      const cronReq2 = new Request("http://localhost:3000/api/bookings/expire", {
        method: "POST",
        headers: {
          authorization: "Bearer test-cron-secret-key-32-characters-long",
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      });
      const cronRes2 = await postExpireBookingsRoute(cronReq2);
      expect(cronRes2.status).toBe(200);
      const cronJson2 = (await cronRes2.json()) as { data: { expiredCount: number } };
      expect(cronJson2.data.expiredCount).toBe(0);

      const eventsAfterExpire = await venueRepo.listBookingEvents(tenantAId, bookingId);
      expect(eventsAfterExpire).toHaveLength(3);
      expect(eventsAfterExpire[2]?.fromStatus).toBe("DEPOSIT_PENDING");
      expect(eventsAfterExpire[2]?.toStatus).toBe("EXPIRED");
    } finally {
      if (prevCronSecret === undefined) {
        delete process.env.INTERNAL_CRON_SECRET;
      } else {
        process.env.INTERNAL_CRON_SECRET = prevCronSecret;
      }
    }
  });

  it("8. NO_SHOW durum geçişi, müşteri fiyat manipülasyon koruması ve detay/geçmiş görünümü doğru çalışmalıdır", async () => {
    // İstemci sahte düşük fiyat (1 TL) gönderse bile sunucu gece tarifesini (2400 TL = 240000 kuruş) uygulamalı
    const tamperedRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-05T17:00:00.000Z", // TSİ 20:00 (Gece tarifesi)
        endTime: "2026-11-05T18:00:00.000Z",
        clientPriceInCents: 100,
      })
    );
    expect(tamperedRes.status).toBe(201);
    const created = ((await tamperedRes.json()) as {
      data: { booking: { id: string; totalPriceInCents: number; depositPriceInCents: number } };
    }).data.booking;
    expect(created.totalPriceInCents).toBe(240000);
    expect(created.depositPriceInCents).toBe(72000);

    // HOLD -> DEPOSIT_PENDING -> CONFIRMED -> NO_SHOW
    const confirmHoldRes = await postConfirmHoldRoute(
      makeRequest(`http://localhost:3000/api/bookings/${created.id}/confirm-hold`, "POST", customer1Cookie, {}),
      { params: Promise.resolve({ bookingId: created.id }) }
    );
    expect(confirmHoldRes.status).toBe(200);

    const confirmDepositRes = await patchTenantBookingStatusRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings/${created.id}/status`,
        "PATCH",
        staffACookie,
        { status: "CONFIRMED", reason: "Kapora banka havalesi doğrulandı" }
      ),
      { params: Promise.resolve({ tenantId: tenantAId, bookingId: created.id }) }
    );
    expect(confirmDepositRes.status).toBe(200);

    // Maç saatine ilerle ve NO_SHOW işaretle
    currentNow = new Date("2026-11-05T17:20:00.000Z");
    const noShowRes = await patchTenantBookingStatusRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/bookings/${created.id}/status`,
        "PATCH",
        staffACookie,
        { status: "NO_SHOW", reason: "Takım 20 dakika geçmesine rağmen sahaya gelmedi" }
      ),
      { params: Promise.resolve({ tenantId: tenantAId, bookingId: created.id }) }
    );
    expect(noShowRes.status).toBe(200);

    // Müşteri detay endpoint'inden tüm durum geçiş geçmişini görebilmeli (4 kayıt)
    const detailRes = await getBookingDetailRoute(
      makeRequest(`http://localhost:3000/api/bookings/${created.id}`, "GET", customer1Cookie),
      { params: Promise.resolve({ bookingId: created.id }) }
    );
    expect(detailRes.status).toBe(200);
    const detailJson = (await detailRes.json()) as {
      data: {
        booking: { status: string; canCancel: boolean };
        events: Array<{ fromStatus: string; toStatus: string; reason: string }>;
      };
    };
    expect(detailJson.data.booking.status).toBe("NO_SHOW");
    expect(detailJson.data.booking.canCancel).toBe(false);
    expect(detailJson.data.events.map((e) => e.toStatus)).toEqual([
      "HOLD",
      "DEPOSIT_PENDING",
      "CONFIRMED",
      "NO_SHOW",
    ]);

    // Geçmiş (history) kapsamında listelenmeli, aktif (active) listede olmamalı
    const activeList = await getCustomerBookingsRoute(
      makeRequest("http://localhost:3000/api/bookings?scope=active", "GET", customer1Cookie)
    );
    const activeIds = ((await activeList.json()) as { data: { bookings: Array<{ id: string }> } })
      .data.bookings.map((b) => b.id);
    expect(activeIds).not.toContain(created.id);

    const historyList = await getCustomerBookingsRoute(
      makeRequest("http://localhost:3000/api/bookings?scope=history", "GET", customer1Cookie)
    );
    const historyIds = ((await historyList.json()) as { data: { bookings: Array<{ id: string }> } })
      .data.bookings.map((b) => b.id);
    expect(historyIds).toContain(created.id);
  });
});
