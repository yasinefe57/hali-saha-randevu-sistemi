import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { TenantAccessDeniedError } from "@halisaha/database";
import { logger } from "@halisaha/shared";
import { AuthError, handleAuthApiError } from "@/lib/auth";
import { VenueError, handleVenueApiError } from "@/lib/venue";

export type NotificationErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "INVALID_STATE_TRANSITION"
  | "PROVIDER_UNAVAILABLE"
  | "TEMPLATE_NOT_APPROVED"
  | "CONSENT_REQUIRED";

export class NotificationError extends Error {
  public readonly code: NotificationErrorCode;
  public readonly statusCode: number;

  constructor(code: NotificationErrorCode, message: string, statusCode: number) {
    super(message);
    this.name = "NotificationError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function handleNotificationApiError(error: unknown): NextResponse {
  if (error instanceof AuthError || error instanceof TenantAccessDeniedError) {
    return handleAuthApiError(error);
  }

  if (error instanceof VenueError) {
    return handleVenueApiError(error);
  }

  if (error instanceof NotificationError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      { status: error.statusCode }
    );
  }

  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR" satisfies NotificationErrorCode,
          message: firstIssue?.message ?? "Geçersiz bildirim isteği.",
          issues: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        },
      },
      { status: 400 }
    );
  }

  const errObj = error instanceof Error ? error : new Error("Bilinmeyen bildirim API hatası");
  logger.error("Beklenmeyen bildirim API hatası", errObj);

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "Bildirim işlemi sırasında beklenmeyen bir hata oluştu.",
      },
    },
    { status: 500 }
  );
}
