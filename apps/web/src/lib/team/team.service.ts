import crypto from 'node:crypto';
import { prisma, Prisma } from '@halisaha/database';

export class TeamError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
    public readonly code: string = 'TEAM_ERROR'
  ) {
    super(message);
    this.name = 'TeamError';
  }
}

export function hashInvitationToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

async function assertActiveCaptain(
  tx: Prisma.TransactionClient | typeof prisma,
  tenantId: string,
  teamId: string,
  userId: string
) {
  const member = await tx.teamMember.findFirst({
    where: {
      tenantId,
      teamId,
      userId,
      status: 'ACTIVE',
      role: 'CAPTAIN',
      team: { isActive: true },
    },
  });

  if (!member) {
    throw new TeamError('Bu işlem için aktif takım kaptanı yetkisi gereklidir.', 403, 'FORBIDDEN_NOT_CAPTAIN');
  }

  return member;
}

async function assertActiveMember(
  tx: Prisma.TransactionClient | typeof prisma,
  tenantId: string,
  teamId: string,
  userId: string
) {
  const member = await tx.teamMember.findFirst({
    where: {
      tenantId,
      teamId,
      userId,
      status: 'ACTIVE',
      team: { isActive: true },
    },
  });

  if (!member) {
    throw new TeamError('Bu takıma erişim yetkiniz bulunmamaktadır.', 403, 'FORBIDDEN_NOT_MEMBER');
  }

  return member;
}

export async function createTeam(tenantId: string, captainUserId: string, name: string) {
  const trimmedName = name.trim();
  if (trimmedName.length < 2 || trimmedName.length > 80) {
    throw new TeamError('Takım adı 2 ile 80 karakter arasında olmalıdır.', 400, 'INVALID_TEAM_NAME');
  }

  return prisma.$transaction(async (tx) => {
    const team = await tx.team.create({
      data: {
        tenantId,
        name: trimmedName,
        captainUserId,
        isActive: true,
      },
    });

    await tx.teamMember.create({
      data: {
        tenantId,
        teamId: team.id,
        userId: captainUserId,
        role: 'CAPTAIN',
        status: 'ACTIVE',
      },
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId: captainUserId,
        action: 'TEAM_CREATED',
        entityType: 'Team',
        entityId: team.id,
        newValues: JSON.stringify({ name: trimmedName, captainUserId }),
      },
    });

    return team;
  });
}

export async function updateTeam(
  tenantId: string,
  teamId: string,
  actorUserId: string,
  input: { name?: string; isActive?: boolean }
) {
  return prisma.$transaction(async (tx) => {
    await assertActiveCaptain(tx, tenantId, teamId, actorUserId);

    const existing = await tx.team.findFirst({
      where: { id: teamId, tenantId },
    });
    if (!existing) {
      throw new TeamError('Takım bulunamadı.', 404, 'TEAM_NOT_FOUND');
    }

    const updateData: Prisma.TeamUpdateInput = {};
    if (input.name !== undefined) {
      const trimmed = input.name.trim();
      if (trimmed.length < 2 || trimmed.length > 80) {
        throw new TeamError('Takım adı 2 ile 80 karakter arasında olmalıdır.', 400, 'INVALID_TEAM_NAME');
      }
      updateData.name = trimmed;
    }
    if (input.isActive !== undefined) {
      updateData.isActive = input.isActive;
    }

    const updated = await tx.team.update({
      where: { id: teamId },
      data: updateData,
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId: actorUserId,
        action: 'TEAM_UPDATED',
        entityType: 'Team',
        entityId: teamId,
        oldValues: JSON.stringify({ name: existing.name, isActive: existing.isActive }),
        newValues: JSON.stringify({ name: updated.name, isActive: updated.isActive }),
      },
    });

    return updated;
  });
}

export async function transferCaptaincy(
  tenantId: string,
  teamId: string,
  actorUserId: string,
  newCaptainUserId: string
) {
  if (actorUserId === newCaptainUserId) {
    throw new TeamError('Zaten takım kaptanısınız.', 400, 'SAME_CAPTAIN');
  }

  return prisma.$transaction(async (tx) => {
    const currentCaptain = await assertActiveCaptain(tx, tenantId, teamId, actorUserId);

    const targetMember = await tx.teamMember.findFirst({
      where: {
        tenantId,
        teamId,
        userId: newCaptainUserId,
        status: 'ACTIVE',
      },
    });

    if (!targetMember) {
      throw new TeamError('Yeni kaptan takımın aktif bir üyesi olmalıdır.', 400, 'TARGET_NOT_ACTIVE_MEMBER');
    }

    await tx.teamMember.update({
      where: { id: currentCaptain.id },
      data: { role: 'PLAYER' },
    });

    await tx.teamMember.update({
      where: { id: targetMember.id },
      data: { role: 'CAPTAIN' },
    });

    const updatedTeam = await tx.team.update({
      where: { id: teamId },
      data: { captainUserId: newCaptainUserId },
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId: actorUserId,
        action: 'TEAM_CAPTAIN_TRANSFERRED',
        entityType: 'Team',
        entityId: teamId,
        oldValues: JSON.stringify({ captainUserId: actorUserId }),
        newValues: JSON.stringify({ captainUserId: newCaptainUserId }),
      },
    });

    return updatedTeam;
  });
}

export async function createTeamInvitation(
  tenantId: string,
  teamId: string,
  actorUserId: string,
  expiresInHours = 48
) {
  return prisma.$transaction(async (tx) => {
    await assertActiveCaptain(tx, tenantId, teamId, actorUserId);

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashInvitationToken(rawToken);
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

    const invitation = await tx.teamInvitation.create({
      data: {
        tenantId,
        teamId,
        invitedByUserId: actorUserId,
        tokenHash,
        expiresAt,
      },
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId: actorUserId,
        action: 'TEAM_INVITATION_CREATED',
        entityType: 'TeamInvitation',
        entityId: invitation.id,
        newValues: JSON.stringify({ teamId, expiresAt }),
      },
    });

    return { invitation, rawToken };
  });
}

export async function revokeTeamInvitation(
  tenantId: string,
  teamId: string,
  invitationId: string,
  actorUserId: string
) {
  return prisma.$transaction(async (tx) => {
    await assertActiveCaptain(tx, tenantId, teamId, actorUserId);

    const invitation = await tx.teamInvitation.findFirst({
      where: { id: invitationId, tenantId, teamId },
    });
    if (!invitation) {
      throw new TeamError('Davet bulunamadı.', 404, 'INVITATION_NOT_FOUND');
    }
    if (invitation.usedAt || invitation.revokedAt) {
      throw new TeamError('Davet zaten kullanılmış veya iptal edilmiş.', 409, 'INVITATION_ALREADY_CLOSED');
    }

    const updated = await tx.teamInvitation.update({
      where: { id: invitation.id },
      data: { revokedAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId: actorUserId,
        action: 'TEAM_INVITATION_REVOKED',
        entityType: 'TeamInvitation',
        entityId: invitation.id,
      },
    });

    return updated;
  });
}

export async function acceptTeamInvitation(rawToken: string, acceptingUserId: string) {
  const tokenHash = hashInvitationToken(rawToken);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const consumed = await tx.teamInvitation.updateMany({
      where: {
        tokenHash,
        usedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        usedAt: now,
        usedByUserId: acceptingUserId,
      },
    });

    if (consumed.count === 0) {
      throw new TeamError(
        'Davet bağlantısı geçersiz, süresi dolmuş, iptal edilmiş veya daha önce kullanılmış.',
        400,
        'INVITATION_INVALID_OR_EXPIRED'
      );
    }

    const invitation = await tx.teamInvitation.findUnique({
      where: { tokenHash },
    });

    if (!invitation) {
      throw new TeamError('Davet bulunamadı.', 404, 'INVITATION_NOT_FOUND');
    }

    const member = await tx.teamMember.upsert({
      where: {
        tenantId_teamId_userId: {
          tenantId: invitation.tenantId,
          teamId: invitation.teamId,
          userId: acceptingUserId,
        },
      },
      update: {
        status: 'ACTIVE',
        role: 'PLAYER',
        joinedAt: now,
        removedAt: null,
      },
      create: {
        tenantId: invitation.tenantId,
        teamId: invitation.teamId,
        userId: acceptingUserId,
        role: 'PLAYER',
        status: 'ACTIVE',
        joinedAt: now,
      },
    });

    await tx.auditLog.create({
      data: {
        tenantId: invitation.tenantId,
        userId: acceptingUserId,
        action: 'TEAM_INVITATION_ACCEPTED',
        entityType: 'TeamMember',
        entityId: member.id,
        newValues: JSON.stringify({ teamId: invitation.teamId, invitationId: invitation.id }),
      },
    });

    return member;
  });
}

export async function removeTeamMember(
  tenantId: string,
  teamId: string,
  actorUserId: string,
  targetUserId: string
) {
  if (actorUserId === targetUserId) {
    throw new TeamError('Kaptan kendini takımdan çıkaramaz; önce kaptanlığı devredin.', 400, 'CANNOT_REMOVE_SELF');
  }

  return prisma.$transaction(async (tx) => {
    await assertActiveCaptain(tx, tenantId, teamId, actorUserId);

    const target = await tx.teamMember.findFirst({
      where: { tenantId, teamId, userId: targetUserId, status: 'ACTIVE' },
    });

    if (!target) {
      throw new TeamError('Aktif takım üyesi bulunamadı.', 404, 'MEMBER_NOT_FOUND');
    }

    const updated = await tx.teamMember.update({
      where: { id: target.id },
      data: { status: 'REMOVED', removedAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId: actorUserId,
        action: 'TEAM_MEMBER_REMOVED',
        entityType: 'TeamMember',
        entityId: target.id,
        oldValues: JSON.stringify({ status: 'ACTIVE', targetUserId }),
        newValues: JSON.stringify({ status: 'REMOVED', targetUserId }),
      },
    });

    return updated;
  });
}

export async function leaveTeam(tenantId: string, teamId: string, userId: string) {
  return prisma.$transaction(async (tx) => {
    const member = await assertActiveMember(tx, tenantId, teamId, userId);

    if (member.role === 'CAPTAIN') {
      throw new TeamError(
        'Takım kaptanı kaptanlığı devretmeden takımdan ayrılamaz.',
        400,
        'CAPTAIN_MUST_TRANSFER_BEFORE_LEAVING'
      );
    }

    const updated = await tx.teamMember.update({
      where: { id: member.id },
      data: { status: 'REMOVED', removedAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'TEAM_MEMBER_LEFT',
        entityType: 'TeamMember',
        entityId: member.id,
      },
    });

    return updated;
  });
}

export async function getTeamDetails(tenantId: string, teamId: string, actorUserId: string) {
  await assertActiveMember(prisma, tenantId, teamId, actorUserId);

  const team = await prisma.team.findFirst({
    where: { id: teamId, tenantId, isActive: true },
    include: {
      members: {
        where: { status: 'ACTIVE' },
        include: {
          user: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: { joinedAt: 'asc' },
      },
      bookings: {
        where: { tenantId },
        orderBy: { startTime: 'desc' },
        take: 20,
      },
    },
  });

  if (!team) {
    throw new TeamError('Takım bulunamadı.', 404, 'TEAM_NOT_FOUND');
  }

  return team;
}

export async function queueTeamMatchNotification(
  tenantId: string,
  teamId: string,
  bookingId: string,
  actorUserId: string,
  subject: string,
  body: string
) {
  return prisma.$transaction(async (tx) => {
    await assertActiveCaptain(tx, tenantId, teamId, actorUserId);

    const members = await tx.teamMember.findMany({
      where: { tenantId, teamId, status: 'ACTIVE' },
      include: { user: { select: { id: true, email: true } } },
    });

    const outboxRecords = [];
    for (const member of members) {
      const record = await tx.notificationOutbox.create({
        data: {
          tenantId,
          userId: member.userId,
          bookingId,
          channel: 'EMAIL',
          type: 'MATCH_REMINDER_24H',
          recipient: member.user.email,
          subject,
          body,
          status: 'PENDING',
        },
      });
      outboxRecords.push(record);
    }

    return outboxRecords;
  });
}

export async function createTeamBooking(
  tenantId: string,
  teamId: string,
  actorUserId: string,
  input: {
    pitchId: string;
    businessDate: string;
    startTime: Date;
    endTime: Date;
    totalPriceInCents: number;
    depositPriceInCents: number;
    notes?: string;
    depositExpiresAt?: Date;
  }
) {
  return prisma.$transaction(async (tx) => {
    await assertActiveCaptain(tx, tenantId, teamId, actorUserId);

    const booking = await tx.booking.create({
      data: {
        tenantId,
        pitchId: input.pitchId,
        userId: actorUserId,
        teamId,
        businessDate: input.businessDate,
        startTime: input.startTime,
        endTime: input.endTime,
        status: 'PENDING_DEPOSIT',
        totalPriceInCents: input.totalPriceInCents,
        depositPriceInCents: input.depositPriceInCents,
        notes: input.notes,
        depositExpiresAt: input.depositExpiresAt ?? new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    await tx.bookingEvent.create({
      data: {
        tenantId,
        bookingId: booking.id,
        eventType: 'TEAM_BOOKING_CREATED',
        toStatus: 'PENDING_DEPOSIT',
        actorId: actorUserId,
        metadata: JSON.stringify({ teamId }),
      },
    });

    return booking;
  });
}

export async function cancelTeamBooking(
  tenantId: string,
  teamId: string,
  bookingId: string,
  actorUserId: string,
  reason?: string
) {
  return prisma.$transaction(async (tx) => {
    await assertActiveCaptain(tx, tenantId, teamId, actorUserId);

    const booking = await tx.booking.findFirst({
      where: { id: bookingId, tenantId, teamId },
    });
    if (!booking) {
      throw new TeamError('Takıma ait rezervasyon bulunamadı.', 404, 'BOOKING_NOT_FOUND');
    }

    const updated = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: 'CANCELLED',
        cancellationReason: reason ?? 'Kaptan tarafından iptal edildi',
        cancelledAt: new Date(),
      },
    });

    await tx.bookingEvent.create({
      data: {
        tenantId,
        bookingId: booking.id,
        eventType: 'TEAM_BOOKING_CANCELLED',
        fromStatus: booking.status,
        toStatus: 'CANCELLED',
        actorId: actorUserId,
        metadata: JSON.stringify({ teamId, reason }),
      },
    });

    return updated;
  });
}

export async function createDepositSplits(
  tenantId: string,
  bookingId: string,
  actorUserId: string,
  splits: Array<{ userId: string; shareAmountInCents: number }>
) {
  if (splits.length === 0) {
    throw new TeamError('En az bir oyuncu payı belirtilmelidir.', 400, 'EMPTY_SPLITS');
  }

  return prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findFirst({
      where: { id: bookingId, tenantId },
    });
    if (!booking || !booking.teamId) {
      throw new TeamError('Takım rezervasyonu bulunamadı.', 404, 'TEAM_BOOKING_NOT_FOUND');
    }

    await assertActiveCaptain(tx, tenantId, booking.teamId, actorUserId);

    let sum = 0;
    for (const s of splits) {
      if (!Number.isInteger(s.shareAmountInCents) || s.shareAmountInCents <= 0) {
        throw new TeamError('Pay tutarı pozitif kuruş tamsayısı olmalıdır.', 400, 'INVALID_SPLIT_AMOUNT');
      }
      sum += s.shareAmountInCents;
    }

    if (sum !== booking.depositPriceInCents) {
      throw new TeamError(
        'Pay toplamı rezervasyon kapora tutarına eşit olmalıdır.',
        400,
        'SPLIT_SUM_MISMATCH'
      );
    }

    const created = [];
    for (const s of splits) {
      const split = await tx.depositSplit.create({
        data: {
          tenantId,
          bookingId,
          userId: s.userId,
          shareAmountInCents: s.shareAmountInCents,
          status: 'PENDING',
        },
      });
      created.push(split);
    }

    await tx.auditLog.create({
      data: {
        tenantId,
        userId: actorUserId,
        action: 'DEPOSIT_SPLITS_CREATED',
        entityType: 'Booking',
        entityId: bookingId,
        newValues: JSON.stringify({ count: created.length, totalInCents: sum }),
      },
    });

    return created;
  });
}

export async function markDepositSplitPaid(
  tenantId: string,
  bookingId: string,
  userId: string,
  paymentAttemptId: string
) {
  return prisma.$transaction(async (tx) => {
    const split = await tx.depositSplit.findFirst({
      where: { tenantId, bookingId, userId },
    });
    if (!split) {
      throw new TeamError('Kapora payı bulunamadı.', 404, 'SPLIT_NOT_FOUND');
    }
    if (split.status === 'PAID') {
      return { split, bookingConfirmed: false };
    }
    if (split.status !== 'PENDING') {
      throw new TeamError('Bu pay artık ödenemez.', 409, 'SPLIT_NOT_PENDING');
    }

    const updatedSplit = await tx.depositSplit.update({
      where: { id: split.id },
      data: {
        status: 'PAID',
        paidAt: new Date(),
        paymentAttemptId,
      },
    });

    const allSplits = await tx.depositSplit.findMany({
      where: { tenantId, bookingId },
    });

    const allPaid = allSplits.length > 0 && allSplits.every((s) => s.status === 'PAID');
    let bookingConfirmed = false;

    if (allPaid) {
      const booking = await tx.booking.findUnique({ where: { id: bookingId } });
      if (booking && booking.status !== 'CONFIRMED') {
        await tx.booking.update({
          where: { id: bookingId },
          data: { status: 'CONFIRMED' },
        });
        await tx.bookingEvent.create({
          data: {
            tenantId,
            bookingId,
            eventType: 'DEPOSIT_SPLITS_COMPLETED',
            fromStatus: booking.status,
            toStatus: 'CONFIRMED',
            actorId: userId,
          },
        });
        bookingConfirmed = true;
      }
    }

    return { split: updatedSplit, bookingConfirmed };
  });
}

export async function expireUncompletedDepositSplits(tenantId: string, bookingId: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findFirst({
      where: { id: bookingId, tenantId },
    });
    if (!booking) {
      throw new TeamError('Rezervasyon bulunamadı.', 404, 'BOOKING_NOT_FOUND');
    }
    if (booking.status === 'CONFIRMED') {
      return { expiredCount: 0, refundedCount: 0, bookingReleased: false };
    }

    const expiredResult = await tx.depositSplit.updateMany({
      where: { tenantId, bookingId, status: 'PENDING' },
      data: { status: 'EXPIRED' },
    });

    const refundedResult = await tx.depositSplit.updateMany({
      where: { tenantId, bookingId, status: 'PAID' },
      data: { status: 'REFUNDED' },
    });

    await tx.booking.update({
      where: { id: bookingId },
      data: { status: 'EXPIRED' },
    });

    await tx.bookingEvent.create({
      data: {
        tenantId,
        bookingId,
        eventType: 'DEPOSIT_SPLITS_EXPIRED',
        fromStatus: booking.status,
        toStatus: 'EXPIRED',
        metadata: JSON.stringify({
          expiredCount: expiredResult.count,
          refundedCount: refundedResult.count,
        }),
      },
    });

    return {
      expiredCount: expiredResult.count,
      refundedCount: refundedResult.count,
      bookingReleased: true,
    };
  });
}
