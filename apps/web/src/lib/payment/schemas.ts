import { z } from "zod";
import { PaymentStatus, isValidBusinessDate } from "@halisaha/database";

export const paymentProviderNameSchema = z.enum(["mock", "iyzico", "paytr"]);
export type PaymentProviderName = z.infer<typeof paymentProviderNameSchema>;

export const initiateDepositPaymentSchema = z.object({
  bookingId: z.string().trim().min(1, "Rezervasyon kimliği zorunludur."),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "Idempotency anahtarı en az 8 karakter olmalıdır.")
    .max(120, "Idempotency anahtarı en fazla 120 karakter olabilir.")
    .optional(),
  provider: paymentProviderNameSchema.optional(),
});

export const mockCompleteCheckoutSchema = z.object({
  attemptId: z.string().trim().min(1, "Ödeme denemesi kimliği zorunludur."),
  outcome: z.enum(["SUCCESS", "FAILED", "CANCELLED"]),
  failureReason: z.string().trim().max(250).optional(),
});

export const refundDepositSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, "İade gerekçesi en az 5 karakter olmalıdır.")
    .max(300, "İade gerekçesi en fazla 300 karakter olabilir."),
});

export const expirePaymentsRequestSchema = z.object({
  tenantId: z.string().trim().min(1).optional(),
});

export const reconcilePaymentsRequestSchema = z.object({
  tenantId: z.string().trim().min(1).optional(),
  sinceHours: z.coerce
    .number()
    .int()
    .min(1, "En az 1 saatlik aralık belirtilmelidir.")
    .max(24 * 30, "Uzlaştırma aralığı en fazla 30 gün olabilir.")
    .default(24),
});

export const tenantPaymentsQuerySchema = z.object({
  status: z.nativeEnum(PaymentStatus).optional(),
  date: z
    .string()
    .trim()
    .refine((v) => isValidBusinessDate(v), "Tarih YYYY-MM-DD biçiminde olmalıdır.")
    .optional(),
});

export const webhookPayloadSchema = z.object({
  eventId: z.string().trim().min(4, "Webhook eventId zorunludur.").max(128),
  eventType: z.enum([
    "payment.succeeded",
    "payment.failed",
    "payment.cancelled",
    "payment.refunded",
  ]),
  providerTxId: z.string().trim().min(2, "Sağlayıcı işlem kimliği zorunludur.").max(128),
  attemptId: z.string().trim().min(1).max(128).optional(),
  amountInCents: z.number().int().nonnegative("Ödeme tutarı negatif olamaz."),
  failureReason: z.string().trim().max(300).optional(),
  occurredAt: z.string().datetime().optional(),
});
