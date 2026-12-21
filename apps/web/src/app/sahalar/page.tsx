"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { kurusToTlString } from "@halisaha/shared";
import {
  Badge,
  BoltIcon,
  Button,
  CalendarIcon,
  Card,
  CardSkeleton,
  ClockIcon,
  EmptyState,
  MapPinIcon,
  PitchIcon,
  SearchIcon,
  SlotGridSkeleton,
  TicketIcon,
} from "@/components/ui";
import { useToast } from "@/components/providers";
import { WeatherAdvisoryBanner } from "@/components/discover/WeatherAdvisoryBanner";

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

const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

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

function formatFlashCountdown(startTimeUtc: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((new Date(startTimeUtc).getTime() - nowMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function isFlashDealSlot(slot: SlotItem, nowMs: number): boolean {
  if (!slot.isBookable || slot.status !== "AVAILABLE") return false;
  const diff = new Date(slot.startTimeUtc).getTime() - nowMs;
  return diff > 0 && diff <= THREE_HOURS_MS;
}

function isPeakHourSlot(slot: SlotItem): boolean {
  const hour = Number(slot.localStartTime.split(":")[0] ?? "0");
  return (hour >= 19 && hour <= 23) || slot.isNightTariff;
}

export default function PublicVenuesPage() {
  const toast = useToast();

  const [venues, setVenues] = useState<PublicVenueSummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>("");
  const [selectedBranchId, setSelectedBranchId] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>(() => currentIstanbulBusinessDate());
  const [pitchTypeFilter, setPitchTypeFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [viewMode, setViewMode] = useState<"day" | "week">("day");
  const [onlyAvailable, setOnlyAvailable] = useState<boolean>(false);
  const [onlyFlashDeals, setOnlyFlashDeals] = useState<boolean>(false);

  const [schedules, setSchedules] = useState<PitchSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [venuesLoaded, setVenuesLoaded] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Geçici Slot Kilidi (Hold) ve Rezervasyon Adımı Durumu
  const [activeHold, setActiveHold] = useState<ActiveHoldBooking | null>(null);
  const [bookingNotes, setBookingNotes] = useState<string>("");
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Apply URL query parameters on mount (from HomeQuickSearch or FlashDealsStrip)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const date = params.get("date");
    const type = params.get("type");
    const flash = params.get("flash");

    if (q) setSearchQuery(q);
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) setSelectedDate(date);
    if (type) setPitchTypeFilter(type);
    if (flash === "1") {
      setOnlyAvailable(true);
      setOnlyFlashDeals(true);
    }
  }, []);

  // Tick every second for Hold countdown & <3h Flash Deal countdowns
  useEffect(() => {
    const timer = setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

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
          if (active) {
            setErrorMessage(json.error?.message ?? "Tesisler yüklenemedi.");
            setLoading(false);
            setVenuesLoaded(true);
          }
          return;
        }
        const list = json.data?.venues ?? [];
        if (active) {
          setVenues(list);
          setVenuesLoaded(true);
          if (list[0]) {
            setSelectedSlug(list[0].tenant.slug);
          } else {
            setLoading(false);
          }
        }
      } catch {
        if (active) {
          setErrorMessage("Sunucuya bağlanılamadı.");
          setLoading(false);
          setVenuesLoaded(true);
        }
      }
    }
    void loadVenues();
    return () => {
      active = false;
    };
  }, []);

  const filteredVenues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return venues;
    return venues.filter((v) => {
      const haystack = [
        v.tenant.name,
        v.tenant.city ?? "",
        v.tenant.district ?? "",
        v.tenant.address ?? "",
        ...v.branches.map((b) => `${b.name} ${b.district} ${b.city}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [venues, searchQuery]);

  // If search narrows venues and current slug isn't in filtered list, select the first match
  useEffect(() => {
    if (filteredVenues.length === 0) return;
    if (!filteredVenues.some((v) => v.tenant.slug === selectedSlug)) {
      setSelectedSlug(filteredVenues[0]!.tenant.slug);
      setSelectedBranchId("");
    }
  }, [filteredVenues, selectedSlug]);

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
      const msg =
        "Geçici slot kilidinizin süresi doldu ve saat yeniden müsait hale geldi. Devam etmek için lütfen tekrar saat seçiniz.";
      setErrorMessage(msg);
      toast.warning("Slot kilidi süresi doldu", "Saat yeniden müsait duruma geçti.");
      void loadSchedule();
    }
  }, [activeHold, nowTick, loadSchedule, toast]);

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
        const msg =
          res.status === 401
            ? "Slot tutmak ve rezervasyon yapmak için önce müşteri hesabınızla giriş yapmalısınız."
            : (json.error?.message ?? "Slot kilitlenemedi.");
        setErrorMessage(msg);
        toast.error("Slot kilitlenemedi", msg);
        await loadSchedule();
        return;
      }

      setActiveHold(json.data.booking);
      setNowTick(Date.now());
      toast.success(
        "Slot geçici olarak kilitlendi!",
        `${json.data.booking.pitchName} · ${json.data.booking.localStartTime}–${json.data.booking.localEndTime}`
      );
      await loadSchedule();
    } catch {
      setErrorMessage("Slot kilitleme isteği sırasında bağlantı hatası oluştu.");
      toast.error("Bağlantı hatası", "Slot kilitleme isteği tamamlanamadı.");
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
        const msg = json.error?.message ?? "Rezervasyon onaylanamadı.";
        setErrorMessage(msg);
        toast.error("Onaylanamadı", msg);
        setActiveHold(null);
        await loadSchedule();
        return;
      }

      const confirmedBooking = json.data.booking;
      setActiveHold(null);
      setBookingNotes("");
      const okText = `Rezervasyonunuz "${confirmedBooking.statusLabel}" durumuna alındı (${confirmedBooking.businessDate} ${confirmedBooking.localStartTime}–${confirmedBooking.localEndTime}).`;
      setSuccessMessage(okText);
      toast.success("Rezervasyon oluşturuldu", "Kapora adımını Maçlarım sayfasından tamamlayabilirsiniz.");
      await loadSchedule();
    } catch {
      setErrorMessage("Rezervasyon onaylanırken bağlantı hatası oluştu.");
      toast.error("Bağlantı hatası", "Rezervasyon onaylanamadı.");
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
      toast.info("Kilit serbest bırakıldı", "Slot tekrar müsait duruma geçti.");
      await loadSchedule();
    } catch {
      setErrorMessage("Geçici kilit serbest bırakılamadı.");
      toast.error("Hata", "Geçici kilit serbest bırakılamadı.");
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
        const msg =
          res.status === 401
            ? "Bekleme listesine katılmak için önce müşteri hesabınızla giriş yapmalısınız."
            : (json.error?.message ?? "Bekleme listesine katılınamadı.");
        setErrorMessage(msg);
        toast.error("Bekleme listesi hatası", msg);
        await loadSchedule();
        return;
      }

      const pos = json.data.entry.activePosition ?? json.data.entry.queuePosition;
      const okMsg = `Bekleme listesine eklendiniz (Sıranız: #${pos}). Kapora süresinde ödenmezse size ${activeVenue?.tenant.offerTimeLimitMinutes ?? 10} dakikalık özel teklif gönderilecektir.`;
      setSuccessMessage(okMsg);
      toast.success(`Yedek sıraya girildi (#${pos})`, "Slot boşalırsa anında bildirim alacaksınız.");
      await loadSchedule();
    } catch {
      setErrorMessage("Bekleme listesi isteği sırasında bağlantı hatası oluştu.");
      toast.error("Bağlantı hatası", "Bekleme listesi isteği tamamlanamadı.");
    } finally {
      setSubmittingAction(false);
    }
  }

  const activeVenue = venues.find((v) => v.tenant.slug === selectedSlug);
  const visibleSchedules = useMemo(() => {
    return schedules.filter((s) => {
      if (selectedBranchId && s.pitch.branchId !== selectedBranchId) return false;
      if (pitchTypeFilter && s.pitch.pitchType !== pitchTypeFilter) return false;
      return true;
    });
  }, [schedules, selectedBranchId, pitchTypeFilter]);

  // Determine whether the currently visible schedules are mostly indoor for top weather banner
  const hasAnyOutdoor = visibleSchedules.some((s) => s.pitch.pitchType !== "INDOOR_SYNTHETIC");
  const weatherIsIndoor = visibleSchedules.length > 0 ? !hasAnyOutdoor : false;

  return (
    <main className="page-shell">
      {/* Page Header */}
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <div>
          <div className="section-eyebrow">Keşfet &amp; Canlı Isı Haritası</div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.7rem, 3vw, 2.3rem)" }}>
            Halı Sahalar &amp; Akıllı Zaman Çizelgesi
          </h1>
          <p className="section-desc">
            12:00 – ertesi gün 05:00 kesintisiz futbol günü takvimi. Başlamasına &lt;3 saat kalan
            boş sahalarda son dakika fırsatlarını yakalayın.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap" }}>
          <Link href="/rezervasyonlarim" className="btn btn-secondary btn-sm">
            <TicketIcon size={15} />
            Maçlarım &amp; Biletler
          </Link>
          <Link href="/adam-lazim" className="btn btn-ghost btn-sm">
            Adam Lazım Radarı
          </Link>
        </div>
      </div>

      {/* Weather & Turf Advisory Banner */}
      <WeatherAdvisoryBanner
        dateStr={selectedDate}
        hour={21}
        isIndoor={weatherIsIndoor}
        pitchLabel={activeVenue?.tenant.name}
      />

      {/* Active Hold Banner */}
      {activeHold && (
        <section className="hold-banner" aria-live="polite">
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem", alignItems: "flex-start" }}>
            <div>
              <Badge variant="sky" dot>
                Geçici Slot Kilidi Aktif (Hold)
              </Badge>
              <h2 style={{ margin: "0.55rem 0 0.25rem", fontSize: "1.18rem" }}>
                {activeHold.pitchName} <span style={{ fontWeight: 500, color: "var(--text-muted)" }}>({activeHold.branchName})</span>
              </h2>
              <div className="tabular-nums" style={{ fontSize: "0.94rem", color: "var(--text-secondary)" }}>
                📅 <strong>{activeHold.businessDate}</strong> · ⏰{" "}
                <strong>
                  {activeHold.localStartTime} – {activeHold.localEndTime}
                </strong>
              </div>
              <div className="tabular-nums" style={{ marginTop: "0.3rem", fontSize: "0.9rem", color: "var(--text-secondary)" }}>
                Toplam Maç Ücreti: <strong style={{ color: "var(--text-strong)" }}>{kurusToTlString(activeHold.totalPriceInCents)}</strong> · Ödenecek Kapora:{" "}
                <strong style={{ color: "var(--primary-bright)" }}>{kurusToTlString(activeHold.depositPriceInCents)}</strong>
              </div>
            </div>

            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "0.76rem", fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)" }}>
                Kalan Kilit Süresi
              </div>
              <div className="tabular-nums font-mono" style={{ fontSize: "1.65rem", fontWeight: 800, color: "var(--danger-bright)" }}>
                {formatRemainingCountdown(activeHold.holdExpiresAt, nowTick)}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: "0.7rem", flexWrap: "wrap", alignItems: "center", marginTop: "1rem" }}>
            <input
              type="text"
              maxLength={500}
              placeholder="Takım adı veya rezervasyon notu (isteğe bağlı)"
              value={bookingNotes}
              onChange={(e) => setBookingNotes(e.target.value)}
              style={{ flex: "1 1 260px" }}
            />
            <Button
              variant="primary"
              loading={submittingAction}
              onClick={() => void handleConfirmHold()}
            >
              Rezervasyonu Oluştur (Kapora Adımına Geç)
            </Button>
            <Button
              variant="danger"
              disabled={submittingAction}
              onClick={() => void handleReleaseHold()}
            >
              Vazgeç &amp; Kilidi Bırak
            </Button>
          </div>
        </section>
      )}

      {/* Filter Panel */}
      <section className="filter-panel" aria-label="Saha ve takvim filtreleri">
        <div className="filter-group" style={{ flex: "1 1 190px" }}>
          <label htmlFor="venue-search">Tesis / İlçe Ara</label>
          <div style={{ position: "relative" }}>
            <input
              id="venue-search"
              type="text"
              placeholder="Kadıköy, Arena..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ width: "100%" }}
            />
          </div>
        </div>

        <div className="filter-group" style={{ flex: "1 1 220px" }}>
          <label htmlFor="venue-select">İşletme Seçimi</label>
          <select
            id="venue-select"
            value={selectedSlug}
            onChange={(e) => {
              setSelectedSlug(e.target.value);
              setSelectedBranchId("");
            }}
            style={{ width: "100%" }}
          >
            {filteredVenues.length === 0 ? (
              <option value="">Eşleşen işletme yok</option>
            ) : (
              filteredVenues.map((v) => (
                <option key={v.tenant.id} value={v.tenant.slug}>
                  {v.tenant.name} {v.tenant.city ? `(${v.tenant.city})` : ""}
                </option>
              ))
            )}
          </select>
        </div>

        {activeVenue && activeVenue.branches.length > 1 && (
          <div className="filter-group">
            <label htmlFor="branch-select">Şube Filtresi</label>
            <select
              id="branch-select"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
            >
              <option value="">Tüm Şubeler ({activeVenue.branches.length})</option>
              {activeVenue.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.district})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="filter-group" style={{ minWidth: 155 }}>
          <label htmlFor="pitch-type-select">Saha Tipi</label>
          <select
            id="pitch-type-select"
            value={pitchTypeFilter}
            onChange={(e) => setPitchTypeFilter(e.target.value)}
          >
            <option value="">Tüm Tipler</option>
            <option value="INDOOR_SYNTHETIC">Kapalı Suni Çim</option>
            <option value="OUTDOOR_SYNTHETIC">Açık Suni Çim</option>
            <option value="NATURAL_GRASS">Doğal Çim</option>
          </select>
        </div>

        <div className="filter-group" style={{ minWidth: 150 }}>
          <label htmlFor="date-select">Futbol Günü</label>
          <input
            id="date-select"
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
          />
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Takvim görünümü">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "day"}
            className={`segmented-tab ${viewMode === "day" ? "segmented-tab-active" : ""}`}
            onClick={() => setViewMode("day")}
          >
            Günlük
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "week"}
            className={`segmented-tab ${viewMode === "week" ? "segmented-tab-active" : ""}`}
            onClick={() => setViewMode("week")}
          >
            Haftalık
          </button>
        </div>

        <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", alignItems: "center" }}>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              padding: "0.52rem 0.8rem",
              borderRadius: "var(--radius-sm)",
              border: `1px solid ${onlyAvailable ? "var(--border-strong)" : "var(--border)"}`,
              background: onlyAvailable ? "var(--primary-soft)" : "var(--surface-solid)",
              color: onlyAvailable ? "var(--primary-bright)" : "var(--text-secondary)",
              fontSize: "0.84rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={onlyAvailable}
              onChange={(e) => setOnlyAvailable(e.target.checked)}
            />
            <span>Yalnızca Müsait</span>
          </label>

          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              padding: "0.52rem 0.8rem",
              borderRadius: "var(--radius-sm)",
              border: `1px solid ${onlyFlashDeals ? "rgba(245, 158, 11, 0.5)" : "var(--border)"}`,
              background: onlyFlashDeals ? "var(--accent-amber-soft)" : "var(--surface-solid)",
              color: onlyFlashDeals ? "var(--accent-amber-text)" : "var(--text-secondary)",
              fontSize: "0.84rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={onlyFlashDeals}
              onChange={(e) => setOnlyFlashDeals(e.target.checked)}
            />
            <span>⚡ Son Dakika (&lt;3s)</span>
          </label>
        </div>
      </section>

      {/* Heatmap Legend */}
      <section className="heatmap-legend" aria-label="Isı haritası durum açıklamaları">
        <span className="heatmap-legend-item">
          <span className="heatmap-swatch heatmap-swatch-available" />
          <strong>Müsait:</strong> Anında kilitlenebilir
        </span>
        <span className="heatmap-legend-item">
          <span className="heatmap-swatch heatmap-swatch-peak" />
          <strong>Yoğun Saat (19:00–23:00):</strong> Yüksek talep
        </span>
        <span className="heatmap-legend-item">
          <span className="heatmap-swatch heatmap-swatch-flash" />
          <strong>Son Dakika Fırsatı (&lt;3 Saat):</strong> Hızlı rezervasyon
        </span>
        <span className="heatmap-legend-item">
          <span className="heatmap-swatch heatmap-swatch-occupied" />
          <strong>Dolu:</strong> Revize ise yedek sıraya girilebilir
        </span>
        <span className="heatmap-legend-item">
          <span className="heatmap-swatch heatmap-swatch-blackout" />
          <strong>Bakım / Kapalı:</strong> 05:00–12:00 veya geçmiş
        </span>
      </section>

      {/* Inline Feedback Alerts */}
      {errorMessage && (
        <div role="alert" className="alert-error">
          {errorMessage}{" "}
          {errorMessage.includes("giriş yapmalısınız") && (
            <Link href="/giris" style={{ fontWeight: 700, textDecoration: "underline", marginLeft: "0.4rem" }}>
              Giriş Yap →
            </Link>
          )}
        </div>
      )}

      {successMessage && (
        <div role="status" className="alert-success">
          {successMessage}{" "}
          <Link href="/rezervasyonlarim" style={{ fontWeight: 700, textDecoration: "underline", marginLeft: "0.4rem" }}>
            Maçlarıma Git →
          </Link>
        </div>
      )}

      {/* Selected Venue Summary Card */}
      {activeVenue && (
        <Card variant="bento" style={{ marginBottom: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem", alignItems: "flex-start" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, fontSize: "1.3rem" }}>{activeVenue.tenant.name}</h2>
                <Badge variant="emerald">
                  {activeVenue.pitches.length} Saha · {activeVenue.branches.length} Şube
                </Badge>
              </div>
              {activeVenue.tenant.description && (
                <p style={{ margin: "0.4rem 0 0.5rem", fontSize: "0.92rem" }}>
                  {activeVenue.tenant.description}
                </p>
              )}
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.85rem", fontSize: "0.86rem", color: "var(--text-muted)" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                  <MapPinIcon size={14} />
                  {activeVenue.tenant.address ?? ""} {activeVenue.tenant.district ?? ""} / {activeVenue.tenant.city ?? ""}
                </span>
                {activeVenue.tenant.contactPhone && <span>☎ {activeVenue.tenant.contactPhone}</span>}
              </div>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <Badge variant="sky" className="tabular-nums">
                Hold Süresi: {activeVenue.tenant.holdTimeLimitMinutes ?? 5} dk
              </Badge>
              <Badge variant="amber" className="tabular-nums">
                Kapora:{" "}
                {activeVenue.tenant.depositType === "PERCENTAGE"
                  ? `%${activeVenue.tenant.depositValue}`
                  : `${activeVenue.tenant.depositValue} ₺`}
              </Badge>
            </div>
          </div>
        </Card>
      )}

      {/* Schedule Content: Skeleton / EmptyState / Pitch Cards */}
      {loading ? (
        <div style={{ display: "grid", gap: "1.25rem" }}>
          <CardSkeleton lines={2} />
          <SlotGridSkeleton count={8} />
        </div>
      ) : !venuesLoaded || venues.length === 0 ? (
        <EmptyState
          icon={<PitchIcon size={26} />}
          title="Henüz listelenecek aktif halı saha bulunamadı"
          description="Sistemde kayıtlı aktif bir tesis bulunmuyor. Tesis sahibiyseniz işletme panelinden ilk sahanızı ekleyebilirsiniz."
          action={
            <Link href="/yonetim/isletme" className="btn btn-primary btn-sm">
              İşletme Paneline Git
            </Link>
          }
        />
      ) : visibleSchedules.length === 0 ? (
        <EmptyState
          icon={<SearchIcon size={24} />}
          title="Seçilen filtrelere uygun saha bulunamadı"
          description="Saha tipi, şube veya arama filtresini temizleyerek tüm aktif sahaları görüntüleyebilirsiniz."
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSearchQuery("");
                setSelectedBranchId("");
                setPitchTypeFilter("");
                setOnlyAvailable(false);
                setOnlyFlashDeals(false);
              }}
            >
              Filtreleri Temizle
            </Button>
          }
        />
      ) : (
        <div style={{ display: "grid", gap: "1.5rem" }}>
          {visibleSchedules.map(({ pitch, branchName, days }) => {
            const isIndoor = pitch.pitchType === "INDOOR_SYNTHETIC";

            return (
              <Card key={pitch.id} variant="bento" padding="lg">
                {/* Pitch Header */}
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem", paddingBottom: "1rem", borderBottom: "1px solid var(--border)" }}>
                  <div style={{ flex: "1 1 320px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
                      <h3 style={{ margin: 0, fontSize: "1.22rem" }}>{pitch.name}</h3>
                      <Badge variant={isIndoor ? "sky" : "emerald"}>
                        {PITCH_TYPE_LABEL[pitch.pitchType]}
                      </Badge>
                      <Badge variant="neutral" className="tabular-nums">
                        {Math.floor(pitch.capacity / 2)}v{Math.floor(pitch.capacity / 2)} ({pitch.capacity} Kişi)
                      </Badge>
                    </div>
                    <div style={{ marginTop: "0.35rem", fontSize: "0.88rem", color: "var(--text-muted)" }}>
                      {branchName}
                      {pitch.dimensions ? ` · Ölçü: ${pitch.dimensions}` : ""}
                      {pitch.hasLighting ? " · 💡 LED Projektör" : ""}
                    </div>
                    {pitch.description && (
                      <p style={{ margin: "0.45rem 0 0", fontSize: "0.9rem" }}>{pitch.description}</p>
                    )}
                    {pitch.features.length > 0 && (
                      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.65rem" }}>
                        {pitch.features.map((feat) => (
                          <Badge key={feat} variant="neutral">
                            {feat}
                          </Badge>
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
                      style={{
                        width: 190,
                        height: 118,
                        objectFit: "cover",
                        borderRadius: "var(--radius-md)",
                        border: "1px solid var(--border)",
                      }}
                    />
                  )}
                </div>

                {/* Days & Heatmap Slot Grid */}
                {days.map((day) => {
                  const displayedSlots = day.slots.filter((s) => {
                    if (onlyAvailable && !(s.isBookable && s.status === "AVAILABLE")) return false;
                    if (onlyFlashDeals && !isFlashDealSlot(s, nowTick)) return false;
                    return true;
                  });

                  const openCount = day.slots.filter((s) => s.isBookable && s.status === "AVAILABLE").length;

                  return (
                    <div key={day.businessDate} style={{ marginTop: "1.2rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.85rem" }}>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                          <CalendarIcon size={16} style={{ color: "var(--primary-bright)" }} />
                          <strong className="tabular-nums" style={{ fontSize: "1rem", color: "var(--text-strong)" }}>
                            {day.businessDate}
                          </strong>
                          {!day.isDayClosed && (
                            <Badge variant={openCount > 0 ? "emerald" : "neutral"} className="tabular-nums">
                              {openCount} Müsait Slot
                            </Badge>
                          )}
                        </div>
                        <span style={{ fontSize: "0.84rem", color: day.isDayClosed ? "var(--danger-bright)" : "var(--text-muted)" }}>
                          {day.isDayClosed
                            ? "Tesis Bu Gün Kapalı"
                            : `Açık Saatler: ${day.openTime} – ${day.closeTime}${isNextDayCloseTime(day.closeTime) ? " (Ertesi Gün)" : ""}`}
                        </span>
                      </div>

                      {displayedSlots.length === 0 ? (
                        <div style={{ padding: "1rem 1.15rem", borderRadius: "var(--radius-md)", border: "1px dashed var(--border)", background: "var(--surface-glass)", fontSize: "0.88rem", color: "var(--text-muted)" }}>
                          {onlyFlashDeals
                            ? "Bu günde başlamasına 3 saatten az kalan boş son dakika fırsatı bulunmuyor. Tüm saatleri görmek için Son Dakika filtresini kapatabilirsiniz."
                            : "Bu günde seçilebilir uygun seans bulunmuyor. Dolu/kapalı saatleri incelemek için \"Yalnızca Müsait\" filtresini kapatabilirsiniz."}
                        </div>
                      ) : (
                        <div className="slots-heatmap-grid">
                          {displayedSlots.map((slot) => {
                            const isFlash = isFlashDealSlot(slot, nowTick);
                            const isPeak = slot.status === "AVAILABLE" && !isFlash && isPeakHourSlot(slot);
                            const isAfterMidnight =
                              slot.localStartTime.startsWith("00:") ||
                              slot.localStartTime.startsWith("01:") ||
                              slot.localStartTime.startsWith("02:") ||
                              slot.localStartTime.startsWith("03:") ||
                              slot.localStartTime.startsWith("04:");

                            const tileClass =
                              slot.status === "AVAILABLE"
                                ? isFlash
                                  ? "slot-tile-flash"
                                  : isPeak
                                    ? "slot-tile-peak"
                                    : "slot-tile-available"
                                : slot.status === "OCCUPIED"
                                  ? "slot-tile-occupied"
                                  : slot.status === "BLACKOUT"
                                    ? "slot-tile-blackout"
                                    : "slot-tile-closed";

                            return (
                              <div key={slot.startTimeUtc} className={`slot-tile ${tileClass}`}>
                                <div className="slot-tile-time tabular-nums">
                                  <span>
                                    {slot.localStartTime} – {slot.localEndTime}
                                  </span>
                                  <span style={{ fontSize: "0.72rem", fontWeight: 600, color: "var(--text-muted)" }}>
                                    {slot.durationMinutes} dk
                                  </span>
                                </div>

                                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                                  {isFlash ? (
                                    <Badge variant="amber" dot>
                                      <BoltIcon size={11} /> Son Dakika
                                    </Badge>
                                  ) : isPeak ? (
                                    <Badge variant="amber">Yoğun Saat</Badge>
                                  ) : (
                                    <Badge
                                      variant={
                                        slot.status === "AVAILABLE"
                                          ? "emerald"
                                          : slot.status === "OCCUPIED"
                                            ? "danger"
                                            : slot.status === "BLACKOUT"
                                              ? "amber"
                                              : "neutral"
                                      }
                                    >
                                      {slot.statusLabel}
                                    </Badge>
                                  )}

                                  {(isAfterMidnight || slot.crossesMidnight) && (
                                    <Badge variant="sky">🌙 Gece</Badge>
                                  )}
                                </div>

                                {isFlash && (
                                  <div className="tabular-nums" style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.76rem", fontWeight: 700, color: "var(--danger-bright)" }}>
                                    <ClockIcon size={12} />
                                    Maça kalan: {formatFlashCountdown(slot.startTimeUtc, nowTick)}
                                  </div>
                                )}

                                {slot.priceInCents !== null && (
                                  <div className="slot-tile-price tabular-nums">
                                    <div>
                                      Toplam: <strong>{kurusToTlString(slot.priceInCents)}</strong>
                                    </div>
                                    {slot.depositPriceInCents !== null && (
                                      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                                        Kapora: {kurusToTlString(slot.depositPriceInCents)}
                                      </div>
                                    )}
                                  </div>
                                )}

                                {slot.isBookable && slot.status === "AVAILABLE" && (
                                  <Button
                                    variant={isFlash ? "amber" : "primary"}
                                    size="sm"
                                    fullWidth
                                    disabled={submittingAction}
                                    onClick={() => void handleHoldSlot(slot)}
                                    style={{ marginTop: "auto" }}
                                  >
                                    {isFlash
                                      ? "⚡ Fırsatı Hemen Tut"
                                      : `Slotu Seç (${activeVenue?.tenant.holdTimeLimitMinutes ?? 5} Dk)`}
                                  </Button>
                                )}

                                {slot.status === "OCCUPIED" && slot.bookingStatus === "DEPOSIT_PENDING" && (
                                  <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                                    <span className="tabular-nums" style={{ fontSize: "0.75rem", color: "var(--accent-amber-text)", fontWeight: 600 }}>
                                      ⏳ Yedek Sıra: {slot.waitlistCount ?? 0} / {slot.waitlistMaxCapacity ?? 3}
                                    </span>
                                    {slot.waitlistEligible ? (
                                      <Button
                                        variant="amber"
                                        size="sm"
                                        fullWidth
                                        disabled={submittingAction}
                                        onClick={() => void handleJoinWaitlist(slot)}
                                      >
                                        Yedek Sıraya Gir
                                      </Button>
                                    ) : (
                                      <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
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
              </Card>
            );
          })}
        </div>
      )}
    </main>
  );
}
