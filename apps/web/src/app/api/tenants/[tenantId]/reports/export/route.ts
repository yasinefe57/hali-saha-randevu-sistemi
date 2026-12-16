import { NextResponse } from "next/server";
import { getActorFromRequest, handleAuthApiError } from "@/lib/auth";
import {
  formatTenantReportCsv,
  formatTenantReportExcelHtml,
  generateTenantReport,
} from "@/lib/admin/tenant-reports";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await context.params;
    const actor = await getActorFromRequest(request);
    if (!actor) {
      return NextResponse.json({ error: "Yetkisiz erişim." }, { status: 401 });
    }
    const url = new URL(request.url);
    const from = url.searchParams.get("from") ?? undefined;
    const to = url.searchParams.get("to") ?? undefined;
    const format = (url.searchParams.get("format") ?? "csv").toLowerCase();

    const report = await generateTenantReport(actor, tenantId, {
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
    });

    if (format === "excel" || format === "xls") {
      const html = formatTenantReportExcelHtml(report);
      return new NextResponse(html, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.ms-excel; charset=utf-8",
          "Content-Disposition": `attachment; filename="rapor-${tenantId}.xls"`,
        },
      });
    }

    const csv = formatTenantReportCsv(report);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="rapor-${tenantId}.csv"`,
      },
    });
  } catch (error) {
    return handleAuthApiError(error);
  }
}
