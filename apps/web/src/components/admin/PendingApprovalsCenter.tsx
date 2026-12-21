"use client";

import React, { useState } from "react";
import { kurusToTlString } from "@halisaha/shared";
import { Badge, Button, Card, EmptyState, Modal } from "@/components/ui";
import { CalendarIcon, CheckIcon, ClockIcon, CloseIcon, ShieldCheckIcon } from "@/components/ui/Icons";

export interface ApprovalBookingEvent {
  id: string;
  fromStatus: string;
  fromStatusLabel: string;
  toStatus: string;
  toStatusLabel: string;
  reason: string;
  createdAt: string;
}

export interface ApprovalBookingItem {
  booking: {
    id: string;
    pitchId: string;
    pitchName: string;
    branchName: string;
    userFullName?: string;
    businessDate: string;
    localStartTime: string;
    localEndTime: string;
    status: "HOLD" | "DEPOSIT_PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED" | "COMPLETED" | "NO_SHOW";
    statusLabel: string;
    totalPriceInCents: number;
    depositPriceInCents: number;
    notes: string | null;
  };
  events: ApprovalBookingEvent[];
}

export interface PendingApprovalsCenterProps {
  bookings: ApprovalBookingItem[];
  selectedDate: string;
  onQuickAction: (
    bookingId: string,
    targetStatus: "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW",
    reason: string
  ) => Promise<void>;
  onOpenCalendarTab: () => void;
}

export function PendingApprovalsCenter({
  bookings,
  selectedDate,
  onQuickAction,
  onOpenCalendarTab,
}: PendingApprovalsCenterProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<ApprovalBookingItem | null>(null);
  const [customReason, setCustomReason] = useState<string>("");

  const pendingItems = bookings.filter(
    (item) => item.booking.status === "DEPOSIT_PENDING" || item.booking.status === "HOLD"
  );
  const confirmedItems = bookings.filter((item) => item.booking.status === "CONFIRMED");

  async function runAction(
    bookingId: string,
    status: "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW",
    defaultReason: string
  ) {
    setBusyId(bookingId);
    try {
      const finalReason = customReason.trim().length >= 5 ? customReason.trim() : defaultReason;
      await onQuickAction(bookingId, status, finalReason);
      setCustomReason("");
      if (detailItem?.booking.id === bookingId) {
        setDetailItem(null);
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <Card variant="bento" className="admin-approvals-card">
        <div className="admin-section-header">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
              <h2 className="admin-section-title">
                <ShieldCheckIcon size={19} style={{ color: "var(--accent-amber)" }} />
                <span>Bekleyen Onaylar &amp; Hızlı Aksiyon Merkezi</span>
              </h2>
              <Badge variant={pendingItems.length > 0 ? "amber" : "emerald"} dot={pendingItems.length > 0}>
                {pendingItems.length} Bekleyen
              </Badge>
            </div>
            <p className="admin-section-desc">
              {selectedDate} tarihli kapora bekleyen veya kilitli talepleri tek tıkla onaylayın, reddedin veya inceleyin.
            </p>
          </div>
          <Button size="sm" variant="ghost" leftIcon={<CalendarIcon size={14} />} onClick={onOpenCalendarTab}>
            Tüm Günlük Liste ({bookings.length})
          </Button>
        </div>

        {pendingItems.length === 0 ? (
          <div className="admin-approvals-empty">
            <EmptyState
              icon={<CheckIcon size={24} />}
              title="Bekleyen onay talebi yok"
              description={`${selectedDate} için kapora bekleyen veya onay gerektiren rezervasyon bulunmuyor. Onaylı ${confirmedItems.length} maç takvimde aktif.`}
              action={
                <Button size="sm" variant="secondary" onClick={onOpenCalendarTab}>
                  Manuel Rezervasyon Ekle
                </Button>
              }
            />
          </div>
        ) : (
          <div className="admin-approvals-list">
            {pendingItems.map((item) => {
              const b = item.booking;
              const isBusy = busyId === b.id;

              return (
                <div key={b.id} className="admin-approval-row hover-lift">
                  <div className="admin-approval-main">
                    <div className="admin-approval-top">
                      <Badge variant={b.status === "HOLD" ? "sky" : "amber"} dot>
                        {b.statusLabel}
                      </Badge>
                      <span className="admin-approval-time tabular-nums">
                        <ClockIcon size={13} />
                        {b.localStartTime} – {b.localEndTime}
                      </span>
                      <span className="admin-approval-pitch">
                        {b.pitchName} · {b.branchName}
                      </span>
                    </div>

                    <div className="admin-approval-customer">
                      <strong>{b.userFullName ?? "Müşteri / Takım"}</strong>
                      {b.notes && <span className="admin-approval-note">“{b.notes}”</span>}
                    </div>

                    <div className="admin-approval-amounts tabular-nums">
                      <span>
                        Toplam: <strong>{kurusToTlString(b.totalPriceInCents)}</strong>
                      </span>
                      <span className="admin-dot-sep">•</span>
                      <span>
                        Kapora: <strong style={{ color: "var(--primary-bright)" }}>{kurusToTlString(b.depositPriceInCents)}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="admin-approval-actions">
                    {b.status === "DEPOSIT_PENDING" && (
                      <Button
                        size="sm"
                        variant="primary"
                        loading={isBusy}
                        leftIcon={<CheckIcon size={14} />}
                        onClick={() =>
                          void runAction(
                            b.id,
                            "CONFIRMED",
                            "Tesis sahibi hızlı aksiyon merkezinden onaylandı"
                          )
                        }
                      >
                        Onayla
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="danger"
                      loading={isBusy}
                      leftIcon={<CloseIcon size={14} />}
                      onClick={() =>
                        void runAction(
                          b.id,
                          "CANCELLED",
                          "Tesis sahibi hızlı aksiyon merkezinden iptal edildi"
                        )
                      }
                    >
                      Reddet
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={isBusy}
                      onClick={() => {
                        setCustomReason("");
                        setDetailItem(item);
                      }}
                    >
                      Detay
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Quick peek of upcoming confirmed matches for fast check-in / no-show */}
        {confirmedItems.length > 0 && (
          <div className="admin-confirmed-strip">
            <div className="admin-confirmed-strip-title">
              Bugün Onaylı Maçlar ({confirmedItems.length}) — Hızlı Durum İşaretleme
            </div>
            <div className="admin-confirmed-pills">
              {confirmedItems.slice(0, 4).map((item) => (
                <button
                  key={item.booking.id}
                  type="button"
                  className="admin-confirmed-pill"
                  onClick={() => {
                    setCustomReason("");
                    setDetailItem(item);
                  }}
                >
                  <span className="tabular-nums">{item.booking.localStartTime}</span>
                  <strong>{item.booking.userFullName ?? item.booking.pitchName}</strong>
                  <span className="admin-pill-pitch">{item.booking.pitchName}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Detay & Denetim Modalı */}
      <Modal
        open={detailItem !== null}
        onClose={() => setDetailItem(null)}
        title={
          detailItem
            ? `${detailItem.booking.pitchName} · ${detailItem.booking.localStartTime}–${detailItem.booking.localEndTime}`
            : ""
        }
        description={
          detailItem
            ? `${detailItem.booking.branchName} · ${detailItem.booking.businessDate}`
            : ""
        }
        size="md"
      >
        {detailItem && (
          <div className="admin-modal-stack">
            <div className="admin-detail-grid">
              <div className="admin-detail-box">
                <span>Müşteri / Takım</span>
                <strong>{detailItem.booking.userFullName ?? "Belirtilmedi"}</strong>
              </div>
              <div className="admin-detail-box">
                <span>Mevcut Durum</span>
                <div>
                  <Badge
                    variant={
                      detailItem.booking.status === "CONFIRMED"
                        ? "emerald"
                        : detailItem.booking.status === "DEPOSIT_PENDING"
                          ? "amber"
                          : "neutral"
                    }
                  >
                    {detailItem.booking.statusLabel}
                  </Badge>
                </div>
              </div>
              <div className="admin-detail-box">
                <span>Toplam Ücret</span>
                <strong className="tabular-nums">
                  {kurusToTlString(detailItem.booking.totalPriceInCents)}
                </strong>
              </div>
              <div className="admin-detail-box">
                <span>Kapora</span>
                <strong className="tabular-nums" style={{ color: "var(--primary-bright)" }}>
                  {kurusToTlString(detailItem.booking.depositPriceInCents)}
                </strong>
              </div>
            </div>

            {detailItem.booking.notes && (
              <div className="admin-note-box">
                <span>Rezervasyon Notu</span>
                <p>{detailItem.booking.notes}</p>
              </div>
            )}

            <div className="admin-form-field">
              <label htmlFor="quick-modal-reason">İşlem Gerekçesi (İsteğe bağlı, en az 5 karakter)</label>
              <input
                id="quick-modal-reason"
                type="text"
                placeholder="Boş bırakırsanız standart denetim gerekçesi yazılır"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
              />
            </div>

            <div className="admin-modal-actions">
              {detailItem.booking.status === "DEPOSIT_PENDING" && (
                <Button
                  variant="primary"
                  loading={busyId === detailItem.booking.id}
                  onClick={() =>
                    void runAction(
                      detailItem.booking.id,
                      "CONFIRMED",
                      "Tesis panelinden kapora doğrulanarak onaylandı"
                    )
                  }
                >
                  Kesinleştir (Onayla)
                </Button>
              )}
              {detailItem.booking.status === "CONFIRMED" && (
                <>
                  <Button
                    variant="primary"
                    loading={busyId === detailItem.booking.id}
                    onClick={() =>
                      void runAction(
                        detailItem.booking.id,
                        "COMPLETED",
                        "Takım sahaya geldi ve maç tamamlandı"
                      )
                    }
                  >
                    Tamamlandı (Geldi)
                  </Button>
                  <Button
                    variant="amber"
                    loading={busyId === detailItem.booking.id}
                    onClick={() =>
                      void runAction(
                        detailItem.booking.id,
                        "NO_SHOW",
                        "Takım maç saatinde sahaya gelmedi"
                      )
                    }
                  >
                    Gelinmedi (No-Show)
                  </Button>
                </>
              )}
              {(detailItem.booking.status === "DEPOSIT_PENDING" ||
                detailItem.booking.status === "HOLD" ||
                detailItem.booking.status === "CONFIRMED") && (
                <Button
                  variant="danger"
                  loading={busyId === detailItem.booking.id}
                  onClick={() =>
                    void runAction(
                      detailItem.booking.id,
                      "CANCELLED",
                      "Tesis yönetimi tarafından iptal edildi"
                    )
                  }
                >
                  İptal Et
                </Button>
              )}
            </div>

            {detailItem.events.length > 0 && (
              <div className="admin-audit-list">
                <div className="admin-audit-title">Denetim Geçmişi ({detailItem.events.length})</div>
                <ul>
                  {detailItem.events.map((ev) => (
                    <li key={ev.id}>
                      <span className="tabular-nums">
                        {new Date(ev.createdAt).toLocaleString("tr-TR", {
                          timeZone: "Europe/Istanbul",
                        })}
                      </span>
                      <strong>
                        {ev.fromStatus === ev.toStatus
                          ? ev.toStatusLabel
                          : `${ev.fromStatusLabel} → ${ev.toStatusLabel}`}
                      </strong>
                      <span>{ev.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
