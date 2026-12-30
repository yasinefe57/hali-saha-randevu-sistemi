import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { UserSystemRole, TenantRole, AuditAction } from "@halisaha/database";
import {
  hashPassword,
  verifyPassword,
  encryptSecret,
  decryptSecret,
  generateTotpCode,
  InMemoryRateLimiter,
  calculateProgressiveDelaySeconds,
  InMemoryAuthRepository,
  AuthService,
  setAuthServiceForTesting,
  type OutboundAuthNotification,
  type AuthNotificationDispatcher,
} from "./index";

// Gerçek Next.js API Route Handler uçları (uçtan uca HTTP doğrulaması için)
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { POST as verifyRoute } from "@/app/api/auth/verify/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as logoutRoute } from "@/app/api/auth/logout/route";
import { POST as refreshRoute } from "@/app/api/auth/refresh/route";
import { GET as meRoute } from "@/app/api/auth/me/route";
import { POST as forgotPasswordRoute } from "@/app/api/auth/password/forgot/route";
import { POST as resetPasswordRoute } from "@/app/api/auth/password/reset/route";
import { POST as mfaSetupRoute } from "@/app/api/auth/mfa/setup/route";
import { POST as mfaEnableRoute } from "@/app/api/auth/mfa/enable/route";
import { POST as mfaVerifyRoute } from "@/app/api/auth/mfa/verify/route";
import { POST as reauthenticateRoute } from "@/app/api/auth/reauthenticate/route";
import { GET as listSessionsRoute, DELETE as deleteSessionsRoute } from "@/app/api/auth/sessions/route";
import { POST as invitationsRoute } from "@/app/api/invitations/route";
import { POST as acceptInvitationRoute } from "@/app/api/invitations/accept/route";
import { GET as platformTenantsRoute } from "@/app/api/platform/tenants/route";
import { GET as tenantStaffRoute } from "@/app/api/tenants/[tenantId]/staff/route";
import { GET as tenantSecurityRoute } from "@/app/api/tenants/[tenantId]/security-events/route";
import { GET as tenantCalendarAccessRoute } from "@/app/api/tenants/[tenantId]/calendar-access/route";

class TestOutbox implements AuthNotificationDispatcher {
  public readonly messages: OutboundAuthNotification[] = [];
  async dispatch(notification: OutboundAuthNotification): Promise<void> {
    this.messages.push(notification);
  }
  latestFor(to: string, kind: OutboundAuthNotification["kind"]): OutboundAuthNotification | undefined {
    return [...this.messages].reverse().find((m) => m.to === to && m.kind === kind);
  }
}

function extractCookiePair(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) throw new Error("Set-Cookie başlığı bulunamadı.");
  return setCookie.split(";")[0] ?? "";
}

function jsonRequest(
  url: string,
  method: string,
  body?: unknown,
  options?: { cookie?: string; ip?: string; origin?: string; host?: string }
): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    host: options?.host ?? "localhost:3000",
    origin: options?.origin ?? "http://localhost:3000",
    "x-forwarded-for": options?.ip ?? "10.0.0.1",
    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0",
  };
  if (options?.cookie) {
    headers["cookie"] = options.cookie;
  }
  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("Faz 3 — Kimlik Doğrulama, Üyelik ve Yetkilendirme Testleri", () => {
  let repo: InMemoryAuthRepository;
  let rateLimiter: InMemoryRateLimiter;
  let outbox: TestOutbox;
  let service: AuthService;

  beforeEach(() => {
    repo = new InMemoryAuthRepository();
    rateLimiter = new InMemoryRateLimiter();
    outbox = new TestOutbox();
    service = new AuthService({ repo, rateLimiter, notifier: outbox });
    setAuthServiceForTesting(service);
  });

  afterEach(() => {
    setAuthServiceForTesting(null);
  });

  describe("1. Parola Hashleme (Argon2id & Scrypt) ve Sır Şifreleme", () => {
    it("parolayı düz metin saklamamalı, hem Argon2id hem scrypt hashlerini doğrulamalıdır", async () => {
      const plain = "GucluParola2026!";
      const defaultHash = await hashPassword(plain);
      expect(defaultHash).not.toContain(plain);
      expect(await verifyPassword(plain, defaultHash)).toBe(true);
      expect(await verifyPassword("YanlisParola2026!", defaultHash)).toBe(false);

      const scryptHash = await hashPassword(plain, { forceAlgorithm: "scrypt" });
      expect(scryptHash.startsWith("$scrypt$")).toBe(true);
      expect(await verifyPassword(plain, scryptHash)).toBe(true);
      expect(await verifyPassword("YanlisParola2026!", scryptHash)).toBe(false);
    });

    it("MFA sırrını AES-256-GCM ile şifrelemeli ve bütünlük bozulduğunda reddetmelidir", () => {
      const rawSecret = "JBSWY3DPEHPK3PXP";
      const encrypted = encryptSecret(rawSecret, "test-master-secret-32-chars-minimum!");
      expect(encrypted).not.toContain(rawSecret);
      expect(decryptSecret(encrypted, "test-master-secret-32-chars-minimum!")).toBe(rawSecret);

      // Manipüle edilmiş ciphertext reddedilmeli
      const replacementSuffix = encrypted.endsWith("AAAA") ? "BBBB" : "AAAA";
      const tampered = encrypted.slice(0, -4) + replacementSuffix;
      expect(() => decryptSecret(tampered, "test-master-secret-32-chars-minimum!")).toThrow();
    });
  });

  describe("2. Müşteri E-posta ve Telefon Doğrulamalı Kayıt Akışı", () => {
    it("müşteri kaydını oluşturmalı, doğrulama kodunu tek kullanımlık olarak onaylamalıdır", async () => {
      const regRes = await registerRoute(
        jsonRequest("http://localhost:3000/api/auth/register", "POST", {
          fullName: "Ahmet Kaptan",
          email: "Ahmet@Ornek.com",
          phone: "0555 999 88 77",
          password: "Password123",
          kvkkConsent: true,
          verificationChannel: "PHONE",
        })
      );

      expect(regRes.status).toBe(201);
      const regBody = (await regRes.json()) as { data: { userId: string } };
      const otpMsg = outbox.latestFor("+905559998877", "VERIFICATION");
      expect(otpMsg).toBeDefined();
      expect(otpMsg?.secretPayload).toMatch(/^\d{6}$/);

      // Doğrulama kodu ile onaylama
      const verifyRes = await verifyRoute(
        jsonRequest("http://localhost:3000/api/auth/verify", "POST", {
          userId: regBody.data.userId,
          channel: "PHONE",
          code: otpMsg?.secretPayload,
        })
      );
      expect(verifyRes.status).toBe(200);

      const user = await repo.findUserById(regBody.data.userId);
      expect(user?.isPhoneVerified).toBe(true);

      // Aynı OTP kodu ikinci kez kullanılamaz!
      const replayRes = await verifyRoute(
        jsonRequest("http://localhost:3000/api/auth/verify", "POST", {
          userId: regBody.data.userId,
          channel: "PHONE",
          code: otpMsg?.secretPayload,
        })
      );
      expect(replayRes.status).toBe(400);
    });
  });

  describe("3. Güvenli Giriş/Çıkış, HttpOnly Cookie, CSRF, Oturum Yenileme ve Cihaz İptali", () => {
    it("HttpOnly + SameSite=Lax cookie atamalı, oturumu rotate etmeli, CSRF ve oturum iptalini yönetmelidir", async () => {
      await service.registerCustomer(
        {
          fullName: "Selim Oyuncu",
          email: "selim@ornek.com",
          phone: "+905551110000",
          password: "Password123",
          kvkkConsent: true,
          verificationChannel: "EMAIL",
        },
        { ipAddress: "10.0.0.2" }
      );

      // Farklı Origin'den gelen CSRF saldırısı reddedilmeli
      const csrfLogin = await loginRoute(
        jsonRequest(
          "http://localhost:3000/api/auth/login",
          "POST",
          { email: "selim@ornek.com", password: "Password123" },
          { origin: "https://evil-attacker.example" }
        )
      );
      expect(csrfLogin.status).toBe(403);

      // Geçerli giriş (Cihaz 1)
      const login1 = await loginRoute(
        jsonRequest("http://localhost:3000/api/auth/login", "POST", {
          email: "selim@ornek.com",
          password: "Password123",
        })
      );
      expect(login1.status).toBe(200);
      const rawSetCookie = login1.headers.get("set-cookie") ?? "";
      expect(rawSetCookie.toLowerCase()).toContain("httponly");
      expect(rawSetCookie.toLowerCase()).toContain("samesite=lax");
      const cookie1 = extractCookiePair(login1);

      // İkinci cihazdan giriş (Cihaz 2)
      const login2 = await loginRoute(
        jsonRequest(
          "http://localhost:3000/api/auth/login",
          "POST",
          { email: "selim@ornek.com", password: "Password123" },
          { ip: "10.0.0.99" }
        )
      );
      const cookie2 = extractCookiePair(login2);

      // Cihaz listesinde 2 aktif oturum görünmeli
      const sessionsRes = await listSessionsRoute(
        jsonRequest("http://localhost:3000/api/auth/sessions", "GET", undefined, {
          cookie: cookie1,
        })
      );
      const sessionsBody = (await sessionsRes.json()) as {
        data: { sessions: Array<{ id: string; isCurrent: boolean }> };
      };
      expect(sessionsBody.data.sessions).toHaveLength(2);

      const otherSession = sessionsBody.data.sessions.find((s) => !s.isCurrent);
      expect(otherSession).toBeDefined();

      // Cihaz 1 üzerinden Cihaz 2'nin oturumunu iptal et
      const revokeRes = await deleteSessionsRoute(
        jsonRequest(
          `http://localhost:3000/api/auth/sessions?sessionId=${otherSession?.id}`,
          "DELETE",
          undefined,
          { cookie: cookie1 }
        )
      );
      expect(revokeRes.status).toBe(200);

      // İptal edilen Cihaz 2 artık /api/auth/me ucuna erişememeli (401)
      const meRevoked = await meRoute(
        jsonRequest("http://localhost:3000/api/auth/me", "GET", undefined, { cookie: cookie2 })
      );
      expect(meRevoked.status).toBe(401);

      // Oturum yenileme (Token Rotation): Eski cookie geçersizleşmeli, yeni cookie çalışmalı
      const refreshRes = await refreshRoute(
        jsonRequest("http://localhost:3000/api/auth/refresh", "POST", {}, { cookie: cookie1 })
      );
      expect(refreshRes.status).toBe(200);
      const rotatedCookie = extractCookiePair(refreshRes);
      expect(rotatedCookie).not.toBe(cookie1);

      const meWithOldCookie = await meRoute(
        jsonRequest("http://localhost:3000/api/auth/me", "GET", undefined, { cookie: cookie1 })
      );
      expect(meWithOldCookie.status).toBe(401);

      const meWithNewCookie = await meRoute(
        jsonRequest("http://localhost:3000/api/auth/me", "GET", undefined, {
          cookie: rotatedCookie,
        })
      );
      expect(meWithNewCookie.status).toBe(200);

      // Çıkış (Logout)
      const logoutRes = await logoutRoute(
        jsonRequest("http://localhost:3000/api/auth/logout", "POST", {}, { cookie: rotatedCookie })
      );
      expect(logoutRes.status).toBe(200);

      const meAfterLogout = await meRoute(
        jsonRequest("http://localhost:3000/api/auth/me", "GET", undefined, {
          cookie: rotatedCookie,
        })
      );
      expect(meAfterLogout.status).toBe(401);
    });
  });

  describe("4. Brute-Force Kontrollü Gecikme, Rate Limit ve Şüpheli Giriş Kayıtları", () => {
    it("hesabı kalıcı kilitlemek yerine artan gecikme uygulamalı ve şüpheli giriş kaydı oluşturmalıdır", async () => {
      expect(calculateProgressiveDelaySeconds(1)).toBe(0);
      expect(calculateProgressiveDelaySeconds(2)).toBe(0);
      expect(calculateProgressiveDelaySeconds(3)).toBe(2);
      expect(calculateProgressiveDelaySeconds(4)).toBe(4);
      expect(calculateProgressiveDelaySeconds(12)).toBe(300);

      const baseTime = new Date("2026-11-04T12:00:00Z");
      await service.registerCustomer(
        {
          fullName: "Burak Yılmaz",
          email: "burak@ornek.com",
          phone: "+905553334455",
          password: "Password123",
          kvkkConsent: true,
          verificationChannel: "EMAIL",
        },
        { ipAddress: "10.0.0.5", now: baseTime }
      );

      // 3 ardışık hatalı giriş
      for (let i = 0; i < 3; i++) {
        await expect(
          service.login(
            { email: "burak@ornek.com", password: "WrongPassword1" },
            { ipAddress: `10.0.1.${i}`, now: baseTime }
          )
        ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
      }

      // Şüpheli giriş denetim kaydı oluşmuş olmalı
      const suspiciousLogs = repo.auditLogs.filter(
        (l) => l.action === AuditAction.AUTH_SUSPICIOUS_ACTIVITY
      );
      expect(suspiciousLogs.length).toBeGreaterThanOrEqual(1);

      // Soğuma süresi dolmadan doğru parola girilse bile kontrollü gecikme (429 COOLDOWN_ACTIVE) dönmeli
      await expect(
        service.login(
          { email: "burak@ornek.com", password: "Password123" },
          { ipAddress: "10.0.1.99", now: new Date(baseTime.getTime() + 500) }
        )
      ).rejects.toMatchObject({ code: "COOLDOWN_ACTIVE", statusCode: 429 });

      // 3 saniye sonra soğuma bittiğinde hesap kalıcı kilitli olmadığı için giriş başarılı olmalı!
      const successAfterDelay = await service.login(
        { email: "burak@ornek.com", password: "Password123" },
        { ipAddress: "10.0.1.99", now: new Date(baseTime.getTime() + 3000) }
      );
      expect(successAfterDelay.status).toBe("AUTHENTICATED");
    });

    it("rate limit aşıldığında 429 RATE_LIMITED dönmelidir", async () => {
      for (let i = 0; i < 5; i++) {
        await forgotPasswordRoute(
          jsonRequest(
            "http://localhost:3000/api/auth/password/forgot",
            "POST",
            { email: `user${i}@ornek.com` },
            { ip: "192.168.1.50" }
          )
        );
      }

      const sixthAttempt = await forgotPasswordRoute(
        jsonRequest(
          "http://localhost:3000/api/auth/password/forgot",
          "POST",
          { email: "user6@ornek.com" },
          { ip: "192.168.1.50" }
        )
      );
      expect(sixthAttempt.status).toBe(429);
      expect(sixthAttempt.headers.get("retry-after")).toBeTruthy();
    });
  });

  describe("5. Yönetici MFA (TOTP) ve Yeniden Doğrulama (Step-up Auth)", () => {
    it("yönetici MFA etkinleştirdiğinde TOTP kodu olmadan oturum açamamalıdır", async () => {
      const pwHash = await hashPassword("AdminPass123");
      const adminUser = await repo.createUser({
        email: "admin@halisaha.local",
        phone: "+905000000001",
        fullName: "Platform Yöneticisi",
        passwordHash: pwHash,
        systemRole: UserSystemRole.PLATFORM_ADMIN,
        isEmailVerified: true,
      });

      // İlk giriş (MFA henüz kapalı)
      const firstLogin = await loginRoute(
        jsonRequest("http://localhost:3000/api/auth/login", "POST", {
          email: adminUser.email,
          password: "AdminPass123",
        })
      );
      const adminCookie = extractCookiePair(firstLogin);

      // MFA Kurulumu başlat
      const setupRes = await mfaSetupRoute(
        jsonRequest("http://localhost:3000/api/auth/mfa/setup", "POST", {}, { cookie: adminCookie })
      );
      expect(setupRes.status).toBe(200);
      const setupBody = (await setupRes.json()) as {
        data: { secret: string; otpauthUri: string };
      };
      expect(setupBody.data.otpauthUri).toContain("otpauth://totp/");

      // Geçerli TOTP üretip MFA etkinleştir
      const validTotp = generateTotpCode(setupBody.data.secret);
      const enableRes = await mfaEnableRoute(
        jsonRequest(
          "http://localhost:3000/api/auth/mfa/enable",
          "POST",
          { code: validTotp },
          { cookie: adminCookie }
        )
      );
      expect(enableRes.status).toBe(200);

      // Yeni giriş denemesinde doğrudan cookie verilmemeli, MFA_REQUIRED dönmeli!
      const secondLogin = await loginRoute(
        jsonRequest("http://localhost:3000/api/auth/login", "POST", {
          email: adminUser.email,
          password: "AdminPass123",
        })
      );
      expect(secondLogin.headers.get("set-cookie")).toBeNull();
      const secondBody = (await secondLogin.json()) as {
        data: { status: string; challengeToken: string };
      };
      expect(secondBody.data.status).toBe("MFA_REQUIRED");

      // Hatalı MFA kodu reddedilmeli (401)
      const wrongMfa = await mfaVerifyRoute(
        jsonRequest("http://localhost:3000/api/auth/mfa/verify", "POST", {
          challengeToken: secondBody.data.challengeToken,
          code: "000000",
        })
      );
      expect(wrongMfa.status).toBe(401);

      // Doğru MFA kodu ile tam oturum açılmalı
      const mfaSuccess = await mfaVerifyRoute(
        jsonRequest("http://localhost:3000/api/auth/mfa/verify", "POST", {
          challengeToken: secondBody.data.challengeToken,
          code: generateTotpCode(setupBody.data.secret),
        })
      );
      expect(mfaSuccess.status).toBe(200);
      expect(mfaSuccess.headers.get("set-cookie")).toBeTruthy();
    });

    it("kritik admin işlemlerinde oturum eskiyse yeniden doğrulama (step-up auth) istemelidir", async () => {
      const tenant = repo.seedTenant({ name: "Moda Spor", slug: "moda-spor" });
      const pwHash = await hashPassword("OwnerPass123");
      const owner = await repo.createUser({
        email: "owner@modaspor.com",
        phone: "+905550001122",
        fullName: "Moda Sahibi",
        passwordHash: pwHash,
      });
      await repo.upsertMembership({
        tenantId: tenant.id,
        userId: owner.id,
        role: TenantRole.OWNER,
        isActive: true,
      });

      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
      const loginRes = await service.login(
        { email: owner.email, password: "OwnerPass123" },
        { ipAddress: "10.0.0.8", now: twoHoursAgo }
      );
      if (loginRes.status !== "AUTHENTICATED") throw new Error("Beklenmeyen durum");

      const staleCookie = `halisaha_session=${loginRes.rawSessionToken}`;

      // 2 saat önce doğrulanmış oturumla personel daveti denendiğinde STEP_UP_AUTH_REQUIRED (403) dönmeli
      const staleInvite = await invitationsRoute(
        jsonRequest(
          "http://localhost:3000/api/invitations",
          "POST",
          {
            tenantId: tenant.id,
            email: "yeni.personel@modaspor.com",
            role: TenantRole.STAFF,
          },
          { cookie: staleCookie }
        )
      );
      expect(staleInvite.status).toBe(403);
      const staleErr = (await staleInvite.json()) as { error: { code: string } };
      expect(staleErr.error.code).toBe("STEP_UP_AUTH_REQUIRED");

      // Yeniden doğrulama (/api/auth/reauthenticate) sonrası işlem başarılı olmalı (201)
      const reauthRes = await reauthenticateRoute(
        jsonRequest(
          "http://localhost:3000/api/auth/reauthenticate",
          "POST",
          { password: "OwnerPass123" },
          { cookie: staleCookie }
        )
      );
      expect(reauthRes.status).toBe(200);

      const freshInvite = await invitationsRoute(
        jsonRequest(
          "http://localhost:3000/api/invitations",
          "POST",
          {
            tenantId: tenant.id,
            email: "yeni.personel@modaspor.com",
            role: TenantRole.STAFF,
          },
          { cookie: staleCookie }
        )
      );
      expect(freshInvite.status).toBe(201);
    });
  });

  describe("6. KABUL KRİTERLERİ: Negatif Yetkilendirme, Tenant İzolasyonu ve Rol Ayrımı", () => {
    let tenantAId: string;
    let tenantBId: string;
    let customerCookie: string;
    let ownerACookie: string;
    let staffACookie: string;
    let platformAdminCookie: string;

    beforeEach(async () => {
      const tenantA = repo.seedTenant({ name: "İşletme A (Kadıköy)", slug: "isletme-a" });
      const tenantB = repo.seedTenant({ name: "İşletme B (Beşiktaş)", slug: "isletme-b" });
      tenantAId = tenantA.id;
      tenantBId = tenantB.id;

      const pwHash = await hashPassword("OrtakTest123");

      // 1. Müşteri
      await repo.createUser({
        email: "musteri@ornek.com",
        phone: "+905551000001",
        fullName: "Müşteri Ali",
        passwordHash: pwHash,
      });

      // 2. İşletme A Yöneticisi (OWNER)
      const ownerA = await repo.createUser({
        email: "owner.a@ornek.com",
        phone: "+905551000002",
        fullName: "Yönetici A",
        passwordHash: pwHash,
      });
      await repo.upsertMembership({
        tenantId: tenantAId,
        userId: ownerA.id,
        role: TenantRole.OWNER,
        isActive: true,
      });

      // 3. İşletme A Personeli (STAFF)
      const staffA = await repo.createUser({
        email: "staff.a@ornek.com",
        phone: "+905551000003",
        fullName: "Personel A",
        passwordHash: pwHash,
      });
      await repo.upsertMembership({
        tenantId: tenantAId,
        userId: staffA.id,
        role: TenantRole.STAFF,
        isActive: true,
      });

      // 4. İşletme B Yöneticisi
      const ownerB = await repo.createUser({
        email: "owner.b@ornek.com",
        phone: "+905551000004",
        fullName: "Yönetici B",
        passwordHash: pwHash,
      });
      await repo.upsertMembership({
        tenantId: tenantBId,
        userId: ownerB.id,
        role: TenantRole.OWNER,
        isActive: true,
      });

      // 5. Platform Yöneticisi
      await repo.createUser({
        email: "platform@halisaha.local",
        phone: "+905551000005",
        fullName: "Platform Süper Admin",
        passwordHash: pwHash,
        systemRole: UserSystemRole.PLATFORM_ADMIN,
      });

      const loginHelper = async (email: string) => {
        const res = await loginRoute(
          jsonRequest("http://localhost:3000/api/auth/login", "POST", {
            email,
            password: "OrtakTest123",
          })
        );
        return extractCookiePair(res);
      };

      customerCookie = await loginHelper("musteri@ornek.com");
      ownerACookie = await loginHelper("owner.a@ornek.com");
      staffACookie = await loginHelper("staff.a@ornek.com");
      platformAdminCookie = await loginHelper("platform@halisaha.local");
    });

    it("KABUL KRİTERİ 1: Müşteri işletme admin ve platform admin endpoint'lerine erişememelidir (403)", async () => {
      const staffRes = await tenantStaffRoute(
        jsonRequest(`http://localhost:3000/api/tenants/${tenantAId}/staff`, "GET", undefined, {
          cookie: customerCookie,
        }),
        { params: Promise.resolve({ tenantId: tenantAId }) }
      );
      expect(staffRes.status).toBe(403);

      const secRes = await tenantSecurityRoute(
        jsonRequest(
          `http://localhost:3000/api/tenants/${tenantAId}/security-events`,
          "GET",
          undefined,
          { cookie: customerCookie }
        ),
        { params: Promise.resolve({ tenantId: tenantAId }) }
      );
      expect(secRes.status).toBe(403);

      const calRes = await tenantCalendarAccessRoute(
        jsonRequest(
          `http://localhost:3000/api/tenants/${tenantAId}/calendar-access`,
          "GET",
          undefined,
          { cookie: customerCookie }
        ),
        { params: Promise.resolve({ tenantId: tenantAId }) }
      );
      expect(calRes.status).toBe(403);

      const inviteRes = await invitationsRoute(
        jsonRequest(
          "http://localhost:3000/api/invitations",
          "POST",
          { tenantId: tenantAId, email: "x@ornek.com", role: TenantRole.STAFF },
          { cookie: customerCookie }
        )
      );
      expect(inviteRes.status).toBe(403);

      const platformRes = await platformTenantsRoute(
        jsonRequest("http://localhost:3000/api/platform/tenants", "GET", undefined, {
          cookie: customerCookie,
        })
      );
      expect(platformRes.status).toBe(403);
    });

    it("KABUL KRİTERİ 2: İşletme A yöneticisi İşletme B verisini okuyamamalı ve değiştirememelidir (403)", async () => {
      // Kendi işletmesini (A) okuyabilir
      const ownTenantRes = await tenantStaffRoute(
        jsonRequest(`http://localhost:3000/api/tenants/${tenantAId}/staff`, "GET", undefined, {
          cookie: ownerACookie,
        }),
        { params: Promise.resolve({ tenantId: tenantAId }) }
      );
      expect(ownTenantRes.status).toBe(200);

      // İşletme B'nin personel listesini OKUYAMAZ!
      const crossTenantRead = await tenantStaffRoute(
        jsonRequest(`http://localhost:3000/api/tenants/${tenantBId}/staff`, "GET", undefined, {
          cookie: ownerACookie,
        }),
        { params: Promise.resolve({ tenantId: tenantBId }) }
      );
      expect(crossTenantRead.status).toBe(403);

      // İşletme B'nin güvenlik kayıtlarını OKUYAMAZ!
      const crossTenantSec = await tenantSecurityRoute(
        jsonRequest(
          `http://localhost:3000/api/tenants/${tenantBId}/security-events`,
          "GET",
          undefined,
          { cookie: ownerACookie }
        ),
        { params: Promise.resolve({ tenantId: tenantBId }) }
      );
      expect(crossTenantSec.status).toBe(403);

      // İşletme B'ye personel daveti GÖNDEREMEZ (değiştiremez)!
      const crossTenantWrite = await invitationsRoute(
        jsonRequest(
          "http://localhost:3000/api/invitations",
          "POST",
          { tenantId: tenantBId, email: "sizinti@ornek.com", role: TenantRole.STAFF },
          { cookie: ownerACookie }
        )
      );
      expect(crossTenantWrite.status).toBe(403);
    });

    it("Platform Yöneticisi ile İşletme Yöneticisi ve Personel yetkilerini kesin olarak ayırmalıdır", async () => {
      // İşletme A yöneticisi Platform Admin ucuna erişemez (403)
      const ownerToPlatform = await platformTenantsRoute(
        jsonRequest("http://localhost:3000/api/platform/tenants", "GET", undefined, {
          cookie: ownerACookie,
        })
      );
      expect(ownerToPlatform.status).toBe(403);

      // Platform Admin kendi platform ucuna erişebilir (200)
      const platformOk = await platformTenantsRoute(
        jsonRequest("http://localhost:3000/api/platform/tenants", "GET", undefined, {
          cookie: platformAdminCookie,
        })
      );
      expect(platformOk.status).toBe(200);

      // Platform Admin üyesi olmadığı İşletme A'nın iç personel/operasyon verisine doğrudan işletme yöneticisi gibi giremez (403)
      const platformToTenantInternal = await tenantStaffRoute(
        jsonRequest(`http://localhost:3000/api/tenants/${tenantAId}/staff`, "GET", undefined, {
          cookie: platformAdminCookie,
        }),
        { params: Promise.resolve({ tenantId: tenantAId }) }
      );
      expect(platformToTenantInternal.status).toBe(403);

      // İşletme A personeli (STAFF) kendi işletmesinin takvimine erişebilir (200)...
      const staffOwnCalendar = await tenantCalendarAccessRoute(
        jsonRequest(
          `http://localhost:3000/api/tenants/${tenantAId}/calendar-access`,
          "GET",
          undefined,
          { cookie: staffACookie }
        ),
        { params: Promise.resolve({ tenantId: tenantAId }) }
      );
      expect(staffOwnCalendar.status).toBe(200);

      // ...ancak İşletme B'nin takvimine erişemez (403)...
      const staffOtherCalendar = await tenantCalendarAccessRoute(
        jsonRequest(
          `http://localhost:3000/api/tenants/${tenantBId}/calendar-access`,
          "GET",
          undefined,
          { cookie: staffACookie }
        ),
        { params: Promise.resolve({ tenantId: tenantBId }) }
      );
      expect(staffOtherCalendar.status).toBe(403);

      // ...ve kendi işletmesinin OWNER yetkisi gerektiren personel yönetimi ucuna erişemez (403)!
      const staffToOwnerEndpoint = await tenantStaffRoute(
        jsonRequest(`http://localhost:3000/api/tenants/${tenantAId}/staff`, "GET", undefined, {
          cookie: staffACookie,
        }),
        { params: Promise.resolve({ tenantId: tenantAId }) }
      );
      expect(staffToOwnerEndpoint.status).toBe(403);
    });

    it("Admin tarafından oluşturulan personel daveti tek kullanımlık olarak kabul edilebilmelidir", async () => {
      const invRes = await invitationsRoute(
        jsonRequest(
          "http://localhost:3000/api/invitations",
          "POST",
          {
            tenantId: tenantAId,
            email: "aday.personel@ornek.com",
            phone: "05554443322",
            role: TenantRole.STAFF,
          },
          { cookie: ownerACookie }
        )
      );
      expect(invRes.status).toBe(201);

      const inviteNotification = outbox.latestFor("aday.personel@ornek.com", "INVITATION");
      expect(inviteNotification).toBeDefined();

      const acceptRes = await acceptInvitationRoute(
        jsonRequest("http://localhost:3000/api/invitations/accept", "POST", {
          token: inviteNotification?.secretPayload,
          fullName: "Aday Personel",
          password: "PersonelPassword1",
        })
      );
      expect(acceptRes.status).toBe(200);

      // Aynı davet token'ı ikinci kez kullanılamaz!
      const secondAccept = await acceptInvitationRoute(
        jsonRequest("http://localhost:3000/api/invitations/accept", "POST", {
          token: inviteNotification?.secretPayload,
        })
      );
      expect(secondAccept.status).toBe(400);
    });
  });

  describe("7. KABUL KRİTERİ 3: Parola Sıfırlama Token'ı Tek Kullanımlık ve Süreli", () => {
    it("parola sıfırlama token'ını tek kullanımda tüketmeli, eski oturumu düşürmeli ve süresi dolanı reddetmelidir", async () => {
      const startTime = new Date("2026-11-04T14:00:00Z");
      await service.registerCustomer(
        {
          fullName: "Emre Demir",
          email: "emre@ornek.com",
          phone: "+905557776655",
          password: "OldPassword123",
          kvkkConsent: true,
          verificationChannel: "EMAIL",
        },
        { ipAddress: "10.0.2.1", now: startTime }
      );

      // Mevcut oturum aç
      const loginBefore = await service.login(
        { email: "emre@ornek.com", password: "OldPassword123" },
        { ipAddress: "10.0.2.1", now: startTime }
      );
      if (loginBefore.status !== "AUTHENTICATED") throw new Error("Beklenmeyen durum");

      // 1) Süresi dolmuş token testi (16 dakika sonra kullanılmaya çalışılıyor)
      await service.requestPasswordReset(
        { email: "emre@ornek.com" },
        { ipAddress: "10.0.2.1", now: startTime }
      );
      const expiredToken = outbox.latestFor("emre@ornek.com", "PASSWORD_RESET")?.secretPayload ?? "";

      await expect(
        service.resetPassword(
          { token: expiredToken, newPassword: "NewPassword123" },
          { ipAddress: "10.0.2.1", now: new Date(startTime.getTime() + 16 * 60 * 1000) }
        )
      ).rejects.toMatchObject({ code: "INVALID_OR_EXPIRED_TOKEN", statusCode: 400 });

      // 2) Geçerli token ile sıfırlama ve tek kullanımlık doğrulaması (Route Handler üzerinden)
      const realNow = new Date();
      await service.requestPasswordReset(
        { email: "emre@ornek.com" },
        { ipAddress: "10.0.2.2", now: realNow }
      );
      const freshToken = outbox.latestFor("emre@ornek.com", "PASSWORD_RESET")?.secretPayload ?? "";

      const okReset = await resetPasswordRoute(
        jsonRequest("http://localhost:3000/api/auth/password/reset", "POST", {
          token: freshToken,
          newPassword: "NewStrongPassword99",
        })
      );
      expect(okReset.status).toBe(200);

      // Tek kullanımlık kontrolü: Aynı token ikinci kez gönderildiğinde 400 dönmeli!
      const replayReset = await resetPasswordRoute(
        jsonRequest("http://localhost:3000/api/auth/password/reset", "POST", {
          token: freshToken,
          newPassword: "AnotherPassword88",
        })
      );
      expect(replayReset.status).toBe(400);

      // Parola sıfırlanınca eski oturum iptal edilmiş olmalı!
      const oldSessionActor = await service.authenticateSessionToken(loginBefore.rawSessionToken);
      expect(oldSessionActor).toBeNull();
    });

    it("e-posta veya telefon numarasına gönderilen 6 haneli doğrulama kodu ile parolayı sıfırlamalıdır", async () => {
      await service.registerCustomer(
        {
          fullName: "Kaan Kaya",
          email: "kaan@ornek.com",
          phone: "+905554443322",
          password: "OldPassword123",
          kvkkConsent: true,
          verificationChannel: "EMAIL",
        },
        { ipAddress: "10.0.3.1" }
      );

      // 1) E-posta kanalı ile 6 haneli kod
      const emailForgotRes = await forgotPasswordRoute(
        jsonRequest("http://localhost:3000/api/auth/password/forgot", "POST", {
          channel: "EMAIL",
          email: "kaan@ornek.com",
        })
      );
      expect(emailForgotRes.status).toBe(200);
      const emailCode = outbox.latestFor("kaan@ornek.com", "PASSWORD_RESET")?.secretPayload ?? "";
      expect(emailCode).toMatch(/^\d{6}$/);

      // Yanlış kod reddedilmeli
      const badCodeReset = await resetPasswordRoute(
        jsonRequest("http://localhost:3000/api/auth/password/reset", "POST", {
          channel: "EMAIL",
          email: "kaan@ornek.com",
          code: "000000",
          newPassword: "NewPassword123",
        })
      );
      expect(badCodeReset.status).toBe(400);

      // Doğru e-posta kodu ile sıfırlama
      const emailResetRes = await resetPasswordRoute(
        jsonRequest("http://localhost:3000/api/auth/password/reset", "POST", {
          channel: "EMAIL",
          email: "kaan@ornek.com",
          code: emailCode,
          newPassword: "EmailResetPass1",
        })
      );
      expect(emailResetRes.status).toBe(200);

      // 2) Telefon (SMS) kanalı ile 6 haneli kod (0555... formatında girilse bile normalize edilmeli)
      const phoneForgotRes = await forgotPasswordRoute(
        jsonRequest("http://localhost:3000/api/auth/password/forgot", "POST", {
          channel: "PHONE",
          phone: "05554443322",
        })
      );
      expect(phoneForgotRes.status).toBe(200);
      const phoneCode = outbox.latestFor("+905554443322", "PASSWORD_RESET")?.secretPayload ?? "";
      expect(phoneCode).toMatch(/^\d{6}$/);

      const phoneResetRes = await resetPasswordRoute(
        jsonRequest("http://localhost:3000/api/auth/password/reset", "POST", {
          channel: "PHONE",
          phone: "05554443322",
          code: phoneCode,
          newPassword: "PhoneResetPass2",
        })
      );
      expect(phoneResetRes.status).toBe(200);

      // Yeni parola ile giriş başarılı olmalı
      const loginAfter = await service.login(
        { email: "kaan@ornek.com", password: "PhoneResetPass2" },
        { ipAddress: "10.0.3.1" }
      );
      expect(loginAfter.status).toBe("AUTHENTICATED");
    });
  });
});
