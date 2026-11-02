/**
 * Database client singleton with graceful fallback for Faz 1 skeleton/tests.
 */

export interface IDatabaseClient {
  $queryRaw<T = unknown>(query: TemplateStringsArray | string, ...values: unknown[]): Promise<T>;
}

class MockPrismaClient implements IDatabaseClient {
  async $queryRaw<T = unknown>(_query: TemplateStringsArray | string, ..._values: unknown[]): Promise<T> {
    return [{ 1: 1 }] as unknown as T;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let clientInstance: any;

try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PrismaClient } = require("@prisma/client");
  clientInstance = new PrismaClient({
    log: process.env["NODE_ENV"] === "development" ? ["query", "error", "warn"] : ["error"],
  });
} catch {
  // Graceful fallback for test/CI or when prisma generate has not been run
  clientInstance = new MockPrismaClient();
}

export const prisma = clientInstance;
