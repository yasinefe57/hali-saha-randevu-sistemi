import { z } from "zod";

/**
 * Uygulama ortam değişkenleri Zod doğrulama şeması.
 * Uygulama başlatılırken eksik veya geçersiz değişken varsa fail-fast prensibiyle hata fırlatır.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  PORT: z.coerce.number().default(3000),
  TZ: z.literal("Europe/Istanbul").default("Europe/Istanbul"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  NEXTAUTH_SECRET: z.string().min(32, "NEXTAUTH_SECRET en az 32 karakter olmalıdır."),
  PAYMENT_PROVIDER: z.enum(["mock", "iyzico", "paytr"]).default("mock"),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Ortam değişkenlerini doğrular.
 */
export function validateEnv(rawEnv: Record<string, string | undefined>): Env {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const errorDetails = parsed.error.issues
      .map((issue) => `[${issue.path.join(".")}] ${issue.message}`)
      .join("\n");
    throw new Error(`Kritik Çevre Değişkeni Doğrulama Hatası:\n${errorDetails}`);
  }
  return parsed.data;
}

