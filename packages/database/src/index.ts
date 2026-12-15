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

export const prisma: PrismaClient =
  globalThis.__prisma ||
  new PrismaClient({
    log: process.env["NODE_ENV"] === "development" ? ["query", "error", "warn"] : ["error"],
  });

if (process.env["NODE_ENV"] !== "production") {
  globalThis.__prisma = prisma;
}
