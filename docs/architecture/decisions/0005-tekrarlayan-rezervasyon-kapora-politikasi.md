# ADR 0005: Tekrarlayan Rezervasyon Kapora Politikası

## Durum
**Statü:** Taslak (Önerilen)

Faz 16 ile haftalık tekrarlayan rezervasyon (`BookingSeries`) eklendiğinde, seri içindeki N haftalık rezervasyonların kaporasının seri başında toplu mu yoksa her tekrar için ayrı ayrı mı tahsil edileceğinin ve mevcut Faz 0 / Faz 6 (15 dakikalık `DEPOSIT_PENDING` süresi, doğrulanmış webhook olmadan kesinleşmeme) kurallarıyla nasıl uyumlu çalışacağının netleştirilmesi gerekmektedir.

## Karar
1. **Varsayılan Politika — Seri Başında Toplu Kapora (`UPFRONT_BATCH`):**
   - Seri oluşturulurken çakışmayan ve müsait tüm tekrarlar (en fazla N hafta) tek `BookingSeries` altında bağımsız `Booking` satırları olarak `DEPOSIT_PENDING` durumunda açılır.
   - Tüm uygun tekrarların kapora toplamı (`SUM(deposit_price_in_cents)`, kuruş tamsayı) tek bir Faz 6 hosted checkout oturumunda tahsil edilir.
   - Doğrulanmış ödeme webhook'u geldiğinde serideki tüm ilgili `Booking` satırları aynı veritabanı transaction'ı içinde `CONFIRMED` yapılır ve her biri için `BookingEvent` kaydı yazılır.
   - Süre içinde ödeme gelmezse serideki tüm `DEPOSIT_PENDING` satırları atomik olarak `EXPIRED` olur ve slotlar serbest bırakılır.
2. **İkinci Seçenek — Tekrar Bazlı Kapora (`PER_OCCURRENCE`, İşletme Ayarına Bağlı):**
   - İşletme her hafta ayrı ödeme almak isterse, ileriki haftaların slotları ödeme yapılmadan `CONFIRMED` yapılamaz ve 15 dakikalık `DEPOSIT_PENDING` kuralı gereği haftalarca kilitli tutulamaz.
   - Bu nedenle `PER_OCCURRENCE` seçildiğinde yalnızca ilk hafta hemen `DEPOSIT_PENDING` olarak ödenir; sonraki haftalar için seri kuralı tanımlı kalır ancak rezervasyon/ödeme penceresi ilgili maçtan önceden belirlenen süre önce (ör. 48–72 saat önce) idempotent BullMQ göreviyle açılır ve Faz 8 üzerinden ödeme bağlantısı gönderilir.
3. **İptal ve Kısmi İade:**
   - Toplu kaporada tek bir tekrar maç gününden önce (Faz 5 kuralı) iptal edilirse, yalnızca o tekrarın `deposit_price_in_cents` tutarı Faz 6 iade politikasına göre işlenir; diğer haftalar etkilenmez.

## Sonuçlar
- **Artıları:** `UPFRONT_BATCH` mevcut Faz 5/6 durum makinesi ve 15 dakikalık süre aşımıyla %100 uyumludur; ödenmemiş slotların haftalarca bloklu kalmasını (hayalet blokaj) engeller.
- **Eksileri:** `UPFRONT_BATCH` kullanıcıdan seri başında daha yüksek toplu kapora gerektirir; `PER_OCCURRENCE` ise zamanlanmış ödeme penceresi ve bildirim takibi (Faz 8) bağımlılığı ekler.

