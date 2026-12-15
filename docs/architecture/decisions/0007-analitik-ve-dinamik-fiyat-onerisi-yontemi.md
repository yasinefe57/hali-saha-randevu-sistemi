# ADR 0007: İşletme Analitiği ve Dinamik Fiyat Önerisi Yöntemi

## Durum
**Statü:** Taslak (Önerilen)

Faz 18'de işletmelere saat/gün bazlı doluluk, iptal/no-show ve gelir analitiği ile dinamik fiyat önerisi sunulması hedeflenmektedir. Bu özelliklerin Faz 12 performans hedeflerini (işlemsel veritabanını ağır rapor sorgularıyla kilitlememe) bozmaması, gece yarısını aşan seansları doğru sınıflandırması ve fiyatları işletme onayı olmadan değiştirmemesi gerekmektedir.

## Karar
1. **Kaynak Doğruluk ve Asenkron Özetleme (Faz 12 Uyumu):**
   - Tüm analitik ve tahminlerin tek doğruluk kaynağı PostgreSQL işlem tablolarıdır (`Booking`, `Deposit`, `PriceRule`, `Blackout`).
   - Ağır toplulaştırma sorguları istek anında canlı tablolar üzerinde çalıştırılmaz; BullMQ worker görevleri periyodik ve olay tabanlı olarak `DailyPitchMetric` özet tablosunu günceller, panel okumaları kısa ömürlü Redis önbelleği ile hızlandırılır.
2. **Gece Yarısı ve Saat Dilimi Kuralı:**
   - Tüm metrikler `Booking.business_date` (`Europe/Istanbul` futbol günü) ve operasyonel saat kovasına (`12..23` ve `00..04`) göre gruplanır. Örneğin 11 Kasım 01:00–02:00 seansı 10 Kasım futbol gecesinin `01:00` kovasına yazılır.
   - Tüm gelir metrikleri kuruş cinsinden tamsayı (`gross_revenue_in_cents`, `net_revenue_in_cents`) olarak saklanır ve toplanır.
3. **Açıklanabilir Basit Tahmin ve Fiyat Önerisi:**
   - Kara kutu (black-box) makine öğrenmesi modeli yerine ilk aşamada açıklanabilir istatistiksel yöntem kullanılır: ilgili saha, gün ve operasyonel saat için son `N` haftanın (varsayılan 4–8 hafta) ağırlıklı/basit hareketli doluluk ortalaması.
   - Eşik kuralı örneği: Son N haftada doluluk `%85+` ise kontrollü artış önerisi (ör. `+%5`–`+%10`), doluluk `%35` altındaysa kontrollü indirim önerisi (ör. `-%5`–`-%10`); işletmenin tanımladığı taban/tavan fiyat sınırları aşılmaz.
   - Her öneri `PriceSuggestion` tablosuna `PENDING` durumunda ve anlaşılır Türkçe gerekçeyle (ör. "Son 6 haftada Cuma 21:00 doluluğu %92") yazılır.
4. **İnsan Onayı Zorunluluğu:**
   - Hiçbir fiyat önerisi otomatik olarak `PriceRule` tablosuna uygulanmaz. Yalnızca ilgili `tenant_id` yöneticisi öneriyi açıkça onayladığında `PriceRule` güncellenir ve işlem `AuditLog`'a kaydedilir.

## Sonuçlar
- **Artıları:** İşletme yöneticisi fiyat önerisinin nedenini şeffaf biçimde görür ve kontrolü elinde tutar; ağır raporlar rezervasyon trafiğini yavaşlatmaz; gece seansları raporlarda gün kayması yaşamaz.
- **Eksileri:** Mevsimsellik veya özel etkinlik (derbi, tatil) etkileri basit hareketli ortalamada sınırlı yakalanır; ileride veri hacmi arttığında ayrı bir ADR ile gelişmiş tahmin modeline geçilebilir.

