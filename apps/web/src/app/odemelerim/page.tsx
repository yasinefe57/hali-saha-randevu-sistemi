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
    <main className="page-shell" style={{ maxWidth: 960 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "1rem",
        }}
      >
        <div>
          <div className="section-eyebrow">Finans & Makbuzlar</div>
          <h1 style={{ margin: "0 0 0.35rem", fontSize: "1.9rem" }}>Ödeme Geçmişim ve Makbuzlar</h1>
          <p style={{ color: "var(--text-muted)", margin: 0, maxWidth: 620 }}>
            Kapora ödemelerinizi, resmi makbuz numaralarınızı, sahada ödenecek kalan bakiyeyi ve iade durumlarını izleyin.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <Link href="/rezervasyonlarim" className="btn btn-secondary">
            Rezervasyonlarım
          </Link>
          <Link href="/sahalar" className="btn btn-primary">
            Sahalar
          </Link>
        </div>
      </div>

      {errorMessage && (
        <div role="alert" className="alert-error" style={{ marginTop: "1.25rem", marginBottom: 0 }}>
          {errorMessage}{" "}
          {errorMessage.includes("giriş yapınız") && (
            <Link href="/giris" style={{ fontWeight: 700, marginLeft: "0.5rem", textDecoration: "underline" }}>
              Giriş Yap →
            </Link>
          )}
        </div>
      )}

      {feedback && (
        <div role="status" className="alert-success" style={{ marginTop: "1.25rem", marginBottom: 0 }}>
          {feedback}
        </div>
      )}

      <div style={{ marginTop: "1.5rem" }}>
        {loading ? (
          <div className="glass-card" style={{ padding: "1.5rem", color: "var(--text-muted)" }}>
            Ödeme kayıtları yükleniyor...
          </div>
        ) : items.length === 0 ? (
          <div className="glass-card" style={{ padding: "2rem", textAlign: "center" }}>
            <p style={{ margin: "0 0 1rem", color: "var(--text-muted)" }}>
              Henüz kayıtlı bir kapora ödemeniz bulunmuyor.
            </p>
            <Link href="/sahalar" className="btn btn-primary">
              Müsait Sahaları Keşfet
            </Link>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {items.map((item) => {
              const isPaid = item.deposit?.status === "SUCCESS";
              const isRefunded = Boolean(item.deposit?.refundedAt);
              return (
                <article
                  key={item.bookingId}
                  className="glass-card"
                  style={{ padding: "1.25rem 1.4rem" }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.85rem" }}>
                    <div>
                      <h2 style={{ margin: 0, fontSize: "1.1rem" }}>
                        {item.pitchName}{" "}
                        <span style={{ fontWeight: 400, color: "var(--text-muted)" }}>
                          — {item.tenantName} ({item.branchName})
                        </span>
                      </h2>
                      <div style={{ marginTop: "0.4rem", fontSize: "0.92rem", color: "var(--text-secondary)" }}>
                        📅 <span className="tabular-nums">{item.businessDate}</span> • ⏰{" "}
                        <span className="tabular-nums">
                          {item.localStartTime} – {item.localEndTime}
                        </span>
                      </div>
                      <div
                        className="tabular-nums"
                        style={{ marginTop: "0.35rem", fontSize: "0.9rem", color: "var(--text-secondary)" }}
                      >
                        Toplam: <strong style={{ color: "var(--text-strong)" }}>{kurusToTlString(item.totalPriceInCents)}</strong> • Kapora:{" "}
                        <strong style={{ color: "var(--primary-bright)" }}>{kurusToTlString(item.depositPriceInCents)}</strong> • Sahada Kalan:{" "}
                        <strong style={{ color: "var(--text-strong)" }}>{kurusToTlString(item.remainingBalanceInCents)}</strong>
                      </div>
                      {item.deposit?.receiptNumber && (
                        <div style={{ marginTop: "0.4rem", fontSize: "0.86rem", color: "var(--success-text)" }}>
                          🧾 Makbuz No: <code className="font-mono">{item.deposit.receiptNumber}</code>
                          {item.deposit.paidAt
                            ? ` • Ödeme: ${new Date(item.deposit.paidAt).toLocaleString("tr-TR", {
                                timeZone: "Europe/Istanbul",
                              })}`
                            : ""}
                        </div>
                      )}
                      {item.deposit?.refundedAt && (
                        <div style={{ marginTop: "0.4rem", fontSize: "0.86rem", color: "var(--accent-amber-text)" }}>
                          ↩ İade Edildi: <span className="tabular-nums">{kurusToTlString(item.deposit.refundAmountInCents)}</span> (
                          {item.deposit.refundReason})
                        </div>
                      )}
                    </div>

                    <div style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "0.35rem" }}>
                      <span
                        className={`ui-badge ${
                          isRefunded
                            ? "ui-badge-amber"
                            : isPaid
                              ? "ui-badge-emerald"
                              : "ui-badge-neutral"
                        }`}
                      >
                        {item.deposit?.statusLabel ?? "Ödeme Kaydı"}
                      </span>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                        Rezervasyon: {item.bookingStatusLabel}
                      </div>
                    </div>
                  </div>

                  {item.canRefund && (
                    <div
                      style={{
                        marginTop: "0.95rem",
                        paddingTop: "0.85rem",
                        borderTop: "1px solid var(--border-subtle)",
                        display: "flex",
                        gap: "0.65rem",
                        flexWrap: "wrap",
                        alignItems: "center",
                      }}
                    >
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
                        style={{ flex: "1 1 240px" }}
                      />
                      <button
                        type="button"
                        disabled={submittingId === item.bookingId}
                        onClick={() => void handleRefund(item.bookingId)}
                        className="btn btn-danger"
                      >
                        Kapora İadesi İste & İptal Et
                      </button>
                    </div>
                  )}

                  {item.attempts.length > 0 && (
                    <details style={{ marginTop: "0.75rem", fontSize: "0.84rem", color: "var(--text-muted)" }}>
                      <summary style={{ cursor: "pointer", fontWeight: 600, color: "var(--text-secondary)" }}>
                        Ödeme Denemeleri ({item.attempts.length})
                      </summary>
                      <ul style={{ margin: "0.45rem 0 0", paddingLeft: "1.1rem", display: "grid", gap: "0.25rem" }}>
                        {item.attempts.map((a) => (
                          <li key={a.id}>
                            {new Date(a.createdAt).toLocaleString("tr-TR", {
                              timeZone: "Europe/Istanbul",
                            })}{" "}
                            — [{a.provider}] <strong style={{ color: "var(--text)" }}>{a.statusLabel}</strong>
                            {a.providerTxId ? ` (${a.providerTxId})` : ""}
                            {a.errorMessage ? ` — ${a.errorMessage}` : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
