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
    <main className="page-shell" style={{ maxWidth: 680 }}>
      <div className="section-eyebrow">Güvenli Ödeme</div>
      <h1 style={{ margin: "0 0 0.45rem", fontSize: "1.75rem" }}>
        Güvenli Hosted Kapora Ödemesi (Sandbox)
      </h1>
      <p style={{ color: "var(--text-muted)", marginTop: 0, marginBottom: "1.5rem" }}>
        Bu ekran resmi ödeme sağlayıcısı hosted checkout / iFrame akışını simüle eder. Kart
        bilgileri uygulama sunucusunda veya veritabanında <strong>asla</strong> saklanmaz; kesinleşme
        yalnızca HMAC imzalı webhook doğrulaması ile yapılır.
      </p>

      {errorMessage && (
        <div role="alert" className="alert-error">
          {errorMessage}
        </div>
      )}

      {loading ? (
        <div className="glass-card" style={{ padding: "1.5rem", color: "var(--text-muted)" }}>
          Ödeme oturumu hazırlanıyor...
        </div>
      ) : receipt ? (
        <section className="glass-card" style={{ padding: "1.5rem" }}>
          <h2 style={{ marginTop: 0, fontSize: "1.15rem", marginBottom: "0.75rem" }}>
            {receipt.pitchName} — {receipt.tenantName} ({receipt.branchName})
          </h2>
          <div style={{ color: "var(--text-secondary)", fontSize: "0.95rem", lineHeight: 1.7 }}>
            <div>
              📅 Futbol Günü: <strong className="tabular-nums">{receipt.businessDate}</strong> • ⏰{" "}
              <strong className="tabular-nums">
                {receipt.localStartTime} – {receipt.localEndTime}
              </strong>
            </div>
            <div>
              Toplam Saha Ücreti:{" "}
              <strong className="tabular-nums" style={{ color: "var(--text-strong)" }}>
                {kurusToTlString(receipt.totalPriceInCents)}
              </strong>
            </div>
            <div style={{ fontSize: "1.08rem", color: "var(--primary-bright)", marginTop: "0.3rem" }}>
              Şimdi Ödenecek Kapora:{" "}
              <strong className="tabular-nums">{kurusToTlString(receipt.depositPriceInCents)}</strong>
            </div>
            <div style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: "0.45rem" }}>
              İşlem Ref: <code className="font-mono">{providerTxId || attemptId}</code> • Mevcut Durum:{" "}
              <strong style={{ color: "var(--text)" }}>{receipt.bookingStatusLabel}</strong>
            </div>
          </div>

          <div
            style={{
              marginTop: "1.35rem",
              paddingTop: "1.1rem",
              borderTop: "1px solid var(--border-subtle)",
              display: "flex",
              flexDirection: "column",
              gap: "0.75rem",
            }}
          >
            <button
              type="button"
              disabled={submitting}
              onClick={() => void triggerMockOutcome("SUCCESS")}
              className="btn btn-primary"
              style={{ width: "100%" }}
            >
              ✅ Kapora Ödemesini Onayla (İmzalı Webhook Gönder)
            </button>

            <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void triggerMockOutcome("FAILED")}
                className="btn btn-danger"
                style={{ flex: "1 1 200px" }}
              >
                ❌ Başarısız Ödeme Simüle Et
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void triggerMockOutcome("CANCELLED")}
                className="btn btn-secondary"
                style={{ flex: "1 1 180px" }}
              >
                ↩ Ödemeden Vazgeç
              </button>
            </div>
          </div>
        </section>
      ) : null}

      <div style={{ marginTop: "1.25rem" }}>
        <Link href="/rezervasyonlarim" className="btn btn-ghost">
          ← Rezervasyonlarıma Dön
        </Link>
      </div>
    </main>
  );
}

export default function HostedCheckoutPage() {
  return (
    <Suspense fallback={<main className="page-shell" style={{ maxWidth: 680 }}>Ödeme sayfası yükleniyor...</main>}>
      <HostedCheckoutContent />
    </Suspense>
  );
}
