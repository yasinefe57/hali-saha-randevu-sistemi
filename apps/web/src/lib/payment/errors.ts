import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { TenantAccessDeniedError } from "@halisaha/database";
import { logger } from "@halisaha/shared";
import { AuthError, handleAuthApiError } from "@/lib/auth";
import { VenueError, handleVenueApiError } from "@/lib/venue";

export type PaymentErrorCode =
  | "VALIDATION_ERROR"
  | "CARD_DATA_FORBIDDEN"
  | "NOT_FOUND"
  | "PAYMENT_ALREADY_PAID"
  | "PAYMENT_EXPIRED"
  | "PAYMENT_NOT_ALLOWED"
  | "PAYMENT_AMOUNT_MISMATCH"
  | "WEBHOOK_SIGNATURE_INVALID"
  | "WEBHOOK_TIMESTAMP_EXPIRED"
  | "WEBHOOK_SOURCE_INVALID"
  | "REFUND_NOT_ALLOWED"
  | "PROVIDER_NOT_CONFIGURED"
  | "SANDBOX_ONLY";

export class PaymentError extends Error {
  public readonly code: PaymentErrorCode;
  public readonly statusCode: number;

  constructor(code: PaymentErrorCode, message: string, statusCode: number) {
    super(message);
    this.name = "PaymentError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function handlePaymentApiError(error: unknown): NextResponse {
  if (error instanceof AuthError || error instanceof TenantAccessDeniedError) {
    return handleAuthApiError(error);
  }

  if (error instanceof VenueError) {
    return handleVenueApiError(error);
  }

  if (error instanceof PaymentError) {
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
          code: "VALIDATION_ERROR" satisfies PaymentErrorCode,
          message: firstIssue?.message ?? "Geçersiz ödeme isteği verisi.",
          issues: error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        },
      },
      { status: 400 }
    );
  }

  const errObj = error instanceof Error ? error : new Error("Bilinmeyen ödeme API hatası");
  logger.error("Beklenmeyen ödeme API hatası", errObj);

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "Ödeme işlemi sırasında beklenmeyen bir hata oluştu.",
      },
    },
    { status: 500 }
  );
}
