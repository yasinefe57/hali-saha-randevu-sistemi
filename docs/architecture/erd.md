# Veritabanı Varlık-İlişki Diyagramı (ERD) — Faz 2

Bu doküman, Halı Saha Rezervasyon Platformunun PostgreSQL veri modelini, tablolar arası ilişkileri ve güvenlik kısıtlarını açıklar.

## 1. Varlık-İlişki Diyagramı (Mermaid)

```mermaid
erDiagram
    TENANT ||--o{ BRANCH : "sahiptir"
    TENANT ||--o{ PITCH : "sahiptir"
    TENANT ||--o{ MEMBERSHIP : "sahiptir"
    TENANT ||--o{ OPENING_HOURS : "tanımlar"
    TENANT ||--o{ BLACKOUT : "tanımlar"
    TENANT ||--o{ PRICE_RULE : "tanımlar"
    TENANT ||--o{ BOOKING : "içerir"
    TENANT ||--o{ BOOKING_EVENT : "denetler"
    TENANT ||--o{ DEPOSIT : "yönetir"
    TENANT ||--o{ PAYMENT_ATTEMPT : "kaydeder"
    TENANT ||--o{ WAITLIST_ENTRY : "yönetir"
    TENANT ||--o{ OFFER : "gönderir"
    TENANT ||--o{ NOTIFICATION : "oluşturur"
    TENANT ||--o{ AUDIT_LOG : "denetler"

    USER ||--o{ MEMBERSHIP : "üyedir"
    USER ||--o{ BOOKING : "rezerve_eder"
    USER ||--o{ WAITLIST_ENTRY : "talep_eder"
    USER ||--o{ OFFER : "alır"
    USER ||--o{ NOTIFICATION : "alır"
    USER ||--o{ AUDIT_LOG : "tetikler"

    BRANCH ||--o{ PITCH : "içerir"

    PITCH ||--o{ OPENING_HOURS : "özel_saat"
    PITCH ||--o{ BLACKOUT : "bakım_tatil"
    PITCH ||--o{ PRICE_RULE : "özel_fiyat"
    PITCH ||--o{ BOOKING : "rezervasyon_alır"
    PITCH ||--o{ WAITLIST_ENTRY : "sıraya_alır"
    PITCH ||--o{ OFFER : "teklif_verir"

    BOOKING ||--o{ BOOKING_EVENT : "durum_geçmişi"
    BOOKING ||--o| DEPOSIT : "kapora_bağı"
    BOOKING ||--o{ PAYMENT_ATTEMPT : "ödeme_denemeleri"
    BOOKING ||--o{ WAITLIST_ENTRY : "bekleyen_talipler"

    DEPOSIT ||--o{ PAYMENT_ATTEMPT : "tahsilat_denemeleri"
    WAITLIST_ENTRY ||--o{ OFFER : "teklifler"

    TENANT {
        string id PK
        string name
        string slug UK
        boolean isActive
        enum depositType
        int depositValue
        int depositTimeLimitMinutes
        int holdTimeLimitMinutes
        int offerTimeLimitMinutes
        string timezone
    }

    USER {
        string id PK
        string email UK
        string phone UK
        string fullName
        string passwordHash
        enum systemRole
        boolean isActive
    }

    MEMBERSHIP {
        string id PK
        string tenantId FK
        string userId FK
        enum role
        boolean isActive
    }

    BRANCH {
        string id PK
        string tenantId FK
        string name
        string city
        string district
    }

    PITCH {
        string id PK
        string tenantId FK
        string branchId FK
        string name
        enum pitchType
        int capacity
        boolean hasLighting
    }

    OPENING_HOURS {
        string id PK
        string tenantId FK
        string pitchId FK
        int dayOfWeek
        string openTime
        string closeTime
        int slotDurationMinutes
    }

    PRICE_RULE {
        string id PK
        string tenantId FK
        string pitchId FK
        int startHour
        int endHour
        int priceInCents
        boolean isNightTariff
    }

    BOOKING {
        string id PK
        string tenantId FK
        string pitchId FK
        string userId FK
        string businessDate
        datetime startTime
        datetime endTime
        enum status
        int totalPriceInCents
        int depositPriceInCents
        datetime holdExpiresAt
        datetime depositExpiresAt
    }

    BOOKING_EVENT {
        string id PK
        string tenantId FK
        string bookingId FK
        string actorId FK
        enum fromStatus
        enum toStatus
        string reason
        datetime createdAt
    }

    DEPOSIT {
        string id PK
        string tenantId FK
        string bookingId FK
        int amountInCents
        enum status
        datetime expiresAt
    }

    PAYMENT_ATTEMPT {
        string id PK
        string tenantId FK
        string bookingId FK
        string idempotencyKey UK
        string provider
        int amountInCents
        enum status
    }

    WAITLIST_ENTRY {
        string id PK
        string tenantId FK
        string pitchId FK
        string userId FK
        string bookingId FK
        int queuePosition
        enum status
    }

    OFFER {
        string id PK
        string tenantId FK
        string waitlistEntryId FK
        string pitchId FK
        string userId FK
        datetime expiresAt
        enum status
    }
```

## 2. Kritik Güvenlik ve Bütünlük Kısıtları

1. **Multi-Tenant İzolasyonu:**
   * Tüm alt tablolarda (`pitches`, `bookings`, `opening_hours`, `deposits`, `waitlist_entries` vb.) `tenantId` sütunu doğrudan saklanır ve indekslenir.
   * Hiçbir tenant diğerinin verisine doğrudan SQL filtresi olmadan erişemez.

2. **Çakışma Önleme Kısıtı (PostgreSQL GiST Exclusion):**
   * Aynı saha için aktif durumda olan (`HOLD`, `DEPOSIT_PENDING`, `CONFIRMED`) iki rezervasyonun zaman aralıkları kesişemez:
   ```sql
   ALTER TABLE "bookings" ADD CONSTRAINT "no_overlapping_active_bookings"
   EXCLUDE USING gist (
     "pitchId" WITH =,
     tstzrange("startTime", "endTime") WITH &&
   )
   WHERE ("status" IN ('HOLD', 'DEPOSIT_PENDING', 'CONFIRMED'));
   ```

3. **Para Değerleri:**
   * `totalPriceInCents`, `depositPriceInCents`, `amountInCents` alanları en küçük birim olan **kuruş (integer)** cinsinden tutulur. Kayan noktalı (float/double) yuvarlama hataları engellenmiştir.

4. **Tarih ve Gece Seansı Mantığı:**
   * Tüm zaman damgaları UTC saklanır.
   * `businessDate` alanı, 00:00–05:00 gece seanslarını işletmenin bir önceki günkü seans gecesine bağlamak üzere operasyonel tarihi tutar.

