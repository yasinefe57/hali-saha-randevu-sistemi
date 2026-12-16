# Faz 12 — Performans ve ölçeklenebilirlik

## Önce ölç
- [x] Hedef eşzamanlı kullanıcı, rezervasyon/saniye ve işletme sayısını belirle.
- [x] p95/p99 API gecikmesi, hata oranı ve uptime hedefi belirle.
- [x] Gerçekçi veri hacmiyle yük testi senaryosu oluştur.

## Optimizasyon
- [x] Sorgu planlarını incele; takvim/müsaitlik sorgularını indeksle.
- [x] N+1 sorgularını ve gereksiz payload'ları kaldır.
- [x] Redis cache'i yalnızca kısa ömürlü, doğruluğu bozmayacak verilerde kullan.
- [x] Rezervasyon doğruluğunu cache'e emanet etme; nihai karar DB transaction/constraint ile verilsin.
- [x] Bildirim, rapor ve ağır işleri worker kuyruğuna taşı.
- [x] API pagination ve limitleri.
- [x] CDN, görsel sıkıştırma ve lazy loading.
- [x] DB connection pool ve worker concurrency ayarları.
- [x] Yük, spike, stres ve soak testleri.
- [x] Cache/queue/DB kesintisi senaryolarını test et.

**Kabul kriteri:** Belirlenen yük hedefinde ölçülebilir gecikme ve hata hedefleri sağlanıyor; aynı slot çakışması oluşmuyor.
