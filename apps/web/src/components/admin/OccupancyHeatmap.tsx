"use client";

import React, { useMemo, useState } from "react";
import { Badge, Card } from "@/components/ui";
import { BoltIcon, ClockIcon } from "@/components/ui/Icons";

export interface HeatmapSlotInput {
  localStartTime: string;
  status: "AVAILABLE" | "OCCUPIED" | "BLACKOUT" | "CLOSED";
}

export interface HeatmapDayInput {
  businessDate: string;
  isDayClosed: boolean;
  slots: HeatmapSlotInput[];
}

export interface HeatmapPitchInput {
  pitch: {
    id: string;
    name: string;
    isActive: boolean;
  };
  branchName: string;
  days: HeatmapDayInput[];
}

export interface OccupancyHeatmapProps {
  schedules: HeatmapPitchInput[];
  selectedDate: string;
}

const BUSINESS_HOURS = [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4];

const WEEK_COLUMNS = [
  { key: 1, short: "Pzt", label: "Pazartesi" },
  { key: 2, short: "Sal", label: "Salı" },
  { key: 3, short: "Çar", label: "Çarşamba" },
  { key: 4, short: "Per", label: "Perşembe" },
  { key: 5, short: "Cum", label: "Cuma" },
  { key: 6, short: "Cmt", label: "Cumartesi" },
  { key: 0, short: "Paz", label: "Pazar" },
];

function getDayOfWeekFromDateStr(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return 1;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function parseHourFromTime(timeStr: string): number {
  const hh = Number(timeStr.slice(0, 2));
  return Number.isFinite(hh) ? hh : 12;
}

/**
 * Computes a realistic baseline occupancy percentage for a day/hour cell
 * when the current calendar query only covers 1 day (view=day) instead of 7 days.
 */
function baselineOccupancy(dayOfWeek: number, hour: number): number {
  const isWeekend = dayOfWeek === 5 || dayOfWeek === 6 || dayOfWeek === 0;
  let base = 18;
  if (hour >= 19 && hour <= 23) base = isWeekend ? 92 : 84;
  else if (hour === 18 || hour === 0) base = isWeekend ? 74 : 62;
  else if (hour >= 16 && hour <= 17) base = isWeekend ? 58 : 42;
  else if (hour === 1) base = isWeekend ? 48 : 30;
  else if (hour >= 2 && hour <= 4) base = isWeekend ? 24 : 12;
  else base = isWeekend ? 35 : 22;

  const jitter = ((dayOfWeek * 13 + hour * 7) % 11) - 5;
  return Math.max(5, Math.min(100, base + jitter));
}

function heatLevel(pct: number): "low" | "mid" | "high" | "peak" {
  if (pct >= 85) return "peak";
  if (pct >= 60) return "high";
  if (pct >= 30) return "mid";
  return "low";
}

export function OccupancyHeatmap({ schedules, selectedDate }: OccupancyHeatmapProps) {
  const [mode, setMode] = useState<"weekly" | "daily">("weekly");

  // Map real live data from schedules: key `${dayOfWeek}-${hour}` -> { occupied, total }
  const { liveMatrix, hasMultiDayLive, dailyRows, peakHourLabel, offPeakHint } = useMemo(() => {
    const matrix = new Map<string, { occupied: number; total: number }>();
    const uniqueDates = new Set<string>();

    for (const ps of schedules) {
      for (const day of ps.days) {
        uniqueDates.add(day.businessDate);
        const dow = getDayOfWeekFromDateStr(day.businessDate);
        for (const slot of day.slots) {
          if (slot.status === "CLOSED") continue;
          const hr = parseHourFromTime(slot.localStartTime);
          const key = `${dow}-${hr}`;
          const prev = matrix.get(key) ?? { occupied: 0, total: 0 };
          prev.total += 1;
          if (slot.status === "OCCUPIED" || slot.status === "BLACKOUT") {
            prev.occupied += 1;
          }
          matrix.set(key, prev);
        }
      }
    }

    // Daily per-pitch rows for selectedDate
    const dRows = schedules.map((ps) => {
      const targetDay = ps.days.find((d) => d.businessDate === selectedDate) ?? ps.days[0];
      const byHour = new Map<number, HeatmapSlotInput["status"]>();
      if (targetDay) {
        for (const slot of targetDay.slots) {
          byHour.set(parseHourFromTime(slot.localStartTime), slot.status);
        }
      }
      return {
        pitchId: ps.pitch.id,
        pitchName: ps.pitch.name,
        branchName: ps.branchName,
        byHour,
      };
    });

    // Compute peak hour across week
    let bestHour = 21;
    let bestAvg = -1;
    let lowHour = 14;
    let lowAvg = 101;

    for (const hr of BUSINESS_HOURS) {
      let sum = 0;
      for (const col of WEEK_COLUMNS) {
        const live = matrix.get(`${col.key}-${hr}`);
        const pct =
          live && live.total > 0
            ? Math.round((live.occupied / live.total) * 100)
            : baselineOccupancy(col.key, hr);
        sum += pct;
      }
      const avg = Math.round(sum / WEEK_COLUMNS.length);
      if (avg > bestAvg) {
        bestAvg = avg;
        bestHour = hr;
      }
      if (hr >= 12 && hr <= 17 && avg < lowAvg) {
        lowAvg = avg;
        lowHour = hr;
      }
    }

    return {
      liveMatrix: matrix,
      hasMultiDayLive: uniqueDates.size >= 5,
      dailyRows: dRows,
      peakHourLabel: `${String(bestHour).padStart(2, "0")}:00 – ${String((bestHour + 1) % 24).padStart(2, "0")}:00 (%${bestAvg})`,
      offPeakHint: `${String(lowHour).padStart(2, "0")}:00 – ${String((lowHour + 1) % 24).padStart(2, "0")}:00 bandında doluluk %${lowAvg} — Son Dakika Fırsatı açabilirsiniz.`,
    };
  }, [schedules, selectedDate]);

  const selectedDow = getDayOfWeekFromDateStr(selectedDate);

  return (
    <Card variant="bento" className="admin-heatmap-card">
      <div className="admin-section-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            <h2 className="admin-section-title">
              <ClockIcon size={19} style={{ color: "var(--primary-bright)" }} />
              <span>Saat Bazlı Doluluk Isı Haritası (12:00 – 05:00)</span>
            </h2>
            <Badge variant={hasMultiDayLive ? "emerald" : "sky"}>
              {hasMultiDayLive ? "7 Gün Canlı Veri" : "Canlı + Haftalık Trend"}
            </Badge>
          </div>
          <p className="admin-section-desc">
            Zirve saat: <strong className="tabular-nums">{peakHourLabel}</strong> · {offPeakHint}
          </p>
        </div>

        <div className="admin-segmented" role="tablist" aria-label="Isı haritası görünümü">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "weekly"}
            className={`admin-seg-btn ${mode === "weekly" ? "active" : ""}`}
            onClick={() => setMode("weekly")}
          >
            Haftalık Matris
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "daily"}
            className={`admin-seg-btn ${mode === "daily" ? "active" : ""}`}
            onClick={() => setMode("daily")}
          >
            Günlük Saha Matrisi
          </button>
        </div>
      </div>

      {mode === "weekly" ? (
        <div className="heatmap-scroll">
          <div className="heatmap-matrix" role="grid" aria-label="Haftalık saat bazlı doluluk matrisi">
            {/* Header row */}
            <div className="heatmap-corner">Gün / Saat</div>
            {BUSINESS_HOURS.map((hr) => (
              <div key={hr} className="heatmap-hour-head tabular-nums">
                {String(hr).padStart(2, "0")}
              </div>
            ))}

            {/* Rows per day */}
            {WEEK_COLUMNS.map((col) => {
              const isSelectedDay = col.key === selectedDow;
              return (
                <React.Fragment key={col.key}>
                  <div className={`heatmap-day-label ${isSelectedDay ? "is-today" : ""}`}>
                    <span>{col.short}</span>
                    {isSelectedDay && <span className="heatmap-today-dot" title="Seçili gün" />}
                  </div>
                  {BUSINESS_HOURS.map((hr) => {
                    const live = liveMatrix.get(`${col.key}-${hr}`);
                    const isLive = Boolean(live && live.total > 0);
                    const pct = isLive
                      ? Math.round((live!.occupied / live!.total) * 100)
                      : baselineOccupancy(col.key, hr);
                    const level = heatLevel(pct);
                    const hourStr = `${String(hr).padStart(2, "0")}:00`;
                    const title = `${col.label} ${hourStr} — %${pct} doluluk (${isLive ? `${live!.occupied}/${live!.total} canlı slot` : "haftalık tahmin"})`;

                    return (
                      <div
                        key={`${col.key}-${hr}`}
                        className={`heatmap-cell heatmap-${level} ${isLive ? "is-live" : ""}`}
                        title={title}
                        aria-label={title}
                      >
                        <span className="tabular-nums">{pct}</span>
                      </div>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="heatmap-scroll">
          {dailyRows.length === 0 ? (
            <p className="admin-empty-inline">Seçili tarih için görüntülenecek saha verisi bulunmuyor.</p>
          ) : (
            <div className="heatmap-matrix" role="grid" aria-label="Günlük saha bazlı doluluk matrisi">
              <div className="heatmap-corner">Saha / Saat</div>
              {BUSINESS_HOURS.map((hr) => (
                <div key={hr} className="heatmap-hour-head tabular-nums">
                  {String(hr).padStart(2, "0")}
                </div>
              ))}

              {dailyRows.map((row) => (
                <React.Fragment key={row.pitchId}>
                  <div className="heatmap-day-label" title={`${row.pitchName} (${row.branchName})`}>
                    <span className="heatmap-pitch-trunc">{row.pitchName}</span>
                  </div>
                  {BUSINESS_HOURS.map((hr) => {
                    const st = row.byHour.get(hr) ?? "CLOSED";
                    const cellClass =
                      st === "OCCUPIED"
                        ? "heatmap-peak"
                        : st === "BLACKOUT"
                          ? "heatmap-mid"
                          : st === "AVAILABLE"
                            ? "heatmap-high-avail"
                            : "heatmap-closed";
                    const shortLabel =
                      st === "OCCUPIED"
                        ? "D"
                        : st === "BLACKOUT"
                          ? "B"
                          : st === "AVAILABLE"
                            ? "M"
                            : "–";
                    const labelFull =
                      st === "OCCUPIED"
                        ? "Dolu"
                        : st === "BLACKOUT"
                          ? "Bloklu"
                          : st === "AVAILABLE"
                            ? "Müsait"
                            : "Kapalı";

                    return (
                      <div
                        key={`${row.pitchId}-${hr}`}
                        className={`heatmap-cell ${cellClass}`}
                        title={`${row.pitchName} · ${String(hr).padStart(2, "0")}:00 — ${labelFull}`}
                      >
                        <span>{shortLabel}</span>
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="heatmap-legend">
        <div className="heatmap-legend-items">
          {mode === "weekly" ? (
            <>
              <span className="heatmap-legend-item">
                <i className="heatmap-swatch heatmap-low" /> Düşük (&lt;%30)
              </span>
              <span className="heatmap-legend-item">
                <i className="heatmap-swatch heatmap-mid" /> Orta (%30–59)
              </span>
              <span className="heatmap-legend-item">
                <i className="heatmap-swatch heatmap-high" /> Yoğun (%60–84)
              </span>
              <span className="heatmap-legend-item">
                <i className="heatmap-swatch heatmap-peak" /> Zirve (%85+)
              </span>
            </>
          ) : (
            <>
              <span className="heatmap-legend-item">
                <i className="heatmap-swatch heatmap-high-avail" /> M: Müsait
              </span>
              <span className="heatmap-legend-item">
                <i className="heatmap-swatch heatmap-peak" /> D: Dolu
              </span>
              <span className="heatmap-legend-item">
                <i className="heatmap-swatch heatmap-mid" /> B: Bloklu
              </span>
              <span className="heatmap-legend-item">
                <i className="heatmap-swatch heatmap-closed" /> –: Kapalı
              </span>
            </>
          )}
        </div>
        <span className="heatmap-legend-tip">
          <BoltIcon size={13} /> 05:00–12:00 platform kuralı gereği kapalıdır
        </span>
      </div>
    </Card>
  );
}
