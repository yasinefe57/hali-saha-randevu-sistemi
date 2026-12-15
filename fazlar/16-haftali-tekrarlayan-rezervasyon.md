# Faz 16 — Haftalık tekrarlayan rezervasyon

## Amaç
Her hafta aynı saha, gün ve saatte düzenli maç yapan müşterilerin veya takımların en fazla N haftalık tekrarlayan rezervasyon serisi oluşturabilmesini, her tekrarın bağımsız bir rezervasyon olarak mevcut çakışma ve iptal kurallarından eksiksiz geçmesini sağlamak.

## Veri modeli notu
- **`BookingSeries`**: `id`, `tenant_id` (FK, zorunlu), `pitch_id` (FK -> `Pitch`), `user_id` (FK -> `User`), `team_id` (FK -> `Team`, nullable), `day_of_week` (0–6, `Europe/Istanbul` futbol günü), `local_start_time` (HH:mm, 12:00–04:00 aralığında), `duration_minutes` (tamsayı), `start_business_date`, `end_business_date`, `max_occurrences` (tamsayı, `CHECK (max_occurrences >= 1)` ve işletme/platform üst sınırı), `deposit_policy` (`UPFRONT_BATCH` | `PER_OCCURRENCE`), `status` (`ACTIVE` | `PARTIALLY_CANCELLED` | `CANCELLED` | `COMPLETED`), `idempotency_key`, `created_at`, `updated_at` (UTC). Constraint: `UNIQUE (tenant_id, idempotency_key)` (aynı isteğin tekrarında çift seri oluşmasını engeller).
- **`Booking` bağlantısı**: Mevcut `Booking` tablosuna opsiyonel `series_id` (FK -> `BookingSeries`, nullable) ve `occurrence_index` (nullable tamsayı, 1..N) eklenir. Constraint: `UNIQUE (series_id, occurrence_index)` (aynı serinin aynı haftası için çift rezervasyon oluşmasını DB seviyesinde engeller).
- **Zaman, çakışma ve para kuralları**: Her tekrar ayrı bir `Booking` satırı olarak üretilir; ayrı UTC `start_time` ve `end_time` timestamp'leri ile `Europe/Istanbul` tabanlı `business_date` değerini taşır. Her satır mevcut PostgreSQL range + exclusion constraint'inden (`no_overlapping_active_bookings`) ve 12:00–05:00 çalışma aralığı doğrulamasından geçer. Tüm tutarlar kuruş cinsinden tamsayıdır; her durum değişikliği append-only `BookingEvent` tablosuna yazılır.
- İlgili mimari karar: `docs/architecture/decisions/0005-tekrarlayan-rezervasyon-kapora-politikasi.md`.

## Görevler
- [ ] `BookingSeries` tablosunu ve `Booking.series_id` / `occurrence_index` kolonlarını `tenant_id`, `UNIQUE (tenant_id, idempotency_key)`, `UNIQUE (series_id, occurrence_index)` ve üst sınır check constraint'leriyle migration olarak ekle.
- [ ] Haftalık tekrar kuralı doğrulamasını (saha, gün, saat, başlangıç/bitiş tarihi, en fazla N hafta, 12:00–05:00 aralığı) sunucu tarafında uygula; her istekte kimlik doğrulama, yetkilendirme ve `tenant_id` kontrolü yap.
- [ ] `Europe/Istanbul` saat dilimi ve gece yarısını aşan (00:00–05:00) seans sınırları için her haftanın ayrı UTC `start_time`, `end_time` ve `business_date` değerlerini hesaplayan deterministik tarih/slot üreticisini yaz.
- [ ] Seri üretimini her tekrar için mevcut `Booking` atomik oluşturma ve DB çakışma constraint'inden geçirerek çalıştır; çakışan veya kapalı (`Blackout`) haftalar tüm seriyi bozmasın, atlanarak nedenleriyle birlikte raporlansın.
- [ ] Seri oluşturma ve arka plan üretim işini tam idempotent hâle getir; ağ tekrarı veya worker yeniden başlatmasında ikinci kez çalıştırılsa bile çift kayıt oluşmasın.
- [ ] Tek bir tekrarı iptal etme ve serinin kalan tüm tekrarlarını iptal etme akışlarını ekle; her bir tekrar için Faz 5 iptal kuralını (maç günü iptal yok) backend'de ayrı ayrı doğrula, her değişikliği append-only `BookingEvent` ve `AuditLog`'a kaydet.
- [ ] `ADR 0005` kapsamındaki kapora politikasını Faz 6 ödeme ve doğrulanmış webhook akışıyla entegre et; kapora doğrulanmadan hiçbir tekrar `CONFIRMED` olmasın.
- [ ] İdempotent çift üretim, kısmi çakışma raporlama, tekil/seri iptal, gece yarısını aşan seri sıralaması ve tenant izolasyonu için entegrasyon testleri yaz.

## Kabul kriterleri
- Aynı seri üretim isteği veya job'ı iki kez çalıştırılsa bile çift `BookingSeries` veya çift `Booking` kaydı oluşmuyor.
- Seri içinde çakışan veya kapalı güne denk gelen tekrarlar atlanıp gerekçesiyle raporlanıyor; serideki diğer uygun tekrarlar etkilenmeden oluşturuluyor.
- Tek bir tekrar iptal edildiğinde serinin diğer tekrarları bozulmuyor; maç günü iptal yasağı (Faz 5) her tekrar için API tarafında ayrı ayrı uygulanıyor.
- Gece yarısını aşan (00:00–05:00) haftalık tekrarlayan seanslar doğru `business_date`, UTC başlangıç/bitiş timestamp'i ve kronolojik sırayla oluşturulup listeleniyor.

