import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { TenantAccessDeniedError } from "@halisaha/database";
import { logger } from "@halisaha/shared";
import { AuthError, handleAuthApiError } from "@/lib/auth";
import { VenueError, handleVenueApiError } from "@/lib/venue";

export type WaitlistErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "SLOT_NOT_ELIGIBLE"
  | "OWN_BOOKING_FORBIDDEN"
  | "DUPLICATE_WAITLIST_ENTRY"
  | "WAITLIST_FULL"
  | "INVALID_STATE_TRANSITION"
  | "OFFER_EXPIRED"
  | "SLOT_CONFLICT";

export class WaitlistError extends Error {
  public readonly code: WaitlistErrorCode;
  public readonly statusCode: number;

  constructor(code: WaitlistErrorCode, message: string, statusCode: number) {
    super(message);
    this.name = "WaitlistError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function handleWaitlistApiError(error: unknown): NextResponse {
  if (error instanceof AuthError || error instanceof TenantAccessDeniedError) {
    return handleAuthApiError(error);
  }

  if (error instanceof VenueError) {
    return handleVenueApiError(error);
  }

  if (error instanceof WaitlistError) {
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
          code: "VALIDATION_ERROR" satisfies WaitlistErrorCode,
          message: firstIssue?.message ?? "Geçersiz bekleme listesi isteği.",
          issues: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        },
      },
      { status: 400 }
    );
  }

  const errObj = error instanceof Error ? error : new Error("Bilinmeyen bekleme listesi API hatası");
  logger.error("Beklenmeyen bekleme listesi API hatası", errObj);

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "Bekleme listesi işlemi sırasında beklenmeyen bir hata oluştu.",
      },
    },
    { status: 500 }
  );
}
