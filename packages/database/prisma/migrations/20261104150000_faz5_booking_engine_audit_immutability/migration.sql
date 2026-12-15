-- ==============================================================================
-- Faz 5: Rezervasyon Motoru, Süreli Hold İndeksleri ve Denetim Değiştirilemezliği
-- ==============================================================================

-- 1. Süresi dolan geçici kilitlerin (HOLD) ve kapora sürelerinin (DEPOSIT_PENDING) hızlı taranması için indeksler
CREATE INDEX "bookings_status_holdExpiresAt_idx" ON "bookings"("status", "holdExpiresAt");
CREATE INDEX "bookings_status_depositExpiresAt_idx" ON "bookings"("status", "depositExpiresAt");

-- 2. Rezervasyon veri bütünlüğü kısıtları (zaman aralığı ve kuruş tamsayı kontrolü)
ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_valid_range_check" CHECK ("startTime" < "endTime"),
  ADD CONSTRAINT "bookings_price_check" CHECK (
    "totalPriceInCents" >= 0
    AND "depositPriceInCents" >= 0
    AND "depositPriceInCents" <= "totalPriceInCents"
  );

-- 3. Değiştirilemez Rezervasyon Denetim Geçmişi (Immutable BookingEvent Trigger)
-- Hiçbir durum değişikliği kaydı sonradan güncellenemez (UPDATE) veya ana rezervasyon dururken silinemez (DELETE).
CREATE OR REPLACE FUNCTION prevent_booking_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'booking_events denetim kayıtları değiştirilemez (immutable).';
  END IF;

  IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM "bookings" WHERE "id" = OLD."bookingId") THEN
    RAISE EXCEPTION 'booking_events denetim kayıtları doğrudan silinemez (immutable).';
  END IF;

  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_prevent_booking_event_mutation
BEFORE UPDATE OR DELETE ON "booking_events"
FOR EACH ROW EXECUTE FUNCTION prevent_booking_event_mutation();

