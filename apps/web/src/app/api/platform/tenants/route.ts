import { NextResponse } from "next/server";
import {
  getAuthService,
  getActorFromRequest,
  handleAuthApiError,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const tenants = await getAuthService().listPlatformTenants(actor);

    return NextResponse.json({
      data: {
        tenants: tenants.map((t) => ({
          id: t.id,
          name: t.name,
          slug: t.slug,
          isActive: t.isActive,
          createdAt: t.createdAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

