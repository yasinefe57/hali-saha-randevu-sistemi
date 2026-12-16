# Performans ve Ölçeklenebilirlik Hedefleri (Faz 12)

## 1. Trafik ve İşletme Ölçek Hedefleri
- **Aktif İşletme (Venue):** 500+ tesis
- **Toplam Saha (Pitch):** 1.500+ saha
- **Eşzamanlı Kullanıcı (CCU):** 1.000 eşzamanlı kullanıcı (akşam 18:00–22:00 pik saat)
- **Rezervasyon Hızı:** 50 rezervasyon/saniye (pik anlarda 150 req/sn spike)
- **Müsaitlik / Takvim Sorgusu:** 500 istek/saniye

## 2. SLA / SLO Hedefleri
- **API Gecikmesi (Okuma - Takvim/Arama):** p95 <= 150 ms, p99 <= 350 ms
- **API Gecikmesi (Yazma - Rezervasyon/Ödeme):** p95 <= 250 ms, p99 <= 500 ms
- **Hata Oranı (5xx):** < %0.1
- **Uptime Hedefi:** >= %99.9 (aylık maksimum ~43 dk kesinti)
- **Slot Çakışma Oranı (Double-Booking):** %0 (kesinlikle 0; DB transaction + constraint garantisi)

## 3. Yük Testi Senaryoları (`scripts/load-test.ts` & Vitest Suite)
1. **Load (Normal Yük):** 1.000 CCU, 50 rezervasyon/sn, 5 dakika sürekli trafik.
2. **Spike (Ani Yük):** 100 CCU'dan 1.500 CCU'ya 10 saniyede çıkış (derbi/hafta sonu açılışı).
3. **Stress (Stres):** Hata oranı %1'i veya p99 1000ms'i aşana kadar kademeli artış (kapasite sınırı tespiti).
4. **Soak (Dayanıklılık):** 500 CCU ile uzun süreli bellek sızıntısı (memory leak) ve connection pool tükenmesi kontrolü.
5. **Chaos / Kesinti Senaryoları:**
   - **Cache Kesintisi:** Redis erişilemez olduğunda sistem graceful degradation ile DB'ye düşer, 5xx vermez.
   - **Queue Kesintisi:** Worker kuyruğu geciktiğinde/düştüğünde rezervasyon akışı bloklanmaz, işler fallback/retry ile korunur.
   - **DB Kesintisi / Pool Doygunluğu:** Connection pool timeout ve circuit-breaker temiz 503 döner, veri tutarlılığı bozulmaz.
