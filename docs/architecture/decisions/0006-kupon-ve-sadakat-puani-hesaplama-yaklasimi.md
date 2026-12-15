# ADR 0006: Kupon, Kampanya ve Sadakat Puanı Hesaplama Yaklaşımı

## Durum
**Statü:** Taslak (Önerilen)

Faz 17'de kupon, kampanya ve sadakat puanlarının rezervasyon fiyatına, kapora hesabına (Faz 6), iade tutarına ve puan bakiyesi tutarlılığına etkisinin deterministik, kuruş hassasiyetinde ve suiistimale kapalı biçimde tanımlanması gerekmektedir.

## Karar
1. **Tek Doğruluk Kaynağı — Sunucu Tarafı Hesaplama:**
   - İstemciden gönderilen indirim, net tutar veya puan değerleri asla kabul edilmez.
   - Fiyat kırılımı her rezervasyonda sunucuda kuruş cinsinden tamsayı olarak hesaplanır:
     1. Baz fiyat (`PriceRule` -> `original_total_price_in_cents`).
     2. İşletme içi en avantajlı otomatik kampanya veya kullanıcı kuponu uygulanır (varsayılan: rezervasyon başına tek kupon, kampanya+kupon birleştirme kapalı; istenirse işletme bazlı açıkça etkinleştirilebilir).
     3. Yüzde indirimlerde standart tam sayı yuvarlama (`Math.floor` veya tanımlı tek yuvarlama kuralı) ve varsa `max_discount_in_cents` tavanı uygulanır; indirim baz fiyatı aşamaz (`0 <= discount_amount_in_cents <= original_total_price_in_cents`).
     4. Net tutar: `total_price_in_cents = original_total_price_in_cents - discount_amount_in_cents`.
2. **Kapora ve İade Etkisi (Faz 6 Uyumu):**
   - Yüzde kapora (`PERCENTAGE`) indirimli `total_price_in_cents` üzerinden hesaplanır.
   - Sabit kapora (`FIXED`) net tutarı aşamaz: `deposit_price_in_cents = min(fixed_deposit_in_cents, total_price_in_cents)`.
   - Faz 6'daki "doğrulanmış ödeme olmadan `CONFIRMED` olmama" kuralını korumak için başlangıçta `%100` ücretsiz (sıfır kaporalı) kuponlara izin verilmez (`total_price_in_cents > 0` ve `deposit_price_in_cents > 0` zorunluluğu); ileride sıfır tutarlı kupon istenirse ayrı onaylı istisna akışı eklenir.
   - İptal/iade durumunda iade tutarı fiilen tahsil edilen kuruş tutarını geçemez; indirim tutarı nakit iade edilmez.
3. **Kupon Limit Koruması:**
   - Kupon kullanımı transaction içinde `Coupon` satırında `SELECT ... FOR UPDATE` kilidi + `used_count <= total_usage_limit` DB check constraint'i ile korunur. Rezervasyon `HOLD`/`DEPOSIT_PENDING` aşamasında `EXPIRED` olursa `CouponRedemption` kaydı `RELEASED` yapılarak kullanım hakkı geri salınır.
4. **Sadakat Puanı — Append-Only Ledger:**
   - Puan bakiyesi ayrı güncellenen bir sayaçta değil, yalnızca ekleme yapılabilen (`UPDATE`/`DELETE` trigger ile yasaklı) `LoyaltyLedger` tablosunda tutulur.
   - Kazanım (`EARN`, `+`) yalnızca rezervasyon `COMPLETED` olduğunda ve fiilen ödenen net tutar üzerinden idempotent biçimde yazılır.
   - İptal veya iade durumunda eski satır silinmez; orijinal satıra referans veren `REVERSAL` (`-`) satırı eklenir. Bakiye her zaman `SUM(points_delta)` ile hesaplanır.

## Sonuçlar
- **Artıları:** Fiyat/indirim manipülasyonu ve yarış koşuluyla kupon limiti aşımı engellenir; puan bakiyesi denetlenebilir ve hatasız kalır; Faz 6 ödeme/iade uzlaştırması bozulmaz.
- **Eksileri:** Yüksek hacimli puan sorgularında `SUM(points_delta)` için uygun indeks (`(tenant_id, user_id)`) ve gerekirse kısa ömürlü cache gerekir.

