# Faz 2 — Veri modeli ve veritabanı

## Temel varlıklar
`Tenant/Business`, `Branch`, `Pitch`, `User`, `Membership`, `Role`, `Permission`, `OpeningHours`, `Blackout`, `PriceRule`, `Booking`, `BookingEvent`, `Deposit`, `PaymentAttempt`, `WaitlistEntry`, `Offer`, `Notification`, `AuditLog`, `Team`, `TeamMember`, `BookingSeries`, `Coupon`, `Campaign`, `LoyaltyLedger`, `Review`.

## Kritik kurallar
- Her işletmeye ait satırlarda `tenant_id` bulunmalı; tenant kapsamı yalnızca frontend filtresine bırakılamaz.
- Kullanıcının işletme üyeliği ve rolü sunucu tarafında kontrol edilmeli.
- Aynı saha için çakışan zaman aralıkları DB seviyesinde engellenmeli. PostgreSQL range + exclusion constraint veya eşdeğer transaction-safe yaklaşım kullan.
- `hold`, `deposit_pending`, `confirmed` gibi slotu işgal eden durumlar çakışma kontrolüne dahil edilmeli.
- Tüm para alanları kuruş cinsinden tamsayı olmalı.
- Zaman damgaları UTC saklanmalı; işletme saat dilimi `Europe/Istanbul` olarak uygulanmalı.
- Gece yarısını aşan maçlarda başlangıç ve bitiş ayrı timestamp olmalı; yalnızca saat metniyle modelleme yapma.
- Rezervasyon durum değişiklikleri geçmiş tablosuna append-only olarak kaydedilmeli.

## Görevler
- [x] ER diyagramı oluştur.
- [x] Migration ve seed altyapısı kur.
- [x] Tenant izolasyon testleri yaz.
- [x] Çakışma constraint'ini migration ile ekle.
- [x] İndeksleri gerçek sorgulara göre belirle.
- [x] Yedekleme, geri yükleme ve migration rollback stratejisini belgele.

## Kabul kriterleri
- İki farklı işletmenin verileri birbirine görünmüyor.
- Eşzamanlı iki transaction aynı sahayı aynı zaman aralığına ayıramıyor.
- Gece yarısını aşan seanslar doğru sıralanıyor ve raporlanıyor.
