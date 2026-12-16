import { NextResponse } from "next/server";
import {
  getAuthService,
  getActorFromRequest,
  handleAuthApiError,
} from "@/lib/auth";
import { createPlatformTenant } from "@/lib/admin/platform-service";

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

export async function POST(request: Request) {
  try {
    const actor = await getActorFromRequest(request);
    const body = (await request.json()) as {
      name?: string;
      slug?: string;
      reason?: string;
    };

    const tenant = await createPlatformTenant(actor, {
      name: body.name ?? "",
      slug: body.slug ?? "",
      reason: body.reason,
    });

    return NextResponse.json({ data: { tenant } }, { status: 201 });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

