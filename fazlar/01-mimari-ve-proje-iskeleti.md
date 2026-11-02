# Faz 1 — Mimari ve proje iskeleti

## Amaç
Güvenli, test edilebilir ve büyütülebilir temel oluşturmak.

## Önerilen başlangıç mimarisi
Başlangıçta gereksiz mikroservis karmaşasına girme. Modüler monolit ile başla; ihtiyaç ve ölçüm ortaya çıktığında belirli modülleri ayır.

- **Web:** TypeScript tabanlı Next.js veya eşdeğer modern web framework.
- **API:** İlk aşamada aynı uygulama içinde iyi ayrılmış servis katmanı veya ayrı TypeScript API.
- **Veritabanı:** PostgreSQL.
- **Cache/kilit/kuyruk:** Redis + güvenilir job queue (ör. BullMQ veya eşdeğeri).
- **Dosya:** S3 uyumlu object storage; doğrudan public upload verme.
- **Ödeme:** Türkiye'de faaliyet ve kullanım şartları uygun bir sağlayıcının resmi API'si; hosted checkout tercih et.
- **Dağıtım:** Docker tabanlı tekrarlanabilir ortam; managed PostgreSQL/Redis tercih edilebilir.

Teknoloji seçimlerini Antigravity ajanına rastgele değiştirtme. Kararları `docs/architecture/decisions/` altında ADR olarak kaydet.

## Görevler
- [x] Monorepo veya tek repo yapısını seç ve gerekçesini yaz.
- [x] `apps/web`, `apps/api` (gerekiyorsa), `packages/shared`, `docs` gibi klasörleri oluştur.
- [x] TypeScript strict mode, formatter, linter ve import düzenini kur.
- [x] `.env.example` oluştur; gerçek sırları Git'e ekleme.
- [x] Docker Compose ile yerel PostgreSQL ve Redis geliştirme ortamı hazırla.
- [x] Health/readiness endpoint'leri ekle.
- [x] CI'da lint, typecheck, test ve build çalıştır.
- [x] Hata izleme ve yapılandırılmış loglama ekle.
- [x] Mimari karar kayıtlarını yaz.

## Kabul kriterleri
- Temiz makinede README adımlarıyla proje ayağa kalkıyor.
- Gizli anahtarlar repoda bulunmuyor.
- CI başarısız testte merge'i engelliyor.
- Uygulama health-check ile durumunu raporluyor.
