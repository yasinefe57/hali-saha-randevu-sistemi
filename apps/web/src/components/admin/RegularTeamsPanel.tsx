"use client";

import React, { useMemo, useState } from "react";
import { Badge, Card } from "@/components/ui";
import { ShieldCheckIcon, TrophyIcon, UsersIcon } from "@/components/ui/Icons";
import { revampService, type RegularTeamSummary } from "@/lib/revamp";

export interface ReportBookingRowInput {
  customerName: string;
  startTime: string;
  status: string;
  totalAmountKurus: number;
}

export interface RegularTeamsPanelProps {
  reportRows?: ReportBookingRowInput[] | undefined;
}

type TierFilter = "ALL" | RegularTeamSummary["loyaltyTier"];

function tierBadgeVariant(tier: RegularTeamSummary["loyaltyTier"]) {
  if (tier === "Altın Müdavim") return "amber" as const;
  if (tier === "Gümüş Müdavim") return "sky" as const;
  return "emerald" as const;
}

export function RegularTeamsPanel({ reportRows = [] }: RegularTeamsPanelProps) {
  const [tierFilter, setTierFilter] = useState<TierFilter>("ALL");

  const teams = useMemo<RegularTeamSummary[]>(() => {
    const baseTeams = revampService.getRegularTeams();

    // Aggregate real frequent customers from reportRows if present
    const byCustomer = new Map<
      string,
      { count: number; totalKurus: number; completedOrConfirmed: number; lastSlot: string }
    >();

    for (const row of reportRows) {
      const name = (row.customerName ?? "").trim();
      if (!name || name.toLowerCase() === "müşteri") continue;
      const cur = byCustomer.get(name) ?? {
        count: 0,
        totalKurus: 0,
        completedOrConfirmed: 0,
        lastSlot: row.startTime,
      };
      cur.count += 1;
      if (row.status === "CONFIRMED" || row.status === "COMPLETED") {
        cur.totalKurus += row.totalAmountKurus;
        cur.completedOrConfirmed += 1;
      }
      cur.lastSlot = row.startTime;
      byCustomer.set(name, cur);
    }

    const derivedFromLive: RegularTeamSummary[] = Array.from(byCustomer.entries())
      .filter(([, stats]) => stats.count >= 2)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 4)
      .map(([name, stats], idx) => {
        const tier: RegularTeamSummary["loyaltyTier"] =
          stats.count >= 15
            ? "Altın Müdavim"
            : stats.count >= 6
              ? "Gümüş Müdavim"
              : "Düzenli Takım";
        const reliability =
          stats.count > 0
            ? Math.min(100, Math.round((stats.completedOrConfirmed / stats.count) * 100))
            : 95;
        return {
          id: `live-team-${idx}`,
          teamName: name,
          captainName: name,
          totalMatches: stats.count,
          totalSpendTry: Math.round(stats.totalKurus / 100),
          favoriteSlot: `Genelde ${stats.lastSlot}`,
          loyaltyTier: tier,
          reliabilityPercent: Math.max(80, reliability),
        };
      });

    if (derivedFromLive.length >= 3) {
      return derivedFromLive;
    }

    // Merge live derived teams with seed regular teams without duplicates
    const existingNames = new Set(derivedFromLive.map((t) => t.teamName.toLowerCase()));
    return [
      ...derivedFromLive,
      ...baseTeams.filter((b) => !existingNames.has(b.teamName.toLowerCase())),
    ];
  }, [reportRows]);

  const filtered =
    tierFilter === "ALL" ? teams : teams.filter((t) => t.loyaltyTier === tierFilter);

  const totalRegularSpend = teams.reduce((acc, t) => acc + t.totalSpendTry, 0);

  return (
    <Card variant="bento" className="admin-regulars-card">
      <div className="admin-section-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            <h2 className="admin-section-title">
              <TrophyIcon size={19} style={{ color: "var(--accent-amber)" }} />
              <span>Müdavim Takım Listesi</span>
            </h2>
            <Badge variant="amber">{teams.length} Sadık Takım</Badge>
          </div>
          <p className="admin-section-desc">
            Tesisinize düzenli gelen takımlar · Toplam hacim:{" "}
            <strong className="tabular-nums">{totalRegularSpend.toLocaleString("tr-TR")} TL</strong>
          </p>
        </div>

        <div className="admin-filter-chips" role="tablist" aria-label="Sadakat seviyesi filtresi">
          {(["ALL", "Altın Müdavim", "Gümüş Müdavim", "Düzenli Takım"] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              role="tab"
              aria-selected={tierFilter === tier}
              className={`admin-chip-btn ${tierFilter === tier ? "active" : ""}`}
              onClick={() => setTierFilter(tier)}
            >
              {tier === "ALL" ? "Tümü" : tier}
            </button>
          ))}
        </div>
      </div>

      <div className="admin-regulars-grid">
        {filtered.map((team, idx) => (
          <div key={team.id} className="admin-regular-item hover-lift">
            <div className="admin-regular-top">
              <div className="admin-regular-rank tabular-nums">#{idx + 1}</div>
              <div className="admin-regular-identity">
                <strong>{team.teamName}</strong>
                <span>
                  <UsersIcon size={12} /> Kaptan: {team.captainName}
                </span>
              </div>
              <Badge variant={tierBadgeVariant(team.loyaltyTier)}>{team.loyaltyTier}</Badge>
            </div>

            <div className="admin-regular-stats">
              <div>
                <span className="admin-regular-stat-label">Toplam Maç</span>
                <strong className="tabular-nums">{team.totalMatches}</strong>
              </div>
              <div>
                <span className="admin-regular-stat-label">Toplam Harcama</span>
                <strong className="tabular-nums" style={{ color: "var(--primary-bright)" }}>
                  {team.totalSpendTry.toLocaleString("tr-TR")} TL
                </strong>
              </div>
              <div>
                <span className="admin-regular-stat-label">Favori Slot</span>
                <strong className="tabular-nums">{team.favoriteSlot}</strong>
              </div>
            </div>

            <div className="admin-regular-reliability">
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                <ShieldCheckIcon size={13} style={{ color: "var(--primary-bright)" }} />
                Katılım Güvenilirliği
              </span>
              <strong className="tabular-nums">%{team.reliabilityPercent}</strong>
            </div>
            <div className="admin-progress-track">
              <div
                className="admin-progress-fill admin-progress-emerald"
                style={{ width: `${team.reliabilityPercent}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
