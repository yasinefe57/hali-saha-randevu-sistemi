import { TIMEZONE } from "@halisaha/shared";
import { prisma } from "@halisaha/database";

export interface HealthCheckResponse {
  status: "ok" | "degraded" | "error";
  timestamp: string;
  uptime: number;
  environment: string;
  timezone: string;
  checks: {
    database: "connected" | "disconnected" | "skipped";
    redis: "connected" | "disconnected" | "skipped";
  };
}

export async function checkHealth(options?: { skipDb?: boolean }): Promise<{
  status: number;
  data: HealthCheckResponse;
}> {
  const isTest = process.env["NODE_ENV"] === "test";
  const checks: HealthCheckResponse["checks"] = {
    database: options?.skipDb || isTest ? "skipped" : "disconnected",
    redis: isTest ? "skipped" : "skipped",
  };

  let isHealthy = true;

  if (!options?.skipDb && !isTest) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      checks.database = "connected";
    } catch {
      checks.database = "disconnected";
      isHealthy = false;
    }
  }

  const response: HealthCheckResponse = {
    status: isHealthy ? "ok" : "degraded",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env["NODE_ENV"] || "development",
    timezone: TIMEZONE,
    checks,
  };

  return {
    status: isHealthy ? 200 : 503,
    data: response,
  };
}

