# Faz 12 — Performans ve ölçeklenebilirlik

## Önce ölç
- [ ] Hedef eşzamanlı kullanıcı, rezervasyon/saniye ve işletme sayısını belirle.
- [ ] p95/p99 API gecikmesi, hata oranı ve uptime hedefi belirle.
- [ ] Gerçekçi veri hacmiyle yük testi senaryosu oluştur.

## Optimizasyon
- [ ] Sorgu planlarını incele; takvim/müsaitlik sorgularını indeksle.
- [ ] N+1 sorgularını ve gereksiz payload'ları kaldır.
- [ ] Redis cache'i yalnızca kısa ömürlü, doğruluğu bozmayacak verilerde kullan.
- [ ] Rezervasyon doğruluğunu cache'e emanet etme; nihai karar DB transaction/constraint ile verilsin.
- [ ] Bildirim, rapor ve ağır işleri worker kuyruğuna taşı.
- [ ] API pagination ve limitleri.
- [ ] CDN, görsel sıkıştırma ve lazy loading.
- [ ] DB connection pool ve worker concurrency ayarları.
- [ ] Yük, spike, stres ve soak testleri.
- [ ] Cache/queue/DB kesintisi senaryolarını test et.

**Kabul kriteri:** Belirlenen yük hedefinde ölçülebilir gecikme ve hata hedefleri sağlanıyor; aynı slot çakışması oluşmuyor.
