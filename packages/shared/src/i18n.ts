export type SupportedLocale = "tr" | "en";
export type SupportedCurrency = "TRY" | "EUR" | "USD" | "GBP";

const DEFAULT_RATES_FROM_TRY: Record<SupportedCurrency, number> = {
  TRY: 1,
  EUR: 0.027,
  USD: 0.029,
  GBP: 0.023,
};

const TRANSLATIONS: Record<SupportedLocale, Record<string, string>> = {
  tr: {
    "booking.title": "Saha Rezervasyonu",
    "booking.extras": "Ek Hizmetler",
    "booking.total": "Toplam Tutar",
    "booking.deposit": "Kapora Tutarı",
    "booking.confirm": "Rezervasyonu Onayla",
    "accounting.export": "Muhasebe Dışa Aktarımı",
  },
  en: {
    "booking.title": "Pitch Reservation",
    "booking.extras": "Extra Services",
    "booking.total": "Total Amount",
    "booking.deposit": "Deposit Amount",
    "booking.confirm": "Confirm Reservation",
    "accounting.export": "Accounting Export",
  },
};

export function translate(
  key: string,
  locale: SupportedLocale = "tr",
): string {
  return TRANSLATIONS[locale]?.[key] ?? TRANSLATIONS.tr[key] ?? key;
}

export function convertFromKurus(
  kurus: number,
  currency: SupportedCurrency = "TRY",
  rates: Partial<Record<SupportedCurrency, number>> = {},
): number {
  const tryAmount = kurus / 100;
  const rate = rates[currency] ?? DEFAULT_RATES_FROM_TRY[currency] ?? 1;
  return Number((tryAmount * rate).toFixed(2));
}

export function formatMultiCurrency(
  kurus: number,
  currency: SupportedCurrency = "TRY",
  locale: SupportedLocale = "tr",
  rates: Partial<Record<SupportedCurrency, number>> = {},
): string {
  const converted = convertFromKurus(kurus, currency, rates);
  const intlLocale = locale === "en" ? "en-US" : "tr-TR";
  return new Intl.NumberFormat(intlLocale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(converted);
}
