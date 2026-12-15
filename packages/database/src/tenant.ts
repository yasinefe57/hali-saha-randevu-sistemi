/**
 * Multi-tenant izolasyon ve güvenlik yardımcıları.
 * Antigravity Proje Kuralları: Tenant izolasyonu sunucu tarafında zorunlu tutulmalıdır.
 */

export class TenantAccessDeniedError extends Error {
  constructor(
    message = "İşletme yetkilendirme hatası: Bu kaynağa erişim yetkiniz bulunmamaktadır."
  ) {
    super(message);
    this.name = "TenantAccessDeniedError";
  }
}

/**
 * Bir varlığın talep eden tenant'a ait olup olmadığını sunucu tarafında doğrular.
 */
export function assertTenantOwnership(
  entity: { tenantId?: string | null | undefined } | null | undefined,
  expectedTenantId: string
): void {
  if (!entity || !entity.tenantId || entity.tenantId !== expectedTenantId) {
    throw new TenantAccessDeniedError(
      `Erişim engellendi: Varlık tenant ID (${entity?.tenantId ?? "tanımsız"}) ile istek tenant ID (${expectedTenantId}) eşleşmiyor.`
    );
  }
}

/**
 * Veritabanı sorguları için zorunlu tenant filtresi üretir.
 */
export function createTenantFilter(tenantId: string) {
  if (!tenantId || typeof tenantId !== "string" || tenantId.trim() === "") {
    throw new TenantAccessDeniedError("Geçerli bir tenantId belirtilmelidir.");
  }
  return { tenantId };
}

/**
 * Yazma (create/update) işlemlerinde payload'a tenantId'yi güvenle enjekte eder,
 * istemcinin farklı bir tenantId göndermesini engeller.
 */
export function sanitizeTenantPayload<T extends Record<string, unknown>>(
  payload: T,
  tenantId: string
): T & { tenantId: string } {
  if (!tenantId || typeof tenantId !== "string" || tenantId.trim() === "") {
    throw new TenantAccessDeniedError("Geçersiz tenant ID.");
  }

  return {
    ...payload,
    tenantId,
  };
}
