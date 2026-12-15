import { z } from "zod";
import { DepositType, PitchType, isValidBusinessDate } from "@halisaha/database";

const PHONE_REGEX = /^\+?[0-9]{10,15}$/;
const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Güvenli görsel URL doğrulaması:
 * XSS (javascript:, data:) ve yerel ağ SSRF adreslerini reddeder;
 * yalnızca güvenli https:// URL'lerine veya uygulama içi /... statik yollarına izin verir.
 */
function isPrivateOrLocalHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::" ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("fe80:") ||
    host.endsWith(".internal") ||
    host.endsWith(".local")
  ) {
    return true;
  }

  // 172.16.0.0/12 özel ağ bloğu (172.16.x.x - 172.31.x.x)
  const m172 = /^172\.(\d{1,3})\./.exec(host);
  if (m172) {
    const secondOctet = Number(m172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }

  return false;
}

export const safeMediaUrlSchema = z
  .string()
  .trim()
  .max(500, "Görsel adresi en fazla 500 karakter olabilir.")
  .refine((value) => {
    if (value.startsWith("/") && !value.startsWith("//")) {
      return true;
    }
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== "https:") return false;
      if (parsed.username || parsed.password) return false;
      if (isPrivateOrLocalHostname(parsed.hostname)) return false;
      return true;
    } catch {
      return false;
    }
  }, "Görsel adresi güvenli bir HTTPS bağlantısı veya geçerli bir yerel yol olmalıdır.");

export const updateTenantProfileSchema = z
  .object({
    name: z.string().trim().min(2, "İşletme adı en az 2 karakter olmalıdır.").max(120).optional(),
    description: z.string().trim().max(1000, "Açıklama en fazla 1000 karakter olabilir.").nullable().optional(),
    contactEmail: z.string().trim().email("Geçerli bir iletişim e-postası giriniz.").nullable().optional(),
    contactPhone: z
      .string()
      .trim()
      .regex(PHONE_REGEX, "Geçerli bir telefon numarası giriniz (örn. +902165550000).")
      .nullable()
      .optional(),
    city: z.string().trim().min(2).max(60).nullable().optional(),
    district: z.string().trim().min(2).max(60).nullable().optional(),
    address: z.string().trim().min(5).max(300).nullable().optional(),
    logoUrl: safeMediaUrlSchema.nullable().optional(),
    depositType: z.nativeEnum(DepositType).optional(),
    depositValue: z.number().int("Kapora değeri tamsayı olmalıdır.").min(1).max(10_000_000).optional(),
    depositTimeLimitMinutes: z
      .number()
      .int("Kapora ödeme süresi tamsayı dakika olmalıdır.")
      .min(5, "Kapora ödeme süresi en az 5 dakika olmalıdır.")
      .max(60, "Kapora ödeme süresi en fazla 60 dakika olabilir.")
      .optional(),
    holdTimeLimitMinutes: z
      .number()
      .int("Geçici kilit (hold) süresi tamsayı dakika olmalıdır.")
      .min(2, "Geçici kilit süresi en az 2 dakika olmalıdır.")
      .max(15, "Geçici kilit süresi en fazla 15 dakika olabilir.")
      .optional(),
    defaultSlotDurationMinutes: z.number().int().min(30).max(240).optional(),
    defaultStartIntervalMinutes: z.number().int().min(15).max(240).optional(),
    defaultBufferMinutes: z.number().int().min(0).max(60).optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.depositType === DepositType.PERCENTAGE &&
      val.depositValue !== undefined &&
      (val.depositValue < 1 || val.depositValue > 100)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["depositValue"],
        message: "Yüzdelik kapora oranı 1 ile 100 arasında olmalıdır.",
      });
    }
  });

export const createBranchSchema = z.object({
  name: z.string().trim().min(2, "Şube adı en az 2 karakter olmalıdır.").max(120),
  description: z.string().trim().max(500).nullable().optional(),
  city: z.string().trim().min(2, "İl bilgisi zorunludur.").max(60),
  district: z.string().trim().min(2, "İlçe bilgisi zorunludur.").max(60),
  address: z.string().trim().min(5, "Açık adres en az 5 karakter olmalıdır.").max(300).nullable().optional(),
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, "Geçerli bir şube telefonu giriniz.")
    .nullable()
    .optional(),
  email: z.string().trim().email("Geçerli bir şube e-postası giriniz.").nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

export const updateBranchSchema = createBranchSchema.partial();

export const createPitchSchema = z.object({
  branchId: z.string().trim().min(1, "Şube kimliği zorunludur."),
  name: z.string().trim().min(2, "Saha adı en az 2 karakter olmalıdır.").max(120),
  description: z.string().trim().max(1000, "Saha açıklaması en fazla 1000 karakter olabilir.").nullable().optional(),
  dimensions: z
    .string()
    .trim()
    .max(40, "Saha ölçüsü en fazla 40 karakter olabilir (örn. 30x50m).")
    .nullable()
    .optional(),
  pitchType: z.nativeEnum(PitchType).default(PitchType.OUTDOOR_SYNTHETIC),
  capacity: z
    .number()
    .int("Kapasite tamsayı olmalıdır.")
    .min(2, "Saha kapasitesi en az 2 kişi olmalıdır.")
    .max(44, "Saha kapasitesi en fazla 44 kişi olabilir.")
    .default(14),
  hasLighting: z.boolean().default(true),
  features: z
    .array(z.string().trim().min(1).max(60))
    .max(20, "En fazla 20 saha özelliği eklenebilir.")
    .default([]),
  photoUrls: z
    .array(safeMediaUrlSchema)
    .max(10, "En fazla 10 saha fotoğrafı eklenebilir.")
    .default([]),
  isActive: z.boolean().default(true),
});

export const updatePitchSchema = createPitchSchema.partial();

export const openingHoursItemSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  openTime: z.string().trim().regex(TIME_HHMM_REGEX, "Açılış saati HH:MM biçiminde olmalıdır."),
  closeTime: z.string().trim().regex(TIME_HHMM_REGEX, "Kapanış saati HH:MM biçiminde olmalıdır."),
  slotDurationMinutes: z.number().int().min(30).max(240),
  startIntervalMinutes: z.number().int().min(15).max(240),
  bufferDurationMinutes: z.number().int().min(0).max(60),
  isClosed: z.boolean().default(false),
});

export const upsertOpeningHoursSchema = z.object({
  pitchId: z.string().trim().min(1).nullable().optional().default(null),
  rules: z
    .array(openingHoursItemSchema)
    .min(1, "En az bir gün için çalışma saati kuralı gönderilmelidir.")
    .max(7, "En fazla 7 gün için çalışma saati tanımlanabilir."),
});

export const priceRuleItemSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6).nullable().default(null),
  startHour: z.number().int().min(0).max(23),
  endHour: z.number().int().min(0).max(23),
  priceInCents: z
    .number()
    .int("Fiyat kuruş cinsinden tamsayı olmalıdır.")
    .positive("Fiyat kuruş cinsinden 0'dan büyük olmalıdır.")
    .max(100_000_000),
  isNightTariff: z.boolean().default(false),
});

export const replacePriceRulesSchema = z.object({
  pitchId: z.string().trim().min(1).nullable().optional().default(null),
  rules: z
    .array(priceRuleItemSchema)
    .min(1, "En az bir fiyat kuralı tanımlanmalıdır.")
    .max(50, "Tek seferde en fazla 50 fiyat kuralı gönderilebilir."),
});

export const createBlackoutSchema = z
  .object({
    pitchId: z.string().trim().min(1).nullable().optional().default(null),
    startDateTime: z.string().datetime({ message: "Geçerli bir ISO başlangıç tarihi giriniz." }),
    endDateTime: z.string().datetime({ message: "Geçerli bir ISO bitiş tarihi giriniz." }),
    reason: z
      .string()
      .trim()
      .min(3, "Bloklama gerekçesi en az 3 karakter olmalıdır.")
      .max(250, "Bloklama gerekçesi en fazla 250 karakter olabilir."),
  })
  .refine(
    (data) => new Date(data.startDateTime).getTime() < new Date(data.endDateTime).getTime(),
    {
      path: ["endDateTime"],
      message: "Bitiş zamanı başlangıç zamanından sonra olmalıdır.",
    }
  );

export const calendarQuerySchema = z.object({
  view: z.enum(["day", "week"]).default("day"),
  date: z
    .string()
    .trim()
    .refine((v) => isValidBusinessDate(v), "Tarih YYYY-MM-DD biçiminde geçerli bir gün olmalıdır."),
  pitchId: z.string().trim().min(1).optional(),
});

export const createBookingRequestSchema = z.object({
  pitchId: z.string().trim().min(1, "Saha seçimi zorunludur."),
  startTime: z.string().datetime({ message: "Geçerli bir başlangıç zamanı (ISO UTC) gönderilmelidir." }),
  endTime: z.string().datetime({ message: "Geçerli bir bitiş zamanı (ISO UTC) gönderilmelidir." }),
  notes: z.string().trim().max(500).optional(),
  // İstemci fiyat gönderse dahi sunucu bu alanı yok sayar ve fiyatı kendi yeniden hesaplar (Kabul Kriteri 3)
  clientPriceInCents: z.number().optional(),
  clientDepositInCents: z.number().optional(),
});

