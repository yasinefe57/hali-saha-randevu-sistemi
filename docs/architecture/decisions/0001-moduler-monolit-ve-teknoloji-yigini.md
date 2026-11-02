# ADR 0001: Modüler Monolit ve Teknoloji Yığını Seçimi

## Durum
Çok işletmeli (multi-tenant) halı saha randevu platformunun temel mimari yapısının, frontend, backend, veritabanı ve arka plan işleri için kullanılacak teknoloji yığınının belirlenmesi gerekmektedir.

## Karar
Sistemin erken aşamada mikroservis karmaşıklığına girilmeden **TypeScript Tabanlı Modüler Monolit** mimarisi ile geliştirilmesine karar verilmiştir.

### Seçilen Teknoloji Yığını:
1. **Frontend & API:** Next.js 15 (React 19, App Router, Route Handlers, Server Actions).
   - *Gerekçe:* Tek çatı altında hem zengin kullanıcı arayüzü hem de tip güvenli API uçları sunar. İki ayrı deploy ve sunucu yerine bakım ve operasyon maliyetini düşürür.
2. **Programlama Dili:** TypeScript (Strict mode açık).
   - *Gerekçe:* Tip hatalarını derleme zamanında yakalayarak runtime hatalarını önler.
3. **Veritabanı & ORM:** PostgreSQL 16 + Prisma ORM.
   - *Gerekçe:* Çoklu işletme (tenant_id) veri izolasyonu, ACID uyumluluğu, zaman aralığı (exclusion constraint) ve rezervasyon çakışma koruması için PostgreSQL endüstri standardıdır. Prisma ile tip güvenli şema ve migration yönetimi sağlanır.
4. **Önbellek & Kuyruk (Cache & Queue):** Redis 7 + BullMQ.
   - *Gerekçe:* 5 dakikalık geçici slot kilidi (hold), 15 dakikalık kapora ödeme süre aşımı ve bekleme listesi bildirimleri için dağıtık kilit ve güvenilir gecikmeli görev (delayed job) altyapısı sağlar.
5. **Paket Yönetimi:** npm workspaces (Monorepo yapısı: `apps/web`, `packages/shared`, `packages/database`).
6. **Kapsayıcılaştırma (Containerization):** Docker Compose (Yerel PostgreSQL ve Redis ortamı için).

## Sonuçlar
- **Artıları:** Hızlı geliştirme döngüsü, düşük gecikme, kolay dağıtım, paylaşılan Zod şemaları ve TypeScript tipleri.
- **Eksileri:** Büyüdükçe modül sınırlarının disiplinli korunması gereklidir.

