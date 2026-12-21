"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarIcon,
  PitchIcon,
  RadarIcon,
  UsersIcon,
  WalletIcon,
} from "@/components/ui";
import { LineupBuilder } from "@/components/match/LineupBuilder";
import { SplitPayTracker } from "@/components/match/SplitPayTracker";

type KadroTab = "lineup" | "split";

function KadroPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialTab: KadroTab = searchParams.get("tab") === "split" ? "split" : "lineup";
  const [activeTab, setActiveTab] = useState<KadroTab>(initialTab);

  useEffect(() => {
    const param = searchParams.get("tab");
    setActiveTab(param === "split" ? "split" : "lineup");
  }, [searchParams]);

  function handleTabChange(nextTab: KadroTab) {
    setActiveTab(nextTab);
    const nextUrl = nextTab === "split" ? "/kadro?tab=split" : "/kadro";
    router.replace(nextUrl, { scroll: false });
  }

  return (
    <main className="page-shell">
      {/* Header */}
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <div>
          <div className="section-eyebrow">Maç İçi Araçlar · Kaptan Stüdyosu</div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.7rem, 3vw, 2.3rem)" }}>
            Kadro Kurucu &amp; Alman Usulü
          </h1>
          <p className="section-desc">
            7v7 veya 8v8 taktik tahtasında mevkileri dağıtın, saha ücretini kişi sayısına otomatik
            bölün ve tek tıkla WhatsApp grubuna gönderin.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <Link href="/adam-lazim" className="btn btn-secondary btn-sm">
            <RadarIcon size={15} />
            Eksik Oyuncu Bul
          </Link>
          <Link href="/rezervasyonlarim" className="btn btn-ghost btn-sm">
            <CalendarIcon size={15} />
            Maçlarım
          </Link>
        </div>
      </div>

      {/* Mode Switcher Tabs */}
      <div style={{ marginBottom: "1.4rem", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
        <div className="segmented-tabs" role="tablist" aria-label="Maç içi modüller">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "lineup"}
            className={`segmented-tab ${activeTab === "lineup" ? "segmented-tab-active" : ""}`}
            onClick={() => handleTabChange("lineup")}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
              <PitchIcon size={15} />
              Taktik Tahtası (7v7 / 8v8)
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "split"}
            className={`segmented-tab ${activeTab === "split" ? "segmented-tab-active" : ""}`}
            onClick={() => handleTabChange("split")}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
              <WalletIcon size={15} />
              Alman Usulü Ücret Bölüşümü
            </span>
          </button>
        </div>

        <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.82rem", color: "var(--text-muted)" }}>
          <UsersIcon size={14} style={{ color: "var(--primary-bright)" }} />
          Değişiklikler cihazınızda otomatik kaydedilir
        </span>
      </div>

      {activeTab === "lineup" ? <LineupBuilder /> : <SplitPayTracker />}
    </main>
  );
}

export default function KadroPage() {
  return (
    <Suspense
      fallback={
        <main className="page-shell">
          <div className="section-eyebrow">Yükleniyor</div>
          <h1 className="section-title">Kadro Kurucu &amp; Alman Usulü</h1>
        </main>
      }
    >
      <KadroPageContent />
    </Suspense>
  );
}
