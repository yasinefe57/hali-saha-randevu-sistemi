export * from "./errors";
export * from "./crypto";
export * from "./totp";
export * from "./rate-limit";
export * from "./cookies";
export * from "./schemas";
export * from "./rbac";
export * from "./repository";
export * from "./service";

import type { NextRequest } from "next/server";
import { extractSessionToken } from "./cookies";
import { AuthService, type AuthNotificationDispatcher } from "./service";
import type { AuthenticatedActor } from "./rbac";

let activeAuthService: AuthService | null = null;

function createDefaultAuthNotifier(): AuthNotificationDispatcher {
  return {
    async dispatch(notification) {
      const { getNotificationService } = await import("@/lib/notification");
      await getNotificationService().dispatchAuthNotification(notification);
    },
  };
}

export function getAuthService(): AuthService {
  if (!activeAuthService) {
    activeAuthService = new AuthService({ notifier: createDefaultAuthNotifier() });
  }
  return activeAuthService;
}

export function setAuthServiceForTesting(service: AuthService | null): void {
  activeAuthService = service;
}

export async function getActorFromRequest(
  request: NextRequest | Request
): Promise<AuthenticatedActor | null> {
  const token = extractSessionToken(request);
  return getAuthService().authenticateSessionToken(token);
}

