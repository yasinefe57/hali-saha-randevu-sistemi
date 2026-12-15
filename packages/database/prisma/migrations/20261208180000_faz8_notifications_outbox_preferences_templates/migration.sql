-- ==============================================================================
-- Faz 8: Bildirimler, Transactional Outbox, Şablon Sürümleme ve Yasal İzinler
-- ==============================================================================

-- 1. Yeni Enum Değerleri ve Enum Tipleri
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'NOTIFICATION_PREFERENCES_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'NOTIFICATION_CONSENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'NOTIFICATION_TEMPLATE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'NOTIFICATION_RETRIED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'NOTIFICATION_DISPATCH_FAILED';

ALTER TYPE "NotificationChannel" ADD VALUE IF NOT EXISTS 'WHATSAPP';

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'AUTH_VERIFICATION';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'AUTH_PASSWORD_RESET';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'AUTH_INVITATION';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PAYMENT_FAILED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PAYMENT_REFUNDED';

DO $$ BEGIN
  CREATE TYPE "NotificationCategory" AS ENUM ('TRANSACTIONAL', 'REMINDER', 'MARKETING');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "NotificationOutboxStatus" AS ENUM (
    'PENDING',
    'PROCESSING',
    'SENT',
    'FAILED',
    'DEAD_LETTER',
    'SUPPRESSED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ConsentAction" AS ENUM ('GRANTED', 'REVOKED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 2. notifications tablosu genişletme (platform-seviyesi auth bildirimleri ve şablon izlenebilirliği)
ALTER TABLE "notifications"
  ALTER COLUMN "tenantId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "templateKey" TEXT,
  ADD COLUMN IF NOT EXISTS "templateVersion" INTEGER;

-- 3. notification_outbox tablosu (Transactional Outbox Pattern)
CREATE TABLE IF NOT EXISTS "notification_outbox" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "userId" TEXT,
  "notificationId" TEXT,
  "channel" "NotificationChannel" NOT NULL,
  "type" "NotificationType" NOT NULL,
  "category" "NotificationCategory" NOT NULL DEFAULT 'TRANSACTIONAL',
  "recipient" TEXT NOT NULL,
  "subject" TEXT,
  "body" TEXT NOT NULL,
  "templateKey" TEXT NOT NULL,
  "templateVersion" INTEGER NOT NULL DEFAULT 1,
  "providerTemplateId" TEXT,
  "payloadJson" TEXT,
  "entityType" TEXT,
  "entityId" TEXT,
  "dedupeKey" TEXT NOT NULL,
  "status" "NotificationOutboxStatus" NOT NULL DEFAULT 'PENDING',
  "provider" TEXT,
  "providerMessageId" TEXT,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "lastErrorMessage" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_outbox_attempt_check" CHECK ("attemptCount" >= 0 AND "maxAttempts" >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_outbox_dedupeKey_key"
  ON "notification_outbox"("dedupeKey");

CREATE INDEX IF NOT EXISTS "notification_outbox_status_nextAttemptAt_idx"
  ON "notification_outbox"("status", "nextAttemptAt");

CREATE INDEX IF NOT EXISTS "notification_outbox_tenantId_createdAt_idx"
  ON "notification_outbox"("tenantId", "createdAt");

CREATE INDEX IF NOT EXISTS "notification_outbox_userId_createdAt_idx"
  ON "notification_outbox"("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "notification_outbox_entityType_entityId_idx"
  ON "notification_outbox"("entityType", "entityId");

ALTER TABLE "notification_outbox"
  ADD CONSTRAINT "notification_outbox_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification_outbox"
  ADD CONSTRAINT "notification_outbox_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification_outbox"
  ADD CONSTRAINT "notification_outbox_notificationId_fkey"
  FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. notification_delivery_attempts tablosu (her teslimat denemesinin izlenebilir geçmişi)
CREATE TABLE IF NOT EXISTS "notification_delivery_attempts" (
  "id" TEXT NOT NULL,
  "outboxId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "provider" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "providerMessageId" TEXT,
  "errorCode" TEXT,
  "errorMessage" TEXT,
  "isRetryable" BOOLEAN NOT NULL DEFAULT true,
  "durationMs" INTEGER NOT NULL DEFAULT 0,
  "attemptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "notification_delivery_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_delivery_attempts_number_check" CHECK ("attemptNumber" >= 1)
);

CREATE INDEX IF NOT EXISTS "notification_delivery_attempts_outboxId_attemptNumber_idx"
  ON "notification_delivery_attempts"("outboxId", "attemptNumber");

ALTER TABLE "notification_delivery_attempts"
  ADD CONSTRAINT "notification_delivery_attempts_outboxId_fkey"
  FOREIGN KEY ("outboxId") REFERENCES "notification_outbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 5. notification_templates tablosu (şablon sürümleme ve işletmeye özel kişiselleştirme)
CREATE TABLE IF NOT EXISTS "notification_templates" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "type" "NotificationType" NOT NULL,
  "channel" "NotificationChannel" NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "locale" TEXT NOT NULL DEFAULT 'tr-TR',
  "subjectTemplate" TEXT,
  "bodyTemplate" TEXT NOT NULL,
  "providerTemplateId" TEXT,
  "isApproved" BOOLEAN NOT NULL DEFAULT true,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_templates_version_check" CHECK ("version" >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_templates_tenantId_type_channel_version_key"
  ON "notification_templates"("tenantId", "type", "channel", "version");

CREATE UNIQUE INDEX IF NOT EXISTS "notification_templates_global_type_channel_version_key"
  ON "notification_templates"("type", "channel", "version")
  WHERE ("tenantId" IS NULL);

CREATE INDEX IF NOT EXISTS "notification_templates_tenantId_type_channel_isActive_idx"
  ON "notification_templates"("tenantId", "type", "channel", "isActive");

ALTER TABLE "notification_templates"
  ADD CONSTRAINT "notification_templates_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 6. user_notification_preferences tablosu (kullanıcı iletişim ve hatırlatma tercihleri)
CREATE TABLE IF NOT EXISTS "user_notification_preferences" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "emailTransactional" BOOLEAN NOT NULL DEFAULT true,
  "smsTransactional" BOOLEAN NOT NULL DEFAULT true,
  "whatsappTransactional" BOOLEAN NOT NULL DEFAULT false,
  "emailReminders" BOOLEAN NOT NULL DEFAULT true,
  "smsReminders" BOOLEAN NOT NULL DEFAULT true,
  "whatsappReminders" BOOLEAN NOT NULL DEFAULT false,
  "emailMarketing" BOOLEAN NOT NULL DEFAULT false,
  "smsMarketing" BOOLEAN NOT NULL DEFAULT false,
  "whatsappMarketing" BOOLEAN NOT NULL DEFAULT false,
  "reminder24hEnabled" BOOLEAN NOT NULL DEFAULT true,
  "reminder2hEnabled" BOOLEAN NOT NULL DEFAULT true,
  "quietHoursStart" TEXT,
  "quietHoursEnd" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "user_notification_preferences_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_notification_preferences_userId_key"
  ON "user_notification_preferences"("userId");

ALTER TABLE "user_notification_preferences"
  ADD CONSTRAINT "user_notification_preferences_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 7. communication_consent_records tablosu (değiştirilemez KVKK & İYS yasal izin kayıtları)
CREATE TABLE IF NOT EXISTS "communication_consent_records" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "channel" "NotificationChannel" NOT NULL,
  "category" "NotificationCategory" NOT NULL,
  "action" "ConsentAction" NOT NULL,
  "policyVersion" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "communication_consent_records_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "communication_consent_records_user_channel_cat_idx"
  ON "communication_consent_records"("userId", "channel", "category", "recordedAt");

ALTER TABLE "communication_consent_records"
  ADD CONSTRAINT "communication_consent_records_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Yasal iletişim izin kayıtları değiştirilemez (KVKK / İYS denetim izi)
CREATE OR REPLACE FUNCTION prevent_consent_record_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'communication_consent_records yasal izin kayıtları değiştirilemez (immutable).';
  END IF;

  IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM "users" WHERE "id" = OLD."userId") THEN
    RAISE EXCEPTION 'communication_consent_records yasal izin kayıtları doğrudan silinemez (immutable).';
  END IF;

  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_consent_record_mutation ON "communication_consent_records";
CREATE TRIGGER trg_prevent_consent_record_mutation
BEFORE UPDATE OR DELETE ON "communication_consent_records"
FOR EACH ROW EXECUTE FUNCTION prevent_consent_record_mutation();
