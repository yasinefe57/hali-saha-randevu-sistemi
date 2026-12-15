"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { kurusToTlString } from "@halisaha/shared";

interface CustomerBookingItem {
  id: string;
  tenantName: string;
  tenantSlug: string;
  branchName: string;
  pitchName: string;
  businessDate: string;
  localStartTime: string;
  localEndTime: string;
  status:
    | "HOLD"
    | "DEPOSIT_PENDING"
    | "CONFIRMED"
    | "CANCELLED"
    | "EXPIRED"
    | "COMPLETED"
    | "NO_SHOW";
  statusLabel: string;
  totalPriceInCents: number;
  depositPriceInCents: number;
  notes: string | null;
  cancellationReason: string | null;
  cancelledAt: string | null;
  holdExpiresAt: string | null;
  depositExpiresAt: string | null;
  canCancel: boolean;
  cancellationDeadlineYmd: string;
  cancellationBlockedReason: string | null;
  createdAt: string;
}

interface BookingEventItem {
  id: string;
  fromStatus: string;
  fromStatusLabel: string;
  toStatus: string;
  toStatusLabel: string;
  reason: string;
  createdAt: string;
}

interface CustomerOfferItem {
  id: string;
  bookingId: string | null;
  expiresAt: string;
  status: "PENDING" | "ACCEPTED" | "EXPIRED" | "REJECTED";
  statusLabel: string;
  canRespond: boolean;
  rejectionReason: string | null;
}

interface CustomerWaitlistItem {
  id: string;
  tenantName: string;
  branchName: string;
  pitchName: string;
  businessDate: string;
  localStartTime: string;
  localEndTime: string;
  queuePosition: number;
  activePosition: number | null;
  totalActiveInQueue: number;
  maxQueueCapacity: number;
  status: "WAITING" | "OFFERED" | "ACCEPTED" | "EXPIRED" | "CANCELLED";
  statusLabel: string;
  statusReason: string | null;
  canCancel: boolean;
  latestOffer: CustomerOfferItem | null;
  createdAt: string;
}

interface CustomerNotificationItem {
  id: string;
  type: string;
  title: string;
  content: string;
  isRead: boolean;
  createdAt: string;
}

export default function CustomerBookingsPage() {
  const router = useRouter();
  const [scope, setScope] = useState<"active" | "history" | "all">("active");
  const [bookings, setBookings] = useState<CustomerBookingItem[]>([]);
  const [waitlistEntries, setWaitlistEntries] = useState<CustomerWaitlistItem[]>([]);
  const [notifications, setNotifications] = useState<CustomerNotificationItem[]>([]);
  const [selectedEventsByBooking, setSelectedEventsByBooking] = useState<
    Record<string, BookingEventItem[]>
  >({});
  const [cancelReasonByBooking, setCancelReasonByBooking] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [bookingsRes, waitlistRes] = await Promise.all([
        fetch(`/api/bookings?scope=${scope}`),
        fetch(`/api/waitlist?scope=all`),
      ]);
      const json = (await bookingsRes.json()) as {
        data?: { bookings?: CustomerBookingItem[] };
        error?: { message?: string };
      };
      if (!bookingsRes.ok) {
        setErrorMessage(
          bookingsRes.status === 401
            ? "Rezervasyonlarınızı görüntülemek için lütfen müşteri hesabınızla giriş yapınız."
            : (json.error?.message ?? "Rezervasyonlar alınamadı.")
        );
        return;
      }
      setBookings(json.data?.bookings ?? []);

      if (waitlistRes.ok) {
        const wlJson = (await waitlistRes.json()) as {
          data?: {
            entries?: CustomerWaitlistItem[];
            notifications?: CustomerNotificationItem[];
          };
        };
        setWaitlistEntries(wlJson.data?.entries ?? []);
        setNotifications(wlJson.data?.notifications ?? []);
      }
    } catch {
      setErrorMessage("Rezervasyon listesi yüklenirken bağlantı hatası oluştu.");
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  async function handleConfirmHold(bookingId: string) {
    setErrorMessage(null);
    setFeedback(null);
    setSubmittingId(bookingId);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/confirm-hold`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMessage(json.error?.message ?? "Rezervasyon onaylanamadı.");
      } else {
        setFeedback("Rezervasyonunuz kapora bekleyen (Revize) durumuna geçirildi.");
      }
      await loadBookings();
    } catch {
      setErrorMessage("İşlem sırasında hata oluştu.");
    } finally {
      setSubmittingId(null);
    }
  }

  async function handleReleaseHold(bookingId: string) {
    setErrorMessage(null);
    setFeedback(null);
    setSubmittingId(bookingId);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/release`, {
        method: "POST",
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMessage(json.error?.message ?? "Kilit serbest bırakılamadı.");
      } else {
        setFeedback("Geçici slot kilidi serbest bırakıldı.");
      }
      await loadBookings();
    } catch {
      setErrorMessage("İşlem sırasında hata oluştu.");
    } finally {
      setSubmittingId(null);
    }
  }

  async function handleAcceptOffer(offerId: string) {
    setErrorMessage(null);
    setFeedback(null);
    setSubmittingId(offerId);
    try {
      const acceptRes = await fetch(`/api/waitlist/offers/${encodeURIComponent(offerId)}/accept`, {
        method: "POST",
      });
      const acceptJson = (await acceptRes.json()) as {
        data?: { bookingId?: string };
        error?: { message?: string };
      };
      if (!acceptRes.ok || !acceptJson.data?.bookingId) {
        setErrorMessage(acceptJson.error?.message ?? "Teklif kabul edilemedi.");
        await loadBookings();
        return;
      }

      // Teklif kabul edildiğinde doğrudan güvenli Hosted Checkout kapora ödeme adımına yönlendir
      const payRes = await fetch("/api/payments/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: acceptJson.data.bookingId }),
      });
      const payJson = (await payRes.json()) as {
        data?: { checkoutUrl?: string };
        error?: { message?: string };
      };
      if (payRes.ok && payJson.data?.checkoutUrl) {
        router.push(payJson.data.checkoutUrl);
        return;
      }

      setFeedback("Teklif kabul edildi! Rezervasyonunuz kapora ödeme aşamasına geçirildi.");
      await loadBookings();
    } catch {
      setErrorMessage("Teklif kabul edilirken bağlantı hatası oluştu.");
    } finally {
      setSubmittingId(null);
    }
  }

  async function handleRejectOffer(offerId: string) {
    setErrorMessage(null);
    setFeedback(null);
    setSubmittingId(offerId);
    try {
      const res = await fetch(`/api/waitlist/offers/${encodeURIComponent(offerId)}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Müşteri teklifi reddetti" }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMessage(json.error?.message ?? "Teklif reddedilemedi.");
      } else {
        setFeedback("Teklif reddedildi ve slot sıradaki takıma devredildi.");
      }
      await loadBookings();
    } catch {
      setErrorMessage("Teklif reddedilirken hata oluştu.");
    } finally {
      setSubmittingId(null);
    }
  }

  async function handleCancelWaitlist(entryId: string) {
    setErrorMessage(null);
    setFeedback(null);
    setSubmittingId(entryId);
    try {
      const res = await fetch(`/api/waitlist/${encodeURIComponent(entryId)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMessage(json.error?.message ?? "Bekleme talebi iptal edilemedi.");
      } else {
        setFeedback("Bekleme listesinden ayrıldınız.");
      }
      await loadBookings();
    } catch {
      setErrorMessage("İşlem sırasında hata oluştu.");
    } finally {
      setSubmittingId(null);
    }
  }

  async function handleMarkNotificationRead(notificationId: string) {
    await fetch(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: "POST",
    });
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n))
    );
  }

  async function handleCancelBooking(bookingId: string) {
    setErrorMessage(null);
    setFeedback(null);
    setSubmittingId(bookingId);
    const customReason = cancelReasonByBooking[bookingId]?.trim();

    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(customReason ? { reason: customReason } : {}),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMessage(json.error?.message ?? "Rezervasyon iptal edilemedi.");
      } else {
        setFeedback("Rezervasyonunuz başarıyla iptal edildi ve slot serbest bırakıldı.");
      }
      await loadBookings();
    } catch {
      setErrorMessage("İptal isteği sırasında bağlantı hatası oluştu.");
    } finally {
      setSubmittingId(null);
    }
  }

  async function handleStartDepositPayment(bookingId: string) {
    setErrorMessage(null);
    setFeedback(null);
    setSubmittingId(bookingId);
    try {
      const res = await fetch("/api/payments/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId }),
      });
      const json = (await res.json()) as {
        data?: { checkoutUrl?: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.data?.checkoutUrl) {
        setErrorMessage(json.error?.message ?? "Kapora ödeme oturumu başlatılamadı.");
        await loadBookings();
        return;
      }
      router.push(json.data.checkoutUrl);
    } catch {
      setErrorMessage("Ödeme başlatılırken bağlantı hatası oluştu.");
    } finally {
      setSubmittingId(null);
    }
  }

  async function handleToggleDetail(bookingId: string) {
    if (selectedEventsByBooking[bookingId]) {
      setSelectedEventsByBooking((prev) => {
        const copy = { ...prev };
        delete copy[bookingId];
        return copy;
      });
      return;
    }

    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}`);
      const json = (await res.json()) as {
        data?: { events?: BookingEventItem[] };
        error?: { message?: string };
      };
      if (!res.ok) {
        setErrorMessage(json.error?.message ?? "Denetim geçmişi alınamadı.");
        return;
      }
      setSelectedEventsByBooking((prev) => ({
        ...prev,
        [bookingId]: json.data?.events ?? [],
      }));
    } catch {
      setErrorMessage("Denetim geçmişi yüklenemedi.");
    }
  }

  return (
    <main style={{ maxWidth: 960, margin: "2rem auto", padding: "0 1.25rem", fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h1 style={{ margin: 0 }}>Rezervasyonlarım ve Geçmişim</h1>
          <p style={{ color: "#4b5563", margin: "0.35rem 0 0" }}>
            Aktif randevularınızı, kapora durumunu, iptal koşullarını ve değiştirilemez durum geçmişini inceleyin.
          </p>
        </div>
        <div style={{ display: "flex", gap: "1rem" }}>
          <Link href="/odemelerim">💳 Ödemelerim & Makbuzlar</Link>
          <Link href="/sahalar">+ Yeni Rezervasyon</Link>
          <Link href="/">← Ana Sayfa</Link>
        </div>
      </div>

      <div style={{ display: "flex", gap: "0.6rem", margin: "1.25rem 0", flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => setScope("active")}
          style={{
            padding: "0.5rem 1rem",
            fontWeight: scope === "active" ? 700 : 400,
            background: scope === "active" ? "#111827" : "#ffffff",
            color: scope === "active" ? "#ffffff" : "#111827",
            border: "1px solid #111827",
            borderRadius: 6,
            cursor: "pointer",
          }}
        >
          Aktif & Yaklaşanlar
        </button>
        <button
          type="button"
          onClick={() => setScope("history")}
          style={{
            padding: "0.5rem 1rem",
            fontWeight: scope === "history" ? 700 : 400,
            background: scope === "history" ? "#111827" : "#ffffff",
            color: scope === "history" ? "#ffffff" : "#111827",
            border: "1px solid #111827",
            borderRadius: 6,
            cursor: "pointer",
          }}
        >
          Geçmiş / İptal / Süresi Dolanlar
        </button>
        <button
          type="button"
          onClick={() => setScope("all")}
          style={{
            padding: "0.5rem 1rem",
            fontWeight: scope === "all" ? 700 : 400,
            background: scope === "all" ? "#111827" : "#ffffff",
            color: scope === "all" ? "#ffffff" : "#111827",
            border: "1px solid #111827",
            borderRadius: 6,
            cursor: "pointer",
          }}
        >
          Tümü
        </button>
      </div>

      {errorMessage && (
        <div role="alert" style={{ padding: "0.8rem 1rem", background: "#fee2e2", color: "#991b1b", borderRadius: 8, marginBottom: "1rem" }}>
          {errorMessage}{" "}
          {errorMessage.includes("giriş yapınız") && (
            <Link href="/giris" style={{ fontWeight: 700, color: "#7f1d1d", marginLeft: "0.5rem" }}>
              Giriş Yap →
            </Link>
          )}
        </div>
      )}

      {feedback && (
        <div role="status" style={{ padding: "0.8rem 1rem", background: "#dcfce7", color: "#166534", borderRadius: 8, marginBottom: "1rem" }}>
          {feedback}
        </div>
      )}

      {loading ? (
        <p>Rezervasyonlar yükleniyor...</p>
      ) : bookings.length === 0 ? (
        <div style={{ padding: "1.5rem", border: "1px solid #e5e7eb", borderRadius: 8, background: "#f9fafb" }}>
          <p style={{ margin: 0 }}>Bu görünümde kayıtlı rezervasyonunuz bulunmuyor.</p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {bookings.map((b) => {
            const events = selectedEventsByBooking[b.id];
            const isActiveState =
              b.status === "HOLD" || b.status === "DEPOSIT_PENDING" || b.status === "CONFIRMED";

            return (
              <article
                key={b.id}
                style={{
                  border: "1px solid #d1d5db",
                  borderRadius: 10,
                  padding: "1.15rem",
                  background: "#ffffff",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: "1.1rem" }}>
                      {b.pitchName} <span style={{ fontWeight: 400, color: "#6b7280" }}>— {b.tenantName} ({b.branchName})</span>
                    </h2>
                    <div style={{ marginTop: "0.35rem", color: "#1f2937", fontSize: "0.95rem" }}>
                      📅 Futbol Günü: <strong>{b.businessDate}</strong> • ⏰ Saat:{" "}
                      <strong>
                        {b.localStartTime} – {b.localEndTime}
                      </strong>
                    </div>
                    <div style={{ marginTop: "0.25rem", fontSize: "0.9rem", color: "#374151" }}>
                      Toplam Ücret: <strong>{kurusToTlString(b.totalPriceInCents)}</strong> • Kapora:{" "}
                      <strong>{kurusToTlString(b.depositPriceInCents)}</strong>
                    </div>
                    {b.notes && (
                      <div style={{ marginTop: "0.25rem", fontSize: "0.85rem", color: "#4b5563" }}>
                        📝 Not: {b.notes}
                      </div>
                    )}
                    {b.cancellationReason && (
                      <div style={{ marginTop: "0.25rem", fontSize: "0.85rem", color: "#991b1b" }}>
                        İptal Nedeni: {b.cancellationReason}
                      </div>
                    )}
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <span
                      style={{
                        display: "inline-block",
                        padding: "0.25rem 0.65rem",
                        borderRadius: 999,
                        fontSize: "0.82rem",
                        fontWeight: 700,
                        background:
                          b.status === "CONFIRMED"
                            ? "#dcfce7"
                            : b.status === "DEPOSIT_PENDING" || b.status === "HOLD"
                              ? "#fef9c3"
                              : "#f3f4f6",
                        color:
                          b.status === "CONFIRMED"
                            ? "#166534"
                            : b.status === "DEPOSIT_PENDING" || b.status === "HOLD"
                              ? "#854d0e"
                              : "#374151",
                      }}
                    >
                      {b.statusLabel}
                    </span>
                    <div style={{ marginTop: "0.4rem", fontSize: "0.78rem", color: "#6b7280" }}>
                      Son İptal Tarihi: {b.cancellationDeadlineYmd} 23:59
                    </div>
                  </div>
                </div>

                {/* HOLD Adımı Aksiyonları */}
                {b.status === "HOLD" && (
                  <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.9rem" }}>
                    <button
                      type="button"
                      disabled={submittingId === b.id}
                      onClick={() => void handleConfirmHold(b.id)}
                      style={{
                        padding: "0.45rem 0.9rem",
                        background: "#166534",
                        color: "#ffffff",
                        border: "none",
                        borderRadius: 6,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Rezervasyonu Tamamla (Revizeye Geç)
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === b.id}
                      onClick={() => void handleReleaseHold(b.id)}
                      style={{
                        padding: "0.45rem 0.85rem",
                        background: "#ffffff",
                        color: "#4b5563",
                        border: "1px solid #d1d5db",
                        borderRadius: 6,
                        cursor: "pointer",
                      }}
                    >
                      Kilidi Serbest Bırak
                    </button>
                  </div>
                )}

                {/* DEPOSIT_PENDING (Revize) Kapora Ödeme Adımı */}
                {b.status === "DEPOSIT_PENDING" && (
                  <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center", marginTop: "0.9rem" }}>
                    <button
                      type="button"
                      disabled={submittingId === b.id}
                      onClick={() => void handleStartDepositPayment(b.id)}
                      style={{
                        padding: "0.5rem 1rem",
                        background: "#1d4ed8",
                        color: "#ffffff",
                        border: "none",
                        borderRadius: 6,
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      💳 Kaporayı Öde ({kurusToTlString(b.depositPriceInCents)})
                    </button>
                    {b.depositExpiresAt && (
                      <span style={{ fontSize: "0.82rem", color: "#92400e" }}>
                        Son Ödeme:{" "}
                        {new Date(b.depositExpiresAt).toLocaleTimeString("tr-TR", {
                          timeZone: "Europe/Istanbul",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    )}
                  </div>
                )}

                {b.status === "CONFIRMED" && (
                  <div style={{ marginTop: "0.75rem" }}>
                    <Link
                      href={`/odeme/sonuc?bookingId=${encodeURIComponent(b.id)}`}
                      style={{ fontSize: "0.86rem", fontWeight: 600, color: "#166534" }}
                    >
                      🧾 Ödeme Makbuzunu Görüntüle →
                    </Link>
                  </div>
                )}

                {/* İptal Kuralı ve Butonu */}
                {isActiveState && (
                  <div style={{ marginTop: "0.9rem", paddingTop: "0.75rem", borderTop: "1px solid #f3f4f6" }}>
                    {b.canCancel ? (
                      <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
                        <input
                          type="text"
                          maxLength={300}
                          placeholder="İptal nedeni (isteğe bağlı, örn: Takım kadrosu tamamlanamadı)"
                          value={cancelReasonByBooking[b.id] ?? ""}
                          onChange={(e) =>
                            setCancelReasonByBooking((prev) => ({
                              ...prev,
                              [b.id]: e.target.value,
                            }))
                          }
                          style={{ flex: "1 1 240px", padding: "0.45rem", borderRadius: 6, border: "1px solid #d1d5db" }}
                        />
                        <button
                          type="button"
                          disabled={submittingId === b.id}
                          onClick={() => void handleCancelBooking(b.id)}
                          style={{
                            padding: "0.45rem 0.95rem",
                            background: "#991b1b",
                            color: "#ffffff",
                            border: "none",
                            borderRadius: 6,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Rezervasyonu İptal Et
                        </button>
                      </div>
                    ) : (
                      <div style={{ fontSize: "0.85rem", color: "#991b1b", background: "#fef2f2", padding: "0.5rem 0.75rem", borderRadius: 6 }}>
                        🚫 {b.cancellationBlockedReason ?? "Maç gününde iptal işlemi kapalıdır."}
                      </div>
                    )}
                  </div>
                )}

                {/* Denetim Geçmişi (BookingEvent) Görünümü */}
                <div style={{ marginTop: "0.75rem" }}>
                  <button
                    type="button"
                    onClick={() => void handleToggleDetail(b.id)}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      color: "#2563eb",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {events ? "▲ Durum Geçmişini Gizle" : "▼ Durum Geçmişini Göster (Denetim Kaydı)"}
                  </button>

                  {events && (
                    <ul
                      style={{
                        marginTop: "0.5rem",
                        paddingLeft: "1.1rem",
                        fontSize: "0.84rem",
                        color: "#374151",
                      }}
                    >
                      {events.map((ev) => (
                        <li key={ev.id} style={{ marginBottom: "0.3rem" }}>
                          <strong>{new Date(ev.createdAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}</strong>:{" "}
                          {ev.fromStatus === ev.toStatus
                            ? `${ev.toStatusLabel} oluşturuldu`
                            : `${ev.fromStatusLabel} → ${ev.toStatusLabel}`}{" "}
                          — <em>{ev.reason}</em>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Bekleme Listesi Taleplerim & Aktif Teklifler */}
      <section style={{ marginTop: "2.25rem", borderTop: "1px solid #e5e7eb", paddingTop: "1.5rem" }}>
        <h2 style={{ margin: "0 0 0.75rem" }}>
          Bekleme Listesi &amp; Yedek Tekliflerim ({waitlistEntries.length})
        </h2>
        {waitlistEntries.length === 0 ? (
          <p style={{ color: "#6b7280", fontSize: "0.92rem" }}>
            Aktif veya geçmiş bekleme listesi talebiniz bulunmamaktadır. Kapora bekleyen (Revize) bir
            slot için <Link href="/sahalar">Sahalar</Link> sayfasından yedek sıraya girebilirsiniz.
          </p>
        ) : (
          <div style={{ display: "grid", gap: "0.85rem" }}>
            {waitlistEntries.map((entry) => (
              <article
                key={entry.id}
                style={{
                  border:
                    entry.latestOffer?.canRespond ? "2px solid #d97706" : "1px solid #d1d5db",
                  background: entry.latestOffer?.canRespond ? "#fffbeb" : "#ffffff",
                  borderRadius: 10,
                  padding: "1rem",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                  <div>
                    <strong>
                      {entry.tenantName} — {entry.pitchName} ({entry.branchName})
                    </strong>
                    <div style={{ fontSize: "0.9rem", color: "#374151", marginTop: "0.2rem" }}>
                      📅 {entry.businessDate} • ⏰ {entry.localStartTime} – {entry.localEndTime}
                    </div>
                    <div style={{ fontSize: "0.85rem", color: "#4b5563", marginTop: "0.2rem" }}>
                      Kayıt Sırası: #{entry.queuePosition}
                      {entry.activePosition !== null
                        ? ` • Güncel Aktif Sıranız: #${entry.activePosition} / ${entry.totalActiveInQueue}`
                        : ""}
                    </div>
                    {entry.statusReason && (
                      <div style={{ fontSize: "0.82rem", color: "#6b7280", marginTop: "0.2rem" }}>
                        {entry.statusReason}
                      </div>
                    )}
                  </div>
                  <span
                    style={{
                      alignSelf: "flex-start",
                      padding: "0.2rem 0.6rem",
                      borderRadius: 6,
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      background:
                        entry.status === "OFFERED"
                          ? "#fef3c7"
                          : entry.status === "ACCEPTED"
                            ? "#dcfce7"
                            : "#f3f4f6",
                      color:
                        entry.status === "OFFERED"
                          ? "#92400e"
                          : entry.status === "ACCEPTED"
                            ? "#166534"
                            : "#374151",
                    }}
                  >
                    {entry.statusLabel}
                  </span>
                </div>

                {entry.latestOffer && (
                  <div
                    style={{
                      marginTop: "0.7rem",
                      padding: "0.65rem 0.85rem",
                      background: "#ffffff",
                      border: "1px solid #fcd34d",
                      borderRadius: 8,
                      fontSize: "0.88rem",
                    }}
                  >
                    <div>
                      <strong>Teklif Durumu:</strong> {entry.latestOffer.statusLabel} •{" "}
                      <strong>Son Yanıt/Ödeme Tarihi:</strong>{" "}
                      {new Date(entry.latestOffer.expiresAt).toLocaleString("tr-TR", {
                        timeZone: "Europe/Istanbul",
                      })}
                    </div>
                    {entry.latestOffer.canRespond && (
                      <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
                        <button
                          type="button"
                          disabled={submittingId === entry.latestOffer.id}
                          onClick={() => void handleAcceptOffer(entry.latestOffer!.id)}
                          style={{
                            padding: "0.45rem 0.9rem",
                            background: "#166534",
                            color: "#ffffff",
                            border: "none",
                            borderRadius: 6,
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          Teklifi Kabul Et &amp; Kapora Öde
                        </button>
                        <button
                          type="button"
                          disabled={submittingId === entry.latestOffer.id}
                          onClick={() => void handleRejectOffer(entry.latestOffer!.id)}
                          style={{
                            padding: "0.45rem 0.9rem",
                            background: "#ffffff",
                            color: "#991b1b",
                            border: "1px solid #fca5a5",
                            borderRadius: 6,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Teklifi Reddet
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {entry.canCancel && (
                  <div style={{ marginTop: "0.65rem" }}>
                    <button
                      type="button"
                      disabled={submittingId === entry.id}
                      onClick={() => void handleCancelWaitlist(entry.id)}
                      style={{
                        padding: "0.35rem 0.75rem",
                        background: "#ffffff",
                        color: "#374151",
                        border: "1px solid #d1d5db",
                        borderRadius: 6,
                        fontSize: "0.84rem",
                        cursor: "pointer",
                      }}
                    >
                      Sıradan Çık
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Bildirimler */}
      <section style={{ marginTop: "2rem", borderTop: "1px solid #e5e7eb", paddingTop: "1.5rem" }}>
        <h2 style={{ margin: "0 0 0.75rem" }}>
          Bildirimlerim ({notifications.filter((n) => !n.isRead).length} okunmamış)
        </h2>
        {notifications.length === 0 ? (
          <p style={{ color: "#6b7280", fontSize: "0.9rem" }}>Henüz bildiriminiz bulunmuyor.</p>
        ) : (
          <div style={{ display: "grid", gap: "0.6rem" }}>
            {notifications.map((n) => (
              <div
                key={n.id}
                style={{
                  border: "1px solid #e5e7eb",
                  background: n.isRead ? "#f9fafb" : "#eff6ff",
                  borderRadius: 8,
                  padding: "0.75rem 0.9rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: "0.75rem",
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>{n.title}</div>
                  <div style={{ fontSize: "0.86rem", color: "#374151", marginTop: "0.2rem" }}>
                    {n.content}
                  </div>
                  <div style={{ fontSize: "0.76rem", color: "#6b7280", marginTop: "0.25rem" }}>
                    {new Date(n.createdAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}
                  </div>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => void handleMarkNotificationRead(n.id)}
                    style={{
                      padding: "0.3rem 0.6rem",
                      fontSize: "0.78rem",
                      background: "#ffffff",
                      border: "1px solid #bfdbfe",
                      borderRadius: 6,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Okundu
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
