import { NextResponse } from "next/server";
import { getVenueService, handleVenueApiError } from "@/lib/venue";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const venues = await getVenueService().listPublicVenues();
    return NextResponse.json({ data: { venues } });
  } catch (error) {
    return handleVenueApiError(error);
  }
}

