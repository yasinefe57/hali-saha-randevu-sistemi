import { z } from "zod";
import { BookingStatus, isValidBusinessDate } from "@halisaha/database";

const PHONE_REGEX = /^\+?[0-9]{10,15}$/;

export const availabilityQuerySchema = z.object({
  slug: z.string().trim().min(1, "İşletme kısa adı (slug) zorunludur."),
  date: z
    .string()
    .trim()
    .refine((v) => isValidBusinessDate(v), "Tarih YYYY-MM-DD biçiminde geçerli bir gün olmalıdır."),
  branchId: z.string().trim().min(1).optional(),
  pitchId: z.string().trim().min(1).optional(),
  durationMinutes: z.coerce
    .number()
    .int("Süre tamsayı olmalıdır.")
    .min(30, "Süre en az 30 dakika olmalıdır.")
    .max(240, "Süre en fazla 240 dakika olabilir.")
    .optional(),
});

export const confirmHoldRequestSchema = z.object({
  notes: z
    .string()
    .trim()
    .max(500, "Rezervasyon notu en fazla 500 karakter olabilir.")
    .optional(),
});

export const cancelBookingRequestSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "İptal açıklaması en az 3 karakter olmalıdır.")
    .max(300, "İptal açıklaması en fazla 300 karakter olabilir.")
    .optional()
    .default("Müşteri kendi isteğiyle rezervasyonu iptal etti"),
});

export const customerBookingsQuerySchema = z.object({
  scope: z.enum(["all", "active", "history"]).default("all"),
});

export const tenantBookingsQuerySchema = z.object({
  date: z
    .string()
    .trim()
    .refine((v) => isValidBusinessDate(v), "Tarih YYYY-MM-DD biçiminde olmalıdır.")
    .optional(),
  pitchId: z.string().trim().min(1).optional(),
  status: z.nativeEnum(BookingStatus).optional(),
});

export const createManualBookingSchema = z.object({
  pitchId: z.string().trim().min(1, "Saha seçimi zorunludur."),
  startTime: z
    .string()
    .datetime({ message: "Geçerli bir başlangıç zamanı (ISO UTC) gönderilmelidir." }),
  endTime: z
    .string()
    .datetime({ message: "Geçerli bir bitiş zamanı (ISO UTC) gönderilmelidir." }),
  initialStatus: z.enum(["DEPOSIT_PENDING", "CONFIRMED"]).default("DEPOSIT_PENDING"),
  customerName: z
    .string()
    .trim()
    .min(2, "Müşteri veya takım adı en az 2 karakter olmalıdır.")
    .max(120, "Müşteri veya takım adı en fazla 120 karakter olabilir."),
  customerPhone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, "Geçerli bir telefon numarası giriniz (örn. +905551112233).")
    .optional(),
  notes: z.string().trim().max(500).optional(),
  reason: z
    .string()
    .trim()
    .min(5, "Manuel rezervasyon gerekçesi en az 5 karakter olmalıdır.")
    .max(300, "Gerekçe en fazla 300 karakter olabilir."),
});

export const adminBookingStatusTransitionSchema = z.object({
  status: z.enum(["CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"]),
  reason: z
    .string()
    .trim()
    .min(5, "Durum değişikliği gerekçesi en az 5 karakter olmalıdır.")
    .max(300, "Gerekçe en fazla 300 karakter olabilir."),
});

export const expireBookingsRequestSchema = z.object({
  tenantId: z.string().trim().min(1).optional(),
});

