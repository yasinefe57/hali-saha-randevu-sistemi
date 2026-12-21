"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CheckIcon,
  CopyIcon,
  PitchIcon,
  UsersIcon,
} from "@/components/ui";
import { useToast } from "@/components/providers";
import { revampService } from "@/lib/revamp";
import type {
  LineupSlot,
  MatchFormat,
  PlayerPosition,
  SavedLineup,
} from "@/lib/revamp";

interface FormationTemplate {
  id: string;
  label: string;
  format: MatchFormat;
  description: string;
  slots: Omit<LineupSlot, "playerName">[];
}

const FORMATIONS: FormationTemplate[] = [
  {
    id: "1-2-3-1",
    label: "1-2-3-1",
    format: "7v7",
    description: "Dengeli kanat ve orta saha kontrolü",
    slots: [
      { slotId: "gk", role: "GK", label: "KL", xPercent: 50, yPercent: 88 },
      { slotId: "def-1", role: "DEF", label: "STP", xPercent: 30, yPercent: 69 },
      { slotId: "def-2", role: "DEF", label: "STP", xPercent: 70, yPercent: 69 },
      { slotId: "mid-1", role: "MID", label: "SLK", xPercent: 18, yPercent: 45 },
      { slotId: "mid-2", role: "MID", label: "MO", xPercent: 50, yPercent: 48 },
      { slotId: "mid-3", role: "MID", label: "SĞK", xPercent: 82, yPercent: 45 },
      { slotId: "fwd-1", role: "FWD", label: "SNT", xPercent: 50, yPercent: 20 },
    ],
  },
  {
    id: "1-3-2-1",
    label: "1-3-2-1",
    format: "7v7",
    description: "Sağlam 3'lü savunma ve hızlı kontra",
    slots: [
      { slotId: "gk", role: "GK", label: "KL", xPercent: 50, yPercent: 88 },
      { slotId: "def-1", role: "DEF", label: "SLB", xPercent: 20, yPercent: 68 },
      { slotId: "def-2", role: "DEF", label: "STP", xPercent: 50, yPercent: 71 },
      { slotId: "def-3", role: "DEF", label: "SĞB", xPercent: 80, yPercent: 68 },
      { slotId: "mid-1", role: "MID", label: "MO", xPercent: 34, yPercent: 45 },
      { slotId: "mid-2", role: "MID", label: "MO", xPercent: 66, yPercent: 45 },
      { slotId: "fwd-1", role: "FWD", label: "SNT", xPercent: 50, yPercent: 20 },
    ],
  },
  {
    id: "1-2-2-2",
    label: "1-2-2-2",
    format: "7v7",
    description: "Çift forvet baskılı hücum dizilişi",
    slots: [
      { slotId: "gk", role: "GK", label: "KL", xPercent: 50, yPercent: 88 },
      { slotId: "def-1", role: "DEF", label: "STP", xPercent: 31, yPercent: 70 },
      { slotId: "def-2", role: "DEF", label: "STP", xPercent: 69, yPercent: 70 },
      { slotId: "mid-1", role: "MID", label: "MO", xPercent: 30, yPercent: 47 },
      { slotId: "mid-2", role: "MID", label: "MO", xPercent: 70, yPercent: 47 },
      { slotId: "fwd-1", role: "FWD", label: "SNT", xPercent: 34, yPercent: 22 },
      { slotId: "fwd-2", role: "FWD", label: "SNT", xPercent: 66, yPercent: 22 },
    ],
  },
  {
    id: "1-3-3-1",
    label: "1-3-3-1",
    format: "8v8",
    description: "Klasik 8'li saha hakimiyeti",
    slots: [
      { slotId: "gk", role: "GK", label: "KL", xPercent: 50, yPercent: 89 },
      { slotId: "def-1", role: "DEF", label: "SLB", xPercent: 19, yPercent: 69 },
      { slotId: "def-2", role: "DEF", label: "STP", xPercent: 50, yPercent: 72 },
      { slotId: "def-3", role: "DEF", label: "SĞB", xPercent: 81, yPercent: 69 },
      { slotId: "mid-1", role: "MID", label: "SLK", xPercent: 19, yPercent: 45 },
      { slotId: "mid-2", role: "MID", label: "MO", xPercent: 50, yPercent: 48 },
      { slotId: "mid-3", role: "MID", label: "SĞK", xPercent: 81, yPercent: 45 },
      { slotId: "fwd-1", role: "FWD", label: "SNT", xPercent: 50, yPercent: 19 },
    ],
  },
  {
    id: "1-3-2-2",
    label: "1-3-2-2",
    format: "8v8",
    description: "Çift santraforlu tempolu 8v8",
    slots: [
      { slotId: "gk", role: "GK", label: "KL", xPercent: 50, yPercent: 89 },
      { slotId: "def-1", role: "DEF", label: "SLB", xPercent: 20, yPercent: 70 },
      { slotId: "def-2", role: "DEF", label: "STP", xPercent: 50, yPercent: 73 },
      { slotId: "def-3", role: "DEF", label: "SĞB", xPercent: 80, yPercent: 70 },
      { slotId: "mid-1", role: "MID", label: "MO", xPercent: 34, yPercent: 47 },
      { slotId: "mid-2", role: "MID", label: "MO", xPercent: 66, yPercent: 47 },
      { slotId: "fwd-1", role: "FWD", label: "SNT", xPercent: 35, yPercent: 21 },
      { slotId: "fwd-2", role: "FWD", label: "SNT", xPercent: 65, yPercent: 21 },
    ],
  },
  {
    id: "1-2-3-2",
    label: "1-2-3-2",
    format: "8v8",
    description: "Ofansif orta saha ve yüksek pres",
    slots: [
      { slotId: "gk", role: "GK", label: "KL", xPercent: 50, yPercent: 89 },
      { slotId: "def-1", role: "DEF", label: "STP", xPercent: 32, yPercent: 72 },
      { slotId: "def-2", role: "DEF", label: "STP", xPercent: 68, yPercent: 72 },
      { slotId: "mid-1", role: "MID", label: "SLK", xPercent: 18, yPercent: 47 },
      { slotId: "mid-2", role: "MID", label: "MO", xPercent: 50, yPercent: 50 },
      { slotId: "mid-3", role: "MID", label: "SĞK", xPercent: 82, yPercent: 47 },
      { slotId: "fwd-1", role: "FWD", label: "SNT", xPercent: 34, yPercent: 21 },
      { slotId: "fwd-2", role: "FWD", label: "SNT", xPercent: 66, yPercent: 21 },
    ],
  },
];

const QUICK_FRIENDS = [
  "Volkan",
  "Serdar",
  "Kaan",
  "Arda",
  "Yasin",
  "Emre",
  "Burak",
  "Mert",
  "Caner",
  "Kerem",
  "Furkan",
  "Oğuzhan",
];

const ROLE_LABELS: Record<PlayerPosition, string> = {
  GK: "Kaleci",
  DEF: "Defans",
  MID: "Orta Saha",
  FWD: "Forvet",
};

const ROLE_BADGE_VARIANT: Record<PlayerPosition, "amber" | "sky" | "emerald" | "danger"> = {
  GK: "amber",
  DEF: "sky",
  MID: "emerald",
  FWD: "danger",
};

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return "?";
  const parts = cleaned.split(/\s+/);
  const first = parts[0] ?? "";
  const second = parts[1] ?? "";
  if (second) return `${first[0] ?? ""}${second[0] ?? ""}`.toUpperCase();
  return first.slice(0, 2).toUpperCase();
}

export function LineupBuilder() {
  const toast = useToast();
  const [lineup, setLineup] = useState<SavedLineup>(() => revampService.getSavedLineup());
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [swapSourceId, setSwapSourceId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setLineup(revampService.getSavedLineup());
  }, []);

  const availableFormations = useMemo(
    () => FORMATIONS.filter((f) => f.format === lineup.format),
    [lineup.format]
  );

  const activeFormationMeta = useMemo(
    () => FORMATIONS.find((f) => f.id === lineup.formation && f.format === lineup.format) ?? availableFormations[0],
    [lineup.formation, lineup.format, availableFormations]
  );

  const selectedSlot = useMemo(
    () => lineup.slots.find((s) => s.slotId === selectedSlotId) ?? lineup.slots[0] ?? null,
    [lineup.slots, selectedSlotId]
  );

  const filledCount = useMemo(
    () => lineup.slots.filter((s) => s.playerName.trim().length > 0).length,
    [lineup.slots]
  );

  function persist(next: SavedLineup) {
    const saved = revampService.saveLineup(next);
    setLineup(saved);
  }

  function applyFormation(format: MatchFormat, formationId: string) {
    const tpl =
      FORMATIONS.find((f) => f.format === format && f.id === formationId) ??
      FORMATIONS.find((f) => f.format === format);
    if (!tpl) return;

    const existingNames = lineup.slots.map((s) => s.playerName);
    const nextSlots: LineupSlot[] = tpl.slots.map((slot, index) => ({
      ...slot,
      playerName: existingNames[index] ?? "",
    }));

    persist({
      ...lineup,
      format,
      formation: tpl.id,
      slots: nextSlots,
    });
    setSelectedSlotId(nextSlots[0]?.slotId ?? null);
    setSwapSourceId(null);
    toast.info("Diziliş güncellendi", `${format} · ${tpl.id} taktiği uygulandı.`);
  }

  function handleFormatChange(format: MatchFormat) {
    if (format === lineup.format) return;
    const first = FORMATIONS.find((f) => f.format === format);
    if (first) {
      applyFormation(format, first.id);
    }
  }

  function handleSlotClick(slotId: string) {
    if (swapSourceId) {
      if (swapSourceId === slotId) {
        setSwapSourceId(null);
        return;
      }
      const source = lineup.slots.find((s) => s.slotId === swapSourceId);
      const target = lineup.slots.find((s) => s.slotId === slotId);
      if (source && target) {
        const nextSlots = lineup.slots.map((s) => {
          if (s.slotId === source.slotId) return { ...s, playerName: target.playerName };
          if (s.slotId === target.slotId) return { ...s, playerName: source.playerName };
          return s;
        });
        persist({ ...lineup, slots: nextSlots });
        toast.success(
          "Yer değiştirildi",
          `${source.playerName || source.label} ↔ ${target.playerName || target.label}`
        );
      }
      setSwapSourceId(null);
      setSelectedSlotId(slotId);
      return;
    }

    setSelectedSlotId(slotId);
  }

  function handlePlayerNameChange(slotId: string, name: string) {
    const nextSlots = lineup.slots.map((s) =>
      s.slotId === slotId ? { ...s, playerName: name } : s
    );
    persist({ ...lineup, slots: nextSlots });
  }

  function handleClearNames() {
    const nextSlots = lineup.slots.map((s) => ({ ...s, playerName: "" }));
    persist({ ...lineup, slots: nextSlots });
    setSwapSourceId(null);
    toast.info("Kadro temizlendi", "Tüm mevkiler boşaltıldı.");
  }

  function handleAutoFill() {
    const nextSlots = lineup.slots.map((s, idx) => ({
      ...s,
      playerName: s.playerName.trim() || QUICK_FRIENDS[idx] || `Oyuncu ${idx + 1}`,
    }));
    persist({ ...lineup, slots: nextSlots });
    toast.success("Eksik mevkiler dolduruldu", "Arkadaş havuzundan otomatik atama yapıldı.");
  }

  function formatShareText(): string {
    const grouped: Record<PlayerPosition, LineupSlot[]> = {
      GK: [],
      DEF: [],
      MID: [],
      FWD: [],
    };
    for (const slot of lineup.slots) {
      grouped[slot.role].push(slot);
    }
    const formatLine = (role: PlayerPosition, emoji: string) =>
      `${emoji} ${ROLE_LABELS[role]}: ${grouped[role]
        .map((s) => `${s.playerName.trim() || "(Boş)"} [${s.label}]`)
        .join(", ")}`;

    return [
      `⚽ *${lineup.teamName || "SahaSenin Takımı"} — Maç Kadrosu*`,
      `📋 Format: ${lineup.format} | Diziliş: *${lineup.formation}*`,
      ``,
      formatLine("GK", "🧤"),
      formatLine("DEF", "🛡️"),
      formatLine("MID", "⚙️"),
      formatLine("FWD", "🎯"),
      ``,
      `🏟️ SahaSenin Taktik Tahtası ile oluşturuldu`,
    ].join("\n");
  }

  async function handleCopySummary() {
    const summary = formatShareText();
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      toast.success("Kadro özeti kopyalandı", "WhatsApp grubunuza hemen yapıştırabilirsiniz.");
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error("Kopyalama başarısız", "Tarayıcı pano izni reddedildi.");
    }
  }

  return (
    <div className="lineup-layout">
      {/* Left: Tactical Pitch Board */}
      <Card variant="bento" padding="lg" className="lineup-board-card">
        <div className="lineup-toolbar">
          <div className="lineup-toolbar-group">
            <div className="segmented-tabs" role="tablist" aria-label="Saha formatı">
              {(["7v7", "8v8"] as MatchFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  role="tab"
                  aria-selected={lineup.format === fmt}
                  className={`segmented-tab ${lineup.format === fmt ? "segmented-tab-active" : ""}`}
                  onClick={() => handleFormatChange(fmt)}
                >
                  {fmt}
                </button>
              ))}
            </div>

            <div className="formation-pills" role="group" aria-label="Formasyon seçimi">
              {availableFormations.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`formation-pill ${lineup.formation === f.id ? "formation-pill-active" : ""}`}
                  onClick={() => applyFormation(lineup.format, f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <Badge variant={filledCount === lineup.slots.length ? "emerald" : "amber"} className="tabular-nums">
            {filledCount}/{lineup.slots.length} Oyuncu Hazır
          </Badge>
        </div>

        {activeFormationMeta && (
          <p style={{ margin: "0 0 0.85rem", fontSize: "0.84rem", color: "var(--text-muted)" }}>
            <strong style={{ color: "var(--text-strong)" }}>{activeFormationMeta.label}:</strong>{" "}
            {activeFormationMeta.description}
            {swapSourceId
              ? " · 🔄 Yer değiştirmek için sahadaki ikinci oyuncuya dokunun."
              : " · Oyuncu düzenlemek veya yer değiştirmek için bir mevkiye tıklayın."}
          </p>
        )}

        {/* Visual Halısaha Pitch */}
        <div className="tactical-pitch" role="region" aria-label="İnteraktif halısaha taktik krokisi">
          {/* Pitch Markings */}
          <div className="tactical-pitch-halfline" aria-hidden="true" />
          <div className="tactical-pitch-circle" aria-hidden="true" />
          <div className="tactical-pitch-spot" aria-hidden="true" />
          <div className="tactical-pitch-box tactical-pitch-box-top" aria-hidden="true" />
          <div className="tactical-pitch-box tactical-pitch-box-bottom" aria-hidden="true" />

          {/* Player Nodes */}
          {lineup.slots.map((slot) => {
            const isSelected = selectedSlot?.slotId === slot.slotId;
            const isSwapSource = swapSourceId === slot.slotId;
            const isEmpty = !slot.playerName.trim();

            return (
              <button
                key={slot.slotId}
                type="button"
                className={[
                  "pitch-node",
                  `pitch-node-${slot.role.toLowerCase()}`,
                  isSelected ? "pitch-node-selected" : "",
                  isSwapSource ? "pitch-node-swapping" : "",
                  isEmpty ? "pitch-node-empty" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={{ left: `${slot.xPercent}%`, top: `${slot.yPercent}%` }}
                onClick={() => handleSlotClick(slot.slotId)}
                aria-label={`${slot.label} mevkiinde ${slot.playerName || "boş slot"}`}
              >
                <span className="pitch-node-jersey">
                  {isEmpty ? "+" : getInitials(slot.playerName)}
                </span>
                <span className="pitch-node-name">
                  {slot.playerName.trim() || "Boş Mevki"}
                </span>
                <span className="pitch-node-role">{slot.label}</span>
              </button>
            );
          })}
        </div>

        <div className="lineup-board-actions">
          <Button
            variant="primary"
            size="sm"
            leftIcon={copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
            onClick={() => void handleCopySummary()}
          >
            {copied ? "Kadro Kopyalandı" : "Kadroyu Paylaş / Kopyala"}
          </Button>
          <Button variant="secondary" size="sm" onClick={handleAutoFill}>
            Boşları Doldur
          </Button>
          <Button variant="ghost" size="sm" onClick={handleClearNames}>
            Temizle
          </Button>
        </div>
      </Card>

      {/* Right: Team Details, Active Slot Editor & Squad Roster */}
      <div className="lineup-sidebar">
        <Card variant="bento" padding="md">
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.85rem" }}>
            <PitchIcon size={18} style={{ color: "var(--primary-bright)" }} />
            <h3 style={{ margin: 0, fontSize: "1.02rem" }}>Takım &amp; Seçili Mevki</h3>
          </div>

          <div className="form-field" style={{ marginBottom: "0.9rem" }}>
            <label htmlFor="lineup-team-name" className="form-label">
              Takım Adı
            </label>
            <input
              id="lineup-team-name"
              type="text"
              maxLength={40}
              value={lineup.teamName}
              onChange={(e) => persist({ ...lineup, teamName: e.target.value })}
              placeholder="Örn: Gece Kartalları FC"
            />
          </div>

          {selectedSlot && (
            <div className="selected-slot-box">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", marginBottom: "0.6rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <Badge variant={ROLE_BADGE_VARIANT[selectedSlot.role]}>
                    {selectedSlot.label} · {ROLE_LABELS[selectedSlot.role]}
                  </Badge>
                </div>
                <Button
                  variant={swapSourceId === selectedSlot.slotId ? "amber" : "ghost"}
                  size="sm"
                  onClick={() =>
                    setSwapSourceId((prev) =>
                      prev === selectedSlot.slotId ? null : selectedSlot.slotId
                    )
                  }
                >
                  {swapSourceId === selectedSlot.slotId ? "Hedef Seç..." : "⇄ Yer Değiştir"}
                </Button>
              </div>

              <div className="form-field">
                <label htmlFor="selected-slot-player" className="form-label">
                  Oyuncu Adı
                </label>
                <input
                  id="selected-slot-player"
                  type="text"
                  maxLength={28}
                  value={selectedSlot.playerName}
                  onChange={(e) => handlePlayerNameChange(selectedSlot.slotId, e.target.value)}
                  placeholder="Oyuncu veya arkadaş adı girin..."
                />
              </div>

              <div style={{ marginTop: "0.75rem" }}>
                <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-muted)", marginBottom: "0.4rem", textTransform: "uppercase" }}>
                  Hızlı Arkadaş Ata
                </div>
                <div className="quick-friend-chips">
                  {QUICK_FRIENDS.map((friend) => (
                    <button
                      key={friend}
                      type="button"
                      className={`friend-chip ${selectedSlot.playerName === friend ? "friend-chip-active" : ""}`}
                      onClick={() => handlePlayerNameChange(selectedSlot.slotId, friend)}
                    >
                      {friend}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Card>

        <Card variant="bento" padding="md">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.75rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <UsersIcon size={17} style={{ color: "var(--primary-bright)" }} />
              <h3 style={{ margin: 0, fontSize: "1rem" }}>Kadro Listesi</h3>
            </div>
            <span className="tabular-nums" style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
              {lineup.format} · {lineup.formation}
            </span>
          </div>

          <div className="roster-list">
            {lineup.slots.map((slot) => {
              const isSelected = selectedSlot?.slotId === slot.slotId;
              return (
                <div
                  key={slot.slotId}
                  className={`roster-row ${isSelected ? "roster-row-active" : ""}`}
                  onClick={() => handleSlotClick(slot.slotId)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleSlotClick(slot.slotId);
                    }
                  }}
                >
                  <Badge variant={ROLE_BADGE_VARIANT[slot.role]} style={{ minWidth: 46, justifyContent: "center" }}>
                    {slot.label}
                  </Badge>
                  <span style={{ flex: 1, fontWeight: 600, fontSize: "0.88rem", color: slot.playerName ? "var(--text-strong)" : "var(--text-muted)" }}>
                    {slot.playerName.trim() || "Mevki boş"}
                  </span>
                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    {ROLE_LABELS[slot.role]}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
