import { BookingStatus, PaymentStatus } from "@prisma/client";
import { validateCustomerCancellationWindow } from "./booking-state-machine";

/**
 * PCI-DSS Koruması: Ödeme istekleri veya webhook yükleri içinde ham kart verisi alanları
 * tespit edilirse kesinlikle reddedilir; kart verisi asla sunucuda saklanmaz.
 */
const FORBIDDEN_CARD_FIELD_NAMES = new Set([
  "cardnumber",
  "card_number",
  "creditcard",
  "credit_card",
  "pan",
  "cardpan",
  "cvv",
  "cvc",
  "cvv2",
  "cvc2",
  "securitycode",
  "security_code",
  "expiry",
  "expdate",
  "exp_date",
  "cardexpiry",
  "card_expiry",
  "expiremonth",
  "expireyear",
  "expire_month",
  "expire_year",
  "pin",
]);

/**
 * Verilen nesnede (iç içe tüm alt alanlar dahil) ham kredi/banka kartı verisi
 * bulunup bulunmadığını denetler.
 */
export function findForbiddenCardField(value: unknown, path = ""): string | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = findForbiddenCardField(value[i], `${path}[${i}]`);
      if (found) return found;
    }
    return null;
  }

  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    const normalizedKey = key.toLowerCase().replace(/[\s-]/g, "");
    const fieldPath = path ? `${path}.${key}` : key;
    if (FORBIDDEN_CARD_FIELD_NAMES.has(normalizedKey)) {
      return fieldPath;
    }
    const nested = findForbiddenCardField(val, fieldPath);
    if (nested) return nested;
  }

  return null;
}

/**
 * Veritabanında `rawPayload` olarak saklanacak sağlayıcı yanıtını güvenli hale getirir;
 * hassas/yasak kart alanlarını ve olası kart numarası desenlerini temizler.
 */
export function sanitizePaymentPayloadForStorage(value: unknown): unknown {
  if (typeof value === "string") {
    // 13-19 haneli olası PAN dizilerini maskele
    return value.replace(/\b(?:\d[ -]*?){13,19}\b/g, "****MASKED_PAN****");
  }

  if (typeof value !== "object" || value === null) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(sanitizePaymentPayloadForStorage);
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    const normalizedKey = key.toLowerCase().replace(/[\s-]/g, "");
    if (
      FORBIDDEN_CARD_FIELD_NAMES.has(normalizedKey) ||
      normalizedKey.includes("secret") ||
      normalizedKey.includes("password") ||
      normalizedKey.includes("apikey")
    ) {
      sanitized[key] = "***REDACTED***";
    } else {
      sanitized[key] = sanitizePaymentPayloadForStorage(val);
    }
  }
  return sanitized;
}

/**
 * Ödeme durumları için Türkçe arayüz etiketleri.
 */
export const PAYMENT_STATUS_LABELS: Readonly<Record<PaymentStatus, string>> = {
  [PaymentStatus.PENDING]: "Ödeme Bekleniyor",
  [PaymentStatus.SUCCESS]: "Ödendi",
  [PaymentStatus.FAILED]: "Başarısız / Süresi Doldu",
  [PaymentStatus.REFUNDED]: "İade Edildi",
};

/**
 * Kesinleşmiş kapora ödemesi için tekil ve okunabilir makbuz numarası üretir.
 */
export function generateReceiptNumber(params: {
  businessDate: string;
  bookingId: string;
  paidAt: Date;
}): string {
  const datePart = params.businessDate.replace(/-/g, "");
  const idPart = params.bookingId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase();
  const timeSuffix = String(params.paidAt.getUTCHours()).padStart(2, "0") +
    String(params.paidAt.getUTCMinutes()).padStart(2, "0");
  return `MKB-${datePart}-${idPart}-${timeSuffix}`;
}

export type RefundEligibilityResult =
  | {
      eligible: true;
      refundableAmountInCents: number;
      policyNote: string;
    }
  | {
      eligible: false;
      code:
        | "DEPOSIT_NOT_PAID"
        | "ALREADY_REFUNDED"
        | "MATCH_DAY_CANCELLATION_FORBIDDEN"
        | "MATCH_ALREADY_STARTED";
      reason: string;
    };

/**
 * Kapora iade uygunluğunu sunucu tarafında değerlendirir:
 * - Yalnızca ödenmiş (SUCCESS) ve henüz iade edilmemiş kaporalar iade edilebilir.
 * - Müşteri talebi: Maç gününden önceki takvim günü sonuna kadar (businessDate - 1, 23:59 Europe/Istanbul) uygundur;
 *   maç günü müşteri iadesi/iptali kapalıdır.
 * - İşletme yöneticisi / personeli (isAdminOverride=true): Gerekçe kaydıyla kontrollü iade yapabilir.
 */
export function evaluateDepositRefundEligibility(params: {
  bookingStatus: BookingStatus;
  businessDate: string;
  startTimeUtc: Date;
  depositStatus: PaymentStatus;
  depositAmountInCents: number;
  nowUtc: Date;
  timezone?: string | undefined;
  isAdminOverride?: boolean | undefined;
}): RefundEligibilityResult {
  if (params.depositStatus === PaymentStatus.REFUNDED) {
    return {
      eligible: false,
      code: "ALREADY_REFUNDED",
      reason: "Bu rezervasyonun kaporası zaten iade edilmiştir.",
    };
  }

  if (params.depositStatus !== PaymentStatus.SUCCESS) {
    return {
      eligible: false,
      code: "DEPOSIT_NOT_PAID",
      reason: "Yalnızca tahsil edilmiş (ödenmiş) kaporalar için iade işlemi yapılabilir.",
    };
  }

  if (!params.isAdminOverride) {
    const windowCheck = validateCustomerCancellationWindow({
      businessDate: params.businessDate,
      startTimeUtc: params.startTimeUtc,
      nowUtc: params.nowUtc,
      timezone: params.timezone,
    });

    if (!windowCheck.ok) {
      return {
        eligible: false,
        code: windowCheck.code,
        reason: windowCheck.reason,
      };
    }

    return {
      eligible: true,
      refundableAmountInCents: params.depositAmountInCents,
      policyNote: windowCheck.is24hPlusBeforeMatch
        ? "Maçtan 24+ saat önce iptal: tam kapora iadesi uygundur."
        : "Maç gününden önceki gün içinde iptal: tam kapora iadesi uygundur.",
    };
  }

  return {
    eligible: true,
    refundableAmountInCents: params.depositAmountInCents,
    policyNote: "Yetkili işletme yöneticisi tarafından gerekçeli iade onaylandı.",
  };
}
