"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { kurusToTlString } from "@halisaha/shared";
import {
  Badge,
  Button,
  CalendarIcon,
  Card,
  CardSkeleton,
  ClockIcon,
  EmptyState,
  PitchIcon,
  TicketIcon,
  UsersIcon,
  WalletIcon,
} from "@/components/ui";
import { useToast } from "@/components/providers";
import { MatchTicketModal } from "@/components/match/MatchTicketModal";
import type { MatchTicketData } from "@/components/match/MatchTicketModal";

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

function bookingBadgeVariant(status: CustomerBookingItem["status"]) {
  if (status === "CONFIRMED" || status === "COMPLETED") return "emerald" as const;
  if (status === "DEPOSIT_PENDING" || status === "HOLD") return "amber" as const;
  if (status === "CANCELLED" || status === "NO_SHOW") return "danger" as const;
  return "neutral" as const;
}

export default function CustomerBookingsPage() {
  const router = useRouter();
  const toast = useToast();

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

  // Digital QR Ticket Modal state
  const [ticketBooking, setTicketBooking] = useState<MatchTicketData | null>(null);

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
        const msg = json.error?.message ?? "Rezervasyon onaylanamadı.";
        setErrorMessage(msg);
        toast.error("İşlem başarısız", msg);
      } else {
        setFeedback("Rezervasyonunuz kapora bekleyen (Revize) durumuna geçirildi.");
        toast.success("Revize durumuna geçildi", "Şimdi kapora ödemesini tamamlayabilirsiniz.");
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
        const msg = json.error?.message ?? "Kilit serbest bırakılamadı.";
        setErrorMessage(msg);
        toast.error("İşlem başarısız", msg);
      } else {
        setFeedback("Geçici slot kilidi serbest bırakıldı.");
        toast.info("Slot kilidi bırakıldı");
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
        const msg = acceptJson.error?.message ?? "Teklif kabul edilemedi.";
        setErrorMessage(msg);
        toast.error("Teklif kabul edilemedi", msg);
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
      toast.success("Teklif kabul edildi", "Kapora ödeme aşamasına geçildi.");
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
        toast.info("Teklif reddedildi", "Slot sıradaki takıma devredildi.");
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
        toast.info("Bekleme listesinden ayrıldınız");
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
        const msg = json.error?.message ?? "Rezervasyon iptal edilemedi.";
        setErrorMessage(msg);
        toast.error("İptal edilemedi", msg);
      } else {
        setFeedback("Rezervasyonunuz başarıyla iptal edildi ve slot serbest bırakıldı.");
        toast.success("Rezervasyon iptal edildi", "Slot serbest bırakıldı.");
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
        const msg = json.error?.message ?? "Kapora ödeme oturumu başlatılamadı.";
        setErrorMessage(msg);
        toast.error("Ödeme başlatılamadı", msg);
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

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <main className="page-shell">
      {/* Page Header */}
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <div>
          <div className="section-eyebrow">Maçlarım &amp; Dijital Giriş</div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.7rem, 3vw, 2.3rem)" }}>
            Rezervasyonlarım &amp; QR Biletler
          </h1>
          <p className="section-desc">
            Onaylı maçlarınızın QR check-in biletlerini açın, kapora ödemelerini tamamlayın,
            kadro ve Alman usulü kısayollarına ulaşın.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <Link href="/odemelerim" className="btn btn-secondary btn-sm">
            <WalletIcon size={15} />
            Ödemelerim
          </Link>
          <Link href="/sahalar" className="btn btn-primary btn-sm">
            + Yeni Rezervasyon
          </Link>
        </div>
      </div>

      {/* Scope Tabs */}
      <div style={{ marginBottom: "1.35rem" }}>
        <div className="segmented-tabs" role="tablist" aria-label="Rezervasyon filtresi">
          <button
            type="button"
            role="tab"
            aria-selected={scope === "active"}
            className={`segmented-tab ${scope === "active" ? "segmented-tab-active" : ""}`}
            onClick={() => setScope("active")}
          >
            Aktif &amp; Yaklaşanlar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scope === "history"}
            className={`segmented-tab ${scope === "history" ? "segmented-tab-active" : ""}`}
            onClick={() => setScope("history")}
          >
            Geçmiş / İptal / Süresi Dolanlar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scope === "all"}
            className={`segmented-tab ${scope === "all" ? "segmented-tab-active" : ""}`}
            onClick={() => setScope("all")}
          >
            Tümü
          </button>
        </div>
      </div>

      {/* Feedback Alerts */}
      {errorMessage && (
        <div role="alert" className="alert-error">
          {errorMessage}{" "}
          {errorMessage.includes("giriş yapınız") && (
            <Link href="/giris" style={{ fontWeight: 700, textDecoration: "underline", marginLeft: "0.4rem" }}>
              Giriş Yap →
            </Link>
          )}
        </div>
      )}

      {feedback && (
        <div role="status" className="alert-success">
          {feedback}
        </div>
      )}

      {/* Bookings List */}
      {loading ? (
        <div style={{ display: "grid", gap: "1rem" }}>
          <CardSkeleton lines={3} />
          <CardSkeleton lines={3} />
        </div>
      ) : bookings.length === 0 ? (
        <EmptyState
          icon={<TicketIcon size={26} />}
          title="Bu görünümde kayıtlı rezervasyonunuz bulunmuyor"
          description="Canlı ısı haritasından uygun bir saha ve saat seçerek saniyeler içinde maçınızı kilitleyebilirsiniz."
          action={
            <Link href="/sahalar" className="btn btn-primary btn-sm">
              Sahaları Keşfet
            </Link>
          }
        />
      ) : (
        <div style={{ display: "grid", gap: "1.1rem" }}>
          {bookings.map((b) => {
            const events = selectedEventsByBooking[b.id];
            const isActiveState =
              b.status === "HOLD" || b.status === "DEPOSIT_PENDING" || b.status === "CONFIRMED";

            return (
              <Card
                key={b.id}
                variant={b.status === "CONFIRMED" ? "highlight" : "bento"}
                padding="lg"
              >
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem" }}>
                  <div style={{ flex: "1 1 320px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
                      <h2 style={{ margin: 0, fontSize: "1.18rem" }}>{b.pitchName}</h2>
                      <Badge variant={bookingBadgeVariant(b.status)} dot={b.status === "CONFIRMED"}>
                        {b.statusLabel}
                      </Badge>
                    </div>
                    <div style={{ fontSize: "0.88rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>
                      {b.tenantName} · {b.branchName}
                    </div>

                    <div
                      className="tabular-nums"
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "0.85rem",
                        marginTop: "0.75rem",
                        fontSize: "0.92rem",
                        color: "var(--text)",
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                        <CalendarIcon size={15} style={{ color: "var(--primary-bright)" }} />
                        <strong>{b.businessDate}</strong>
                      </span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                        <ClockIcon size={15} style={{ color: "var(--primary-bright)" }} />
                        <strong>
                          {b.localStartTime} – {b.localEndTime}
                        </strong>
                      </span>
                    </div>

                    <div className="tabular-nums" style={{ marginTop: "0.45rem", fontSize: "0.88rem", color: "var(--text-secondary)" }}>
                      Toplam Ücret: <strong style={{ color: "var(--text-strong)" }}>{kurusToTlString(b.totalPriceInCents)}</strong> · Kapora:{" "}
                      <strong style={{ color: "var(--primary-bright)" }}>{kurusToTlString(b.depositPriceInCents)}</strong>
                    </div>

                    {b.notes && (
                      <div style={{ marginTop: "0.4rem", fontSize: "0.84rem", color: "var(--text-muted)" }}>
                        📝 Not: {b.notes}
                      </div>
                    )}
                    {b.cancellationReason && (
                      <div style={{ marginTop: "0.4rem", fontSize: "0.84rem", color: "var(--danger-bright)" }}>
                        İptal Nedeni: {b.cancellationReason}
                      </div>
                    )}
                  </div>

                  <div style={{ textAlign: "right", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "0.5rem" }}>
                    <span className="tabular-nums" style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                      Son İptal: {b.cancellationDeadlineYmd} 23:59
                    </span>

                    {/* QR Ticket Primary Action for Confirmed Bookings */}
                    {b.status === "CONFIRMED" && (
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={<TicketIcon size={15} />}
                        onClick={() =>
                          setTicketBooking({
                            id: b.id,
                            tenantName: b.tenantName,
                            branchName: b.branchName,
                            pitchName: b.pitchName,
                            businessDate: b.businessDate,
                            localStartTime: b.localStartTime,
                            localEndTime: b.localEndTime,
                            statusLabel: b.statusLabel,
                            totalPriceInCents: b.totalPriceInCents,
                            depositPriceInCents: b.depositPriceInCents,
                            notes: b.notes,
                          })
                        }
                      >
                        QR Maç Bileti
                      </Button>
                    )}
                  </div>
                </div>

                {/* Confirmed Match Quick Shortcuts: Lineup, Split Pay & Receipt */}
                {b.status === "CONFIRMED" && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "0.6rem",
                      marginTop: "1rem",
                      paddingTop: "0.9rem",
                      borderTop: "1px solid var(--border-subtle)",
                    }}
                  >
                    <Link href="/kadro" className="btn btn-secondary btn-sm">
                      <PitchIcon size={14} />
                      Kadro Kur
                    </Link>
                    <Link href="/kadro?tab=split" className="btn btn-secondary btn-sm">
                      <UsersIcon size={14} />
                      Alman Usulü Bölüş
                    </Link>
                    <Link
                      href={`/odeme/sonuc?bookingId=${encodeURIComponent(b.id)}`}
                      className="btn btn-ghost btn-sm"
                    >
                      🧾 Ödeme Makbuzu →
                    </Link>
                  </div>
                )}

                {/* HOLD Adımı Aksiyonları */}
                {b.status === "HOLD" && (
                  <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "1rem" }}>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={submittingId === b.id}
                      onClick={() => void handleConfirmHold(b.id)}
                    >
                      Rezervasyonu Tamamla (Revizeye Geç)
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={submittingId === b.id}
                      onClick={() => void handleReleaseHold(b.id)}
                    >
                      Kilidi Serbest Bırak
                    </Button>
                  </div>
                )}

                {/* DEPOSIT_PENDING (Revize) Kapora Ödeme Adımı */}
                {b.status === "DEPOSIT_PENDING" && (
                  <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center", marginTop: "1rem" }}>
                    <Button
                      variant="amber"
                      size="sm"
                      loading={submittingId === b.id}
                      onClick={() => void handleStartDepositPayment(b.id)}
                      leftIcon={<WalletIcon size={15} />}
                    >
                      Kaporayı Öde ({kurusToTlString(b.depositPriceInCents)})
                    </Button>
                    {b.depositExpiresAt && (
                      <Badge variant="amber" className="tabular-nums">
                        Son Ödeme:{" "}
                        {new Date(b.depositExpiresAt).toLocaleTimeString("tr-TR", {
                          timeZone: "Europe/Istanbul",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </Badge>
                    )}
                  </div>
                )}

                {/* İptal Kuralı ve Butonu */}
                {isActiveState && (
                  <div style={{ marginTop: "1rem", paddingTop: "0.9rem", borderTop: "1px solid var(--border-subtle)" }}>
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
                          style={{ flex: "1 1 240px", padding: "0.48rem 0.75rem", fontSize: "0.86rem" }}
                        />
                        <Button
                          variant="danger"
                          size="sm"
                          loading={submittingId === b.id}
                          onClick={() => void handleCancelBooking(b.id)}
                        >
                          Rezervasyonu İptal Et
                        </Button>
                      </div>
                    ) : (
                      <div
                        style={{
                          fontSize: "0.84rem",
                          color: "var(--danger-text)",
                          background: "var(--danger-bg)",
                          border: "1px solid rgba(239, 68, 68, 0.3)",
                          padding: "0.55rem 0.85rem",
                          borderRadius: "var(--radius-sm)",
                        }}
                      >
                        🚫 {b.cancellationBlockedReason ?? "Maç gününde iptal işlemi kapalıdır."}
                      </div>
                    )}
                  </div>
                )}

                {/* Denetim Geçmişi (BookingEvent) Görünümü */}
                <div style={{ marginTop: "0.85rem" }}>
                  <button
                    type="button"
                    onClick={() => void handleToggleDetail(b.id)}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      color: "var(--accent-sky-text)",
                      fontSize: "0.84rem",
                      fontWeight: 600,
                    }}
                  >
                    {events ? "▲ Durum Geçmişini Gizle" : "▼ Durum Geçmişini Göster (Denetim Kaydı)"}
                  </button>

                  {events && (
                    <ul
                      style={{
                        marginTop: "0.55rem",
                        paddingLeft: "1.1rem",
                        fontSize: "0.84rem",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {events.map((ev) => (
                        <li key={ev.id} style={{ marginBottom: "0.3rem" }}>
                          <strong className="tabular-nums" style={{ color: "var(--text-strong)" }}>
                            {new Date(ev.createdAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}
                          </strong>
                          :{" "}
                          {ev.fromStatus === ev.toStatus
                            ? `${ev.toStatusLabel} oluşturuldu`
                            : `${ev.fromStatusLabel} → ${ev.toStatusLabel}`}{" "}
                          — <em>{ev.reason}</em>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Bekleme Listesi Taleplerim & Aktif Teklifler */}
      <section className="section-block" aria-labelledby="waitlist-heading">
        <div className="section-header" style={{ marginBottom: "1rem" }}>
          <div>
            <div className="section-eyebrow">Akıllı Yedek Sırası</div>
            <h2 id="waitlist-heading" className="section-title" style={{ fontSize: "1.4rem" }}>
              Bekleme Listesi &amp; Yedek Tekliflerim ({waitlistEntries.length})
            </h2>
          </div>
        </div>

        {waitlistEntries.length === 0 ? (
          <Card>
            <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--text-muted)" }}>
              Aktif veya geçmiş bekleme listesi talebiniz bulunmamaktadır. Kapora bekleyen (Revize) bir
              slot için <Link href="/sahalar">Sahalar</Link> sayfasından yedek sıraya girebilirsiniz.
            </p>
          </Card>
        ) : (
          <div style={{ display: "grid", gap: "0.95rem" }}>
            {waitlistEntries.map((entry) => {
              const canRespond = Boolean(entry.latestOffer?.canRespond);
              return (
                <Card
                  key={entry.id}
                  variant={canRespond ? "highlight" : "glass"}
                  style={
                    canRespond
                      ? { borderColor: "rgba(245, 158, 11, 0.55)" }
                      : undefined
                  }
                >
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
                    <div>
                      <strong style={{ color: "var(--text-strong)", fontSize: "1rem" }}>
                        {entry.tenantName} — {entry.pitchName} ({entry.branchName})
                      </strong>
                      <div className="tabular-nums" style={{ fontSize: "0.88rem", color: "var(--text-secondary)", marginTop: "0.25rem" }}>
                        📅 {entry.businessDate} · ⏰ {entry.localStartTime} – {entry.localEndTime}
                      </div>
                      <div className="tabular-nums" style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                        Kayıt Sırası: #{entry.queuePosition}
                        {entry.activePosition !== null
                          ? ` · Güncel Aktif Sıranız: #${entry.activePosition} / ${entry.totalActiveInQueue}`
                          : ""}
                      </div>
                      {entry.statusReason && (
                        <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                          {entry.statusReason}
                        </div>
                      )}
                    </div>
                    <Badge
                      variant={
                        entry.status === "OFFERED"
                          ? "amber"
                          : entry.status === "ACCEPTED"
                            ? "emerald"
                            : "neutral"
                      }
                      dot={entry.status === "OFFERED"}
                    >
                      {entry.statusLabel}
                    </Badge>
                  </div>

                  {entry.latestOffer && (
                    <div
                      style={{
                        marginTop: "0.85rem",
                        padding: "0.8rem 1rem",
                        background: "var(--surface-solid)",
                        border: "1px solid rgba(245, 158, 11, 0.4)",
                        borderRadius: "var(--radius-sm)",
                        fontSize: "0.88rem",
                      }}
                    >
                      <div className="tabular-nums">
                        <strong>Teklif Durumu:</strong> {entry.latestOffer.statusLabel} ·{" "}
                        <strong>Son Yanıt/Ödeme:</strong>{" "}
                        {new Date(entry.latestOffer.expiresAt).toLocaleString("tr-TR", {
                          timeZone: "Europe/Istanbul",
                        })}
                      </div>
                      {entry.latestOffer.canRespond && (
                        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", marginTop: "0.7rem" }}>
                          <Button
                            variant="primary"
                            size="sm"
                            loading={submittingId === entry.latestOffer.id}
                            onClick={() => void handleAcceptOffer(entry.latestOffer!.id)}
                          >
                            Teklifi Kabul Et &amp; Kapora Öde
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={submittingId === entry.latestOffer.id}
                            onClick={() => void handleRejectOffer(entry.latestOffer!.id)}
                          >
                            Teklifi Reddet
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  {entry.canCancel && (
                    <div style={{ marginTop: "0.75rem" }}>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={submittingId === entry.id}
                        onClick={() => void handleCancelWaitlist(entry.id)}
                      >
                        Sıradan Çık
                      </Button>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Bildirimler */}
      <section className="section-block" aria-labelledby="notifications-heading">
        <div className="section-header" style={{ marginBottom: "1rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", flexWrap: "wrap" }}>
            <h2 id="notifications-heading" className="section-title" style={{ fontSize: "1.4rem" }}>
              Bildirimlerim
            </h2>
            <Badge variant={unreadCount > 0 ? "sky" : "neutral"} className="tabular-nums">
              {unreadCount} okunmamış
            </Badge>
          </div>
        </div>

        {notifications.length === 0 ? (
          <Card>
            <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--text-muted)" }}>
              Henüz bildiriminiz bulunmuyor.
            </p>
          </Card>
        ) : (
          <div style={{ display: "grid", gap: "0.65rem" }}>
            {notifications.map((n) => (
              <Card
                key={n.id}
                padding="sm"
                style={{
                  borderColor: n.isRead ? "var(--border)" : "rgba(56, 189, 248, 0.45)",
                  background: n.isRead ? "var(--surface)" : "var(--accent-sky-soft)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "0.92rem", color: "var(--text-strong)" }}>
                      {n.title}
                    </div>
                    <div style={{ fontSize: "0.86rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
                      {n.content}
                    </div>
                    <div className="tabular-nums" style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>
                      {new Date(n.createdAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}
                    </div>
                  </div>
                  {!n.isRead && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleMarkNotificationRead(n.id)}
                    >
                      Okundu
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Digital QR Match Ticket Modal */}
      <MatchTicketModal
        open={Boolean(ticketBooking)}
        onClose={() => setTicketBooking(null)}
        booking={ticketBooking}
      />
    </main>
  );
}
