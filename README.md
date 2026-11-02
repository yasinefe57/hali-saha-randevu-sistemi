# Halı Saha Randevu Platformu — Geliştirme Paketi

Bu paket, Antigravity ile adım adım geliştirilecek çok işletmeli halı saha rezervasyon platformu için yol haritası, faz dosyaları ve proje kurallarını içerir.

## Başlangıç sırası

1. `TODO.md` dosyasını ana kontrol listesi olarak kullan.
2. `fazlar/00-proje-kesfi-ve-kararlar.md` dosyasındaki açık kararları netleştir.
3. `fazlar/01-mimari-ve-proje-iskeleti.md` ile teknik temeli kur.
4. Sonraki fazlara sırayla geç. Bir fazın kabul kriterleri tamamlanmadan sonraki faza başlama.
5. Antigravity'de `.agent/rules/project-rules.md` kurallarını workspace kuralı olarak kullan. `.agent/workflows/` içindeki iş akışlarını gerektiğinde çalıştır.

## Önemli ürün varsayımları

- Platform birden fazla halı saha işletmesini destekleyecek şekilde tasarlanır. Her işletmenin sahaları, fiyatları, çalışma saatleri, personeli ve rezervasyonları birbirinden ayrıdır.
- Saat aralığı Türkiye yerel saatine göre 12:00–ertesi gün 05:00 olarak yorumlanır. 05:00 sonrası ve 12:00 öncesi kapalıdır.
- “Revize” terimi ilk sürümde **kapora bekleyen geçici rezervasyon** anlamında modellenir. İstenirse arayüzde farklı isim kullanılabilir.
- Aynı saha ve zaman aralığında çakışan iki aktif rezervasyon olamaz.
- Kapora ödenmeden rezervasyon kesinleşmez. Kapora süresi dolarsa rezervasyon iptal edilir ve sıradaki talebe teklif edilir.
- Maç gününde iptal kapatılır. Maç günü kesinleşme, yalnızca kaporası başarıyla alınmış rezervasyon için geçerlidir; kaporasız rezervasyon otomatik olarak kesinleşmez.
- Ödeme sağlayıcısı, vergi/fatura yaklaşımı, kapora oranı, kapora son ödeme süresi ve iptal/iade koşulları işletme bazında yapılandırılabilir olmalıdır.

## Antigravity kullanımı

Antigravity'nin arayüzü ve özellikleri sürüme göre değişebilir. Bu paketteki `.agent` dosyaları, projeye uygulanacak çalışma kurallarıdır; belirli bir IDE menü adının her sürümde aynı olacağı varsayılmaz. Kuralları workspace'e ekle ve Antigravity'nin proje/workspace kuralları özelliğinden etkinleştir.

## Dosya yapısı

- `TODO.md`: Tüm projenin ana kontrol listesi.
- `fazlar/`: Her fazın ayrı kapsamı, görevleri ve tamamlanma ölçütleri.
- `.agent/rules/`: Antigravity ajanına proje boyunca uygulanacak kurallar.
- `.agent/workflows/`: Tekrarlanabilir geliştirme iş akışları.
