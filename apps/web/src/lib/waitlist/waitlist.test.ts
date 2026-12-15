import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BookingStatus,
  DepositType,
  NotificationType,
  OfferStatus,
  PitchType,
  TenantRole,
  UserSystemRole,
  WaitlistStatus,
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
import {
  InMemoryPaymentRepository,
  MockHostedPaymentAdapter,
  PaymentAdapterRegistry,
  PaymentService,
  setPaymentServiceForTesting,
} from "@/lib/payment";
import {
  InMemoryWaitlistRepository,
  WaitlistService,
  setWaitlistServiceForTesting,
} from "@/lib/waitlist";

import { POST as postBookingRoute } from "@/app/api/bookings/route";
import { POST as postConfirmHoldRoute } from "@/app/api/bookings/[bookingId]/confirm-hold/route";
import { GET as getVenueScheduleRoute } from "@/app/api/venues/[slug]/schedule/route";
import { POST as postInitiatePaymentRoute } from "@/app/api/payments/initiate/route";
import { POST as postMockCompleteRoute } from "@/app/api/payments/mock-complete/route";
import { GET as getWaitlistRoute, POST as postWaitlistRoute } from "@/app/api/waitlist/route";
import { POST as postCancelWaitlistRoute } from "@/app/api/waitlist/[entryId]/cancel/route";
import { POST as postAcceptOfferRoute } from "@/app/api/waitlist/offers/[offerId]/accept/route";
import { POST as postRejectOfferRoute } from "@/app/api/waitlist/offers/[offerId]/reject/route";
import { POST as postProcessWaitlistRoute } from "@/app/api/waitlist/process/route";
import { GET as getTenantWaitlistRoute } from "@/app/api/tenants/[tenantId]/waitlist/route";
import { GET as getNotificationsRoute } from "@/app/api/notifications/route";
import { POST as postReadNotificationRoute } from "@/app/api/notifications/[notificationId]/read/route";

describe("Faz 7 — Revize Slot Bekleme Listesi, Atomik Teklif, Süre Aşımı ve İdempotency Testleri", () => {
  let currentNow: Date;
  let authRepo: InMemoryAuthRepository;
  let authService: AuthService;
  let venueRepo: InMemoryVenueRepository;
  let venueService: VenueService;
  let bookingService: BookingService;
  let paymentRepo: InMemoryPaymentRepository;
  let mockAdapter: MockHostedPaymentAdapter;
  let paymentService: PaymentService;
  let waitlistRepo: InMemoryWaitlistRepository;
  let waitlistService: WaitlistService;

  let tenantAId: string;
  let tenantBId: string;
  let pitchAId: string;

  let ownerACookie: string;
  let ownerBCookie: string;
  let customer1Cookie: string;
  let customer2Cookie: string;
  let customer3Cookie: string;
  let customer4Cookie: string;
  let customer5Cookie: string;

  const WEBHOOK_SECRET = "faz7-test-webhook-secret-32-chars-minimum";
  const CRON_SECRET = "faz7-test-cron-secret-32-chars-minimum";
  let prevCronSecret: string | undefined;

  const SLOT_DATE = "2026-12-10";
  const SLOT_START = "2026-12-10T17:00:00.000Z"; // TSİ 20:00
  const SLOT_END = "2026-12-10T18:00:00.000Z";   // TSİ 21:00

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
    body?: unknown,
    extraHeaders?: Record<string, string>
  ): Request {
    const headers: Record<string, string> = {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      ...extraHeaders,
    };
    if (cookie) headers["cookie"] = cookie;
    if (body !== undefined) headers["content-type"] = "application/json";

    return new Request(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : null,
    });
  }

  async function createDepositPendingSlotForCustomer1(): Promise<string> {
    const holdRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    expect(holdRes.status).toBe(201);
    const holdJson = (await holdRes.json()) as { data: { booking: { id: string } } };
    const bookingId = holdJson.data.booking.id;

    const confirmRes = await postConfirmHoldRoute(
      makeRequest(
        `http://localhost:3000/api/bookings/${bookingId}/confirm-hold`,
        "POST",
        customer1Cookie,
        {}
      ),
      { params: Promise.resolve({ bookingId }) }
    );
    expect(confirmRes.status).toBe(200);
    return bookingId;
  }

  beforeEach(async () => {
    currentNow = new Date("2026-12-08T10:00:00.000Z"); // TSİ 13:00
    prevCronSecret = process.env["INTERNAL_CRON_SECRET"];
    process.env["INTERNAL_CRON_SECRET"] = CRON_SECRET;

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

    paymentRepo = new InMemoryPaymentRepository(venueRepo);
    mockAdapter = new MockHostedPaymentAdapter(WEBHOOK_SECRET);
    const registry = new PaymentAdapterRegistry([mockAdapter]);
    paymentService = new PaymentService({
      paymentRepo,
      venueRepo,
      adapters: registry,
      clock: () => currentNow,
    });
    setPaymentServiceForTesting(paymentService);

    waitlistRepo = new InMemoryWaitlistRepository(venueRepo);
    waitlistService = new WaitlistService({
      waitlistRepo,
      venueRepo,
      clock: () => currentNow,
    });
    setWaitlistServiceForTesting(waitlistService);

    const tA = authRepo.seedTenant({ name: "Yıldız Spor Tesisleri", slug: "yildiz-spor" });
    const tB = authRepo.seedTenant({ name: "Anadolu Arena", slug: "anadolu-arena" });
    tenantAId = tA.id;
    tenantBId = tB.id;

    // Tenant A (15 dk kapora süresi, 10 dk bekleme listesi teklif süresi, %30 kapora)
    venueRepo.seedTenant({
      id: tenantAId,
      name: tA.name,
      slug: tA.slug,
      depositType: DepositType.PERCENTAGE,
      depositValue: 30,
      depositTimeLimitMinutes: 15,
      holdTimeLimitMinutes: 5,
      offerTimeLimitMinutes: 10,
      defaultSlotDurationMinutes: 60,
      defaultStartIntervalMinutes: 60,
      defaultBufferMinutes: 0,
    });

    const branchA = await venueRepo.createBranch(tenantAId, {
      name: "Kadıköy Şubesi",
      description: null,
      city: "İstanbul",
      district: "Kadıköy",
      address: "Fikirtepe",
      phone: null,
      email: null,
      isActive: true,
    });
    const pitchA = await venueRepo.createPitch(tenantAId, {
      branchId: branchA.id,
      name: "Saha 1",
      description: null,
      dimensions: "30x50m",
      pitchType: PitchType.OUTDOOR_SYNTHETIC,
      capacity: 14,
      hasLighting: true,
      features: ["Aydınlatma"],
      photoUrls: [],
      isActive: true,
    });
    pitchAId = pitchA.id;

    await venueRepo.replacePriceRulesScope(tenantAId, null, [
      { dayOfWeek: null, startHour: 12, endHour: 18, priceInCents: 160000, isNightTariff: false },
      { dayOfWeek: null, startHour: 18, endHour: 5, priceInCents: 200000, isNightTariff: true },
    ]);

    // Tenant B (izolasyon testi)
    venueRepo.seedTenant({
      id: tenantBId,
      name: tB.name,
      slug: tB.slug,
    });

    ownerACookie = await seedAuthenticatedUser({
      email: "owner-a@yildiz.test",
      phone: "+905551000001",
      fullName: "Yıldız Yönetici",
      membership: { tenantId: tenantAId, role: TenantRole.OWNER },
    });
    ownerBCookie = await seedAuthenticatedUser({
      email: "owner-b@anadolu.test",
      phone: "+905551000002",
      fullName: "Anadolu Yönetici",
      membership: { tenantId: tenantBId, role: TenantRole.OWNER },
    });
    customer1Cookie = await seedAuthenticatedUser({
      email: "takim1@test.com",
      phone: "+905552000001",
      fullName: "Takım 1 Kaptanı",
    });
    customer2Cookie = await seedAuthenticatedUser({
      email: "takim2@test.com",
      phone: "+905552000002",
      fullName: "Takım 2 Kaptanı",
    });
    customer3Cookie = await seedAuthenticatedUser({
      email: "takim3@test.com",
      phone: "+905552000003",
      fullName: "Takım 3 Kaptanı",
    });
    customer4Cookie = await seedAuthenticatedUser({
      email: "takim4@test.com",
      phone: "+905552000004",
      fullName: "Takım 4 Kaptanı",
    });
    customer5Cookie = await seedAuthenticatedUser({
      email: "takim5@test.com",
      phone: "+905552000005",
      fullName: "Takım 5 Kaptanı",
    });
  });

  afterEach(() => {
    if (prevCronSecret === undefined) {
      delete process.env["INTERNAL_CRON_SECRET"];
    } else {
      process.env["INTERNAL_CRON_SECRET"] = prevCronSecret;
    }
    setWaitlistServiceForTesting(null);
    setPaymentServiceForTesting(null);
    setBookingServiceForTesting(null);
    setVenueServiceForTesting(null);
    setAuthServiceForTesting(null);
  });

  it("1. Revize (DEPOSIT_PENDING) slota bekleme talebi, sıra numarası, mükerrer talep engeli ve maks. 3 kapasite kuralını uygulamalıdır", async () => {
    // Boş slota bekleme talebi bırakılamaz
    const emptySlotRes = await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer2Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    expect(emptySlotRes.status).toBe(409);

    // Müşteri 1 slotu DEPOSIT_PENDING (Revize) yapar
    await createDepositPendingSlotForCustomer1();

    // Müşteri 1 kendi slotuna bekleme talebi bırakamaz
    const ownRes = await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    expect(ownRes.status).toBe(409);
    const ownJson = (await ownRes.json()) as { error: { code: string } };
    expect(ownJson.error.code).toBe("OWN_BOOKING_FORBIDDEN");

    // Müşteri 2 aynı slota eşzamanlı 3 istek atsa bile yalnızca 1 kayıt oluşmalı (mükerrer talep engeli)
    const dupResponses = await Promise.all(
      [1, 2, 3].map(() =>
        postWaitlistRoute(
          makeRequest("http://localhost:3000/api/waitlist", "POST", customer2Cookie, {
            pitchId: pitchAId,
            startTime: SLOT_START,
            endTime: SLOT_END,
          })
        )
      )
    );
    const dupStatuses = dupResponses.map((r) => r.status).sort();
    expect(dupStatuses).toEqual([201, 409, 409]);

    // Müşteri 3 ve Müşteri 4 sıraya girer (sıra #2 ve #3)
    const join3 = await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer3Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    expect(join3.status).toBe(201);
    const join3Json = (await join3.json()) as {
      data: { entry: { queuePosition: number; activePosition: number } };
    };
    expect(join3Json.data.entry.queuePosition).toBe(2);
    expect(join3Json.data.entry.activePosition).toBe(2);

    const join4 = await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer4Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    expect(join4.status).toBe(201);
    const join4Json = (await join4.json()) as {
      data: { entry: { queuePosition: number; activePosition: number } };
    };
    expect(join4Json.data.entry.queuePosition).toBe(3);
    expect(join4Json.data.entry.activePosition).toBe(3);

    // 4. yedek (Müşteri 5) reddedilmeli (slot başına maks. 3)
    const join5 = await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer5Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    expect(join5.status).toBe(409);
    const join5Json = (await join5.json()) as { error: { code: string } };
    expect(join5Json.error.code).toBe("WAITLIST_FULL");

    // Public takvim bekleme sayısını (3/3, waitlistEligible=false) göstermeli
    const scheduleRes = await getVenueScheduleRoute(
      new Request(`http://localhost:3000/api/venues/yildiz-spor/schedule?date=${SLOT_DATE}&view=day`),
      { params: Promise.resolve({ slug: "yildiz-spor" }) }
    );
    expect(scheduleRes.status).toBe(200);
    const scheduleJson = (await scheduleRes.json()) as {
      data: {
        pitches: Array<{
          days: Array<{
            slots: Array<{
              startTimeUtc: string;
              waitlistCount?: number;
              waitlistEligible?: boolean;
            }>;
          }>;
        }>;
      };
    };
    const targetSlot = scheduleJson.data.pitches[0]!.days[0]!.slots.find(
      (s) => s.startTimeUtc === SLOT_START
    );
    expect(targetSlot?.waitlistCount).toBe(3);
    expect(targetSlot?.waitlistEligible).toBe(false);
  });

  it("2. KABUL KRİTERİ 1: İlk rezervasyon süresi dolunca aynı slot aynı anda iki takıma teklif edilmemeli, slot teklif süresince kilitlenmeli ve ilk müşteriye bildirim gitmelidir", async () => {
    const firstBookingId = await createDepositPendingSlotForCustomer1();

    // Müşteri 2 (#1) ve Müşteri 3 (#2) sıraya girer
    await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer2Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer3Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );

    // 16 dakika ileri sar (15 dakikalık kapora süresi doldu)
    currentNow = new Date(currentNow.getTime() + 16 * 60 * 1000);

    // 5 eşzamanlı worker çağrısı başlat — aynı slot kesinlikle iki takıma teklif edilmemeli!
    const concurrentRuns = await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        postProcessWaitlistRoute(
          makeRequest(
            "http://localhost:3000/api/waitlist/process",
            "POST",
            undefined,
            { tenantId: tenantAId },
            { authorization: `Bearer ${CRON_SECRET}` }
          )
        )
      )
    );
    for (const r of concurrentRuns) {
      expect(r.status).toBe(200);
    }

    // Toplam yalnızca 1 PENDING teklif oluşmalı
    const pendingOffers = Array.from(waitlistRepo.offers.values()).filter(
      (o) => o.status === OfferStatus.PENDING
    );
    expect(pendingOffers).toHaveLength(1);
    const activeOffer = pendingOffers[0]!;

    // İlk rezervasyon EXPIRED olmalı
    const firstBooking = venueRepo.bookings.get(firstBookingId);
    expect(firstBooking?.status).toBe(BookingStatus.EXPIRED);

    // İlk müşteriye süre aşımı/iptal bildirimi tekil olarak gönderilmiş olmalı
    const c1NotifRes = await getNotificationsRoute(
      makeRequest("http://localhost:3000/api/notifications", "GET", customer1Cookie)
    );
    const c1NotifJson = (await c1NotifRes.json()) as {
      data: { notifications: Array<{ id: string; type: string; isRead: boolean }> };
    };
    const expiredNotifs = c1NotifJson.data.notifications.filter(
      (n) => n.type === NotificationType.BOOKING_EXPIRED
    );
    expect(expiredNotifs).toHaveLength(1);

    // Bildirimi okundu işaretleme çalışmalı
    const readRes = await postReadNotificationRoute(
      makeRequest(
        `http://localhost:3000/api/notifications/${expiredNotifs[0]!.id}/read`,
        "POST",
        customer1Cookie
      ),
      { params: Promise.resolve({ notificationId: expiredNotifs[0]!.id }) }
    );
    expect(readRes.status).toBe(200);

    // Müşteri 2 teklifi görmeli; Müşteri 3 hala WAITING olmalı
    const c2WlRes = await getWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "GET", customer2Cookie)
    );
    const c2WlJson = (await c2WlRes.json()) as {
      data: {
        entries: Array<{
          status: string;
          latestOffer: { id: string; status: string; canRespond: boolean; expiresAt: string } | null;
        }>;
      };
    };
    expect(c2WlJson.data.entries[0]?.status).toBe(WaitlistStatus.OFFERED);
    expect(c2WlJson.data.entries[0]?.latestOffer?.id).toBe(activeOffer.id);
    expect(c2WlJson.data.entries[0]?.latestOffer?.canRespond).toBe(true);

    // Teklif süresince dışarıdan başka bir müşteri (Müşteri 4) aynı slotu doğrudan kapamamalı!
    const hijackRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer4Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    expect(hijackRes.status).toBe(409);
  });

  it("3. KABUL KRİTERİ 2: İlk teklif süresi bitince sıradaki takıma geçmeli, ret halinde sonraki takıma geçmeli ve kabul + kapora onayıyla rezervasyon o takıma kesin geçmelidir", async () => {
    await createDepositPendingSlotForCustomer1();

    // Müşteri 2 (#1), Müşteri 3 (#2), Müşteri 4 (#3) sıraya girer
    for (const cookie of [customer2Cookie, customer3Cookie, customer4Cookie]) {
      const r = await postWaitlistRoute(
        makeRequest("http://localhost:3000/api/waitlist", "POST", cookie, {
          pitchId: pitchAId,
          startTime: SLOT_START,
          endTime: SLOT_END,
        })
      );
      expect(r.status).toBe(201);
    }

    // 1) T + 16 dk: Müşteri 1'in süresi dolar -> Müşteri 2'ye 10 dk teklif gider
    currentNow = new Date(currentNow.getTime() + 16 * 60 * 1000);
    await postProcessWaitlistRoute(
      makeRequest(
        "http://localhost:3000/api/waitlist/process",
        "POST",
        undefined,
        { tenantId: tenantAId },
        { authorization: `Bearer ${CRON_SECRET}` }
      )
    );

    const c2List1 = (await (
      await getWaitlistRoute(makeRequest("http://localhost:3000/api/waitlist", "GET", customer2Cookie))
    ).json()) as { data: { entries: Array<{ latestOffer: { id: string } | null }> } };
    const offerForC2Id = c2List1.data.entries[0]!.latestOffer!.id;

    // 2) T + 27 dk (+11 dk daha): Müşteri 2'nin 10 dakikalık teklifi dolar -> Müşteri 3'e yeni teklif gider!
    currentNow = new Date(currentNow.getTime() + 11 * 60 * 1000);
    const advanceRes = await postProcessWaitlistRoute(
      makeRequest(
        "http://localhost:3000/api/waitlist/process",
        "POST",
        undefined,
        { tenantId: tenantAId },
        { authorization: `Bearer ${CRON_SECRET}` }
      )
    );
    expect(advanceRes.status).toBe(200);
    const advanceJson = (await advanceRes.json()) as {
      data: { expiredOffersCount: number; issuedOffersCount: number };
    };
    expect(advanceJson.data.expiredOffersCount).toBe(1);
    expect(advanceJson.data.issuedOffersCount).toBe(1);

    // Müşteri 2 süresi dolan teklifi kabul etmeye çalışırsa 409
    const lateAcceptC2 = await postAcceptOfferRoute(
      makeRequest(
        `http://localhost:3000/api/waitlist/offers/${offerForC2Id}/accept`,
        "POST",
        customer2Cookie
      ),
      { params: Promise.resolve({ offerId: offerForC2Id }) }
    );
    expect(lateAcceptC2.status).toBe(409);

    // 3) Müşteri 3 aktif teklifini REDDEDER -> Müşteri 4'e anında teklif gider!
    const c3List = (await (
      await getWaitlistRoute(makeRequest("http://localhost:3000/api/waitlist", "GET", customer3Cookie))
    ).json()) as { data: { entries: Array<{ latestOffer: { id: string } | null }> } };
    const offerForC3Id = c3List.data.entries[0]!.latestOffer!.id;

    const rejectC3 = await postRejectOfferRoute(
      makeRequest(
        `http://localhost:3000/api/waitlist/offers/${offerForC3Id}/reject`,
        "POST",
        customer3Cookie,
        { reason: "Kadro toplanamadı" }
      ),
      { params: Promise.resolve({ offerId: offerForC3Id }) }
    );
    expect(rejectC3.status).toBe(200);

    // 4) Müşteri 4 teklifi KABUL EDER ve kaporayı doğrulanmış webhook ile öder!
    const c4List = (await (
      await getWaitlistRoute(makeRequest("http://localhost:3000/api/waitlist", "GET", customer4Cookie))
    ).json()) as { data: { entries: Array<{ latestOffer: { id: string } | null }> } };
    const offerForC4Id = c4List.data.entries[0]!.latestOffer!.id;

    const acceptC4 = await postAcceptOfferRoute(
      makeRequest(
        `http://localhost:3000/api/waitlist/offers/${offerForC4Id}/accept`,
        "POST",
        customer4Cookie
      ),
      { params: Promise.resolve({ offerId: offerForC4Id }) }
    );
    expect(acceptC4.status).toBe(200);
    const acceptC4Json = (await acceptC4.json()) as { data: { bookingId: string } };
    const wonBookingId = acceptC4Json.data.bookingId;

    // Kapora başlat ve doğrulanmış webhook üzerinden öde
    const initPay = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer4Cookie, {
        bookingId: wonBookingId,
      })
    );
    expect(initPay.status).toBe(201);
    const initPayJson = (await initPay.json()) as { data: { attempt: { id: string } } };

    const completePay = await postMockCompleteRoute(
      makeRequest("http://localhost:3000/api/payments/mock-complete", "POST", customer4Cookie, {
        attemptId: initPayJson.data.attempt.id,
        outcome: "SUCCESS",
      })
    );
    expect(completePay.status).toBe(200);

    // Rezervasyon artık Müşteri 4 adına CONFIRMED olmalı!
    const wonBooking = venueRepo.bookings.get(wonBookingId);
    expect(wonBooking?.status).toBe(BookingStatus.CONFIRMED);
  });

  it("4. Teklif kabul edilip kapora ödenmezse sıradaki takıma geçmeli; asıl müşteri öderse bekleyen talepler kapatılmalıdır", async () => {
    // Senaryo A: Kabul sonrası kapora ödenmemesi -> sıradaki takıma devir
    await createDepositPendingSlotForCustomer1();
    await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer2Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer3Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );

    // Müşteri 1 süresi dolar -> Müşteri 2 teklif alır ve KABUL eder ama ödemez
    currentNow = new Date(currentNow.getTime() + 16 * 60 * 1000);
    await waitlistService.processWaitlistQueue(currentNow, tenantAId);

    const c2Offer = Array.from(waitlistRepo.offers.values()).find(
      (o) => o.status === OfferStatus.PENDING
    )!;
    const acceptC2 = await postAcceptOfferRoute(
      makeRequest(
        `http://localhost:3000/api/waitlist/offers/${c2Offer.id}/accept`,
        "POST",
        customer2Cookie
      ),
      { params: Promise.resolve({ offerId: c2Offer.id }) }
    );
    expect(acceptC2.status).toBe(200);
    const c2BookingId = ((await acceptC2.json()) as { data: { bookingId: string } }).data.bookingId;

    // 11 dakika daha geçer -> Müşteri 2 ödemediği için rezervasyonu EXPIRED olur ve Müşteri 3'e teklif gider!
    currentNow = new Date(currentNow.getTime() + 11 * 60 * 1000);
    await waitlistService.processWaitlistQueue(currentNow, tenantAId);

    expect(venueRepo.bookings.get(c2BookingId)?.status).toBe(BookingStatus.EXPIRED);
    const pendingOffersNow = Array.from(waitlistRepo.offers.values()).filter(
      (o) => o.status === OfferStatus.PENDING
    );
    expect(pendingOffersNow).toHaveLength(1);
    expect(pendingOffersNow[0]!.userId).not.toBe(c2Offer.userId);

    // Senaryo B: Yeni bir slotta asıl müşteri kapora ödeyerek CONFIRMED olursa bekleyen talepler kapanmalı
    const slot2Start = "2026-12-10T19:00:00.000Z"; // TSİ 22:00
    const slot2End = "2026-12-10T20:00:00.000Z";
    const hold2 = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: slot2Start,
        endTime: slot2End,
      })
    );
    const b2Id = ((await hold2.json()) as { data: { booking: { id: string } } }).data.booking.id;
    await postConfirmHoldRoute(
      makeRequest(`http://localhost:3000/api/bookings/${b2Id}/confirm-hold`, "POST", customer1Cookie, {}),
      { params: Promise.resolve({ bookingId: b2Id }) }
    );
    await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer4Cookie, {
        pitchId: pitchAId,
        startTime: slot2Start,
        endTime: slot2End,
      })
    );

    const init2 = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer1Cookie, {
        bookingId: b2Id,
      })
    );
    const att2Id = ((await init2.json()) as { data: { attempt: { id: string } } }).data.attempt.id;
    await postMockCompleteRoute(
      makeRequest("http://localhost:3000/api/payments/mock-complete", "POST", customer1Cookie, {
        attemptId: att2Id,
        outcome: "SUCCESS",
      })
    );

    const c4Entries = Array.from(waitlistRepo.entries.values()).filter(
      (e) => e.startTime.toISOString() === slot2Start
    );
    expect(c4Entries[0]?.status).toBe(WaitlistStatus.CANCELLED);
  });

  it("5. KABUL KRİTERİ 3: Worker yeniden başlasa (yarıda çökme) veya aynı job tekrar tekrar çalışsa süreç bozulmamalıdır", async () => {
    await createDepositPendingSlotForCustomer1();
    await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer2Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer3Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );

    // 16 dk sonra ilk worker yalnızca rezervasyonu EXPIRED yapıp teklif üretmeden çökmüş gibi simüle et
    currentNow = new Date(currentNow.getTime() + 16 * 60 * 1000);
    const rawExpired = await venueRepo.expireStaleBookings(currentNow, tenantAId);
    expect(rawExpired).toHaveLength(1);
    expect(waitlistRepo.offers.size).toBe(0);

    // Yeni worker örneği (yeniden başlatma) ayağa kalkar ve kuyruğu işler
    const restartedWorker = new WaitlistService({
      waitlistRepo,
      venueRepo,
      clock: () => currentNow,
    });
    setWaitlistServiceForTesting(restartedWorker);

    const firstRecovery = await restartedWorker.processWaitlistQueue(currentNow, tenantAId);
    expect(firstRecovery.issuedOffersCount).toBe(1);
    expect(waitlistRepo.offers.size).toBe(1);
    const notifCountAfterFirst = waitlistRepo.notifications.size;

    // Aynı job 5 kez tekrar çalıştırılır -> 0 yeni teklif, 0 mükerrer bildirim, durum bozulmaz
    for (let i = 0; i < 5; i++) {
      const repeat = await restartedWorker.processWaitlistQueue(currentNow, tenantAId);
      expect(repeat.issuedOffersCount).toBe(0);
      expect(repeat.expiredOffersCount).toBe(0);
    }
    expect(waitlistRepo.offers.size).toBe(1);
    expect(waitlistRepo.notifications.size).toBe(notifCountAfterFirst);
  });

  it("6. NEGATİF GÜVENLİK & TENANT İZOLASYONU: Admin bekleme listesi görünümü, çapraz tenant engeli ve başkasının teklifine müdahale 403 olmalıdır", async () => {
    await createDepositPendingSlotForCustomer1();

    const join2 = await postWaitlistRoute(
      makeRequest("http://localhost:3000/api/waitlist", "POST", customer2Cookie, {
        pitchId: pitchAId,
        startTime: SLOT_START,
        endTime: SLOT_END,
      })
    );
    const entry2Id = ((await join2.json()) as { data: { entry: { id: string } } }).data.entry.id;

    // Müşteri 3, Müşteri 2'nin bekleme kaydını iptal edemez (403)
    const crossCancel = await postCancelWaitlistRoute(
      makeRequest(
        `http://localhost:3000/api/waitlist/${entry2Id}/cancel`,
        "POST",
        customer3Cookie,
        {}
      ),
      { params: Promise.resolve({ entryId: entry2Id }) }
    );
    expect(crossCancel.status).toBe(403);

    // Süre dolsun -> Müşteri 2'ye teklif gitsin
    currentNow = new Date(currentNow.getTime() + 16 * 60 * 1000);
    await waitlistService.processWaitlistQueue(currentNow, tenantAId);
    const offer2Id = Array.from(waitlistRepo.offers.values())[0]!.id;

    // Müşteri 3, Müşteri 2'nin teklifini kabul veya reddedemez (403)
    const crossAccept = await postAcceptOfferRoute(
      makeRequest(
        `http://localhost:3000/api/waitlist/offers/${offer2Id}/accept`,
        "POST",
        customer3Cookie
      ),
      { params: Promise.resolve({ offerId: offer2Id }) }
    );
    expect(crossAccept.status).toBe(403);

    const crossReject = await postRejectOfferRoute(
      makeRequest(
        `http://localhost:3000/api/waitlist/offers/${offer2Id}/reject`,
        "POST",
        customer3Cookie,
        { reason: "Saldırı denemesi" }
      ),
      { params: Promise.resolve({ offerId: offer2Id }) }
    );
    expect(crossReject.status).toBe(403);

    // İşletme A yöneticisi kendi bekleme listesini müşteri adıyla birlikte görür (200)
    const ownerAList = await getTenantWaitlistRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/waitlist?date=${SLOT_DATE}`,
        "GET",
        ownerACookie
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(ownerAList.status).toBe(200);
    const ownerAJson = (await ownerAList.json()) as {
      data: { entries: Array<{ userFullName?: string; status: string; latestOffer: { id: string } | null }> };
    };
    expect(ownerAJson.data.entries).toHaveLength(1);
    expect(ownerAJson.data.entries[0]?.userFullName).toBe("Takım 2 Kaptanı");
    expect(ownerAJson.data.entries[0]?.latestOffer?.id).toBe(offer2Id);

    // İşletme B yöneticisi İşletme A bekleme listesine erişemez (403)
    const crossTenantAdmin = await getTenantWaitlistRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/waitlist`,
        "GET",
        ownerBCookie
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(crossTenantAdmin.status).toBe(403);

    // Müşteri işletme admin bekleme listesine erişemez (403)
    const customerAsAdmin = await getTenantWaitlistRoute(
      makeRequest(
        `http://localhost:3000/api/tenants/${tenantAId}/waitlist`,
        "GET",
        customer2Cookie
      ),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(customerAsAdmin.status).toBe(403);

    // Yanlış cron secret ile worker ucu çağrılamaz (401)
    const badCron = await postProcessWaitlistRoute(
      makeRequest(
        "http://localhost:3000/api/waitlist/process",
        "POST",
        undefined,
        { tenantId: tenantAId },
        { authorization: "Bearer yanlis-secret" }
      )
    );
    expect(badCron.status).toBe(401);
  });
});
