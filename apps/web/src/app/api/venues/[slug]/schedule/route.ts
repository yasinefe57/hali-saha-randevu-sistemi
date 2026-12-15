import { NextResponse } from "next/server";
import {
  BookingStatus,
  MAX_WAITLIST_ENTRIES_PER_SLOT,
  PLATFORM_CLOSE_OP_MINUTE,
  PLATFORM_OPEN_OP_MINUTE,
  buildWaitlistSlotKey,
  calculateBusinessDate,
  operationalMinuteToUtcDate,
} from "@halisaha/database";
import { getVenueService, handleVenueApiError } from "@/lib/venue";
import { getWaitlistService } from "@/lib/waitlist";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const url = new URL(request.url);
    const view = url.searchParams.get("view") ?? "day";
    const date = url.searchParams.get("date") ?? calculateBusinessDate(new Date());
    const pitchId = url.searchParams.get("pitchId") ?? undefined;

    const venueService = getVenueService();
    const waitlistService = getWaitlistService();

    // Önce işletme için süresi dolan teklif ve rezervasyonları işle
    const tenant = await venueService.getRepository().getTenantBySlug(slug);
    if (tenant && tenant.isActive) {
      await waitlistService.processWaitlistQueue(venueService.getNow(), tenant.id);
    }

    const schedule = await venueService.getPublicVenueSchedule(slug, {
      view,
      date,
      ...(pitchId ? { pitchId } : {}),
    });

    const windowStartUtc = operationalMinuteToUtcDate(
      schedule.startDate,
      PLATFORM_OPEN_OP_MINUTE,
      schedule.tenant.timezone
    );
    const windowEndUtc = operationalMinuteToUtcDate(
      schedule.endDate,
      PLATFORM_CLOSE_OP_MINUTE,
      schedule.tenant.timezone
    );

    const waitlistCounts = await waitlistService.getActiveWaitlistCountsForWindow(
      schedule.tenant.id,
      windowStartUtc,
      windowEndUtc,
      pitchId
    );

    const enrichedPitches = schedule.pitches.map((pitchSchedule) => ({
      ...pitchSchedule,
      days: pitchSchedule.days.map((day) => ({
        ...day,
        slots: day.slots.map((slot) => {
          const isDepositPending =
            slot.status === "OCCUPIED" && slot.bookingStatus === BookingStatus.DEPOSIT_PENDING;
          if (!isDepositPending) return slot;

          const key = buildWaitlistSlotKey(
            schedule.tenant.id,
            slot.pitchId,
            new Date(slot.startTimeUtc),
            new Date(slot.endTimeUtc)
          );
          const count = waitlistCounts.get(key) ?? 0;
          return {
            ...slot,
            waitlistEligible: count < MAX_WAITLIST_ENTRIES_PER_SLOT,
            waitlistCount: count,
            waitlistMaxCapacity: MAX_WAITLIST_ENTRIES_PER_SLOT,
          };
        }),
      })),
    }));

    return NextResponse.json({
      data: {
        ...schedule,
        pitches: enrichedPitches,
      },
    });
  } catch (error) {
    return handleVenueApiError(error);
  }
}
