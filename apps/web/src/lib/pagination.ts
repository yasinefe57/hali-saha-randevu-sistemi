export interface PaginationParams {
  page?: number | string | null;
  limit?: number | string | null;
}

export interface NormalizedPagination {
  page: number;
  limit: number;
  skip: number;
  take: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

/**
 * API listeleme endpoint'leri için güvenli pagination parametreleri üretir.
 * Aşırı büyük limit taleplerini MAX_PAGE_LIMIT ile sınırlar.
 */
export function normalizePagination(
  params: PaginationParams = {},
  maxLimit: number = MAX_PAGE_LIMIT
): NormalizedPagination {
  const rawPage = Number(params.page);
  const rawLimit = Number(params.limit);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(Math.floor(rawLimit), maxLimit)
      : DEFAULT_PAGE_LIMIT;

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    take: limit,
  };
}

export function buildPaginatedResponse<T>(
  items: T[],
  total: number,
  pagination: NormalizedPagination
): PaginatedResponse<T> {
  const totalPages = Math.max(1, Math.ceil(total / pagination.limit));
  return {
    items,
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages,
      hasNext: pagination.page < totalPages,
      hasPrev: pagination.page > 1,
    },
  };
}
