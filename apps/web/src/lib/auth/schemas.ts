import { z } from "zod";
import { TenantRole } from "@halisaha/database";

export const emailSchema = z
  .string({ required_error: "E-posta adresi zorunludur." })
  .trim()
  .toLowerCase()
  .email("Geçerli bir e-posta adresi giriniz.")
  .max(254, "E-posta adresi çok uzun.");

/**
 * Türkiye telefon numarası normalizasyonu (+905XXXXXXXXX veya uluslararası E.164 formatı).
 */
export const phoneSchema = z
  .string({ required_error: "Telefon numarası zorunludur." })
  .trim()
  .transform((val) => {
    const digitsAndPlus = val.replace(/[\s()-]/g, "");
    if (/^05\d{9}$/.test(digitsAndPlus)) {
      return `+9${digitsAndPlus}`;
    }
    if (/^5\d{9}$/.test(digitsAndPlus)) {
      return `+90${digitsAndPlus}`;
    }
    return digitsAndPlus;
  })
  .refine((val) => /^\+\d{10,15}$/.test(val), {
    message: "Geçerli bir telefon numarası giriniz (örn: +905551112233 veya 05551112233).",
  });

export const strongPasswordSchema = z
  .string({ required_error: "Parola zorunludur." })
  .min(8, "Parola en az 8 karakter olmalıdır.")
  .max(128, "Parola en fazla 128 karakter olabilir.")
  .regex(/[a-z]/, "Parola en az bir küçük harf içermelidir.")
  .regex(/[A-Z]/, "Parola en az bir büyük harf içermelidir.")
  .regex(/[0-9]/, "Parola en az bir rakam içermelidir.");

export const registerCustomerSchema = z.object({
  email: emailSchema,
  phone: phoneSchema,
  fullName: z
    .string({ required_error: "Ad Soyad zorunludur." })
    .trim()
    .min(2, "Ad Soyad en az 2 karakter olmalıdır.")
    .max(100, "Ad Soyad en fazla 100 karakter olabilir."),
  password: strongPasswordSchema,
  kvkkConsent: z.literal(true, {
    errorMap: () => ({ message: "KVKK aydınlatma metnini onaylamanız gerekmektedir." }),
  }),
  verificationChannel: z.enum(["EMAIL", "PHONE"]).default("EMAIL"),
});

export const registerOwnerSchema = registerCustomerSchema.extend({
  businessName: z
    .string({ required_error: "Tesis / İşletme adı zorunludur." })
    .trim()
    .min(2, "Tesis adı en az 2 karakter olmalıdır.")
    .max(120, "Tesis adı en fazla 120 karakter olabilir."),
  businessSlug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{2,80}$/, "URL kısa adı sadece küçük harf, rakam ve tire (-) içerebilir.")
    .optional(),
  companyType: z.enum(["INDIVIDUAL", "CORPORATE", "CLUB"], {
    errorMap: () => ({ message: "Geçerli bir işletme türü seçiniz." }),
  }),
  taxNumber: z
    .string({ required_error: "Vergi No veya T.C. Kimlik No zorunludur." })
    .trim()
    .regex(/^\d{10,11}$/, "Vergi No 10 haneli, Şahıs/TCKN 11 haneli rakam olmalıdır."),
  taxOffice: z
    .string({ required_error: "Vergi dairesi zorunludur." })
    .trim()
    .min(2, "Vergi dairesi en az 2 karakter olmalıdır.")
    .max(80, "Vergi dairesi en fazla 80 karakter olabilir."),
  iban: z
    .string({ required_error: "İşletme IBAN numarası zorunludur." })
    .trim()
    .transform((val) => val.replace(/\s+/g, "").toUpperCase())
    .refine((val) => /^TR\d{24}$/.test(val), {
      message: "Geçerli bir TR IBAN giriniz (TR ile başlayan 26 karakter).",
    }),
  city: z
    .string({ required_error: "İl bilgisi zorunludur." })
    .trim()
    .min(2, "İl en az 2 karakter olmalıdır.")
    .max(60, "İl en fazla 60 karakter olabilir."),
  district: z
    .string({ required_error: "İlçe bilgisi zorunludur." })
    .trim()
    .min(2, "İlçe en az 2 karakter olmalıdır.")
    .max(60, "İlçe en fazla 60 karakter olabilir."),
  address: z
    .string({ required_error: "Açık adres zorunludur." })
    .trim()
    .min(5, "Açık adres en az 5 karakter olmalıdır.")
    .max(250, "Açık adres en fazla 250 karakter olabilir."),
  contactPhone: phoneSchema.optional(),
  contactEmail: emailSchema.optional(),
  description: z
    .string()
    .trim()
    .max(500, "Tesis açıklaması en fazla 500 karakter olabilir.")
    .optional(),
});

export const verifyContactSchema = z.object({
  userId: z.string().uuid("Geçersiz kullanıcı kimliği."),
  channel: z.enum(["EMAIL", "PHONE"]),
  code: z
    .string({ required_error: "Doğrulama kodu zorunludur." })
    .trim()
    .min(6, "Doğrulama kodu 6 haneli olmalıdır.")
    .max(128),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ required_error: "Parola zorunludur." }).min(1, "Parola zorunludur.").max(128),
});

export const verifyMfaChallengeSchema = z.object({
  challengeToken: z.string().min(16, "Geçersiz MFA doğrulama anahtarı."),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "6 haneli doğrulama kodunu giriniz."),
});

export const enableMfaSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "6 haneli doğrulama kodunu giriniz."),
});

export const reauthenticateSchema = z
  .object({
    password: z.string().min(1).max(128).optional(),
    mfaCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "6 haneli doğrulama kodunu giriniz.")
      .optional(),
  })
  .refine((data) => Boolean(data.password || data.mfaCode), {
    message: "Yeniden doğrulama için parola veya MFA kodu gereklidir.",
  });

export const forgotPasswordSchema = z
  .object({
    channel: z.enum(["EMAIL", "PHONE"]).optional(),
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
  })
  .superRefine((data, ctx) => {
    const channel = data.channel ?? "EMAIL";
    if (channel === "PHONE") {
      if (!data.phone) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["phone"],
          message: "Telefon numarası zorunludur.",
        });
      }
    } else if (!data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["email"],
        message: "E-posta adresi zorunludur.",
      });
    }
  });

export const resetPasswordSchema = z.union([
  z.object({
    token: z.string().min(16, "Geçersiz parola sıfırlama bağlantısı."),
    newPassword: strongPasswordSchema,
  }),
  z
    .object({
      channel: z.enum(["EMAIL", "PHONE"]).default("EMAIL"),
      email: emailSchema.optional(),
      phone: phoneSchema.optional(),
      code: z
        .string({ required_error: "Doğrulama kodu zorunludur." })
        .trim()
        .regex(/^\d{6}$/, "6 haneli doğrulama kodunu giriniz."),
      newPassword: strongPasswordSchema,
    })
    .superRefine((data, ctx) => {
      if (data.channel === "PHONE" && !data.phone) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["phone"],
          message: "Telefon numarası zorunludur.",
        });
      }
      if (data.channel === "EMAIL" && !data.email) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["email"],
          message: "E-posta adresi zorunludur.",
        });
      }
    }),
]);

export const createInvitationSchema = z.object({
  tenantId: z.string().uuid("Geçerli bir işletme (tenant) seçilmelidir."),
  email: emailSchema,
  phone: phoneSchema.optional(),
  role: z.nativeEnum(TenantRole),
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(16, "Geçersiz davet bağlantısı."),
  fullName: z.string().trim().min(2, "Ad Soyad en az 2 karakter olmalıdır.").max(100).optional(),
  phone: phoneSchema.optional(),
  password: strongPasswordSchema.optional(),
});

