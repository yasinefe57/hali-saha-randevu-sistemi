import { NextResponse } from "next/server";
import { getActorFromRequest, handleAuthApiError } from "@/lib/auth";
import {
  listTenantAuditLogs,
  recordManualIntervention,
} from "@/lib/admin/tenant-reports";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 50;

    const logs = await listTenantAuditLogs(actor, tenantId, limit);
    return NextResponse.json({
      data: {
        logs: logs.map((l) => ({
          id: l.id,
          tenantId: l.tenantId,
          actorId: l.actorId,
          action: l.action,
          targetType: l.targetType,
          targetId: l.targetId,
          metadata: l.metadata,
          createdAt: l.createdAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    const body = (await request.json()) as {
      targetType?: string;
      targetId?: string;
      operation?: string;
      reason?: string;
      metadata?: Record<string, unknown>;
    };

    const log = await recordManualIntervention(actor, tenantId, {
      targetType: body.targetType ?? "Booking",
      targetId: body.targetId ?? "manual",
      operation: body.operation ?? "MANUAL_OVERRIDE",
      reason: body.reason ?? "",
      metadata: body.metadata,
    });

    return NextResponse.json(
      {
        data: {
          log: {
            id: log.id,
            tenantId: log.tenantId,
            actorId: log.actorId,
            action: log.action,
            targetType: log.targetType,
            targetId: log.targetId,
            metadata: log.metadata,
            createdAt: log.createdAt.toISOString(),
          },
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleAuthApiError(error);
  }
}
