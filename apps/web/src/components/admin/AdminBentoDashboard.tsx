"use client";

import React from "react";
import { kurusToTlString } from "@halisaha/shared";
import { Badge, Button, Card } from "@/components/ui";
import {
  ArrowRightIcon,
  BoltIcon,
  CalendarIcon,
  ClockIcon,
  DashboardIcon,
  ShieldCheckIcon,
  WalletIcon,
} from "@/components/ui/Icons";

export interface AdminReportMetrics {
  dailyRevenueKurus: number;
  weeklyRevenueKurus: number;
  collectedDepositKurus: number;
  refundedKurus: number;
  netCollectedKurus: number;
  totalBookingsWeek: number;
  confirmedWeek: number;
  cancellationRatePercent: number;
  byPitch: Array<{
    pitchId: string;
    pitchName: string;
    bookingCount: number;
    revenueKurus: number;
  }>;
}

export interface AdminBentoDashboardProps {
  tenantId: string;
  selectedDate: string;
  occupancyPercent: number;
  occupiedSlotsCount: number;
  totalBookableSlotsCount: number;
  pendingApprovalsCount: number;
  activeWaitlistCount: number;
  metrics: AdminReportMetrics;
  activePitchesCount: number;
  totalPitchesCount: number;
  onJumpTab: (tab: "calendar" | "payments" | "waitlist" | "pitches") => void;
}

export function AdminBentoDashboard({
  tenantId,
  selectedDate,
  occupancyPercent,
  occupiedSlotsCount,
  totalBookableSlotsCount,
  pendingApprovalsCount,
  activeWaitlistCount,
  metrics,
  activePitchesCount,
  totalPitchesCount,
  onJumpTab,
}: AdminBentoDashboardProps) {
  const occupancyVariant =
    occupancyPercent >= 75 ? "emerald" : occupancyPercent >= 40 ? "amber" : "sky";

  return (
    <section aria-label="İşletme Özet Göstergeleri" className="admin-bento-grid">
      {/* 1. Günlük & Haftalık Gelir */}
      <Card variant="highlight" className="admin-kpi-card admin-bento-span-4">
        <div className="admin-kpi-head">
          <div className="admin-kpi-icon admin-kpi-icon-emerald">
            <WalletIcon size={20} />
          </div>
          <Badge variant="emerald" dot>
            Canlı Gelir
          </Badge>
        </div>

        <div className="admin-kpi-label">Haftalık Toplam Gelir</div>
        <div className="admin-kpi-value tabular-nums">
          {kurusToTlString(metrics.weeklyRevenueKurus)}
        </div>

        <div className="admin-kpi-subrow">
          <span className="admin-kpi-sub-label">Seçili Gün ({selectedDate})</span>
          <strong className="admin-kpi-sub-val tabular-nums">
            {kurusToTlString(metrics.dailyRevenueKurus)}
          </strong>
        </div>

        <div className="admin-kpi-footer">
          <span className="tabular-nums">
            {metrics.confirmedWeek} kesinleşen · %{metrics.cancellationRatePercent} iptal
          </span>
          <a
            href={`/api/tenants/${encodeURIComponent(tenantId)}/reports/export`}
            target="_blank"
            rel="noreferrer"
            className="admin-inline-link"
          >
            CSV İndir
          </a>
        </div>
      </Card>

      {/* 2. Doluluk Oranı */}
      <Card variant="bento" className="admin-kpi-card admin-bento-span-3">
        <div className="admin-kpi-head">
          <div className="admin-kpi-icon admin-kpi-icon-sky">
            <DashboardIcon size={20} />
          </div>
          <Badge variant={occupancyVariant}>
            {occupancyPercent >= 75 ? "Yüksek Yoğunluk" : occupancyPercent >= 40 ? "Dengeli" : "Fırsat Var"}
          </Badge>
        </div>

        <div className="admin-kpi-label">Günlük Doluluk Oranı</div>
        <div className="admin-kpi-value tabular-nums">%{occupancyPercent}</div>

        <div className="admin-progress-track" role="progressbar" aria-valuenow={occupancyPercent} aria-valuemin={0} aria-valuemax={100}>
          <div
            className="admin-progress-fill admin-progress-emerald"
            style={{ width: `${Math.min(100, Math.max(0, occupancyPercent))}%` }}
          />
        </div>

        <div className="admin-kpi-footer">
          <span className="tabular-nums">
            {occupiedSlotsCount} / {totalBookableSlotsCount} slot dolu
          </span>
          <button
            type="button"
            className="admin-inline-link"
            onClick={() => onJumpTab("calendar")}
          >
            Takvime Git <ArrowRightIcon size={13} />
          </button>
        </div>
      </Card>

      {/* 3. Bekleyen Onaylar */}
      <Card variant="bento" className="admin-kpi-card admin-bento-span-2">
        <div className="admin-kpi-head">
          <div className="admin-kpi-icon admin-kpi-icon-amber">
            <ClockIcon size={20} />
          </div>
          {pendingApprovalsCount > 0 ? (
            <Badge variant="amber" dot>
              Aksiyon
            </Badge>
          ) : (
            <Badge variant="emerald">Temiz</Badge>
          )}
        </div>

        <div className="admin-kpi-label">Bekleyen Onay</div>
        <div className="admin-kpi-value tabular-nums">{pendingApprovalsCount}</div>

        <div className="admin-kpi-subrow">
          <span className="admin-kpi-sub-label">Bekleme Listesi</span>
          <strong className="admin-kpi-sub-val tabular-nums">{activeWaitlistCount} talep</strong>
        </div>

        <div className="admin-kpi-footer">
          <button
            type="button"
            className="admin-inline-link"
            onClick={() => onJumpTab("waitlist")}
          >
            Kuyruğu Gör <ArrowRightIcon size={13} />
          </button>
        </div>
      </Card>

      {/* 4. Aktif Kapora Tutarı */}
      <Card variant="bento" className="admin-kpi-card admin-bento-span-3">
        <div className="admin-kpi-head">
          <div className="admin-kpi-icon admin-kpi-icon-emerald">
            <ShieldCheckIcon size={20} />
          </div>
          <Badge variant="neutral">Güvenli Havuz</Badge>
        </div>

        <div className="admin-kpi-label">Aktif Kapora Tutarı</div>
        <div className="admin-kpi-value tabular-nums">
          {kurusToTlString(metrics.netCollectedKurus)}
        </div>

        <div className="admin-kpi-subrow">
          <span className="admin-kpi-sub-label">Brüt Tahsilat</span>
          <strong className="admin-kpi-sub-val tabular-nums">
            {kurusToTlString(metrics.collectedDepositKurus)}
          </strong>
        </div>

        <div className="admin-kpi-footer">
          <span className="tabular-nums">
            {activePitchesCount}/{totalPitchesCount} saha aktif
          </span>
          <button
            type="button"
            className="admin-inline-link"
            onClick={() => onJumpTab("payments")}
          >
            Ödemeler <ArrowRightIcon size={13} />
          </button>
        </div>
      </Card>

      {/* 5. Saha Bazlı Performans Şeridi (eğer birden fazla saha varsa) */}
      {metrics.byPitch.length > 0 && (
        <Card variant="glass" padding="sm" className="admin-bento-span-12">
          <div className="admin-pitch-strip-head">
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <BoltIcon size={16} style={{ color: "var(--primary-bright)" }} />
              <strong style={{ fontSize: "0.9rem" }}>Saha Bazlı Haftalık Performans</strong>
            </div>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<CalendarIcon size={14} />}
              onClick={() => onJumpTab("pitches")}
            >
              Sahaları Yönet
            </Button>
          </div>
          <div className="admin-pitch-strip-grid">
            {metrics.byPitch.slice(0, 6).map((p) => (
              <div key={p.pitchId} className="admin-pitch-mini-card">
                <div className="admin-pitch-mini-name">{p.pitchName}</div>
                <div className="admin-pitch-mini-meta tabular-nums">
                  <span>{p.bookingCount} maç</span>
                  <strong>{kurusToTlString(p.revenueKurus)}</strong>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </section>
  );
}
