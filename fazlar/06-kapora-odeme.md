# Faz 6 — Kapora ve ödeme

## Görevler
- [x] İşletme bazında kapora oranı/sabit tutarı ve son ödeme süresi.
- [x] Ödeme sağlayıcısı adapter katmanı; sağlayıcıya bağımlı iş mantığı yazma.
- [x] Hosted checkout/tokenizasyon; kart verisini uygulama veritabanına alma.
- [x] Ödeme başlatma ve sağlayıcıya yönlendirme.
- [x] Webhook imzası, zaman damgası ve kaynak doğrulaması.
- [x] Webhook idempotency: aynı olay tekrar gelse de ikinci kez işlem yapma.
- [x] Başarılı ödeme sonrası transaction-safe rezervasyon kesinleştirme.
- [x] Başarısız/yarım kalan ödeme ve timeout senaryoları.
- [x] Süre dolunca rezervasyonu iptal et ve slotu serbest bırak.
- [x] Ödeme sağlayıcısıyla günlük uzlaştırma/reconciliation.
- [x] İade ve makbuz akışları.

## Kritik kural
Tarayıcıdaki “ödeme başarılı” dönüş sayfasına güvenme. Kesinleşme, sağlayıcıdan doğrulanmış webhook veya sunucudan doğrulanan ödeme sorgusuyla yapılmalı.

## Kabul kriterleri
- Kapora alınmadan rezervasyon `confirmed` olamıyor.
- Aynı webhook birden fazla kez gelse de bakiye/rezervasyon tek kez güncelleniyor.
- Ödeme başarısızsa slot tanımlı süre sonunda serbest kalıyor.
