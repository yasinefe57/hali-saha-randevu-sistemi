# ADR 0004: Takım İçi Kapora Bölüşümü Yaklaşımı

## Durum
**Statü:** Taslak (Önerilen)

Faz 15 kapsamında bir takım adına oluşturulan rezervasyonlarda kaporanın tek kişi (kaptan) yerine oyuncular arasında bölüşülerek ödenebilmesi opsiyonel özellik olarak planlanmaktadır. Bu akışın Faz 0 ve Faz 6'daki "doğrulanmış ödeme olmadan `CONFIRMED` olmama" ve "süre dolunca slotun serbest kalması" kurallarını bozmaması gerekmektedir.

## Karar
1. **Varsayılan Davranış:** Kapora bölüşümü opsiyoneldir; seçilmediğinde mevcut tek ödemeli kapora akışı (Faz 6) değişmeden çalışır.
2. **Kuruş Düzeyinde Pay Dağıtımı:** Bölüşüm seçildiğinde kaptan katılımcı listesini belirler; sunucu `Booking.deposit_price_in_cents` tutarını kuruş tamsayı olarak oyunculara dağıtır. Bölünmeden kalan artık kuruşlar (ör. `1–N` kuruş) deterministik olarak kaptanın payına eklenir; tüm `DepositSplit.share_amount_in_cents` toplamı kesinlikle `deposit_price_in_cents` değerine eşit olur.
3. **Kesinleşme Kuralı:** Her oyuncu kendi payını Faz 6 hosted checkout üzerinden öder; kart verisi tutulmaz. Tüm payların toplamı doğrulanmış ödeme sağlayıcısı webhook'larıyla `%100` tamamlandığı anda rezervasyon atomik transaction ile `CONFIRMED` durumuna geçer.
4. **Süre Aşımı ve Kısmi İade:** Belirlenen ödeme süresi (`deposit_expires_at`, UTC) dolduğunda toplam kapora tamamlanmamışsa rezervasyon Faz 6 kurallarıyla `EXPIRED` olur ve slot serbest bırakılır (varsa Faz 7 bekleme listesine geçer). Süre dolmadan önce ödeme yapmış oyuncuların `PAID` payları idempotent iade kuyruğuna alınarak otomatik iade edilir.
5. **Kaptan Devralma Seçeneği:** Süre dolmadan önce kaptan, ödenmemiş kalan payların toplamını tek seferde ödeyerek rezervasyonu tamamlayabilir.

## Sonuçlar
- **Artıları:** Faz 6 ödeme güvenliği ve webhook doğrulama kuralı korunur; kısmi ödeme durumunda çifte standart veya kayıp para riski oluşmaz; kuruş yuvarlama farkı yaşanmaz.
- **Eksileri:** Kısmi tahsilat sonrası otomatik çoklu iade akışı ödeme sağlayıcısı işlem/iade komisyonu ve uzlaştırma karmaşıklığı getirir; birden fazla oyuncunun ödeme yapması için işletme bazlı varsayılan 15 dakikalık `DEPOSIT_PENDING` süresinin bölüşümlü ödemelerde yeterli olup olmadığı (ürün kararı olarak) değerlendirilmelidir.

