import { randomUUID } from 'node:crypto';

export type ReviewModerationStatus = 'PUBLISHED' | 'FLAGGED' | 'HIDDEN';
export type ReviewReportStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';

export interface ReviewActor {
  userId: string;
  tenantId: string;
  role: 'CUSTOMER' | 'STAFF' | 'TENANT_ADMIN' | 'TENANT_OWNER' | 'PLATFORM_ADMIN';
}

export interface BookingForReview {
  id: string;
  tenantId: string;
  pitchId: string;
  userId: string;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
}

export interface ReviewRecord {
  id: string;
  tenantId: string;
  pitchId: string;
  bookingId: string;
  userId: string;
  authorDisplayName: string;
  rating: number;
  comment: string;
  moderationStatus: ReviewModerationStatus;
  ownerReply: string | null;
  ownerRepliedAt: Date | null;
  ownerRepliedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReviewReportRecord {
  id: string;
  tenantId: string;
  reviewId: string;
  reporterUserId: string;
  reason: string;
  status: ReviewReportStatus;
  resolvedById: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
}

export interface ReviewAuditEntry {
  id: string;
  tenantId: string;
  actorUserId: string;
  action: string;
  entityType: 'Review' | 'ReviewReport';
  entityId: string;
  reason: string;
  createdAt: Date;
}

export class ReviewError extends Error {
  constructor(
    public readonly code:
      | 'FORBIDDEN'
      | 'NOT_FOUND'
      | 'BOOKING_NOT_COMPLETED'
      | 'DUPLICATE_REVIEW'
      | 'DUPLICATE_REPORT'
      | 'VALIDATION_ERROR',
    message: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'ReviewError';
  }
}

export function sanitizeReviewText(input: string, maxLength = 1000): string {
  const withoutTags = input.replace(/<[^>]*>/g, '').replace(/[\u0000-\u001F\u007F]/g, ' ');
  const normalized = withoutTags.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    throw new ReviewError('VALIDATION_ERROR', 'Metin alanı boş bırakılamaz.', 400);
  }
  if (normalized.length > maxLength) {
    throw new ReviewError('VALIDATION_ERROR', `Metin en fazla ${maxLength} karakter olabilir.`, 400);
  }
  return normalized;
}

export function maskAuthorName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Kullanıcı';
  if (parts.length === 1) return `${parts[0]![0]}***`;
  const first = parts[0]!;
  const lastInitial = parts[parts.length - 1]![0];
  return `${first} ${lastInitial}.`;
}

export class InMemoryReviewStore {
  readonly reviews = new Map<string, ReviewRecord>();
  readonly reports = new Map<string, ReviewReportRecord>();
  readonly auditLogs: ReviewAuditEntry[] = [];
}

export class ReviewService {
  constructor(private readonly store: InMemoryReviewStore = new InMemoryReviewStore()) {}

  createReview(params: {
    actor: ReviewActor;
    booking: BookingForReview;
    authorFullName: string;
    rating: number;
    comment: string;
  }): ReviewRecord {
    const { actor, booking, authorFullName, rating, comment } = params;

    if (booking.tenantId !== actor.tenantId || booking.userId !== actor.userId) {
      throw new ReviewError('FORBIDDEN', 'Yalnızca kendi rezervasyonunuz için yorum yazabilirsiniz.', 403);
    }

    if (booking.status !== 'COMPLETED') {
      throw new ReviewError(
        'BOOKING_NOT_COMPLETED',
        'Yalnızca tamamlanmış (COMPLETED) maçlar için yorum yapılabilir.',
        409
      );
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new ReviewError('VALIDATION_ERROR', 'Puan 1 ile 5 arasında tam sayı olmalıdır.', 400);
    }

    for (const existing of this.store.reviews.values()) {
      if (existing.bookingId === booking.id) {
        throw new ReviewError('DUPLICATE_REVIEW', 'Bu rezervasyon için zaten yorum yapılmış.', 409);
      }
    }

    const now = new Date();
    const record: ReviewRecord = {
      id: randomUUID(),
      tenantId: booking.tenantId,
      pitchId: booking.pitchId,
      bookingId: booking.id,
      userId: actor.userId,
      authorDisplayName: maskAuthorName(authorFullName),
      rating,
      comment: sanitizeReviewText(comment, 1000),
      moderationStatus: 'PUBLISHED',
      ownerReply: null,
      ownerRepliedAt: null,
      ownerRepliedById: null,
      createdAt: now,
      updatedAt: now,
    };

    this.store.reviews.set(record.id, record);
    return record;
  }

  replyToReview(params: {
    actor: ReviewActor;
    reviewId: string;
    reply: string;
  }): ReviewRecord {
    const { actor, reviewId, reply } = params;
    this.assertTenantManager(actor);

    const review = this.store.reviews.get(reviewId);
    if (!review || review.tenantId !== actor.tenantId) {
      throw new ReviewError('NOT_FOUND', 'Yorum bulunamadı.', 404);
    }

    review.ownerReply = sanitizeReviewText(reply, 1000);
    review.ownerRepliedAt = new Date();
    review.ownerRepliedById = actor.userId;
    review.updatedAt = new Date();

    this.appendAudit({
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      action: 'REVIEW_OWNER_REPLIED',
      entityType: 'Review',
      entityId: review.id,
      reason: 'İşletme yanıtı eklendi',
    });

    return review;
  }

  reportReview(params: {
    actor: ReviewActor;
    reviewId: string;
    reason: string;
  }): ReviewReportRecord {
    const { actor, reviewId, reason } = params;
    const review = this.store.reviews.get(reviewId);
    if (!review || review.tenantId !== actor.tenantId) {
      throw new ReviewError('NOT_FOUND', 'Yorum bulunamadı.', 404);
    }

    for (const existing of this.store.reports.values()) {
      if (existing.reviewId === reviewId && existing.reporterUserId === actor.userId) {
        throw new ReviewError('DUPLICATE_REPORT', 'Bu yorumu zaten şikayet ettiniz.', 409);
      }
    }

    const report: ReviewReportRecord = {
      id: randomUUID(),
      tenantId: review.tenantId,
      reviewId,
      reporterUserId: actor.userId,
      reason: sanitizeReviewText(reason, 500),
      status: 'OPEN',
      resolvedById: null,
      resolvedAt: null,
      createdAt: new Date(),
    };

    this.store.reports.set(report.id, report);
    return report;
  }

  moderateReview(params: {
    actor: ReviewActor;
    reviewId: string;
    status: ReviewModerationStatus;
    reason: string;
  }): ReviewRecord {
    const { actor, reviewId, status, reason } = params;
    this.assertTenantManager(actor);

    const review = this.store.reviews.get(reviewId);
    if (!review || review.tenantId !== actor.tenantId) {
      throw new ReviewError('NOT_FOUND', 'Yorum bulunamadı.', 404);
    }

    const cleanReason = sanitizeReviewText(reason, 500);
    review.moderationStatus = status;
    review.updatedAt = new Date();

    const now = new Date();
    for (const report of this.store.reports.values()) {
      if (report.reviewId === reviewId && report.status === 'OPEN') {
        report.status = status === 'PUBLISHED' ? 'DISMISSED' : 'RESOLVED';
        report.resolvedById = actor.userId;
        report.resolvedAt = now;
      }
    }

    this.appendAudit({
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      action: `REVIEW_MODERATED_${status}`,
      entityType: 'Review',
      entityId: review.id,
      reason: cleanReason,
    });

    return review;
  }

  listPitchReviews(params: { tenantId: string; pitchId: string; includeHidden?: boolean }): ReviewRecord[] {
    const { tenantId, pitchId, includeHidden = false } = params;
    return Array.from(this.store.reviews.values()).filter(
      (r) =>
        r.tenantId === tenantId &&
        r.pitchId === pitchId &&
        (includeHidden || r.moderationStatus === 'PUBLISHED')
    );
  }

  getAuditLogs(tenantId: string): ReviewAuditEntry[] {
    return this.store.auditLogs.filter((entry) => entry.tenantId === tenantId);
  }

  private assertTenantManager(actor: ReviewActor): void {
    if (!['STAFF', 'TENANT_ADMIN', 'TENANT_OWNER', 'PLATFORM_ADMIN'].includes(actor.role)) {
      throw new ReviewError('FORBIDDEN', 'Bu işlem için işletme yöneticisi yetkisi gereklidir.', 403);
    }
  }

  private appendAudit(entry: Omit<ReviewAuditEntry, 'id' | 'createdAt'>): void {
    this.store.auditLogs.push({
      id: randomUUID(),
      createdAt: new Date(),
      ...entry,
    });
  }
}
