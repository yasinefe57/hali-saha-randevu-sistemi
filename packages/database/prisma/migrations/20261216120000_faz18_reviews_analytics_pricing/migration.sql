-- Faz 18: Yorum, Puanlama, Analitik ve Dinamik Fiyat Önerileri

CREATE TYPE "ReviewModerationStatus" AS ENUM ('PUBLISHED', 'FLAGGED', 'HIDDEN');
CREATE TYPE "ReviewReportStatus" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');
CREATE TYPE "PriceSuggestionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED');

CREATE TABLE "reviews" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "pitchId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT NOT NULL,
    "moderationStatus" "ReviewModerationStatus" NOT NULL DEFAULT 'PUBLISHED',
    "ownerReply" TEXT,
    "ownerRepliedAt" TIMESTAMP(3),
    "ownerRepliedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reviews_rating_check" CHECK ("rating" BETWEEN 1 AND 5)
);

CREATE TABLE "review_reports" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ReviewReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_reports_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "daily_pitch_metrics" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "pitchId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "operationalHour" INTEGER NOT NULL,
    "totalSlots" INTEGER NOT NULL DEFAULT 0,
    "bookedSlots" INTEGER NOT NULL DEFAULT 0,
    "completedSlots" INTEGER NOT NULL DEFAULT 0,
    "cancelledSlots" INTEGER NOT NULL DEFAULT 0,
    "noShowSlots" INTEGER NOT NULL DEFAULT 0,
    "grossRevenueInCents" INTEGER NOT NULL DEFAULT 0,
    "netRevenueInCents" INTEGER NOT NULL DEFAULT 0,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_pitch_metrics_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "price_suggestions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "pitchId" TEXT,
    "dayOfWeek" INTEGER NOT NULL,
    "startHour" INTEGER NOT NULL,
    "endHour" INTEGER NOT NULL,
    "currentPriceInCents" INTEGER NOT NULL,
    "suggestedPriceInCents" INTEGER NOT NULL,
    "rationale" TEXT NOT NULL,
    "status" "PriceSuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_suggestions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "price_suggestions_suggested_price_check" CHECK ("suggestedPriceInCents" > 0)
);

CREATE UNIQUE INDEX "reviews_bookingId_key" ON "reviews"("bookingId");
CREATE INDEX "reviews_tenantId_pitchId_moderationStatus_idx" ON "reviews"("tenantId", "pitchId", "moderationStatus");

CREATE UNIQUE INDEX "review_reports_reviewId_reporterUserId_key" ON "review_reports"("reviewId", "reporterUserId");
CREATE INDEX "review_reports_tenantId_status_idx" ON "review_reports"("tenantId", "status");

CREATE UNIQUE INDEX "daily_pitch_metrics_tenantId_pitchId_businessDate_operationalHour_key" ON "daily_pitch_metrics"("tenantId", "pitchId", "businessDate", "operationalHour");
CREATE INDEX "daily_pitch_metrics_tenantId_businessDate_idx" ON "daily_pitch_metrics"("tenantId", "businessDate");

CREATE INDEX "price_suggestions_tenantId_status_createdAt_idx" ON "price_suggestions"("tenantId", "status", "createdAt");

ALTER TABLE "reviews" ADD CONSTRAINT "reviews_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_pitchId_fkey" FOREIGN KEY ("pitchId") REFERENCES "pitches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "daily_pitch_metrics" ADD CONSTRAINT "daily_pitch_metrics_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "daily_pitch_metrics" ADD CONSTRAINT "daily_pitch_metrics_pitchId_fkey" FOREIGN KEY ("pitchId") REFERENCES "pitches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "price_suggestions" ADD CONSTRAINT "price_suggestions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "price_suggestions" ADD CONSTRAINT "price_suggestions_pitchId_fkey" FOREIGN KEY ("pitchId") REFERENCES "pitches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
