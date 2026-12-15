import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BookingStatus,
  DepositType,
  PaymentStatus,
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
import {
  InMemoryPaymentRepository,
  MockHostedPaymentAdapter,
  PaymentAdapterRegistry,
  PaymentService,
  setPaymentServiceForTesting,
} from "@/lib/payment";

import { GET as getAvailabilityRoute } from "@/app/api/availability/route";
import { POST as postBookingRoute } from "@/app/api/bookings/route";
import { PATCH as patchTenantProfileRoute } from "@/app/api/tenants/[tenantId]/profile/route";
import { GET as getCustomerPaymentsRoute } from "@/app/api/payments/route";
import { POST as postInitiatePaymentRoute } from "@/app/api/payments/initiate/route";
import { GET as getBookingReceiptRoute } from "@/app/api/payments/bookings/[bookingId]/receipt/route";
import { POST as postRefundDepositRoute } from "@/app/api/payments/bookings/[bookingId]/refund/route";
import { POST as postWebhookRoute } from "@/app/api/payments/webhooks/[provider]/route";
import { POST as postMockCompleteRoute } from "@/app/api/payments/mock-complete/route";
import { POST as postExpirePaymentsRoute } from "@/app/api/payments/expire/route";
import { POST as postReconcilePaymentsRoute } from "@/app/api/payments/reconcile/route";
import { GET as getTenantPaymentsRoute } from "@/app/api/tenants/[tenantId]/payments/route";

describe("Faz 6 — Kapora, Ödeme, Webhook Idempotency, Süre Aşımı ve Uzlaştırma Testleri", () => {
  let currentNow: Date;
  let authRepo: InMemoryAuthRepository;
  let authService: AuthService;
  let venueRepo: InMemoryVenueRepository;
  let venueService: VenueService;
  let bookingService: BookingService;
  let paymentRepo: InMemoryPaymentRepository;
  let mockAdapter: MockHostedPaymentAdapter;
  let paymentService: PaymentService;

  let tenantAId: string;
  let tenantBId: string;
  let pitchAId: string;

  let ownerACookie: string;
  let ownerBCookie: string;
  let customer1Cookie: string;
  let customer2Cookie: string;

  const WEBHOOK_SECRET = "faz6-test-webhook-secret-32-chars-minimum";
  const CRON_SECRET = "faz6-test-cron-secret-32-chars-minimum";
  let prevCronSecret: string | undefined;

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
    prevCronSecret = process.env["INTERNAL_CRON_SECRET"];
    process.env["INTERNAL_CRON_SECRET"] = CRON_SECRET;

    currentNow = new Date("2026-11-04T08:00:00.000Z"); // 4 Kasım TSİ 11:00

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
      depositType: DepositType.FIXED,
      depositValue: 50000,
      holdTimeLimitMinutes: 5,
      depositTimeLimitMinutes: 20,
    });

    const branchA = await venueRepo.createBranch(tenantAId, {
      name: "Moda Merkez",
      city: "İstanbul",
      district: "Kadıköy",
    });
    const pitchA = await venueRepo.createPitch(tenantAId, {
      branchId: branchA.id,
      name: "Saha 1",
      pitchType: PitchType.OUTDOOR_SYNTHETIC,
      capacity: 14,
      hasLighting: true,
      features: ["Duş"],
      photoUrls: [],
      isActive: true,
    });
    pitchAId = pitchA.id;

    await venueRepo.replacePriceRulesScope(tenantAId, null, [
      { dayOfWeek: null, startHour: 12, endHour: 18, priceInCents: 180000, isNightTariff: false },
      { dayOfWeek: null, startHour: 18, endHour: 5, priceInCents: 240000, isNightTariff: true },
    ]);

    ownerACookie = await seedAuthenticatedUser({
      email: "owner-a@kadikoyspor.com",
      phone: "+905552000001",
      fullName: "Kemal Yönetici",
      membership: { tenantId: tenantAId, role: TenantRole.OWNER },
    });

    ownerBCookie = await seedAuthenticatedUser({
      email: "owner-b@besiktasarena.com",
      phone: "+905552000002",
      fullName: "Burak Yönetici",
      membership: { tenantId: tenantBId, role: TenantRole.OWNER },
    });

    customer1Cookie = await seedAuthenticatedUser({
      email: "kaptan1@ornek.com",
      phone: "+905552000011",
      fullName: "Ahmet Kaptan",
    });

    customer2Cookie = await seedAuthenticatedUser({
      email: "kaptan2@ornek.com",
      phone: "+905552000012",
      fullName: "Selim Kaptan",
    });
  });

  afterEach(() => {
    setPaymentServiceForTesting(null);
    setBookingServiceForTesting(null);
    setVenueServiceForTesting(null);
    setAuthServiceForTesting(null);
    if (prevCronSecret === undefined) {
      delete process.env["INTERNAL_CRON_SECRET"];
    } else {
      process.env["INTERNAL_CRON_SECRET"] = prevCronSecret;
    }
  });

  it("1. İşletme kapora tutar/süre ayarları, Hosted Checkout başlatma, idempotencyKey ve PCI-DSS kart verisi engeli çalışmalıdır", async () => {
    // İşletme A yöneticisi sabit 600 TL kapora ve 20 dk kapora son ödeme süresi ayarlasın
    const profRes = await patchTenantProfileRoute(
      makeRequest(`http://localhost:3000/api/tenants/${tenantAId}/profile`, "PATCH", ownerACookie, {
        depositType: "FIXED",
        depositValue: 60000,
        depositTimeLimitMinutes: 20,
        holdTimeLimitMinutes: 6,
      }),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(profRes.status).toBe(200);

    // Kaptan 1 HOLD oluşturur (6 Kasım TSİ 20:00 - 21:00 => UTC 17:00 - 18:00, gece 2400 TL, sabit kapora 600 TL)
    const holdRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-06T17:00:00.000Z",
        endTime: "2026-11-06T18:00:00.000Z",
      })
    );
    expect(holdRes.status).toBe(201);
    const bookingId = ((await holdRes.json()) as { data: { booking: { id: string } } }).data.booking
      .id;

    // PCI-DSS Koruması: İstek içinde ham kart bilgisi gönderilirse 400 CARD_DATA_FORBIDDEN dönmeli
    const cardLeakRes = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer1Cookie, {
        bookingId,
        cardNumber: "4111111111111111",
        cvv: "123",
      })
    );
    expect(cardLeakRes.status).toBe(400);
    const cardLeakErr = (await cardLeakRes.json()) as { error: { code: string } };
    expect(cardLeakErr.error.code).toBe("CARD_DATA_FORBIDDEN");

    // Geçerli Hosted Checkout başlatma (aynı idempotencyKey ile 2 kez çağrılınca aynı oturum dönmeli)
    const initRes1 = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer1Cookie, {
        bookingId,
        idempotencyKey: "client-idem-key-0001",
      })
    );
    expect(initRes1.status).toBe(201);
    const initJson1 = (await initRes1.json()) as {
      data: {
        checkoutUrl: string;
        deposit: { amountInCents: number; status: string };
        attempt: { id: string; providerTxId: string };
      };
    };
    expect(initJson1.data.checkoutUrl).toContain("/odeme/checkout?");
    expect(initJson1.data.deposit.amountInCents).toBe(60000);
    expect(initJson1.data.deposit.status).toBe("PENDING");

    const initRes2 = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer1Cookie, {
        bookingId,
        idempotencyKey: "client-idem-key-0001",
      })
    );
    expect(initRes2.status).toBe(201);
    const initJson2 = (await initRes2.json()) as {
      data: { attempt: { id: string } };
    };
    expect(initJson2.data.attempt.id).toBe(initJson1.data.attempt.id);

    // Rezervasyon henüz ödeme doğrulanmadığı için DEPOSIT_PENDING kalmalıdır (CONFIRMED olamaz)
    const receiptBefore = await getBookingReceiptRoute(
      makeRequest(
        `http://localhost:3000/api/payments/bookings/${bookingId}/receipt`,
        "GET",
        customer1Cookie
      ),
      { params: Promise.resolve({ bookingId }) }
    );
    const receiptBeforeJson = (await receiptBefore.json()) as {
      data: { receipt: { bookingStatus: string; deposit: { status: string } } };
    };
    expect(receiptBeforeJson.data.receipt.bookingStatus).toBe("DEPOSIT_PENDING");
    expect(receiptBeforeJson.data.receipt.deposit.status).toBe("PENDING");
  });

  it("2. KABUL KRİTERİ 1 & 2 (Webhook Güvenliği ve Idempotency): İmzasız/eski/sahte tutarlı webhook reddedilmeli; geçerli webhook 5 kez eşzamanlı gelse de tek kez kesinleştirme yapmalıdır", async () => {
    const holdRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-07T17:00:00.000Z", // TSİ 20:00 -> 2400 TL, %30 kapora = 720 TL (72000 kr)
        endTime: "2026-11-07T18:00:00.000Z",
      })
    );
    const bookingId = ((await holdRes.json()) as { data: { booking: { id: string } } }).data.booking
      .id;

    const initRes = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer1Cookie, {
        bookingId,
      })
    );
    const { attempt } = ((await initRes.json()) as {
      data: { attempt: { id: string; providerTxId: string; amountInCents: number } };
    }).data;

    const validPayload = JSON.stringify({
      eventId: "evt_success_001",
      eventType: "payment.succeeded",
      providerTxId: attempt.providerTxId,
      attemptId: attempt.id,
      amountInCents: attempt.amountInCents,
      occurredAt: currentNow.toISOString(),
    });

    // 1) Geçersiz imza -> 401
    const badSigRes = await postWebhookRoute(
      new Request("http://localhost:3000/api/payments/webhooks/mock", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-payment-provider": "mock",
          "x-payment-timestamp": String(Math.floor(currentNow.getTime() / 1000)),
          "x-payment-signature": "0000000000000000000000000000000000000000000000000000000000000000",
        },
        body: validPayload,
      }),
      { params: Promise.resolve({ provider: "mock" }) }
    );
    expect(badSigRes.status).toBe(401);

    // 2) Süresi geçmiş zaman damgası (10 dk eski replay saldırısı) -> 401
    const staleTime = new Date(currentNow.getTime() - 10 * 60 * 1000);
    const staleSigned = mockAdapter.signWebhook(validPayload, staleTime);
    const replayRes = await postWebhookRoute(
      new Request("http://localhost:3000/api/payments/webhooks/mock", {
        method: "POST",
        headers: staleSigned.headers,
        body: validPayload,
      }),
      { params: Promise.resolve({ provider: "mock" }) }
    );
    expect(replayRes.status).toBe(401);

    // 3) Eksik/manipüle edilmiş tutar -> 400 PAYMENT_AMOUNT_MISMATCH
    const tamperedAmountPayload = JSON.stringify({
      eventId: "evt_tampered_amount",
      eventType: "payment.succeeded",
      providerTxId: attempt.providerTxId,
      attemptId: attempt.id,
      amountInCents: 100, // 1 TL sahte tutar!
    });
    const tamperedSigned = mockAdapter.signWebhook(tamperedAmountPayload, currentNow);
    const tamperedRes = await postWebhookRoute(
      new Request("http://localhost:3000/api/payments/webhooks/mock", {
        method: "POST",
        headers: tamperedSigned.headers,
        body: tamperedAmountPayload,
      }),
      { params: Promise.resolve({ provider: "mock" }) }
    );
    expect(tamperedRes.status).toBe(400);

    // Henüz geçerli webhook gelmedi -> rezervasyon kesinlikle CONFIRMED OLMAMALI!
    expect(venueRepo.bookings.get(bookingId)?.status).toBe(BookingStatus.DEPOSIT_PENDING);

    // 4) Geçerli imzalı webhook 5 kez EŞZAMANLI (Promise.all) gönderilsin -> yalnız 1 kez işlenmeli!
    const validSigned = mockAdapter.signWebhook(validPayload, currentNow);
    const concurrentWebhooks = await Promise.all(
      Array.from({ length: 5 }, () =>
        postWebhookRoute(
          new Request("http://localhost:3000/api/payments/webhooks/mock", {
            method: "POST",
            headers: new Headers(validSigned.headers),
            body: validPayload,
          }),
          { params: Promise.resolve({ provider: "mock" }) }
        )
      )
    );

    const parsedResults = await Promise.all(
      concurrentWebhooks.map(
        async (res) =>
          ({
            status: res.status,
            body: (await res.json()) as {
              data: { alreadyProcessed: boolean; outcome: string; bookingStatus: string };
            },
          })
      )
    );

    expect(parsedResults.every((r) => r.status === 200)).toBe(true);
    expect(parsedResults.filter((r) => !r.body.data.alreadyProcessed)).toHaveLength(1);
    expect(parsedResults.filter((r) => r.body.data.alreadyProcessed)).toHaveLength(4);

    // Rezervasyon CONFIRMED, kapora SUCCESS, makbuz üretilmiş ve tek bir CONFIRMED BookingEvent yazılmış olmalı
    expect(venueRepo.bookings.get(bookingId)?.status).toBe(BookingStatus.CONFIRMED);
    const deposit = await paymentRepo.getDepositByBookingId(bookingId);
    expect(deposit?.status).toBe(PaymentStatus.SUCCESS);
    expect(deposit?.receiptNumber).toMatch(/^MKB-/);

    const events = await venueRepo.listBookingEvents(tenantAId, bookingId);
    expect(events.filter((e) => e.toStatus === BookingStatus.CONFIRMED)).toHaveLength(1);
  });

  it("3. KABUL KRİTERİ 3 (Başarısız Ödeme & Süre Aşımı): Ödeme başarısızsa kapora süresi dolduğunda rezervasyon atomik iptal/EXPIRED edilip slot yeniden müsait olmalıdır", async () => {
    const holdRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-08T16:00:00.000Z", // TSİ 19:00
        endTime: "2026-11-08T17:00:00.000Z",
      })
    );
    const bookingId = ((await holdRes.json()) as { data: { booking: { id: string } } }).data.booking
      .id;

    const initRes = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer1Cookie, {
        bookingId,
      })
    );
    const { attempt } = ((await initRes.json()) as { data: { attempt: { id: string } } }).data;

    // Sandbox hosted checkout üzerinden başarısız ödeme simüle et
    const failRes = await postMockCompleteRoute(
      makeRequest("http://localhost:3000/api/payments/mock-complete", "POST", customer1Cookie, {
        attemptId: attempt.id,
        outcome: "FAILED",
        failureReason: "Yetersiz kart limiti",
      })
    );
    expect(failRes.status).toBe(200);
    expect((await paymentRepo.getAttemptById(attempt.id))?.status).toBe(PaymentStatus.FAILED);
    // Süre henüz dolmadığı için rezervasyon hâlâ DEPOSIT_PENDING (tekrar ödeme denemesi şansı)
    expect(venueRepo.bookings.get(bookingId)?.status).toBe(BookingStatus.DEPOSIT_PENDING);

    // 16 dakika ileri sar (15 dk kapora süresi doldu)
    currentNow = new Date("2026-11-04T08:16:00.000Z");

    // Kuyruk/cron süre aşımı işini çalıştır (idempotent)
    const expireRes1 = await postExpirePaymentsRoute(
      new Request("http://localhost:3000/api/payments/expire", {
        method: "POST",
        headers: {
          authorization: `Bearer ${CRON_SECRET}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      })
    );
    expect(expireRes1.status).toBe(200);
    const expireJson1 = (await expireRes1.json()) as {
      data: { expiredCount: number; expiredBookingIds: string[] };
    };
    expect(expireJson1.data.expiredCount).toBe(1);
    expect(expireJson1.data.expiredBookingIds).toEqual([bookingId]);

    expect(venueRepo.bookings.get(bookingId)?.status).toBe(BookingStatus.EXPIRED);
    expect((await paymentRepo.getDepositByBookingId(bookingId))?.status).toBe(PaymentStatus.FAILED);

    // Slot artık müsait olmalı ve Kaptan 2 tarafından alınabilmelidir
    const availRes = await getAvailabilityRoute(
      new Request("http://localhost:3000/api/availability?slug=kadikoy-spor&date=2026-11-08")
    );
    const slots = ((await availRes.json()) as {
      data: { availableSlots: Array<{ localStartTime: string }> };
    }).data.availableSlots;
    expect(slots.some((s) => s.localStartTime === "19:00")).toBe(true);

    const customer2Res = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer2Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-08T16:00:00.000Z",
        endTime: "2026-11-08T17:00:00.000Z",
      })
    );
    expect(customer2Res.status).toBe(201);
  });

  it("4. Günlük uzlaştırma (reconciliation) kaçırılan webhook'u kesinleştirmeli ve geç ödeme çakışmasını (LATE_PAYMENT_CONFLICT) slotu bozmadan raporlamalıdır", async () => {
    // Senaryo A: Webhook kaçırıldı ama sağlayıcıda ödeme SUCCESS
    const b1Res = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-09T15:00:00.000Z",
        endTime: "2026-11-09T16:00:00.000Z",
      })
    );
    const b1Id = ((await b1Res.json()) as { data: { booking: { id: string } } }).data.booking.id;
    const init1 = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer1Cookie, {
        bookingId: b1Id,
      })
    );
    const tx1 = ((await init1.json()) as { data: { attempt: { providerTxId: string } } }).data
      .attempt.providerTxId;

    // Sağlayıcı tarafında başarılı oldu fakat webhook bize ulaşmadı!
    mockAdapter.setMockTransactionStatus(tx1, "SUCCESS", { paidAt: currentNow });

    // Senaryo B: Ödeme süresi dolup EXPIRED olmuş bir rezervasyona geç ödeme yansıması
    const b2Res = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer2Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-09T16:00:00.000Z",
        endTime: "2026-11-09T17:00:00.000Z",
      })
    );
    const b2Id = ((await b2Res.json()) as { data: { booking: { id: string } } }).data.booking.id;
    const init2 = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer2Cookie, {
        bookingId: b2Id,
      })
    );
    const tx2 = ((await init2.json()) as { data: { attempt: { providerTxId: string } } }).data
      .attempt.providerTxId;

    // b2'yi EXPIRED yap (süre dolmuş gibi) ama attempt'i sağlayıcıda geç SUCCESS olsun
    await venueRepo.transitionBookingStatusAtomic({
      bookingId: b2Id,
      toStatus: BookingStatus.EXPIRED,
      actorId: null,
      reason: "Test için süre aşımı",
      now: currentNow,
      holdExpiresAt: null,
      depositExpiresAt: null,
    });
    mockAdapter.setMockTransactionStatus(tx2, "SUCCESS", { paidAt: currentNow });

    // İşletme A yöneticisi uzlaştırmayı çalıştırır
    const recRes = await postReconcilePaymentsRoute(
      makeRequest("http://localhost:3000/api/payments/reconcile", "POST", ownerACookie, {
        tenantId: tenantAId,
        sinceHours: 24,
      })
    );
    expect(recRes.status).toBe(200);
    const recJson = (await recRes.json()) as {
      data: {
        checkedCount: number;
        confirmedCount: number;
        discrepancies: Array<{ bookingId: string; type: string }>;
      };
    };

    expect(recJson.data.checkedCount).toBe(2);
    expect(recJson.data.confirmedCount).toBe(1);
    expect(venueRepo.bookings.get(b1Id)?.status).toBe(BookingStatus.CONFIRMED);
    // b2 kesinlikle tekrar CONFIRMED yapılmamalı, LATE_PAYMENT_CONFLICT raporlanmalıdır!
    expect(venueRepo.bookings.get(b2Id)?.status).toBe(BookingStatus.EXPIRED);
    expect(recJson.data.discrepancies).toHaveLength(1);
    expect(recJson.data.discrepancies[0]?.bookingId).toBe(b2Id);
    expect(recJson.data.discrepancies[0]?.type).toBe("LATE_PAYMENT_CONFLICT");
  });

  it("5. Makbuz, ödeme geçmişi, maç öncesi iade ve maç günü müşteri iade engeli çalışmalıdır", async () => {
    const holdRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-08T17:00:00.000Z", // 8 Kasım TSİ 20:00 (2400 TL, kapora 720 TL)
        endTime: "2026-11-08T18:00:00.000Z",
      })
    );
    const bookingId = ((await holdRes.json()) as { data: { booking: { id: string } } }).data.booking
      .id;

    const initRes = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer1Cookie, {
        bookingId,
      })
    );
    const { attempt } = ((await initRes.json()) as { data: { attempt: { id: string } } }).data;

    const completeRes = await postMockCompleteRoute(
      makeRequest("http://localhost:3000/api/payments/mock-complete", "POST", customer1Cookie, {
        attemptId: attempt.id,
        outcome: "SUCCESS",
      })
    );
    expect(completeRes.status).toBe(200);

    // Ödeme geçmişinde makbuz ve kalan bakiye (2400 - 720 = 1680 TL = 168000 kr) görünmeli
    const historyRes = await getCustomerPaymentsRoute(
      makeRequest("http://localhost:3000/api/payments", "GET", customer1Cookie)
    );
    expect(historyRes.status).toBe(200);
    const historyJson = (await historyRes.json()) as {
      data: {
        payments: Array<{
          bookingId: string;
          remainingBalanceInCents: number;
          deposit: { receiptNumber: string | null };
        }>;
      };
    };
    const item = historyJson.data.payments.find((p) => p.bookingId === bookingId);
    expect(item?.remainingBalanceInCents).toBe(168000);
    expect(item?.deposit.receiptNumber).toMatch(/^MKB-/);

    // Maç gününe sar (8 Kasım TSİ 12:00 => UTC 09:00) -> müşteri iadesi 403 ile reddedilmeli
    currentNow = new Date("2026-11-08T09:00:00.000Z");
    const matchDayRefundRes = await postRefundDepositRoute(
      makeRequest(
        `http://localhost:3000/api/payments/bookings/${bookingId}/refund`,
        "POST",
        customer1Cookie,
        { reason: "Maç günü iptal ve iade denemesi" }
      ),
      { params: Promise.resolve({ bookingId }) }
    );
    expect(matchDayRefundRes.status).toBe(403);

    // İşletme A yöneticisi gerekçeli manuel iade yapabilmeli -> Deposit REFUNDED, Booking CANCELLED
    const adminRefundRes = await postRefundDepositRoute(
      makeRequest(
        `http://localhost:3000/api/payments/bookings/${bookingId}/refund`,
        "POST",
        ownerACookie,
        { reason: "Aşırı yağış nedeniyle saha kapatıldı, tam iade" }
      ),
      { params: Promise.resolve({ bookingId }) }
    );
    expect(adminRefundRes.status).toBe(200);
    const refundJson = (await adminRefundRes.json()) as {
      data: { receipt: { bookingStatus: string; deposit: { status: string; refundAmountInCents: number } } };
    };
    expect(refundJson.data.receipt.bookingStatus).toBe("CANCELLED");
    expect(refundJson.data.receipt.deposit.status).toBe("REFUNDED");
    expect(refundJson.data.receipt.deposit.refundAmountInCents).toBe(72000);
  });

  it("6. NEGATİF GÜVENLİK VE TENANT İZOLASYONU: Başkasının ödemesine/makbuzuna ve başka işletmenin ödeme/uzlaştırma verilerine erişim 403 ile reddedilmelidir", async () => {
    const holdRes = await postBookingRoute(
      makeRequest("http://localhost:3000/api/bookings", "POST", customer1Cookie, {
        pitchId: pitchAId,
        startTime: "2026-11-10T16:00:00.000Z",
        endTime: "2026-11-10T17:00:00.000Z",
      })
    );
    const bookingId = ((await holdRes.json()) as { data: { booking: { id: string } } }).data.booking
      .id;

    // 1) Kaptan 2, Kaptan 1'in rezervasyonu için ödeme başlatamaz veya makbuz okuyamaz (403)
    const crossCustInit = await postInitiatePaymentRoute(
      makeRequest("http://localhost:3000/api/payments/initiate", "POST", customer2Cookie, {
        bookingId,
      })
    );
    expect(crossCustInit.status).toBe(403);

    const crossCustReceipt = await getBookingReceiptRoute(
      makeRequest(
        `http://localhost:3000/api/payments/bookings/${bookingId}/receipt`,
        "GET",
        customer2Cookie
      ),
      { params: Promise.resolve({ bookingId }) }
    );
    expect(crossCustReceipt.status).toBe(403);

    // 2) İşletme B yöneticisi, İşletme A'nın ödeme listesine, uzlaştırmasına ve iadesine erişemez (403)
    const crossTenantList = await getTenantPaymentsRoute(
      makeRequest(`http://localhost:3000/api/tenants/${tenantAId}/payments`, "GET", ownerBCookie),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(crossTenantList.status).toBe(403);

    const crossTenantReconcile = await postReconcilePaymentsRoute(
      makeRequest("http://localhost:3000/api/payments/reconcile", "POST", ownerBCookie, {
        tenantId: tenantAId,
      })
    );
    expect(crossTenantReconcile.status).toBe(403);

    // 3) Müşteri işletme ödeme listesine ve uzlaştırma/expire uçlarına erişemez (403)
    const custTenantList = await getTenantPaymentsRoute(
      makeRequest(`http://localhost:3000/api/tenants/${tenantAId}/payments`, "GET", customer1Cookie),
      { params: Promise.resolve({ tenantId: tenantAId }) }
    );
    expect(custTenantList.status).toBe(403);

    const custReconcile = await postReconcilePaymentsRoute(
      makeRequest("http://localhost:3000/api/payments/reconcile", "POST", customer1Cookie, {})
    );
    expect(custReconcile.status).toBe(403);
  });
});
