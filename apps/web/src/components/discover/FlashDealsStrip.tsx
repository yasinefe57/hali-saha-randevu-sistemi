"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { revampService } from "@/lib/revamp";
import type { FlashDeal } from "@/lib/revamp";
import { ArrowRightIcon, Badge, BoltIcon, ClockIcon, MapPinIcon } from "@/components/ui";

function formatCountdown(targetIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((new Date(targetIso).getTime() - nowMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function FlashDealsStrip() {
  const [deals, setDeals] = useState<FlashDeal[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setDeals(revampService.getFlashDeals());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  if (deals.length === 0) return null;

  return (
    <section className="section-block" aria-labelledby="flash-deals-heading">
      <div className="section-header">
        <div>
          <div className="section-eyebrow" style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", color: "var(--accent-amber-text)" }}>
            <BoltIcon size={15} />
            <span>Son Dakika Fırsatları · Başlamasına &lt;3 Saat</span>
          </div>
          <h2 id="flash-deals-heading" className="section-title">
            Anlık İndirimli Boş Sahalar
          </h2>
          <p className="section-desc">
            Maç saatine 3 saatten az kalan boş slotlarda dinamik indirimleri yakala, tek tıkla kilitle.
          </p>
        </div>
        <Link href="/sahalar?flash=1" className="btn btn-secondary btn-sm">
          Tüm Fırsatları Gör
          <ArrowRightIcon size={15} />
        </Link>
      </div>

      <div className="flash-deals-grid">
        {deals.map((deal) => (
          <article key={deal.id} className="flash-deal-card hover-lift">
            <div className="flash-deal-top">
              <Badge variant="amber" dot>
                %{deal.discountPercent} İndirim
              </Badge>
              <span className="flash-countdown tabular-nums" title="Fırsatın bitmesine kalan süre">
                <ClockIcon size={13} />
                {formatCountdown(deal.startTimeIso, nowMs)}
              </span>
            </div>

            <div>
              <h3 className="flash-deal-title">{deal.venueName}</h3>
              <div className="flash-deal-meta">
                <span>
                  <MapPinIcon size={13} /> {deal.district}
                </span>
                <span>•</span>
                <span>{deal.pitchName}</span>
              </div>
            </div>

            <div className="flash-deal-tags">
              <Badge variant={deal.isIndoor ? "sky" : "neutral"}>
                {deal.isIndoor ? "Kapalı Saha" : "Açık Saha"}
              </Badge>
              <Badge variant="emerald" className="tabular-nums">
                {deal.slotLabel}
              </Badge>
            </div>

            <div className="flash-deal-footer">
              <div>
                <span className="flash-price-old tabular-nums">
                  {deal.originalPriceTry.toLocaleString("tr-TR")} ₺
                </span>
                <div className="flash-price-new tabular-nums">
                  {deal.discountedPriceTry.toLocaleString("tr-TR")} ₺
                </div>
              </div>
              <Link
                href={`/sahalar?q=${encodeURIComponent(deal.district)}`}
                className="btn btn-primary btn-sm"
              >
                Hemen Tut
                <ArrowRightIcon size={14} />
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
