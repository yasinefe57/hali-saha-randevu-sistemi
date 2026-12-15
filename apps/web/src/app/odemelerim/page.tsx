"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { kurusToTlString } from "@halisaha/shared";

interface CustomerReceiptItem {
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
  canRefund: boolean;
  refundPolicyNote: string | null;
  deposit: {
    id: string;
    amountInCents: number;
    status: string;
    statusLabel: string;
    receiptNumber: string | null;
    paidAt: string | null;
    refundedAt: string | null;
    refundAmountInCents: number;
    refundReason: string | null;
  } | null;
  attempts: Array<{
    id: string;
    provider: string;
    providerTxId: string | null;
    status: string;
    statusLabel: string;
    errorMessage: string | null;
    createdAt: string;
  }>;
}

export default function CustomerPaymentsPage() {
  const [items, setItems] = useState<CustomerReceiptItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [refundReasonByBooking, setRefundReasonByBooking] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/payments");
      const json = (await res.json()) as {
        data?: { payments?: CustomerReceiptItem[] };
        error?: { message?: string };
      };
      if (!res.ok) {
        setErrorMessage(
          res.status === 401
            ? "Ödeme geçmişinizi ve makbuzlarınızı görmek için lütfen müşteri hesabınızla giriş yapınız."
            : (json.error?.message ?? "Ödeme geçmişi yüklenemedi.")
        );
        return;
      }
      setItems(json.data?.payments ?? []);
    } catch {
      setErrorMessage("Ödeme geçmişi alınırken bağlantı hatası oluştu.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  async function handleRefund(bookingId: string) {
    setErrorMessage(null);
    setFeedback(null);
    const reason = (refundReasonByBooking[bookingId] ?? "").trim();
    if (reason.length < 5) {
      setErrorMessage("İade talebi için en az 5 karakterlik gerekçe girmelisiniz.");
      return;
    }

    setSubmittingId(bookingId);
    try {
      const res = await fetch(`/api/payments/bookings/${encodeURIComponent(bookingId)}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMessage(json.error?.message ?? "Kapora iadesi gerçekleştirilemedi.");
      } else {
        setFeedback("Kapora iadeniz onaylandı ve rezervasyon iptal edildi.");
        setRefundReasonByBooking((prev) => ({ ...prev, [bookingId]: "" }));
      }
      await loadPayments();
    } catch {
      setErrorMessage("İade isteği sırasında hata oluştu.");
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <main style={{ maxWidth: 960, margin: "2rem auto", padding: "0 1.25rem", fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h1 style={{ margin: 0 }}>Ödeme Geçmişim ve Makbuzlar</h1>
          <p style={{ color: "#4b5563", margin: "0.35rem 0 0" }}>
            Kapora ödemelerinizi, resmi makbuz numaralarınızı, sahada ödenecek kalan bakiyeyi ve iade durumlarını izleyin.
          </p>
        </div>
        <div style={{ display: "flex", gap: "1rem" }}>
          <Link href="/rezervasyonlarim">Rezervasyonlarım</Link>
          <Link href="/sahalar">Sahalar</Link>
          <Link href="/">← Ana Sayfa</Link>
        </div>
      </div>

      {errorMessage && (
        <div role="alert" style={{ marginTop: "1rem", padding: "0.85rem", background: "#fee2e2", color: "#991b1b", borderRadius: 8 }}>
          {errorMessage}{" "}
          {errorMessage.includes("giriş yapınız") && (
            <Link href="/giris" style={{ fontWeight: 700, color: "#7f1d1d", marginLeft: "0.5rem" }}>
              Giriş Yap →
            </Link>
          )}
        </div>
      )}

      {feedback && (
        <div role="status" style={{ marginTop: "1rem", padding: "0.85rem", background: "#dcfce7", color: "#166534", borderRadius: 8 }}>
          {feedback}
        </div>
      )}

      <div style={{ marginTop: "1.5rem" }}>
        {loading ? (
          <p>Ödeme kayıtları yükleniyor...</p>
        ) : items.length === 0 ? (
          <div style={{ padding: "1.5rem", border: "1px solid #e5e7eb", borderRadius: 8, background: "#f9fafb" }}>
            Henüz kayıtlı bir kapora ödemeniz bulunmuyor.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {items.map((item) => (
              <article
                key={item.bookingId}
                style={{ border: "1px solid #d1d5db", borderRadius: 10, padding: "1.15rem", background: "#ffffff" }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
                      {item.pitchName} <span style={{ fontWeight: 400, color: "#6b7280" }}>— {item.tenantName} ({item.branchName})</span>
                    </h2>
                    <div style={{ marginTop: "0.3rem", fontSize: "0.92rem", color: "#1f2937" }}>
                      📅 {item.businessDate} • ⏰ {item.localStartTime} – {item.localEndTime}
                    </div>
                    <div style={{ marginTop: "0.25rem", fontSize: "0.9rem", color: "#374151" }}>
                      Toplam: <strong>{kurusToTlString(item.totalPriceInCents)}</strong> • Kapora:{" "}
                      <strong>{kurusToTlString(item.depositPriceInCents)}</strong> • Sahada Kalan:{" "}
                      <strong>{kurusToTlString(item.remainingBalanceInCents)}</strong>
                    </div>
                    {item.deposit?.receiptNumber && (
                      <div style={{ marginTop: "0.25rem", fontSize: "0.86rem", color: "#166534" }}>
                        🧾 Makbuz No: <code>{item.deposit.receiptNumber}</code>
                        {item.deposit.paidAt
                          ? ` • Ödeme: ${new Date(item.deposit.paidAt).toLocaleString("tr-TR", {
                              timeZone: "Europe/Istanbul",
                            })}`
                          : ""}
                      </div>
                    )}
                    {item.deposit?.refundedAt && (
                      <div style={{ marginTop: "0.25rem", fontSize: "0.86rem", color: "#92400e" }}>
                        ↩ İade Edildi: {kurusToTlString(item.deposit.refundAmountInCents)} (
                        {item.deposit.refundReason})
                      </div>
                    )}
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 700, fontSize: "0.88rem" }}>
                      {item.deposit?.statusLabel ?? "Ödeme Kaydı"}
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "#6b7280" }}>
                      Rezervasyon: {item.bookingStatusLabel}
                    </div>
                  </div>
                </div>

                {item.canRefund && (
                  <div style={{ marginTop: "0.85rem", paddingTop: "0.75rem", borderTop: "1px solid #f3f4f6", display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                    <input
                      type="text"
                      minLength={5}
                      maxLength={300}
                      placeholder="İade ve iptal gerekçeniz (en az 5 karakter)"
                      value={refundReasonByBooking[item.bookingId] ?? ""}
                      onChange={(e) =>
                        setRefundReasonByBooking((prev) => ({
                          ...prev,
                          [item.bookingId]: e.target.value,
                        }))
                      }
                      style={{ flex: "1 1 240px", padding: "0.45rem", borderRadius: 6, border: "1px solid #d1d5db" }}
                    />
                    <button
                      type="button"
                      disabled={submittingId === item.bookingId}
                      onClick={() => void handleRefund(item.bookingId)}
                      style={{
                        padding: "0.45rem 0.9rem",
                        background: "#92400e",
                        color: "#ffffff",
                        border: "none",
                        borderRadius: 6,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Kapora İadesi İste & İptal Et
                    </button>
                  </div>
                )}

                {item.attempts.length > 0 && (
                  <details style={{ marginTop: "0.7rem", fontSize: "0.82rem", color: "#4b5563" }}>
                    <summary style={{ cursor: "pointer" }}>
                      Ödeme Denemeleri ({item.attempts.length})
                    </summary>
                    <ul style={{ margin: "0.35rem 0 0", paddingLeft: "1.1rem" }}>
                      {item.attempts.map((a) => (
                        <li key={a.id}>
                          {new Date(a.createdAt).toLocaleString("tr-TR", {
                            timeZone: "Europe/Istanbul",
                          })}{" "}
                          — [{a.provider}] <strong>{a.statusLabel}</strong>
                          {a.providerTxId ? ` (${a.providerTxId})` : ""}
                          {a.errorMessage ? ` — ${a.errorMessage}` : ""}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
