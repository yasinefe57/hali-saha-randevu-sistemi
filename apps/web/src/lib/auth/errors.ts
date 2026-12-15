import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { TenantAccessDeniedError } from "@halisaha/database";
import { logger } from "@halisaha/shared";

export type AuthErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_CREDENTIALS"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "TENANT_ACCESS_DENIED"
  | "CONFLICT"
  | "INVALID_OR_EXPIRED_TOKEN"
  | "RATE_LIMITED"
  | "COOLDOWN_ACTIVE"
  | "MFA_REQUIRED"
  | "MFA_SETUP_REQUIRED"
  | "STEP_UP_AUTH_REQUIRED"
  | "CSRF_VIOLATION"
  | "ACCOUNT_DISABLED";

export class AuthError extends Error {
  public readonly statusCode: number;
  public readonly code: AuthErrorCode;
  public readonly retryAfterSeconds?: number | undefined;

  constructor(
    code: AuthErrorCode,
    message: string,
    statusCode: number,
    options?: { retryAfterSeconds?: number | undefined }
  ) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.statusCode = statusCode;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export function handleAuthApiError(error: unknown): NextResponse {
  if (error instanceof AuthError) {
    const headers: Record<string, string> = {};
    if (error.retryAfterSeconds !== undefined && error.retryAfterSeconds > 0) {
      headers["Retry-After"] = String(Math.ceil(error.retryAfterSeconds));
    }
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.retryAfterSeconds !== undefined
            ? { retryAfterSeconds: error.retryAfterSeconds }
            : {}),
        },
      },
      { status: error.statusCode, headers }
    );
  }

  if (error instanceof TenantAccessDeniedError) {
    return NextResponse.json(
      {
        error: {
          code: "TENANT_ACCESS_DENIED" satisfies AuthErrorCode,
          message: error.message,
        },
      },
      { status: 403 }
    );
  }

  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR" satisfies AuthErrorCode,
          message: firstIssue?.message ?? "Geçersiz istek verisi.",
          issues: error.issues.map((i) => ({
            field: i.path.join("."),
            message: i.message,
          })),
        },
      },
      { status: 400 }
    );
  }

  const errObj = error instanceof Error ? error : new Error("Bilinmeyen sunucu hatası");
  logger.error("Beklenmeyen kimlik doğrulama API hatası", errObj);

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "İşlem sırasında beklenmeyen bir hata oluştu.",
      },
    },
    { status: 500 }
  );
}

