# Faz 18 — Yorum, puanlama ve analitik

## Amaç
Yalnızca gerçekten oynanmış maçlara dayanan güvenilir yorum ve puanlama mekanizması kurmak, işletmelere saha/gün/saat bazlı doluluk ve gelir analitiği sunmak, açıklanabilir tahminlere dayalı ve yönetici onayı olmadan uygulanmayan dinamik fiyat önerileri sağlamak.

## Veri modeli notu
- **`Review`**: `id`, `tenant_id` (FK, zorunlu), `pitch_id` (FK -> `Pitch`), `booking_id` (FK -> `Booking`), `user_id` (FK -> `User`), `rating` (tamsayı, `CHECK (rating BETWEEN 1 AND 5)`), `comment` (metin, uzunluk sınırlı), `moderation_status` (`PUBLISHED` | `FLAGGED` | `HIDDEN`), `owner_reply` (nullable), `owner_replied_at` (UTC, nullable), `owner_replied_by_id` (nullable), `created_at`, `updated_at` (UTC). Constraint: `UNIQUE (booking_id)` (rezervasyon başına en fazla bir yorum), `(tenant_id, pitch_id, moderation_status)` indeksi.
- **`ReviewReport`**: `id`, `tenant_id` (FK, zorunlu), `review_id` (FK -> `Review`), `reporter_user_id` (FK -> `User`), `reason`, `status` (`OPEN` | `RESOLVED` | `DISMISSED`), `resolved_by_id` (nullable), `resolved_at` (UTC, nullable), `created_at` (UTC). Constraint: `UNIQUE (review_id, reporter_user_id)` (aynı kullanıcıdan mükerrer şikayet engeli).
- **`DailyPitchMetric` (türetilmiş analitik özet tablosu)**: `id`, `tenant_id` (FK, zorunlu), `pitch_id` (FK -> `Pitch`), `business_date` (`Europe/Istanbul` futbol günü), `operational_hour` (12..23 ve 0..4), `total_slots`, `booked_slots`, `completed_slots`, `cancelled_slots`, `no_show_slots`, `gross_revenue_in_cents`, `net_revenue_in_cents` (kuruş tamsayı), `computed_at` (UTC). Constraint: `UNIQUE (tenant_id, pitch_id, business_date, operational_hour)`. Kaynak doğruluk her zaman PostgreSQL işlem tablolarıdır.
- **`PriceSuggestion`**: `id`, `tenant_id` (FK, zorunlu), `pitch_id` (FK -> `Pitch`, nullable), `day_of_week`, `start_hour`, `end_hour`, `current_price_in_cents`, `suggested_price_in_cents` (kuruş tamsayı, `CHECK (suggested_price_in_cents > 0)`), `rationale` (hareketli ortalama ve doluluk gerekçesi), `status` (`PENDING` | `APPROVED` | `REJECTED` | `EXPIRED`), `reviewed_by_id` (nullable), `reviewed_at` (UTC, nullable), `created_at` (UTC). Öneri onaylanmadan `PriceRule` tablosunu değiştirmez; onay/ret işlemleri append-only `AuditLog`'a yazılır.
- İlgili mimari karar: `docs/architecture/decisions/0007-analitik-ve-dinamik-fiyat-onerisi-yontemi.md`.

## Görevler
- [ ] `Review`, `ReviewReport`, `DailyPitchMetric` ve `PriceSuggestion` tablolarını `tenant_id`, puan aralığı (`1–5`), `UNIQUE (booking_id)` ve analitik sorgu indeksleriyle migration olarak ekle.
- [ ] Yorum ve puanlama API'sini oluştur: yalnızca rezervasyon sahibi olan ve rezervasyonu `COMPLETED` durumuna ulaşmış kullanıcının rezervasyon başına tek bir yorum göndermesine izin ver; XSS ve KVKK veri minimizasyonu kurallarını uygula.
- [ ] İşletme yanıtı ve şikayet/moderasyon akışını ekle; her istekte kimlik doğrulama, rol ve `tenant_id` kontrolü yap, moderasyon kararlarını gerekçesiyle `AuditLog`'a yaz.
- [ ] Saat/gün bazlı doluluk, boş kalan saatler, no-show oranı, iptal oranı ve en çok gelir getiren saatler (kuruş tamsayı) için işletme analitiği uçlarını ve panel grafik/tablolarını geliştir; gece yarısını aşan (00:00–05:00) seansları doğru `business_date` ve operasyonel saat dilimine grupla.
- [ ] Açıklanabilir basit tahmin (ör. son N haftalık aynı gün/saat hareketli ortalaması) ve dinamik fiyat önerisi motorunu yaz; önerileri yalnızca `PENDING` kaydı olarak sun, yetkili işletme yöneticisi onaylamadan `PriceRule` fiyatlarını değiştirme.
- [ ] Ağır analitik özetleme ve tahmin işlerini Faz 12 ile uyumlu olarak BullMQ worker kuyruğuna taşı, kısa ömürlü Redis cache ile hızlandır ve kaynak verinin her zaman PostgreSQL olmasını garanti et.
- [ ] Tamamlanmamış rezervasyona yorum engeli, rezervasyon başına tek yorum, cross-tenant analitik/yorum izolasyonu, gece yarısı gruplaması ve fiyat önerisi onay koruması için entegrasyon testleri yaz.

## Kabul kriterleri
- `COMPLETED` dışındaki rezervasyonlara API üzerinden de yorum yazılamıyor; aynı rezervasyona ikinci yorum oluşturulamıyor.
- Yorum yönetimi, moderasyon ve analitik ekranları yalnızca ilgili işletmenin (`tenant_id`) verisini gösteriyor; işletmeler arası veri sızıntısı olmuyor.
- Gece yarısını aşan (00:00–05:00) seanslar analitik raporlarda doğru futbol gününe (`business_date`) ve saat dilimine yazılıyor.
- Dinamik fiyat önerileri gerekçesiyle birlikte sunuluyor ancak işletme yöneticisinin açık onayı olmadan `PriceRule` fiyatlarını kesinlikle değiştirmiyor; onaylanan değişiklikler `AuditLog`'a kaydediliyor.

