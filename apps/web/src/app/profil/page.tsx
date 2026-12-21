"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Badge,
  Button,
  CalendarIcon,
  Card,
  CheckIcon,
  Modal,
  PitchIcon,
  ShieldCheckIcon,
  TrophyIcon,
  UserIcon,
} from "@/components/ui";
import { useToast } from "@/components/providers";
import { revampService } from "@/lib/revamp";
import type {
  MvpVoteRecord,
  PlayerAttributes,
  PlayerPosition,
  PlayerProfileCard,
} from "@/lib/revamp";

interface AuthMeData {
  userId: string;
  email: string;
  fullName: string;
  systemRole: string;
}

const STAT_META: { key: keyof PlayerAttributes; short: string; label: string }[] = [
  { key: "pace", short: "HIZ", label: "Hız & Sprint" },
  { key: "shooting", short: "ŞUT", label: "Şut & Bitiricilik" },
  { key: "passing", short: "PAS", label: "Pas & Vizyon" },
  { key: "dribbling", short: "ÇAL", label: "Çalım & Kontrol" },
  { key: "defending", short: "DEF", label: "Defans & Pozisyon" },
  { key: "physical", short: "FİZ", label: "Fizik & Dayanıklılık" },
];

const POSITION_NAMES: Record<PlayerPosition, string> = {
  GK: "Kaleci (KL)",
  DEF: "Defans (DEF)",
  MID: "Orta Saha (OS)",
  FWD: "Forvet (FV)",
};

const TEAMMATES_SUGGESTIONS = [
  "Arda S.",
  "Emre K.",
  "Volkan T.",
  "Burak Y.",
  "Kaan B.",
  "Mert A.",
  "Serdar M.",
  "Yasin Demir",
];

function computeOverall(attrs: PlayerAttributes): number {
  const values = Object.values(attrs);
  const avg = values.reduce((acc, v) => acc + v, 0) / values.length;
  return Math.round(avg);
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0] ?? "SS";
  const last = parts[parts.length - 1];
  if (parts.length === 1 || !last) return first.slice(0, 2).toUpperCase();
  return `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase();
}

export default function ProfilPage() {
  const toast = useToast();
  const [profile, setProfile] = useState<PlayerProfileCard>(() => revampService.getPlayerProfile());
  const [votes, setVotes] = useState<MvpVoteRecord[]>(() => revampService.getMvpVotes());
  const [authUser, setAuthUser] = useState<AuthMeData | null>(null);

  // MVP Voting Modal state
  const [voteModalOpen, setVoteModalOpen] = useState(false);
  const [voteMatchLabel, setVoteMatchLabel] = useState("Kadıköy Arena · 22:00 Maçı");
  const [voteMvpName, setVoteMvpName] = useState("Arda S.");
  const [voteFairPlayName, setVoteFairPlayName] = useState("Volkan T.");
  const [voteComment, setVoteComment] = useState("");

  // Edit Card Modal state
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [draftProfile, setDraftProfile] = useState<PlayerProfileCard>(profile);

  useEffect(() => {
    const loadedProfile = revampService.getPlayerProfile();
    setProfile(loadedProfile);
    setDraftProfile(loadedProfile);
    setVotes(revampService.getMvpVotes());

    let active = true;
    async function loadMe() {
      try {
        const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
        if (!active || !res.ok) return;
        const json = (await res.json()) as { data?: AuthMeData };
        if (json.data) {
          setAuthUser(json.data);
        }
      } catch {
        // Optional enhancement; ignore if guest/offline
      }
    }
    void loadMe();
    return () => {
      active = false;
    };
  }, []);

  function handleSyncAuthName() {
    if (!authUser?.fullName) return;
    const updated = revampService.savePlayerProfile({
      ...profile,
      fullName: authUser.fullName,
    });
    setProfile(updated);
    setDraftProfile(updated);
    toast.success("Kart güncellendi", `Oyuncu adı "${authUser.fullName}" olarak eşlendi.`);
  }

  function handleOpenEdit() {
    setDraftProfile(profile);
    setEditModalOpen(true);
  }

  function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    const overallRating = computeOverall(draftProfile.attributes);
    const saved = revampService.savePlayerProfile({
      ...draftProfile,
      overallRating,
    });
    setProfile(saved);
    setEditModalOpen(false);
    toast.success("Oyuncu kartın kaydedildi", `Genel reytingin ${overallRating} OVR olarak güncellendi.`);
  }

  function handleSubmitVote(e: React.FormEvent) {
    e.preventDefault();
    if (!voteMatchLabel.trim() || !voteMvpName.trim() || !voteFairPlayName.trim()) {
      toast.error("Eksik seçim", "Lütfen maç bilgisi, MVP ve Fair-Play adaylarını doldurun.");
      return;
    }

    revampService.submitMvpVote({
      matchLabel: voteMatchLabel.trim(),
      mvpPlayerName: voteMvpName.trim(),
      fairPlayPlayerName: voteFairPlayName.trim(),
      ...(voteComment.trim() ? { comment: voteComment.trim() } : {}),
    });

    setVotes(revampService.getMvpVotes());
    setVoteComment("");
    setVoteModalOpen(false);
    toast.success(
      "Oyun kaydedildi! 🏆",
      `MVP: ${voteMvpName.trim()} · Fair-Play: ${voteFairPlayName.trim()}`
    );
  }

  return (
    <main className="page-shell">
      {/* Header */}
      <div className="section-header" style={{ marginBottom: "1.4rem" }}>
        <div>
          <div className="section-eyebrow">Oyuncu Kimliği &amp; Sosyal İtibar</div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.7rem, 3vw, 2.3rem)" }}>
            Oyuncu Kartım &amp; MVP Oylaması
          </h1>
          <p className="section-desc">
            Halısaha performans istatistikleriniz, katılım güvenilirlik puanınız ve maç sonrası
            Maçın Adamı / Fair-Play oylamalarınız tek ekranda.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <Button variant="secondary" size="sm" onClick={handleOpenEdit}>
            Kartı Düzenle
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<TrophyIcon size={15} />}
            onClick={() => setVoteModalOpen(true)}
          >
            MVP &amp; Fair-Play Oyla
          </Button>
        </div>
      </div>

      {/* Logged-in Account Banner (Read-only integration with /api/auth/me) */}
      {authUser && (
        <Card variant="glass" padding="sm" style={{ marginBottom: "1.25rem" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontSize: "0.86rem" }}>
              <Badge variant="emerald" dot>
                Oturum Açık
              </Badge>
              <span>
                <strong style={{ color: "var(--text-strong)" }}>{authUser.fullName}</strong> ({authUser.email})
              </span>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              {authUser.fullName && authUser.fullName !== profile.fullName && (
                <Button variant="secondary" size="sm" onClick={handleSyncAuthName}>
                  Hesap Adını Karta Aktar
                </Button>
              )}
              <Link href="/hesabim/oturumlar" className="btn btn-ghost btn-sm">
                Güvenlik &amp; Oturumlar →
              </Link>
            </div>
          </div>
        </Card>
      )}

      {/* Main Profile Grid */}
      <div className="profile-grid">
        {/* Left: FIFA / FC Style Dynamic Player Card */}
        <div className="fifa-card-column">
          <div className="fifa-card" aria-label="FIFA tarzı oyuncu kartı">
            <div className="fifa-card-glow" aria-hidden="true" />
            <div className="fifa-card-top">
              <div className="fifa-rating-col">
                <span className="fifa-overall tabular-nums">{profile.overallRating}</span>
                <span className="fifa-pos">{profile.preferredPosition}</span>
                <span className="fifa-foot">{profile.preferredFoot}</span>
              </div>

              <div className="fifa-avatar-wrap">
                <div className="fifa-avatar-ring">
                  <span className="fifa-avatar-initials">{getInitials(profile.fullName)}</span>
                </div>
                <span className="fifa-reliability-pill tabular-nums">
                  <ShieldCheckIcon size={13} />
                  %{profile.reliabilityPercent} Katılım
                </span>
              </div>
            </div>

            <div className="fifa-identity">
              <h2 className="fifa-name">{profile.fullName}</h2>
              <div className="fifa-nickname">{profile.nickname}</div>
            </div>

            <div className="fifa-divider" aria-hidden="true" />

            <div className="fifa-stats-grid tabular-nums">
              {STAT_META.map((stat) => (
                <div key={stat.key} className="fifa-stat-cell">
                  <span className="fifa-stat-val">{profile.attributes[stat.key]}</span>
                  <span className="fifa-stat-code">{stat.short}</span>
                </div>
              ))}
            </div>

            <div className="fifa-card-footer tabular-nums">
              <span>{profile.totalMatches} Maç</span>
              <span>·</span>
              <span>{profile.mvpCount} MVP</span>
              <span>·</span>
              <span>★ {profile.fairPlayScore.toFixed(1)} Fair-Play</span>
            </div>
          </div>

          <div style={{ display: "flex", gap: "0.6rem", marginTop: "0.9rem" }}>
            <Link href="/rezervasyonlarim" className="btn btn-secondary btn-sm" style={{ flex: 1 }}>
              <CalendarIcon size={14} />
              Maçlarım
            </Link>
            <Link href="/kadro" className="btn btn-secondary btn-sm" style={{ flex: 1 }}>
              <PitchIcon size={14} />
              Taktik Tahtası
            </Link>
          </div>
        </div>

        {/* Right: Trust KPIs, 6 Attribute Bars & MVP Voting History */}
        <div className="profile-details-col">
          {/* Trust & Career Summary Bento Row */}
          <div className="profile-kpi-grid">
            <Card variant="highlight" padding="md">
              <div className="split-kpi-label">Güvenilirlik Puanı</div>
              <div className="split-kpi-value tabular-nums" style={{ color: "var(--primary-bright)" }}>
                %{profile.reliabilityPercent}
              </div>
              <div className="split-kpi-sub">Son 20 maçta sıfır no-show</div>
            </Card>

            <Card variant="bento" padding="md">
              <div className="split-kpi-label">Toplam Maç</div>
              <div className="split-kpi-value tabular-nums">{profile.totalMatches}</div>
              <div className="split-kpi-sub">{POSITION_NAMES[profile.preferredPosition]}</div>
            </Card>

            <Card variant="bento" padding="md">
              <div className="split-kpi-label">MVP Ödülü</div>
              <div className="split-kpi-value tabular-nums" style={{ color: "var(--accent-amber)" }}>
                {profile.mvpCount}
              </div>
              <div className="split-kpi-sub">Fair-Play ★ {profile.fairPlayScore.toFixed(1)} / 5.0</div>
            </Card>
          </div>

          {/* 6-Attribute Performance Bars */}
          <Card variant="bento" padding="lg">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <UserIcon size={18} style={{ color: "var(--primary-bright)" }} />
                <h3 style={{ margin: 0, fontSize: "1.05rem" }}>6&apos;lı Sportif Özellik Analizi</h3>
              </div>
              <Badge variant="emerald" className="tabular-nums">
                {profile.overallRating} OVR
              </Badge>
            </div>

            <div className="attr-bars-grid">
              {STAT_META.map((stat) => {
                const value = profile.attributes[stat.key];
                const tone =
                  value >= 85
                    ? "var(--primary-neon)"
                    : value >= 75
                      ? "var(--accent-sky)"
                      : "var(--accent-amber)";

                return (
                  <div key={stat.key} className="attr-bar-item">
                    <div className="attr-bar-head">
                      <span>
                        <strong style={{ color: "var(--text-strong)" }}>{stat.short}</strong>{" "}
                        <span style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>
                          · {stat.label}
                        </span>
                      </span>
                      <strong className="tabular-nums" style={{ color: tone }}>
                        {value}
                      </strong>
                    </div>
                    <div className="attr-bar-track">
                      <div
                        className="attr-bar-fill"
                        style={{ width: `${Math.min(100, Math.max(10, value))}%`, background: tone }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* MVP & Fair-Play Voting Section */}
          <Card variant="bento" padding="lg">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <TrophyIcon size={18} style={{ color: "var(--accent-amber)" }} />
                <h3 style={{ margin: 0, fontSize: "1.05rem" }}>
                  Maç Sonrası MVP &amp; Fair-Play Oylamaları ({votes.length})
                </h3>
              </div>
              <Button
                variant="amber"
                size="sm"
                leftIcon={<TrophyIcon size={14} />}
                onClick={() => setVoteModalOpen(true)}
              >
                Yeni Oy Ver
              </Button>
            </div>

            <div className="mvp-history-list">
              {votes.map((vote) => (
                <div key={vote.id} className="mvp-history-row">
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                    <strong style={{ color: "var(--text-strong)", fontSize: "0.94rem" }}>
                      {vote.matchLabel}
                    </strong>
                    <span className="tabular-nums" style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                      {new Date(vote.votedAtIso).toLocaleDateString("tr-TR")}
                    </span>
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.5rem" }}>
                    <Badge variant="amber">🏆 MVP: {vote.mvpPlayerName}</Badge>
                    <Badge variant="emerald">🤝 Fair-Play: {vote.fairPlayPlayerName}</Badge>
                  </div>

                  {vote.comment && (
                    <p style={{ margin: "0.45rem 0 0", fontSize: "0.84rem", color: "var(--text-secondary)" }}>
                      &ldquo;{vote.comment}&rdquo;
                    </p>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* MVP & Fair-Play Voting Modal */}
      <Modal
        open={voteModalOpen}
        onClose={() => setVoteModalOpen(false)}
        title="Maçın Adamı (MVP) & Fair-Play Oylaması"
        description="Maç sonunda en iyi performansı gösteren ve en centilmen oyuncuyu seçin."
        size="md"
      >
        <form onSubmit={handleSubmitVote} className="form-stack">
          <div className="form-field">
            <label htmlFor="vote-match" className="form-label">
              Maç Bilgisi
            </label>
            <input
              id="vote-match"
              type="text"
              required
              value={voteMatchLabel}
              onChange={(e) => setVoteMatchLabel(e.target.value)}
              placeholder="Örn: Kadıköy Arena · 22:00 Maçı"
            />
          </div>

          <div className="form-field">
            <label htmlFor="vote-mvp" className="form-label">
              🏆 Maçın Adamı (MVP)
            </label>
            <input
              id="vote-mvp"
              type="text"
              required
              value={voteMvpName}
              onChange={(e) => setVoteMvpName(e.target.value)}
              placeholder="Oyuncu adı"
            />
            <div className="quick-friend-chips" style={{ marginTop: "0.35rem" }}>
              {TEAMMATES_SUGGESTIONS.map((name) => (
                <button
                  key={`mvp-${name}`}
                  type="button"
                  className={`friend-chip ${voteMvpName === name ? "friend-chip-active" : ""}`}
                  onClick={() => setVoteMvpName(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="vote-fairplay" className="form-label">
              🤝 Fair-Play Ödülü
            </label>
            <input
              id="vote-fairplay"
              type="text"
              required
              value={voteFairPlayName}
              onChange={(e) => setVoteFairPlayName(e.target.value)}
              placeholder="Centilmen oyuncu adı"
            />
            <div className="quick-friend-chips" style={{ marginTop: "0.35rem" }}>
              {TEAMMATES_SUGGESTIONS.map((name) => (
                <button
                  key={`fp-${name}`}
                  type="button"
                  className={`friend-chip ${voteFairPlayName === name ? "friend-chip-active" : ""}`}
                  onClick={() => setVoteFairPlayName(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="vote-comment" className="form-label">
              Maç Yorumu (İsteğe bağlı)
            </label>
            <textarea
              id="vote-comment"
              rows={2}
              maxLength={180}
              value={voteComment}
              onChange={(e) => setVoteComment(e.target.value)}
              placeholder="Örn: Son dakika golü ve harika asistler!"
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", marginTop: "0.4rem" }}>
            <Button type="button" variant="ghost" size="sm" onClick={() => setVoteModalOpen(false)}>
              Vazgeç
            </Button>
            <Button type="submit" variant="primary" size="sm" leftIcon={<CheckIcon size={15} />}>
              Oyu Kaydet
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Player Card Modal */}
      <Modal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title="Oyuncu Kartını Özelleştir"
        description="Kart adınız, mevkiniz ve 6 sportif özelliğinizi güncelleyin."
        size="md"
      >
        <form onSubmit={handleSaveProfile} className="form-stack">
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
            <div className="form-field">
              <label htmlFor="edit-fullname" className="form-label">
                Ad Soyad
              </label>
              <input
                id="edit-fullname"
                type="text"
                required
                value={draftProfile.fullName}
                onChange={(e) => setDraftProfile({ ...draftProfile, fullName: e.target.value })}
              />
            </div>

            <div className="form-field">
              <label htmlFor="edit-nickname" className="form-label">
                Lakap / Forma Notu
              </label>
              <input
                id="edit-nickname"
                type="text"
                value={draftProfile.nickname}
                onChange={(e) => setDraftProfile({ ...draftProfile, nickname: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
            <div className="form-field">
              <label htmlFor="edit-pos" className="form-label">
                Ana Mevki
              </label>
              <select
                id="edit-pos"
                value={draftProfile.preferredPosition}
                onChange={(e) =>
                  setDraftProfile({
                    ...draftProfile,
                    preferredPosition: e.target.value as PlayerPosition,
                  })
                }
              >
                <option value="GK">Kaleci (GK)</option>
                <option value="DEF">Defans (DEF)</option>
                <option value="MID">Orta Saha (MID)</option>
                <option value="FWD">Forvet (FWD)</option>
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="edit-foot" className="form-label">
                Tercih Edilen Ayak
              </label>
              <select
                id="edit-foot"
                value={draftProfile.preferredFoot}
                onChange={(e) =>
                  setDraftProfile({
                    ...draftProfile,
                    preferredFoot: e.target.value as PlayerProfileCard["preferredFoot"],
                  })
                }
              >
                <option value="Sağ">Sağ</option>
                <option value="Sol">Sol</option>
                <option value="Çift Ayak">Çift Ayak</option>
              </select>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
            {STAT_META.map((stat) => (
              <div key={stat.key} className="form-field">
                <label htmlFor={`edit-stat-${stat.key}`} className="form-label tabular-nums">
                  {stat.short} ({stat.label}): {draftProfile.attributes[stat.key]}
                </label>
                <input
                  id={`edit-stat-${stat.key}`}
                  type="range"
                  min={50}
                  max={99}
                  value={draftProfile.attributes[stat.key]}
                  onChange={(e) =>
                    setDraftProfile({
                      ...draftProfile,
                      attributes: {
                        ...draftProfile.attributes,
                        [stat.key]: Number(e.target.value),
                      },
                    })
                  }
                />
              </div>
            ))}
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "0.5rem" }}>
            <Badge variant="emerald" className="tabular-nums">
              Tahmini Reyting: {computeOverall(draftProfile.attributes)} OVR
            </Badge>
            <div style={{ display: "flex", gap: "0.6rem" }}>
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditModalOpen(false)}>
                Vazgeç
              </Button>
              <Button type="submit" variant="primary" size="sm">
                Kaydet
              </Button>
            </div>
          </div>
        </form>
      </Modal>
    </main>
  );
}
