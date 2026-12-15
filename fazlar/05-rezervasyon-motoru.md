# Faz 5 — Rezervasyon ve müsaitlik motoru

## Akış
1. Müşteri işletme/şube/saha/tarih seçer.
2. Sunucu uygun başlangıçları ve toplam fiyatı döndürür.
3. Kullanıcı slotu seçince kısa süreli hold oluşturulur.
4. Hold sırasında ödeme adımı tamamlanır; rezervasyon kapora bekleyen `revize/deposit_pending` durumuna geçer.
5. Kapora doğrulanınca kesinleşir.

## Görevler
- [x] Müsaitlik API'si ve takvim arayüzü.
- [x] Slot hold ve otomatik sona erme.
- [x] Atomik rezervasyon oluşturma ve DB çakışma engeli.
- [x] İptal kuralı: maç başlangıcından önceki takvim günü sonuna kadar (ürün kararıyla netleştir); maç günü iptal yok.
- [x] Backend, iptal zamanını her istekte doğrulasın.
- [x] Kullanıcı rezervasyon listesi, detay ve geçmişi.
- [x] Admin takviminden manuel rezervasyon ve bloklama.
- [x] Her durum değişikliğine neden, aktör ve zaman kaydı.

## Yarış koşulu
Aynı slot için aynı anda gelen isteklerde yalnızca bir işlem başarılı olmalı. Önce müsaitlik sorgulayıp sonra kontrolsüz insert yapmak yeterli değildir. Transaction, uygun kilitleme ve DB constraint kullan.

## Kabul kriterleri
- Aynı saha ve zaman için iki aktif rezervasyon oluşmuyor.
- İptal sınırından sonra API iptali reddediyor.
- Hold süresi dolduğunda slot yeniden müsait oluyor.
