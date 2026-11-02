# ADR 0003: Kod Kalite Standartları ve Test Stratejisi

## Durum
Projede yüksek güvenlik, veri tutarlılığı, çok işletmeli izolasyon ve geriye dönük uyumluluk sağlamak için katı kalite ve test kuralları gerekmektedir.

## Karar
1. **Tip Güvenliği:**
   - TypeScript `strict: true` zorunludur. `any` kullanımı yasaktır (istisna durumlar açık gerekçe ve lint muafiyeti gerektirir).
2. **Kod Biçimlendirme & Linting:**
   - ESLint (Next.js core web vitals + TypeScript kuralları).
   - Prettier ile otomatik kod formatlama.
3. **Test Stratejisi (Vitest):**
   - **Birim (Unit) Testleri:** Rezervasyon durum makinesi kuralları, 12:00–05:00 saat aralığı doğrulaması, kapora ve fiyat hesaplamaları (kuruş cinsinden tamsayı).
   - **Entegrasyon Testleri:** `/api/health`, kimlik doğrulama, slot hold ve çakışma önleme testleri.
   - **CI Pipeline:** Her Pull Request ve ana branch push işleminde: Lint -> Type-check -> Test -> Build sırasıyla koşacaktır. Testler geçmeden hiçbir kod tamamlandı kabul edilmeyecektir.

## Sonuçlar
- **Artıları:** Hataların üretime çıkmadan yerel ve CI ortamında yakalanması.
- **Eksileri:** Geliştirme başlangıcında test yazma disiplini gerektirir.

