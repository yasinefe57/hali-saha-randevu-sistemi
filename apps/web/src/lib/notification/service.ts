import {
  AuditAction,
  ConsentAction,
  NOTIFICATION_CHANNEL_LABELS,
  NOTIFICATION_OUTBOX_STATUS_LABELS,
  NOTIFICATION_TYPE_LABELS,
  NotificationCategory,
  NotificationChannel,
  NotificationOutboxStatus,
  NotificationType,
  buildTemplateKey,
  computeNextOutboxAttemptAt,
  DEFAULT_USER_NOTIFICATION_PREFERENCES,
  evaluateDueMatchReminders,
  evaluateNotificationDeliveryPolicy,
  evaluateQuietHours,
  getDefaultNotificationTemplate,
  getNotificationCategoryForType,
  getLocalDateTimeParts,
  maskRecipientForDisplay,
  maskSensitiveNotificationBody,
  renderNotificationTemplate,
  type NotificationPreferenceSnapshot,
} from "@halisaha/database";
import { kurusToTlString, logger } from "@halisaha/shared";
import {
  requireAuthenticated,
  requirePlatformPermission,
  requireTenantPermission,
  type AuthenticatedActor,
} from "@/lib/auth";
import { getVenueService, type VenueRepository } from "@/lib/venue";
import {
  NotificationAdapterRegistry,
  NotificationProviderError,
} from "./adapters";
import { NotificationError } from "./errors";
import {
  PrismaNotificationRepository,
  type CommunicationConsentItem,
  type InAppNotificationRecord,
  type NotificationRepository,
  type NotificationTemplateRecord,
  type OutboxRecord,
  type OutboxWithAttemptsRecord,
  type UserNotificationPreferenceRecord,
} from "./repository";
import {
  outboxQuerySchema,
  processNotificationsSchema,
  retryOutboxSchema,
  updateNotificationPreferencesSchema,
  upsertNotificationTemplateSchema,
} from "./schemas";

export interface SerializedNotificationDto {
  id: string;
  tenantId: string | null;
  userId: string;
  channel: NotificationChannel;
  type: NotificationType;
  typeLabel: string;
  title: string;
  content: string;
  templateKey: string | null;
  templateVersion: number | null;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  sentAt: string | null;
  createdAt: string;
}

export interface SerializedOutboxDto {
  id: string;
  tenantId: string | null;
  userId: string | null;
  channel: NotificationChannel;
  channelLabel: string;
  type: NotificationType;
  typeLabel: string;
  category: NotificationCategory;
  recipientMasked: string;
  subject: string | null;
  bodyPreview: string;
  templateKey: string;
  templateVersion: number;
  providerTemplateId: string | null;
  entityType: string | null;
  entityId: string | null;
  status: NotificationOutboxStatus;
  statusLabel: string;
  provider: string | null;
  providerMessageId: string | null;
  attemptCount: number;
  maxAttempts: number;
  nextAttemptAt: string;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  sentAt: string | null;
  createdAt: string;
  deliveryAttempts: Array<{
    id: string;
    attemptNumber: number;
    provider: string;
    status: string;
    providerMessageId: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    isRetryable: boolean;
    durationMs: number;
    attemptedAt: string;
  }>;
}

export interface SerializedTemplateDto {
  id: string;
  tenantId: string | null;
  type: NotificationType;
  typeLabel: string;
  channel: NotificationChannel;
  channelLabel: string;
  version: number;
  locale: string;
  subjectTemplate: string | null;
  bodyTemplate: string;
  providerTemplateId: string | null;
  isApproved: boolean;
  isActive: boolean;
  isBuiltInDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedPreferenceDto extends NotificationPreferenceSnapshot {
  userId: string;
  updatedAt: string;
}

export interface SerializedConsentDto {
  id: string;
  channel: NotificationChannel;
  channelLabel: string;
  category: NotificationCategory;
  action: ConsentAction;
  policyVersion: string;
  source: string;
  recordedAt: string;
}

export interface OutboxProcessSummary {
  remindersScheduledCount: number;
  claimedCount: number;
  sentCount: number;
  failedCount: number;
  deadLetterCount: number;
  rescheduledQuietHoursCount: number;
}

function formatLocalHhMm(dateUtc: Date, timezone: string): string {
  const parts = getLocalDateTimeParts(dateUtc, timezone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function serializeInAppNotification(n: InAppNotificationRecord): SerializedNotificationDto {
  return {
    id: n.id,
    tenantId: n.tenantId,
    userId: n.userId,
    channel: n.channel,
    type: n.type,
    typeLabel: NOTIFICATION_TYPE_LABELS[n.type],
    title: n.title,
    content: n.content,
    templateKey: n.templateKey,
    templateVersion: n.templateVersion,
    entityType: n.entityType,
    entityId: n.entityId,
    isRead: n.isRead,
    sentAt: n.sentAt ? n.sentAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}

function serializeOutbox(row: OutboxWithAttemptsRecord): SerializedOutboxDto {
  const maskedBody = maskSensitiveNotificationBody(row.type, row.body);
  return {
    id: row.id,
    tenantId: row.tenantId,
    userId: row.userId,
    channel: row.channel,
    channelLabel: NOTIFICATION_CHANNEL_LABELS[row.channel],
    type: row.type,
    typeLabel: NOTIFICATION_TYPE_LABELS[row.type],
    category: row.category,
    recipientMasked: maskRecipientForDisplay(row.channel, row.recipient),
    subject: row.subject,
    bodyPreview: maskedBody.length > 220 ? `${maskedBody.slice(0, 217)}...` : maskedBody,
    templateKey: row.templateKey,
    templateVersion: row.templateVersion,
    providerTemplateId: row.providerTemplateId,
    entityType: row.entityType,
    entityId: row.entityId,
    status: row.status,
    statusLabel: NOTIFICATION_OUTBOX_STATUS_LABELS[row.status],
    provider: row.provider,
    providerMessageId: row.providerMessageId,
    attemptCount: row.attemptCount,
    maxAttempts: row.maxAttempts,
    nextAttemptAt: row.nextAttemptAt.toISOString(),
    lastErrorCode: row.lastErrorCode,
    lastErrorMessage: row.lastErrorMessage,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    deliveryAttempts: row.deliveryAttempts.map((a) => ({
      id: a.id,
      attemptNumber: a.attemptNumber,
      provider: a.provider,
      status: a.status,
      providerMessageId: a.providerMessageId,
      errorCode: a.errorCode,
      errorMessage: a.errorMessage,
      isRetryable: a.isRetryable,
      durationMs: a.durationMs,
      attemptedAt: a.attemptedAt.toISOString(),
    })),
  };
}

function serializeTemplate(
  t: NotificationTemplateRecord,
  isBuiltInDefault = false
): SerializedTemplateDto {
  return {
    id: t.id,
    tenantId: t.tenantId,
    type: t.type,
    typeLabel: NOTIFICATION_TYPE_LABELS[t.type],
    channel: t.channel,
    channelLabel: NOTIFICATION_CHANNEL_LABELS[t.channel],
    version: t.version,
    locale: t.locale,
    subjectTemplate: t.subjectTemplate,
    bodyTemplate: t.bodyTemplate,
    providerTemplateId: t.providerTemplateId,
    isApproved: t.isApproved,
    isActive: t.isActive,
    isBuiltInDefault,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

function serializePreference(
  userId: string,
  pref: UserNotificationPreferenceRecord | null
): SerializedPreferenceDto {
  const base = pref ?? DEFAULT_USER_NOTIFICATION_PREFERENCES;
  return {
    userId,
    emailTransactional: base.emailTransactional,
    smsTransactional: base.smsTransactional,
    whatsappTransactional: base.whatsappTransactional,
    emailReminders: base.emailReminders,
    smsReminders: base.smsReminders,
    whatsappReminders: base.whatsappReminders,
    emailMarketing: base.emailMarketing,
    smsMarketing: base.smsMarketing,
    whatsappMarketing: base.whatsappMarketing,
    reminder24hEnabled: base.reminder24hEnabled,
    reminder2hEnabled: base.reminder2hEnabled,
    quietHoursStart: base.quietHoursStart,
    quietHoursEnd: base.quietHoursEnd,
    updatedAt: (pref?.updatedAt ?? new Date()).toISOString(),
  };
}

function serializeConsent(c: CommunicationConsentItem): SerializedConsentDto {
  return {
    id: c.id,
    channel: c.channel,
    channelLabel: NOTIFICATION_CHANNEL_LABELS[c.channel],
    category: c.category,
    action: c.action,
    policyVersion: c.policyVersion,
    source: c.source,
    recordedAt: c.recordedAt.toISOString(),
  };
}

export class NotificationService {
  private readonly notificationRepoOverride?: NotificationRepository | undefined;
  private readonly venueRepoOverride?: VenueRepository | undefined;
  private readonly adapters: NotificationAdapterRegistry;
  private readonly clockOverride?: (() => Date) | undefined;

  constructor(options?: {
    notificationRepo?: NotificationRepository | undefined;
    venueRepo?: VenueRepository | undefined;
    adapters?: NotificationAdapterRegistry | undefined;
    clock?: (() => Date) | undefined;
  }) {
    this.notificationRepoOverride = options?.notificationRepo;
    this.venueRepoOverride = options?.venueRepo;
    this.adapters = options?.adapters ?? new NotificationAdapterRegistry();
    this.clockOverride = options?.clock;
  }

  private get repo(): NotificationRepository {
    return this.notificationRepoOverride ?? new PrismaNotificationRepository();
  }

  private get venueRepo(): VenueRepository {
    return this.venueRepoOverride ?? getVenueService().getRepository();
  }

  public getRepository(): NotificationRepository {
    return this.repo;
  }

  public getAdapters(): NotificationAdapterRegistry {
    return this.adapters;
  }

  private now(): Date {
    return this.clockOverride ? this.clockOverride() : getVenueService().getNow();
  }

  private async resolveTemplate(
    tenantId: string | null,
    type: NotificationType,
    channel: NotificationChannel
  ): Promise<{
    version: number;
    subjectTemplate: string | null;
    bodyTemplate: string;
    providerTemplateId: string | null;
    isApproved: boolean;
  } | null> {
    const dbTemplate = await this.repo.resolveEffectiveTemplate(tenantId, type, channel);
    if (dbTemplate) {
      return {
        version: dbTemplate.version,
        subjectTemplate: dbTemplate.subjectTemplate,
        bodyTemplate: dbTemplate.bodyTemplate,
        providerTemplateId: dbTemplate.providerTemplateId,
        isApproved: dbTemplate.isApproved,
      };
    }

    const fallback = getDefaultNotificationTemplate(type, channel);
    if (!fallback) return null;

    return {
      version: 1,
      subjectTemplate: fallback.subjectTemplate,
      bodyTemplate: fallback.bodyTemplate,
      providerTemplateId: fallback.providerTemplateId,
      isApproved: fallback.isApproved,
    };
  }

  // ---------------------------------------------------------------------------
  // 1. OUTBOX KAYDI VE SAĞLAYICI DAYANIKLI TESLİMAT (TRANSACTIONAL OUTBOX)
  // ---------------------------------------------------------------------------

  async enqueueAndDispatchNotification(params: {
    tenantId: string | null;
    userId: string | null;
    type: NotificationType;
    category?: NotificationCategory | undefined;
    channels: NotificationChannel[];
    explicitExternalChannels?: NotificationChannel[] | undefined;
    variables: Record<string, string | number | null | undefined>;
    entityType?: string | null | undefined;
    entityId?: string | null | undefined;
    dedupeBaseKey: string;
    recipientOverrides?: Partial<Record<NotificationChannel, string>> | undefined;
    timezone?: string | undefined;
    autoDispatch?: boolean | undefined;
    now?: Date | undefined;
  }): Promise<{
    inAppNotificationId: string | null;
    outboxIds: string[];
  }> {
    const effectiveNow = params.now ?? this.now();
    const category = params.category ?? getNotificationCategoryForType(params.type);
    const timezone = params.timezone || "Europe/Istanbul";

    const [userContact, prefRecord, consentRecords] = params.userId
      ? await Promise.all([
          this.repo.getUserContactById(params.userId),
          this.repo.getUserPreferences(params.userId),
          this.repo.listUserConsentRecords(params.userId, 100),
        ])
      : [null, null, []];

    const preferences: NotificationPreferenceSnapshot =
      prefRecord ?? DEFAULT_USER_NOTIFICATION_PREFERENCES;

    const templateVariables: Record<string, string | number | null | undefined> = {
      userName: userContact?.fullName ?? "Değerli Kullanıcımız",
      ...params.variables,
    };

    let inAppNotificationId: string | null = null;
    const outboxIds: string[] = [];

    // 1) Uygulama içi bildirim (SYSTEM)
    if (params.channels.includes(NotificationChannel.SYSTEM) && params.userId) {
      const tpl = await this.resolveTemplate(params.tenantId, params.type, NotificationChannel.SYSTEM);
      if (tpl) {
        const title = renderNotificationTemplate(
          tpl.subjectTemplate ?? NOTIFICATION_TYPE_LABELS[params.type],
          templateVariables
        );
        const content = renderNotificationTemplate(tpl.bodyTemplate, templateVariables);

        const createdInApp = await this.repo.createInAppNotificationIdempotent({
          tenantId: params.tenantId,
          userId: params.userId,
          type: params.type,
          title,
          content,
          templateKey: buildTemplateKey(params.type, NotificationChannel.SYSTEM),
          templateVersion: tpl.version,
          entityType: params.entityType ?? null,
          entityId: params.entityId ?? null,
          dedupeKey: `${params.dedupeBaseKey}:SYSTEM`,
          now: effectiveNow,
        });
        inAppNotificationId = createdInApp.notification.id;
      }
    }

    // 2) Harici kanallar (EMAIL, SMS, WHATSAPP) — Outbox üzerinden güvenilir teslimat
    const externalChannels = params.channels.filter((c) => c !== NotificationChannel.SYSTEM);
    const explicitSet = new Set(params.explicitExternalChannels ?? []);

    for (const channel of externalChannels) {
      const recipient =
        params.recipientOverrides?.[channel] ??
        (channel === NotificationChannel.EMAIL ? userContact?.email : userContact?.phone) ??
        null;

      if (!recipient) continue;

      const tpl = await this.resolveTemplate(params.tenantId, params.type, channel);
      if (!tpl) continue;

      const policyDecision = evaluateNotificationDeliveryPolicy({
        type: params.type,
        channel,
        category,
        preferences,
        consents: consentRecords,
        templateApproved: tpl.isApproved,
        providerTemplateId: tpl.providerTemplateId,
      });

      // Kullanıcı kanal tercihini varsayılan olarak kapalı bıraktıysa (ör. WhatsApp kapalı),
      // açıkça hedeflenmemişse outbox'a gereksiz SUPPRESSED satırı eklemeyelim.
      if (!policyDecision.allowed) {
        const shouldRecordSuppressed =
          explicitSet.has(channel) ||
          policyDecision.code === "CONSENT_REQUIRED" ||
          policyDecision.code === "WHATSAPP_TEMPLATE_UNAPPROVED";

        if (!shouldRecordSuppressed) {
          continue;
        }

        const subject = tpl.subjectTemplate
          ? renderNotificationTemplate(tpl.subjectTemplate, templateVariables)
          : null;
        const body = renderNotificationTemplate(tpl.bodyTemplate, templateVariables);

        const suppressedRes = await this.repo.enqueueOutboxIdempotent({
          tenantId: params.tenantId,
          userId: params.userId,
          notificationId: inAppNotificationId,
          channel,
          type: params.type,
          category,
          recipient,
          subject,
          body,
          templateKey: buildTemplateKey(params.type, channel),
          templateVersion: tpl.version,
          providerTemplateId: tpl.providerTemplateId,
          payloadJson: null,
          entityType: params.entityType ?? null,
          entityId: params.entityId ?? null,
          dedupeKey: `${params.dedupeBaseKey}:${channel}`,
          status: NotificationOutboxStatus.SUPPRESSED,
          nextAttemptAt: effectiveNow,
          lastErrorCode: policyDecision.code,
          lastErrorMessage: policyDecision.reason,
          now: effectiveNow,
        });
        outboxIds.push(suppressedRes.entry.id);
        continue;
      }

      const subject = tpl.subjectTemplate
        ? renderNotificationTemplate(tpl.subjectTemplate, templateVariables)
        : null;
      const body = renderNotificationTemplate(tpl.bodyTemplate, templateVariables);

      // Sessiz saat kontrolü (yalnızca REMINDER ve MARKETING için)
      let nextAttemptAt = effectiveNow;
      if (category !== NotificationCategory.TRANSACTIONAL) {
        const quiet = evaluateQuietHours(
          effectiveNow,
          timezone,
          preferences.quietHoursStart,
          preferences.quietHoursEnd
        );
        if (quiet.inQuietHours && quiet.resumeAtUtc) {
          nextAttemptAt = quiet.resumeAtUtc;
        }
      }

      const enqueued = await this.repo.enqueueOutboxIdempotent({
        tenantId: params.tenantId,
        userId: params.userId,
        notificationId: inAppNotificationId,
        channel,
        type: params.type,
        category,
        recipient,
        subject,
        body,
        templateKey: buildTemplateKey(params.type, channel),
        templateVersion: tpl.version,
        providerTemplateId: tpl.providerTemplateId,
        payloadJson: null,
        entityType: params.entityType ?? null,
        entityId: params.entityId ?? null,
        dedupeKey: `${params.dedupeBaseKey}:${channel}`,
        status: NotificationOutboxStatus.PENDING,
        nextAttemptAt,
        now: effectiveNow,
      });

      outboxIds.push(enqueued.entry.id);

      // Yeni eklendiyse ve zamanı gelmişse anında en iyi çaba (best-effort) gönderimi dene;
      // Sağlayıcı kapalıysa bile hata YUKARI FIRLATILMAZ, FAILED/backoff ile kuyrukta kalır!
      if (
        enqueued.inserted &&
        params.autoDispatch !== false &&
        enqueued.entry.status === NotificationOutboxStatus.PENDING &&
        enqueued.entry.nextAttemptAt.getTime() <= effectiveNow.getTime()
      ) {
        await this.dispatchOutboxEntrySafe(enqueued.entry, effectiveNow);
      }
    }

    return { inAppNotificationId, outboxIds };
  }

  private async dispatchOutboxEntrySafe(
    entry: OutboxRecord,
    now: Date
  ): Promise<"SENT" | "FAILED" | "DEAD_LETTER"> {
    const adapter = this.adapters.get(entry.channel);
    const attemptNumber = entry.attemptCount + 1;
    const startMs = Date.now();

    if (!adapter) {
      const nextAt = computeNextOutboxAttemptAt(now, attemptNumber);
      const failRes = await this.repo.markOutboxFailed({
        outboxId: entry.id,
        attemptNumber,
        provider: "unconfigured",
        errorCode: "ADAPTER_NOT_FOUND",
        errorMessage: `${entry.channel} kanalı için sağlayıcı adapter'ı bulunamadı.`,
        isRetryable: false,
        nextAttemptAt: nextAt,
        durationMs: Date.now() - startMs,
        now,
      });
      return failRes.movedToDeadLetter ? "DEAD_LETTER" : "FAILED";
    }

    try {
      const result = await adapter.send({
        outboxId: entry.id,
        channel: entry.channel,
        type: entry.type,
        recipient: entry.recipient,
        subject: entry.subject,
        body: entry.body,
        providerTemplateId: entry.providerTemplateId,
        dedupeKey: entry.dedupeKey,
      });

      await this.repo.markOutboxSent({
        outboxId: entry.id,
        attemptNumber,
        provider: result.provider,
        providerMessageId: result.providerMessageId,
        durationMs: Date.now() - startMs,
        now,
      });

      return "SENT";
    } catch (error) {
      const providerErr =
        error instanceof NotificationProviderError
          ? error
          : new NotificationProviderError(
              "PROVIDER_DISPATCH_ERROR",
              error instanceof Error ? error.message : "Bilinmeyen sağlayıcı hatası",
              true
            );

      const nextAt = computeNextOutboxAttemptAt(now, attemptNumber);
      const failRes = await this.repo.markOutboxFailed({
        outboxId: entry.id,
        attemptNumber,
        provider: adapter.providerName,
        errorCode: providerErr.code,
        errorMessage: providerErr.message,
        isRetryable: providerErr.isRetryable,
        nextAttemptAt: nextAt,
        durationMs: Date.now() - startMs,
        now,
      });

      if (failRes.movedToDeadLetter) {
        await this.venueRepo.writeAuditLog({
          tenantId: entry.tenantId,
          actorId: null,
          action: AuditAction.NOTIFICATION_DISPATCH_FAILED,
          entityType: "NotificationOutbox",
          entityId: entry.id,
          reason: `Bildirim teslimatı kalıcı olarak başarısız oldu (${providerErr.code})`,
          details: JSON.stringify({
            channel: entry.channel,
            type: entry.type,
            attemptCount: attemptNumber,
          }),
          ipAddress: null,
        });
      }

      logger.warn("Bildirim teslimatı başarısız oldu; outbox tekrar kuyruğuna alındı", {
        outboxId: entry.id,
        channel: entry.channel,
        type: entry.type,
        attemptNumber,
        errorCode: providerErr.code,
        movedToDeadLetter: failRes.movedToDeadLetter,
      });

      return failRes.movedToDeadLetter ? "DEAD_LETTER" : "FAILED";
    }
  }

  // ---------------------------------------------------------------------------
  // 2. MAÇ ÖNCESİ HATIRLATMA (24 SAAT / 2 SAAT) VE OUTBOX İŞLEYİCİ WORKER
  // ---------------------------------------------------------------------------

  async scheduleDueMatchReminders(
    nowOverride?: Date,
    tenantId?: string
  ): Promise<number> {
    const effectiveNow = nowOverride ?? this.now();
    const windowEnd = new Date(effectiveNow.getTime() + 24 * 60 * 60 * 1000);

    const bookings = await this.repo.listConfirmedBookingsInStartWindow({
      windowStartUtc: effectiveNow,
      windowEndUtc: windowEnd,
      tenantId,
    });

    let scheduledCount = 0;

    for (const booking of bookings) {
      const dueKinds = evaluateDueMatchReminders({
        status: booking.status,
        startTime: booking.startTime,
        nowUtc: effectiveNow,
      });

      if (dueKinds.length === 0) continue;

      const tz = booking.tenantTimezone || "Europe/Istanbul";
      const localStart = formatLocalHhMm(booking.startTime, tz);
      const localEnd = formatLocalHhMm(booking.endTime, tz);
      const remainingBalanceCents = Math.max(
        0,
        booking.totalPriceInCents - booking.depositPriceInCents
      );

      for (const kind of dueKinds) {
        const type =
          kind === "REMINDER_24H"
            ? NotificationType.REMINDER_24H
            : NotificationType.REMINDER_2H;

        const res = await this.enqueueAndDispatchNotification({
          tenantId: booking.tenantId,
          userId: booking.userId,
          type,
          category: NotificationCategory.REMINDER,
          channels: [
            NotificationChannel.SYSTEM,
            NotificationChannel.EMAIL,
            NotificationChannel.SMS,
            NotificationChannel.WHATSAPP,
          ],
          variables: {
            tenantName: booking.tenantName,
            branchName: booking.branchName,
            pitchName: booking.pitchName,
            businessDate: booking.businessDate,
            localStartTime: localStart,
            localEndTime: localEnd,
            totalPrice: kurusToTlString(booking.totalPriceInCents),
            depositPrice: kurusToTlString(booking.depositPriceInCents),
            remainingBalance: kurusToTlString(remainingBalanceCents),
          },
          entityType: "Booking",
          entityId: booking.id,
          dedupeBaseKey: `${kind.toLowerCase()}:${booking.id}`,
          timezone: tz,
          autoDispatch: false, // İşleyici sonraki adımda hemen claim edip gönderecek
          now: effectiveNow,
        });

        if (res.inAppNotificationId || res.outboxIds.length > 0) {
          scheduledCount += 1;
        }
      }
    }

    return scheduledCount;
  }

  async processOutbox(options?: {
    nowOverride?: Date | undefined;
    tenantId?: string | undefined;
    batchSize?: number | undefined;
    includeReminders?: boolean | undefined;
  }): Promise<OutboxProcessSummary> {
    const effectiveNow = options?.nowOverride ?? this.now();
    const remindersScheduledCount =
      options?.includeReminders !== false
        ? await this.scheduleDueMatchReminders(effectiveNow, options?.tenantId)
        : 0;

    const claimed = await this.repo.claimDueOutboxEntries(
      effectiveNow,
      options?.batchSize ?? 50,
      options?.tenantId
    );

    let sentCount = 0;
    let failedCount = 0;
    let deadLetterCount = 0;
    let rescheduledQuietHoursCount = 0;

    for (const item of claimed) {
      // Yeniden deneme sırasında sessiz saat penceresine girdiyse ve REMINDER/MARKETING ise ertele
      if (item.category !== NotificationCategory.TRANSACTIONAL && item.userId) {
        const pref = await this.repo.getUserPreferences(item.userId);
        const quiet = evaluateQuietHours(
          effectiveNow,
          "Europe/Istanbul",
          pref?.quietHoursStart,
          pref?.quietHoursEnd
        );
        if (quiet.inQuietHours && quiet.resumeAtUtc) {
          await this.repo.rescheduleOutboxEntry({
            outboxId: item.id,
            nextAttemptAt: quiet.resumeAtUtc,
            now: effectiveNow,
          });
          rescheduledQuietHoursCount += 1;
          continue;
        }
      }

      const outcome = await this.dispatchOutboxEntrySafe(item, effectiveNow);
      if (outcome === "SENT") sentCount += 1;
      else if (outcome === "DEAD_LETTER") deadLetterCount += 1;
      else failedCount += 1;
    }

    return {
      remindersScheduledCount,
      claimedCount: claimed.length,
      sentCount,
      failedCount,
      deadLetterCount,
      rescheduledQuietHoursCount,
    };
  }

  async processNotificationsAuthorized(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    options?: { isInternalCron?: boolean | undefined; nowOverride?: Date | undefined }
  ): Promise<OutboxProcessSummary> {
    const parsed = processNotificationsSchema.parse(rawInput ?? {});
    if (!options?.isInternalCron) {
      if (parsed.tenantId) {
        requireTenantPermission(actor, parsed.tenantId, "tenant:calendar:view");
      } else {
        requirePlatformPermission(actor, "platform:tenants:manage");
      }
    }

    return this.processOutbox({
      nowOverride: options?.nowOverride,
      tenantId: parsed.tenantId,
      batchSize: parsed.batchSize,
      includeReminders: parsed.includeReminders,
    });
  }

  // ---------------------------------------------------------------------------
  // 3. KULLANICI BİLDİRİM KUTUSU, TERCİHLER VE KVKK/İYS YASAL İZİN KAYITLARI
  // ---------------------------------------------------------------------------

  async listUserNotifications(
    actor: AuthenticatedActor | null,
    limit = 40
  ): Promise<{ notifications: SerializedNotificationDto[]; unreadCount: number }> {
    const authed = requireAuthenticated(actor);
    const rows = await this.repo.listUserNotifications(authed.userId, limit);
    const serialized = rows.map(serializeInAppNotification);
    return {
      notifications: serialized,
      unreadCount: serialized.filter((n) => !n.isRead).length,
    };
  }

  async markUserNotificationRead(
    actor: AuthenticatedActor | null,
    notificationId: string
  ): Promise<SerializedNotificationDto> {
    const authed = requireAuthenticated(actor);
    const updated = await this.repo.markUserNotificationRead(notificationId, authed.userId);
    if (!updated) {
      throw new NotificationError("NOT_FOUND", "Bildirim bulunamadı.", 404);
    }
    return serializeInAppNotification(updated);
  }

  async markAllUserNotificationsRead(
    actor: AuthenticatedActor | null
  ): Promise<{ updatedCount: number }> {
    const authed = requireAuthenticated(actor);
    const updatedCount = await this.repo.markAllUserNotificationsRead(authed.userId);
    return { updatedCount };
  }

  async getUserPreferencesAndConsents(actor: AuthenticatedActor | null): Promise<{
    preferences: SerializedPreferenceDto;
    consents: SerializedConsentDto[];
    policyVersion: string;
  }> {
    const authed = requireAuthenticated(actor);
    const [pref, consents] = await Promise.all([
      this.repo.getUserPreferences(authed.userId),
      this.repo.listUserConsentRecords(authed.userId, 100),
    ]);

    return {
      preferences: serializePreference(authed.userId, pref),
      consents: consents.map(serializeConsent),
      policyVersion: "kvkk-iys-v1.0",
    };
  }

  async updateUserPreferencesAndConsents(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    meta: { ipAddress?: string | undefined; userAgent?: string | undefined; now?: Date | undefined }
  ): Promise<{
    preferences: SerializedPreferenceDto;
    consents: SerializedConsentDto[];
    recordedConsentCount: number;
  }> {
    const authed = requireAuthenticated(actor);
    const parsed = updateNotificationPreferencesSchema.parse(rawInput ?? {});
    const effectiveNow = meta.now ?? this.now();

    const prev =
      (await this.repo.getUserPreferences(authed.userId)) ?? DEFAULT_USER_NOTIFICATION_PREFERENCES;

    // WhatsApp veya Pazarlama kanalı etkinleştiriliyorsa açık rıza onayı gerektir (KVKK / İYS)
    const enablingMarketing =
      (parsed.emailMarketing === true && !prev.emailMarketing) ||
      (parsed.smsMarketing === true && !prev.smsMarketing) ||
      (parsed.whatsappMarketing === true && !prev.whatsappMarketing);

    if (enablingMarketing && parsed.kvkkMarketingConsentAccepted === false) {
      throw new NotificationError(
        "CONSENT_REQUIRED",
        "Pazarlama ve kampanya iletileri için KVKK/İYS açık rıza onayı zorunludur.",
        400
      );
    }

    const patch: Partial<NotificationPreferenceSnapshot> = {};
    if (parsed.emailTransactional !== undefined) patch.emailTransactional = parsed.emailTransactional;
    if (parsed.smsTransactional !== undefined) patch.smsTransactional = parsed.smsTransactional;
    if (parsed.whatsappTransactional !== undefined)
      patch.whatsappTransactional = parsed.whatsappTransactional;
    if (parsed.emailReminders !== undefined) patch.emailReminders = parsed.emailReminders;
    if (parsed.smsReminders !== undefined) patch.smsReminders = parsed.smsReminders;
    if (parsed.whatsappReminders !== undefined) patch.whatsappReminders = parsed.whatsappReminders;
    if (parsed.emailMarketing !== undefined) patch.emailMarketing = parsed.emailMarketing;
    if (parsed.smsMarketing !== undefined) patch.smsMarketing = parsed.smsMarketing;
    if (parsed.whatsappMarketing !== undefined) patch.whatsappMarketing = parsed.whatsappMarketing;
    if (parsed.reminder24hEnabled !== undefined) patch.reminder24hEnabled = parsed.reminder24hEnabled;
    if (parsed.reminder2hEnabled !== undefined) patch.reminder2hEnabled = parsed.reminder2hEnabled;
    if (parsed.quietHoursStart !== undefined) patch.quietHoursStart = parsed.quietHoursStart;
    if (parsed.quietHoursEnd !== undefined) patch.quietHoursEnd = parsed.quietHoursEnd;

    const updated = await this.repo.upsertUserPreferences(authed.userId, patch, effectiveNow);

    const policyVersion = parsed.policyVersion ?? "kvkk-iys-v1.0";
    const source = parsed.source ?? "account_preferences";

    const consentTransitions: Array<{
      channel: NotificationChannel;
      category: NotificationCategory;
      action: ConsentAction;
    }> = [];

    const checkTransition = (
      wasEnabled: boolean,
      isEnabled: boolean,
      channel: NotificationChannel,
      category: NotificationCategory
    ) => {
      if (wasEnabled !== isEnabled) {
        consentTransitions.push({
          channel,
          category,
          action: isEnabled ? ConsentAction.GRANTED : ConsentAction.REVOKED,
        });
      }
    };

    checkTransition(
      prev.whatsappTransactional,
      updated.whatsappTransactional,
      NotificationChannel.WHATSAPP,
      NotificationCategory.TRANSACTIONAL
    );
    checkTransition(
      prev.whatsappReminders,
      updated.whatsappReminders,
      NotificationChannel.WHATSAPP,
      NotificationCategory.REMINDER
    );
    checkTransition(
      prev.emailMarketing,
      updated.emailMarketing,
      NotificationChannel.EMAIL,
      NotificationCategory.MARKETING
    );
    checkTransition(
      prev.smsMarketing,
      updated.smsMarketing,
      NotificationChannel.SMS,
      NotificationCategory.MARKETING
    );
    checkTransition(
      prev.whatsappMarketing,
      updated.whatsappMarketing,
      NotificationChannel.WHATSAPP,
      NotificationCategory.MARKETING
    );

    for (const transition of consentTransitions) {
      await this.repo.appendConsentRecord({
        userId: authed.userId,
        channel: transition.channel,
        category: transition.category,
        action: transition.action,
        policyVersion,
        source,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        now: effectiveNow,
      });
    }

    await this.venueRepo.writeAuditLog({
      tenantId: null,
      actorId: authed.userId,
      action: AuditAction.NOTIFICATION_PREFERENCES_UPDATED,
      entityType: "UserNotificationPreference",
      entityId: updated.id,
      reason: "Kullanıcı bildirim tercihleri güncellendi",
      details: JSON.stringify({
        consentTransitionCount: consentTransitions.length,
        quietHoursStart: updated.quietHoursStart,
        quietHoursEnd: updated.quietHoursEnd,
      }),
      ipAddress: meta.ipAddress ?? null,
    });

    if (consentTransitions.length > 0) {
      await this.venueRepo.writeAuditLog({
        tenantId: null,
        actorId: authed.userId,
        action: AuditAction.NOTIFICATION_CONSENT_RECORDED,
        entityType: "CommunicationConsentRecord",
        entityId: authed.userId,
        reason: `${consentTransitions.length} adet değişmez KVKK/İYS iletişim izin kaydı eklendi`,
        details: JSON.stringify(consentTransitions),
        ipAddress: meta.ipAddress ?? null,
      });
    }

    const consents = await this.repo.listUserConsentRecords(authed.userId, 100);
    return {
      preferences: serializePreference(authed.userId, updated),
      consents: consents.map(serializeConsent),
      recordedConsentCount: consentTransitions.length,
    };
  }

  // ---------------------------------------------------------------------------
  // 4. ŞABLON SÜRÜMLEME VE İŞLETME KİŞİSELLEŞTİRME
  // ---------------------------------------------------------------------------

  async listTenantTemplates(
    actor: AuthenticatedActor | null,
    tenantId: string
  ): Promise<SerializedTemplateDto[]> {
    requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const [tenantTemplates, globalTemplates] = await Promise.all([
      this.repo.listTemplates(tenantId),
      this.repo.listTemplates(null),
    ]);

    const results: SerializedTemplateDto[] = [
      ...tenantTemplates.map((t) => serializeTemplate(t, false)),
      ...globalTemplates.map((t) => serializeTemplate(t, false)),
    ];

    // İşletmenin özelleştirebileceği varsayılan yerleşik şablonları da görünür kıl
    for (const type of Object.values(NotificationType)) {
      for (const channel of [
        NotificationChannel.EMAIL,
        NotificationChannel.SMS,
        NotificationChannel.WHATSAPP,
        NotificationChannel.SYSTEM,
      ]) {
        const hasCustom = results.some((r) => r.type === type && r.channel === channel && r.isActive);
        if (hasCustom) continue;
        const builtIn = getDefaultNotificationTemplate(type, channel);
        if (!builtIn) continue;
        results.push({
          id: `builtin:${type}:${channel}`,
          tenantId: null,
          type,
          typeLabel: NOTIFICATION_TYPE_LABELS[type],
          channel,
          channelLabel: NOTIFICATION_CHANNEL_LABELS[channel],
          version: 1,
          locale: "tr-TR",
          subjectTemplate: builtIn.subjectTemplate,
          bodyTemplate: builtIn.bodyTemplate,
          providerTemplateId: builtIn.providerTemplateId,
          isApproved: builtIn.isApproved,
          isActive: true,
          isBuiltInDefault: true,
          createdAt: new Date(0).toISOString(),
          updatedAt: new Date(0).toISOString(),
        });
      }
    }

    return results;
  }

  async publishTenantTemplate(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedTemplateDto> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const parsed = upsertNotificationTemplateSchema.parse(rawInput);
    const effectiveNow = nowOverride ?? this.now();

    const created = await this.repo.publishTemplateVersion({
      tenantId,
      type: parsed.type,
      channel: parsed.channel,
      locale: parsed.locale,
      subjectTemplate: parsed.subjectTemplate ?? null,
      bodyTemplate: parsed.bodyTemplate,
      providerTemplateId: parsed.providerTemplateId ?? null,
      isApproved: parsed.isApproved ?? true,
      createdById: authed.userId,
      now: effectiveNow,
    });

    await this.venueRepo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.NOTIFICATION_TEMPLATE_UPDATED,
      entityType: "NotificationTemplate",
      entityId: created.id,
      reason: `${parsed.type} (${parsed.channel}) şablonu v${created.version} olarak yayınlandı`,
      details: JSON.stringify({
        type: parsed.type,
        channel: parsed.channel,
        version: created.version,
      }),
      ipAddress: ipAddress ?? null,
    });

    return serializeTemplate(created, false);
  }

  async listPlatformTemplates(actor: AuthenticatedActor | null): Promise<SerializedTemplateDto[]> {
    requirePlatformPermission(actor, "platform:tenants:manage");
    const rows = await this.repo.listTemplates(null);
    return rows.map((t) => serializeTemplate(t, false));
  }

  async publishPlatformTemplate(
    actor: AuthenticatedActor | null,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedTemplateDto> {
    const authed = requirePlatformPermission(actor, "platform:tenants:manage");
    const parsed = upsertNotificationTemplateSchema.parse(rawInput);
    const effectiveNow = nowOverride ?? this.now();

    const created = await this.repo.publishTemplateVersion({
      tenantId: null,
      type: parsed.type,
      channel: parsed.channel,
      locale: parsed.locale,
      subjectTemplate: parsed.subjectTemplate ?? null,
      bodyTemplate: parsed.bodyTemplate,
      providerTemplateId: parsed.providerTemplateId ?? null,
      isApproved: parsed.isApproved ?? true,
      createdById: authed.userId,
      now: effectiveNow,
    });

    await this.venueRepo.writeAuditLog({
      tenantId: null,
      actorId: authed.userId,
      action: AuditAction.NOTIFICATION_TEMPLATE_UPDATED,
      entityType: "NotificationTemplate",
      entityId: created.id,
      reason: `Global ${parsed.type} (${parsed.channel}) şablonu v${created.version} yayınlandı`,
      ipAddress: ipAddress ?? null,
    });

    return serializeTemplate(created, false);
  }

  // ---------------------------------------------------------------------------
  // 5. TESLİMAT İZLEME VE MANUEL TEKRAR GÖNDERİM (TENANT / PLATFORM ADMIN)
  // ---------------------------------------------------------------------------

  async listTenantOutbox(
    actor: AuthenticatedActor | null,
    tenantId: string,
    rawQuery: unknown
  ): Promise<SerializedOutboxDto[]> {
    requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const query = outboxQuerySchema.parse(rawQuery ?? {});
    const rows = await this.repo.listOutboxEntries({
      tenantId,
      status: query.status,
      channel: query.channel,
      limit: query.limit,
    });
    return rows.map(serializeOutbox);
  }

  async retryTenantOutboxEntry(
    actor: AuthenticatedActor | null,
    tenantId: string,
    outboxId: string,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedOutboxDto> {
    const { actor: authed } = requireTenantPermission(actor, tenantId, "tenant:settings:manage");
    const parsed = retryOutboxSchema.parse(rawInput ?? {});
    const effectiveNow = nowOverride ?? this.now();

    const existing = await this.repo.getOutboxById(outboxId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new NotificationError("NOT_FOUND", "Bu işletmeye ait bildirim kaydı bulunamadı.", 404);
    }

    const reset = await this.repo.retryOutboxEntryAtomic({ outboxId, now: effectiveNow });
    if (!reset) {
      throw new NotificationError("NOT_FOUND", "Bildirim kaydı bulunamadı.", 404);
    }

    await this.venueRepo.writeAuditLog({
      tenantId,
      actorId: authed.userId,
      action: AuditAction.NOTIFICATION_RETRIED,
      entityType: "NotificationOutbox",
      entityId: outboxId,
      reason: parsed.reason ?? "Yönetici tarafından manuel bildirim tekrar gönderimi tetiklendi",
      ipAddress: ipAddress ?? null,
    });

    await this.dispatchOutboxEntrySafe(reset, effectiveNow);

    const refreshed = await this.repo.getOutboxById(outboxId);
    if (!refreshed) {
      throw new NotificationError("NOT_FOUND", "Bildirim kaydı okunamadı.", 404);
    }
    return serializeOutbox(refreshed);
  }

  async listPlatformOutbox(
    actor: AuthenticatedActor | null,
    rawQuery: unknown
  ): Promise<SerializedOutboxDto[]> {
    requirePlatformPermission(actor, "platform:tenants:manage");
    const query = outboxQuerySchema.parse(rawQuery ?? {});
    const rows = await this.repo.listOutboxEntries({
      status: query.status,
      channel: query.channel,
      limit: query.limit,
    });
    return rows.map(serializeOutbox);
  }

  async retryPlatformOutboxEntry(
    actor: AuthenticatedActor | null,
    outboxId: string,
    rawInput: unknown,
    ipAddress?: string,
    nowOverride?: Date
  ): Promise<SerializedOutboxDto> {
    const authed = requirePlatformPermission(actor, "platform:tenants:manage");
    const parsed = retryOutboxSchema.parse(rawInput ?? {});
    const effectiveNow = nowOverride ?? this.now();

    const reset = await this.repo.retryOutboxEntryAtomic({ outboxId, now: effectiveNow });
    if (!reset) {
      throw new NotificationError("NOT_FOUND", "Bildirim kaydı bulunamadı.", 404);
    }

    await this.venueRepo.writeAuditLog({
      tenantId: reset.tenantId,
      actorId: authed.userId,
      action: AuditAction.NOTIFICATION_RETRIED,
      entityType: "NotificationOutbox",
      entityId: outboxId,
      reason: parsed.reason ?? "Platform yöneticisi tarafından bildirim tekrar gönderimi tetiklendi",
      ipAddress: ipAddress ?? null,
    });

    await this.dispatchOutboxEntrySafe(reset, effectiveNow);

    const refreshed = await this.repo.getOutboxById(outboxId);
    if (!refreshed) {
      throw new NotificationError("NOT_FOUND", "Bildirim kaydı okunamadı.", 404);
    }
    return serializeOutbox(refreshed);
  }

  // ---------------------------------------------------------------------------
  // 6. ALAN OLAYI KANCALARI (AUTH / BOOKING / PAYMENT / WAITLIST)
  // ---------------------------------------------------------------------------

  async dispatchAuthNotification(params: {
    userId?: string | null | undefined;
    tenantId?: string | null | undefined;
    tenantName?: string | undefined;
    to: string;
    channel: "EMAIL" | "PHONE";
    kind: "VERIFICATION" | "PASSWORD_RESET" | "INVITATION";
    secretPayload: string;
    role?: string | undefined;
    expiresAt: Date;
    now?: Date | undefined;
  }): Promise<void> {
    const effectiveNow = params.now ?? this.now();
    const targetChannel =
      params.channel === "PHONE" ? NotificationChannel.SMS : NotificationChannel.EMAIL;

    const type =
      params.kind === "VERIFICATION"
        ? NotificationType.AUTH_VERIFICATION
        : params.kind === "PASSWORD_RESET"
          ? NotificationType.AUTH_PASSWORD_RESET
          : NotificationType.AUTH_INVITATION;

    const appUrl = (process.env["NEXT_PUBLIC_APP_URL"] ?? "http://localhost:3000").replace(
      /\/$/,
      ""
    );
    const isOtpPasswordReset =
      params.kind === "PASSWORD_RESET" && /^\d{6}$/.test(params.secretPayload);
    const actionUrl =
      params.kind === "PASSWORD_RESET"
        ? isOtpPasswordReset
          ? `${appUrl}/sifremi-unuttum`
          : `${appUrl}/giris?resetToken=${encodeURIComponent(params.secretPayload)}`
        : params.kind === "INVITATION"
          ? `${appUrl}/kayit?inviteToken=${encodeURIComponent(params.secretPayload)}`
          : "";

    const expiresLocal = formatLocalHhMm(params.expiresAt, "Europe/Istanbul");

    await this.enqueueAndDispatchNotification({
      tenantId: params.tenantId ?? null,
      userId: params.userId ?? null,
      type,
      category: NotificationCategory.TRANSACTIONAL,
      channels: [targetChannel],
      explicitExternalChannels: [targetChannel],
      recipientOverrides: { [targetChannel]: params.to },
      variables: {
        tenantName: params.tenantName ?? "Halı Saha Platformu",
        otpCode:
          params.kind === "VERIFICATION" || isOtpPasswordReset ? params.secretPayload : "",
        actionUrl,
        role: params.role ?? "",
        expiresAt: expiresLocal,
      },
      entityType: "Auth",
      entityId: params.userId ?? params.to,
      dedupeBaseKey: `auth_${params.kind.toLowerCase()}:${params.to}:${params.expiresAt.getTime()}`,
      now: effectiveNow,
    });
  }

  async dispatchBookingOrPaymentNotification(params: {
    type:
      | "BOOKING_HOLD"
      | "DEPOSIT_REQUIRED"
      | "BOOKING_CONFIRMED"
      | "BOOKING_CANCELLED"
      | "BOOKING_EXPIRED"
      | "PAYMENT_FAILED"
      | "PAYMENT_REFUNDED";
    tenantId: string;
    tenantName: string;
    branchName: string;
    pitchName: string;
    tenantTimezone: string;
    userId: string;
    bookingId: string;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    totalPriceInCents: number;
    depositPriceInCents: number;
    receiptNumber?: string | null | undefined;
    expiresAt?: Date | null | undefined;
    reason?: string | null | undefined;
    dedupeKeySuffix?: string | undefined;
    now?: Date | undefined;
  }): Promise<void> {
    const effectiveNow = params.now ?? this.now();
    const tz = params.tenantTimezone || "Europe/Istanbul";
    const localStart = formatLocalHhMm(params.startTime, tz);
    const localEnd = formatLocalHhMm(params.endTime, tz);
    const expiresStr = params.expiresAt ? formatLocalHhMm(params.expiresAt, tz) : "";
    const remainingCents = Math.max(0, params.totalPriceInCents - params.depositPriceInCents);

    const channels: NotificationChannel[] =
      params.type === NotificationType.BOOKING_HOLD
        ? [NotificationChannel.SYSTEM, NotificationChannel.EMAIL]
        : [
            NotificationChannel.SYSTEM,
            NotificationChannel.EMAIL,
            NotificationChannel.SMS,
            NotificationChannel.WHATSAPP,
          ];

    const dedupeBase = params.dedupeKeySuffix
      ? `${params.type.toLowerCase()}:${params.bookingId}:${params.dedupeKeySuffix}`
      : `${params.type.toLowerCase()}:${params.bookingId}`;

    await this.enqueueAndDispatchNotification({
      tenantId: params.tenantId,
      userId: params.userId,
      type: NotificationType[params.type],
      category: NotificationCategory.TRANSACTIONAL,
      channels,
      variables: {
        tenantName: params.tenantName,
        branchName: params.branchName,
        pitchName: params.pitchName,
        businessDate: params.businessDate,
        localStartTime: localStart,
        localEndTime: localEnd,
        totalPrice: kurusToTlString(params.totalPriceInCents),
        depositPrice: kurusToTlString(params.depositPriceInCents),
        remainingBalance: kurusToTlString(remainingCents),
        receiptNumber: params.receiptNumber ?? "-",
        expiresAt: expiresStr,
        reason: params.reason ?? "",
      },
      entityType: "Booking",
      entityId: params.bookingId,
      dedupeBaseKey: dedupeBase,
      timezone: tz,
      now: effectiveNow,
    });
  }

  async dispatchWaitlistNotification(params: {
    type:
      | "WAITLIST_JOINED"
      | "WAITLIST_OFFER"
      | "WAITLIST_OFFER_EXPIRED"
      | "WAITLIST_CLOSED";
    tenantId: string;
    tenantName: string;
    pitchName: string;
    tenantTimezone: string;
    userId: string;
    entityType: "WaitlistEntry" | "Offer";
    entityId: string;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    queuePosition?: number | undefined;
    depositPriceInCents?: number | undefined;
    expiresAt?: Date | null | undefined;
    reason?: string | null | undefined;
    dedupeBaseKey: string;
    now?: Date | undefined;
  }): Promise<void> {
    const effectiveNow = params.now ?? this.now();
    const tz = params.tenantTimezone || "Europe/Istanbul";
    const localStart = formatLocalHhMm(params.startTime, tz);
    const localEnd = formatLocalHhMm(params.endTime, tz);
    const expiresStr = params.expiresAt ? formatLocalHhMm(params.expiresAt, tz) : "";

    const channels: NotificationChannel[] =
      params.type === NotificationType.WAITLIST_OFFER
        ? [
            NotificationChannel.SYSTEM,
            NotificationChannel.EMAIL,
            NotificationChannel.SMS,
            NotificationChannel.WHATSAPP,
          ]
        : [NotificationChannel.SYSTEM, NotificationChannel.EMAIL];

    await this.enqueueAndDispatchNotification({
      tenantId: params.tenantId,
      userId: params.userId,
      type: NotificationType[params.type],
      category: NotificationCategory.TRANSACTIONAL,
      channels,
      variables: {
        tenantName: params.tenantName,
        pitchName: params.pitchName,
        businessDate: params.businessDate,
        localStartTime: localStart,
        localEndTime: localEnd,
        queuePosition: params.queuePosition ?? "",
        depositPrice:
          params.depositPriceInCents !== undefined
            ? kurusToTlString(params.depositPriceInCents)
            : "",
        expiresAt: expiresStr,
        reason: params.reason ?? "",
      },
      entityType: params.entityType,
      entityId: params.entityId,
      dedupeBaseKey: params.dedupeBaseKey,
      timezone: tz,
      now: effectiveNow,
    });
  }
}
