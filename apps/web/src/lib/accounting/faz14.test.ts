import { describe, expect, it } from "vitest";
import {
  calculateExtrasTotalKurus,
  convertFromKurus,
  formatMultiCurrency,
  translate,
} from "@halisaha/shared";
import {
  buildAccountingLedger,
  buildErpWebhookPayload,
  formatAccountingCsv,
} from "./export";

describe("Faz 14 — Ek Hizmetler, Çoklu Dil/Para Birimi ve Muhasebe/ERP", () => {
  it("hakem, forma, top ve ek hizmet tutarlarını doğru hesaplar ve maxQuantity sınırını uygular", () => {
    const total = calculateExtrasTotalKurus([
      { code: "REFEREE", quantity: 3 }, // maxQuantity = 1 -> 45000
      { code: "JERSEY_SET", quantity: 2 }, // 2 * 15000 = 30000
      { code: "MATCH_BALL", quantity: 1 }, // 5000
      { code: "WATER_PACK", quantity: 0 }, // ignored
    ]);
    expect(total).toBe(80000);
  });

  it("çoklu dil (TR/EN) çevirisi ve çoklu para birimi (TRY/EUR/USD) dönüşümü yapar", () => {
    expect(translate("booking.title", "tr")).toBe("Saha Rezervasyonu");
    expect(translate("booking.title", "en")).toBe("Pitch Reservation");
    expect(convertFromKurus(100000, "TRY")).toBe(1000);
    expect(convertFromKurus(100000, "EUR", { EUR: 0.03 })).toBe(30);
    const formatted = formatMultiCurrency(100000, "USD", "en", { USD: 0.03 });
    expect(formatted).toContain("30.00");
  });

  it("muhasebe defteri, CSV ve ERP webhook payload çıktısı üretir", () => {
    const ledger = buildAccountingLedger(
      [
        {
          bookingId: "bk-14-1",
          date: "2026-12-16",
          pitchName: "Saha 1",
          customerName: "Ahmet Yılmaz",
          baseAmountKurus: 120000,
          extrasAmountKurus: 45000,
          status: "CONFIRMED",
        },
      ],
      "TRY",
      20,
    );
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.totalAmount).toBe(1650);
    expect(ledger[0]?.vatAmount).toBe(275);

    const csv = formatAccountingCsv(ledger);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("bk-14-1,2026-12-16,Saha 1,Ahmet Yılmaz,1200.00,450.00,1650.00,20,275.00,TRY,CONFIRMED");

    const erp = buildErpWebhookPayload("venue-1", ledger, "2026-12-16T10:00:00.000Z");
    expect(erp.schemaVersion).toBe("1.0");
    expect(erp.recordCount).toBe(1);
    expect(erp.venueId).toBe("venue-1");
  });
});
