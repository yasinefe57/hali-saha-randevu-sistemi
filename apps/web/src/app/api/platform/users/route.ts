import { NextResponse } from "next/server";
import { getActorFromRequest, handleAuthApiError } from "@/lib/auth";
import { listPlatformUsers } from "@/lib/admin/platform-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const users = await listPlatformUsers(actor);
    return NextResponse.json({ data: { users } });
  } catch (error) {
    return handleAuthApiError(error);
  }
}
