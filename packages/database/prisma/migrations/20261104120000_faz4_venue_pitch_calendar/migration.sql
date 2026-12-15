-- ==============================================================================
-- Faz 4: İşletme, Saha ve Takvim Yönetimi Migration
-- ==============================================================================

-- AlterTable tenants: işletme profili, iletişim, adres ve varsayılan seans ayarları
ALTER TABLE "tenants"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "contactEmail" TEXT,
  ADD COLUMN "contactPhone" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "district" TEXT,
  ADD COLUMN "address" TEXT,
  ADD COLUMN "logoUrl" TEXT,
  ADD COLUMN "defaultSlotDurationMinutes" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN "defaultStartIntervalMinutes" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN "defaultBufferMinutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable branches: şube profili, e-posta ve aktiflik durumu
ALTER TABLE "branches"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable pitches: saha açıklaması, boyut, özellikler ve fotoğraflar
ALTER TABLE "pitches"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "dimensions" TEXT,
  ADD COLUMN "features" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "photoUrls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- AlterTable opening_hours: başlangıç adımı (startIntervalMinutes)
ALTER TABLE "opening_hours"
  ADD COLUMN "startIntervalMinutes" INTEGER NOT NULL DEFAULT 60;

-- Check Constraints: veri bütünlüğü ve geçerli aralık garantileri
ALTER TABLE "tenants"
  ADD CONSTRAINT "tenants_default_slot_settings_check" CHECK (
    "defaultSlotDurationMinutes" >= 30
    AND "defaultSlotDurationMinutes" <= 240
    AND "defaultStartIntervalMinutes" >= 15
    AND "defaultStartIntervalMinutes" <= 240
    AND "defaultBufferMinutes" >= 0
    AND "defaultBufferMinutes" <= 60
  );

ALTER TABLE "pitches"
  ADD CONSTRAINT "pitches_capacity_check" CHECK ("capacity" >= 2 AND "capacity" <= 44);

ALTER TABLE "opening_hours"
  ADD CONSTRAINT "opening_hours_dayofweek_check" CHECK ("dayOfWeek" >= 0 AND "dayOfWeek" <= 6),
  ADD CONSTRAINT "opening_hours_duration_check" CHECK (
    "slotDurationMinutes" >= 30
    AND "slotDurationMinutes" <= 240
    AND "startIntervalMinutes" >= 15
    AND "startIntervalMinutes" <= 240
    AND "bufferDurationMinutes" >= 0
    AND "bufferDurationMinutes" <= 60
  );

ALTER TABLE "blackouts"
  ADD CONSTRAINT "blackouts_valid_range_check" CHECK ("startDateTime" < "endDateTime");

ALTER TABLE "price_rules"
  ADD CONSTRAINT "price_rules_positive_price_check" CHECK ("priceInCents" > 0),
  ADD CONSTRAINT "price_rules_valid_day_hour_check" CHECK (
    ("dayOfWeek" IS NULL OR ("dayOfWeek" >= 0 AND "dayOfWeek" <= 6))
    AND "startHour" >= 0 AND "startHour" <= 23
    AND "endHour" >= 0 AND "endHour" <= 23
  );
