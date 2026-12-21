"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Badge,
  BoltIcon,
  Button,
  CalendarIcon,
  Card,
  CheckIcon,
  ClockIcon,
  EmptyState,
  MapPinIcon,
  Modal,
  PitchIcon,
  RadarIcon,
  SearchIcon,
  UsersIcon,
} from "@/components/ui";
import { useToast } from "@/components/providers";
import { revampService } from "@/lib/revamp";
import type {
  CreatePlayerListingInput,
  FeeType,
  PlayerListing,
  PlayerPosition,
} from "@/lib/revamp";

const POSITION_OPTIONS: { value: "ALL" | PlayerPosition; label: string; short: string }[] = [
  { value: "ALL", label: "Tüm Mevkiler", short: "Tümü" },
  { value: "GK", label: "Kaleci", short: "KL" },
  { value: "DEF", label: "Defans", short: "DEF" },
  { value: "MID", label: "Orta Saha", short: "OS" },
  { value: "FWD", label: "Forvet", short: "FV" },
];

const FEE_OPTIONS: { value: "ALL" | FeeType; label: string }[] = [
  { value: "ALL", label: "Tüm Ücretler" },
  { value: "FREE", label: "Ücretsiz" },
  { value: "HALF", label: "Yarı Ücret" },
  { value: "FULL", label: "Tam Ücret" },
];

const TIME_BAND_OPTIONS: { value: "ALL" | "EVENING" | "NIGHT"; label: string }[] = [
  { value: "ALL", label: "Tüm Saatler" },
  { value: "EVENING", label: "Akşam (18:00 – 22:59)" },
  { value: "NIGHT", label: "Gece (23:00 – 05:00)" },
];

function positionLabel(pos: PlayerPosition): string {
  switch (pos) {
    case "GK":
      return "Kaleci";
    case "DEF":
      return "Defans";
    case "MID":
      return "Orta Saha";
    case "FWD":
      return "Forvet";
  }
}

function positionBadgeVariant(pos: PlayerPosition): "amber" | "sky" | "emerald" | "danger" {
  switch (pos) {
    case "GK":
      return "amber";
    case "DEF":
      return "sky";
    case "MID":
      return "emerald";
    case "FWD":
      return "danger";
  }
}

function feeLabel(feeType: FeeType, amount: number): string {
  if (feeType === "FREE" || amount <= 0) return "Ücretsiz";
  if (feeType === "HALF") return `Yarı Ücret · ${amount} TL`;
  return `Tam Ücret · ${amount} TL`;
}

function feeBadgeVariant(feeType: FeeType): "emerald" | "amber" | "neutral" {
  if (feeType === "FREE") return "emerald";
  if (feeType === "HALF") return "amber";
  return "neutral";
}

function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseHour(hhmm: string): number {
  const part = Number(hhmm.split(":")[0]);
  return Number.isFinite(part) ? part : 21;
}

export default function AdamLazimPage() {
  const toast = useToast();
  const [listings, setListings] = useState<PlayerListing[]>([]);
  const [positionFilter, setPositionFilter] = useState<"ALL" | PlayerPosition>("ALL");
  const [districtFilter, setDistrictFilter] = useState<string>("ALL");
  const [feeFilter, setFeeFilter] = useState<"ALL" | FeeType>("ALL");
  const [timeBand, setTimeBand] = useState<"ALL" | "EVENING" | "NIGHT">("ALL");
  const [query, setQuery] = useState("");

  // Create Listing Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [formTitle, setFormTitle] = useState("");
  const [formVenue, setFormVenue] = useState("");
  const [formDistrict, setFormDistrict] = useState("Kadıköy");
  const [formDate, setFormDate] = useState(todayYmd);
  const [formTime, setFormTime] = useState("22:00");
  const [formPosition, setFormPosition] = useState<PlayerPosition>("GK");
  const [formNeededCount, setFormNeededCount] = useState(1);
  const [formFeeType, setFormFeeType] = useState<FeeType>("FREE");
  const [formFeeAmount, setFormFeeAmount] = useState(0);
  const [formCaptain, setFormCaptain] = useState("Yasin D.");
  const [formNotes, setFormNotes] = useState("");

  useEffect(() => {
    setListings(revampService.getPlayerListings());
  }, []);

  const districts = useMemo(() => {
    const set = new Set<string>(["Kadıköy", "Beşiktaş", "Ataşehir", "Üsküdar", "Şişli"]);
    for (const item of listings) {
      if (item.district.trim()) set.add(item.district.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
  }, [listings]);

  const filteredListings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return listings.filter((item) => {
      if (positionFilter !== "ALL" && item.position !== positionFilter) return false;
      if (districtFilter !== "ALL" && item.district !== districtFilter) return false;
      if (feeFilter !== "ALL" && item.feeType !== feeFilter) return false;
      if (timeBand !== "ALL") {
        const hour = parseHour(item.matchTime);
        const isNight = hour >= 23 || hour <= 5;
        if (timeBand === "NIGHT" && !isNight) return false;
        if (timeBand === "EVENING" && isNight) return false;
      }
      if (q) {
        const haystack = `${item.title} ${item.venueName} ${item.district} ${item.captainName} ${item.notes ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [listings, positionFilter, districtFilter, feeFilter, timeBand, query]);

  const radarStats = useMemo(() => {
    const openListings = listings.filter((l) => l.filledCount < l.neededCount);
    const openSpots = openListings.reduce((sum, l) => sum + (l.neededCount - l.filledCount), 0);
    const freeCount = openListings.filter((l) => l.feeType === "FREE").length;
    return {
      activeCount: openListings.length,
      openSpots,
      freeCount,
    };
  }, [listings]);

  function handleApply(listing: PlayerListing) {
    if (listing.appliedByMe) {
      toast.info("Zaten başvurdunuz", "Kaptan onayladığında bildirim alacaksınız.");
      return;
    }
    if (listing.filledCount >= listing.neededCount) {
      toast.warning("Kontenjan doldu", "Bu ilan için aranan oyuncu sayısı tamamlandı.");
      return;
    }

    const updated = revampService.applyToPlayerListing(listing.id);
    if (updated) {
      setListings(revampService.getPlayerListings());
      toast.success(
        "Başvurun gönderildi! ⚡",
        `${listing.venueName} (${listing.matchTime}) maçına "Ben Gelirim" kaydın alındı.`
      );
    }
  }

  function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!formTitle.trim() || !formVenue.trim() || !formDistrict.trim()) {
      toast.error("Eksik bilgi", "Lütfen ilan başlığı, saha adı ve ilçe alanlarını doldurun.");
      return;
    }

    const input: CreatePlayerListingInput = {
      title: formTitle.trim(),
      venueName: formVenue.trim(),
      district: formDistrict.trim(),
      matchDate: formDate,
      matchTime: formTime,
      position: formPosition,
      neededCount: Math.max(1, Math.min(6, formNeededCount)),
      feeType: formFeeType,
      feeAmountTry: formFeeType === "FREE" ? 0 : Math.max(0, formFeeAmount),
      captainName: formCaptain.trim() || "Kaptan",
      ...(formNotes.trim() ? { notes: formNotes.trim() } : {}),
    };

    revampService.createPlayerListing(input);
    setListings(revampService.getPlayerListings());
    setCreateOpen(false);
    setFormTitle("");
    setFormVenue("");
    setFormNotes("");
    toast.success("Acil ilan yayında! 🎯", "Yakındaki oyuncular artık ilanını görebilir.");
  }

  function resetFilters() {
    setPositionFilter("ALL");
    setDistrictFilter("ALL");
    setFeeFilter("ALL");
    setTimeBand("ALL");
    setQuery("");
  }

  return (
    <main className="page-shell">
      {/* Header */}
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <div>
          <div className="section-eyebrow" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
            <span className="pulse-dot" aria-hidden="true" />
            Canlı Oyuncu Radarı · İstanbul
          </div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.7rem, 3vw, 2.3rem)" }}>
            &ldquo;Adam Lazım&rdquo; — Acil Oyuncu Bul
          </h1>
          <p className="section-desc">
            Maça son dakika eksik mi kaldınız veya bu akşam oynayacak takım mı arıyorsunuz?
            Mevki, ilçe ve ücret durumuna göre filtreleyip tek tıkla kadroya katılın.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <Link href="/kadro" className="btn btn-secondary btn-sm">
            <PitchIcon size={15} />
            Kadro Kur
          </Link>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<BoltIcon size={15} />}
            onClick={() => setCreateOpen(true)}
          >
            + Acil İlan Aç
          </Button>
        </div>
      </div>

      {/* Live Stats Strip */}
      <div className="radar-stats-grid">
        <Card variant="highlight" padding="md">
          <div className="split-kpi-label">Aktif İlan</div>
          <div className="split-kpi-value tabular-nums" style={{ color: "var(--primary-bright)" }}>
            {radarStats.activeCount}
          </div>
          <div className="split-kpi-sub">Anlık başvuru açık</div>
        </Card>
        <Card variant="bento" padding="md">
          <div className="split-kpi-label">Aranan Oyuncu</div>
          <div className="split-kpi-value tabular-nums">{radarStats.openSpots}</div>
          <div className="split-kpi-sub">Boş kontenjan</div>
        </Card>
        <Card variant="bento" padding="md">
          <div className="split-kpi-label">Ücretsiz Fırsat</div>
          <div className="split-kpi-value tabular-nums" style={{ color: "var(--accent-amber)" }}>
            {radarStats.freeCount}
          </div>
          <div className="split-kpi-sub">Özellikle kaleci &amp; acil slot</div>
        </Card>
      </div>

      {/* Filter Panel */}
      <div className="filter-panel" style={{ marginTop: "1.25rem" }}>
        <div className="filter-group" style={{ flex: "1 1 200px" }}>
          <label htmlFor="radar-search">Saha / Başlık Ara</label>
          <div style={{ position: "relative" }}>
            <SearchIcon
              size={15}
              style={{
                position: "absolute",
                left: "0.7rem",
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-muted)",
                pointerEvents: "none",
              }}
            />
            <input
              id="radar-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Örn: Kadıköy, kaleci, 8v8..."
              style={{ width: "100%", paddingLeft: "2.15rem" }}
            />
          </div>
        </div>

        <div className="filter-group">
          <label htmlFor="radar-position">Mevki</label>
          <select
            id="radar-position"
            value={positionFilter}
            onChange={(e) => setPositionFilter(e.target.value as "ALL" | PlayerPosition)}
          >
            {POSITION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="filter-group">
          <label htmlFor="radar-district">İlçe</label>
          <select
            id="radar-district"
            value={districtFilter}
            onChange={(e) => setDistrictFilter(e.target.value)}
          >
            <option value="ALL">Tüm İlçeler</option>
            {districts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="filter-group">
          <label htmlFor="radar-fee">Ücret Durumu</label>
          <select
            id="radar-fee"
            value={feeFilter}
            onChange={(e) => setFeeFilter(e.target.value as "ALL" | FeeType)}
          >
            {FEE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="filter-group">
          <label htmlFor="radar-time">Maç Saati</label>
          <select
            id="radar-time"
            value={timeBand}
            onChange={(e) => setTimeBand(e.target.value as "ALL" | "EVENING" | "NIGHT")}
          >
            {TIME_BAND_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Listings Grid */}
      {filteredListings.length === 0 ? (
        <EmptyState
          icon={<RadarIcon size={26} />}
          title="Filtrelere uyan acil ilan bulunamadı"
          description="Filtreleri sıfırlayarak tüm aktif ilanları görebilir veya kendi eksik oyuncu ilanınızı hemen oluşturabilirsiniz."
          action={
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
              <Button variant="secondary" size="sm" onClick={resetFilters}>
                Filtreleri Temizle
              </Button>
              <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                + Acil İlan Aç
              </Button>
            </div>
          }
        />
      ) : (
        <div className="radar-listings-grid">
          {filteredListings.map((item) => {
            const isFull = item.filledCount >= item.neededCount;
            const remaining = Math.max(0, item.neededCount - item.filledCount);

            return (
              <Card
                key={item.id}
                variant={item.appliedByMe ? "highlight" : "bento"}
                padding="lg"
                className="radar-card"
              >
                <div className="radar-card-top">
                  <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                    <Badge variant={positionBadgeVariant(item.position)}>
                      {positionLabel(item.position)}
                    </Badge>
                    <Badge variant={feeBadgeVariant(item.feeType)} className="tabular-nums">
                      {feeLabel(item.feeType, item.feeAmountTry)}
                    </Badge>
                  </div>

                  <Badge variant={isFull ? "neutral" : "danger"} dot={!isFull} className="tabular-nums">
                    {isFull ? "Kontenjan Doldu" : `${remaining} Kişi Eksik`}
                  </Badge>
                </div>

                <div>
                  <h2 className="radar-card-title">{item.title}</h2>
                  <div className="radar-card-meta">
                    <span>
                      <MapPinIcon size={14} style={{ color: "var(--primary-bright)" }} />
                      {item.venueName} · <strong>{item.district}</strong>
                    </span>
                    <span className="tabular-nums">
                      <CalendarIcon size={14} style={{ color: "var(--primary-bright)" }} />
                      {item.matchDate}
                    </span>
                    <span className="tabular-nums">
                      <ClockIcon size={14} style={{ color: "var(--accent-amber)" }} />
                      <strong>{item.matchTime}</strong>
                    </span>
                  </div>
                </div>

                {item.notes && <p className="radar-card-notes">{item.notes}</p>}

                {/* Quota & Captain Footer */}
                <div className="radar-card-footer">
                  <div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                      Kaptan: <strong style={{ color: "var(--text-strong)" }}>{item.captainName}</strong> · ★{" "}
                      <span className="tabular-nums">{item.captainRating.toFixed(1)}</span>
                    </div>
                    <div
                      className="tabular-nums"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.35rem",
                        fontSize: "0.78rem",
                        color: "var(--text-secondary)",
                        marginTop: "0.2rem",
                      }}
                    >
                      <UsersIcon size={13} />
                      Kontenjan: {item.filledCount}/{item.neededCount} doldu
                    </div>
                  </div>

                  {item.appliedByMe ? (
                    <Button variant="secondary" size="sm" leftIcon={<CheckIcon size={15} />} disabled>
                      Başvurdun
                    </Button>
                  ) : isFull ? (
                    <Button variant="ghost" size="sm" disabled>
                      Doldu
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<BoltIcon size={15} />}
                      onClick={() => handleApply(item)}
                    >
                      Ben Gelirim
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Listing Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Acil Oyuncu İlanı Aç"
        description="Maçınıza eksik oyuncu bulun. İlanınız anında radarda yayınlanır."
        size="md"
      >
        <form onSubmit={handleCreateSubmit} className="form-stack">
          <div className="form-field">
            <label htmlFor="new-title" className="form-label">
              İlan Başlığı *
            </label>
            <input
              id="new-title"
              type="text"
              required
              maxLength={80}
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="Örn: Acil Kaleci Lazım — 22:00 7v7 Maç"
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "0.75rem" }}>
            <div className="form-field">
              <label htmlFor="new-venue" className="form-label">
                Saha Adı *
              </label>
              <input
                id="new-venue"
                type="text"
                required
                value={formVenue}
                onChange={(e) => setFormVenue(e.target.value)}
                placeholder="Örn: Kadıköy Arena Halı Saha"
              />
            </div>

            <div className="form-field">
              <label htmlFor="new-district" className="form-label">
                İlçe *
              </label>
              <input
                id="new-district"
                type="text"
                required
                value={formDistrict}
                onChange={(e) => setFormDistrict(e.target.value)}
                placeholder="Kadıköy"
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.75rem" }}>
            <div className="form-field">
              <label htmlFor="new-date" className="form-label">
                Tarih
              </label>
              <input
                id="new-date"
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label htmlFor="new-time" className="form-label">
                Saat
              </label>
              <input
                id="new-time"
                type="time"
                value={formTime}
                onChange={(e) => setFormTime(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label htmlFor="new-needed" className="form-label">
                Eksik Sayısı
              </label>
              <input
                id="new-needed"
                type="number"
                min={1}
                max={6}
                value={formNeededCount}
                onChange={(e) => setFormNeededCount(Number(e.target.value) || 1)}
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.75rem" }}>
            <div className="form-field">
              <label htmlFor="new-position" className="form-label">
                Aranan Mevki
              </label>
              <select
                id="new-position"
                value={formPosition}
                onChange={(e) => setFormPosition(e.target.value as PlayerPosition)}
              >
                <option value="GK">Kaleci</option>
                <option value="DEF">Defans</option>
                <option value="MID">Orta Saha</option>
                <option value="FWD">Forvet</option>
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="new-fee-type" className="form-label">
                Ücret Durumu
              </label>
              <select
                id="new-fee-type"
                value={formFeeType}
                onChange={(e) => {
                  const val = e.target.value as FeeType;
                  setFormFeeType(val);
                  if (val === "FREE") setFormFeeAmount(0);
                  else if (val === "HALF" && formFeeAmount === 0) setFormFeeAmount(95);
                  else if (val === "FULL" && formFeeAmount === 0) setFormFeeAmount(160);
                }}
              >
                <option value="FREE">Ücretsiz</option>
                <option value="HALF">Yarı Ücret</option>
                <option value="FULL">Tam Ücret</option>
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="new-fee-amount" className="form-label">
                Tutar (TL)
              </label>
              <input
                id="new-fee-amount"
                type="number"
                min={0}
                disabled={formFeeType === "FREE"}
                value={formFeeType === "FREE" ? 0 : formFeeAmount}
                onChange={(e) => setFormFeeAmount(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="new-captain" className="form-label">
              Kaptan Adı
            </label>
            <input
              id="new-captain"
              type="text"
              value={formCaptain}
              onChange={(e) => setFormCaptain(e.target.value)}
              placeholder="Adınız"
            />
          </div>

          <div className="form-field">
            <label htmlFor="new-notes" className="form-label">
              Maç Notu (İsteğe bağlı)
            </label>
            <textarea
              id="new-notes"
              rows={2}
              maxLength={220}
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder="Örn: Eldiven bizden, pas oyunu oynayan keyifli ekip..."
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", marginTop: "0.5rem" }}>
            <Button type="button" variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>
              Vazgeç
            </Button>
            <Button type="submit" variant="primary" size="sm" leftIcon={<BoltIcon size={15} />}>
              İlanı Yayınla
            </Button>
          </div>
        </form>
      </Modal>
    </main>
  );
}
