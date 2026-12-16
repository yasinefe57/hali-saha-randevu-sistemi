-- CreateEnum
CREATE TYPE "BookingSeriesDepositPolicy" AS ENUM ('UPFRONT_BATCH', 'PER_OCCURRENCE');

-- CreateEnum
CREATE TYPE "BookingSeriesStatus" AS ENUM ('ACTIVE', 'PARTIALLY_CANCELLED', 'CANCELLED', 'COMPLETED');

-- CreateTable
CREATE TABLE "booking_series" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "pitchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "teamId" TEXT,
    "dayOfWeek" INTEGER NOT NULL,
    "localStartTime" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "startBusinessDate" TEXT NOT NULL,
    "endBusinessDate" TEXT NOT NULL,
    "maxOccurrences" INTEGER NOT NULL,
    "depositPolicy" "BookingSeriesDepositPolicy" NOT NULL DEFAULT 'UPFRONT_BATCH',
    "status" "BookingSeriesStatus" NOT NULL DEFAULT 'ACTIVE',
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_series_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN "seriesId" TEXT,
ADD COLUMN "occurrenceIndex" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "booking_series_tenantId_idempotencyKey_key" ON "booking_series"("tenantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "booking_series_tenantId_status_idx" ON "booking_series"("tenantId", "status");

-- CreateIndex
CREATE INDEX "booking_series_tenantId_pitchId_idx" ON "booking_series"("tenantId", "pitchId");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_seriesId_occurrenceIndex_key" ON "bookings"("seriesId", "occurrenceIndex");

-- CreateIndex
CREATE INDEX "bookings_seriesId_idx" ON "bookings"("seriesId");

-- AddForeignKey
ALTER TABLE "booking_series" ADD CONSTRAINT "booking_series_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_series" ADD CONSTRAINT "booking_series_pitchId_fkey" FOREIGN KEY ("pitchId") REFERENCES "pitches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_series" ADD CONSTRAINT "booking_series_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_series" ADD CONSTRAINT "booking_series_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "booking_series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CheckConstraints
ALTER TABLE "booking_series" ADD CONSTRAINT "booking_series_max_occurrences_check" CHECK ("maxOccurrences" >= 1 AND "maxOccurrences" <= 52);
ALTER TABLE "booking_series" ADD CONSTRAINT "booking_series_day_of_week_check" CHECK ("dayOfWeek" >= 0 AND "dayOfWeek" <= 6);
ALTER TABLE "booking_series" ADD CONSTRAINT "booking_series_duration_minutes_check" CHECK ("durationMinutes" >= 30);
