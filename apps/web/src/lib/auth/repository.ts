import {
  prisma,
  createTenantFilter,
  UserSystemRole,
  TenantRole,
  TokenType,
  AuditAction,
  type PrismaClient,
} from "@halisaha/database";
import crypto from "node:crypto";

export interface UserWithMemberships {
  id: string;
  email: string;
  phone: string;
  fullName: string;
  passwordHash: string;
  systemRole: UserSystemRole;
  isActive: boolean;
  isEmailVerified: boolean;
  isPhoneVerified: boolean;
  mfaEnabled: boolean;
  mfaSecret: string | null;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  kvkkAcceptedAt: Date | null;
  createdAt: Date;
  memberships: Array<{
    id: string;
    tenantId: string;
    role: TenantRole;
    isActive: boolean;
    tenant: {
      id: string;
      name: string;
      slug: string;
      isActive: boolean;
    };
  }>;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  ipAddress: string | null;
  userAgent: string | null;
  deviceName: string | null;
  mfaVerified: boolean;
  lastAuthenticatedAt: Date;
  lastActiveAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokeReason: string | null;
  createdAt: Date;
}

export interface SessionWithUser extends SessionRecord {
  user: UserWithMemberships;
}

export interface VerificationTokenRecord {
  id: string;
  userId: string;
  type: TokenType;
  tokenHash: string;
  target: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface InvitationRecord {
  id: string;
  tenantId: string;
  email: string;
  phone: string | null;
  role: TenantRole;
  tokenHash: string;
  invitedById: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  tenant: {
    id: string;
    name: string;
    slug: string;
    isActive: boolean;
  };
}

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: Date;
}

export interface TenantStaffMember {
  membershipId: string;
  tenantId: string;
  userId: string;
  email: string;
  phone: string;
  fullName: string;
  role: TenantRole;
  isActive: boolean;
  mfaEnabled: boolean;
  createdAt: Date;
}

export interface SecurityAuditRecord {
  id: string;
  tenantId: string | null;
  actorId: string | null;
  action: AuditAction;
  entityType: string;
  entityId: string;
  reason: string | null;
  details: string | null;
  ipAddress: string | null;
  createdAt: Date;
}

export interface AuthRepository {
  findUserByEmail(email: string): Promise<UserWithMemberships | null>;
  findUserByPhone(phone: string): Promise<UserWithMemberships | null>;
  findUserById(userId: string): Promise<UserWithMemberships | null>;
  createUser(input: {
    email: string;
    phone: string;
    fullName: string;
    passwordHash: string;
    systemRole?: UserSystemRole;
    isEmailVerified?: boolean;
    isPhoneVerified?: boolean;
    kvkkAcceptedAt?: Date | null;
  }): Promise<UserWithMemberships>;
  updateUser(
    userId: string,
    patch: Partial<{
      passwordHash: string;
      isEmailVerified: boolean;
      isPhoneVerified: boolean;
      mfaEnabled: boolean;
      mfaSecret: string | null;
      failedLoginAttempts: number;
      lockedUntil: Date | null;
      isActive: boolean;
    }>
  ): Promise<UserWithMemberships>;

  findTenantById(tenantId: string): Promise<TenantSummary | null>;
  findTenantBySlug(slug: string): Promise<TenantSummary | null>;
  listTenants(): Promise<TenantSummary[]>;
  createTenant(input: {
    name: string;
    slug: string;
    isActive: boolean;
    description?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    city?: string | null;
    district?: string | null;
    address?: string | null;
  }): Promise<TenantSummary>;
  updateTenantStatus(tenantId: string, isActive: boolean): Promise<TenantSummary>;
  listUsers(): Promise<UserWithMemberships[]>;
  updateUserAdminFields(
    userId: string,
    data: { isActive?: boolean | undefined; systemRole?: UserSystemRole | undefined },
  ): Promise<UserWithMemberships>;
  upsertMembership(input: {
    tenantId: string;
    userId: string;
    role: TenantRole;
    isActive: boolean;
  }): Promise<void>;
  listTenantStaff(tenantId: string): Promise<TenantStaffMember[]>;

  invalidateUnusedTokens(userId: string, type: TokenType, now: Date): Promise<void>;
  createVerificationToken(input: {
    userId: string;
    type: TokenType;
    tokenHash: string;
    target: string;
    expiresAt: Date;
  }): Promise<VerificationTokenRecord>;
  findVerificationTokenByHash(tokenHash: string): Promise<VerificationTokenRecord | null>;
  consumeVerificationTokenAtomically(tokenId: string, now: Date): Promise<boolean>;

  createSession(input: {
    userId: string;
    tokenHash: string;
    ipAddress: string | null;
    userAgent: string | null;
    deviceName: string | null;
    mfaVerified: boolean;
    lastAuthenticatedAt: Date;
    expiresAt: Date;
  }): Promise<SessionRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionWithUser | null>;
  findSessionById(sessionId: string): Promise<SessionRecord | null>;
  updateSession(
    sessionId: string,
    patch: Partial<{
      tokenHash: string;
      mfaVerified: boolean;
      lastAuthenticatedAt: Date;
      lastActiveAt: Date;
      expiresAt: Date;
    }>
  ): Promise<SessionRecord>;
  listActiveSessionsByUser(userId: string, now: Date): Promise<SessionRecord[]>;
  revokeSession(sessionId: string, now: Date, reason: string): Promise<void>;
  revokeAllUserSessions(
    userId: string,
    now: Date,
    reason: string,
    exceptSessionId?: string
  ): Promise<number>;

  createInvitation(input: {
    tenantId: string;
    email: string;
    phone: string | null;
    role: TenantRole;
    tokenHash: string;
    invitedById: string;
    expiresAt: Date;
  }): Promise<InvitationRecord>;
  findInvitationByTokenHash(tokenHash: string): Promise<InvitationRecord | null>;
  consumeInvitationAtomically(invitationId: string, now: Date): Promise<boolean>;

  createAuditLog(input: {
    tenantId?: string | null;
    actorId?: string | null;
    action: AuditAction;
    entityType: string;
    entityId: string;
    reason?: string | null;
    details?: string | null;
    ipAddress?: string | null;
  }): Promise<SecurityAuditRecord>;
  listAuditLogsByTenant(tenantId: string, limit?: number): Promise<SecurityAuditRecord[]>;
  listAuditLogsByUser(userId: string, limit?: number): Promise<SecurityAuditRecord[]>;
}

const USER_WITH_MEMBERSHIPS_INCLUDE = {
  memberships: {
    include: {
      tenant: {
        select: {
          id: true,
          name: true,
          slug: true,
          isActive: true,
        },
      },
    },
  },
} as const;

export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly db: PrismaClient = prisma) {}

  async findUserByEmail(email: string): Promise<UserWithMemberships | null> {
    return this.db.user.findUnique({
      where: { email: email.toLowerCase() },
      include: USER_WITH_MEMBERSHIPS_INCLUDE,
    });
  }

  async findUserByPhone(phone: string): Promise<UserWithMemberships | null> {
    return this.db.user.findUnique({
      where: { phone },
      include: USER_WITH_MEMBERSHIPS_INCLUDE,
    });
  }

  async findUserById(userId: string): Promise<UserWithMemberships | null> {
    return this.db.user.findUnique({
      where: { id: userId },
      include: USER_WITH_MEMBERSHIPS_INCLUDE,
    });
  }

  async createUser(input: {
    email: string;
    phone: string;
    fullName: string;
    passwordHash: string;
    systemRole?: UserSystemRole;
    isEmailVerified?: boolean;
    isPhoneVerified?: boolean;
    kvkkAcceptedAt?: Date | null;
  }): Promise<UserWithMemberships> {
    return this.db.user.create({
      data: {
        email: input.email.toLowerCase(),
        phone: input.phone,
        fullName: input.fullName,
        passwordHash: input.passwordHash,
        systemRole: input.systemRole ?? UserSystemRole.USER,
        isEmailVerified: input.isEmailVerified ?? false,
        isPhoneVerified: input.isPhoneVerified ?? false,
        kvkkAcceptedAt: input.kvkkAcceptedAt ?? null,
      },
      include: USER_WITH_MEMBERSHIPS_INCLUDE,
    });
  }

  async updateUser(
    userId: string,
    patch: Partial<{
      passwordHash: string;
      isEmailVerified: boolean;
      isPhoneVerified: boolean;
      mfaEnabled: boolean;
      mfaSecret: string | null;
      failedLoginAttempts: number;
      lockedUntil: Date | null;
      isActive: boolean;
    }>
  ): Promise<UserWithMemberships> {
    return this.db.user.update({
      where: { id: userId },
      data: patch,
      include: USER_WITH_MEMBERSHIPS_INCLUDE,
    });
  }

  async findTenantById(tenantId: string): Promise<TenantSummary | null> {
    return this.db.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, slug: true, isActive: true, createdAt: true },
    });
  }

  async findTenantBySlug(slug: string): Promise<TenantSummary | null> {
    return this.db.tenant.findUnique({
      where: { slug },
      select: { id: true, name: true, slug: true, isActive: true, createdAt: true },
    });
  }

  async listTenants(): Promise<TenantSummary[]> {
    return this.db.tenant.findMany({
      select: { id: true, name: true, slug: true, isActive: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async createTenant(input: {
    name: string;
    slug: string;
    isActive: boolean;
    description?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    city?: string | null;
    district?: string | null;
    address?: string | null;
  }): Promise<TenantSummary> {
    return this.db.tenant.create({
      data: {
        name: input.name,
        slug: input.slug,
        isActive: input.isActive,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.contactEmail !== undefined ? { contactEmail: input.contactEmail } : {}),
        ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.district !== undefined ? { district: input.district } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
      },
      select: { id: true, name: true, slug: true, isActive: true, createdAt: true },
    });
  }

  async updateTenantStatus(tenantId: string, isActive: boolean): Promise<TenantSummary> {
    return this.db.tenant.update({
      where: { id: tenantId },
      data: { isActive },
      select: { id: true, name: true, slug: true, isActive: true, createdAt: true },
    });
  }

  async listUsers(): Promise<UserWithMemberships[]> {
    return this.db.user.findMany({
      include: {
        memberships: {
          include: { tenant: { select: { id: true, name: true, slug: true, isActive: true } } },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async updateUserAdminFields(
    userId: string,
    data: { isActive?: boolean | undefined; systemRole?: UserSystemRole | undefined },
  ): Promise<UserWithMemberships> {
    return this.db.user.update({
      where: { id: userId },
      data: {
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        ...(data.systemRole !== undefined ? { systemRole: data.systemRole } : {}),
      },
      include: {
        memberships: {
          include: { tenant: { select: { id: true, name: true, slug: true, isActive: true } } },
        },
      },
    });
  }

  async upsertMembership(input: {
    tenantId: string;
    userId: string;
    role: TenantRole;
    isActive: boolean;
  }): Promise<void> {
    await this.db.membership.upsert({
      where: {
        tenantId_userId: {
          tenantId: input.tenantId,
          userId: input.userId,
        },
      },
      update: {
        role: input.role,
        isActive: input.isActive,
      },
      create: {
        tenantId: input.tenantId,
        userId: input.userId,
        role: input.role,
        isActive: input.isActive,
      },
    });
  }

  async listTenantStaff(tenantId: string): Promise<TenantStaffMember[]> {
    const filter = createTenantFilter(tenantId);
    const rows = await this.db.membership.findMany({
      where: filter,
      include: {
        user: {
          select: {
            id: true,
            email: true,
            phone: true,
            fullName: true,
            mfaEnabled: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return rows.map((m) => ({
      membershipId: m.id,
      tenantId: m.tenantId,
      userId: m.userId,
      email: m.user.email,
      phone: m.user.phone,
      fullName: m.user.fullName,
      role: m.role,
      isActive: m.isActive,
      mfaEnabled: m.user.mfaEnabled,
      createdAt: m.createdAt,
    }));
  }

  async invalidateUnusedTokens(userId: string, type: TokenType, now: Date): Promise<void> {
    await this.db.verificationToken.updateMany({
      where: {
        userId,
        type,
        usedAt: null,
      },
      data: {
        usedAt: now,
      },
    });
  }

  async createVerificationToken(input: {
    userId: string;
    type: TokenType;
    tokenHash: string;
    target: string;
    expiresAt: Date;
  }): Promise<VerificationTokenRecord> {
    return this.db.verificationToken.create({
      data: input,
    });
  }

  async findVerificationTokenByHash(tokenHash: string): Promise<VerificationTokenRecord | null> {
    return this.db.verificationToken.findUnique({
      where: { tokenHash },
    });
  }

  async consumeVerificationTokenAtomically(tokenId: string, now: Date): Promise<boolean> {
    const res = await this.db.verificationToken.updateMany({
      where: {
        id: tokenId,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        usedAt: now,
      },
    });
    return res.count === 1;
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    ipAddress: string | null;
    userAgent: string | null;
    deviceName: string | null;
    mfaVerified: boolean;
    lastAuthenticatedAt: Date;
    expiresAt: Date;
  }): Promise<SessionRecord> {
    return this.db.session.create({
      data: {
        ...input,
        lastActiveAt: input.lastAuthenticatedAt,
      },
    });
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionWithUser | null> {
    return this.db.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: USER_WITH_MEMBERSHIPS_INCLUDE,
        },
      },
    });
  }

  async findSessionById(sessionId: string): Promise<SessionRecord | null> {
    return this.db.session.findUnique({
      where: { id: sessionId },
    });
  }

  async updateSession(
    sessionId: string,
    patch: Partial<{
      tokenHash: string;
      mfaVerified: boolean;
      lastAuthenticatedAt: Date;
      lastActiveAt: Date;
      expiresAt: Date;
    }>
  ): Promise<SessionRecord> {
    return this.db.session.update({
      where: { id: sessionId },
      data: patch,
    });
  }

  async listActiveSessionsByUser(userId: string, now: Date): Promise<SessionRecord[]> {
    return this.db.session.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { lastActiveAt: "desc" },
    });
  }

  async revokeSession(sessionId: string, now: Date, reason: string): Promise<void> {
    await this.db.session.update({
      where: { id: sessionId },
      data: {
        revokedAt: now,
        revokeReason: reason,
      },
    });
  }

  async revokeAllUserSessions(
    userId: string,
    now: Date,
    reason: string,
    exceptSessionId?: string
  ): Promise<number> {
    const res = await this.db.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: {
        revokedAt: now,
        revokeReason: reason,
      },
    });
    return res.count;
  }

  async createInvitation(input: {
    tenantId: string;
    email: string;
    phone: string | null;
    role: TenantRole;
    tokenHash: string;
    invitedById: string;
    expiresAt: Date;
  }): Promise<InvitationRecord> {
    return this.db.invitation.create({
      data: input,
      include: {
        tenant: {
          select: { id: true, name: true, slug: true, isActive: true },
        },
      },
    });
  }

  async findInvitationByTokenHash(tokenHash: string): Promise<InvitationRecord | null> {
    return this.db.invitation.findUnique({
      where: { tokenHash },
      include: {
        tenant: {
          select: { id: true, name: true, slug: true, isActive: true },
        },
      },
    });
  }

  async consumeInvitationAtomically(invitationId: string, now: Date): Promise<boolean> {
    const res = await this.db.invitation.updateMany({
      where: {
        id: invitationId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        acceptedAt: now,
      },
    });
    return res.count === 1;
  }

  async createAuditLog(input: {
    tenantId?: string | null;
    actorId?: string | null;
    action: AuditAction;
    entityType: string;
    entityId: string;
    reason?: string | null;
    details?: string | null;
    ipAddress?: string | null;
  }): Promise<SecurityAuditRecord> {
    return this.db.auditLog.create({
      data: {
        tenantId: input.tenantId ?? null,
        actorId: input.actorId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        reason: input.reason ?? null,
        details: input.details ?? null,
        ipAddress: input.ipAddress ?? null,
      },
    });
  }

  async listAuditLogsByTenant(tenantId: string, limit = 50): Promise<SecurityAuditRecord[]> {
    const filter = createTenantFilter(tenantId);
    return this.db.auditLog.findMany({
      where: filter,
      orderBy: { createdAt: "desc" },
      take: Math.min(limit, 200),
    });
  }

  async listAuditLogsByUser(userId: string, limit = 50): Promise<SecurityAuditRecord[]> {
    return this.db.auditLog.findMany({
      where: { actorId: userId },
      orderBy: { createdAt: "desc" },
      take: Math.min(limit, 200),
    });
  }
}

/**
 * Hızlı ve deterministik birim/API entegrasyon testleri için bellek içi AuthRepository.
 */
export class InMemoryAuthRepository implements AuthRepository {
  public readonly tenants = new Map<string, TenantSummary>();
  public readonly users = new Map<string, Omit<UserWithMemberships, "memberships">>();
  public readonly memberships = new Map<
    string,
    { id: string; tenantId: string; userId: string; role: TenantRole; isActive: boolean; createdAt: Date }
  >();
  public readonly verificationTokens = new Map<string, VerificationTokenRecord>();
  public readonly sessions = new Map<string, SessionRecord>();
  public readonly invitations = new Map<string, Omit<InvitationRecord, "tenant">>();
  public readonly auditLogs: SecurityAuditRecord[] = [];

  public seedTenant(input: { id?: string; name: string; slug: string; isActive?: boolean }): TenantSummary {
    const id = input.id ?? crypto.randomUUID();
    const record: TenantSummary = {
      id,
      name: input.name,
      slug: input.slug,
      isActive: input.isActive ?? true,
      createdAt: new Date(),
    };
    this.tenants.set(id, record);
    return record;
  }

  private hydrateUser(userId: string): UserWithMemberships | null {
    const base = this.users.get(userId);
    if (!base) return null;
    const userMemberships: UserWithMemberships["memberships"] = [];
    for (const m of this.memberships.values()) {
      if (m.userId === userId) {
        const tenant = this.tenants.get(m.tenantId);
        if (tenant) {
          userMemberships.push({
            id: m.id,
            tenantId: m.tenantId,
            role: m.role,
            isActive: m.isActive,
            tenant: {
              id: tenant.id,
              name: tenant.name,
              slug: tenant.slug,
              isActive: tenant.isActive,
            },
          });
        }
      }
    }
    return { ...base, memberships: userMemberships };
  }

  async findUserByEmail(email: string): Promise<UserWithMemberships | null> {
    const normalized = email.toLowerCase();
    for (const u of this.users.values()) {
      if (u.email === normalized) {
        return this.hydrateUser(u.id);
      }
    }
    return null;
  }

  async findUserByPhone(phone: string): Promise<UserWithMemberships | null> {
    for (const u of this.users.values()) {
      if (u.phone === phone) {
        return this.hydrateUser(u.id);
      }
    }
    return null;
  }

  async findUserById(userId: string): Promise<UserWithMemberships | null> {
    return this.hydrateUser(userId);
  }

  async createUser(input: {
    email: string;
    phone: string;
    fullName: string;
    passwordHash: string;
    systemRole?: UserSystemRole;
    isEmailVerified?: boolean;
    isPhoneVerified?: boolean;
    kvkkAcceptedAt?: Date | null;
  }): Promise<UserWithMemberships> {
    const id = crypto.randomUUID();
    const base: Omit<UserWithMemberships, "memberships"> = {
      id,
      email: input.email.toLowerCase(),
      phone: input.phone,
      fullName: input.fullName,
      passwordHash: input.passwordHash,
      systemRole: input.systemRole ?? UserSystemRole.USER,
      isActive: true,
      isEmailVerified: input.isEmailVerified ?? false,
      isPhoneVerified: input.isPhoneVerified ?? false,
      mfaEnabled: false,
      mfaSecret: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
      kvkkAcceptedAt: input.kvkkAcceptedAt ?? null,
      createdAt: new Date(),
    };
    this.users.set(id, base);
    return { ...base, memberships: [] };
  }

  async updateUser(
    userId: string,
    patch: Partial<{
      passwordHash: string;
      isEmailVerified: boolean;
      isPhoneVerified: boolean;
      mfaEnabled: boolean;
      mfaSecret: string | null;
      failedLoginAttempts: number;
      lockedUntil: Date | null;
      isActive: boolean;
    }>
  ): Promise<UserWithMemberships> {
    const existing = this.users.get(userId);
    if (!existing) throw new Error("Kullanıcı bulunamadı.");
    const updated = { ...existing, ...patch };
    this.users.set(userId, updated);
    const hydrated = this.hydrateUser(userId);
    if (!hydrated) throw new Error("Kullanıcı bulunamadı.");
    return hydrated;
  }

  async findTenantById(tenantId: string): Promise<TenantSummary | null> {
    return this.tenants.get(tenantId) ?? null;
  }

  async findTenantBySlug(slug: string): Promise<TenantSummary | null> {
    for (const tenant of this.tenants.values()) {
      if (tenant.slug === slug) return tenant;
    }
    return null;
  }

  async listTenants(): Promise<TenantSummary[]> {
    return Array.from(this.tenants.values());
  }

  async createTenant(input: {
    name: string;
    slug: string;
    isActive: boolean;
    description?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    city?: string | null;
    district?: string | null;
    address?: string | null;
  }): Promise<TenantSummary> {
    const tenant: TenantSummary = {
      id: crypto.randomUUID(),
      name: input.name,
      slug: input.slug,
      isActive: input.isActive,
      createdAt: new Date(),
    };
    this.tenants.set(tenant.id, tenant);
    return tenant;
  }

  async updateTenantStatus(tenantId: string, isActive: boolean): Promise<TenantSummary> {
    const existing = this.tenants.get(tenantId);
    if (!existing) throw new Error("İşletme bulunamadı.");
    const updated: TenantSummary = { ...existing, isActive };
    this.tenants.set(tenantId, updated);
    return updated;
  }

  async listUsers(): Promise<UserWithMemberships[]> {
    return Array.from(this.users.values()).map((u) => ({
      ...u,
      memberships: [],
    }));
  }

  async updateUserAdminFields(
    userId: string,
    data: { isActive?: boolean | undefined; systemRole?: UserSystemRole | undefined },
  ): Promise<UserWithMemberships> {
    const existing = this.users.get(userId);
    if (!existing) throw new Error("Kullanıcı bulunamadı.");
    const updated = {
      ...existing,
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      ...(data.systemRole !== undefined ? { systemRole: data.systemRole } : {}),
      updatedAt: new Date(),
    };
    this.users.set(userId, updated);
    return {
      ...updated,
      memberships: [],
    };
  }

  async upsertMembership(input: {
    tenantId: string;
    userId: string;
    role: TenantRole;
    isActive: boolean;
  }): Promise<void> {
    const compositeKey = `${input.tenantId}:${input.userId}`;
    const existing = this.memberships.get(compositeKey);
    this.memberships.set(compositeKey, {
      id: existing?.id ?? crypto.randomUUID(),
      tenantId: input.tenantId,
      userId: input.userId,
      role: input.role,
      isActive: input.isActive,
      createdAt: existing?.createdAt ?? new Date(),
    });
  }

  async listTenantStaff(tenantId: string): Promise<TenantStaffMember[]> {
    const filter = createTenantFilter(tenantId);
    const results: TenantStaffMember[] = [];
    for (const m of this.memberships.values()) {
      if (m.tenantId === filter.tenantId) {
        const u = this.users.get(m.userId);
        if (u) {
          results.push({
            membershipId: m.id,
            tenantId: m.tenantId,
            userId: m.userId,
            email: u.email,
            phone: u.phone,
            fullName: u.fullName,
            role: m.role,
            isActive: m.isActive,
            mfaEnabled: u.mfaEnabled,
            createdAt: m.createdAt,
          });
        }
      }
    }
    return results;
  }

  async invalidateUnusedTokens(userId: string, type: TokenType, now: Date): Promise<void> {
    for (const [id, tok] of this.verificationTokens.entries()) {
      if (tok.userId === userId && tok.type === type && tok.usedAt === null) {
        this.verificationTokens.set(id, { ...tok, usedAt: now });
      }
    }
  }

  async createVerificationToken(input: {
    userId: string;
    type: TokenType;
    tokenHash: string;
    target: string;
    expiresAt: Date;
  }): Promise<VerificationTokenRecord> {
    const id = crypto.randomUUID();
    const record: VerificationTokenRecord = {
      id,
      userId: input.userId,
      type: input.type,
      tokenHash: input.tokenHash,
      target: input.target,
      expiresAt: input.expiresAt,
      usedAt: null,
      createdAt: new Date(),
    };
    this.verificationTokens.set(id, record);
    return record;
  }

  async findVerificationTokenByHash(tokenHash: string): Promise<VerificationTokenRecord | null> {
    for (const tok of this.verificationTokens.values()) {
      if (tok.tokenHash === tokenHash) return tok;
    }
    return null;
  }

  async consumeVerificationTokenAtomically(tokenId: string, now: Date): Promise<boolean> {
    const tok = this.verificationTokens.get(tokenId);
    if (!tok || tok.usedAt !== null || tok.expiresAt.getTime() <= now.getTime()) {
      return false;
    }
    this.verificationTokens.set(tokenId, { ...tok, usedAt: now });
    return true;
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    ipAddress: string | null;
    userAgent: string | null;
    deviceName: string | null;
    mfaVerified: boolean;
    lastAuthenticatedAt: Date;
    expiresAt: Date;
  }): Promise<SessionRecord> {
    const id = crypto.randomUUID();
    const record: SessionRecord = {
      id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      deviceName: input.deviceName,
      mfaVerified: input.mfaVerified,
      lastAuthenticatedAt: input.lastAuthenticatedAt,
      lastActiveAt: input.lastAuthenticatedAt,
      expiresAt: input.expiresAt,
      revokedAt: null,
      revokeReason: null,
      createdAt: new Date(),
    };
    this.sessions.set(id, record);
    return record;
  }

  async findSessionByTokenHash(tokenHash: string): Promise<SessionWithUser | null> {
    for (const s of this.sessions.values()) {
      if (s.tokenHash === tokenHash) {
        const user = this.hydrateUser(s.userId);
        if (!user) return null;
        return { ...s, user };
      }
    }
    return null;
  }

  async findSessionById(sessionId: string): Promise<SessionRecord | null> {
    return this.sessions.get(sessionId) ?? null;
  }

  async updateSession(
    sessionId: string,
    patch: Partial<{
      tokenHash: string;
      mfaVerified: boolean;
      lastAuthenticatedAt: Date;
      lastActiveAt: Date;
      expiresAt: Date;
    }>
  ): Promise<SessionRecord> {
    const existing = this.sessions.get(sessionId);
    if (!existing) throw new Error("Oturum bulunamadı.");
    const updated = { ...existing, ...patch };
    this.sessions.set(sessionId, updated);
    return updated;
  }

  async listActiveSessionsByUser(userId: string, now: Date): Promise<SessionRecord[]> {
    const list: SessionRecord[] = [];
    for (const s of this.sessions.values()) {
      if (s.userId === userId && s.revokedAt === null && s.expiresAt.getTime() > now.getTime()) {
        list.push(s);
      }
    }
    return list.sort((a, b) => b.lastActiveAt.getTime() - a.lastActiveAt.getTime());
  }

  async revokeSession(sessionId: string, now: Date, reason: string): Promise<void> {
    const existing = this.sessions.get(sessionId);
    if (existing) {
      this.sessions.set(sessionId, { ...existing, revokedAt: now, revokeReason: reason });
    }
  }

  async revokeAllUserSessions(
    userId: string,
    now: Date,
    reason: string,
    exceptSessionId?: string
  ): Promise<number> {
    let count = 0;
    for (const [id, s] of this.sessions.entries()) {
      if (s.userId === userId && s.revokedAt === null && id !== exceptSessionId) {
        this.sessions.set(id, { ...s, revokedAt: now, revokeReason: reason });
        count += 1;
      }
    }
    return count;
  }

  async createInvitation(input: {
    tenantId: string;
    email: string;
    phone: string | null;
    role: TenantRole;
    tokenHash: string;
    invitedById: string;
    expiresAt: Date;
  }): Promise<InvitationRecord> {
    const tenant = this.tenants.get(input.tenantId);
    if (!tenant) throw new Error("İşletme bulunamadı.");
    const id = crypto.randomUUID();
    const base: Omit<InvitationRecord, "tenant"> = {
      id,
      tenantId: input.tenantId,
      email: input.email.toLowerCase(),
      phone: input.phone,
      role: input.role,
      tokenHash: input.tokenHash,
      invitedById: input.invitedById,
      expiresAt: input.expiresAt,
      acceptedAt: null,
      revokedAt: null,
      createdAt: new Date(),
    };
    this.invitations.set(id, base);
    return { ...base, tenant };
  }

  async findInvitationByTokenHash(tokenHash: string): Promise<InvitationRecord | null> {
    for (const inv of this.invitations.values()) {
      if (inv.tokenHash === tokenHash) {
        const tenant = this.tenants.get(inv.tenantId);
        if (!tenant) return null;
        return { ...inv, tenant };
      }
    }
    return null;
  }

  async consumeInvitationAtomically(invitationId: string, now: Date): Promise<boolean> {
    const inv = this.invitations.get(invitationId);
    if (
      !inv ||
      inv.acceptedAt !== null ||
      inv.revokedAt !== null ||
      inv.expiresAt.getTime() <= now.getTime()
    ) {
      return false;
    }
    this.invitations.set(invitationId, { ...inv, acceptedAt: now });
    return true;
  }

  async createAuditLog(input: {
    tenantId?: string | null;
    actorId?: string | null;
    action: AuditAction;
    entityType: string;
    entityId: string;
    reason?: string | null;
    details?: string | null;
    ipAddress?: string | null;
  }): Promise<SecurityAuditRecord> {
    const record: SecurityAuditRecord = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId ?? null,
      actorId: input.actorId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      reason: input.reason ?? null,
      details: input.details ?? null,
      ipAddress: input.ipAddress ?? null,
      createdAt: new Date(),
    };
    this.auditLogs.unshift(record);
    return record;
  }

  async listAuditLogsByTenant(tenantId: string, limit = 50): Promise<SecurityAuditRecord[]> {
    const filter = createTenantFilter(tenantId);
    return this.auditLogs.filter((l) => l.tenantId === filter.tenantId).slice(0, limit);
  }

  async listAuditLogsByUser(userId: string, limit = 50): Promise<SecurityAuditRecord[]> {
    return this.auditLogs.filter((l) => l.actorId === userId).slice(0, limit);
  }
}

