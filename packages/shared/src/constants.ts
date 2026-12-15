/**
 * Halı saha randevu platformu çekirdek sabitleri ve iş kuralları.
 * Faz 0 Nihai Karar Belgesi esas alınmıştır.
 */

export const TIMEZONE = "Europe/Istanbul" as const;

export const OPERATING_HOURS = {
  START_HOUR: 12, // 12:00
  END_HOUR: 5,    // Ertesi gün 05:00
  MATCH_DURATION_MINUTES: 60,
  LAST_SLOT_START_HOUR: 4, // 04:00 - 05:00 en son seanstır
} as const;

export const DURATIONS = {
  HOLD_SECONDS: 300,              // 5 dakika (Geçici slot kilitleme)
  DEPOSIT_PENDING_SECONDS: 900,  // 15 dakika (Kapora ödeme süresi)
  WAITLIST_OFFER_SECONDS: 600,   // 10 dakika (Bekleme listesi teklif süresi)
} as const;

export const WAITLIST_LIMITS = {
  MAX_ACTIVE_ENTRIES_PER_SLOT: 3, // Faz 0 Karar Belgesi: Slot başına maks. 3 yedek talep
} as const;

export const RESERVATION_STATUS = {
  HOLD: "HOLD",                         // Geçici kilit
  DEPOSIT_PENDING: "DEPOSIT_PENDING",   // Kapora ödemesi bekleniyor (Revize)
  CONFIRMED: "CONFIRMED",               // Kapora alındı, kesinleşti
  EXPIRED: "EXPIRED",                   // Süre aşımına uğradı
  CANCELLED: "CANCELLED",               // İptal edildi
  COMPLETED: "COMPLETED",               // Maç tamamlandı
  NO_SHOW: "NO_SHOW",                   // Sahaya gelinmedi
} as const;

export type ReservationStatus = (typeof RESERVATION_STATUS)[keyof typeof RESERVATION_STATUS];

export const USER_ROLES = {
  PLATFORM_ADMIN: "PLATFORM_ADMIN",
  BUSINESS_OWNER: "BUSINESS_OWNER",
  BUSINESS_STAFF: "BUSINESS_STAFF",
  CUSTOMER: "CUSTOMER",
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

