import { z } from "zod";
import { WaitlistStatus } from "@halisaha/database";

const ISO_DATETIME = z.string().datetime({ offset: true, message: "Geçerli bir ISO tarih-saat değeri giriniz." });
const YMD_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const joinWaitlistSchema = z
  .object({
    pitchId: z.string().trim().min(1, "Saha kimliği zorunludur."),
    startTime: ISO_DATETIME,
    endTime: ISO_DATETIME,
  })
  .strict();

export const cancelWaitlistEntrySchema = z
  .object({
    reason: z.string().trim().max(300, "İptal gerekçesi en fazla 300 karakter olabilir.").optional(),
  })
  .strict();

export const rejectOfferSchema = z
  .object({
    reason: z.string().trim().max(300, "Ret gerekçesi en fazla 300 karakter olabilir.").optional(),
  })
  .strict();

export const processWaitlistSchema = z
  .object({
    tenantId: z.string().trim().min(1).optional(),
  })
  .strict();

export const customerWaitlistQuerySchema = z.object({
  scope: z.enum(["active", "history", "all"]).default("all"),
});

export const tenantWaitlistQuerySchema = z.object({
  date: z.string().regex(YMD_REGEX, "Tarih YYYY-MM-DD biçiminde olmalıdır.").optional(),
  pitchId: z.string().trim().min(1).optional(),
  status: z.nativeEnum(WaitlistStatus).optional(),
});

export type JoinWaitlistInput = z.infer<typeof joinWaitlistSchema>;
export type CancelWaitlistEntryInput = z.infer<typeof cancelWaitlistEntrySchema>;
export type RejectOfferInput = z.infer<typeof rejectOfferSchema>;
export type ProcessWaitlistInput = z.infer<typeof processWaitlistSchema>;
export type CustomerWaitlistQuery = z.infer<typeof customerWaitlistQuerySchema>;
export type TenantWaitlistQuery = z.infer<typeof tenantWaitlistQuerySchema>;
