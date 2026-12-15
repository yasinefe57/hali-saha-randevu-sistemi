-- ==============================================================================
-- Faz 7: Revize Slot İçin Ek Talep / Bekleme Listesi, Atomik Teklif & Bildirimler
-- ==============================================================================

-- 1. AuditAction enum'una bekleme listesi ve teklif aksiyonlarını ekle
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'WAITLIST_JOINED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'WAITLIST_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'WAITLIST_OFFER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'WAITLIST_OFFER_ACCEPTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'WAITLIST_OFFER_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'WAITLIST_OFFER_EXPIRED';

-- 2. NotificationType enum'una süre aşımı ve bekleme listesi bildirim tiplerini ekle
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'BOOKING_EXPIRED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'WAITLIST_JOINED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'WAITLIST_OFFER_EXPIRED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'WAITLIST_CLOSED';

-- 3. waitlist_entries güncellemeleri ve mükerrer talep / sıra bütünlüğü kısıtları
ALTER TABLE "waitlist_entries"
  ADD COLUMN IF NOT EXISTS "statusReason" TEXT;

ALTER TABLE "waitlist_entries"
  ADD CONSTRAINT "waitlist_entries_queue_position_check"
  CHECK ("queuePosition" >= 1);

CREATE UNIQUE INDEX IF NOT EXISTS "waitlist_entries_slot_queue_position_key"
  ON "waitlist_entries"("tenantId", "pitchId", "startTime", "endTime", "queuePosition");

-- Aynı kullanıcı aynı slot için aynı anda birden fazla aktif (WAITING / OFFERED) bekleme talebi bırakamaz
CREATE UNIQUE INDEX IF NOT EXISTS "waitlist_entries_unique_active_user_slot"
  ON "waitlist_entries"("tenantId", "pitchId", "startTime", "endTime", "userId")
  WHERE ("status" IN ('WAITING', 'OFFERED'));

CREATE INDEX IF NOT EXISTS "waitlist_entries_tenantId_status_startTime_idx"
  ON "waitlist_entries"("tenantId", "status", "startTime");

-- 4. offers güncellemeleri: atomik hold rezervasyon bağı ve aynı slota çifte teklif engeli
ALTER TABLE "offers"
  ADD COLUMN IF NOT EXISTS "bookingId" TEXT,
  ADD COLUMN IF NOT EXISTS "respondedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "offers_bookingId_key"
  ON "offers"("bookingId")
  WHERE ("bookingId" IS NOT NULL);

CREATE INDEX IF NOT EXISTS "offers_userId_status_idx"
  ON "offers"("userId", "status");

ALTER TABLE "offers"
  ADD CONSTRAINT "offers_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- KRİTİK KABUL KRİTERİ 1: Aynı saha ve çakışan zaman aralığı için aynı anda iki PENDING teklif olamaz!
ALTER TABLE "offers" ADD CONSTRAINT "no_overlapping_pending_offers"
EXCLUDE USING gist (
  "pitchId" WITH =,
  tstzrange("startTime", "endTime") WITH &&
)
WHERE ("status" = 'PENDING');

-- 5. notifications güncellemeleri: idempotent bildirim dedupeKey ve kaynak referansı
ALTER TABLE "notifications"
  ADD COLUMN IF NOT EXISTS "entityType" TEXT,
  ADD COLUMN IF NOT EXISTS "entityId" TEXT,
  ADD COLUMN IF NOT EXISTS "dedupeKey" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "notifications_dedupeKey_key"
  ON "notifications"("dedupeKey")
  WHERE ("dedupeKey" IS NOT NULL);

CREATE INDEX IF NOT EXISTS "notifications_userId_createdAt_idx"
  ON "notifications"("userId", "createdAt");
