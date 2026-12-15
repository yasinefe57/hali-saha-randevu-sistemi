"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { kurusToTlString } from "@halisaha/shared";

interface ReceiptOverview {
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
  deposit: {
    status: string;
    statusLabel: string;
    expiresAt: string;
  } | null;
}

function HostedCheckoutContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const attemptId = searchParams.get("attemptId") ?? "";
  const bookingId = searchParams.get("bookingId") ?? "";
  const providerTxId = searchParams.get("providerTxId") ?? "";

  const [receipt, setReceipt] = useState<ReceiptOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!bookingId) {
      setErrorMessage("Geçersiz ödeme oturumu: rezervasyon bilgisi eksik.");
      setLoading(false);
      return;
    }

    let active = true;
    async function load() {
      try {
        const res = await fetch(`/api/payments/bookings/${encodeURIComponent(bookingId)}/receipt`);
        const json = (await res.json()) as {
          data?: { receipt?: ReceiptOverview };
          error?: { message?: string };
        };
        if (!res.ok || !json.data?.receipt) {
          if (active) setErrorMessage(json.error?.message ?? "Ödeme oturumu yüklenemedi.");
          return;
        }
        if (active) setReceipt(json.data.receipt);
      } catch {
        if (active) setErrorMessage("Sunucuya bağlanılamadı.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [bookingId]);

  async function triggerMockOutcome(outcome: "SUCCESS" | "FAILED" | "CANCELLED") {
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/payments/mock-complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attemptId,
          outcome,
          ...(outcome === "FAILED"
            ? { failureReason: "Sandbox banka reddi (yetersiz bakiye simülasyonu)" }
            : {}),
        }),
      });
      const json = (await res.json()) as {
        data?: { returnUrl?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        setErrorMessage(json.error?.message ?? "Ödeme simülasyonu tamamlanamadı.");
        return;
      }
      router.push(json.data?.returnUrl ?? `/odeme/sonuc?bookingId=${encodeURIComponent(bookingId)}`);
    } catch {
      setErrorMessage("Ödeme isteği gönderilirken bağlantı hatası oluştu.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main style={{ maxWidth: 680, margin: "2.5rem auto", padding: "0 1.25rem", fontFamily: "sans-serif" }}>
      <h1 style={{ marginBottom: "0.35rem" }}>Güvenli Hosted Kapora Ödemesi (Sandbox)</h1>
      <p style={{ color: "#4b5563", marginTop: 0 }}>
        Bu ekran resmi ödeme sağlayıcısı hosted checkout / iFrame akışını simüle eder. Kart
        bilgileri uygulama sunucusunda veya veritabanında <strong>asla</strong> saklanmaz; kesinleşme
        yalnızca HMAC imzalı webhook doğrulaması ile yapılır.
      </p>

      {errorMessage && (
        <div role="alert" style={{ padding: "0.85rem", background: "#fee2e2", color: "#991b1b", borderRadius: 8, marginBottom: "1rem" }}>
          {errorMessage}
        </div>
      )}

      {loading ? (
        <p>Ödeme oturumu hazırlanıyor...</p>
      ) : receipt ? (
        <section style={{ border: "1px solid #d1d5db", borderRadius: 10, padding: "1.25rem", background: "#ffffff" }}>
          <h2 style={{ marginTop: 0, fontSize: "1.1rem" }}>
            {receipt.pitchName} — {receipt.tenantName} ({receipt.branchName})
          </h2>
          <div style={{ color: "#374151", fontSize: "0.95rem", lineHeight: 1.6 }}>
            <div>
              📅 Futbol Günü: <strong>{receipt.businessDate}</strong> • ⏰{" "}
              <strong>
                {receipt.localStartTime} – {receipt.localEndTime}
              </strong>
            </div>
            <div>
              Toplam Saha Ücreti: <strong>{kurusToTlString(receipt.totalPriceInCents)}</strong>
            </div>
            <div style={{ fontSize: "1.05rem", color: "#166534", marginTop: "0.25rem" }}>
              Şimdi Ödenecek Kapora: <strong>{kurusToTlString(receipt.depositPriceInCents)}</strong>
            </div>
            <div style={{ fontSize: "0.82rem", color: "#6b7280", marginTop: "0.35rem" }}>
              İşlem Ref: <code>{providerTxId || attemptId}</code> • Mevcut Durum:{" "}
              <strong>{receipt.bookingStatusLabel}</strong>
            </div>
          </div>

          <div
            style={{
              marginTop: "1.25rem",
              paddingTop: "1rem",
              borderTop: "1px solid #e5e7eb",
              display: "flex",
              flexDirection: "column",
              gap: "0.65rem",
            }}
          >
            <button
              type="button"
              disabled={submitting}
              onClick={() => void triggerMockOutcome("SUCCESS")}
              style={{
                padding: "0.7rem 1rem",
                background: "#166534",
                color: "#ffffff",
                border: "none",
                borderRadius: 6,
                fontWeight: 700,
                cursor: submitting ? "not-allowed" : "pointer",
              }}
            >
              ✅ Kapora Ödemesini Onayla (İmzalı Webhook Gönder)
            </button>

            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void triggerMockOutcome("FAILED")}
                style={{
                  flex: 1,
                  padding: "0.55rem 0.9rem",
                  background: "#fef2f2",
                  color: "#991b1b",
                  border: "1px solid #fca5a5",
                  borderRadius: 6,
                  cursor: submitting ? "not-allowed" : "pointer",
                }}
              >
                ❌ Başarısız Ödeme Simüle Et
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void triggerMockOutcome("CANCELLED")}
                style={{
                  flex: 1,
                  padding: "0.55rem 0.9rem",
                  background: "#f3f4f6",
                  color: "#374151",
                  border: "1px solid #d1d5db",
                  borderRadius: 6,
                  cursor: submitting ? "not-allowed" : "pointer",
                }}
              >
                ↩ Ödemeden Vazgeç
              </button>
            </div>
          </div>
        </section>
      ) : null}

      <div style={{ marginTop: "1.25rem" }}>
        <Link href="/rezervasyonlarim">← Rezervasyonlarıma Dön</Link>
      </div>
    </main>
  );
}

export default function HostedCheckoutPage() {
  return (
    <Suspense fallback={<main style={{ padding: "2rem" }}>Ödeme sayfası yükleniyor...</main>}>
      <HostedCheckoutContent />
    </Suspense>
  );
}
