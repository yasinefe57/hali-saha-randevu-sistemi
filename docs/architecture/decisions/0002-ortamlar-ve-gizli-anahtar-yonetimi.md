# ADR 0002: Ortam Ayrımı ve Gizli Anahtar Yönetimi

## Durum
Uygulamanın geliştirme (development), test, staging ve üretim (production) ortamlarında güvenli ve izole çalışabilmesi, API anahtarları ve veritabanı parolalarının korunması gerekmektedir.

## Karar
1. **Ortamlar:**
   - `development`: Yerel Docker Compose (PostgreSQL, Redis), hot-reloading ve ayrıntılı debug logları.
   - `test`: İzole in-memory veya test veritabanı, test Redis instance, mock ödeme sağlayıcısı.
   - `staging`: Üretim kopyası ortam; entegrasyon ve yük testleri için.
   - `production`: Yönetilen PostgreSQL (RDS/Cloud SQL) ve Redis servisi, katı güvenlik başlıkları, hata izleme (Sentry) ve minimum INFO seviyesinde JSON loglama.

2. **Gizli Anahtar (Secret) Yönetimi:**
   - `.env` ve gizli anahtar içeren hiçbir dosya sürüm kontrol sistemine (Git) eklenmeyecektir.
   - Tüm değişkenlerin açıklamalı listesi `.env.example` içinde tutulacaktır.
   - Üretim ortamında gizli değişkenler platform ortam değişkenleri (Secret Manager / Vercel Environment Variables vb.) üzerinden enjekte edilecektir.
   - Zod kullanılarak uygulama başlangıcında (`env.mjs` / `env.ts`) tüm ortam değişkenleri şema doğrulamasından geçirilecek; eksik veya hatalı anahtar varsa uygulama ayağa kalkmayacaktır (Fail-Fast prensibi).

## Sonuçlar
- **Artıları:** Ortamlar arası izolasyon garanti edilir, sızıntı riski sıfıra indirilir, eksik konfigürasyon anında yakalanır.

