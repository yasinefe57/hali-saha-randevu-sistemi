# Faz 6 — Kapora ve ödeme

## Görevler
- [ ] İşletme bazında kapora oranı/sabit tutarı ve son ödeme süresi.
- [ ] Ödeme sağlayıcısı adapter katmanı; sağlayıcıya bağımlı iş mantığı yazma.
- [ ] Hosted checkout/tokenizasyon; kart verisini uygulama veritabanına alma.
- [ ] Ödeme başlatma ve sağlayıcıya yönlendirme.
- [ ] Webhook imzası, zaman damgası ve kaynak doğrulaması.
- [ ] Webhook idempotency: aynı olay tekrar gelse de ikinci kez işlem yapma.
- [ ] Başarılı ödeme sonrası transaction-safe rezervasyon kesinleştirme.
- [ ] Başarısız/yarım kalan ödeme ve timeout senaryoları.
- [ ] Süre dolunca rezervasyonu iptal et ve slotu serbest bırak.
- [ ] Ödeme sağlayıcısıyla günlük uzlaştırma/reconciliation.
- [ ] İade ve makbuz akışları.

## Kritik kural
Tarayıcıdaki “ödeme başarılı” dönüş sayfasına güvenme. Kesinleşme, sağlayıcıdan doğrulanmış webhook veya sunucudan doğrulanan ödeme sorgusuyla yapılmalı.

## Kabul kriterleri
- Kapora alınmadan rezervasyon `confirmed` olamıyor.
- Aynı webhook birden fazla kez gelse de bakiye/rezervasyon tek kez güncelleniyor.
- Ödeme başarısızsa slot tanımlı süre sonunda serbest kalıyor.
