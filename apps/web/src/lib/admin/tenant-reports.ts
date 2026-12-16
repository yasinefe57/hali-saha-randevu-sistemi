import { AuditAction } from "@halisaha/database";
import { getAuthService, type AuthenticatedActor } from "@/lib/auth";
import { requireTenantPermission } from "@/lib/auth/rbac";
import { AuthError } from "@/lib/auth/errors";
import { getBookingService } from "@/lib/booking";
import { getPaymentService } from "@/lib/payment";

export interface TenantReportSummary {
  tenantId: string;
  range: {
    from: string | null;
    to: string | null;
  };
  revenue: {
    totalBookingAmountKurus: number;
    collectedDepositKurus: number;
    refundedKurus: number;
    netCollectedKurus: number;
  };
  occupancy: {
    totalBookings: number;
    confirmedCount: number;
    pendingCount: number;
    cancelledCount: number;
    completedCount: number;
    noShowCount: number;
    cancellationRatePercent: number;
  };
  payments: {
    totalPayments: number;
    succeededCount: number;
    pendingCount: number;
    failedCount: number;
    refundedCount: number;
  };
  byPitch: Array<{
    pitchId: string;
    pitchName: string;
    bookingCount: number;
    revenueKurus: number;
  }>;
  rows: Array<{
    bookingId: string;
    date: string;
    startTime: string;
    endTime: string;
    pitchName: string;
    customerName: string;
    status: string;
    totalAmountKurus: number;
    depositAmountKurus: number;
  }>;
}

function inDateRange(dateStr: string, from?: string, to?: string): boolean {
  if (from && dateStr < from) return false;
  if (to && dateStr > to) return false;
  return true;
}

export async function generateTenantReport(
  actor: AuthenticatedActor,
  tenantId: string,
  options?: { from?: string; to?: string },
): Promise<TenantReportSummary> {
  requireTenantPermission(actor, tenantId, "tenant:calendar:view");

  const [allBookings, allPayments] = await Promise.all([
    getBookingService().listTenantBookings(actor, tenantId, {}),
    getPaymentService().listTenantPayments(actor, tenantId, {}),
  ]);

  const bookings = allBookings
    .map((item) => item.booking)
    .filter((b) => inDateRange(b.businessDate, options?.from, options?.to));
  const bookingIds = new Set(bookings.map((b) => b.id));
  const payments = allPayments.filter((p) => {
    if (bookingIds.has(p.bookingId)) return true;
    if (!options?.from && !options?.to) return true;
    const createdDate = p.deposit?.createdAt.slice(0, 10) ?? p.businessDate;
    return inDateRange(createdDate, options?.from, options?.to);
  });

  let totalBookingAmountKurus = 0;
  let confirmedCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;
  let completedCount = 0;
  let noShowCount = 0;

  const pitchMap = new Map<
    string,
    { pitchId: string; pitchName: string; bookingCount: number; revenueKurus: number }
  >();

  for (const b of bookings) {
    if (b.status === "CONFIRMED") confirmedCount++;
    else if (b.status === "DEPOSIT_PENDING" || b.status === "HOLD") pendingCount++;
    else if (b.status === "CANCELLED" || b.status === "EXPIRED") cancelledCount++;
    else if (b.status === "COMPLETED") completedCount++;
    else if (b.status === "NO_SHOW") noShowCount++;

    const isRevenueBearing = b.status === "CONFIRMED" || b.status === "COMPLETED";
    if (isRevenueBearing) {
      totalBookingAmountKurus += b.totalPriceInCents;
    }

    const existingPitch = pitchMap.get(b.pitchId) ?? {
      pitchId: b.pitchId,
      pitchName: b.pitchName,
      bookingCount: 0,
      revenueKurus: 0,
    };
    existingPitch.bookingCount += 1;
    if (isRevenueBearing) {
      existingPitch.revenueKurus += b.totalPriceInCents;
    }
    pitchMap.set(b.pitchId, existingPitch);
  }

  let collectedDepositKurus = 0;
  let refundedKurus = 0;
  let paymentSucceededCount = 0;
  let paymentPendingCount = 0;
  let paymentFailedCount = 0;
  let paymentRefundedCount = 0;

  for (const p of payments) {
    const dep = p.deposit;
    if (!dep) continue;
    if (dep.status === "SUCCESS") {
      paymentSucceededCount++;
      collectedDepositKurus += dep.amountInCents;
    } else if (dep.status === "PENDING") {
      paymentPendingCount++;
    } else if (dep.status === "FAILED") {
      paymentFailedCount++;
    } else if (dep.status === "REFUNDED") {
      paymentRefundedCount++;
      refundedKurus += dep.refundAmountInCents || dep.amountInCents;
    }
  }

  const totalBookings = bookings.length;
  const cancellationRatePercent =
    totalBookings > 0 ? Math.round((cancelledCount / totalBookings) * 1000) / 10 : 0;

  return {
    tenantId,
    range: {
      from: options?.from ?? null,
      to: options?.to ?? null,
    },
    revenue: {
      totalBookingAmountKurus,
      collectedDepositKurus,
      refundedKurus,
      netCollectedKurus: Math.max(0, collectedDepositKurus - refundedKurus),
    },
    occupancy: {
      totalBookings,
      confirmedCount,
      pendingCount,
      cancelledCount,
      completedCount,
      noShowCount,
      cancellationRatePercent,
    },
    payments: {
      totalPayments: payments.length,
      succeededCount: paymentSucceededCount,
      pendingCount: paymentPendingCount,
      failedCount: paymentFailedCount,
      refundedCount: paymentRefundedCount,
    },
    byPitch: Array.from(pitchMap.values()),
    rows: bookings.map((b) => ({
      bookingId: b.id,
      date: b.businessDate,
      startTime: b.startTime,
      endTime: b.endTime,
      pitchName: b.pitchName,
      customerName: b.userFullName ?? "",
      status: b.status,
      totalAmountKurus: b.totalPriceInCents,
      depositAmountKurus: b.depositPriceInCents,
    })),
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatTenantReportCsv(report: TenantReportSummary): string {
  const header = [
    "Rezervasyon ID",
    "Tarih",
    "Başlangıç",
    "Bitiş",
    "Saha",
    "Müşteri",
    "Durum",
    "Toplam Tutar (TL)",
    "Kapora (TL)",
  ].join(",");

  const lines = report.rows.map((row) =>
    [
      escapeCsvCell(row.bookingId),
      escapeCsvCell(row.date),
      escapeCsvCell(row.startTime),
      escapeCsvCell(row.endTime),
      escapeCsvCell(row.pitchName),
      escapeCsvCell(row.customerName),
      escapeCsvCell(row.status),
      escapeCsvCell((row.totalAmountKurus / 100).toFixed(2)),
      escapeCsvCell((row.depositAmountKurus / 100).toFixed(2)),
    ].join(","),
  );

  return `\uFEFF${[header, ...lines].join("\r\n")}`;
}

export function formatTenantReportExcelHtml(report: TenantReportSummary): string {
  const rowsHtml = report.rows
    .map(
      (r) =>
        `<tr><td>${r.bookingId}</td><td>${r.date}</td><td>${r.startTime}</td><td>${r.endTime}</td><td>${r.pitchName}</td><td>${r.customerName}</td><td>${r.status}</td><td>${(r.totalAmountKurus / 100).toFixed(2)}</td><td>${(r.depositAmountKurus / 100).toFixed(2)}</td></tr>`,
    )
    .join("");

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body><table><thead><tr><th>Rezervasyon ID</th><th>Tarih</th><th>Başlangıç</th><th>Bitiş</th><th>Saha</th><th>Müşteri</th><th>Durum</th><th>Toplam Tutar (TL)</th><th>Kapora (TL)</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;
}

export async function recordManualIntervention(
  actor: AuthenticatedActor,
  tenantId: string,
  input: {
    targetType: string;
    targetId: string;
    operation: string;
    reason: string;
    metadata?: Record<string, unknown>;
  },
) {
  requireTenantPermission(actor, tenantId, "tenant:bookings:manual");

  const reason = input.reason.trim();
  if (reason.length < 3) {
    throw new AuthError(
      "VALIDATION_ERROR",
      "Manuel müdahale için en az 3 karakterlik gerekçe zorunludur.",
      400,
    );
  }

  return getAuthService().getRepository().createAuditLog({
    tenantId,
    actorId: actor.userId,
    action: AuditAction.MANUAL_OVERRIDE,
    entityType: input.targetType,
    entityId: input.targetId,
    details: JSON.stringify({
      operation: input.operation,
      reason,
      ...(input.metadata ?? {}),
    }),
  });
}

export async function listTenantAuditLogs(
  actor: AuthenticatedActor,
  tenantId: string,
  limit = 50,
) {
  requireTenantPermission(actor, tenantId, "tenant:security:read");
  return getAuthService().getRepository().listAuditLogsByTenant(tenantId, limit);
}
