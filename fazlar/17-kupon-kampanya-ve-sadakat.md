# Faz 17 — Kupon, kampanya ve sadakat

## Amaç
İşletmelerin kendi sahalarına özel kupon ve kampanyalarla indirim tanımlayabilmesini, müşterilerin tamamlanan maçlardan şeffaf ve tutarlı biçimde sadakat puanı kazanıp kullanabilmesini ve tüm indirim, kapora, iade ve puan hesaplarının sunucu tarafında kuruş hassasiyetiyle güvenli yürütülmesini sağlamak.

## Veri modeli notu
- **`Campaign`**: `id`, `tenant_id` (FK, zorunlu), `name`, `description`, `discount_type` (`PERCENTAGE` | `FIXED_CENTS`), `discount_value` (yüzde tamsayı veya kuruş tamsayı, `CHECK (discount_value > 0)`), `starts_at`, `ends_at` (UTC, `CHECK (starts_at < ends_at)`), `applicable_pitch_ids` (veya ilişki tablosu), `applicable_days_of_week`, `start_hour`, `end_hour`, `is_active`, `created_at`, `updated_at` (UTC).
- **`Coupon`**: `id`, `tenant_id` (FK, zorunlu), `campaign_id` (FK -> `Campaign`, nullable), `code` (normalize büyük harf), `discount_type` (`PERCENTAGE` | `FIXED_CENTS`), `discount_value` (tamsayı, `CHECK (discount_value > 0)`), `min_booking_amount_in_cents` (kuruş tamsayı, `>= 0`), `max_discount_in_cents` (nullable kuruş tamsayı), `total_usage_limit` (nullable tamsayı), `per_user_limit` (tamsayı, `CHECK (per_user_limit >= 1)`), `used_count` (tamsayı, default 0), `starts_at`, `ends_at` (UTC), `is_active`, `created_at`, `updated_at` (UTC). Constraint: `UNIQUE (tenant_id, code)`, `CHECK (used_count >= 0)`, `CHECK (total_usage_limit IS NULL OR used_count <= total_usage_limit)`.
- **`CouponRedemption`**: `id`, `tenant_id` (FK, zorunlu), `coupon_id` (FK -> `Coupon`), `booking_id` (FK -> `Booking`), `user_id` (FK -> `User`), `discount_amount_in_cents` (kuruş tamsayı, `CHECK (discount_amount_in_cents >= 0)`), `status` (`RESERVED` | `APPLIED` | `RELEASED`), `created_at`, `updated_at` (UTC). Constraint: `UNIQUE (booking_id)` (rezervasyon başına tek kupon), eşzamanlı limit aşımını önlemek için `Coupon` satırında `SELECT ... FOR UPDATE` + check constraint.
- **`LoyaltyLedger` (append-only)**: `id`, `tenant_id` (FK, zorunlu), `user_id` (FK -> `User`), `booking_id` (FK -> `Booking`, nullable), `entry_type` (`EARN` | `REDEEM` | `REVERSAL` | `EXPIRE` | `ADMIN_ADJUST`), `points_delta` (işaretli tamsayı, `CHECK (points_delta <> 0)`), `reference_ledger_id` (nullable FK -> `LoyaltyLedger`), `reason`, `created_at` (UTC). Constraint: PostgreSQL `BEFORE UPDATE OR DELETE` trigger ile değiştirilemez (append-only) zorunluluğu; mükerrer kazanım/geri almayı engellemek için partial unique index (`(tenant_id, booking_id, entry_type)`).
- **`Booking` fiyat alanları**: `original_total_price_in_cents`, `discount_amount_in_cents`, `total_price_in_cents`, `deposit_price_in_cents` tamamı kuruş cinsinden tamsayıdır; fiyat her zaman sunucuda yeniden hesaplanır.
- İlgili mimari karar: `docs/architecture/decisions/0006-kupon-ve-sadakat-puani-hesaplama-yaklasimi.md`.

## Görevler
- [ ] `Campaign`, `Coupon`, `CouponRedemption` ve append-only `LoyaltyLedger` tablolarını `tenant_id`, unique/check constraint'ler, indeksler ve `LoyaltyLedger` mutasyon engelleyici trigger ile migration olarak ekle.
- [ ] İşletme yöneticileri için kupon/kampanya oluşturma, düzenleme, pasife alma ve kullanım raporu API/ekranlarını ekle; her istekte kimlik doğrulama, yetki ve `tenant_id` kontrolü uygula.
- [ ] Kupon ve kampanya doğrulama ile fiyat hesaplama motorunu sunucu tarafında kur: geçerlilik tarihi (UTC), işletme saati (`Europe/Istanbul`), gün/saat/saha kısıtı, minimum tutar ve indirim tavanını doğrula; istemciden gelen indirim tutarını yok sayıp tüm tutarları kuruş cinsinden yeniden hesapla.
- [ ] Kupon toplam ve kullanıcı başı limitlerini eşzamanlı isteklerde transaction + satır kilidi (`FOR UPDATE`) ve DB check constraint ile koru; süresi dolan (`EXPIRED`) veya iptal edilen rezervasyonlarda `CouponRedemption` durumunu `RELEASED` yapıp kullanım hakkını doğru yönet.
- [ ] İndirimin Faz 6 kapora ve iade akışına etkisini uygula: kapora indirimli net tutar üzerinden hesaplanır, sabit kapora net tutarı aşamaz ve iade tutarı fiilen tahsil edilen kuruş tutarını geçemez.
- [ ] Sadakat puanı akışını ekle: rezervasyon `COMPLETED` durumuna geçtiğinde idempotent biçimde `LoyaltyLedger` üzerine `EARN` (`+`) kaydı yaz; iptal veya iade durumunda mevcut kaydı değiştirmeden `REVERSAL` (`-`) ters kaydı ile puanı geri al.
- [ ] Müşteri ekranında işletme bazlı puan bakiyesi (`SUM(points_delta)`) ve hareket geçmişini, admin panelinde kupon performans ve puan raporlarını sun; kritik admin düzeltmelerini `AuditLog`'a yaz.
- [ ] Eşzamanlı kupon limiti yarışı, süresi dolmuş/kapsam dışı kupon API reddi, iade sonrası puan geri alma, ledger bakiye tutarlılığı ve tenant izolasyonu için entegrasyon testleri yaz.

## Kabul kriterleri
- Kuponun toplam ve kullanıcı başı kullanım limiti eşzamanlı isteklerde kesinlikle aşılmıyor.
- Geçersiz, süresi dolmuş, başka işletmeye/sahaya ait veya saat/gün kısıtına uymayan kupon API seviyesinde de reddediliyor; istemciden gönderilen sahte indirim kabul edilmiyor.
- İptal veya iade edilen rezervasyonun puanı `LoyaltyLedger`'a yeni bir ters kayıt eklenerek geri alınıyor; geçmiş ledger satırları güncellenemiyor veya silinemiyor.
- Kullanıcının gösterilen puan bakiyesi her zaman `LoyaltyLedger` toplamıyla (`SUM(points_delta)`) birebir tutarlı kalıyor.

