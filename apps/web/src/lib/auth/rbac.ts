import { UserSystemRole, TenantRole, assertTenantOwnership } from "@halisaha/database";
import { AuthError } from "./errors";

/**
 * Faz 0 RBAC Matrisi ve Faz 3 Yetkilendirme Katmanı.
 *
 * Kritik Kurallar:
 * 1. Müşteri (USER, tenant üyeliği yok) hiçbir işletme admin veya platform admin ucuna erişemez.
 * 2. Platform Yöneticisi (PLATFORM_ADMIN) ile İşletme Yöneticisi (OWNER) yetkileri ayrıdır:
 *    - PLATFORM_ADMIN yeni işletme açar/onaylar, platform metriklerini izler, işletmeye ilk OWNER davetini atar.
 *    - İşletme Yöneticisi (OWNER) yalnızca üyesi olduğu işletmenin saha/fiyat/personel ayarlarını yönetir; platform uçlarına erişemez.
 * 3. İşletme Personeli (STAFF) yalnızca üyesi olduğu işletmenin takvim/rezervasyon operasyonlarını görür;
 *    başka işletmenin verisine veya işletme ayarları/personel yönetimine erişemez.
 * 4. Her kaynak erişiminde (resource-level) tenantId veya userId sahipliği doğrulanır.
 */

export type Permission =
  // Platform Yöneticisi izinleri
  | "platform:tenants:read"
  | "platform:tenants:manage"
  | "platform:metrics:read"
  | "platform:invitations:create_owner"
  // İşletme Yöneticisi (OWNER) izinleri
  | "tenant:settings:manage"
  | "tenant:staff:read"
  | "tenant:staff:manage"
  | "tenant:security:read"
  // İşletme Operasyon (OWNER + STAFF) izinleri
  | "tenant:calendar:view"
  | "tenant:calendar:block"
  | "tenant:bookings:manual"
  | "tenant:bookings:checkin"
  // Müşteri izinleri
  | "customer:bookings:create"
  | "customer:bookings:own"
  | "customer:waitlist:join";

const PLATFORM_ADMIN_PERMISSIONS = new Set<Permission>([
  "platform:tenants:read",
  "platform:tenants:manage",
  "platform:metrics:read",
  "platform:invitations:create_owner",
]);

const TENANT_ROLE_PERMISSIONS: Record<TenantRole, ReadonlySet<Permission>> = {
  [TenantRole.OWNER]: new Set<Permission>([
    "tenant:settings:manage",
    "tenant:staff:read",
    "tenant:staff:manage",
    "tenant:security:read",
    "tenant:calendar:view",
    "tenant:calendar:block",
    "tenant:bookings:manual",
    "tenant:bookings:checkin",
  ]),
  [TenantRole.STAFF]: new Set<Permission>([
    "tenant:calendar:view",
    "tenant:calendar:block",
    "tenant:bookings:manual",
    "tenant:bookings:checkin",
  ]),
};

const CUSTOMER_PERMISSIONS = new Set<Permission>([
  "customer:bookings:create",
  "customer:bookings:own",
  "customer:waitlist:join",
]);

export interface ActorMembership {
  tenantId: string;
  tenantSlug?: string | undefined;
  tenantIsActive: boolean;
  role: TenantRole;
  isActive: boolean;
}

export interface AuthenticatedActor {
  userId: string;
  sessionId: string;
  email: string;
  fullName: string;
  systemRole: UserSystemRole;
  isActive: boolean;
  isEmailVerified: boolean;
  isPhoneVerified: boolean;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  lastAuthenticatedAt: Date;
  memberships: ActorMembership[];
}

export interface GuardOptions {
  /** Yönetici MFA kurulumunu zorunlu tutar (varsayılan false; mfaEnabled ise her zaman mfaVerified kontrol edilir) */
  enforceAdminMfaEnrollment?: boolean | undefined;
  /** Kritik işlemler için son X dakika içinde yeniden doğrulama (step-up auth) şartı */
  requireRecentAuthMinutes?: number | undefined;
  now?: Date | undefined;
}

export function requireAuthenticated(
  actor: AuthenticatedActor | null | undefined
): AuthenticatedActor {
  if (!actor) {
    throw new AuthError("UNAUTHORIZED", "Bu işlem için oturum açmanız gerekmektedir.", 401);
  }
  if (!actor.isActive) {
    throw new AuthError("ACCOUNT_DISABLED", "Hesabınız devre dışı bırakılmıştır.", 403);
  }
  if (actor.mfaEnabled && !actor.mfaVerified) {
    throw new AuthError(
      "MFA_REQUIRED",
      "Devam etmek için iki aşamalı doğrulama (MFA) kodunu onaylayın.",
      403
    );
  }
  return actor;
}

function checkAdminSecurityControls(actor: AuthenticatedActor, options?: GuardOptions): void {
  if (options?.enforceAdminMfaEnrollment && !actor.mfaEnabled) {
    throw new AuthError(
      "MFA_SETUP_REQUIRED",
      "Bu yönetici işlemi için hesabınızda MFA (iki aşamalı doğrulama) etkinleştirilmelidir.",
      403
    );
  }

  if (options?.requireRecentAuthMinutes !== undefined) {
    const nowMs = (options.now ?? new Date()).getTime();
    const maxAgeMs = options.requireRecentAuthMinutes * 60 * 1000;
    if (nowMs - actor.lastAuthenticatedAt.getTime() > maxAgeMs) {
      throw new AuthError(
        "STEP_UP_AUTH_REQUIRED",
        "Güvenliğiniz için bu kritik işlem öncesinde kimliğinizi yeniden doğrulayın.",
        403
      );
    }
  }
}

/**
 * Yalnızca Platform Yöneticisi (PLATFORM_ADMIN) erişimini doğrular.
 * İşletme yöneticileri (OWNER) ve müşteriler reddedilir.
 */
export function requirePlatformPermission(
  actor: AuthenticatedActor | null | undefined,
  permission: Permission,
  options?: GuardOptions
): AuthenticatedActor {
  const authed = requireAuthenticated(actor);

  if (
    authed.systemRole !== UserSystemRole.PLATFORM_ADMIN ||
    !PLATFORM_ADMIN_PERMISSIONS.has(permission)
  ) {
    throw new AuthError(
      "FORBIDDEN",
      "Bu işlem yalnızca platform yöneticileri tarafından gerçekleştirilebilir.",
      403
    );
  }

  checkAdminSecurityControls(authed, options);
  return authed;
}

/**
 * Belirli bir işletme (tenantId) üzerinde rol ve izin kontrolü yapar.
 * - Müşteri erişemez (403).
 * - İşletme A yöneticisi/personeli İşletme B'ye erişemez (403).
 * - Platform Yöneticisi, işletmede açık üyeliği yoksa işletme içi operasyon/ayar yapamaz (rol ayrımı).
 */
export function requireTenantPermission(
  actor: AuthenticatedActor | null | undefined,
  tenantId: string,
  permission: Permission,
  options?: GuardOptions
): { actor: AuthenticatedActor; membership: ActorMembership } {
  const authed = requireAuthenticated(actor);

  if (!tenantId || tenantId.trim() === "") {
    throw new AuthError("TENANT_ACCESS_DENIED", "Geçerli bir işletme kimliği belirtilmelidir.", 403);
  }

  const membership = authed.memberships.find(
    (m) => m.tenantId === tenantId && m.isActive && m.tenantIsActive
  );

  if (!membership) {
    throw new AuthError(
      "TENANT_ACCESS_DENIED",
      "Bu işletmenin verilerine erişim yetkiniz bulunmamaktadır.",
      403
    );
  }

  const allowedPermissions = TENANT_ROLE_PERMISSIONS[membership.role];
  if (!allowedPermissions.has(permission)) {
    throw new AuthError(
      "FORBIDDEN",
      "Bu işlem için işletme içindeki rolünüz yeterli yetkiye sahip değil.",
      403
    );
  }

  if (membership.role === TenantRole.OWNER) {
    checkAdminSecurityControls(authed, options);
  }

  return { actor: authed, membership };
}

/**
 * Müşteri işlemlerini doğrular (ör. slot tutma, rezervasyon oluşturma, bekleme listesi).
 * Faz 0 RBAC matrisine göre yalnızca müşteri rolündeki kullanıcılar müşteri akışını kullanır.
 */
export function requireCustomerPermission(
  actor: AuthenticatedActor | null | undefined,
  permission: Permission
): AuthenticatedActor {
  const authed = requireAuthenticated(actor);

  const isStaffOrAdmin =
    authed.systemRole === UserSystemRole.PLATFORM_ADMIN ||
    authed.memberships.some((m) => m.isActive && m.tenantIsActive);

  if (isStaffOrAdmin || !CUSTOMER_PERMISSIONS.has(permission)) {
    throw new AuthError(
      "FORBIDDEN",
      "Bu işlem yalnızca müşteri hesapları için yetkilendirilmiştir.",
      403
    );
  }

  return authed;
}

/**
 * Kaynak bazlı sahiplik kontrolü:
 * 1) İşletme kaynağının talep edilen tenantId'ye ait olduğunu doğrular.
 * 2) Müşteri kaynağının talep eden userId'ye ait olduğunu doğrular.
 */
export function assertTenantResourceAccess(
  actor: AuthenticatedActor | null | undefined,
  resource: { tenantId?: string | null | undefined } | null | undefined,
  expectedTenantId: string,
  requiredPermission: Permission,
  options?: GuardOptions
): void {
  requireTenantPermission(actor, expectedTenantId, requiredPermission, options);
  assertTenantOwnership(resource, expectedTenantId);
}

export function assertUserResourceOwnership(
  actor: AuthenticatedActor | null | undefined,
  resource: { userId?: string | null | undefined } | null | undefined
): AuthenticatedActor {
  const authed = requireAuthenticated(actor);
  if (!resource || !resource.userId || resource.userId !== authed.userId) {
    throw new AuthError("FORBIDDEN", "Bu kaynağa erişim yetkiniz bulunmamaktadır.", 403);
  }
  return authed;
}

export function isAdminActor(actor: AuthenticatedActor): boolean {
  return (
    actor.systemRole === UserSystemRole.PLATFORM_ADMIN ||
    actor.memberships.some((m) => m.isActive && m.tenantIsActive && m.role === TenantRole.OWNER)
  );
}

