import crypto from "node:crypto";
import {
  BookingStatus,
  ConsentAction,
  NotificationCategory,
  NotificationChannel,
  NotificationOutboxStatus,
  NotificationType,
  createTenantFilter,
  prisma,
  type PrismaClient,
} from "@halisaha/database";
import type { InMemoryAuthRepository } from "@/lib/auth";
import type { BookingDetailsRecord, InMemoryVenueRepository } from "@/lib/venue";
import { NotificationError } from "./errors";

export interface UserContactSummary {
  id: string;
  email: string;
  phone: string;
  fullName: string;
}

export interface InAppNotificationRecord {
  id: string;
  tenantId: string | null;
  userId: string;
  channel: NotificationChannel;
  type: NotificationType;
  title: string;
  content: string;
  templateKey: string | null;
  templateVersion: number | null;
  entityType: string | null;
  entityId: string | null;
  dedupeKey: string | null;
  isRead: boolean;
  sentAt: Date | null;
  createdAt: Date;
}

export interface OutboxRecord {
  id: string;
  tenantId: string | null;
  userId: string | null;
  notificationId: string | null;
  channel: NotificationChannel;
  type: NotificationType;
  category: NotificationCategory;
  recipient: string;
  subject: string | null;
  body: string;
  templateKey: string;
  templateVersion: number;
  providerTemplateId: string | null;
  payloadJson: string | null;
  entityType: string | null;
  entityId: string | null;
  dedupeKey: string;
  status: NotificationOutboxStatus;
  provider: string | null;
  providerMessageId: string | null;
  attemptCount: number;
  maxAttempts: number;
  nextAttemptAt: Date;
  lockedAt: Date | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeliveryAttemptRecord {
  id: string;
  outboxId: string;
  attemptNumber: number;
  provider: string;
  status: string;
  providerMessageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  isRetryable: boolean;
  durationMs: number;
  attemptedAt: Date;
}

export interface OutboxWithAttemptsRecord extends OutboxRecord {
  deliveryAttempts: DeliveryAttemptRecord[];
}

export interface NotificationTemplateRecord {
  id: string;
  tenantId: string | null;
  type: NotificationType;
  channel: NotificationChannel;
  version: number;
  locale: string;
  subjectTemplate: string | null;
  bodyTemplate: string;
  providerTemplateId: string | null;
  isApproved: boolean;
  isActive: boolean;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserNotificationPreferenceRecord {
  id: string;
  userId: string;
  emailTransactional: boolean;
  smsTransactional: boolean;
  whatsappTransactional: boolean;
  emailReminders: boolean;
  smsReminders: boolean;
  whatsappReminders: boolean;
  emailMarketing: boolean;
  smsMarketing: boolean;
  whatsappMarketing: boolean;
  reminder24hEnabled: boolean;
  reminder2hEnabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CommunicationConsentItem {
  id: string;
  userId: string;
  channel: NotificationChannel;
  category: NotificationCategory;
  action: ConsentAction;
  policyVersion: string;
  source: string;
  ipAddress: string | null;
  userAgent: string | null;
  recordedAt: Date;
}

export interface NotificationRepository {
  getUserContactById(userId: string): Promise<UserContactSummary | null>;

  createInAppNotificationIdempotent(input: {
    tenantId: string | null;
    userId: string;
    type: NotificationType;
    title: string;
    content: string;
    templateKey: string | null;
    templateVersion: number | null;
    entityType: string | null;
    entityId: string | null;
    dedupeKey: string | null;
    now: Date;
  }): Promise<{ inserted: boolean; notification: InAppNotificationRecord }>;

  listUserNotifications(userId: string, limit?: number): Promise<InAppNotificationRecord[]>;
  markUserNotificationRead(
    notificationId: string,
    userId: string
  ): Promise<InAppNotificationRecord | null>;
  markAllUserNotificationsRead(userId: string): Promise<number>;

  enqueueOutboxIdempotent(input: {
    tenantId: string | null;
    userId: string | null;
    notificationId: string | null;
    channel: NotificationChannel;
    type: NotificationType;
    category: NotificationCategory;
    recipient: string;
    subject: string | null;
    body: string;
    templateKey: string;
    templateVersion: number;
    providerTemplateId: string | null;
    payloadJson: string | null;
    entityType: string | null;
    entityId: string | null;
    dedupeKey: string;
    status: NotificationOutboxStatus;
    maxAttempts?: number | undefined;
    nextAttemptAt: Date;
    lastErrorCode?: string | null | undefined;
    lastErrorMessage?: string | null | undefined;
    now: Date;
  }): Promise<{ inserted: boolean; entry: OutboxRecord }>;

  claimDueOutboxEntries(
    now: Date,
    batchSize: number,
    tenantId?: string
  ): Promise<OutboxRecord[]>;

  markOutboxSent(input: {
    outboxId: string;
    attemptNumber: number;
    provider: string;
    providerMessageId: string;
    durationMs: number;
    now: Date;
  }): Promise<OutboxRecord>;

  markOutboxFailed(input: {
    outboxId: string;
    attemptNumber: number;
    provider: string;
    errorCode: string;
    errorMessage: string;
    isRetryable: boolean;
    nextAttemptAt: Date;
    durationMs: number;
    now: Date;
  }): Promise<{ entry: OutboxRecord; movedToDeadLetter: boolean }>;

  rescheduleOutboxEntry(input: {
    outboxId: string;
    nextAttemptAt: Date;
    now: Date;
  }): Promise<OutboxRecord>;

  getOutboxById(outboxId: string): Promise<OutboxWithAttemptsRecord | null>;

  listOutboxEntries(filters: {
    tenantId?: string | null | undefined;
    status?: NotificationOutboxStatus | undefined;
    channel?: NotificationChannel | undefined;
    limit: number;
  }): Promise<OutboxWithAttemptsRecord[]>;

  retryOutboxEntryAtomic(input: {
    outboxId: string;
    now: Date;
  }): Promise<OutboxRecord | null>;

  resolveEffectiveTemplate(
    tenantId: string | null,
    type: NotificationType,
    channel: NotificationChannel
  ): Promise<NotificationTemplateRecord | null>;

  listTemplates(tenantId: string | null): Promise<NotificationTemplateRecord[]>;

  publishTemplateVersion(input: {
    tenantId: string | null;
    type: NotificationType;
    channel: NotificationChannel;
    locale: string;
    subjectTemplate: string | null;
    bodyTemplate: string;
    providerTemplateId: string | null;
    isApproved: boolean;
    createdById: string;
    now: Date;
  }): Promise<NotificationTemplateRecord>;

  getUserPreferences(userId: string): Promise<UserNotificationPreferenceRecord | null>;

  upsertUserPreferences(
    userId: string,
    patch: Partial<{
      emailTransactional: boolean;
      smsTransactional: boolean;
      whatsappTransactional: boolean;
      emailReminders: boolean;
      smsReminders: boolean;
      whatsappReminders: boolean;
      emailMarketing: boolean;
      smsMarketing: boolean;
      whatsappMarketing: boolean;
      reminder24hEnabled: boolean;
      reminder2hEnabled: boolean;
      quietHoursStart: string | null;
      quietHoursEnd: string | null;
    }>,
    now: Date
  ): Promise<UserNotificationPreferenceRecord>;

  listUserConsentRecords(userId: string, limit?: number): Promise<CommunicationConsentItem[]>;

  appendConsentRecord(input: {
    userId: string;
    channel: NotificationChannel;
    category: NotificationCategory;
    action: ConsentAction;
    policyVersion: string;
    source: string;
    ipAddress?: string | null | undefined;
    userAgent?: string | null | undefined;
    now: Date;
  }): Promise<CommunicationConsentItem>;

  listConfirmedBookingsInStartWindow(params: {
    windowStartUtc: Date;
    windowEndUtc: Date;
    tenantId?: string | undefined;
  }): Promise<BookingDetailsRecord[]>;
}

const STALE_LOCK_TIMEOUT_MS = 5 * 60 * 1000;

function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; meta?: { code?: string } };
  return e.code === "P2002" || e.meta?.code === "23505";
}

// -----------------------------------------------------------------------------
// 1. PRISMA REPOSITORY (PRODUCTION POSTGRESQL)
// -----------------------------------------------------------------------------

export class PrismaNotificationRepository implements NotificationRepository {
  constructor(private readonly db: PrismaClient = prisma) {}

  async getUserContactById(userId: string): Promise<UserContactSummary | null> {
    return this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, phone: true, fullName: true },
    });
  }

  async createInAppNotificationIdempotent(input: {
    tenantId: string | null;
    userId: string;
    type: NotificationType;
    title: string;
    content: string;
    templateKey: string | null;
    templateVersion: number | null;
    entityType: string | null;
    entityId: string | null;
    dedupeKey: string | null;
    now: Date;
  }): Promise<{ inserted: boolean; notification: InAppNotificationRecord }> {
    if (input.dedupeKey) {
      const existing = await this.db.notification.findUnique({
        where: { dedupeKey: input.dedupeKey },
      });
      if (existing) {
        return { inserted: false, notification: existing };
      }
    }

    try {
      const created = await this.db.notification.create({
        data: {
          tenantId: input.tenantId,
          userId: input.userId,
          channel: NotificationChannel.SYSTEM,
          type: input.type,
          title: input.title,
          content: input.content,
          templateKey: input.templateKey,
          templateVersion: input.templateVersion,
          entityType: input.entityType,
          entityId: input.entityId,
          dedupeKey: input.dedupeKey,
          isRead: false,
          sentAt: input.now,
          createdAt: input.now,
        },
      });
      return { inserted: true, notification: created };
    } catch (error) {
      if (input.dedupeKey && isUniqueConstraintError(error)) {
        const existing = await this.db.notification.findUnique({
          where: { dedupeKey: input.dedupeKey },
        });
        if (existing) return { inserted: false, notification: existing };
      }
      throw error;
    }
  }

  async listUserNotifications(userId: string, limit = 50): Promise<InAppNotificationRecord[]> {
    return this.db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(1, limit), 200),
    });
  }

  async markUserNotificationRead(
    notificationId: string,
    userId: string
  ): Promise<InAppNotificationRecord | null> {
    const existing = await this.db.notification.findUnique({
      where: { id: notificationId },
    });
    if (!existing || existing.userId !== userId) {
      return null;
    }
    if (existing.isRead) return existing;
    return this.db.notification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });
  }

  async markAllUserNotificationsRead(userId: string): Promise<number> {
    const res = await this.db.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
    return res.count;
  }

  async enqueueOutboxIdempotent(input: {
    tenantId: string | null;
    userId: string | null;
    notificationId: string | null;
    channel: NotificationChannel;
    type: NotificationType;
    category: NotificationCategory;
    recipient: string;
    subject: string | null;
    body: string;
    templateKey: string;
    templateVersion: number;
    providerTemplateId: string | null;
    payloadJson: string | null;
    entityType: string | null;
    entityId: string | null;
    dedupeKey: string;
    status: NotificationOutboxStatus;
    maxAttempts?: number | undefined;
    nextAttemptAt: Date;
    lastErrorCode?: string | null | undefined;
    lastErrorMessage?: string | null | undefined;
    now: Date;
  }): Promise<{ inserted: boolean; entry: OutboxRecord }> {
    const existing = await this.db.notificationOutbox.findUnique({
      where: { dedupeKey: input.dedupeKey },
    });
    if (existing) {
      return { inserted: false, entry: existing };
    }

    try {
      const created = await this.db.notificationOutbox.create({
        data: {
          tenantId: input.tenantId,
          userId: input.userId,
          notificationId: input.notificationId,
          channel: input.channel,
          type: input.type,
          category: input.category,
          recipient: input.recipient,
          subject: input.subject,
          body: input.body,
          templateKey: input.templateKey,
          templateVersion: input.templateVersion,
          providerTemplateId: input.providerTemplateId,
          payloadJson: input.payloadJson,
          entityType: input.entityType,
          entityId: input.entityId,
          dedupeKey: input.dedupeKey,
          status: input.status,
          attemptCount: 0,
          maxAttempts: input.maxAttempts ?? 5,
          nextAttemptAt: input.nextAttemptAt,
          lastErrorCode: input.lastErrorCode ?? null,
          lastErrorMessage: input.lastErrorMessage ?? null,
          createdAt: input.now,
          updatedAt: input.now,
        },
      });
      return { inserted: true, entry: created };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const dup = await this.db.notificationOutbox.findUnique({
          where: { dedupeKey: input.dedupeKey },
        });
        if (dup) return { inserted: false, entry: dup };
      }
      throw error;
    }
  }

  async claimDueOutboxEntries(
    now: Date,
    batchSize: number,
    tenantId?: string
  ): Promise<OutboxRecord[]> {
    const staleLockCutoff = new Date(now.getTime() - STALE_LOCK_TIMEOUT_MS);
    const candidates = await this.db.notificationOutbox.findMany({
      where: {
        ...(tenantId ? createTenantFilter(tenantId) : {}),
        OR: [
          {
            status: { in: [NotificationOutboxStatus.PENDING, NotificationOutboxStatus.FAILED] },
            nextAttemptAt: { lte: now },
          },
          {
            status: NotificationOutboxStatus.PROCESSING,
            lockedAt: { lte: staleLockCutoff },
          },
        ],
      },
      orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
      take: batchSize,
    });

    const claimed: OutboxRecord[] = [];
    for (const candidate of candidates) {
      if (candidate.attemptCount >= candidate.maxAttempts) {
        continue;
      }

      const res = await this.db.notificationOutbox.updateMany({
        where: {
          id: candidate.id,
          status: candidate.status,
          ...(candidate.status === NotificationOutboxStatus.PROCESSING
            ? { lockedAt: { lte: staleLockCutoff } }
            : {}),
        },
        data: {
          status: NotificationOutboxStatus.PROCESSING,
          lockedAt: now,
          updatedAt: now,
        },
      });

      if (res.count === 1) {
        const refreshed = await this.db.notificationOutbox.findUnique({
          where: { id: candidate.id },
        });
        if (refreshed) claimed.push(refreshed);
      }
    }

    return claimed;
  }

  async markOutboxSent(input: {
    outboxId: string;
    attemptNumber: number;
    provider: string;
    providerMessageId: string;
    durationMs: number;
    now: Date;
  }): Promise<OutboxRecord> {
    return this.db.$transaction(async (tx) => {
      await tx.notificationDeliveryAttempt.create({
        data: {
          outboxId: input.outboxId,
          attemptNumber: input.attemptNumber,
          provider: input.provider,
          status: "SENT",
          providerMessageId: input.providerMessageId,
          isRetryable: false,
          durationMs: input.durationMs,
          attemptedAt: input.now,
        },
      });

      return tx.notificationOutbox.update({
        where: { id: input.outboxId },
        data: {
          status: NotificationOutboxStatus.SENT,
          provider: input.provider,
          providerMessageId: input.providerMessageId,
          attemptCount: input.attemptNumber,
          lockedAt: null,
          lastErrorCode: null,
          lastErrorMessage: null,
          sentAt: input.now,
          updatedAt: input.now,
        },
      });
    });
  }

  async markOutboxFailed(input: {
    outboxId: string;
    attemptNumber: number;
    provider: string;
    errorCode: string;
    errorMessage: string;
    isRetryable: boolean;
    nextAttemptAt: Date;
    durationMs: number;
    now: Date;
  }): Promise<{ entry: OutboxRecord; movedToDeadLetter: boolean }> {
    return this.db.$transaction(async (tx) => {
      const current = await tx.notificationOutbox.findUnique({
        where: { id: input.outboxId },
      });
      if (!current) {
        throw new NotificationError("NOT_FOUND", "Outbox kaydı bulunamadı.", 404);
      }

      const exhausted = !input.isRetryable || input.attemptNumber >= current.maxAttempts;
      const nextStatus = exhausted
        ? NotificationOutboxStatus.DEAD_LETTER
        : NotificationOutboxStatus.FAILED;

      await tx.notificationDeliveryAttempt.create({
        data: {
          outboxId: input.outboxId,
          attemptNumber: input.attemptNumber,
          provider: input.provider,
          status: "FAILED",
          errorCode: input.errorCode,
          errorMessage: input.errorMessage.slice(0, 500),
          isRetryable: input.isRetryable,
          durationMs: input.durationMs,
          attemptedAt: input.now,
        },
      });

      const updated = await tx.notificationOutbox.update({
        where: { id: input.outboxId },
        data: {
          status: nextStatus,
          provider: input.provider,
          attemptCount: input.attemptNumber,
          nextAttemptAt: input.nextAttemptAt,
          lockedAt: null,
          lastErrorCode: input.errorCode,
          lastErrorMessage: input.errorMessage.slice(0, 500),
          updatedAt: input.now,
        },
      });

      return { entry: updated, movedToDeadLetter: exhausted };
    });
  }

  async rescheduleOutboxEntry(input: {
    outboxId: string;
    nextAttemptAt: Date;
    now: Date;
  }): Promise<OutboxRecord> {
    return this.db.notificationOutbox.update({
      where: { id: input.outboxId },
      data: {
        status: NotificationOutboxStatus.PENDING,
        nextAttemptAt: input.nextAttemptAt,
        lockedAt: null,
        updatedAt: input.now,
      },
    });
  }

  async getOutboxById(outboxId: string): Promise<OutboxWithAttemptsRecord | null> {
    return this.db.notificationOutbox.findUnique({
      where: { id: outboxId },
      include: {
        deliveryAttempts: {
          orderBy: { attemptNumber: "asc" },
        },
      },
    });
  }

  async listOutboxEntries(filters: {
    tenantId?: string | null | undefined;
    status?: NotificationOutboxStatus | undefined;
    channel?: NotificationChannel | undefined;
    limit: number;
  }): Promise<OutboxWithAttemptsRecord[]> {
    return this.db.notificationOutbox.findMany({
      where: {
        ...(filters.tenantId !== undefined ? { tenantId: filters.tenantId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.channel ? { channel: filters.channel } : {}),
      },
      include: {
        deliveryAttempts: {
          orderBy: { attemptNumber: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(1, filters.limit), 200),
    });
  }

  async retryOutboxEntryAtomic(input: {
    outboxId: string;
    now: Date;
  }): Promise<OutboxRecord | null> {
    const existing = await this.db.notificationOutbox.findUnique({
      where: { id: input.outboxId },
    });
    if (!existing) return null;

    if (
      existing.status !== NotificationOutboxStatus.FAILED &&
      existing.status !== NotificationOutboxStatus.DEAD_LETTER
    ) {
      throw new NotificationError(
        "INVALID_STATE_TRANSITION",
        "Yalnızca başarısız (FAILED) veya DEAD_LETTER durumundaki bildirimler yeniden denenebilir.",
        409
      );
    }

    const nextMaxAttempts =
      existing.attemptCount >= existing.maxAttempts
        ? existing.attemptCount + 1
        : existing.maxAttempts;

    return this.db.notificationOutbox.update({
      where: { id: input.outboxId },
      data: {
        status: NotificationOutboxStatus.PENDING,
        maxAttempts: nextMaxAttempts,
        nextAttemptAt: input.now,
        lockedAt: null,
        updatedAt: input.now,
      },
    });
  }

  async resolveEffectiveTemplate(
    tenantId: string | null,
    type: NotificationType,
    channel: NotificationChannel
  ): Promise<NotificationTemplateRecord | null> {
    if (tenantId) {
      const tenantSpecific = await this.db.notificationTemplate.findFirst({
        where: { tenantId, type, channel, isActive: true },
        orderBy: { version: "desc" },
      });
      if (tenantSpecific) return tenantSpecific;
    }

    return this.db.notificationTemplate.findFirst({
      where: { tenantId: null, type, channel, isActive: true },
      orderBy: { version: "desc" },
    });
  }

  async listTemplates(tenantId: string | null): Promise<NotificationTemplateRecord[]> {
    return this.db.notificationTemplate.findMany({
      where: { tenantId },
      orderBy: [{ type: "asc" }, { channel: "asc" }, { version: "desc" }],
    });
  }

  async publishTemplateVersion(input: {
    tenantId: string | null;
    type: NotificationType;
    channel: NotificationChannel;
    locale: string;
    subjectTemplate: string | null;
    bodyTemplate: string;
    providerTemplateId: string | null;
    isApproved: boolean;
    createdById: string;
    now: Date;
  }): Promise<NotificationTemplateRecord> {
    return this.db.$transaction(async (tx) => {
      const latest = await tx.notificationTemplate.findFirst({
        where: {
          tenantId: input.tenantId,
          type: input.type,
          channel: input.channel,
        },
        orderBy: { version: "desc" },
      });

      const nextVersion = (latest?.version ?? 0) + 1;

      await tx.notificationTemplate.updateMany({
        where: {
          tenantId: input.tenantId,
          type: input.type,
          channel: input.channel,
          isActive: true,
        },
        data: { isActive: false, updatedAt: input.now },
      });

      return tx.notificationTemplate.create({
        data: {
          tenantId: input.tenantId,
          type: input.type,
          channel: input.channel,
          version: nextVersion,
          locale: input.locale,
          subjectTemplate: input.subjectTemplate,
          bodyTemplate: input.bodyTemplate,
          providerTemplateId: input.providerTemplateId,
          isApproved: input.isApproved,
          isActive: true,
          createdById: input.createdById,
          createdAt: input.now,
          updatedAt: input.now,
        },
      });
    });
  }

  async getUserPreferences(userId: string): Promise<UserNotificationPreferenceRecord | null> {
    return this.db.userNotificationPreference.findUnique({
      where: { userId },
    });
  }

  async upsertUserPreferences(
    userId: string,
    patch: Partial<{
      emailTransactional: boolean;
      smsTransactional: boolean;
      whatsappTransactional: boolean;
      emailReminders: boolean;
      smsReminders: boolean;
      whatsappReminders: boolean;
      emailMarketing: boolean;
      smsMarketing: boolean;
      whatsappMarketing: boolean;
      reminder24hEnabled: boolean;
      reminder2hEnabled: boolean;
      quietHoursStart: string | null;
      quietHoursEnd: string | null;
    }>,
    now: Date
  ): Promise<UserNotificationPreferenceRecord> {
    return this.db.userNotificationPreference.upsert({
      where: { userId },
      create: {
        userId,
        ...patch,
        createdAt: now,
        updatedAt: now,
      },
      update: {
        ...patch,
        updatedAt: now,
      },
    });
  }

  async listUserConsentRecords(userId: string, limit = 100): Promise<CommunicationConsentItem[]> {
    return this.db.communicationConsentRecord.findMany({
      where: { userId },
      orderBy: { recordedAt: "desc" },
      take: Math.min(Math.max(1, limit), 300),
    });
  }

  async appendConsentRecord(input: {
    userId: string;
    channel: NotificationChannel;
    category: NotificationCategory;
    action: ConsentAction;
    policyVersion: string;
    source: string;
    ipAddress?: string | null | undefined;
    userAgent?: string | null | undefined;
    now: Date;
  }): Promise<CommunicationConsentItem> {
    return this.db.communicationConsentRecord.create({
      data: {
        userId: input.userId,
        channel: input.channel,
        category: input.category,
        action: input.action,
        policyVersion: input.policyVersion,
        source: input.source,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        recordedAt: input.now,
      },
    });
  }

  async listConfirmedBookingsInStartWindow(params: {
    windowStartUtc: Date;
    windowEndUtc: Date;
    tenantId?: string | undefined;
  }): Promise<BookingDetailsRecord[]> {
    const rows = await this.db.booking.findMany({
      where: {
        ...(params.tenantId ? createTenantFilter(params.tenantId) : {}),
        status: BookingStatus.CONFIRMED,
        startTime: {
          gt: params.windowStartUtc,
          lte: params.windowEndUtc,
        },
      },
      include: {
        user: { select: { fullName: true } },
        pitch: { include: { branch: true } },
        tenant: { select: { name: true, slug: true, timezone: true } },
      },
      orderBy: { startTime: "asc" },
    });

    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      pitchId: row.pitchId,
      userId: row.userId,
      userFullName: row.user.fullName,
      businessDate: row.businessDate,
      startTime: row.startTime,
      endTime: row.endTime,
      status: row.status,
      totalPriceInCents: row.totalPriceInCents,
      depositPriceInCents: row.depositPriceInCents,
      notes: row.notes,
      cancellationReason: row.cancellationReason,
      cancelledAt: row.cancelledAt,
      holdExpiresAt: row.holdExpiresAt,
      depositExpiresAt: row.depositExpiresAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      pitchName: row.pitch.name,
      branchId: row.pitch.branchId,
      branchName: row.pitch.branch.name,
      tenantName: row.tenant.name,
      tenantSlug: row.tenant.slug,
      tenantTimezone: row.tenant.timezone,
    }));
  }
}

// -----------------------------------------------------------------------------
// 2. IN-MEMORY REPOSITORY (TESTLER İÇİN DETERMINİSTİK)
// -----------------------------------------------------------------------------

export class InMemoryNotificationRepository implements NotificationRepository {
  public readonly notifications = new Map<string, InAppNotificationRecord>();
  public readonly outbox = new Map<string, OutboxRecord>();
  public readonly deliveryAttempts = new Map<string, DeliveryAttemptRecord[]>();
  public readonly templates = new Map<string, NotificationTemplateRecord>();
  public readonly preferences = new Map<string, UserNotificationPreferenceRecord>();
  public readonly consents: CommunicationConsentItem[] = [];

  private readonly venueRepo?: InMemoryVenueRepository | undefined;
  private readonly authRepo?: InMemoryAuthRepository | undefined;

  constructor(deps?: {
    venueRepo?: InMemoryVenueRepository | undefined;
    authRepo?: InMemoryAuthRepository | undefined;
  }) {
    this.venueRepo = deps?.venueRepo;
    this.authRepo = deps?.authRepo;
  }

  async getUserContactById(userId: string): Promise<UserContactSummary | null> {
    if (!this.authRepo) return null;
    const user = await this.authRepo.findUserById(userId);
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      fullName: user.fullName,
    };
  }

  async createInAppNotificationIdempotent(input: {
    tenantId: string | null;
    userId: string;
    type: NotificationType;
    title: string;
    content: string;
    templateKey: string | null;
    templateVersion: number | null;
    entityType: string | null;
    entityId: string | null;
    dedupeKey: string | null;
    now: Date;
  }): Promise<{ inserted: boolean; notification: InAppNotificationRecord }> {
    if (input.dedupeKey) {
      for (const existing of this.notifications.values()) {
        if (existing.dedupeKey === input.dedupeKey) {
          return { inserted: false, notification: existing };
        }
      }
    }

    const record: InAppNotificationRecord = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      userId: input.userId,
      channel: NotificationChannel.SYSTEM,
      type: input.type,
      title: input.title,
      content: input.content,
      templateKey: input.templateKey,
      templateVersion: input.templateVersion,
      entityType: input.entityType,
      entityId: input.entityId,
      dedupeKey: input.dedupeKey,
      isRead: false,
      sentAt: input.now,
      createdAt: input.now,
    };
    this.notifications.set(record.id, record);
    return { inserted: true, notification: record };
  }

  async listUserNotifications(userId: string, limit = 50): Promise<InAppNotificationRecord[]> {
    return Array.from(this.notifications.values())
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, Math.min(Math.max(1, limit), 200));
  }

  async markUserNotificationRead(
    notificationId: string,
    userId: string
  ): Promise<InAppNotificationRecord | null> {
    const existing = this.notifications.get(notificationId);
    if (!existing || existing.userId !== userId) return null;
    const updated: InAppNotificationRecord = { ...existing, isRead: true };
    this.notifications.set(notificationId, updated);
    return updated;
  }

  async markAllUserNotificationsRead(userId: string): Promise<number> {
    let count = 0;
    for (const [id, n] of this.notifications.entries()) {
      if (n.userId === userId && !n.isRead) {
        this.notifications.set(id, { ...n, isRead: true });
        count += 1;
      }
    }
    return count;
  }

  async enqueueOutboxIdempotent(input: {
    tenantId: string | null;
    userId: string | null;
    notificationId: string | null;
    channel: NotificationChannel;
    type: NotificationType;
    category: NotificationCategory;
    recipient: string;
    subject: string | null;
    body: string;
    templateKey: string;
    templateVersion: number;
    providerTemplateId: string | null;
    payloadJson: string | null;
    entityType: string | null;
    entityId: string | null;
    dedupeKey: string;
    status: NotificationOutboxStatus;
    maxAttempts?: number | undefined;
    nextAttemptAt: Date;
    lastErrorCode?: string | null | undefined;
    lastErrorMessage?: string | null | undefined;
    now: Date;
  }): Promise<{ inserted: boolean; entry: OutboxRecord }> {
    for (const existing of this.outbox.values()) {
      if (existing.dedupeKey === input.dedupeKey) {
        return { inserted: false, entry: existing };
      }
    }

    const record: OutboxRecord = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      userId: input.userId,
      notificationId: input.notificationId,
      channel: input.channel,
      type: input.type,
      category: input.category,
      recipient: input.recipient,
      subject: input.subject,
      body: input.body,
      templateKey: input.templateKey,
      templateVersion: input.templateVersion,
      providerTemplateId: input.providerTemplateId,
      payloadJson: input.payloadJson,
      entityType: input.entityType,
      entityId: input.entityId,
      dedupeKey: input.dedupeKey,
      status: input.status,
      provider: null,
      providerMessageId: null,
      attemptCount: 0,
      maxAttempts: input.maxAttempts ?? 5,
      nextAttemptAt: input.nextAttemptAt,
      lockedAt: null,
      lastErrorCode: input.lastErrorCode ?? null,
      lastErrorMessage: input.lastErrorMessage ?? null,
      sentAt: null,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.outbox.set(record.id, record);
    return { inserted: true, entry: record };
  }

  async claimDueOutboxEntries(
    now: Date,
    batchSize: number,
    tenantId?: string
  ): Promise<OutboxRecord[]> {
    const staleLockCutoff = now.getTime() - STALE_LOCK_TIMEOUT_MS;
    const due = Array.from(this.outbox.values())
      .filter((item) => {
        if (tenantId && item.tenantId !== tenantId) return false;
        if (item.attemptCount >= item.maxAttempts) return false;
        if (
          item.status === NotificationOutboxStatus.PENDING ||
          item.status === NotificationOutboxStatus.FAILED
        ) {
          return item.nextAttemptAt.getTime() <= now.getTime();
        }
        if (item.status === NotificationOutboxStatus.PROCESSING && item.lockedAt) {
          return item.lockedAt.getTime() <= staleLockCutoff;
        }
        return false;
      })
      .sort((a, b) => a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime())
      .slice(0, batchSize);

    const claimed: OutboxRecord[] = [];
    for (const item of due) {
      const updated: OutboxRecord = {
        ...item,
        status: NotificationOutboxStatus.PROCESSING,
        lockedAt: now,
        updatedAt: now,
      };
      this.outbox.set(item.id, updated);
      claimed.push(updated);
    }
    return claimed;
  }

  async markOutboxSent(input: {
    outboxId: string;
    attemptNumber: number;
    provider: string;
    providerMessageId: string;
    durationMs: number;
    now: Date;
  }): Promise<OutboxRecord> {
    const current = this.outbox.get(input.outboxId);
    if (!current) throw new NotificationError("NOT_FOUND", "Outbox kaydı bulunamadı.", 404);

    const attempt: DeliveryAttemptRecord = {
      id: crypto.randomUUID(),
      outboxId: input.outboxId,
      attemptNumber: input.attemptNumber,
      provider: input.provider,
      status: "SENT",
      providerMessageId: input.providerMessageId,
      errorCode: null,
      errorMessage: null,
      isRetryable: false,
      durationMs: input.durationMs,
      attemptedAt: input.now,
    };
    const existingAttempts = this.deliveryAttempts.get(input.outboxId) ?? [];
    existingAttempts.push(attempt);
    this.deliveryAttempts.set(input.outboxId, existingAttempts);

    const updated: OutboxRecord = {
      ...current,
      status: NotificationOutboxStatus.SENT,
      provider: input.provider,
      providerMessageId: input.providerMessageId,
      attemptCount: input.attemptNumber,
      lockedAt: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      sentAt: input.now,
      updatedAt: input.now,
    };
    this.outbox.set(input.outboxId, updated);
    return updated;
  }

  async markOutboxFailed(input: {
    outboxId: string;
    attemptNumber: number;
    provider: string;
    errorCode: string;
    errorMessage: string;
    isRetryable: boolean;
    nextAttemptAt: Date;
    durationMs: number;
    now: Date;
  }): Promise<{ entry: OutboxRecord; movedToDeadLetter: boolean }> {
    const current = this.outbox.get(input.outboxId);
    if (!current) throw new NotificationError("NOT_FOUND", "Outbox kaydı bulunamadı.", 404);

    const exhausted = !input.isRetryable || input.attemptNumber >= current.maxAttempts;
    const nextStatus = exhausted
      ? NotificationOutboxStatus.DEAD_LETTER
      : NotificationOutboxStatus.FAILED;

    const attempt: DeliveryAttemptRecord = {
      id: crypto.randomUUID(),
      outboxId: input.outboxId,
      attemptNumber: input.attemptNumber,
      provider: input.provider,
      status: "FAILED",
      providerMessageId: null,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage.slice(0, 500),
      isRetryable: input.isRetryable,
      durationMs: input.durationMs,
      attemptedAt: input.now,
    };
    const existingAttempts = this.deliveryAttempts.get(input.outboxId) ?? [];
    existingAttempts.push(attempt);
    this.deliveryAttempts.set(input.outboxId, existingAttempts);

    const updated: OutboxRecord = {
      ...current,
      status: nextStatus,
      provider: input.provider,
      attemptCount: input.attemptNumber,
      nextAttemptAt: input.nextAttemptAt,
      lockedAt: null,
      lastErrorCode: input.errorCode,
      lastErrorMessage: input.errorMessage.slice(0, 500),
      updatedAt: input.now,
    };
    this.outbox.set(input.outboxId, updated);
    return { entry: updated, movedToDeadLetter: exhausted };
  }

  async rescheduleOutboxEntry(input: {
    outboxId: string;
    nextAttemptAt: Date;
    now: Date;
  }): Promise<OutboxRecord> {
    const current = this.outbox.get(input.outboxId);
    if (!current) throw new NotificationError("NOT_FOUND", "Outbox kaydı bulunamadı.", 404);
    const updated: OutboxRecord = {
      ...current,
      status: NotificationOutboxStatus.PENDING,
      nextAttemptAt: input.nextAttemptAt,
      lockedAt: null,
      updatedAt: input.now,
    };
    this.outbox.set(input.outboxId, updated);
    return updated;
  }

  async getOutboxById(outboxId: string): Promise<OutboxWithAttemptsRecord | null> {
    const entry = this.outbox.get(outboxId);
    if (!entry) return null;
    return {
      ...entry,
      deliveryAttempts: [...(this.deliveryAttempts.get(outboxId) ?? [])],
    };
  }

  async listOutboxEntries(filters: {
    tenantId?: string | null | undefined;
    status?: NotificationOutboxStatus | undefined;
    channel?: NotificationChannel | undefined;
    limit: number;
  }): Promise<OutboxWithAttemptsRecord[]> {
    return Array.from(this.outbox.values())
      .filter((entry) => {
        if (filters.tenantId !== undefined && entry.tenantId !== filters.tenantId) return false;
        if (filters.status && entry.status !== filters.status) return false;
        if (filters.channel && entry.channel !== filters.channel) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, Math.min(Math.max(1, filters.limit), 200))
      .map((entry) => ({
        ...entry,
        deliveryAttempts: [...(this.deliveryAttempts.get(entry.id) ?? [])],
      }));
  }

  async retryOutboxEntryAtomic(input: {
    outboxId: string;
    now: Date;
  }): Promise<OutboxRecord | null> {
    const existing = this.outbox.get(input.outboxId);
    if (!existing) return null;
    if (
      existing.status !== NotificationOutboxStatus.FAILED &&
      existing.status !== NotificationOutboxStatus.DEAD_LETTER
    ) {
      throw new NotificationError(
        "INVALID_STATE_TRANSITION",
        "Yalnızca başarısız (FAILED) veya DEAD_LETTER durumundaki bildirimler yeniden denenebilir.",
        409
      );
    }

    const nextMaxAttempts =
      existing.attemptCount >= existing.maxAttempts
        ? existing.attemptCount + 1
        : existing.maxAttempts;

    const updated: OutboxRecord = {
      ...existing,
      status: NotificationOutboxStatus.PENDING,
      maxAttempts: nextMaxAttempts,
      nextAttemptAt: input.now,
      lockedAt: null,
      updatedAt: input.now,
    };
    this.outbox.set(input.outboxId, updated);
    return updated;
  }

  async resolveEffectiveTemplate(
    tenantId: string | null,
    type: NotificationType,
    channel: NotificationChannel
  ): Promise<NotificationTemplateRecord | null> {
    const all = Array.from(this.templates.values());
    if (tenantId) {
      const tenantSpecific = all
        .filter((t) => t.tenantId === tenantId && t.type === type && t.channel === channel && t.isActive)
        .sort((a, b) => b.version - a.version)[0];
      if (tenantSpecific) return tenantSpecific;
    }

    return (
      all
        .filter((t) => t.tenantId === null && t.type === type && t.channel === channel && t.isActive)
        .sort((a, b) => b.version - a.version)[0] ?? null
    );
  }

  async listTemplates(tenantId: string | null): Promise<NotificationTemplateRecord[]> {
    return Array.from(this.templates.values())
      .filter((t) => t.tenantId === tenantId)
      .sort((a, b) => b.version - a.version);
  }

  async publishTemplateVersion(input: {
    tenantId: string | null;
    type: NotificationType;
    channel: NotificationChannel;
    locale: string;
    subjectTemplate: string | null;
    bodyTemplate: string;
    providerTemplateId: string | null;
    isApproved: boolean;
    createdById: string;
    now: Date;
  }): Promise<NotificationTemplateRecord> {
    let maxVersion = 0;
    for (const [id, t] of this.templates.entries()) {
      if (t.tenantId === input.tenantId && t.type === input.type && t.channel === input.channel) {
        if (t.version > maxVersion) maxVersion = t.version;
        if (t.isActive) {
          this.templates.set(id, { ...t, isActive: false, updatedAt: input.now });
        }
      }
    }

    const created: NotificationTemplateRecord = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      type: input.type,
      channel: input.channel,
      version: maxVersion + 1,
      locale: input.locale,
      subjectTemplate: input.subjectTemplate,
      bodyTemplate: input.bodyTemplate,
      providerTemplateId: input.providerTemplateId,
      isApproved: input.isApproved,
      isActive: true,
      createdById: input.createdById,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.templates.set(created.id, created);
    return created;
  }

  async getUserPreferences(userId: string): Promise<UserNotificationPreferenceRecord | null> {
    return this.preferences.get(userId) ?? null;
  }

  async upsertUserPreferences(
    userId: string,
    patch: Partial<{
      emailTransactional: boolean;
      smsTransactional: boolean;
      whatsappTransactional: boolean;
      emailReminders: boolean;
      smsReminders: boolean;
      whatsappReminders: boolean;
      emailMarketing: boolean;
      smsMarketing: boolean;
      whatsappMarketing: boolean;
      reminder24hEnabled: boolean;
      reminder2hEnabled: boolean;
      quietHoursStart: string | null;
      quietHoursEnd: string | null;
    }>,
    now: Date
  ): Promise<UserNotificationPreferenceRecord> {
    const existing = this.preferences.get(userId);
    const next: UserNotificationPreferenceRecord = {
      id: existing?.id ?? crypto.randomUUID(),
      userId,
      emailTransactional: patch.emailTransactional ?? existing?.emailTransactional ?? true,
      smsTransactional: patch.smsTransactional ?? existing?.smsTransactional ?? true,
      whatsappTransactional: patch.whatsappTransactional ?? existing?.whatsappTransactional ?? false,
      emailReminders: patch.emailReminders ?? existing?.emailReminders ?? true,
      smsReminders: patch.smsReminders ?? existing?.smsReminders ?? true,
      whatsappReminders: patch.whatsappReminders ?? existing?.whatsappReminders ?? false,
      emailMarketing: patch.emailMarketing ?? existing?.emailMarketing ?? false,
      smsMarketing: patch.smsMarketing ?? existing?.smsMarketing ?? false,
      whatsappMarketing: patch.whatsappMarketing ?? existing?.whatsappMarketing ?? false,
      reminder24hEnabled: patch.reminder24hEnabled ?? existing?.reminder24hEnabled ?? true,
      reminder2hEnabled: patch.reminder2hEnabled ?? existing?.reminder2hEnabled ?? true,
      quietHoursStart:
        patch.quietHoursStart !== undefined
          ? patch.quietHoursStart
          : (existing?.quietHoursStart ?? null),
      quietHoursEnd:
        patch.quietHoursEnd !== undefined
          ? patch.quietHoursEnd
          : (existing?.quietHoursEnd ?? null),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.preferences.set(userId, next);
    return next;
  }

  async listUserConsentRecords(userId: string, limit = 100): Promise<CommunicationConsentItem[]> {
    return this.consents
      .filter((c) => c.userId === userId)
      .sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime())
      .slice(0, Math.min(Math.max(1, limit), 300));
  }

  async appendConsentRecord(input: {
    userId: string;
    channel: NotificationChannel;
    category: NotificationCategory;
    action: ConsentAction;
    policyVersion: string;
    source: string;
    ipAddress?: string | null | undefined;
    userAgent?: string | null | undefined;
    now: Date;
  }): Promise<CommunicationConsentItem> {
    const record: CommunicationConsentItem = Object.freeze({
      id: crypto.randomUUID(),
      userId: input.userId,
      channel: input.channel,
      category: input.category,
      action: input.action,
      policyVersion: input.policyVersion,
      source: input.source,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      recordedAt: input.now,
    });
    this.consents.push(record);
    return record;
  }

  async listConfirmedBookingsInStartWindow(params: {
    windowStartUtc: Date;
    windowEndUtc: Date;
    tenantId?: string | undefined;
  }): Promise<BookingDetailsRecord[]> {
    if (!this.venueRepo) return [];
    const results: BookingDetailsRecord[] = [];
    for (const b of this.venueRepo.bookings.values()) {
      if (params.tenantId && b.tenantId !== params.tenantId) continue;
      if (b.status !== BookingStatus.CONFIRMED) continue;
      if (
        b.startTime.getTime() <= params.windowStartUtc.getTime() ||
        b.startTime.getTime() > params.windowEndUtc.getTime()
      ) {
        continue;
      }
      const details = await this.venueRepo.getBookingDetailsById(b.id);
      if (details) results.push(details);
    }
    return results.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  }
}
