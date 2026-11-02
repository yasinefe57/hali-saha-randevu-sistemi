import { NextResponse } from "next/server";
import { checkHealth } from "@/lib/health";

export const dynamic = "force-dynamic";

export async function GET() {
  const result = await checkHealth();
  return NextResponse.json(result.data, { status: result.status });
}
