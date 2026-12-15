"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { kurusToTlString } from "@halisaha/shared";

interface VerifiedReceipt {
  bookingId: string;
  tenantName: string;
  branchName: string;
  pitchName: string;
  businessDate: string;
  localStartTime: string;
  localEndTime: string;
  bookingStatus: string;
  bookingStatusLabel: string;
  totalPriceInCents: number;
  depositPriceInCents: number;
  remainingBalanceInCents: number;
  deposit: {
    status: string;
    statusLabel: string;
    receiptNumber: string | null;
    paidAt: string | null;
  } | null;
  attempts: Array<{
    id: string;
    provider: string;
    status: string;
    statusLabel: string;
    errorMessage: string | null;
    createdAt: string;
  }>;
}

function PaymentResultContent() {
  const searchParams = useSearchParams();
  const bookingId = searchParams.get("bookingId") ?? "";

  const [receipt, setReceipt] = useState<VerifiedReceipt | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  /**
   * KRİTİK GÜVENLİK KURALI (Faz 6):
   * URL'deki ?status=success gibi sorgu parametreleri kesinlikle ödeme kanıtı sayılmaz!
   * Gerçek durum yalnızca sunucudan (/api/payments/bookings/[id]/receipt) okunur.
   */
  const fetchAuthoritativeStatus = useCallback(async () => {
    if (!bookingId) {
      setErrorMessage("Rezervasyon kimliği bulunamadı.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/payments/bookings/${encodeURIComponent(bookingId)}/receipt`);
      const json = (await res.json()) as {
        data?: { receipt?: VerifiedReceipt };
        error?: { message?: string };
      };
      if (!res.ok || !json.data?.receipt) {
        setErrorMessage(json.error?.message ?? "Ödeme durumu sunucudan doğrulanamadı.");
        return;
      }
      setReceipt(json.data.receipt);
    } catch {
      setErrorMessage("Sunucu doğrulaması sırasında bağlantı hatası oluştu.");
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  useEffect(() => {
    void fetchAuthoritativeStatus();
  }, [fetchAuthoritativeStatus]);

  const isConfirmed =
    receipt?.bookingStatus === "CONFIRMED" && receipt.deposit?.status === "SUCCESS";

  return (
    <main style={{ maxWidth: 680, margin: "2.5rem auto", padding: "0 1.25rem", fontFamily: "sans-serif" }}>
      <h1>Ödeme Sonucu ve Makbuz Doğrulama</h1>

      {errorMessage && (
        <div role="alert" style={{ padding: "0.85rem", background: "#fee2e2", color: "#991b1b", borderRadius: 8, marginBottom: "1rem" }}>
          {errorMessage}
        </div>
      )}

      {loading ? (
        <p>Ödeme durumu sunucu üzerinden doğrulanıyor...</p>
      ) : receipt ? (
        <section
          style={{
            border: `2px solid ${isConfirmed ? "#166534" : "#d97706"}`,
            borderRadius: 10,
            padding: "1.25rem",
            background: isConfirmed ? "#f0fdf4" : "#fffbeb",
          }}
        >
          <h2 style={{ marginTop: 0, color: isConfirmed ? "#166534" : "#92400e" }}>
            {isConfirmed
              ? "✅ Kapora Doğrulandı — Rezervasyonunuz Kesinleşti"
              : `ℹ️ Sunucu Durumu: ${receipt.bookingStatusLabel}`}
          </h2>

          {!isConfirmed && (
            <p style={{ color: "#78350f", marginTop: 0 }}>
              Tarayıcı dönüş sayfası tek başına ödeme kanıtı değildir. Ödeme sağlayıcısından imzalı
              onay (webhook) alınmadığı sürece rezervasyon kesinleşmez.
            </p>
          )}

          <div style={{ background: "#ffffff", padding: "1rem", borderRadius: 8, border: "1px solid #e5e7eb", lineHeight: 1.7 }}>
            <div>
              <strong>Tesis / Saha:</strong> {receipt.tenantName} — {receipt.pitchName} ({receipt.branchName})
            </div>
            <div>
              <strong>Maç Zamanı:</strong> {receipt.businessDate} • {receipt.localStartTime} – {receipt.localEndTime}
            </div>
            <div>
              <strong>Toplam Maç Tutarı:</strong> {kurusToTlString(receipt.totalPriceInCents)}
            </div>
            <div>
              <strong>Kapora Tutarı:</strong> {kurusToTlString(receipt.depositPriceInCents)} (
              {receipt.deposit?.statusLabel ?? "Beklemede"})
            </div>
            <div>
              <strong>Sahada Ödenecek Kalan Bakiye:</strong>{" "}
              <strong>{kurusToTlString(receipt.remainingBalanceInCents)}</strong>
            </div>
            {receipt.deposit?.receiptNumber && (
              <div>
                <strong>Makbuz Numarası:</strong> <code>{receipt.deposit.receiptNumber}</code>
              </div>
            )}
            {receipt.deposit?.paidAt && (
              <div>
                <strong>Ödeme Zamanı:</strong>{" "}
                {new Date(receipt.deposit.paidAt).toLocaleString("tr-TR", {
                  timeZone: "Europe/Istanbul",
                })}
              </div>
            )}
          </div>

          {receipt.attempts[0]?.errorMessage && !isConfirmed && (
            <div style={{ marginTop: "0.75rem", color: "#991b1b", fontSize: "0.9rem" }}>
              Son Deneme Hatası: {receipt.attempts[0].errorMessage}
            </div>
          )}

          <div style={{ display: "flex", gap: "0.75rem", marginTop: "1.1rem", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => void fetchAuthoritativeStatus()}
              style={{ padding: "0.5rem 0.9rem", cursor: "pointer" }}
            >
              🔄 Sunucudan Yeniden Sorgula
            </button>
            <Link
              href="/odemelerim"
              style={{ padding: "0.5rem 0.9rem", background: "#111827", color: "#ffffff", borderRadius: 6, textDecoration: "none" }}
            >
              Makbuzlarım & Ödeme Geçmişi
            </Link>
            <Link
              href="/rezervasyonlarim"
              style={{ padding: "0.5rem 0.9rem", border: "1px solid #111827", color: "#111827", borderRadius: 6, textDecoration: "none" }}
            >
              Rezervasyonlarım
            </Link>
          </div>
        </section>
      ) : null}
    </main>
  );
}

export default function PaymentResultPage() {
  return (
    <Suspense fallback={<main style={{ padding: "2rem" }}>Sonuç doğrulanıyor...</main>}>
      <PaymentResultContent />
    </Suspense>
  );
}
