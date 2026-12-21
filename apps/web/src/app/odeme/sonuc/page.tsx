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
    <main className="page-shell" style={{ maxWidth: 680 }}>
      <div className="section-eyebrow">İşlem Doğrulama</div>
      <h1 style={{ margin: "0 0 1.25rem", fontSize: "1.75rem" }}>Ödeme Sonucu ve Makbuz Doğrulama</h1>

      {errorMessage && (
        <div role="alert" className="alert-error">
          {errorMessage}
        </div>
      )}

      {loading ? (
        <div className="glass-card" style={{ padding: "1.5rem", color: "var(--text-muted)" }}>
          Ödeme durumu sunucu üzerinden doğrulanıyor...
        </div>
      ) : receipt ? (
        <section
          className="glass-card"
          style={{
            padding: "1.5rem",
            borderColor: isConfirmed ? "var(--border-strong)" : "rgba(245, 158, 11, 0.45)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.85rem" }}>
            <h2
              style={{
                margin: 0,
                fontSize: "1.2rem",
                color: isConfirmed ? "var(--primary-bright)" : "var(--accent-amber-text)",
              }}
            >
              {isConfirmed
                ? "✅ Kapora Doğrulandı — Rezervasyonunuz Kesinleşti"
                : `ℹ️ Sunucu Durumu: ${receipt.bookingStatusLabel}`}
            </h2>
            <span className={`ui-badge ${isConfirmed ? "ui-badge-emerald" : "ui-badge-amber"}`}>
              {receipt.deposit?.statusLabel ?? "Beklemede"}
            </span>
          </div>

          {!isConfirmed && (
            <p style={{ color: "var(--accent-amber-text)", marginTop: 0, fontSize: "0.92rem" }}>
              Tarayıcı dönüş sayfası tek başına ödeme kanıtı değildir. Ödeme sağlayıcısından imzalı
              onay (webhook) alınmadığı sürece rezervasyon kesinleşmez.
            </p>
          )}

          <div
            style={{
              background: "var(--bg-elevated)",
              padding: "1.1rem",
              borderRadius: "var(--radius-md)",
              border: "1px solid var(--border-subtle)",
              lineHeight: 1.75,
              fontSize: "0.94rem",
              color: "var(--text-secondary)",
            }}
          >
            <div>
              <strong style={{ color: "var(--text-strong)" }}>Tesis / Saha:</strong> {receipt.tenantName} —{" "}
              {receipt.pitchName} ({receipt.branchName})
            </div>
            <div>
              <strong style={{ color: "var(--text-strong)" }}>Maç Zamanı:</strong>{" "}
              <span className="tabular-nums">
                {receipt.businessDate} • {receipt.localStartTime} – {receipt.localEndTime}
              </span>
            </div>
            <div>
              <strong style={{ color: "var(--text-strong)" }}>Toplam Maç Tutarı:</strong>{" "}
              <span className="tabular-nums">{kurusToTlString(receipt.totalPriceInCents)}</span>
            </div>
            <div>
              <strong style={{ color: "var(--text-strong)" }}>Kapora Tutarı:</strong>{" "}
              <span className="tabular-nums" style={{ color: "var(--primary-bright)", fontWeight: 700 }}>
                {kurusToTlString(receipt.depositPriceInCents)}
              </span>{" "}
              ({receipt.deposit?.statusLabel ?? "Beklemede"})
            </div>
            <div>
              <strong style={{ color: "var(--text-strong)" }}>Sahada Ödenecek Kalan Bakiye:</strong>{" "}
              <strong className="tabular-nums" style={{ color: "var(--text-strong)" }}>
                {kurusToTlString(receipt.remainingBalanceInCents)}
              </strong>
            </div>
            {receipt.deposit?.receiptNumber && (
              <div>
                <strong style={{ color: "var(--text-strong)" }}>Makbuz Numarası:</strong>{" "}
                <code className="font-mono" style={{ color: "var(--primary-bright)" }}>
                  {receipt.deposit.receiptNumber}
                </code>
              </div>
            )}
            {receipt.deposit?.paidAt && (
              <div>
                <strong style={{ color: "var(--text-strong)" }}>Ödeme Zamanı:</strong>{" "}
                <span className="tabular-nums">
                  {new Date(receipt.deposit.paidAt).toLocaleString("tr-TR", {
                    timeZone: "Europe/Istanbul",
                  })}
                </span>
              </div>
            )}
          </div>

          {receipt.attempts[0]?.errorMessage && !isConfirmed && (
            <div className="alert-error" style={{ marginTop: "0.9rem", marginBottom: 0 }}>
              Son Deneme Hatası: {receipt.attempts[0].errorMessage}
            </div>
          )}

          <div style={{ display: "flex", gap: "0.75rem", marginTop: "1.25rem", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => void fetchAuthoritativeStatus()}
              className="btn btn-secondary"
            >
              🔄 Sunucudan Yeniden Sorgula
            </button>
            <Link href="/odemelerim" className="btn btn-primary">
              Makbuzlarım & Ödeme Geçmişi
            </Link>
            <Link href="/rezervasyonlarim" className="btn btn-secondary">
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
    <Suspense fallback={<main className="page-shell" style={{ maxWidth: 680 }}>Sonuç doğrulanıyor...</main>}>
      <PaymentResultContent />
    </Suspense>
  );
}
