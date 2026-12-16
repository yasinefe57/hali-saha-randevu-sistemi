import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createTeam,
  updateTeam,
  transferCaptaincy,
  createTeamInvitation,
  revokeTeamInvitation,
  acceptTeamInvitation,
  removeTeamMember,
  leaveTeam,
  getTeamDetails,
  createTeamBooking,
  cancelTeamBooking,
  createDepositSplits,
  markDepositSplitPaid,
  expireUncompletedDepositSplits,
  hashInvitationToken,
  TeamError,
} from './team.service';

// In-memory mock store for Prisma
const store = {
  teams: [] as any[],
  teamMembers: [] as any[],
  teamInvitations: [] as any[],
  bookings: [] as any[],
  bookingEvents: [] as any[],
  depositSplits: [] as any[],
  auditLogs: [] as any[],
  notificationOutbox: [] as any[],
};

let idCounter = 1;
const nextId = (prefix: string) => `${prefix}-${idCounter++}`;

vi.mock('@halisaha/database', () => {
  const createTx = () => ({
    team: {
      create: vi.fn(async ({ data }) => {
        const rec = { id: nextId('team'), ...data, createdAt: new Date(), updatedAt: new Date() };
        store.teams.push(rec);
        return rec;
      }),
      findFirst: vi.fn(async ({ where, include }) => {
        const found = store.teams.find(
          (t) =>
            (where.id === undefined || t.id === where.id) &&
            (where.tenantId === undefined || t.tenantId === where.tenantId) &&
            (where.isActive === undefined || t.isActive === where.isActive)
        );
        if (!found) return null;
        if (include) {
          return {
            ...found,
            members: store.teamMembers.filter((m) => m.teamId === found.id && m.status === 'ACTIVE'),
            bookings: store.bookings.filter((b) => b.teamId === found.id && b.tenantId === found.tenantId),
          };
        }
        return found;
      }),
      update: vi.fn(async ({ where, data }) => {
        const idx = store.teams.findIndex((t) => t.id === where.id);
        store.teams[idx] = { ...store.teams[idx], ...data, updatedAt: new Date() };
        return store.teams[idx];
      }),
    },
    teamMember: {
      create: vi.fn(async ({ data }) => {
        const rec = { id: nextId('tm'), ...data, joinedAt: data.joinedAt ?? new Date(), createdAt: new Date(), updatedAt: new Date() };
        store.teamMembers.push(rec);
        return rec;
      }),
      findFirst: vi.fn(async ({ where }) => {
        return (
          store.teamMembers.find((m) => {
            if (where.tenantId && m.tenantId !== where.tenantId) return false;
            if (where.teamId && m.teamId !== where.teamId) return false;
            if (where.userId && m.userId !== where.userId) return false;
            if (where.status && m.status !== where.status) return false;
            if (where.role && m.role !== where.role) return false;
            if (where.team?.isActive !== undefined) {
              const team = store.teams.find((t) => t.id === m.teamId);
              if (!team || team.isActive !== where.team.isActive) return false;
            }
            return true;
          }) ?? null
        );
      }),
      findMany: vi.fn(async ({ where }) => {
        return store.teamMembers.filter(
          (m) =>
            (where.tenantId === undefined || m.tenantId === where.tenantId) &&
            (where.teamId === undefined || m.teamId === where.teamId) &&
            (where.status === undefined || m.status === where.status)
        );
      }),
      update: vi.fn(async ({ where, data }) => {
        const idx = store.teamMembers.findIndex((m) => m.id === where.id);
        store.teamMembers[idx] = { ...store.teamMembers[idx], ...data, updatedAt: new Date() };
        return store.teamMembers[idx];
      }),
      upsert: vi.fn(async ({ where, update, create }) => {
        const key = where.tenantId_teamId_userId;
        const idx = store.teamMembers.findIndex(
          (m) => m.tenantId === key.tenantId && m.teamId === key.teamId && m.userId === key.userId
        );
        if (idx >= 0) {
          store.teamMembers[idx] = { ...store.teamMembers[idx], ...update, updatedAt: new Date() };
          return store.teamMembers[idx];
        }
        const rec = { id: nextId('tm'), ...create, createdAt: new Date(), updatedAt: new Date() };
        store.teamMembers.push(rec);
        return rec;
      }),
    },
    teamInvitation: {
      create: vi.fn(async ({ data }) => {
        const rec = { id: nextId('inv'), usedAt: null, usedByUserId: null, revokedAt: null, ...data, createdAt: new Date() };
        store.teamInvitations.push(rec);
        return rec;
      }),
      findFirst: vi.fn(async ({ where }) => {
        return (
          store.teamInvitations.find(
            (i) =>
              (where.id === undefined || i.id === where.id) &&
              (where.tenantId === undefined || i.tenantId === where.tenantId) &&
              (where.teamId === undefined || i.teamId === where.teamId)
          ) ?? null
        );
      }),
      findUnique: vi.fn(async ({ where }) => {
        return store.teamInvitations.find((i) => i.tokenHash === where.tokenHash) ?? null;
      }),
      update: vi.fn(async ({ where, data }) => {
        const idx = store.teamInvitations.findIndex((i) => i.id === where.id);
        store.teamInvitations[idx] = { ...store.teamInvitations[idx], ...data };
        return store.teamInvitations[idx];
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        let count = 0;
        for (let idx = 0; idx < store.teamInvitations.length; idx++) {
          const inv = store.teamInvitations[idx];
          const matchToken = inv.tokenHash === where.tokenHash;
          const matchUsed = where.usedAt === null ? inv.usedAt === null : true;
          const matchRevoked = where.revokedAt === null ? inv.revokedAt === null : true;
          const matchExpiry = where.expiresAt?.gt ? inv.expiresAt > where.expiresAt.gt : true;
          if (matchToken && matchUsed && matchRevoked && matchExpiry) {
            store.teamInvitations[idx] = { ...inv, ...data };
            count++;
          }
        }
        return { count };
      }),
    },
    booking: {
      create: vi.fn(async ({ data }) => {
        const rec = { id: nextId('bkg'), ...data, createdAt: new Date(), updatedAt: new Date() };
        store.bookings.push(rec);
        return rec;
      }),
      findFirst: vi.fn(async ({ where }) => {
        return (
          store.bookings.find(
            (b) =>
              (where.id === undefined || b.id === where.id) &&
              (where.tenantId === undefined || b.tenantId === where.tenantId) &&
              (where.teamId === undefined || b.teamId === where.teamId)
          ) ?? null
        );
      }),
      findUnique: vi.fn(async ({ where }) => {
        return store.bookings.find((b) => b.id === where.id) ?? null;
      }),
      update: vi.fn(async ({ where, data }) => {
        const idx = store.bookings.findIndex((b) => b.id === where.id);
        store.bookings[idx] = { ...store.bookings[idx], ...data, updatedAt: new Date() };
        return store.bookings[idx];
      }),
    },
    bookingEvent: {
      create: vi.fn(async ({ data }) => {
        const rec = { id: nextId('be'), ...data, createdAt: new Date() };
        store.bookingEvents.push(rec);
        return rec;
      }),
    },
    depositSplit: {
      create: vi.fn(async ({ data }) => {
        const rec = { id: nextId('ds'), ...data, createdAt: new Date(), updatedAt: new Date() };
        store.depositSplits.push(rec);
        return rec;
      }),
      findFirst: vi.fn(async ({ where }) => {
        return (
          store.depositSplits.find(
            (s) =>
              (where.tenantId === undefined || s.tenantId === where.tenantId) &&
              (where.bookingId === undefined || s.bookingId === where.bookingId) &&
              (where.userId === undefined || s.userId === where.userId)
          ) ?? null
        );
      }),
      findMany: vi.fn(async ({ where }) => {
        return store.depositSplits.filter(
          (s) =>
            (where.tenantId === undefined || s.tenantId === where.tenantId) &&
            (where.bookingId === undefined || s.bookingId === where.bookingId)
        );
      }),
      update: vi.fn(async ({ where, data }) => {
        const idx = store.depositSplits.findIndex((s) => s.id === where.id);
        store.depositSplits[idx] = { ...store.depositSplits[idx], ...data, updatedAt: new Date() };
        return store.depositSplits[idx];
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        let count = 0;
        for (let idx = 0; idx < store.depositSplits.length; idx++) {
          const s = store.depositSplits[idx];
          if (
            s.tenantId === where.tenantId &&
            s.bookingId === where.bookingId &&
            s.status === where.status
          ) {
            store.depositSplits[idx] = { ...s, ...data, updatedAt: new Date() };
            count++;
          }
        }
        return { count };
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }) => {
        const rec = { id: nextId('aud'), ...data, createdAt: new Date() };
        store.auditLogs.push(rec);
        return rec;
      }),
    },
    notificationOutbox: {
      create: vi.fn(async ({ data }) => {
        const rec = { id: nextId('out'), ...data, createdAt: new Date() };
        store.notificationOutbox.push(rec);
        return rec;
      }),
    },
  });

  const tx = createTx();
  return {
    prisma: {
      ...tx,
      $transaction: vi.fn(async (cb: any) => cb(tx)),
    },
    Prisma: {},
  };
});

describe('Faz 15 — Takım ve Oyuncu Yönetimi', () => {
  beforeEach(() => {
    store.teams = [];
    store.teamMembers = [];
    store.teamInvitations = [];
    store.bookings = [];
    store.bookingEvents = [];
    store.depositSplits = [];
    store.auditLogs = [];
    store.notificationOutbox = [];
    idCounter = 1;
  });

  it('Davet token tek kullanımlık ve süreli çalışmalı; kullanılmış, iptal edilmiş veya süresi dolmuş davet reddedilmelidir', async () => {
    const team = await createTeam('tenant-1', 'captain-1', 'Yıldızlar FC');
    const { invitation, rawToken } = await createTeamInvitation('tenant-1', team.id, 'captain-1', 24);

    // Token DB'de düz metin değil hashlenmiş saklanmalı
    expect(invitation.tokenHash).toBe(hashInvitationToken(rawToken));
    expect(invitation.tokenHash).not.toBe(rawToken);

    // İlk kabul başarılı
    const member = await acceptTeamInvitation(rawToken, 'player-1');
    expect(member.userId).toBe('player-1');
    expect(member.role).toBe('PLAYER');

    // Aynı token ikinci kez kullanılamaz
    await expect(acceptTeamInvitation(rawToken, 'player-2')).rejects.toThrow(TeamError);

    // İptal edilmiş davet reddedilir
    const { invitation: inv2, rawToken: token2 } = await createTeamInvitation('tenant-1', team.id, 'captain-1', 24);
    await revokeTeamInvitation('tenant-1', team.id, inv2.id, 'captain-1');
    await expect(acceptTeamInvitation(token2, 'player-2')).rejects.toThrow(TeamError);

    // Süresi dolmuş davet reddedilir
    const { rawToken: expiredToken } = await createTeamInvitation('tenant-1', team.id, 'captain-1', -1);
    await expect(acceptTeamInvitation(expiredToken, 'player-3')).rejects.toThrow(TeamError);
  });

  it('Kaptan olmayan üye veya takım dışı kullanıcı takımı yönetememeli, davet oluşturamamalı ve takım adına rezervasyon yapamamalıdır (403)', async () => {
    const team = await createTeam('tenant-1', 'captain-1', 'Kartallar');
    const { rawToken } = await createTeamInvitation('tenant-1', team.id, 'captain-1', 24);
    await acceptTeamInvitation(rawToken, 'player-1');

    await expect(updateTeam('tenant-1', team.id, 'player-1', { name: 'Hack' })).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(createTeamInvitation('tenant-1', team.id, 'player-1', 24)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      createTeamBooking('tenant-1', team.id, 'player-1', {
        pitchId: 'pitch-1',
        businessDate: '2026-12-20',
        startTime: new Date('2026-12-20T18:00:00Z'),
        endTime: new Date('2026-12-20T19:00:00Z'),
        totalPriceInCents: 100000,
        depositPriceInCents: 30000,
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    // Takım dışı kullanıcı
    await expect(getTeamDetails('tenant-1', team.id, 'outsider-1')).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('Cross-tenant izolasyonu korunmalı ve üyelikten çıkarılan kullanıcının erişimi anında kesilmelidir', async () => {
    const teamA = await createTeam('tenant-A', 'captain-A', 'Takım A');
    const { rawToken } = await createTeamInvitation('tenant-A', teamA.id, 'captain-A', 24);
    await acceptTeamInvitation(rawToken, 'player-A');

    // Cross-tenant erişim reddedilir
    await expect(getTeamDetails('tenant-B', teamA.id, 'captain-A')).rejects.toMatchObject({
      statusCode: 403,
    });

    // Üye çıkarılmadan önce erişebilir
    const details = await getTeamDetails('tenant-A', teamA.id, 'player-A');
    expect(details.id).toBe(teamA.id);

    // Kaptan üyeyi çıkarır -> erişim anında kesilir
    await removeTeamMember('tenant-A', teamA.id, 'captain-A', 'player-A');
    await expect(getTeamDetails('tenant-A', teamA.id, 'player-A')).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('Kaptanlık devri ve takımdan ayrılma kuralları doğru çalışmalıdır', async () => {
    const team = await createTeam('tenant-1', 'captain-1', 'Anadolu');
    const { rawToken } = await createTeamInvitation('tenant-1', team.id, 'captain-1', 24);
    await acceptTeamInvitation(rawToken, 'player-1');

    // Kaptan devretmeden ayrılamaz
    await expect(leaveTeam('tenant-1', team.id, 'captain-1')).rejects.toMatchObject({ statusCode: 400 });

    // Kaptanlık devri
    const updated = await transferCaptaincy('tenant-1', team.id, 'captain-1', 'player-1');
    expect(updated.captainUserId).toBe('player-1');

    // Eski kaptan artık normal üye olduğu için takımdan ayrılabilir
    const left = await leaveTeam('tenant-1', team.id, 'captain-1');
    expect(left.status).toBe('REMOVED');
  });

  it('Bölüşümlü kaporada tüm paylar ödenmeden rezervasyon CONFIRMED olmamalı; süre dolunca kısmi paylar iade akışına alınmalıdır', async () => {
    const team = await createTeam('tenant-1', 'captain-1', 'Şimşekler');
    const booking = await createTeamBooking('tenant-1', team.id, 'captain-1', {
      pitchId: 'pitch-1',
      businessDate: '2026-12-21',
      startTime: new Date('2026-12-21T19:00:00Z'),
      endTime: new Date('2026-12-21T20:00:00Z'),
      totalPriceInCents: 100000,
      depositPriceInCents: 30000,
    });

    await createDepositSplits('tenant-1', booking.id, 'captain-1', [
      { userId: 'captain-1', shareAmountInCents: 15000 },
      { userId: 'player-1', shareAmountInCents: 15000 },
    ]);

    // İlk pay ödenir -> henüz CONFIRMED değil
    const firstPay = await markDepositSplitPaid('tenant-1', booking.id, 'captain-1', 'pa-1');
    expect(firstPay.bookingConfirmed).toBe(false);

    // İkinci pay ödenmeden süre dolarsa -> kısmi pay REFUNDED, bekleyen EXPIRED, rezervasyon EXPIRED
    const expired = await expireUncompletedDepositSplits('tenant-1', booking.id);
    expect(expired.refundedCount).toBe(1);
    expect(expired.expiredCount).toBe(1);
    expect(expired.bookingReleased).toBe(true);

    // Tamamı ödenen senaryo
    const booking2 = await createTeamBooking('tenant-1', team.id, 'captain-1', {
      pitchId: 'pitch-1',
      businessDate: '2026-12-22',
      startTime: new Date('2026-12-22T19:00:00Z'),
      endTime: new Date('2026-12-22T20:00:00Z'),
      totalPriceInCents: 100000,
      depositPriceInCents: 30000,
    });
    await createDepositSplits('tenant-1', booking2.id, 'captain-1', [
      { userId: 'captain-1', shareAmountInCents: 15000 },
      { userId: 'player-1', shareAmountInCents: 15000 },
    ]);
    await markDepositSplitPaid('tenant-1', booking2.id, 'captain-1', 'pa-2');
    const secondPay = await markDepositSplitPaid('tenant-1', booking2.id, 'player-1', 'pa-3');
    expect(secondPay.bookingConfirmed).toBe(true);

    // Kaptan rezervasyonu iptal edebilir
    const cancelled = await cancelTeamBooking('tenant-1', team.id, booking2.id, 'captain-1', 'Hava muhalefeti');
    expect(cancelled.status).toBe('CANCELLED');
  });
});
