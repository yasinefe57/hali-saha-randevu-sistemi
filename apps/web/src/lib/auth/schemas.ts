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

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().min(16, "Geçersiz parola sıfırlama bağlantısı."),
  newPassword: strongPasswordSchema,
});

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

