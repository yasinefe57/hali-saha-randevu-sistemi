-- ==============================================================================
-- Faz 6: Kapora, Hosted Ödeme, Webhook Idempotency, İade, Makbuz ve Uzlaştırma
-- ==============================================================================

-- 1. AuditAction enum'una ödeme aksiyonlarını ekle
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYMENT_INITIATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYMENT_CONFIRMED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYMENT_FAILED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYMENT_REFUNDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYMENT_RECONCILED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYMENT_WEBHOOK_REJECTED';

-- 2. deposits tablosuna makbuz ve iade alanlarını ekle
ALTER TABLE "deposits"
  ADD COLUMN IF NOT EXISTS "receiptNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "refundedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "refundAmountInCents" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "refundReason" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "deposits_receiptNumber_key" ON "deposits"("receiptNumber");

ALTER TABLE "deposits"
  ADD CONSTRAINT "deposits_amount_check" CHECK (
    "amountInCents" >= 0
    AND "refundAmountInCents" >= 0
    AND "refundAmountInCents" <= "amountInCents"
  );

-- 3. payment_attempts tablosuna hosted checkout ve uzlaştırma alanlarını ekle
ALTER TABLE "payment_attempts"
  ADD COLUMN IF NOT EXISTS "checkoutUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "webhookEventId" TEXT,
  ADD COLUMN IF NOT EXISTS "reconciledAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "payment_attempts_provider_providerTxId_idx"
  ON "payment_attempts"("provider", "providerTxId");

ALTER TABLE "payment_attempts"
  ADD CONSTRAINT "payment_attempts_amount_check" CHECK ("amountInCents" >= 0);

-- 4. Webhook olay tekilliği (DB-level idempotency) ve izleme tablosu
CREATE TABLE IF NOT EXISTS "payment_webhook_events" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "provider" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "providerTxId" TEXT,
  "attemptId" TEXT,
  "signatureVerified" BOOLEAN NOT NULL DEFAULT false,
  "payloadHash" TEXT NOT NULL,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payment_webhook_events_provider_eventId_key"
  ON "payment_webhook_events"("provider", "eventId");
CREATE INDEX IF NOT EXISTS "payment_webhook_events_tenantId_createdAt_idx"
  ON "payment_webhook_events"("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "payment_webhook_events_provider_providerTxId_idx"
  ON "payment_webhook_events"("provider", "providerTxId");

ALTER TABLE "payment_webhook_events"
  ADD CONSTRAINT "payment_webhook_events_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
