import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DepositType, PitchType, TenantRole, UserSystemRole } from "@halisaha/database";
import {
  AuthService,
  DEV_SESSION_COOKIE_NAME,
  InMemoryAuthRepository,
  InMemoryRateLimiter,
  setAuthServiceForTesting,
} from "@/lib/auth";
import {
  InMemoryVenueRepository,
  VenueService,
  setVenueServiceForTesting,
} from "@/lib/venue";

import { GET as getProfileRoute, PATCH as patchProfileRoute } from "@/app/api/tenants/[tenantId]/profile/route";
import { POST as postBranchRoute } from "@/app/api/tenants/[tenantId]/branches/route";
import { PATCH as patchBranchRoute } from "@/app/api/tenants/[tenantId]/branches/[branchId]/route";
import { POST as postPitchRoute } from "@/app/api/tenants/[tenantId]/pitches/route";
import { PATCH as patchPitchRoute } from "@/app/api/tenants/[tenantId]/pitches/[pitchId]/route";
import { PUT as putOpeningHoursRoute } from "@/app/api/tenants/[tenantId]/opening-hours/route";
import { PUT as putPriceRulesRoute } from "@/app/api/tenants/[tenantId]/price-rules/route";
import { GET as getAdminCalendarRoute } from "@/app/api/tenants/[tenantId]/calendar/route";
import { POST as postBlackoutRoute } from "@/app/api/tenants/[tenantId]/blackouts/route";
import { DELETE as deleteBlackoutRoute } from "@/app/api/tenants/[tenantId]/blackouts/[blackoutId]/route";
import { GET as getPublicScheduleRoute } from "@/app/api/venues/[slug]/schedule/route";
import { POST as postBookingRoute } from "@/app/api/bookings/route";

describe("Faz 4 — İşletme, Saha, Takvim ve Fiyatlandırma Testleri", () => {
  let authRepo: InMemoryAuthRepository;
  let authService: AuthService;
  let venueRepo: InMemoryVenueRepository;
  let venueService: VenueService;

  let tenantAId: string;
  let tenantBId: string;
  let ownerACookie: string;
  let staffACookie: string;
  let ownerBCookie: string;
  let customerCookie: string;

  async function loginAndGetCookie(email: string, password: string): Promise<string> {
    const res = await authService.login(
      { email, password },
      { ipAddress: "127.0.0.1", userAgent: "Vitest", deviceName: "Test" }
    );
    if (res.status !== "AUTHENTICATED") {
      throw new Error("Test oturumu açılamadı");
    }
    return `${DEV_SESSION_COOKIE_NAME}=${res.rawSessionToken}`;
  }

  function makeJsonRequest(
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
    authRepo = new InMemoryAuthRepository();
    authService = new AuthService({
      repo: authRepo,
      rateLimiter: new InMemoryRateLimiter(),
    });
    setAuthServiceForTesting(authService);

    venueRepo = new InMemoryVenueRepository();
    venueService = new VenueService(venueRepo, () => new Date("2026-11-04T08:00:00.000Z"));
    setVenueServiceForTesting(venueService);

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
    });
    venueRepo.seedTenant({
      id: tenantBId,
      name: tB.name,
      slug: tB.slug,
      depositType: DepositType.PERCENTAGE,
      depositValue: 25,
    });

    const pass = "GuvenliSifre2026!";

    const ownerA = await authService.registerCustomer(
      {
        email: "owner-a@kadikoyspor.com",
        phone: "+905550000011",
        fullName: "Kemal Yönetici",
        password: pass,
        kvkkConsent: true,
        verificationChannel: "EMAIL",
      },
      { ipAddress: "198.51.100.1", userAgent: "Vitest", deviceName: "Test" }
    );
    await authRepo.upsertMembership({
      tenantId: tenantAId,
      userId: ownerA.userId,
      role: TenantRole.OWNER,
      isActive: true,
    });

    const staffA = await authService.registerCustomer(
      {
        email: "staff-a@kadikoyspor.com",
        phone: "+905550000012",
        fullName: "Mehmet Personel",
        password: pass,
        kvkkConsent: true,
        verificationChannel: "EMAIL",
      },
      { ipAddress: "198.51.100.2", userAgent: "Vitest", deviceName: "Test" }
    );
    await authRepo.upsertMembership({
      tenantId: tenantAId,
      userId: staffA.userId,
      role: TenantRole.STAFF,
      isActive: true,
    });

    const ownerB = await authService.registerCustomer(
      {
        email: "owner-b@besiktasarena.com",
        phone: "+905550000021",
        fullName: "Burak Yönetici",
        password: pass,
        kvkkConsent: true,
        verificationChannel: "EMAIL",
      },
      { ipAddress: "198.51.100.3", userAgent: "Vitest", deviceName: "Test" }
    );
    await authRepo.upsertMembership({
      tenantId: tenantBId,
      userId: ownerB.userId,
      role: TenantRole.OWNER,
      isActive: true,
    });

    await authService.registerCustomer(
      {
        email: "musteri@ornek.com",
        phone: "+905550000099",
        fullName: "Ahmet Kaptan",
        password: pass,
        kvkkConsent: true,
        verificationChannel: "EMAIL",
      },
      { ipAddress: "198.51.100.4", userAgent: "Vitest", deviceName: "Test" }
    );

    // E-posta doğrulamasını test kullanıcıları için işaretle
    for (const u of authRepo.users.values()) {
      u.isEmailVerified = true;
      u.systemRole = UserSystemRole.USER;
    }

    ownerACookie = await loginAndGetCookie("owner-a@kadikoyspor.com", pass);
    staffACookie = await loginAndGetCookie("staff-a@kadikoyspor.com", pass);
    ownerBCookie = await loginAndGetCookie("owner-b@besiktasarena.com", pass);
    customerCookie = await loginAndGetCookie("musteri@ornek.com", pass);
  });

  afterEach(() => {
    setAuthServiceForTesting(null);
    setVenueServiceForTesting(null);
  });

  it("1. İşletme profili, şube ve birden fazla saha (kapasite, özellik, fotoğraf, açıklama) yönetimini sağlamalı ve güvensiz görsel URL'lerini reddetmelidir", async () => {
    // İşletme profilini güncelle
    const patchRes = await patchProfileRoute(
      makeJsonRequest(`http://localhost:3000/api/tenants/${tenantAId}/profile`, "PATCH", ownerACookie, {
        description: "Moda sahilinde 2 sahalı modern spor kompleksi.",
        contactEmail: "iletisim@kadikoyspor.com",
        contactPhone: "+902165551122",
        city: "İstanbul",
        district: "Kadıköy",
        address: "Caferağa Mah. Moda Cad. No: 12",
        defaultSlotDurationMinutes: 60,
        defaultStartIntervalMinutes: 60,
        defaultBufferMinutes: 0,
      }),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(patchRes.status).toBe(200);

    // Şube ekle
    const branchRes = await postBranchRoute(
      makeJsonRequest(`http://localhost:3000/api/tenants/${tenantAId}/branches`, "POST", ownerACookie, {
        name: "Moda Merkez Şubesi",
        city: "İstanbul",
        district: "Kadıköy",
        address: "Moda Cad. No: 12",
        phone: "+902165551122",
      }),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(branchRes.status).toBe(201);
    const branchJson = (await branchRes.json()) as { data: { branch: { id: string } } };
    const branchId = branchJson.data.branch.id;

    // Saha 1 ve Saha 2 ekle
    const pitch1Res = await postPitchRoute(
      makeJsonRequest(`http://localhost:3000/api/tenants/${tenantAId}/pitches`, "POST", ownerACookie, {
        branchId,
        name: "Saha 1 (Açık)",
        description: "FIFA onaylı suni çim",
        dimensions: "30x50m",
        pitchType: PitchType.OUTDOOR_SYNTHETIC,
        capacity: 14,
        hasLighting: true,
        features: ["Duş", "Otopark", "LED Aydınlatma"],
        photoUrls: ["https://images.unsplash.com/photo-1529900748604-07564a03e7a6"],
      }),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(pitch1Res.status).toBe(201);

    const pitch2Res = await postPitchRoute(
      makeJsonRequest(`http://localhost:3000/api/tenants/${tenantAId}/pitches`, "POST", ownerACookie, {
        branchId,
        name: "Saha 2 (Kapalı)",
        pitchType: PitchType.INDOOR_SYNTHETIC,
        capacity: 16,
        hasLighting: true,
        features: ["Kapalı Çatı", "Kafeterya"],
      }),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(pitch2Res.status).toBe(201);

    // Güvensiz (XSS javascript:, SSRF localhost, cloud metadata 169.254.169.254, IPv6 [::1]) fotoğraf URL'leri reddedilmeli
    for (const badUrl of [
      "http://127.0.0.1:8080/internal-secret.png",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::1]/local.png",
      "javascript:alert(1)",
    ]) {
      const unsafePitchRes = await postPitchRoute(
        makeJsonRequest(`http://localhost:3000/api/tenants/${tenantAId}/pitches`, "POST", ownerACookie, {
          branchId,
          name: "Güvensiz Saha",
          photoUrls: [badUrl],
        }),
        { params: Promise.resolve({ tenantId: tenantAId }) }
      );
      expect(unsafePitchRes.status).toBe(400);
    }

    // Şube ve saha güncelleme + pasife alınan sahada rezervasyon engeli
    const p2Json = (await pitch2Res.json()) as { data: { pitch: { id: string } } };
    const updateBranchRes = await patchBranchRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/branches/${branchId}`,
        "PATCH",
        ownerACookie,
        { description: "Yenilenen soyunma odaları" }
      ),
      { params: Promise.resolve({ tenantId: tenantAId, branchId }) }
    );
    expect(updateBranchRes.status).toBe(200);

    const deactivatePitchRes = await patchPitchRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/pitches/${p2Json.data.pitch.id}`,
        "PATCH",
        ownerACookie,
        { isActive: false }
      ),
      { params: Promise.resolve({ tenantId: tenantAId, pitchId: p2Json.data.pitch.id }) }
    );
    expect(deactivatePitchRes.status).toBe(200);

    const inactiveBookingRes = await postBookingRoute(
      makeJsonRequest("http://localhost:3000/api/bookings", "POST", customerCookie, {
        pitchId: p2Json.data.pitch.id,
        startTime: "2026-11-06T18:00:00.000Z",
        endTime: "2026-11-06T19:00:00.000Z",
      })
    );
    expect(inactiveBookingRes.status).toBe(400);
  });

  it("2. KABUL KRİTERİ 1: 12:00–05:00 kuralını sunucuda doğrulamalı ve kapalı saatlerde API üzerinden rezervasyon açılmasını engellemelidir", async () => {
    const branch = await venueRepo.createBranch(tenantAId, {
      name: "Merkez",
      city: "İstanbul",
      district: "Kadıköy",
    });
    const pitch = await venueRepo.createPitch(tenantAId, {
      branchId: branch.id,
      name: "Saha 1",
      pitchType: PitchType.OUTDOOR_SYNTHETIC,
      capacity: 14,
      hasLighting: true,
      features: [],
      photoUrls: [],
      isActive: true,
    });
    await venueRepo.replacePriceRulesScope(tenantAId, null, [
      { dayOfWeek: null, startHour: 12, endHour: 5, priceInCents: 180000, isNightTariff: false },
    ]);

    // Admin 09:00 açılış saati tanımlamaya çalışırsa sunucu 400 ile reddetmeli
    const badHoursRes = await putOpeningHoursRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/opening-hours`,
        "PUT",
        ownerACookie,
        {
          pitchId: pitch.id,
          rules: [
            {
              dayOfWeek: 3, // Çarşamba
              openTime: "09:00",
              closeTime: "23:00",
              slotDurationMinutes: 60,
              startIntervalMinutes: 60,
              bufferDurationMinutes: 0,
              isClosed: false,
            },
          ],
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(badHoursRes.status).toBe(400);

    // Çarşamba gününü 14:00 - 03:00 arası açık, Perşembe gününü (dayOfWeek=4) tamamen kapalı yap
    const validHoursRes = await putOpeningHoursRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/opening-hours`,
        "PUT",
        ownerACookie,
        {
          pitchId: pitch.id,
          rules: [
            {
              dayOfWeek: 3,
              openTime: "14:00",
              closeTime: "03:00",
              slotDurationMinutes: 60,
              startIntervalMinutes: 60,
              bufferDurationMinutes: 0,
              isClosed: false,
            },
            {
              dayOfWeek: 4,
              openTime: "12:00",
              closeTime: "05:00",
              slotDurationMinutes: 60,
              startIntervalMinutes: 60,
              bufferDurationMinutes: 0,
              isClosed: true,
            },
          ],
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(validHoursRes.status).toBe(200);

    // Deneme A: 08:00 - 09:00 TSİ (UTC 05:00 - 06:00) platform genel kapalı saatinde API'den rezervasyon denemesi -> 400
    const closedPlatformRes = await postBookingRoute(
      makeJsonRequest("http://localhost:3000/api/bookings", "POST", customerCookie, {
        pitchId: pitch.id,
        startTime: "2026-11-04T05:00:00.000Z",
        endTime: "2026-11-04T06:00:00.000Z",
      })
    );
    expect(closedPlatformRes.status).toBe(400);
    const closedPlatformBody = (await closedPlatformRes.json()) as { error: { code: string } };
    expect(closedPlatformBody.error.code).toBe("OUTSIDE_OPERATING_HOURS");

    // Deneme B: Çarşamba 12:00 - 13:00 TSİ (UTC 09:00 - 10:00), saha 14:00'te açıldığı için reddedilmeli -> 400
    const beforePitchOpenRes = await postBookingRoute(
      makeJsonRequest("http://localhost:3000/api/bookings", "POST", customerCookie, {
        pitchId: pitch.id,
        startTime: "2026-11-04T09:00:00.000Z",
        endTime: "2026-11-04T10:00:00.000Z",
      })
    );
    expect(beforePitchOpenRes.status).toBe(400);

    // Deneme C: Perşembe (2026-11-05) kapalı gününde rezervasyon denemesi -> 400
    const closedDayRes = await postBookingRoute(
      makeJsonRequest("http://localhost:3000/api/bookings", "POST", customerCookie, {
        pitchId: pitch.id,
        startTime: "2026-11-05T15:00:00.000Z",
        endTime: "2026-11-05T16:00:00.000Z",
      })
    );
    expect(closedDayRes.status).toBe(400);
  });

  it("3. KABUL KRİTERİ 2: Özel kapalı zamanlar (Blackout) hem admin/müşteri takvimine yansımalı hem de API'de rezervasyonu engellemelidir", async () => {
    const branch = await venueRepo.createBranch(tenantAId, {
      name: "Merkez",
      city: "İstanbul",
      district: "Kadıköy",
    });
    const pitch = await venueRepo.createPitch(tenantAId, {
      branchId: branch.id,
      name: "Saha 1",
      pitchType: PitchType.OUTDOOR_SYNTHETIC,
      capacity: 14,
      hasLighting: true,
      features: [],
      photoUrls: [],
      isActive: true,
    });
    await venueRepo.replacePriceRulesScope(tenantAId, null, [
      { dayOfWeek: null, startHour: 12, endHour: 5, priceInCents: 180000, isNightTariff: false },
    ]);

    // Personel (STAFF) sahayı 2026-11-06 TSİ 19:00 - 21:00 (UTC 16:00 - 18:00) arası bakım için bloklar
    const createBlkRes = await postBlackoutRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/blackouts`,
        "POST",
        staffACookie,
        {
          pitchId: pitch.id,
          startDateTime: "2026-11-06T16:00:00.000Z",
          endDateTime: "2026-11-06T18:00:00.000Z",
          reason: "Aydınlatma direği bakımı",
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(createBlkRes.status).toBe(201);
    const blkJson = (await createBlkRes.json()) as { data: { blackout: { id: string } } };

    // Müşteri takvim sorgusunda 19:00 ve 20:00 slotları BLACKOUT olarak görünmeli ve kişisel admin detayı sızmamalı
    const pubRes = await getPublicScheduleRoute(
      new Request("http://localhost:3000/api/venues/kadikoy-spor/schedule?view=day&date=2026-11-06"),
      { params: Promise.resolve({ slug: "kadikoy-spor" }) }
    );
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as {
      data: {
        pitches: Array<{
          days: Array<{
            slots: Array<{
              localStartTime: string;
              status: string;
              isBookable: boolean;
              blackoutId?: string;
            }>;
          }>;
        }>;
      };
    };

    const slots = pubJson.data.pitches[0]!.days[0]!.slots;
    const slot19 = slots.find((s) => s.localStartTime === "19:00");
    const slot21 = slots.find((s) => s.localStartTime === "21:00");
    expect(slot19?.status).toBe("BLACKOUT");
    expect(slot19?.isBookable).toBe(false);
    expect(slot19?.blackoutId).toBeUndefined(); // Admin ID müşteriye sızmaz
    expect(slot21?.status).toBe("AVAILABLE");
    expect(slot21?.isBookable).toBe(true);

    // Admin haftalık görünüm (view=week) 7 günü döndürmeli
    const adminWeekRes = await getAdminCalendarRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/calendar?view=week&date=2026-11-06`,
        "GET",
        staffACookie
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(adminWeekRes.status).toBe(200);
    const adminWeekJson = (await adminWeekRes.json()) as {
      data: { pitches: Array<{ days: unknown[] }> };
    };
    expect(adminWeekJson.data.pitches[0]!.days).toHaveLength(7);

    // Müşteri bloklu 19:00 - 20:00 slotuna API'den rezervasyon açmaya çalışırsa 409 BLACKOUT_CONFLICT almalı
    const blockedBookingRes = await postBookingRoute(
      makeJsonRequest("http://localhost:3000/api/bookings", "POST", customerCookie, {
        pitchId: pitch.id,
        startTime: "2026-11-06T16:00:00.000Z",
        endTime: "2026-11-06T17:00:00.000Z",
      })
    );
    expect(blockedBookingRes.status).toBe(409);

    // Blokaj kaldırıldığında slot tekrar müsait olmalı
    const delRes = await deleteBlackoutRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/blackouts/${blkJson.data.blackout.id}`,
        "DELETE",
        staffACookie
      ),
      { params: Promise.resolve({ tenantId: tenantAId, blackoutId: blkJson.data.blackout.id }) }
    );
    expect(delRes.status).toBe(200);
  });

  it("4. KABUL KRİTERİ 3: İstemci sahte/düşük fiyat gönderse bile rezervasyon oluşturulurken fiyat sunucu tarafında kuruş olarak yeniden hesaplanmalıdır", async () => {
    const branch = await venueRepo.createBranch(tenantAId, {
      name: "Merkez",
      city: "İstanbul",
      district: "Kadıköy",
    });
    const pitchVip = await venueRepo.createPitch(tenantAId, {
      branchId: branch.id,
      name: "VIP Kapalı Saha",
      pitchType: PitchType.INDOOR_SYNTHETIC,
      capacity: 14,
      hasLighting: true,
      features: [],
      photoUrls: [],
      isActive: true,
    });

    // Genel fiyat kuralları + VIP saha gece tarifesi (2.500 TL = 250000 kuruş)
    const priceRes = await putPriceRulesRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/price-rules`,
        "PUT",
        ownerACookie,
        {
          pitchId: pitchVip.id,
          rules: [
            { dayOfWeek: null, startHour: 12, endHour: 18, priceInCents: 180000, isNightTariff: false },
            { dayOfWeek: null, startHour: 18, endHour: 5, priceInCents: 250000, isNightTariff: true },
          ],
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(priceRes.status).toBe(200);

    // İstemci 2500 TL'lik gece seansı (TSİ 21:00 - 22:00 => UTC 18:00 - 19:00) için
    // manipüle edilmiş clientPriceInCents: 100 (1 TL) ve clientDepositInCents: 1 gönderiyor!
    const bookingRes = await postBookingRoute(
      makeJsonRequest("http://localhost:3000/api/bookings", "POST", customerCookie, {
        pitchId: pitchVip.id,
        startTime: "2026-11-06T18:00:00.000Z",
        endTime: "2026-11-06T19:00:00.000Z",
        clientPriceInCents: 100,
        clientDepositInCents: 1,
      })
    );

    expect(bookingRes.status).toBe(201);
    const bookingJson = (await bookingRes.json()) as {
      data: {
        booking: {
          totalPriceInCents: number;
          depositPriceInCents: number;
          status: string;
        };
      };
    };

    // Sunucu istemci fiyatını tamamen yok sayıp 250.000 kuruş ve %30 kapora (75.000 kuruş) kaydetmiş olmalı!
    expect(bookingJson.data.booking.totalPriceInCents).toBe(250000);
    expect(bookingJson.data.booking.depositPriceInCents).toBe(75000);
    expect(bookingJson.data.booking.status).toBe("HOLD");

    // Aktif rezervasyon varken aynı saate manuel blokaj eklenmeye çalışılırsa 409 dönmeli
    const conflictBlackoutRes = await postBlackoutRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/blackouts`,
        "POST",
        ownerACookie,
        {
          pitchId: pitchVip.id,
          startDateTime: "2026-11-06T18:00:00.000Z",
          endDateTime: "2026-11-06T19:00:00.000Z",
          reason: "Aktif maçı ezme denemesi",
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(conflictBlackoutRes.status).toBe(409);
  });

  it("5. NEGATİF GÜVENLİK VE TENANT İZOLASYONU: İşletmeler arası erişim, personel yetki aşımı ve müşteri admin erişimi 403 ile reddedilmelidir", async () => {
    const branchB = await venueRepo.createBranch(tenantBId, {
      name: "Beşiktaş Merkez",
      city: "İstanbul",
      district: "Beşiktaş",
    });

    // İşletme A yöneticisi İşletme B'nin profilini okuyamaz (403)
    const crossReadRes = await getProfileRoute(
      makeJsonRequest(`http://localhost:3000/api/tenants/${tenantBId}/profile`, "GET", ownerACookie),
      { params: Promise.resolve({ tenantId: tenantBId }) }
    );
    expect(crossReadRes.status).toBe(403);

    // İşletme B yöneticisi İşletme A'nın profilini değiştiremez (403)
    const crossWriteRes = await patchProfileRoute(
      makeJsonRequest(`http://localhost:3000/api/tenants/${tenantAId}/profile`, "PATCH", ownerBCookie, {
        name: "Korsan İsim Değişikliği",
      }),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(crossWriteRes.status).toBe(403);

    // İşletme A yöneticisi kendi işletmesi altından İşletme B'nin şubesine (branchB.id) saha bağlayamaz (403)
    const crossBranchAttachRes = await postPitchRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/pitches`,
        "POST",
        ownerACookie,
        {
          branchId: branchB.id,
          name: "Çapraz Tenant Korsan Saha",
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(crossBranchAttachRes.status).toBe(403);

    // İşletme A Personeli (STAFF) işletme fiyatlarını veya saha ayarlarını değiştiremez (403)
    const staffPriceAttempt = await putPriceRulesRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/price-rules`,
        "PUT",
        staffACookie,
        {
          pitchId: null,
          rules: [{ dayOfWeek: null, startHour: 12, endHour: 5, priceInCents: 50000, isNightTariff: false }],
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(staffPriceAttempt.status).toBe(403);

    // Müşteri (CUSTOMER) admin takvimini görüntüleyemez ve saha bloklayamaz (403)
    const customerAdminCalAttempt = await getAdminCalendarRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/calendar?view=day&date=2026-11-06`,
        "GET",
        customerCookie
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(customerAdminCalAttempt.status).toBe(403);

    const customerBlackoutAttempt = await postBlackoutRoute(
      makeJsonRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/blackouts`,
        "POST",
        customerCookie,
        {
          pitchId: null,
          startDateTime: "2026-11-06T16:00:00.000Z",
          endDateTime: "2026-11-06T17:00:00.000Z",
          reason: "Yetkisiz bloklama",
        }
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(customerBlackoutAttempt.status).toBe(403);
  });
});
