"use client";

import React, { useMemo, useState } from "react";
import { kurusToTlString } from "@halisaha/shared";
import {
  Badge,
  Button,
  CalendarIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  MapPinIcon,
  Modal,
  PitchIcon,
  ShieldCheckIcon,
  TicketIcon,
} from "@/components/ui";
import { useToast } from "@/components/providers";

export interface MatchTicketData {
  id: string;
  tenantName: string;
  branchName: string;
  pitchName: string;
  businessDate: string;
  localStartTime: string;
  localEndTime: string;
  statusLabel: string;
  totalPriceInCents: number;
  depositPriceInCents: number;
  notes?: string | null;
}

export interface MatchTicketModalProps {
  open: boolean;
  onClose: () => void;
  booking: MatchTicketData | null;
}

function buildReservationCode(bookingId: string): string {
  let hash = 2166136261;
  for (let i = 0; i < bookingId.length; i += 1) {
    hash ^= bookingId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, "0");
  return `SS-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

/**
 * Generates a deterministic 21x21 QR-style matrix with standard 7x7 finder patterns
 * in three corners and hash-driven data modules for the booking code.
 */
function buildDeterministicQrMatrix(seedStr: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const drawFinder = (startR: number, startC: number) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[startR + r]![startC + c] = isBorder || isCenter;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    grid[6]![i] = i % 2 === 0;
    grid[i]![6] = i % 2 === 0;
  }

  let state = 0x811c9dc5;
  for (let i = 0; i < seedStr.length; i += 1) {
    state ^= seedStr.charCodeAt(i);
    state = Math.imul(state, 0x01000193);
  }

  const nextBit = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) & 1) === 1;
  };

  const isReserved = (r: number, c: number) => {
    const inTopLeft = r < 8 && c < 8;
    const inTopRight = r < 8 && c >= size - 8;
    const inBottomLeft = r >= size - 8 && c < 8;
    const isTiming = r === 6 || c === 6;
    return inTopLeft || inTopRight || inBottomLeft || isTiming;
  };

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!isReserved(r, c)) {
        grid[r]![c] = nextBit();
      }
    }
  }

  return grid;
}

export function MatchTicketModal({ open, onClose, booking }: MatchTicketModalProps) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  const ticketCode = useMemo(
    () => (booking ? buildReservationCode(booking.id) : ""),
    [booking]
  );

  const qrMatrix = useMemo(
    () => (booking ? buildDeterministicQrMatrix(`${booking.id}:${ticketCode}`) : []),
    [booking, ticketCode]
  );

  if (!booking) return null;

  const remainingBalance = Math.max(0, booking.totalPriceInCents - booking.depositPriceInCents);

  const shareText = [
    `🎟️ SahaSenin Dijital Maç Bileti`,
    `🏟️ ${booking.tenantName} — ${booking.pitchName} (${booking.branchName})`,
    `📅 ${booking.businessDate} · ⏰ ${booking.localStartTime} – ${booking.localEndTime}`,
    `🔑 Giriş Kodu: ${ticketCode}`,
    `💰 Toplam: ${kurusToTlString(booking.totalPriceInCents)} (Kapora Ödendi: ${kurusToTlString(booking.depositPriceInCents)})`,
  ].join("\n");

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      toast.success("Maç bileti kopyalandı", "Takım grubunda paylaşabilirsiniz.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Kopyalanamadı", "Tarayıcı pano erişimine izin vermedi.");
    }
  }

  async function handleShare() {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `SahaSenin Maç Bileti · ${booking?.pitchName ?? ""}`,
          text: shareText,
        });
        return;
      } catch {
        // Fallback to copy if user cancels or share fails
      }
    }
    await handleCopy();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Dijital Maç Bileti (QR Check-in)"
      description="Tesise girişte bu QR kodu veya rezervasyon kodunu görevliye göstermeniz yeterlidir."
      size="sm"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Kapat
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleCopy()}
            leftIcon={copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
          >
            {copied ? "Kopyalandı" : "Kopyala"}
          </Button>
          <Button variant="primary" size="sm" onClick={() => void handleShare()} leftIcon={<TicketIcon size={15} />}>
            Takımla Paylaş
          </Button>
        </>
      }
    >
      <div className="match-pass">
        {/* Top Pass Header */}
        <div className="match-pass-header">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
            <span className="match-pass-brand">
              <PitchIcon size={16} />
              <span>SAHASENİN PASS</span>
            </span>
            <Badge variant="emerald" dot>
              {booking.statusLabel}
            </Badge>
          </div>

          <h4 className="match-pass-venue">{booking.tenantName}</h4>
          <div className="match-pass-sub">
            <MapPinIcon size={13} />
            <span>
              {booking.pitchName} · {booking.branchName}
            </span>
          </div>
        </div>

        {/* Match Time & Info Grid */}
        <div className="match-pass-grid">
          <div className="match-pass-cell">
            <span className="match-pass-label">
              <CalendarIcon size={12} /> Futbol Günü
            </span>
            <strong className="tabular-nums">{booking.businessDate}</strong>
          </div>
          <div className="match-pass-cell">
            <span className="match-pass-label">
              <ClockIcon size={12} /> Maç Saati
            </span>
            <strong className="tabular-nums">
              {booking.localStartTime} – {booking.localEndTime}
            </strong>
          </div>
          <div className="match-pass-cell">
            <span className="match-pass-label">Kapora Ödendi</span>
            <strong className="tabular-nums" style={{ color: "var(--primary-bright)" }}>
              {kurusToTlString(booking.depositPriceInCents)}
            </strong>
          </div>
          <div className="match-pass-cell">
            <span className="match-pass-label">Sahada Kalan</span>
            <strong className="tabular-nums">{kurusToTlString(remainingBalance)}</strong>
          </div>
        </div>

        {/* Perforated Ticket Divider */}
        <div className="match-pass-divider" aria-hidden="true">
          <span className="match-pass-notch match-pass-notch-left" />
          <span className="match-pass-dashes" />
          <span className="match-pass-notch match-pass-notch-right" />
        </div>

        {/* QR Code Area */}
        <div className="match-pass-qr-wrap">
          <div className="match-pass-qr-box" aria-label={`QR kod ${ticketCode}`}>
            <svg
              viewBox="0 0 21 21"
              width="148"
              height="148"
              role="img"
              aria-label={`Rezervasyon QR Kodu: ${ticketCode}`}
              shapeRendering="crispEdges"
            >
              <rect width="21" height="21" fill="#ffffff" />
              {qrMatrix.map((row, r) =>
                row.map((cell, c) =>
                  cell ? (
                    <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#0b1120" />
                  ) : null
                )
              )}
            </svg>
          </div>
          <div className="match-pass-code font-mono">{ticketCode}</div>
          <div className="match-pass-verify">
            <ShieldCheckIcon size={14} />
            <span>Onaylı Dijital Check-in Bileti</span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
