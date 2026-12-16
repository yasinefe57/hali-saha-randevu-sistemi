# Faz 15 — Takım ve oyuncu yönetimi

## Amaç
Halı saha maçlarına düzenli katılan takımların platform içinde kadro oluşturabilmesini, kaptanın oyuncuları güvenli ve süreli davet bağlantısıyla takıma ekleyebilmesini, takım adına rezervasyon yönetmesini ve isteğe bağlı olarak kaporayı oyuncular arasında bölüşebilmesini sağlamak.

## Veri modeli notu
- **`Team`**: `id`, `tenant_id` (FK, zorunlu), `name`, `captain_user_id` (FK -> `User`), `is_active`, `created_at`, `updated_at` (UTC). İşletme içi izolasyon için `tenant_id` tüm sorgularda zorunludur; `(tenant_id, lower(name))` için tekillik veya arama indeksi eklenir.
- **`TeamMember`**: `id`, `tenant_id` (FK, zorunlu), `team_id` (FK -> `Team`), `user_id` (FK -> `User`), `role` (`CAPTAIN` | `PLAYER`), `status` (`ACTIVE` | `REMOVED`), `joined_at`, `removed_at` (UTC). `UNIQUE (tenant_id, team_id, user_id)` constraint'i mükerrer üyeliği engeller; takım başına tek/en az bir aktif `CAPTAIN` kuralı partial unique index ve transaction ile korunur.
- **`TeamInvitation`**: `id`, `tenant_id` (FK, zorunlu), `team_id` (FK -> `Team`), `invited_by_user_id`, `token_hash` (SHA-256; ham token veritabanında saklanmaz), `expires_at`, `used_at`, `used_by_user_id`, `revoked_at`, `created_at` (UTC). `UNIQUE (token_hash)` constraint'i ve tek kullanımlık tüketim için atomik koşullu güncelleme (`used_at IS NULL AND revoked_at IS NULL AND expires_at > NOW()`) zorunludur.
- **`Booking` bağlantısı**: Mevcut `Booking` tablosuna opsiyonel `team_id` (FK -> `Team`, nullable) eklenir; bireysel rezervasyonlarla geriye dönük uyumluluk korunurken, `team_id` doluysa `(tenant_id, team_id)` uyumu composite FK veya transaction kontrolüyle zorlanır.
- **`DepositSplit` (opsiyonel kapora bölüşümü)**: `id`, `tenant_id` (FK, zorunlu), `booking_id` (FK -> `Booking`), `user_id` (FK -> `User`), `share_amount_in_cents` (kuruş tamsayı, `CHECK (share_amount_in_cents > 0)`), `status` (`PENDING` | `PAID` | `REFUNDED` | `EXPIRED`), `payment_attempt_id` (Faz 6 bağlantısı, nullable), `paid_at`, `created_at`, `updated_at` (UTC). `UNIQUE (booking_id, user_id)` constraint'i eklenir; pay toplamının `Booking.deposit_price_in_cents` değerine eşitliği sunucuda doğrulanır. Tüm kritik durum geçişleri append-only `BookingEvent` ve `AuditLog` tablolarına yazılır.
- İlgili mimari karar: `docs/architecture/decisions/0004-takim-ici-kapora-bolusumu.md`.

## Görevler
- [x] `Team`, `TeamMember`, `TeamInvitation`, opsiyonel `DepositSplit` tablolarını ve `Booking.team_id` ilişkisini `tenant_id` kapsamı, unique/check constraint'ler ve indekslerle migration olarak ekle.
- [x] Takım oluşturma, profil güncelleme ve kaptan devri uçlarını geliştir; her API isteğinde kimlik doğrulama, takım üyeliği, `CAPTAIN` rolü ve `tenant_id` kontrolünü sunucu tarafında doğrula.
- [x] Kaptan için yüksek entropili, tek kullanımlık ve süreli oyuncu davet bağlantısı/kodu üretme ve iptal etme akışını ekle; token'ı hashlenmiş sakla ve kabul anında atomik tüket.
- [x] Oyuncu çıkarma ve takımdan ayrılma akışlarını uygula; üyelikten çıkarılan kullanıcının takım verilerine ve ilgili işlemlere erişimini anında kes, işlemi `AuditLog`'a kaydet.
- [x] Rezervasyon oluşturma ve yönetim akışında takıma bağlama (`team_id`) desteği ekle; bir takım adına rezervasyon oluşturma ve iptal yetkisini yalnızca o takımın aktif kaptanına ver.
- [x] Takım oyuncu listesi, maç kadrosu görünümü ve maç öncesi takım bildirimlerini Faz 8 outbox/kuyruk altyapısıyla entegre et.
- [x] (Opsiyonel) Kaporayı oyuncular arasında kuruş cinsinden bölüşme akışını ekle; her oyuncu payı Faz 6 hosted checkout ve doğrulanmış webhook ile ödensin, toplam kapora tamamlanmadan rezervasyon `CONFIRMED` olmasın, süre dolarsa Faz 6 kurallarıyla slot serbest kalıp tahsil edilmiş kısmi paylar otomatik iade kuyruğuna alınsın.
- [x] Davet token tek kullanımlılık/süre, kaptan yetki sınırı, cross-tenant/cross-team izolasyonu, üyelikten çıkarma sonrası erişim kesintisi ve bölüşümlü kapora süre aşımı için entegrasyon testleri yaz.

## Kabul kriterleri
- Davet token'ı tek kullanımlık ve süreli çalışıyor; daha önce kullanılmış, iptal edilmiş veya süresi dolmuş davet reddediliyor.
- Kaptan olmayan takım üyesi veya takım dışı kullanıcı takımı yönetemiyor, davet oluşturamıyor ve takım adına rezervasyon yapamıyor (API 403 dönüyor).
- Bir takımın kadrosu, davetleri ve rezervasyonları başka bir takıma veya başka bir işletmeye kesinlikle görünmüyor.
- Üyelikten çıkarılan kullanıcının takım ve ilgili rezervasyon detaylarına erişimi anında kesiliyor.
- Opsiyonel kapora bölüşümünde toplam kapora doğrulanmış webhook'larla tamamlanmadan rezervasyon `CONFIRMED` olmuyor; süre dolunca slot serbest kalıyor ve kısmi ödemeler iade akışına alınıyor.

