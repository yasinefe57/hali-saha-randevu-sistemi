"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  UsersIcon,
  WalletIcon,
} from "@/components/ui";
import { useToast } from "@/components/providers";
import { revampService } from "@/lib/revamp";
import type { SplitPayMatch, SplitPayParticipant } from "@/lib/revamp";

export function SplitPayTracker() {
  const toast = useToast();
  const [match, setMatch] = useState<SplitPayMatch>(() => revampService.getSplitPayMatch());
  const [newPlayerName, setNewPlayerName] = useState("");
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);
  const [copiedIban, setCopiedIban] = useState(false);

  useEffect(() => {
    setMatch(revampService.getSplitPayMatch());
  }, []);

  const stats = useMemo(() => {
    const count = Math.max(1, match.participants.length);
    const perPerson = Math.ceil(match.totalAmountTry / count);
    const paidCount = match.participants.filter((p) => p.paid).length;
    const unpaidCount = match.participants.length - paidCount;
    const collectedAmount = Math.min(match.totalAmountTry, paidCount * perPerson);
    const remainingAmount = Math.max(0, match.totalAmountTry - collectedAmount);
    const progressPercent =
      match.participants.length > 0
        ? Math.round((paidCount / match.participants.length) * 100)
        : 0;

    return {
      count,
      perPerson,
      paidCount,
      unpaidCount,
      collectedAmount,
      remainingAmount,
      progressPercent,
    };
  }, [match]);

  function persist(next: SplitPayMatch) {
    const saved = revampService.saveSplitPayMatch(next);
    setMatch(saved);
  }

  function handleTogglePaid(participantId: string) {
    const nextParticipants: SplitPayParticipant[] = match.participants.map((p) => {
      if (p.id !== participantId) return p;
      const nextPaid = !p.paid;
      return {
        id: p.id,
        name: p.name,
        paid: nextPaid,
        ...(nextPaid ? { paidAtIso: new Date().toISOString() } : {}),
      };
    });
    persist({ ...match, participants: nextParticipants });
  }

  function handleAddParticipant(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newPlayerName.trim();
    if (!trimmed) return;
    const created: SplitPayParticipant = {
      id: `p_${Date.now()}`,
      name: trimmed,
      paid: false,
    };
    persist({
      ...match,
      participants: [...match.participants, created],
    });
    setNewPlayerName("");
    toast.success("Oyuncu eklendi", `${trimmed} ödeme listesine eklendi.`);
  }

  function handleRemoveParticipant(participantId: string) {
    if (match.participants.length <= 2) {
      toast.warning("En az 2 oyuncu gerekli", "Bölüşüm için listede en az 2 kişi kalmalıdır.");
      return;
    }
    persist({
      ...match,
      participants: match.participants.filter((p) => p.id !== participantId),
    });
  }

  function handleQuickPlayerCount(targetCount: number) {
    const current = [...match.participants];
    if (current.length === targetCount) return;

    if (current.length > targetCount) {
      persist({ ...match, participants: current.slice(0, targetCount) });
    } else {
      const additions: SplitPayParticipant[] = [];
      for (let i = current.length + 1; i <= targetCount; i++) {
        additions.push({
          id: `p_auto_${Date.now()}_${i}`,
          name: `Oyuncu ${i}`,
          paid: false,
        });
      }
      persist({ ...match, participants: [...current, ...additions] });
    }
    toast.info("Kişi sayısı güncellendi", `Toplam ücret ${targetCount} kişiye bölündü.`);
  }

  async function handleCopyWhatsApp() {
    const text = revampService.formatSplitPayWhatsAppSummary(match);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhatsApp(true);
      toast.success(
        "WhatsApp özeti kopyalandı",
        "Saha adı, kişi başı tutar, IBAN ve ödeme listesi panoya alındı."
      );
      window.setTimeout(() => setCopiedWhatsApp(false), 2400);
    } catch {
      toast.error("Kopyalanamadı", "Tarayıcı pano erişimine izin vermedi.");
    }
  }

  async function handleCopyIban() {
    try {
      await navigator.clipboard.writeText(match.iban);
      setCopiedIban(true);
      toast.success("IBAN kopyalandı", match.iban);
      window.setTimeout(() => setCopiedIban(false), 2000);
    } catch {
      toast.error("IBAN kopyalanamadı");
    }
  }

  return (
    <div className="split-layout">
      {/* Top KPI Summary Strip */}
      <div className="split-kpi-grid">
        <Card variant="highlight" padding="md">
          <div className="split-kpi-label">Kişi Başı Tutar</div>
          <div className="split-kpi-value tabular-nums" style={{ color: "var(--primary-bright)" }}>
            {stats.perPerson.toLocaleString("tr-TR")} TL
          </div>
          <div className="split-kpi-sub tabular-nums">
            {match.totalAmountTry.toLocaleString("tr-TR")} TL ÷ {match.participants.length} kişi
          </div>
        </Card>

        <Card variant="bento" padding="md">
          <div className="split-kpi-label">Toplanan Tutar</div>
          <div className="split-kpi-value tabular-nums">
            {stats.collectedAmount.toLocaleString("tr-TR")} TL
          </div>
          <div className="split-kpi-sub tabular-nums">
            {stats.paidCount}/{match.participants.length} kişi ödedi (%{stats.progressPercent})
          </div>
        </Card>

        <Card variant="bento" padding="md">
          <div className="split-kpi-label">Kalan Bakiye</div>
          <div
            className="split-kpi-value tabular-nums"
            style={{ color: stats.remainingAmount === 0 ? "var(--primary-bright)" : "var(--accent-amber)" }}
          >
            {stats.remainingAmount.toLocaleString("tr-TR")} TL
          </div>
          <div className="split-kpi-sub tabular-nums">
            {stats.unpaidCount === 0 ? "Tüm ödemeler tamamlandı!" : `${stats.unpaidCount} kişi bekliyor`}
          </div>
        </Card>
      </div>

      {/* Main Split Grid */}
      <div className="split-main-grid">
        {/* Left: Match & IBAN Settings + WhatsApp CTA */}
        <Card variant="bento" padding="lg">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", marginBottom: "1rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <WalletIcon size={18} style={{ color: "var(--primary-bright)" }} />
              <h3 style={{ margin: 0, fontSize: "1.05rem" }}>Maç &amp; IBAN Bilgileri</h3>
            </div>
            <Badge variant={stats.progressPercent === 100 ? "emerald" : "amber"} className="tabular-nums">
              %{stats.progressPercent} Tamamlandı
            </Badge>
          </div>

          {/* Progress Bar */}
          <div className="split-progress-track" aria-label={`Ödeme ilerlemesi yüzde ${stats.progressPercent}`}>
            <div
              className="split-progress-fill"
              style={{ width: `${stats.progressPercent}%` }}
            />
          </div>

          <div className="form-stack" style={{ marginTop: "1rem" }}>
            <div className="form-field">
              <label htmlFor="split-venue" className="form-label">
                Saha Adı
              </label>
              <input
                id="split-venue"
                type="text"
                value={match.venueName}
                onChange={(e) => persist({ ...match, venueName: e.target.value })}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
              <div className="form-field">
                <label htmlFor="split-date" className="form-label">
                  Maç Günü
                </label>
                <input
                  id="split-date"
                  type="text"
                  value={match.matchDateLabel}
                  onChange={(e) => persist({ ...match, matchDateLabel: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label htmlFor="split-time" className="form-label">
                  Saat Aralığı
                </label>
                <input
                  id="split-time"
                  type="text"
                  value={match.matchTimeLabel}
                  onChange={(e) => persist({ ...match, matchTimeLabel: e.target.value })}
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="split-total" className="form-label">
                Toplam Saha Ücreti (TL)
              </label>
              <input
                id="split-total"
                type="number"
                min={100}
                step={50}
                className="tabular-nums"
                value={match.totalAmountTry}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  persist({ ...match, totalAmountTry: val });
                }}
              />
            </div>

            <div>
              <div className="form-label" style={{ marginBottom: "0.4rem" }}>
                Hızlı Kişi Sayısı
              </div>
              <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                {[12, 14, 16].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`formation-pill tabular-nums ${match.participants.length === preset ? "formation-pill-active" : ""}`}
                    onClick={() => handleQuickPlayerCount(preset)}
                  >
                    {preset} Kişi ({preset / 2}v{preset / 2})
                  </button>
                ))}
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="split-holder" className="form-label">
                IBAN Alıcı Adı
              </label>
              <input
                id="split-holder"
                type="text"
                value={match.ibanHolder}
                onChange={(e) => persist({ ...match, ibanHolder: e.target.value })}
              />
            </div>

            <div className="form-field">
              <label htmlFor="split-iban" className="form-label">
                IBAN Numarası
              </label>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <input
                  id="split-iban"
                  type="text"
                  className="tabular-nums"
                  value={match.iban}
                  onChange={(e) => persist({ ...match, iban: e.target.value })}
                  style={{ flex: 1 }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleCopyIban()}
                  aria-label="IBAN kopyala"
                >
                  {copiedIban ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                </Button>
              </div>
            </div>
          </div>

          <div style={{ marginTop: "1.25rem", display: "grid", gap: "0.6rem" }}>
            <Button
              variant="primary"
              size="lg"
              fullWidth
              leftIcon={copiedWhatsApp ? <CheckIcon size={17} /> : <CopyIcon size={17} />}
              onClick={() => void handleCopyWhatsApp()}
            >
              {copiedWhatsApp ? "WhatsApp Özeti Kopyalandı!" : "WhatsApp İçin Özeti Kopyala"}
            </Button>
            <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--text-muted)", textAlign: "center" }}>
              Maç saati, saha adı, kişi başı tutar, IBAN ve güncel ödeme listesi tek tıkla kopyalanır.
            </p>
          </div>
        </Card>

        {/* Right: Participant Payment Checklist */}
        <Card variant="bento" padding="lg">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", marginBottom: "1rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <UsersIcon size={18} style={{ color: "var(--primary-bright)" }} />
              <h3 style={{ margin: 0, fontSize: "1.05rem" }}>
                Oyuncu Ödeme Takibi ({match.participants.length})
              </h3>
            </div>
            <span className="tabular-nums" style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
              Kişi başı <strong style={{ color: "var(--text-strong)" }}>{stats.perPerson.toLocaleString("tr-TR")} TL</strong>
            </span>
          </div>

          {/* Add Participant Form */}
          <form onSubmit={handleAddParticipant} style={{ display: "flex", gap: "0.55rem", marginBottom: "1rem" }}>
            <input
              type="text"
              maxLength={32}
              value={newPlayerName}
              onChange={(e) => setNewPlayerName(e.target.value)}
              placeholder="Yeni oyuncu ekle (örn: Hakan T.)"
              style={{ flex: 1 }}
            />
            <Button type="submit" variant="secondary" size="sm">
              + Ekle
            </Button>
          </form>

          {/* Checklist */}
          <div className="split-participant-list">
            {match.participants.map((p, idx) => (
              <div
                key={p.id}
                className={`split-participant-row ${p.paid ? "split-participant-paid" : ""}`}
              >
                <button
                  type="button"
                  className="split-participant-toggle"
                  onClick={() => handleTogglePaid(p.id)}
                  aria-pressed={p.paid}
                >
                  <span className={`split-check-circle ${p.paid ? "split-check-circle-paid" : ""}`}>
                    {p.paid ? <CheckIcon size={13} /> : <span className="tabular-nums">{idx + 1}</span>}
                  </span>
                  <span style={{ textAlign: "left" }}>
                    <span className="split-participant-name">{p.name}</span>
                    <span className="split-participant-amount tabular-nums">
                      {stats.perPerson.toLocaleString("tr-TR")} TL
                    </span>
                  </span>
                </button>

                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <Badge variant={p.paid ? "emerald" : "amber"}>
                    {p.paid ? "Ödendi" : "Bekliyor"}
                  </Badge>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 30, height: 30 }}
                    onClick={() => handleRemoveParticipant(p.id)}
                    aria-label={`${p.name} oyuncusunu çıkar`}
                    title="Listeden çıkar"
                  >
                    <CloseIcon size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
