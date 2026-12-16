export * from "@prisma/client";
export * from "./tenant";
export * from "./booking-validator";
export * from "./booking-state-machine";
export * from "./calendar-pricing";
export * from "./payment-helpers";
export * from "./waitlist-helpers";
export * from "./notification-helpers";

import { PrismaClient } from "@prisma/client";

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

export function buildPooledDatabaseUrl(
  rawUrl: string | undefined,
  options: { connectionLimit?: number; poolTimeoutSeconds?: number } = {}
): string | undefined {
  if (!rawUrl) return undefined;
  const limit = options.connectionLimit ?? Number(process.env["DB_CONNECTION_LIMIT"] || 20);
  const timeout = options.poolTimeoutSeconds ?? Number(process.env["DB_POOL_TIMEOUT"] || 10);
  try {
    const url = new URL(rawUrl);
    if (!url.searchParams.has("connection_limit")) {
      url.searchParams.set("connection_limit", String(limit));
    }
    if (!url.searchParams.has("pool_timeout")) {
      url.searchParams.set("pool_timeout", String(timeout));
    }
    return url.toString();
  } catch {
    return rawUrl;
  }
}

const pooledUrl = buildPooledDatabaseUrl(process.env["DATABASE_URL"]);

export const prisma: PrismaClient =
  globalThis.__prisma ||
  new PrismaClient({
    ...(pooledUrl ? { datasources: { db: { url: pooledUrl } } } : {}),
    log: process.env["NODE_ENV"] === "development" ? ["query", "error", "warn"] : ["error"],
  });

if (process.env["NODE_ENV"] !== "production") {
  globalThis.__prisma = prisma;
}
