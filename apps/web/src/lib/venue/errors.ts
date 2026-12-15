import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { TenantAccessDeniedError } from "@halisaha/database";
import { logger } from "@halisaha/shared";
import { AuthError, handleAuthApiError } from "@/lib/auth";

export type VenueErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "OUTSIDE_OPERATING_HOURS"
  | "BLACKOUT_CONFLICT"
  | "BOOKING_CONFLICT"
  | "INVALID_SLOT_ALIGNMENT"
  | "PRICING_UNAVAILABLE"
  | "PITCH_INACTIVE"
  | "PAST_SLOT"
  | "HOLD_EXPIRED"
  | "DEPOSIT_EXPIRED"
  | "INVALID_STATE_TRANSITION"
  | "MATCH_DAY_CANCELLATION_FORBIDDEN"
  | "MATCH_ALREADY_STARTED"
  | "CONFLICT";

export class VenueError extends Error {
  public readonly code: VenueErrorCode;
  public readonly statusCode: number;

  constructor(code: VenueErrorCode, message: string, statusCode: number) {
    super(message);
    this.name = "VenueError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new VenueError("VALIDATION_ERROR", "İstek gövdesi geçerli bir JSON olmalıdır.", 400);
  }
}

export async function parseOptionalJsonBody(request: Request): Promise<unknown> {
  const rawText = await request.text();
  if (rawText.trim().length === 0) {
    return {};
  }
  try {
    return JSON.parse(rawText);
  } catch {
    throw new VenueError("VALIDATION_ERROR", "İstek gövdesi geçerli bir JSON olmalıdır.", 400);
  }
}

export function handleVenueApiError(error: unknown): NextResponse {
  if (error instanceof AuthError || error instanceof TenantAccessDeniedError) {
    return handleAuthApiError(error);
  }

  if (error instanceof VenueError) {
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
          code: "VALIDATION_ERROR" satisfies VenueErrorCode,
          message: firstIssue?.message ?? "Geçersiz istek verisi.",
          issues: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        },
      },
      { status: 400 }
    );
  }

  const errObj = error instanceof Error ? error : new Error("Bilinmeyen sunucu hatası");
  logger.error("Beklenmeyen işletme/saha/takvim API hatası", errObj);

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
