"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, CalendarIcon, MapPinIcon, SearchIcon } from "@/components/ui";

function getTodayIstanbul(): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === "year")?.value ?? "2026";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function HomeQuickSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [date, setDate] = useState(() => getTodayIstanbul());
  const [pitchType, setPitchType] = useState("");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (date) params.set("date", date);
    if (pitchType) params.set("type", pitchType);
    const qs = params.toString();
    router.push(qs ? `/sahalar?${qs}` : "/sahalar");
  }

  return (
    <form className="quick-search-bar" onSubmit={handleSubmit} aria-label="Hızlı saha arama">
      <div className="quick-search-field">
        <label htmlFor="qs-query" className="quick-search-label">
          <MapPinIcon size={14} />
          <span>İlçe veya Tesis</span>
        </label>
        <input
          id="qs-query"
          type="text"
          placeholder="Örn: Kadıköy, Arena, Beşiktaş..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="quick-search-field">
        <label htmlFor="qs-date" className="quick-search-label">
          <CalendarIcon size={14} />
          <span>Maç Günü</span>
        </label>
        <input
          id="qs-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>

      <div className="quick-search-field">
        <label htmlFor="qs-type" className="quick-search-label">
          <span>Saha Tipi</span>
        </label>
        <select
          id="qs-type"
          value={pitchType}
          onChange={(e) => setPitchType(e.target.value)}
        >
          <option value="">Tümü (Açık / Kapalı)</option>
          <option value="INDOOR_SYNTHETIC">Kapalı Suni Çim</option>
          <option value="OUTDOOR_SYNTHETIC">Açık Suni Çim</option>
          <option value="NATURAL_GRASS">Doğal Çim</option>
        </select>
      </div>

      <div className="quick-search-submit">
        <Button type="submit" variant="primary" size="md" fullWidth leftIcon={<SearchIcon size={16} />}>
          Saha Bul
        </Button>
      </div>
    </form>
  );
}
