import type { NextRequest, NextResponse } from "next/server";
import { AuthError } from "./errors";

export const DEV_SESSION_COOKIE_NAME = "halisaha_session";
export const PROD_SESSION_COOKIE_NAME = "__Host-halisaha_session";

export function getSessionCookieName(): string {
  return process.env["NODE_ENV"] === "production"
    ? PROD_SESSION_COOKIE_NAME
    : DEV_SESSION_COOKIE_NAME;
}

export function setSessionCookie(
  response: NextResponse,
  rawSessionToken: string,
  expiresAt: Date
): void {
  const isProd = process.env["NODE_ENV"] === "production";
  response.cookies.set({
    name: getSessionCookieName(),
    value: rawSessionToken,
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  const isProd = process.env["NODE_ENV"] === "production";
  response.cookies.set({
    name: getSessionCookieName(),
    value: "",
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function extractSessionToken(request: NextRequest | Request): string | null {
  if ("cookies" in request && typeof request.cookies?.get === "function") {
    const prodVal = request.cookies.get(PROD_SESSION_COOKIE_NAME)?.value;
    if (prodVal) return prodVal;
    const devVal = request.cookies.get(DEV_SESSION_COOKIE_NAME)?.value;
    if (devVal) return devVal;
  }

  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === PROD_SESSION_COOKIE_NAME || rawName === DEV_SESSION_COOKIE_NAME) {
      const value = rest.join("=");
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

export function extractRequestMeta(request: Request): {
  ipAddress: string;
  userAgent: string;
  deviceName: string;
} {
  const forwarded = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const ipAddress = forwarded?.split(",")[0]?.trim() || realIp?.trim() || "127.0.0.1";
  const userAgent = (request.headers.get("user-agent") || "Bilinmeyen Cihaz").slice(0, 255);
  const deviceName = summarizeDeviceName(userAgent);
  return { ipAddress, userAgent, deviceName };
}

function summarizeDeviceName(ua: string): string {
  const os = /Windows/i.test(ua)
    ? "Windows"
    : /Mac OS/i.test(ua)
      ? "macOS"
      : /Android/i.test(ua)
        ? "Android"
        : /iPhone|iPad|iOS/i.test(ua)
          ? "iOS"
          : /Linux/i.test(ua)
            ? "Linux"
            : "Diğer";

  const browser = /Edg\//i.test(ua)
    ? "Edge"
    : /Chrome\//i.test(ua)
      ? "Chrome"
      : /Firefox\//i.test(ua)
        ? "Firefox"
        : /Safari\//i.test(ua)
          ? "Safari"
          : "İstemci";

  return `${browser} (${os})`;
}

/**
 * Durum değiştiren (POST/PUT/PATCH/DELETE) isteklerde CSRF koruması için
 * Origin / Host başlığı uyumluluğunu doğrular.
 */
export function assertSameOrigin(request: Request): void {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return;
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    return;
  }

  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (!host) {
    return;
  }

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AuthError("CSRF_VIOLATION", "Geçersiz Origin başlığı tespit edildi.", 403);
  }

  if (originHost !== host) {
    throw new AuthError(
      "CSRF_VIOLATION",
      "Güvenlik doğrulaması başarısız (Origin/Host uyuşmazlığı).",
      403
    );
  }
}

