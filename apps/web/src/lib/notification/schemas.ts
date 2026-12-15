import { NotificationChannel, NotificationOutboxStatus, NotificationType } from "@halisaha/database";
import { z } from "zod";

const hhMmRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const updateNotificationPreferencesSchema = z
  .object({
    emailTransactional: z.boolean().optional(),
    smsTransactional: z.boolean().optional(),
    whatsappTransactional: z.boolean().optional(),
    emailReminders: z.boolean().optional(),
    smsReminders: z.boolean().optional(),
    whatsappReminders: z.boolean().optional(),
    emailMarketing: z.boolean().optional(),
    smsMarketing: z.boolean().optional(),
    whatsappMarketing: z.boolean().optional(),
    reminder24hEnabled: z.boolean().optional(),
    reminder2hEnabled: z.boolean().optional(),
    quietHoursStart: z
      .string()
      .regex(hhMmRegex, "Sessiz saat başlangıcı HH:MM formatında olmalıdır (ör. 23:00).")
      .nullable()
      .optional(),
    quietHoursEnd: z
      .string()
      .regex(hhMmRegex, "Sessiz saat bitişi HH:MM formatında olmalıdır (ör. 08:00).")
      .nullable()
      .optional(),
    kvkkMarketingConsentAccepted: z.boolean().optional(),
    kvkkWhatsappConsentAccepted: z.boolean().optional(),
    policyVersion: z.string().trim().min(2).max(40).optional(),
    source: z.string().trim().min(2).max(80).optional(),
  })
  .refine(
    (data) => {
      const hasStart = data.quietHoursStart !== undefined;
      const hasEnd = data.quietHoursEnd !== undefined;
      if (!hasStart && !hasEnd) return true;
      const startNull = data.quietHoursStart === null;
      const endNull = data.quietHoursEnd === null;
      if (startNull && endNull) return true;
      return Boolean(data.quietHoursStart && data.quietHoursEnd);
    },
    {
      message: "Sessiz saat aralığı için hem başlangıç hem bitiş saati birlikte verilmelidir.",
      path: ["quietHoursStart"],
    }
  );

export const upsertNotificationTemplateSchema = z
  .object({
    type: z.nativeEnum(NotificationType),
    channel: z.nativeEnum(NotificationChannel),
    locale: z.string().trim().min(2).max(16).default("tr-TR"),
    subjectTemplate: z
      .string()
      .trim()
      .max(200, "Konu şablonu en fazla 200 karakter olabilir.")
      .nullable()
      .optional(),
    bodyTemplate: z
      .string()
      .trim()
      .min(5, "Mesaj şablonu en az 5 karakter olmalıdır.")
      .max(2000, "Mesaj şablonu en fazla 2000 karakter olabilir."),
    providerTemplateId: z.string().trim().min(2).max(120).nullable().optional(),
    isApproved: z.boolean().optional(),
  })
  .refine(
    (data) => {
      if (data.channel === NotificationChannel.WHATSAPP) {
        return Boolean(data.providerTemplateId && data.providerTemplateId.trim().length >= 2);
      }
      return true;
    },
    {
      message: "WhatsApp kanalı şablonlarında providerTemplateId alanı zorunludur.",
      path: ["providerTemplateId"],
    }
  );

export const processNotificationsSchema = z.object({
  tenantId: z.string().uuid("Geçerli bir işletme kimliği belirtiniz.").optional(),
  batchSize: z.number().int().min(1).max(200).optional(),
  includeReminders: z.boolean().optional(),
});

export const outboxQuerySchema = z.object({
  status: z.nativeEnum(NotificationOutboxStatus).optional(),
  channel: z.nativeEnum(NotificationChannel).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const retryOutboxSchema = z.object({
  reason: z.string().trim().min(3).max(300).optional(),
});
