"use client";

import React, { useMemo } from "react";
import { revampService } from "@/lib/revamp";
import type { WeatherAdvisory } from "@/lib/revamp";
import { Badge } from "@/components/ui";

export interface WeatherAdvisoryBannerProps {
  dateStr: string;
  hour?: number | undefined;
  isIndoor: boolean;
  pitchLabel?: string | undefined;
}

const CONDITION_META: Record<
  WeatherAdvisory["condition"],
  { label: string; emoji: string }
> = {
  clear: { label: "Açık & Berrak", emoji: "☀️" },
  partly_cloudy: { label: "Parçalı Bulutlu", emoji: "⛅" },
  rain: { label: "Yağış Beklentisi", emoji: "🌧️" },
  windy: { label: "Rüzgârlı", emoji: "💨" },
  cold: { label: "Serin Gece", emoji: "🌙" },
};

export function WeatherAdvisoryBanner({
  dateStr,
  hour = 21,
  isIndoor,
  pitchLabel,
}: WeatherAdvisoryBannerProps) {
  const advisory = useMemo(
    () => revampService.getWeatherAdvisory(dateStr, hour, isIndoor),
    [dateStr, hour, isIndoor]
  );

  const meta = CONDITION_META[advisory.condition];
  const severityClass =
    advisory.severity === "warning"
      ? "weather-banner-warning"
      : advisory.severity === "caution"
        ? "weather-banner-caution"
        : "weather-banner-good";

  const badgeVariant =
    advisory.severity === "warning"
      ? "danger"
      : advisory.severity === "caution"
        ? "amber"
        : "emerald";

  return (
    <div className={`weather-banner ${severityClass}`} role="region" aria-label="Hava durumu ve zemin uyarısı">
      <div className="weather-banner-main">
        <div className="weather-icon-box" aria-hidden="true">
          <span>{meta.emoji}</span>
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="weather-banner-top">
            <strong className="weather-banner-title">
              Hava &amp; Zemin Raporu {pitchLabel ? `· ${pitchLabel}` : ""}
            </strong>
            <Badge variant={badgeVariant}>
              {meta.label} · {advisory.temperatureC}°C
            </Badge>
            <Badge variant={isIndoor ? "sky" : "neutral"}>
              {isIndoor ? "Kapalı Zemin Korumalı" : "Açık Saha"}
            </Badge>
          </div>
          <p className="weather-banner-note">{advisory.turfNote}</p>
          <p className="weather-banner-rec">
            <strong>Öneri:</strong> {advisory.recommendation}
          </p>
        </div>
      </div>

      <div className="weather-metrics tabular-nums">
        <div className="weather-metric">
          <span className="weather-metric-label">Yağış</span>
          <strong className="weather-metric-val">%{advisory.rainProbability}</strong>
        </div>
        <div className="weather-metric">
          <span className="weather-metric-label">Rüzgâr</span>
          <strong className="weather-metric-val">{advisory.windKmh} km/s</strong>
        </div>
        <div className="weather-metric">
          <span className="weather-metric-label">Sıcaklık</span>
          <strong className="weather-metric-val">{advisory.temperatureC}°C</strong>
        </div>
      </div>
    </div>
  );
}
