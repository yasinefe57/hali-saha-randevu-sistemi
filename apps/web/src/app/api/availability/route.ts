import { NextResponse } from "next/server";
import { calculateBusinessDate } from "@halisaha/database";
import { getVenueService, handleVenueApiError } from "@/lib/venue";
import { getBookingService } from "@/lib/booking";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const slug = url.searchParams.get("slug") ?? "";
    const date = url.searchParams.get("date") ?? calculateBusinessDate(getVenueService().getNow());
    const branchId = url.searchParams.get("branchId") ?? undefined;
    const pitchId = url.searchParams.get("pitchId") ?? undefined;
    const durationMinutes = url.searchParams.get("durationMinutes") ?? undefined;

    const result = await getBookingService().getAvailableSlots({
      slug,
      date,
      ...(branchId ? { branchId } : {}),
      ...(pitchId ? { pitchId } : {}),
      ...(durationMinutes !== undefined ? { durationMinutes } : {}),
    });

    return NextResponse.json({ data: result });
  } catch (error) {
    return handleVenueApiError(error);
  }
}