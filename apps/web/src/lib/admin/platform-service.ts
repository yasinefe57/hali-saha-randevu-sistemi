import { UserSystemRole, AuditAction } from "@halisaha/database";
import { getAuthService, type AuthenticatedActor } from "@/lib/auth";
import { requirePlatformPermission } from "@/lib/auth/rbac";
import { AuthError } from "@/lib/auth/errors";
import { checkHealth } from "@/lib/health";

export interface PlatformSettings {
  maintenanceMode: boolean;
  allowNewTenantRegistrations: boolean;
  defaultDepositPercentage: number;
  defaultHoldMinutes: number;
  platformSupportEmail: string;
  updatedAt: string;
  updatedBy: string | null;
}

export interface PlatformTenantSummary {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
}

export interface PlatformUserSummary {
  id: string;
  email: string;
  fullName: string;
  systemRole: UserSystemRole;
  isActive: boolean;
  isEmailVerified: boolean;
  mfaEnabled: boolean;
  createdAt: string;
}

export interface PlatformMetrics {
  tenants: {
    total: number;
    active: number;
    suspended: number;
  };
  users: {
    total: number;
    active: number;
    platformAdmins: number;
  };
  health: {
    status: string;
    uptimeSeconds: number;
    timestamp: string;
  };
}

let platformSettingsState: PlatformSettings = {
  maintenanceMode: false,
  allowNewTenantRegistrations: true,
  defaultDepositPercentage: 30,
  defaultHoldMinutes: 15,
  platformSupportEmail: "destek@halisaha.local",
  updatedAt: new Date().toISOString(),
  updatedBy: null,
};

export function getPlatformSettingsState(): PlatformSettings {
  return { ...platformSettingsState };
}

export async function updatePlatformSettingsState(
  actor: AuthenticatedActor,
  input: Partial<
    Pick<
      PlatformSettings,
      | "maintenanceMode"
      | "allowNewTenantRegistrations"
      | "defaultDepositPercentage"
      | "defaultHoldMinutes"
      | "platformSupportEmail"
    >
  >,
  reason?: string,
): Promise<PlatformSettings> {
  requirePlatformPermission(actor, "platform:tenants:manage");

  if (
    input.defaultDepositPercentage !== undefined &&
    (input.defaultDepositPercentage < 0 || input.defaultDepositPercentage > 100)
  ) {
    throw new AuthError("VALIDATION_ERROR", "Kapora yüzdesi 0 ile 100 arasında olmalıdır.", 400);
  }

  if (
    input.defaultHoldMinutes !== undefined &&
    (input.defaultHoldMinutes < 5 || input.defaultHoldMinutes > 120)
  ) {
    throw new AuthError("VALIDATION_ERROR", "Ön tutma süresi 5 ile 120 dakika arasında olmalıdır.", 400);
  }

  platformSettingsState = {
    ...platformSettingsState,
    ...input,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.userId,
  };

  await getAuthService().getRepository().createAuditLog({
    actorId: actor.userId,
    action: AuditAction.UPDATE,
    entityType: "PlatformSettings",
    entityId: "global",
    details: JSON.stringify({
      operation: "UPDATE_PLATFORM_SETTINGS",
      reason: reason ?? "Platform ayarları güncellendi",
      changes: input,
    }),
  });

  return getPlatformSettingsState();
}

export async function createPlatformTenant(
  actor: AuthenticatedActor,
  input: { name: string; slug: string; reason?: string },
): Promise<PlatformTenantSummary> {
  requirePlatformPermission(actor, "platform:tenants:manage");

  const name = input.name.trim();
  const slug = input.slug.trim().toLowerCase();

  if (name.length < 2) {
    throw new AuthError("VALIDATION_ERROR", "İşletme adı en az 2 karakter olmalıdır.", 400);
  }
  if (!/^[a-z0-9-]+$/.test(slug) || slug.length < 2) {
    throw new AuthError(
      "VALIDATION_ERROR",
      "Slug yalnızca küçük harf, rakam ve tire (-) içermelidir.",
      400,
    );
  }

  const existing = await getAuthService().getRepository().findTenantBySlug(slug);
  if (existing) {
    throw new AuthError("CONFLICT", "Bu slug ile kayıtlı bir işletme zaten var.", 409);
  }

  const tenant = await getAuthService().getRepository().createTenant({
    name,
    slug,
    isActive: true,
  });

  await getAuthService().getRepository().createAuditLog({
    tenantId: tenant.id,
    actorId: actor.userId,
    action: AuditAction.UPDATE,
    entityType: "Tenant",
    entityId: tenant.id,
    details: JSON.stringify({
      operation: "CREATE_TENANT",
      name: tenant.name,
      slug: tenant.slug,
      reason: input.reason ?? "Platform yöneticisi tarafından oluşturuldu",
    }),
  });

  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    isActive: tenant.isActive,
    createdAt: tenant.createdAt.toISOString(),
  };
}

export async function setPlatformTenantStatus(
  actor: AuthenticatedActor,
  tenantId: string,
  isActive: boolean,
  reason: string,
): Promise<PlatformTenantSummary> {
  requirePlatformPermission(actor, "platform:tenants:manage");

  const trimmedReason = reason.trim();
  if (trimmedReason.length < 3) {
    throw new AuthError("VALIDATION_ERROR", "İşletme durumu değişikliği için gerekçe zorunludur.", 400);
  }

  const tenant = await getAuthService().getRepository().findTenantById(tenantId);
  if (!tenant) {
    throw new AuthError("TENANT_ACCESS_DENIED", "İşletme bulunamadı.", 404);
  }

  const updated = await getAuthService().getRepository().updateTenantStatus(tenantId, isActive);

  await getAuthService().getRepository().createAuditLog({
    tenantId: updated.id,
    actorId: actor.userId,
    action: AuditAction.UPDATE,
    entityType: "Tenant",
    entityId: updated.id,
    details: JSON.stringify({
      operation: isActive ? "ACTIVATE_TENANT" : "SUSPEND_TENANT",
      previousIsActive: tenant.isActive,
      newIsActive: updated.isActive,
      reason: trimmedReason,
    }),
  });

  return {
    id: updated.id,
    name: updated.name,
    slug: updated.slug,
    isActive: updated.isActive,
    createdAt: updated.createdAt.toISOString(),
  };
}

export async function listPlatformUsers(
  actor: AuthenticatedActor,
): Promise<PlatformUserSummary[]> {
  requirePlatformPermission(actor, "platform:tenants:read");
  const users = await getAuthService().getRepository().listUsers();
  return users.map((u) => ({
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    systemRole: u.systemRole,
    isActive: u.isActive,
    isEmailVerified: u.isEmailVerified,
    mfaEnabled: u.mfaEnabled,
    createdAt: u.createdAt.toISOString(),
  }));
}

export async function updatePlatformUserStatus(
  actor: AuthenticatedActor,
  userId: string,
  input: { isActive?: boolean; systemRole?: UserSystemRole; reason: string },
): Promise<PlatformUserSummary> {
  requirePlatformPermission(actor, "platform:tenants:manage");

  const trimmedReason = input.reason.trim();
  if (trimmedReason.length < 3) {
    throw new AuthError("VALIDATION_ERROR", "Kullanıcı güncellemesi için gerekçe zorunludur.", 400);
  }

  const target = await getAuthService().getRepository().findUserById(userId);
  if (!target) {
    throw new AuthError("INVALID_CREDENTIALS", "Kullanıcı bulunamadı.", 404);
  }

  const updated = await getAuthService().getRepository().updateUserAdminFields(userId, {
    isActive: input.isActive,
    systemRole: input.systemRole,
  });

  await getAuthService().getRepository().createAuditLog({
    actorId: actor.userId,
    action: AuditAction.UPDATE,
    entityType: "User",
    entityId: updated.id,
    details: JSON.stringify({
      operation: "UPDATE_PLATFORM_USER",
      reason: trimmedReason,
      changes: {
        isActive: input.isActive,
        systemRole: input.systemRole,
      },
    }),
  });

  return {
    id: updated.id,
    email: updated.email,
    fullName: updated.fullName,
    systemRole: updated.systemRole,
    isActive: updated.isActive,
    isEmailVerified: updated.isEmailVerified,
    mfaEnabled: updated.mfaEnabled,
    createdAt: updated.createdAt.toISOString(),
  };
}

export async function getPlatformMetrics(
  actor: AuthenticatedActor,
): Promise<PlatformMetrics> {
  requirePlatformPermission(actor, "platform:metrics:read");

  const [tenants, users] = await Promise.all([
    getAuthService().getRepository().listTenants(),
    getAuthService().getRepository().listUsers(),
  ]);

  const health = await checkHealth();

  return {
    tenants: {
      total: tenants.length,
      active: tenants.filter((t) => t.isActive).length,
      suspended: tenants.filter((t) => !t.isActive).length,
    },
    users: {
      total: users.length,
      active: users.filter((u) => u.isActive).length,
      platformAdmins: users.filter((u) => u.systemRole === UserSystemRole.PLATFORM_ADMIN).length,
    },
    health: {
      status: health.data.status,
      uptimeSeconds: health.data.uptime,
      timestamp: health.data.timestamp,
    },
  };
}
