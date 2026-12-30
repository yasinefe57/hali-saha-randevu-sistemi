import { NextResponse } from "next/server";
import { getVenueService, handleVenueApiError } from "@/lib/venue";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const venues = await getVenueService().listPublicVenues();
    return NextResponse.json(
      { data: { venues } },
      {
        headers: {
          "Cache-Control": "public, s-maxage=10, stale-while-revalidate=30",
        },
      }
    );
  } catch (error) {
    return handleVenueApiError(error);
  }
}

