-- Faz 17: Kupon, Kampanya ve Sadakat (Coupons, Campaigns & Loyalty Ledger)

-- 1. Enums
DO $$ BEGIN
  CREATE TYPE "DiscountType" AS ENUM ('PERCENTAGE', 'FIXED_CENTS');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "CouponRedemptionStatus" AS ENUM ('RESERVED', 'APPLIED', 'RELEASED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "LoyaltyEntryType" AS ENUM ('EARN', 'REDEEM', 'REVERSAL', 'EXPIRE', 'ADMIN_ADJUST');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CAMPAIGN_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CAMPAIGN_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'COUPON_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'COUPON_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LOYALTY_ADMIN_ADJUSTED';

-- 2. Booking price breakdown columns
ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "originalTotalPriceInCents" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "discountAmountInCents" INTEGER NOT NULL DEFAULT 0;

-- 3. Campaigns table
CREATE TABLE "campaigns" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "discountType" "DiscountType" NOT NULL,
  "discountValue" INTEGER NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "applicablePitchIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "applicableDaysOfWeek" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "startHour" INTEGER,
  "endHour" INTEGER,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campaigns_discount_value_check" CHECK ("discountValue" > 0),
  CONSTRAINT "campaigns_dates_check" CHECK ("startsAt" < "endsAt")
);

CREATE INDEX "campaigns_tenantId_isActive_startsAt_endsAt_idx"
  ON "campaigns"("tenantId", "isActive", "startsAt", "endsAt");

ALTER TABLE "campaigns"
  ADD CONSTRAINT "campaigns_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 4. Coupons table
CREATE TABLE "coupons" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "campaignId" TEXT,
  "code" TEXT NOT NULL,
  "discountType" "DiscountType" NOT NULL,
  "discountValue" INTEGER NOT NULL,
  "minBookingAmountInCents" INTEGER NOT NULL DEFAULT 0,
  "maxDiscountInCents" INTEGER,
  "totalUsageLimit" INTEGER,
  "perUserLimit" INTEGER NOT NULL DEFAULT 1,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "coupons_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupons_discount_value_check" CHECK ("discountValue" > 0),
  CONSTRAINT "coupons_min_booking_check" CHECK ("minBookingAmountInCents" >= 0),
  CONSTRAINT "coupons_per_user_limit_check" CHECK ("perUserLimit" >= 1),
  CONSTRAINT "coupons_used_count_check" CHECK ("usedCount" >= 0),
  CONSTRAINT "coupons_total_usage_limit_check" CHECK ("totalUsageLimit" IS NULL OR "usedCount" <= "totalUsageLimit"),
  CONSTRAINT "coupons_dates_check" CHECK ("startsAt" < "endsAt")
);

CREATE UNIQUE INDEX "coupons_tenantId_code_key" ON "coupons"("tenantId", "code");
CREATE INDEX "coupons_tenantId_isActive_startsAt_endsAt_idx"
  ON "coupons"("tenantId", "isActive", "startsAt", "endsAt");

ALTER TABLE "coupons"
  ADD CONSTRAINT "coupons_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "coupons"
  ADD CONSTRAINT "coupons_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 5. CouponRedemptions table
CREATE TABLE "coupon_redemptions" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "couponId" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "discountAmountInCents" INTEGER NOT NULL,
  "status" "CouponRedemptionStatus" NOT NULL DEFAULT 'RESERVED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupon_redemptions_discount_amount_check" CHECK ("discountAmountInCents" >= 0)
);

CREATE UNIQUE INDEX "coupon_redemptions_bookingId_key" ON "coupon_redemptions"("bookingId");
CREATE INDEX "coupon_redemptions_tenantId_couponId_userId_status_idx"
  ON "coupon_redemptions"("tenantId", "couponId", "userId", "status");

ALTER TABLE "coupon_redemptions"
  ADD CONSTRAINT "coupon_redemptions_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "coupon_redemptions"
  ADD CONSTRAINT "coupon_redemptions_couponId_fkey"
  FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "coupon_redemptions"
  ADD CONSTRAINT "coupon_redemptions_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "coupon_redemptions"
  ADD CONSTRAINT "coupon_redemptions_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 6. LoyaltyLedger (append-only) table
CREATE TABLE "loyalty_ledgers" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "bookingId" TEXT,
  "entryType" "LoyaltyEntryType" NOT NULL,
  "pointsDelta" INTEGER NOT NULL,
  "referenceLedgerId" TEXT,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "loyalty_ledgers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "loyalty_ledgers_points_delta_nonzero_check" CHECK ("pointsDelta" <> 0)
);

CREATE INDEX "loyalty_ledgers_tenantId_userId_createdAt_idx"
  ON "loyalty_ledgers"("tenantId", "userId", "createdAt");

CREATE INDEX "loyalty_ledgers_tenantId_bookingId_entryType_idx"
  ON "loyalty_ledgers"("tenantId", "bookingId", "entryType");

CREATE UNIQUE INDEX "loyalty_ledgers_booking_idempotent_idx"
  ON "loyalty_ledgers"("tenantId", "bookingId", "entryType")
  WHERE "bookingId" IS NOT NULL AND "entryType" IN ('EARN', 'REVERSAL');

ALTER TABLE "loyalty_ledgers"
  ADD CONSTRAINT "loyalty_ledgers_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "loyalty_ledgers"
  ADD CONSTRAINT "loyalty_ledgers_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "loyalty_ledgers"
  ADD CONSTRAINT "loyalty_ledgers_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "loyalty_ledgers"
  ADD CONSTRAINT "loyalty_ledgers_referenceLedgerId_fkey"
  FOREIGN KEY ("referenceLedgerId") REFERENCES "loyalty_ledgers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Append-only immutability trigger on loyalty_ledgers
CREATE OR REPLACE FUNCTION prevent_loyalty_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'loyalty_ledgers is append-only: % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_loyalty_ledger_mutation ON "loyalty_ledgers";
CREATE TRIGGER trg_prevent_loyalty_ledger_mutation
  BEFORE UPDATE OR DELETE ON "loyalty_ledgers"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_loyalty_ledger_mutation();
