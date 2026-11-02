import { describe, it, expect } from "vitest";
import { checkHealth } from "../../../lib/health";

describe("Health Check Service", () => {
  it("test ortamında veya veritabanı atlandığında sağlıklı 200 dönmelidir", async () => {
    const result = await checkHealth({ skipDb: true });
    expect(result.status).toBe(200);
    expect(result.data.status).toBe("ok");
    expect(result.data.timezone).toBe("Europe/Istanbul");
    expect(result.data.uptime).toBeGreaterThanOrEqual(0);
    expect(result.data.checks.database).toBe("skipped");
  });

  it("sağlık yanıtı ISO tarih damgası içermelidir", async () => {
    const result = await checkHealth({ skipDb: true });
    expect(new Date(result.data.timestamp).toISOString()).toBe(result.data.timestamp);
  });
});
