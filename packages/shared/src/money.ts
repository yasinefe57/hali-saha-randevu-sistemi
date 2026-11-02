/**
 * Para ve finansal hesaplama yardımcıları.
 * Kural: Para değerleri veritabanında ve iş mantığında kuruş (tamsayı) cinsinden tutulur.
 */

/**
 * TL değerini kuruşa (tamsayı) çevirir. Kayan nokta hassasiyet hatalarını önlemek için yuvarlama yapar.
 */
export function tlToKurus(tl: number): number {
  if (isNaN(tl) || tl < 0) {
    throw new Error("Geçersiz TL tutarı.");
  }
  return Math.round(tl * 100);
}

/**
 * Kuruş değerini formatlı TL dizesine çevirir (örn: 150050 -> "1.500,50 TL").
 */
export function kurusToTlString(kurus: number): string {
  if (!Number.isInteger(kurus) || kurus < 0) {
    throw new Error("Kuruş değeri pozitif bir tamsayı olmalıdır.");
  }
  const tl = kurus / 100;
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(tl);
}

/**
 * Toplam tutar ve kapora yüzdesine göre kapora tutarını (kuruş cinsinden tamsayı) hesaplar.
 */
export function calculateDeposit(totalKurus: number, percentage: number): number {
  if (!Number.isInteger(totalKurus) || totalKurus <= 0) {
    throw new Error("Toplam tutar pozitif bir tamsayı olmalıdır.");
  }
  if (percentage <= 0 || percentage > 100) {
    throw new Error("Kapora yüzdesi 0 ile 100 arasında olmalıdır.");
  }
  return Math.round((totalKurus * percentage) / 100);
}

