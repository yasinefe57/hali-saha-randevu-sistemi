import { NextResponse } from "next/server";
import { getActorFromRequest, handleAuthApiError } from "@/lib/auth";
import { getPlatformMetrics } from "@/lib/admin/platform-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    if (!actor) {
      return NextResponse.json({ error: "Yetkisiz erişim." }, { status: 401 });
    }
    const metrics = await getPlatformMetrics(actor);
    return NextResponse.json({ data: { metrics } });
  } catch (error) {
    return handleAuthApiError(error);
  }
}
