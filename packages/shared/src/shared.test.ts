import { describe, it, expect } from "vitest";
import {
  OPERATING_HOURS,
  DURATIONS,
  RESERVATION_STATUS,
  tlToKurus,
  kurusToTlString,
  calculateDeposit,
  maskSensitiveData,
  validateEnv,
} from "./index";

describe("Shared Constants & Rules", () => {
  it("operasyon saatleri 12:00 - ertesi gün 05:00 olmalıdır", () => {
    expect(OPERATING_HOURS.START_HOUR).toBe(12);
    expect(OPERATING_HOURS.END_HOUR).toBe(5);
    expect(OPERATING_HOURS.LAST_SLOT_START_HOUR).toBe(4);
    expect(OPERATING_HOURS.MATCH_DURATION_MINUTES).toBe(60);
  });

  it("süreler Faz 0 kararlarıyla uyumlu olmalıdır (Hold: 5dk, Kapora: 15dk, Bekleme: 10dk)", () => {
    expect(DURATIONS.HOLD_SECONDS).toBe(300);
    expect(DURATIONS.DEPOSIT_PENDING_SECONDS).toBe(900);
    expect(DURATIONS.WAITLIST_OFFER_SECONDS).toBe(600);
  });

  it("rezervasyon durum makinesi durumları eksiksiz olmalıdır", () => {
    expect(RESERVATION_STATUS.HOLD).toBe("HOLD");
    expect(RESERVATION_STATUS.DEPOSIT_PENDING).toBe("DEPOSIT_PENDING");
    expect(RESERVATION_STATUS.CONFIRMED).toBe("CONFIRMED");
    expect(RESERVATION_STATUS.EXPIRED).toBe("EXPIRED");
    expect(RESERVATION_STATUS.CANCELLED).toBe("CANCELLED");
    expect(RESERVATION_STATUS.COMPLETED).toBe("COMPLETED");
    expect(RESERVATION_STATUS.NO_SHOW).toBe("NO_SHOW");
  });
});

describe("Para ve Finansal Hesaplamalar", () => {
  it("TL kuruşa doğru ve tamsayı olarak çevrilmelidir", () => {
    expect(tlToKurus(1500)).toBe(150000);
    expect(tlToKurus(1250.5)).toBe(125050);
    expect(tlToKurus(199.99)).toBe(19999);
  });

  it("geçersiz TL değerlerinde hata fırlatmalıdır", () => {
    expect(() => tlToKurus(-10)).toThrow();
    expect(() => tlToKurus(NaN)).toThrow();
  });

  it("kapora yüzdesi kuruş cinsinden doğru tamsayı üretmelidir", () => {
    // 1.500 TL (150.000 kuruş) için %30 kapora = 450 TL (45.000 kuruş)
    expect(calculateDeposit(150000, 30)).toBe(45000);
    // 1.250 TL (125.000 kuruş) için %30 kapora = 375 TL (37.500 kuruş)
    expect(calculateDeposit(125000, 30)).toBe(37500);
  });

  it("kuruş değeri formatlanmalıdır", () => {
    const formatted = kurusToTlString(150000);
    expect(formatted).toContain("1.500");
  });
});

describe("Güvenlik & Log Maskeleme", () => {
  it("şifre, token ve kart bilgileri maskelenmelidir", () => {
    const sensitive = {
      user: "test",
      password: "secret_password_123",
      passwordHash: "$argon2id$v=19$...",
      mfaSecret: "JBSWY3DPEHPK3PXP",
      otp: "123456",
      creditCard: "1234-5678-9012-3456",
      token: "jwt_token_sample",
      nested: {
        cvv: "123",
        safe: "public_value",
      },
    };

    const masked = maskSensitiveData(sensitive) as Record<string, unknown>;
    expect(masked["password"]).toBe("***MASKED***");
    expect(masked["passwordHash"]).toBe("***MASKED***");
    expect(masked["mfaSecret"]).toBe("***MASKED***");
    expect(masked["otp"]).toBe("***MASKED***");
    expect(masked["creditCard"]).toBe("***MASKED***");
    expect(masked["token"]).toBe("***MASKED***");
    expect((masked["nested"] as Record<string, unknown>)["cvv"]).toBe("***MASKED***");
    expect((masked["nested"] as Record<string, unknown>)["safe"]).toBe("public_value");
  });
});

describe("Ortam Değişkeni Doğrulama (Fail-Fast)", () => {
  it("eksik zorunlu değişkenlerde hata fırlatmalıdır", () => {
    expect(() => validateEnv({})).toThrow(/Kritik Çevre Değişkeni Doğrulama Hatası/);
  });

  it("geçerli konfigürasyonda başarıyla parse etmelidir", () => {
    const valid = {
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
      REDIS_URL: "redis://localhost:6379",
      NEXTAUTH_SECRET: "this-is-a-very-long-secret-key-32-chars-long",
    };
    const parsed = validateEnv(valid);
    expect(parsed.DATABASE_URL).toBe(valid.DATABASE_URL);
    expect(parsed.TZ).toBe("Europe/Istanbul");
  });
});

