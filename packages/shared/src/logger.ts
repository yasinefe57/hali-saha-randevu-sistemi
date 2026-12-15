/**
 * Yapılandırılmış JSON Loglama ve Hassas Veri Maskeleme Modülü.
 */

const SENSITIVE_KEYS = new Set([
  "password",
  "passwordhash",
  "newpassword",
  "currentpassword",
  "parola",
  "sifre",
  "token",
  "tokenhash",
  "sessiontoken",
  "secret",
  "mfasecret",
  "code",
  "otp",
  "totp",
  "cookie",
  "authorization",
  "creditcard",
  "cardnumber",
  "cvv",
  "cvc",
]);

export function maskSensitiveData(data: unknown): unknown {
  if (typeof data !== "object" || data === null) {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map(maskSensitiveData);
  }

  const masked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      masked[key] = "***MASKED***";
    } else if (typeof value === "object" && value !== null) {
      masked[key] = maskSensitiveData(value);
    } else {
      masked[key] = value;
    }
  }
  return masked;
}

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  context?: Record<string, unknown> | undefined;
  error?: {
    name: string;
    message: string;
    stack?: string | undefined;
  } | undefined;
}

export class Logger {
  constructor(private readonly serviceName: string = "halisaha-app") {}

  private log(level: LogLevel, message: string, context?: Record<string, unknown>, err?: Error) {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
    };

    if (context !== undefined) {
      entry.context = maskSensitiveData(context) as Record<string, unknown>;
    }

    if (err) {
      entry.error = {
        name: err.name,
        message: err.message,
        stack: process.env["NODE_ENV"] !== "production" ? err.stack : undefined,
      };
    }

    const output = JSON.stringify({ service: this.serviceName, ...entry });
    if (level === "error") {
      console.error(output);
    } else if (level === "warn") {
      console.warn(output);
    } else {
      console.log(output);
    }
  }

  debug(message: string, context?: Record<string, unknown>) {
    this.log("debug", message, context);
  }

  info(message: string, context?: Record<string, unknown>) {
    this.log("info", message, context);
  }

  warn(message: string, context?: Record<string, unknown>) {
    this.log("warn", message, context);
  }

  error(message: string, err?: Error, context?: Record<string, unknown>) {
    this.log("error", message, context, err);
  }
}

export const logger = new Logger("core");
