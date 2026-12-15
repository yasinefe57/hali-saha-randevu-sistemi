"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { kurusToTlString } from "@halisaha/shared";

interface PublicPitch {
  id: string;
  branchId: string;
  name: string;
  description: string | null;
  dimensions: string | null;
  pitchType: "OUTDOOR_SYNTHETIC" | "INDOOR_SYNTHETIC" | "NATURAL_GRASS";
  capacity: number;
  hasLighting: boolean;
  features: string[];
  photoUrls: string[];
}

interface PublicBranch {
  id: string;
  name: string;
  city: string;
  district: string;
  address: string | null;
  phone: string | null;
}

interface PublicVenueSummary {
  tenant: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    city: string | null;
    district: string | null;
    address: string | null;
    contactPhone: string | null;
    depositType: "PERCENTAGE" | "FIXED";
    depositValue: number;
    holdTimeLimitMinutes?: number;
    depositTimeLimitMinutes?: number;
    offerTimeLimitMinutes?: number;
  };
  branches: PublicBranch[];
  pitches: PublicPitch[];
}

interface SlotItem {
  pitchId: string;
  businessDate: string;
  localStartTime: string;
  localEndTime: string;
  startTimeUtc: string;
  endTimeUtc: string;
  durationMinutes: number;
  crossesMidnight: boolean;
  status: "AVAILABLE" | "OCCUPIED" | "BLACKOUT" | "CLOSED";
  statusLabel: string;
  isBookable: boolean;
  priceInCents: number | null;
  depositPriceInCents: number | null;
  isNightTariff: boolean;
  bookingStatus?: string;
  waitlistEligible?: boolean;
  waitlistCount?: number;
  waitlistMaxCapacity?: number;
}

interface ScheduleDay {
  businessDate: string;
  dayOfWeek: number;
  isDayClosed: boolean;
  openTime: string;
  closeTime: string;
  slots: SlotItem[];
}

interface PitchSchedule {
  pitch: PublicPitch;
  branchName: string;
  days: ScheduleDay[];
}

interface ActiveHoldBooking {
  id: string;
  pitchName: string;
  branchName: string;
  businessDate: string;
  localStartTime: string;
  localEndTime: string;
  status: string;
  statusLabel: string;
  totalPriceInCents: number;
  depositPriceInCents: number;
  holdExpiresAt: string | null;
  depositExpiresAt: string | null;
}

const PITCH_TYPE_LABEL: Record<PublicPitch["pitchType"], string> = {
  OUTDOOR_SYNTHETIC: "Açık Suni Çim",
  INDOOR_SYNTHETIC: "Kapalı Suni Çim",
  NATURAL_GRASS: "Doğal Çim",
};

const SLOT_STYLE: Record<
  SlotItem["status"],
  { bg: string; border: string; badgeBg: string; badgeText: string }
> = {
  AVAILABLE: { bg: "#f0fdf4", border: "#86efac", badgeBg: "#166534", badgeText: "#ffffff" },
  OCCUPIED: { bg: "#fef2f2", border: "#fca5a5", badgeBg: "#991b1b", badgeText: "#ffffff" },
  BLACKOUT: { bg: "#fffbeb", border: "#fcd34d", badgeBg: "#92400e", badgeText: "#ffffff" },
  CLOSED: { bg: "#f3f4f6", border: "#d1d5db", badgeBg: "#4b5563", badgeText: "#ffffff" },
};

function currentIstanbulBusinessDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = get("hour");
  const hour = rawHour === 24 ? 0 : rawHour;

  const dt = new Date(Date.UTC(year, month - 1, day + (hour < 5 ? -1 : 0)));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate()
  ).padStart(2, "0")}`;
}

function isNextDayCloseTime(hhmm: string): boolean {
  const hour = Number(hhmm.split(":")[0] ?? "0");
  return hour >= 0 && hour <= 5;
}

function formatRemainingCountdown(expiresAtIso: string | null, nowMs: number): string {
  if (!expiresAtIso) return "00:00";
  const diffSec = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000));
  const min = Math.floor(diffSec / 60);
  const sec = diffSec % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export default function PublicVenuesPage() {
  const [venues, setVenues] = useState<PublicVenueSummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>("");
  const [selectedBranchId, setSelectedBranchId] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>(() => currentIstanbulBusinessDate());
  const [viewMode, setViewMode] = useState<"day" | "week">("day");
  const [onlyAvailable, setOnlyAvailable] = useState<boolean>(true);
  const [schedules, setSchedules] = useState<PitchSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Geçici Slot Kilidi (Hold) ve Rezervasyon Adımı Durumu
  const [activeHold, setActiveHold] = useState<ActiveHoldBooking | null>(null);
  const [bookingNotes, setBookingNotes] = useState<string>("");
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!activeHold) return;
    const timer = setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [activeHold]);

  useEffect(() => {
    let active = true;
    async function loadVenues() {
      try {
        const res = await fetch("/api/venues");
        const json = (await res.json()) as {
          data?: { venues?: PublicVenueSummary[] };
          error?: { message?: string };
        };
        if (!res.ok) {
          if (active) setErrorMessage(json.error?.message ?? "Tesisler yüklenemedi.");
          return;
        }
        const list = json.data?.venues ?? [];
        if (active) {
          setVenues(list);
          if (list[0]) {
            setSelectedSlug(list[0].tenant.slug);
          } else {
            setLoading(false);
          }
        }
      } catch {
        if (active) setErrorMessage("Sunucuya bağlanılamadı.");
      }
    }
    void loadVenues();
    return () => {
      active = false;
    };
  }, []);

  const loadSchedule = useCallback(async () => {
    if (!selectedSlug) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch(
        `/api/venues/${encodeURIComponent(selectedSlug)}/schedule?view=${viewMode}&date=${encodeURIComponent(selectedDate)}`
      );
      const json = (await res.json()) as {
        data?: { pitches?: PitchSchedule[] };
        error?: { message?: string };
      };
      if (!res.ok) {
        setErrorMessage(json.error?.message ?? "Saha takvimi yüklenemedi.");
        return;
      }
      setSchedules(json.data?.pitches ?? []);
    } catch {
      setErrorMessage("Takvim verisi alınırken hata oluştu.");
    } finally {
      setLoading(false);
    }
  }, [selectedSlug, selectedDate, viewMode]);

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  useEffect(() => {
    if (!activeHold?.holdExpiresAt) return;
    if (nowTick >= new Date(activeHold.holdExpiresAt).getTime()) {
      setActiveHold(null);
      setBookingNotes("");
      setErrorMessage(
        "Geçici slot kilidinizin süresi doldu ve saat yeniden müsait hale geldi. Devam etmek için lütfen tekrar saat seçiniz."
      );
      void loadSchedule();
    }
  }, [activeHold, nowTick, loadSchedule]);

  async function handleHoldSlot(slot: SlotItem) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmittingAction(true);

    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pitchId: slot.pitchId,
          startTime: slot.startTimeUtc,
          endTime: slot.endTimeUtc,
        }),
      });
      const json = (await res.json()) as {
        data?: { booking?: ActiveHoldBooking };
        error?: { code?: string; message?: string };
      };

      if (!res.ok || !json.data?.booking) {
        if (res.status === 401) {
          setErrorMessage("Slot tutmak ve rezervasyon yapmak için önce müşteri hesabınızla giriş yapmalısınız.");
        } else {
          setErrorMessage(json.error?.message ?? "Slot kilitlenemedi.");
        }
        await loadSchedule();
        return;
      }

      setActiveHold(json.data.booking);
      setNowTick(Date.now());
      await loadSchedule();
    } catch {
      setErrorMessage("Slot kilitleme isteği sırasında bağlantı hatası oluştu.");
    } finally {
      setSubmittingAction(false);
    }
  }

  async function handleConfirmHold() {
    if (!activeHold) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmittingAction(true);

    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(activeHold.id)}/confirm-hold`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(bookingNotes.trim() ? { notes: bookingNotes.trim() } : {}),
        }),
      });
      const json = (await res.json()) as {
        data?: { booking?: ActiveHoldBooking };
        error?: { message?: string };
      };

      if (!res.ok || !json.data?.booking) {
        setErrorMessage(json.error?.message ?? "Rezervasyon onaylanamadı.");
        setActiveHold(null);
        await loadSchedule();
        return;
      }

      const confirmedBooking = json.data.booking;
      setActiveHold(null);
      setBookingNotes("");
      setSuccessMessage(
        `Rezervasyonunuz "${confirmedBooking.statusLabel}" durumuna alındı (${confirmedBooking.businessDate} ${confirmedBooking.localStartTime}–${confirmedBooking.localEndTime}). Detayları Rezervasyonlarım sayfasından takip edebilirsiniz.`
      );
      await loadSchedule();
    } catch {
      setErrorMessage("Rezervasyon onaylanırken bağlantı hatası oluştu.");
    } finally {
      setSubmittingAction(false);
    }
  }

  async function handleReleaseHold() {
    if (!activeHold) return;
    setErrorMessage(null);
    setSubmittingAction(true);

    try {
      await fetch(`/api/bookings/${encodeURIComponent(activeHold.id)}/release`, {
        method: "POST",
      });
      setActiveHold(null);
      setBookingNotes("");
      await loadSchedule();
    } catch {
      setErrorMessage("Geçici kilit serbest bırakılamadı.");
    } finally {
      setSubmittingAction(false);
    }
  }

  async function handleJoinWaitlist(slot: SlotItem) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setSubmittingAction(true);

    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pitchId: slot.pitchId,
          startTime: slot.startTimeUtc,
          endTime: slot.endTimeUtc,
        }),
      });
      const json = (await res.json()) as {
        data?: { entry?: { activePosition: number | null; queuePosition: number } };
        error?: { message?: string };
      };

      if (!res.ok || !json.data?.entry) {
        if (res.status === 401) {
          setErrorMessage("Bekleme listesine katılmak için önce müşteri hesabınızla giriş yapmalısınız.");
        } else {
          setErrorMessage(json.error?.message ?? "Bekleme listesine katılınamadı.");
        }
        await loadSchedule();
        return;
      }

      const pos = json.data.entry.activePosition ?? json.data.entry.queuePosition;
      setSuccessMessage(
        `Bekleme listesine eklendiniz (Sıranız: #${pos}). Kapora süresinde ödenmezse size ${activeVenue?.tenant.offerTimeLimitMinutes ?? 10} dakikalık özel teklif gönderilecektir.`
      );
      await loadSchedule();
    } catch {
      setErrorMessage("Bekleme listesi isteği sırasında bağlantı hatası oluştu.");
    } finally {
      setSubmittingAction(false);
    }
  }

  const activeVenue = venues.find((v) => v.tenant.slug === selectedSlug);
  const visibleSchedules = selectedBranchId
    ? schedules.filter((s) => s.pitch.branchId === selectedBranchId)
    : schedules;

  return (
    <main style={{ maxWidth: 1100, margin: "2rem auto", padding: "0 1.25rem", fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h1 style={{ margin: 0 }}>Halı Sahalar ve Müsaitlik Takvimi</h1>
          <p style={{ color: "#4b5563", margin: "0.35rem 0 0" }}>
            Çalışma saatleri 12:00 – ertesi gün 05:00 (00:00 sonrası seanslar gece seansı olarak aynı futbol gününde gösterilir).
          </p>
        </div>
        <div style={{ display: "flex", gap: "1rem", alignItems: "center" }}>
          <Link href="/rezervasyonlarim" style={{ fontWeight: 700 }}>
            📋 Rezervasyonlarım
          </Link>
          <Link href="/">← Ana Sayfa</Link>
        </div>
      </div>

      {/* Aktif Geçici Kilit (HOLD) Adımı */}
      {activeHold && (
        <section
          aria-live="polite"
          style={{
            margin: "1.25rem 0",
            padding: "1.1rem 1.25rem",
            background: "#eff6ff",
            border: "2px solid #2563eb",
            borderRadius: 10,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
            <div>
              <strong style={{ color: "#1e3a8a", fontSize: "1.05rem" }}>
                🔒 Seçili Slot Sizin İçin Geçici Olarak Kilitlendi (Hold)
              </strong>
              <div style={{ marginTop: "0.35rem", color: "#1f2937", fontSize: "0.95rem" }}>
                <strong>{activeHold.pitchName}</strong> ({activeHold.branchName}) • 📅{" "}
                <strong>{activeHold.businessDate}</strong> • ⏰{" "}
                <strong>
                  {activeHold.localStartTime} – {activeHold.localEndTime}
                </strong>
              </div>
              <div style={{ marginTop: "0.25rem", fontSize: "0.9rem", color: "#374151" }}>
                Toplam Maç Ücreti: <strong>{kurusToTlString(activeHold.totalPriceInCents)}</strong> • Ödenecek Kapora:{" "}
                <strong>{kurusToTlString(activeHold.depositPriceInCents)}</strong>
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "0.82rem", color: "#1e40af" }}>Kalan Kilit Süresi</div>
              <div style={{ fontSize: "1.4rem", fontWeight: 800, color: "#dc2626" }}>
                {formatRemainingCountdown(activeHold.holdExpiresAt, nowTick)}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center", marginTop: "0.9rem" }}>
            <input
              type="text"
              maxLength={500}
              placeholder="Takım adı veya rezervasyon notu (isteğe bağlı)"
              value={bookingNotes}
              onChange={(e) => setBookingNotes(e.target.value)}
              style={{ flex: "1 1 260px", padding: "0.5rem", borderRadius: 6, border: "1px solid #93c5fd" }}
            />
            <button
              type="button"
              disabled={submittingAction}
              onClick={() => void handleConfirmHold()}
              style={{
                padding: "0.55rem 1.1rem",
                background: "#166534",
                color: "#ffffff",
                border: "none",
                borderRadius: 6,
                fontWeight: 700,
                cursor: submittingAction ? "not-allowed" : "pointer",
              }}
            >
              Rezervasyonu Oluştur (Kapora Adımına Geç)
            </button>
            <button
              type="button"
              disabled={submittingAction}
              onClick={() => void handleReleaseHold()}
              style={{
                padding: "0.55rem 0.9rem",
                background: "#ffffff",
                color: "#991b1b",
                border: "1px solid #fca5a5",
                borderRadius: 6,
                cursor: submittingAction ? "not-allowed" : "pointer",
              }}
            >
              Vazgeç & Kilidi Bırak
            </button>
          </div>
        </section>
      )}

      {/* Durum Renk Rehberi */}
      <section
        aria-label="Takvim Durum Açıklamaları"
        style={{
          display: "flex",
          gap: "1rem",
          flexWrap: "wrap",
          margin: "1.25rem 0",
          padding: "0.75rem 1rem",
          background: "#f9fafb",
          border: "1px solid #e5e7eb",
          borderRadius: 8,
          fontSize: "0.9rem",
        }}
      >
        <span>🟢 <strong>Müsait:</strong> Rezervasyona açık</span>
        <span>🔴 <strong>Dolu:</strong> Aktif rezervasyon / geçici kilit</span>
        <span>🟠 <strong>Bakım / Özel Blokaj:</strong> Geçici olarak kapalı</span>
        <span>⚪ <strong>Kapalı / Geçmiş Saat:</strong> Çalışma saati dışı (05:00–12:00 kapalı) veya geçmiş saat</span>
      </section>

      {/* Filtre Çubuğu */}
      <section
        style={{
          display: "flex",
          gap: "1rem",
          flexWrap: "wrap",
          alignItems: "flex-end",
          marginBottom: "1.5rem",
        }}
      >
        <label style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
          <span>İşletme Seçimi</span>
          <select
            value={selectedSlug}
            onChange={(e) => {
              setSelectedSlug(e.target.value);
              setSelectedBranchId("");
            }}
            style={{ padding: "0.5rem", minWidth: 240 }}
          >
            {venues.map((v) => (
              <option key={v.tenant.id} value={v.tenant.slug}>
                {v.tenant.name} {v.tenant.city ? `(${v.tenant.city})` : ""}
              </option>
            ))}
          </select>
        </label>

        {activeVenue && activeVenue.branches.length > 1 && (
          <label style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
            <span>Şube Filtresi</span>
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              style={{ padding: "0.5rem", minWidth: 190 }}
            >
              <option value="">Tüm Şubeler ({activeVenue.branches.length})</option>
              {activeVenue.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.district})
                </option>
              ))}
            </select>
          </label>
        )}

        <label style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
          <span>Futbol Günü</span>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            style={{ padding: "0.45rem" }}
          />
        </label>

        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button
            type="button"
            onClick={() => setViewMode("day")}
            style={{
              padding: "0.5rem 0.9rem",
              cursor: "pointer",
              fontWeight: viewMode === "day" ? 700 : 400,
              background: viewMode === "day" ? "#111827" : "#ffffff",
              color: viewMode === "day" ? "#ffffff" : "#111827",
              border: "1px solid #111827",
              borderRadius: 6,
            }}
          >
            Günlük Görünüm
          </button>
          <button
            type="button"
            onClick={() => setViewMode("week")}
            style={{
              padding: "0.5rem 0.9rem",
              cursor: "pointer",
              fontWeight: viewMode === "week" ? 700 : 400,
              background: viewMode === "week" ? "#111827" : "#ffffff",
              color: viewMode === "week" ? "#ffffff" : "#111827",
              border: "1px solid #111827",
              borderRadius: 6,
            }}
          >
            Haftalık Görünüm
          </button>
        </div>

        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.45rem",
            padding: "0.48rem 0.75rem",
            border: "1px solid #d1d5db",
            borderRadius: 6,
            background: onlyAvailable ? "#f0fdf4" : "#ffffff",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={onlyAvailable}
            onChange={(e) => setOnlyAvailable(e.target.checked)}
          />
          <span style={{ fontSize: "0.9rem", fontWeight: 600 }}>Yalnızca Uygun Saatleri Göster</span>
        </label>
      </section>

      {errorMessage && (
        <div role="alert" style={{ padding: "0.75rem 1rem", background: "#fee2e2", color: "#991b1b", borderRadius: 8, marginBottom: "1rem" }}>
          {errorMessage}{" "}
          {errorMessage.includes("giriş yapmalısınız") && (
            <Link href="/giris" style={{ fontWeight: 700, color: "#7f1d1d", marginLeft: "0.5rem" }}>
              Giriş Yap →
            </Link>
          )}
        </div>
      )}

      {successMessage && (
        <div role="status" style={{ padding: "0.85rem 1rem", background: "#dcfce7", color: "#166534", borderRadius: 8, marginBottom: "1rem" }}>
          {successMessage}{" "}
          <Link href="/rezervasyonlarim" style={{ fontWeight: 700, color: "#14532d", marginLeft: "0.5rem" }}>
            Rezervasyonlarıma Git →
          </Link>
        </div>
      )}

      {activeVenue && (
        <section
          style={{
            padding: "1rem",
            border: "1px solid #e5e7eb",
            borderRadius: 8,
            marginBottom: "1.5rem",
            background: "#ffffff",
          }}
        >
          <h2 style={{ margin: "0 0 0.35rem" }}>{activeVenue.tenant.name}</h2>
          {activeVenue.tenant.description && <p style={{ margin: "0 0 0.5rem", color: "#374151" }}>{activeVenue.tenant.description}</p>}
          <div style={{ fontSize: "0.9rem", color: "#4b5563" }}>
            📍 {activeVenue.tenant.address ?? ""} {activeVenue.tenant.district ?? ""} / {activeVenue.tenant.city ?? ""}{" "}
            {activeVenue.tenant.contactPhone ? `• ☎ ${activeVenue.tenant.contactPhone}` : ""}
          </div>
        </section>
      )}

      {loading ? (
        <p>Takvim yükleniyor...</p>
      ) : visibleSchedules.length === 0 ? (
        <p>Gösterilecek aktif saha bulunamadı.</p>
      ) : (
        visibleSchedules.map(({ pitch, branchName, days }) => (
          <section
            key={pitch.id}
            style={{
              border: "1px solid #d1d5db",
              borderRadius: 10,
              padding: "1.25rem",
              marginBottom: "1.75rem",
              background: "#ffffff",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem" }}>
              <div>
                <h3 style={{ margin: 0 }}>
                  {pitch.name} <span style={{ fontWeight: 400, color: "#6b7280" }}>— {branchName}</span>
                </h3>
                <p style={{ margin: "0.35rem 0", color: "#374151", fontSize: "0.95rem" }}>
                  {PITCH_TYPE_LABEL[pitch.pitchType]} • Kapasite: {pitch.capacity} Kişi ({Math.floor(pitch.capacity / 2)}v{Math.floor(pitch.capacity / 2)})
                  {pitch.dimensions ? ` • Ölçü: ${pitch.dimensions}` : ""}
                  {pitch.hasLighting ? " • 💡 Aydınlatmalı" : ""}
                </p>
                {pitch.description && <p style={{ margin: "0.35rem 0", color: "#4b5563", fontSize: "0.9rem" }}>{pitch.description}</p>}
                {pitch.features.length > 0 && (
                  <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
                    {pitch.features.map((feat) => (
                      <span
                        key={feat}
                        style={{
                          background: "#eff6ff",
                          color: "#1e40af",
                          padding: "0.2rem 0.55rem",
                          borderRadius: 999,
                          fontSize: "0.8rem",
                        }}
                      >
                        {feat}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {pitch.photoUrls[0] && (
                /* eslint-disable-next-line @next/next/no-img-element -- Harici işletme görsel URL'leri çalışma zamanında dinamiktir */
                <img
                  src={pitch.photoUrls[0]}
                  alt={pitch.name}
                  loading="lazy"
                  style={{ width: 160, height: 100, objectFit: "cover", borderRadius: 8 }}
                />
              )}
            </div>

            {days.map((day) => {
              const displayedSlots = onlyAvailable
                ? day.slots.filter((s) => s.isBookable && s.status === "AVAILABLE")
                : day.slots;

              return (
                <div key={day.businessDate} style={{ marginTop: "1.25rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.6rem" }}>
                    <strong>📅 {day.businessDate}</strong>
                    <span style={{ fontSize: "0.85rem", color: day.isDayClosed ? "#991b1b" : "#065f46" }}>
                      {day.isDayClosed
                        ? "Tesis Bu Gün Kapalı"
                        : `Açık Saatler: ${day.openTime} – ${day.closeTime}${isNextDayCloseTime(day.closeTime) ? " (Ertesi Gün)" : ""}`}
                    </span>
                  </div>

                  {displayedSlots.length === 0 ? (
                    <p style={{ color: "#6b7280", fontSize: "0.9rem", margin: "0.4rem 0" }}>
                      Bu günde seçilebilir uygun seans kalmamıştır. Dolu/kapalı saatleri incelemek için &quot;Yalnızca Uygun Saatleri Göster&quot; filtresini kapatabilirsiniz.
                    </p>
                  ) : (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(185px, 1fr))",
                        gap: "0.6rem",
                      }}
                    >
                      {displayedSlots.map((slot) => {
                        const palette = SLOT_STYLE[slot.status];
                        const isAfterMidnight =
                          slot.localStartTime.startsWith("00:") ||
                          slot.localStartTime.startsWith("01:") ||
                          slot.localStartTime.startsWith("02:") ||
                          slot.localStartTime.startsWith("03:") ||
                          slot.localStartTime.startsWith("04:");

                        return (
                          <div
                            key={slot.startTimeUtc}
                            style={{
                              background: palette.bg,
                              border: `1px solid ${palette.border}`,
                              borderRadius: 8,
                              padding: "0.65rem",
                              display: "flex",
                              flexDirection: "column",
                              gap: "0.3rem",
                            }}
                          >
                            <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                              {slot.localStartTime} – {slot.localEndTime}
                              <span style={{ fontSize: "0.75rem", fontWeight: 400, color: "#4b5563", marginLeft: "0.3rem" }}>
                                ({slot.durationMinutes} dk)
                              </span>
                              {isAfterMidnight || slot.crossesMidnight ? (
                                <span style={{ fontSize: "0.72rem", fontWeight: 400, color: "#6b7280", display: "block" }}>
                                  🌙 Gece Seansı
                                </span>
                              ) : null}
                            </div>

                            <span
                              style={{
                                alignSelf: "flex-start",
                                background: palette.badgeBg,
                                color: palette.badgeText,
                                fontSize: "0.75rem",
                                padding: "0.15rem 0.45rem",
                                borderRadius: 4,
                              }}
                            >
                              {slot.statusLabel}
                            </span>

                            {slot.priceInCents !== null && (
                              <div style={{ fontSize: "0.85rem", color: "#111827", marginTop: "0.2rem" }}>
                                <div>Toplam: <strong>{kurusToTlString(slot.priceInCents)}</strong></div>
                                {slot.depositPriceInCents !== null && (
                                  <div style={{ fontSize: "0.78rem", color: "#4b5563" }}>
                                    Kapora: {kurusToTlString(slot.depositPriceInCents)}
                                  </div>
                                )}
                              </div>
                            )}

                            {slot.isBookable && slot.status === "AVAILABLE" && (
                              <button
                                type="button"
                                disabled={submittingAction}
                                onClick={() => void handleHoldSlot(slot)}
                                style={{
                                  marginTop: "0.4rem",
                                  padding: "0.4rem 0.65rem",
                                  background: "#166534",
                                  color: "#ffffff",
                                  border: "none",
                                  borderRadius: 6,
                                  fontWeight: 600,
                                  fontSize: "0.82rem",
                                  cursor: submittingAction ? "not-allowed" : "pointer",
                                }}
                              >
                                Slotu Seç ({activeVenue?.tenant.holdTimeLimitMinutes ?? 5} Dk Tut)
                              </button>
                            )}

                            {slot.status === "OCCUPIED" && slot.bookingStatus === "DEPOSIT_PENDING" && (
                              <div style={{ marginTop: "0.35rem", display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                                <span style={{ fontSize: "0.75rem", color: "#92400e", fontWeight: 600 }}>
                                  ⏳ Yedek Sıra: {slot.waitlistCount ?? 0} / {slot.waitlistMaxCapacity ?? 3}
                                </span>
                                {slot.waitlistEligible ? (
                                  <button
                                    type="button"
                                    disabled={submittingAction}
                                    onClick={() => void handleJoinWaitlist(slot)}
                                    style={{
                                      padding: "0.38rem 0.6rem",
                                      background: "#b45309",
                                      color: "#ffffff",
                                      border: "none",
                                      borderRadius: 6,
                                      fontWeight: 600,
                                      fontSize: "0.8rem",
                                      cursor: submittingAction ? "not-allowed" : "pointer",
                                    }}
                                  >
                                    Yedek Sıraya Gir
                                  </button>
                                ) : (
                                  <span style={{ fontSize: "0.75rem", color: "#6b7280" }}>
                                    Bekleme sırası dolu
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        ))
      )}
    </main>
  );
}
