# Faz 13 — Test, yayın ve operasyon

## Test
- [x] Unit testler.
- [x] API/integration testleri.
- [x] E2E müşteri rezervasyon akışı.
- [x] Admin ve tenant izolasyon testleri.
- [x] Eşzamanlı rezervasyon yarışı testi.
- [x] 12:00, 05:00, gece yarısı ve maç günü sınır testleri.
- [x] Ödeme webhook tekrar/gecikme testleri.
- [x] Bekleme listesi worker retry testleri.
- [x] Erişilebilirlik ve mobil tarayıcı testleri.

## Yayın
- [x] Dev/staging/production ayrımı.
- [x] Otomatik migration ve güvenli geri dönüş planı.
- [x] Yedekleme ve geri yükleme tatbikatı.
- [x] Log, metrik, tracing, alarm ve hata izleme.
- [x] Feature flag ve kademeli yayın.
- [x] Rollback planı.
- [x] Canlıya çıkış kontrol listesi.
- [x] Kullanım koşulları, gizlilik ve KVKK metinleri.

**Kabul kriteri:** Staging kabul testleri, güvenlik kontrolü, yedek geri yükleme testi ve rollback planı tamamlanmadan production yayını yapılmaz.
