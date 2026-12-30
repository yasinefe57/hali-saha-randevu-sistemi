import {
  UserSystemRole,
  TenantRole,
  TokenType,
  AuditAction,
} from "@halisaha/database";
import {
  hashPassword,
  verifyPassword,
  verifyPasswordTimingSafe,
  generateOpaqueToken,
  generateOtpCode,
  hashToken,
  encryptSecret,
  decryptSecret,
} from "./crypto";
import { generateTotpSecret, buildTotpUri, verifyTotpCode } from "./totp";
import {
  AUTH_RATE_LIMITS,
  calculateProgressiveDelaySeconds,
  defaultRateLimiter,
  type InMemoryRateLimiter,
} from "./rate-limit";
import {
  requireAuthenticated,
  requirePlatformPermission,
  requireTenantPermission,
  assertUserResourceOwnership,
  type AuthenticatedActor,
} from "./rbac";
import { AuthError } from "./errors";
import {
  PrismaAuthRepository,
  type AuthRepository,
  type UserWithMemberships,
  type TenantSummary,
  type TenantStaffMember,
  type SecurityAuditRecord,
} from "./repository";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 gün
const VERIFICATION_CODE_TTL_MS = 15 * 60 * 1000; // 15 dakika
const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000; // 15 dakika (tek kullanımlık & süreli)
const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 dakika
const INVITATION_TTL_MS = 48 * 60 * 60 * 1000; // 48 saat

export interface RequestContextMeta {
  ipAddress: string;
  userAgent?: string | undefined;
  deviceName?: string | undefined;
  now?: Date | undefined;
}

export interface OutboundAuthNotification {
  to: string;
  channel: "EMAIL" | "PHONE";
  kind: "VERIFICATION" | "PASSWORD_RESET" | "INVITATION";
  secretPayload: string;
  expiresAt: Date;
  userId?: string | undefined;
  tenantId?: string | undefined;
  tenantName?: string | undefined;
  role?: string | undefined;
}

export interface AuthNotificationDispatcher {
  dispatch(notification: OutboundAuthNotification): Promise<void>;
}

class NoopAuthNotificationDispatcher implements AuthNotificationDispatcher {
  async dispatch(_notification: OutboundAuthNotification): Promise<void> {
    // Faz 8 bildirim sağlayıcısı (SMTP / SMS) bağlanana kadar güvenli sessiz teslimat katmanı.
    // Güvenlik kuralı gereği ham token/OTP asla loglara yazılmaz.
  }
}

function hashScopedOtp(userId: string, type: TokenType, code: string): string {
  return hashToken(`${userId}:${type}:${code.trim()}`);
}

export function toAuthenticatedActor(
  user: UserWithMemberships,
  session: {
    id: string;
    mfaVerified: boolean;
    lastAuthenticatedAt: Date;
  }
): AuthenticatedActor {
  return {
    userId: user.id,
    sessionId: session.id,
    email: user.email,
    fullName: user.fullName,
    systemRole: user.systemRole,
    isActive: user.isActive,
    isEmailVerified: user.isEmailVerified,
    isPhoneVerified: user.isPhoneVerified,
    mfaEnabled: user.mfaEnabled,
    mfaVerified: session.mfaVerified,
    lastAuthenticatedAt: session.lastAuthenticatedAt,
    memberships: user.memberships.map((m) => ({
      tenantId: m.tenantId,
      tenantSlug: m.tenant.slug,
      tenantIsActive: m.tenant.isActive,
      role: m.role,
      isActive: m.isActive,
    })),
  };
}

export type LoginResult =
  | {
      status: "AUTHENTICATED";
      rawSessionToken: string;
      expiresAt: Date;
      actor: AuthenticatedActor;
    }
  | {
      status: "MFA_REQUIRED";
      challengeToken: string;
      expiresAt: Date;
    };

export class AuthService {
  private readonly repo: AuthRepository;
  private readonly rateLimiter: InMemoryRateLimiter;
  private readonly notifier: AuthNotificationDispatcher;

  constructor(deps?: {
    repo?: AuthRepository;
    rateLimiter?: InMemoryRateLimiter;
    notifier?: AuthNotificationDispatcher;
  }) {
    this.repo = deps?.repo ?? new PrismaAuthRepository();
    this.rateLimiter = deps?.rateLimiter ?? defaultRateLimiter;
    this.notifier = deps?.notifier ?? new NoopAuthNotificationDispatcher();
  }

  public getRepository(): AuthRepository {
    return this.repo;
  }

  /**
   * 1. Müşteri e-posta veya telefon doğrulamalı kayıt akışı.
   */
  async registerCustomer(
    input: {
      email: string;
      phone: string;
      fullName: string;
      password: string;
      kvkkConsent: true;
      verificationChannel: "EMAIL" | "PHONE";
    },
    meta: RequestContextMeta
  ): Promise<{
    userId: string;
    verificationChannel: "EMAIL" | "PHONE";
    expiresAt: Date;
    devOtpCode?: string;
  }> {
    const now = meta.now ?? new Date();
    this.rateLimiter.assertAllowed(
      `register:ip:${meta.ipAddress}`,
      AUTH_RATE_LIMITS.registerByIp,
      now.getTime()
    );

    const existingEmail = await this.repo.findUserByEmail(input.email);
    if (existingEmail) {
      throw new AuthError("CONFLICT", "Bu e-posta adresi ile kayıtlı bir hesap zaten mevcut.", 409);
    }

    const existingPhone = await this.repo.findUserByPhone(input.phone);
    if (existingPhone) {
      throw new AuthError("CONFLICT", "Bu telefon numarası ile kayıtlı bir hesap zaten mevcut.", 409);
    }

    const passwordHash = await hashPassword(input.password);
    const user = await this.repo.createUser({
      email: input.email,
      phone: input.phone,
      fullName: input.fullName,
      passwordHash,
      systemRole: UserSystemRole.USER,
      kvkkAcceptedAt: input.kvkkConsent ? now : null,
    });

    const tokenType =
      input.verificationChannel === "PHONE"
        ? TokenType.PHONE_VERIFICATION
        : TokenType.EMAIL_VERIFICATION;
    const target = input.verificationChannel === "PHONE" ? user.phone : user.email;
    const otpCode = generateOtpCode();
    const expiresAt = new Date(now.getTime() + VERIFICATION_CODE_TTL_MS);

    await this.repo.createVerificationToken({
      userId: user.id,
      type: tokenType,
      tokenHash: hashScopedOtp(user.id, tokenType, otpCode),
      target,
      expiresAt,
    });

    await this.notifier.dispatch({
      to: target,
      channel: input.verificationChannel,
      kind: "VERIFICATION",
      secretPayload: otpCode,
      expiresAt,
      userId: user.id,
    });

    await this.repo.createAuditLog({
      actorId: user.id,
      action: AuditAction.AUTH_REGISTER,
      entityType: "User",
      entityId: user.id,
      reason: `Müşteri kaydı oluşturuldu (${input.verificationChannel} doğrulaması başlatıldı)`,
      ipAddress: meta.ipAddress,
    });

    const isMockChannel =
      process.env.NODE_ENV !== "production" &&
      ((input.verificationChannel === "EMAIL" &&
        (process.env["EMAIL_PROVIDER"]?.trim().toLowerCase() ?? "mock") === "mock") ||
        (input.verificationChannel === "PHONE" &&
          (process.env["SMS_PROVIDER"]?.trim().toLowerCase() ?? "mock") === "mock"));

    return {
      userId: user.id,
      verificationChannel: input.verificationChannel,
      expiresAt,
      ...(isMockChannel ? { devOtpCode: otpCode } : {}),
    };
  }

  /**
   * 1b. İşletme / Halı Saha Sahibi (OWNER) kendi tesisini oluşturarak kayıt olur.
   */
  async registerOwner(
    input: {
      email: string;
      phone: string;
      fullName: string;
      password: string;
      kvkkConsent: true;
      verificationChannel: "EMAIL" | "PHONE";
      businessName: string;
      businessSlug?: string | undefined;
      companyType: "INDIVIDUAL" | "CORPORATE" | "CLUB";
      taxNumber: string;
      taxOffice: string;
      iban: string;
      city: string;
      district: string;
      address: string;
      contactPhone?: string | undefined;
      contactEmail?: string | undefined;
      description?: string | undefined;
    },
    meta: RequestContextMeta
  ): Promise<{
    userId: string;
    tenantId: string;
    tenantSlug: string;
    verificationChannel: "EMAIL" | "PHONE";
    expiresAt: Date;
    devOtpCode?: string;
  }> {
    const now = meta.now ?? new Date();
    this.rateLimiter.assertAllowed(
      `register:ip:${meta.ipAddress}`,
      AUTH_RATE_LIMITS.registerByIp,
      now.getTime()
    );

    const existingEmail = await this.repo.findUserByEmail(input.email);
    if (existingEmail) {
      throw new AuthError("CONFLICT", "Bu e-posta adresi ile kayıtlı bir hesap zaten mevcut.", 409);
    }

    const existingPhone = await this.repo.findUserByPhone(input.phone);
    if (existingPhone) {
      throw new AuthError("CONFLICT", "Bu telefon numarası ile kayıtlı bir hesap zaten mevcut.", 409);
    }

    const baseSlug = (input.businessSlug ?? input.businessName)
      .toLowerCase()
      .replace(/ğ/g, "g")
      .replace(/ü/g, "u")
      .replace(/ş/g, "s")
      .replace(/ı/g, "i")
      .replace(/ö/g, "o")
      .replace(/ç/g, "c")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 70);

    if (baseSlug.length < 2) {
      throw new AuthError("VALIDATION_ERROR", "Geçerli bir tesis URL kısa adı oluşturulamadı.", 400);
    }

    let finalSlug = baseSlug;
    const slugTaken = await this.repo.findTenantBySlug(finalSlug);
    if (slugTaken) {
      if (input.businessSlug) {
        throw new AuthError(
          "CONFLICT",
          "Bu işletme URL kısa adı zaten kullanılıyor. Lütfen farklı bir kısa ad seçin.",
          409
        );
      }
      finalSlug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
    }

    const passwordHash = await hashPassword(input.password);
    const user = await this.repo.createUser({
      email: input.email,
      phone: input.phone,
      fullName: input.fullName,
      passwordHash,
      systemRole: UserSystemRole.USER,
      kvkkAcceptedAt: input.kvkkConsent ? now : null,
    });

    const companyLabel =
      input.companyType === "CORPORATE"
        ? "Şirket (Ltd/A.Ş.)"
        : input.companyType === "CLUB"
          ? "Spor Kulübü / Belediye"
          : "Şahıs İşletmesi";
    const verificationSummary = `[Onay Bilgisi] Tür: ${companyLabel} | VKN/TCKN: ${input.taxNumber} | Vergi Dairesi: ${input.taxOffice} | IBAN: ${input.iban}`;
    const combinedDescription = input.description
      ? `${input.description}\n${verificationSummary}`
      : verificationSummary;

    const requireAdminApproval = process.env["REQUIRE_ADMIN_TENANT_APPROVAL"] === "true";

    const tenant = await this.repo.createTenant({
      name: input.businessName,
      slug: finalSlug,
      isActive: !requireAdminApproval,
      city: input.city,
      district: input.district,
      address: input.address,
      contactPhone: input.contactPhone ?? input.phone,
      contactEmail: input.contactEmail ?? input.email,
      description: combinedDescription,
    });

    await this.repo.upsertMembership({
      tenantId: tenant.id,
      userId: user.id,
      role: TenantRole.OWNER,
      isActive: true,
    });

    const tokenType =
      input.verificationChannel === "PHONE"
        ? TokenType.PHONE_VERIFICATION
        : TokenType.EMAIL_VERIFICATION;
    const target = input.verificationChannel === "PHONE" ? user.phone : user.email;
    const otpCode = generateOtpCode();
    const expiresAt = new Date(now.getTime() + VERIFICATION_CODE_TTL_MS);

    await this.repo.createVerificationToken({
      userId: user.id,
      type: tokenType,
      tokenHash: hashScopedOtp(user.id, tokenType, otpCode),
      target,
      expiresAt,
    });

    await this.notifier.dispatch({
      to: target,
      channel: input.verificationChannel,
      kind: "VERIFICATION",
      secretPayload: otpCode,
      expiresAt,
      userId: user.id,
      tenantId: tenant.id,
      tenantName: tenant.name,
      role: TenantRole.OWNER,
    });

    await this.repo.createAuditLog({
      tenantId: tenant.id,
      actorId: user.id,
      action: AuditAction.AUTH_REGISTER,
      entityType: "Tenant",
      entityId: tenant.id,
      reason: `İşletme hesabı ve OWNER üyeliği oluşturuldu (${tenant.slug})`,
      ipAddress: meta.ipAddress,
    });

    const isMockChannel =
      process.env.NODE_ENV !== "production" &&
      ((input.verificationChannel === "EMAIL" &&
        (process.env["EMAIL_PROVIDER"]?.trim().toLowerCase() ?? "mock") === "mock") ||
        (input.verificationChannel === "PHONE" &&
          (process.env["SMS_PROVIDER"]?.trim().toLowerCase() ?? "mock") === "mock"));

    return {
      userId: user.id,
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      verificationChannel: input.verificationChannel,
      expiresAt,
      ...(isMockChannel ? { devOtpCode: otpCode } : {}),
    };
  }

  /**
   * E-posta veya telefon doğrulama kodunu tek kullanımlık olarak onaylar.
   */
  async verifyContact(
    input: { userId: string; channel: "EMAIL" | "PHONE"; code: string },
    meta: RequestContextMeta
  ): Promise<{ verified: true; channel: "EMAIL" | "PHONE" }> {
    const now = meta.now ?? new Date();
    this.rateLimiter.assertAllowed(
      `verify:ip:${meta.ipAddress}`,
      AUTH_RATE_LIMITS.verifyByIp,
      now.getTime()
    );

    const tokenType =
      input.channel === "PHONE" ? TokenType.PHONE_VERIFICATION : TokenType.EMAIL_VERIFICATION;
    const computedHash = hashScopedOtp(input.userId, tokenType, input.code);
    const record = await this.repo.findVerificationTokenByHash(computedHash);

    if (!record || record.userId !== input.userId || record.type !== tokenType) {
      throw new AuthError(
        "INVALID_OR_EXPIRED_TOKEN",
        "Doğrulama kodu geçersiz veya süresi dolmuş.",
        400
      );
    }

    const consumed = await this.repo.consumeVerificationTokenAtomically(record.id, now);
    if (!consumed) {
      throw new AuthError(
        "INVALID_OR_EXPIRED_TOKEN",
        "Doğrulama kodu daha önce kullanılmış veya süresi dolmuş.",
        400
      );
    }

    await this.repo.updateUser(
      input.userId,
      input.channel === "PHONE" ? { isPhoneVerified: true } : { isEmailVerified: true }
    );

    await this.repo.createAuditLog({
      actorId: input.userId,
      action: AuditAction.AUTH_VERIFY_CONTACT,
      entityType: "User",
      entityId: input.userId,
      reason: `${input.channel} doğrulaması tamamlandı`,
      ipAddress: meta.ipAddress,
    });

    return { verified: true, channel: input.channel };
  }

  /**
   * 2. Güvenli giriş + Brute-force kontrollü gecikme + MFA desteği.
   */
  async login(
    input: { email: string; password: string },
    meta: RequestContextMeta
  ): Promise<LoginResult> {
    const now = meta.now ?? new Date();
    const normalizedEmail = input.email.toLowerCase();

    this.rateLimiter.assertAllowed(
      `login:ip:${meta.ipAddress}`,
      AUTH_RATE_LIMITS.loginByIp,
      now.getTime()
    );
    this.rateLimiter.assertAllowed(
      `login:email:${normalizedEmail}`,
      AUTH_RATE_LIMITS.loginByIdentifier,
      now.getTime()
    );

    const user = await this.repo.findUserByEmail(normalizedEmail);

    // Kontrollü gecikme (Progressive Delay) kontrolü: Hesabı kalıcı kilitlemez, geçici bekleme uygular.
    if (user?.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      const waitSeconds = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000);
      throw new AuthError(
        "COOLDOWN_ACTIVE",
        `Çok sayıda hatalı giriş denemesi tespit edildi. Lütfen ${waitSeconds} saniye bekleyip tekrar deneyin.`,
        429,
        { retryAfterSeconds: waitSeconds }
      );
    }

    const isPasswordValid = await verifyPasswordTimingSafe(input.password, user?.passwordHash);

    if (!user || !isPasswordValid) {
      if (user) {
        const nextAttempts = user.failedLoginAttempts + 1;
        const delaySeconds = calculateProgressiveDelaySeconds(nextAttempts);
        const cooldownUntil =
          delaySeconds > 0 ? new Date(now.getTime() + delaySeconds * 1000) : null;

        await this.repo.updateUser(user.id, {
          failedLoginAttempts: nextAttempts,
          lockedUntil: cooldownUntil,
        });

        await this.repo.createAuditLog({
          actorId: user.id,
          action:
            nextAttempts >= 3
              ? AuditAction.AUTH_SUSPICIOUS_ACTIVITY
              : AuditAction.AUTH_LOGIN_FAILED,
          entityType: "User",
          entityId: user.id,
          reason:
            nextAttempts >= 3
              ? `Şüpheli ardışık hatalı giriş (${nextAttempts}. deneme, ${delaySeconds}sn gecikme uygulandı)`
              : "Hatalı parola ile giriş denemesi",
          ipAddress: meta.ipAddress,
        });
      }

      throw new AuthError("INVALID_CREDENTIALS", "E-posta adresi veya parola hatalı.", 401);
    }

    if (!user.isActive) {
      throw new AuthError("ACCOUNT_DISABLED", "Hesabınız aktif durumda değil.", 403);
    }

    // Başarılı parola doğrulaması: hata sayacını ve geçici gecikmeyi sıfırla
    if (user.failedLoginAttempts > 0 || user.lockedUntil !== null) {
      await this.repo.updateUser(user.id, {
        failedLoginAttempts: 0,
        lockedUntil: null,
      });
    }

    // MFA etkinse tam oturum açmadan önce tek kullanımlık MFA challenge başlat
    if (user.mfaEnabled && user.mfaSecret) {
      await this.repo.invalidateUnusedTokens(user.id, TokenType.MFA_CHALLENGE, now);
      const challengeToken = generateOpaqueToken(32);
      const expiresAt = new Date(now.getTime() + MFA_CHALLENGE_TTL_MS);

      await this.repo.createVerificationToken({
        userId: user.id,
        type: TokenType.MFA_CHALLENGE,
        tokenHash: hashToken(challengeToken),
        target: user.email,
        expiresAt,
      });

      return {
        status: "MFA_REQUIRED",
        challengeToken,
        expiresAt,
      };
    }

    return this.issueNewSession(user, false, meta, now);
  }

  /**
   * Giriş sırasında MFA (TOTP) kodunu doğrulayarak oturumu tamamlar.
   */
  async verifyMfaChallenge(
    input: { challengeToken: string; code: string },
    meta: RequestContextMeta
  ): Promise<Extract<LoginResult, { status: "AUTHENTICATED" }>> {
    const now = meta.now ?? new Date();
    this.rateLimiter.assertAllowed(
      `mfa:ip:${meta.ipAddress}`,
      AUTH_RATE_LIMITS.mfaVerify,
      now.getTime()
    );

    const tokenRecord = await this.repo.findVerificationTokenByHash(
      hashToken(input.challengeToken)
    );
    if (
      !tokenRecord ||
      tokenRecord.type !== TokenType.MFA_CHALLENGE ||
      tokenRecord.usedAt !== null ||
      tokenRecord.expiresAt.getTime() <= now.getTime()
    ) {
      throw new AuthError(
        "INVALID_OR_EXPIRED_TOKEN",
        "MFA doğrulama oturumu geçersiz veya süresi dolmuş. Lütfen tekrar giriş yapın.",
        401
      );
    }

    const user = await this.repo.findUserById(tokenRecord.userId);
    if (!user || !user.isActive || !user.mfaEnabled || !user.mfaSecret) {
      throw new AuthError("UNAUTHORIZED", "MFA doğrulaması yapılamadı.", 401);
    }

    const rawSecret = decryptSecret(user.mfaSecret);
    const isValidCode = verifyTotpCode(rawSecret, input.code, now.getTime());
    if (!isValidCode) {
      await this.repo.createAuditLog({
        actorId: user.id,
        action: AuditAction.AUTH_LOGIN_FAILED,
        entityType: "User",
        entityId: user.id,
        reason: "Hatalı MFA (TOTP) kodu girildi",
        ipAddress: meta.ipAddress,
      });
      throw new AuthError("INVALID_CREDENTIALS", "Doğrulama kodu hatalı.", 401);
    }

    const consumed = await this.repo.consumeVerificationTokenAtomically(tokenRecord.id, now);
    if (!consumed) {
      throw new AuthError(
        "INVALID_OR_EXPIRED_TOKEN",
        "Bu doğrulama isteği zaten kullanılmış.",
        401
      );
    }

    return this.issueNewSession(user, true, meta, now);
  }

  private async issueNewSession(
    user: UserWithMemberships,
    mfaVerified: boolean,
    meta: RequestContextMeta,
    now: Date
  ): Promise<Extract<LoginResult, { status: "AUTHENTICATED" }>> {
    const rawSessionToken = generateOpaqueToken(32);
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    const session = await this.repo.createSession({
      userId: user.id,
      tokenHash: hashToken(rawSessionToken),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent ?? null,
      deviceName: meta.deviceName ?? null,
      mfaVerified,
      lastAuthenticatedAt: now,
      expiresAt,
    });

    await this.repo.createAuditLog({
      actorId: user.id,
      action: AuditAction.AUTH_LOGIN_SUCCESS,
      entityType: "Session",
      entityId: session.id,
      reason: mfaVerified ? "MFA doğrulamalı başarılı giriş" : "Başarılı giriş",
      ipAddress: meta.ipAddress,
    });

    return {
      status: "AUTHENTICATED",
      rawSessionToken,
      expiresAt,
      actor: toAuthenticatedActor(user, session),
    };
  }

  /**
   * Cookie içindeki ham session token'dan aktif kullanıcıyı çözümler.
   */
  async authenticateSessionToken(
    rawSessionToken: string | null | undefined,
    now = new Date()
  ): Promise<AuthenticatedActor | null> {
    if (!rawSessionToken || rawSessionToken.trim() === "") {
      return null;
    }

    const sessionWithUser = await this.repo.findSessionByTokenHash(hashToken(rawSessionToken));
    if (!sessionWithUser) {
      return null;
    }

    if (
      sessionWithUser.revokedAt !== null ||
      sessionWithUser.expiresAt.getTime() <= now.getTime() ||
      !sessionWithUser.user.isActive
    ) {
      return null;
    }

    return toAuthenticatedActor(sessionWithUser.user, sessionWithUser);
  }

  /**
   * Oturum yenileme (Token Rotation): Eski session token'ı geçersiz kılıp yeni token üretir.
   */
  async refreshSession(
    rawSessionToken: string | null | undefined,
    meta: RequestContextMeta
  ): Promise<{ rawSessionToken: string; expiresAt: Date; actor: AuthenticatedActor }> {
    const now = meta.now ?? new Date();
    if (!rawSessionToken) {
      throw new AuthError("UNAUTHORIZED", "Yenilenecek aktif oturum bulunamadı.", 401);
    }

    const existing = await this.repo.findSessionByTokenHash(hashToken(rawSessionToken));
    if (
      !existing ||
      existing.revokedAt !== null ||
      existing.expiresAt.getTime() <= now.getTime() ||
      !existing.user.isActive
    ) {
      throw new AuthError("UNAUTHORIZED", "Oturum süresi dolmuş veya iptal edilmiş.", 401);
    }

    const nextRawToken = generateOpaqueToken(32);
    const nextExpiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    const updated = await this.repo.updateSession(existing.id, {
      tokenHash: hashToken(nextRawToken),
      lastActiveAt: now,
      expiresAt: nextExpiresAt,
    });

    return {
      rawSessionToken: nextRawToken,
      expiresAt: nextExpiresAt,
      actor: toAuthenticatedActor(existing.user, updated),
    };
  }

  /**
   * Güvenli çıkış: Mevcut oturumu iptal eder.
   */
  async logout(
    rawSessionToken: string | null | undefined,
    meta: RequestContextMeta
  ): Promise<void> {
    if (!rawSessionToken) return;
    const now = meta.now ?? new Date();
    const existing = await this.repo.findSessionByTokenHash(hashToken(rawSessionToken));
    if (!existing || existing.revokedAt !== null) return;

    await this.repo.revokeSession(existing.id, now, "Kullanıcı çıkış yaptı");
    await this.repo.createAuditLog({
      actorId: existing.userId,
      action: AuditAction.AUTH_LOGOUT,
      entityType: "Session",
      entityId: existing.id,
      reason: "Kullanıcı oturumu sonlandırdı",
      ipAddress: meta.ipAddress,
    });
  }

  /**
   * 3. Parola sıfırlama talebi (Enumeration korumalı, süreli ve tek kullanımlık kod veya token).
   * - `channel` ("EMAIL" | "PHONE") belirtildiğinde 6 haneli tek kullanımlık doğrulama kodu üretir.
   * - `channel` belirtilmeden yalnızca `email` gönderildiğinde geriye dönük uyumluluk için uzun sıfırlama token'ı üretir.
   */
  async requestPasswordReset(
    input: {
      channel?: "EMAIL" | "PHONE" | undefined;
      email?: string | undefined;
      phone?: string | undefined;
    },
    meta: RequestContextMeta
  ): Promise<{
    accepted: true;
    channel: "EMAIL" | "PHONE";
    expiresAt: Date;
    devOtpCode?: string;
  }> {
    const now = meta.now ?? new Date();
    const channel: "EMAIL" | "PHONE" = input.channel ?? "EMAIL";
    const useOtpCode = input.channel !== undefined;
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);

    this.rateLimiter.assertAllowed(
      `pwreset:ip:${meta.ipAddress}`,
      AUTH_RATE_LIMITS.passwordResetByIp,
      now.getTime()
    );

    const identifier =
      channel === "PHONE" ? (input.phone ?? "").trim() : (input.email ?? "").trim().toLowerCase();

    this.rateLimiter.assertAllowed(
      `pwreset:${channel.toLowerCase()}:${identifier}`,
      AUTH_RATE_LIMITS.passwordResetByEmail,
      now.getTime()
    );

    const user =
      channel === "PHONE"
        ? await this.repo.findUserByPhone(identifier)
        : await this.repo.findUserByEmail(identifier);

    if (!user || !user.isActive) {
      // Kullanıcı varlığını dışarıya sızdırmamak için aynı başarılı sonucu döneriz.
      return { accepted: true, channel, expiresAt };
    }

    await this.repo.invalidateUnusedTokens(user.id, TokenType.PASSWORD_RESET, now);

    const secretPayload = useOtpCode ? generateOtpCode() : generateOpaqueToken(32);
    const tokenHash = useOtpCode
      ? hashScopedOtp(user.id, TokenType.PASSWORD_RESET, secretPayload)
      : hashToken(secretPayload);
    const target = channel === "PHONE" ? user.phone : user.email;

    await this.repo.createVerificationToken({
      userId: user.id,
      type: TokenType.PASSWORD_RESET,
      tokenHash,
      target,
      expiresAt,
    });

    await this.notifier.dispatch({
      to: target,
      channel,
      kind: "PASSWORD_RESET",
      secretPayload,
      expiresAt,
      userId: user.id,
    });

    await this.repo.createAuditLog({
      actorId: user.id,
      action: AuditAction.AUTH_PASSWORD_RESET_REQUEST,
      entityType: "User",
      entityId: user.id,
      reason: `Parola sıfırlama ${useOtpCode ? "kodu" : "bağlantısı"} talep edildi (${channel})`,
      ipAddress: meta.ipAddress,
    });

    const isMockChannel =
      useOtpCode &&
      process.env.NODE_ENV !== "production" &&
      ((channel === "EMAIL" &&
        (process.env["EMAIL_PROVIDER"]?.trim().toLowerCase() ?? "mock") === "mock") ||
        (channel === "PHONE" &&
          (process.env["SMS_PROVIDER"]?.trim().toLowerCase() ?? "mock") === "mock"));

    return {
      accepted: true,
      channel,
      expiresAt,
      ...(isMockChannel ? { devOtpCode: secretPayload } : {}),
    };
  }

  /**
   * Tek kullanımlık ve süreli token veya 6 haneli doğrulama kodu ile parolayı sıfırlar ve tüm aktif oturumları düşürür.
   */
  async resetPassword(
    input:
      | { token: string; newPassword: string }
      | {
          channel?: "EMAIL" | "PHONE" | undefined;
          email?: string | undefined;
          phone?: string | undefined;
          code: string;
          newPassword: string;
        },
    meta: RequestContextMeta
  ): Promise<{ reset: true }> {
    const now = meta.now ?? new Date();
    let tokenRecord: Awaited<ReturnType<typeof this.repo.findVerificationTokenByHash>> = null;

    if ("token" in input) {
      tokenRecord = await this.repo.findVerificationTokenByHash(hashToken(input.token));
    } else {
      const channel = input.channel ?? "EMAIL";
      const identifier =
        channel === "PHONE" ? (input.phone ?? "").trim() : (input.email ?? "").trim().toLowerCase();
      const user =
        channel === "PHONE"
          ? await this.repo.findUserByPhone(identifier)
          : await this.repo.findUserByEmail(identifier);

      if (user && user.isActive) {
        tokenRecord = await this.repo.findVerificationTokenByHash(
          hashScopedOtp(user.id, TokenType.PASSWORD_RESET, input.code.trim())
        );
        if (tokenRecord && tokenRecord.userId !== user.id) {
          tokenRecord = null;
        }
      }
    }

    if (!tokenRecord || tokenRecord.type !== TokenType.PASSWORD_RESET) {
      throw new AuthError(
        "INVALID_OR_EXPIRED_TOKEN",
        "Parola sıfırlama kodu veya bağlantısı geçersiz ya da süresi dolmuş.",
        400
      );
    }

    // Atomik tek kullanımlık ve süre doğrulaması
    const consumed = await this.repo.consumeVerificationTokenAtomically(tokenRecord.id, now);
    if (!consumed) {
      throw new AuthError(
        "INVALID_OR_EXPIRED_TOKEN",
        "Parola sıfırlama kodu veya bağlantısı daha önce kullanılmış ya da süresi dolmuş.",
        400
      );
    }

    const newPasswordHash = await hashPassword(input.newPassword);
    await this.repo.updateUser(tokenRecord.userId, {
      passwordHash: newPasswordHash,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });

    // Güvenlik gereği tüm aktif cihaz oturumlarını iptal et
    await this.repo.revokeAllUserSessions(
      tokenRecord.userId,
      now,
      "Parola sıfırlandığı için oturum sonlandırıldı"
    );

    await this.repo.createAuditLog({
      actorId: tokenRecord.userId,
      action: AuditAction.AUTH_PASSWORD_RESET_COMPLETE,
      entityType: "User",
      entityId: tokenRecord.userId,
      reason: "Parola sıfırlandı ve tüm aktif oturumlar iptal edildi",
      ipAddress: meta.ipAddress,
    });

    return { reset: true };
  }

  /**
   * 4. MFA (TOTP) Kurulumu ve Etkinleştirme (Özellikle yönetici hesapları için).
   */
  async setupMfa(
    actor: AuthenticatedActor | null | undefined,
    meta: RequestContextMeta
  ): Promise<{ secret: string; otpauthUri: string }> {
    const authed = requireAuthenticated(actor);
    const secret = generateTotpSecret();
    const encrypted = encryptSecret(secret);

    await this.repo.updateUser(authed.userId, {
      mfaSecret: encrypted,
      mfaEnabled: false,
    });

    await this.repo.createAuditLog({
      actorId: authed.userId,
      action: AuditAction.AUTH_MFA_SETUP,
      entityType: "User",
      entityId: authed.userId,
      reason: "MFA kurulum anahtarı oluşturuldu",
      ipAddress: meta.ipAddress,
    });

    return {
      secret,
      otpauthUri: buildTotpUri({ secret, accountName: authed.email }),
    };
  }

  async enableMfa(
    actor: AuthenticatedActor | null | undefined,
    input: { code: string },
    meta: RequestContextMeta
  ): Promise<{ mfaEnabled: true }> {
    const authed = requireAuthenticated(actor);
    const now = meta.now ?? new Date();
    const user = await this.repo.findUserById(authed.userId);

    if (!user || !user.mfaSecret) {
      throw new AuthError(
        "VALIDATION_ERROR",
        "Önce MFA kurulumu başlatılmalıdır (/api/auth/mfa/setup).",
        400
      );
    }

    const rawSecret = decryptSecret(user.mfaSecret);
    if (!verifyTotpCode(rawSecret, input.code, now.getTime())) {
      throw new AuthError("INVALID_CREDENTIALS", "Girilen MFA doğrulama kodu geçersiz.", 400);
    }

    await this.repo.updateUser(user.id, { mfaEnabled: true });
    await this.repo.updateSession(authed.sessionId, {
      mfaVerified: true,
      lastAuthenticatedAt: now,
    });

    await this.repo.createAuditLog({
      actorId: user.id,
      action: AuditAction.AUTH_MFA_ENABLED,
      entityType: "User",
      entityId: user.id,
      reason: "Hesapta MFA (iki aşamalı doğrulama) etkinleştirildi",
      ipAddress: meta.ipAddress,
    });

    return { mfaEnabled: true };
  }

  /**
   * Kritik admin işlemleri öncesinde yeniden doğrulama (Step-up Re-authentication).
   */
  async reauthenticate(
    actor: AuthenticatedActor | null | undefined,
    input: { password?: string | undefined; mfaCode?: string | undefined },
    meta: RequestContextMeta
  ): Promise<{ reauthenticatedAt: Date }> {
    const authed = requireAuthenticated(actor);
    const now = meta.now ?? new Date();
    const user = await this.repo.findUserById(authed.userId);
    if (!user) {
      throw new AuthError("UNAUTHORIZED", "Kullanıcı bulunamadı.", 401);
    }

    let verified = false;
    if (input.mfaCode && user.mfaEnabled && user.mfaSecret) {
      const secret = decryptSecret(user.mfaSecret);
      verified = verifyTotpCode(secret, input.mfaCode, now.getTime());
    } else if (input.password) {
      verified = await verifyPassword(input.password, user.passwordHash);
    }

    if (!verified) {
      throw new AuthError("INVALID_CREDENTIALS", "Yeniden doğrulama bilgisi hatalı.", 401);
    }

    await this.repo.updateSession(authed.sessionId, {
      lastAuthenticatedAt: now,
      ...(user.mfaEnabled ? { mfaVerified: true } : {}),
    });

    return { reauthenticatedAt: now };
  }

  /**
   * 5. Admin tarafından işletme yöneticisi veya personel daveti oluşturma ve kabul etme.
   * - PLATFORM_ADMIN: Bir işletmeye OWNER davet edebilir.
   * - İşletme Yöneticisi (OWNER): Yalnızca KENDİ işletmesine STAFF veya OWNER davet edebilir.
   * - STAFF ve Müşteri: Davet oluşturamaz (403).
   */
  async createInvitation(
    actor: AuthenticatedActor | null | undefined,
    input: {
      tenantId: string;
      email: string;
      phone?: string | undefined;
      role: TenantRole;
    },
    meta: RequestContextMeta
  ): Promise<{ invitationId: string; tenantId: string; role: TenantRole; expiresAt: Date }> {
    const authed = requireAuthenticated(actor);
    const now = meta.now ?? new Date();

    if (authed.systemRole === UserSystemRole.PLATFORM_ADMIN) {
      requirePlatformPermission(authed, "platform:invitations:create_owner", {
        requireRecentAuthMinutes: 30,
        now,
      });
    } else {
      // İşletme yöneticisi yalnızca kendi yetkili olduğu tenant için davet oluşturabilir!
      requireTenantPermission(authed, input.tenantId, "tenant:staff:manage", {
        requireRecentAuthMinutes: 30,
        now,
      });
    }

    const tenant = await this.repo.findTenantById(input.tenantId);
    if (!tenant || !tenant.isActive) {
      throw new AuthError("VALIDATION_ERROR", "Belirtilen işletme bulunamadı veya aktif değil.", 400);
    }

    const rawInviteToken = generateOpaqueToken(32);
    const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);

    const invitation = await this.repo.createInvitation({
      tenantId: input.tenantId,
      email: input.email.toLowerCase(),
      phone: input.phone ?? null,
      role: input.role,
      tokenHash: hashToken(rawInviteToken),
      invitedById: authed.userId,
      expiresAt,
    });

    await this.notifier.dispatch({
      to: invitation.email,
      channel: "EMAIL",
      kind: "INVITATION",
      secretPayload: rawInviteToken,
      expiresAt,
      tenantId: tenant.id,
      tenantName: tenant.name,
      role: input.role,
    });

    await this.repo.createAuditLog({
      tenantId: input.tenantId,
      actorId: authed.userId,
      action: AuditAction.AUTH_INVITE_CREATED,
      entityType: "Invitation",
      entityId: invitation.id,
      reason: `${invitation.email} adresine ${input.role} daveti gönderildi`,
      ipAddress: meta.ipAddress,
    });

    return {
      invitationId: invitation.id,
      tenantId: invitation.tenantId,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
    };
  }

  async acceptInvitation(
    input: {
      token: string;
      fullName?: string | undefined;
      phone?: string | undefined;
      password?: string | undefined;
    },
    meta: RequestContextMeta
  ): Promise<{ userId: string; tenantId: string; role: TenantRole }> {
    const now = meta.now ?? new Date();
    const invitation = await this.repo.findInvitationByTokenHash(hashToken(input.token));

    if (!invitation || !invitation.tenant.isActive) {
      throw new AuthError("INVALID_OR_EXPIRED_TOKEN", "Davet bağlantısı geçersiz.", 400);
    }

    let user = await this.repo.findUserByEmail(invitation.email);

    if (!user) {
      const effectivePhone = input.phone ?? invitation.phone;
      if (!input.fullName || !input.password || !effectivePhone) {
        throw new AuthError(
          "VALIDATION_ERROR",
          "Yeni kullanıcı kaydı için Ad Soyad, Telefon ve Parola alanları zorunludur.",
          400
        );
      }

      const existingPhone = await this.repo.findUserByPhone(effectivePhone);
      if (existingPhone) {
        throw new AuthError("CONFLICT", "Bu telefon numarası başka bir hesapta kayıtlı.", 409);
      }

      const consumed = await this.repo.consumeInvitationAtomically(invitation.id, now);
      if (!consumed) {
        throw new AuthError(
          "INVALID_OR_EXPIRED_TOKEN",
          "Davet bağlantısı daha önce kullanılmış veya süresi dolmuş.",
          400
        );
      }

      const passwordHash = await hashPassword(input.password);
      user = await this.repo.createUser({
        email: invitation.email,
        phone: effectivePhone,
        fullName: input.fullName,
        passwordHash,
        systemRole: UserSystemRole.USER,
        isEmailVerified: true, // E-posta davet bağlantısı üzerinden doğrulandı
        kvkkAcceptedAt: now,
      });
    } else {
      const consumed = await this.repo.consumeInvitationAtomically(invitation.id, now);
      if (!consumed) {
        throw new AuthError(
          "INVALID_OR_EXPIRED_TOKEN",
          "Davet bağlantısı daha önce kullanılmış veya süresi dolmuş.",
          400
        );
      }
    }

    await this.repo.upsertMembership({
      tenantId: invitation.tenantId,
      userId: user.id,
      role: invitation.role,
      isActive: true,
    });

    await this.repo.createAuditLog({
      tenantId: invitation.tenantId,
      actorId: user.id,
      action: AuditAction.AUTH_INVITE_ACCEPTED,
      entityType: "Invitation",
      entityId: invitation.id,
      reason: `Davet kabul edildi (${invitation.role})`,
      ipAddress: meta.ipAddress,
    });

    return {
      userId: user.id,
      tenantId: invitation.tenantId,
      role: invitation.role,
    };
  }

  /**
   * 6. Aktif cihaz/oturum listesi, tekil oturum iptali ve güvenlik olayları.
   */
  async listMySessions(
    actor: AuthenticatedActor | null | undefined,
    now = new Date()
  ): Promise<
    Array<{
      id: string;
      deviceName: string | null;
      ipAddress: string | null;
      lastActiveAt: Date;
      createdAt: Date;
      expiresAt: Date;
      isCurrent: boolean;
    }>
  > {
    const authed = requireAuthenticated(actor);
    const sessions = await this.repo.listActiveSessionsByUser(authed.userId, now);
    return sessions.map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      ipAddress: s.ipAddress,
      lastActiveAt: s.lastActiveAt,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      isCurrent: s.id === authed.sessionId,
    }));
  }

  async revokeMySession(
    actor: AuthenticatedActor | null | undefined,
    targetSessionId: string,
    meta: RequestContextMeta
  ): Promise<{ revoked: true }> {
    const authed = requireAuthenticated(actor);
    const now = meta.now ?? new Date();
    const session = await this.repo.findSessionById(targetSessionId);

    if (!session) {
      throw new AuthError("VALIDATION_ERROR", "Belirtilen oturum bulunamadı.", 404);
    }

    // Sahiplik kontrolü: kullanıcı yalnızca kendi oturumunu iptal edebilir!
    assertUserResourceOwnership(authed, { userId: session.userId });

    await this.repo.revokeSession(session.id, now, "Kullanıcı tarafından cihaz oturumu iptal edildi");
    await this.repo.createAuditLog({
      actorId: authed.userId,
      action: AuditAction.AUTH_SESSION_REVOKED,
      entityType: "Session",
      entityId: session.id,
      reason: "Cihaz oturumu iptal edildi",
      ipAddress: meta.ipAddress,
    });

    return { revoked: true };
  }

  async revokeOtherSessions(
    actor: AuthenticatedActor | null | undefined,
    meta: RequestContextMeta
  ): Promise<{ revokedCount: number }> {
    const authed = requireAuthenticated(actor);
    const now = meta.now ?? new Date();
    const count = await this.repo.revokeAllUserSessions(
      authed.userId,
      now,
      "Diğer tüm oturumlar kullanıcı tarafından sonlandırıldı",
      authed.sessionId
    );

    await this.repo.createAuditLog({
      actorId: authed.userId,
      action: AuditAction.AUTH_SESSION_REVOKED,
      entityType: "User",
      entityId: authed.userId,
      reason: `${count} adet diğer aktif oturum sonlandırıldı`,
      ipAddress: meta.ipAddress,
    });

    return { revokedCount: count };
  }

  async listMySecurityEvents(
    actor: AuthenticatedActor | null | undefined
  ): Promise<SecurityAuditRecord[]> {
    const authed = requireAuthenticated(actor);
    return this.repo.listAuditLogsByUser(authed.userId, 50);
  }

  /**
   * 7. Korunan Platform Admin & İşletme (Tenant) Sorguları.
   */
  async listPlatformTenants(
    actor: AuthenticatedActor | null | undefined
  ): Promise<TenantSummary[]> {
    requirePlatformPermission(actor, "platform:tenants:read");
    return this.repo.listTenants();
  }

  async listTenantStaffForAdmin(
    actor: AuthenticatedActor | null | undefined,
    tenantId: string
  ): Promise<TenantStaffMember[]> {
    requireTenantPermission(actor, tenantId, "tenant:staff:read");
    return this.repo.listTenantStaff(tenantId);
  }

  async listTenantCalendarAccessCheck(
    actor: AuthenticatedActor | null | undefined,
    tenantId: string
  ): Promise<{ tenantId: string; role: TenantRole }> {
    const { membership } = requireTenantPermission(actor, tenantId, "tenant:calendar:view");
    return { tenantId: membership.tenantId, role: membership.role };
  }

  async listTenantSecurityEvents(
    actor: AuthenticatedActor | null | undefined,
    tenantId: string
  ): Promise<SecurityAuditRecord[]> {
    requireTenantPermission(actor, tenantId, "tenant:security:read");
    return this.repo.listAuditLogsByTenant(tenantId, 50);
  }
}

