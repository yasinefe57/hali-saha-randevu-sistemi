import {
  convertFromKurus,
  type SupportedCurrency,
} from "@halisaha/shared";

export interface AccountingSourceBooking {
  bookingId: string;
  date: string;
  pitchName: string;
  customerName: string;
  baseAmountKurus: number;
  extrasAmountKurus: number;
  status: string;
}

export interface AccountingLedgerRow {
  bookingId: string;
  date: string;
  pitchName: string;
  customerName: string;
  baseAmount: number;
  extrasAmount: number;
  totalAmount: number;
  vatRatePercent: number;
  vatAmount: number;
  currency: SupportedCurrency;
  status: string;
}

const DEFAULT_VAT_RATE_PERCENT = 20;

export function buildAccountingLedger(
  bookings: readonly AccountingSourceBooking[],
  currency: SupportedCurrency = "TRY",
  vatRatePercent: number = DEFAULT_VAT_RATE_PERCENT,
): AccountingLedgerRow[] {
  return bookings.map((b) => {
    const totalKurus = b.baseAmountKurus + b.extrasAmountKurus;
    const baseAmount = convertFromKurus(b.baseAmountKurus, currency);
    const extrasAmount = convertFromKurus(b.extrasAmountKurus, currency);
    const totalAmount = convertFromKurus(totalKurus, currency);
    const vatAmount = Number(
      ((totalAmount * vatRatePercent) / (100 + vatRatePercent)).toFixed(2),
    );
    return {
      bookingId: b.bookingId,
      date: b.date,
      pitchName: b.pitchName,
      customerName: b.customerName,
      baseAmount,
      extrasAmount,
      totalAmount,
      vatRatePercent,
      vatAmount,
      currency,
      status: b.status,
    };
  });
}

function escapeCsv(value: string | number): string {
  const str = String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatAccountingCsv(
  rows: readonly AccountingLedgerRow[],
): string {
  const headers = [
    "bookingId",
    "date",
    "pitchName",
    "customerName",
    "baseAmount",
    "extrasAmount",
    "totalAmount",
    "vatRatePercent",
    "vatAmount",
    "currency",
    "status",
  ];
  const lines = [
    headers.join(","),
    ...rows.map((r) =>
      [
        r.bookingId,
        r.date,
        r.pitchName,
        r.customerName,
        r.baseAmount.toFixed(2),
        r.extrasAmount.toFixed(2),
        r.totalAmount.toFixed(2),
        r.vatRatePercent,
        r.vatAmount.toFixed(2),
        r.currency,
        r.status,
      ]
        .map(escapeCsv)
        .join(","),
    ),
  ];
  return `\uFEFF${lines.join("\n")}`;
}

export interface ErpWebhookPayload {
  schemaVersion: "1.0";
  venueId: string;
  generatedAt: string;
  recordCount: number;
  records: AccountingLedgerRow[];
}

export function buildErpWebhookPayload(
  venueId: string,
  rows: readonly AccountingLedgerRow[],
  generatedAt: string = new Date().toISOString(),
): ErpWebhookPayload {
  return {
    schemaVersion: "1.0",
    venueId,
    generatedAt,
    recordCount: rows.length,
    records: [...rows],
  };
}
