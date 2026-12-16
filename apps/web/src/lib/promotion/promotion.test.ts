import { describe, expect, it, vi } from 'vitest';
import {
  calculateDiscountedBookingAmounts,
  calculateDiscountInCents,
  calculateMaxRefundableInCents,
  isWithinScheduleConstraints,
} from './pricing';
import {
  PromotionError,
  releaseCouponRedemptionTx,
  reserveCouponForBookingTx,
} from './coupon.service';
import {
  calculateEarnedPoints,
  earnLoyaltyPointsForBookingTx,
  reverseLoyaltyPointsForBookingTx,
} from './loyalty.service';

describe('Faz 17 — Kupon, Kampanya ve Sadakat Puanı', () => {
  describe('Fiyat, Kapora ve İade Hesaplama (Kuruş Hassasiyeti)', () => {
    it('yüzde ve sabit kuruş indirimlerini doğru hesaplar ve tavan uygular', () => {
      expect(
        calculateDiscountInCents({
          originalTotalPriceInCents: 150000,
          discountType: 'PERCENTAGE',
          discountValue: 20,
          maxDiscountInCents: 25000,
        }),
      ).toBe(25000);

      expect(
        calculateDiscountInCents({
          originalTotalPriceInCents: 150000,
          discountType: 'FIXED_CENTS',
          discountValue: 30000,
        }),
      ).toBe(30000);
    });

    it('yüzde ve sabit kaporayı indirimli net tutar üzerinden hesaplar', () => {
      const pct = calculateDiscountedBookingAmounts(100000, 20000, 'PERCENTAGE', 30);
      expect(pct.totalPriceInCents).toBe(80000);
      expect(pct.depositPriceInCents).toBe(24000);

      const fixed = calculateDiscountedBookingAmounts(100000, 70000, 'FIXED', 50000);
      expect(fixed.totalPriceInCents).toBe(30000);
      expect(fixed.depositPriceInCents).toBe(30000);
    });

    it('%100 ücretsiz (sıfır tutarlı) kupona izin vermez ve iade üst sınırını tahsilatla sınırlar', () => {
      expect(() =>
        calculateDiscountedBookingAmounts(100000, 100000, 'PERCENTAGE', 30),
      ).toThrow('COUPON_ZERO_TOTAL_NOT_ALLOWED');

      expect(calculateMaxRefundableInCents(24000)).toBe(24000);
      expect(calculateMaxRefundableInCents(-500)).toBe(0);
    });
  });

  describe('Zaman Dilimi ve Saha/Gün/Saat Kısıtları', () => {
    it('Europe/Istanbul saat dilimi ve saha kısıtlarını doğrular', () => {
      // 2026-12-16T15:00:00Z -> Europe/Istanbul (UTC+3) = 18:00 Wednesday (day 3)
      const bookingUtc = new Date('2026-12-16T15:00:00Z');
      const nowUtc = new Date('2026-12-15T10:00:00Z');

      const constraint = {
        startsAt: new Date('2026-12-01T00:00:00Z'),
        endsAt: new Date('2026-12-31T23:59:59Z'),
        isActive: true,
        applicablePitchIds: ['pitch-1'],
        applicableDaysOfWeek: [3],
        startHour: 17,
        endHour: 20,
      };

      expect(isWithinScheduleConstraints(constraint, 'pitch-1', bookingUtc, nowUtc)).toBe(true);
      expect(isWithinScheduleConstraints(constraint, 'pitch-2', bookingUtc, nowUtc)).toBe(false);
    });
  });

  describe('Kupon Limiti, Tenant İzolasyonu ve İade/İptal Salınımı', () => {
    it('toplam kullanım limiti dolduğunda veya farklı tenant kuponu kullanıldığında reddeder', async () => {
      const mockTx = {
        $queryRaw: vi.fn().mockResolvedValue([{ id: 'coupon-1' }]),
        coupon: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'coupon-1',
            tenantId: 'tenant-a',
            code: 'INDIRIM20',
            discountType: 'PERCENTAGE',
            discountValue: 20,
            minBookingAmountInCents: 0,
            maxDiscountInCents: null,
            totalUsageLimit: 1,
            perUserLimit: 1,
            usedCount: 1,
            startsAt: new Date('2026-01-01T00:00:00Z'),
            endsAt: new Date('2027-01-01T00:00:00Z'),
            isActive: true,
            campaign: null,
          }),
        },
      } as unknown as Parameters<typeof reserveCouponForBookingTx>[0];

      await expect(
        reserveCouponForBookingTx(mockTx, {
          tenantId: 'tenant-a',
          userId: 'user-1',
          pitchId: 'pitch-1',
          bookingId: 'booking-1',
          bookingStartTimeUtc: new Date('2026-12-16T15:00:00Z'),
          couponCode: 'indirim20',
          originalTotalPriceInCents: 100000,
          depositType: 'PERCENTAGE',
          depositValue: 30,
          nowUtc: new Date('2026-12-16T10:00:00Z'),
        }),
      ).rejects.toThrow(PromotionError);

      // Tenant B isolation check
      await expect(
        reserveCouponForBookingTx(mockTx, {
          tenantId: 'tenant-b',
          userId: 'user-1',
          pitchId: 'pitch-1',
          bookingId: 'booking-2',
          bookingStartTimeUtc: new Date('2026-12-16T15:00:00Z'),
          couponCode: 'INDIRIM20',
          originalTotalPriceInCents: 100000,
          depositType: 'PERCENTAGE',
          depositValue: 30,
          nowUtc: new Date('2026-12-16T10:00:00Z'),
        }),
      ).rejects.toThrow('Geçersiz kupon kodu.');
    });

    it('rezervasyon iptal/süre dolumunda CouponRedemption kaydını RELEASED yapar', async () => {
      const updateMock = vi.fn().mockResolvedValue({});
      const executeRawMock = vi.fn().mockResolvedValue(1);
      const mockTx = {
        couponRedemption: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'red-1',
            couponId: 'coupon-1',
            status: 'RESERVED',
          }),
          update: updateMock,
        },
        $executeRaw: executeRawMock,
      } as unknown as Parameters<typeof releaseCouponRedemptionTx>[0];

      await releaseCouponRedemptionTx(mockTx, 'booking-1');
      expect(updateMock).toHaveBeenCalledWith({
        where: { id: 'red-1' },
        data: { status: 'RELEASED' },
      });
      expect(executeRawMock).toHaveBeenCalled();
    });
  });

  describe('Sadakat Puanı (Append-Only Ledger)', () => {
    it('COMPLETED rezervasyonda idempotent EARN ve iptalde REVERSAL kaydı oluşturur', async () => {
      expect(calculateEarnedPoints(85000)).toBe(85);

      const createMock = vi.fn().mockResolvedValue({ id: 'ledger-earn-1', pointsDelta: 85 });
      const mockTx = {
        loyaltyLedger: {
          findFirst: vi
            .fn()
            .mockResolvedValueOnce(null) // no existing EARN
            .mockResolvedValueOnce({ id: 'ledger-earn-1', userId: 'user-1', pointsDelta: 85 }) // existing EARN for reversal
            .mockResolvedValueOnce(null), // no existing REVERSAL
          create: createMock,
        },
      } as unknown as Parameters<typeof earnLoyaltyPointsForBookingTx>[0];

      const earned = await earnLoyaltyPointsForBookingTx(mockTx, {
        tenantId: 'tenant-a',
        userId: 'user-1',
        bookingId: 'booking-1',
        netPaidAmountInCents: 85000,
      });
      expect(earned?.pointsDelta).toBe(85);

      await reverseLoyaltyPointsForBookingTx(mockTx, {
        tenantId: 'tenant-a',
        bookingId: 'booking-1',
      });
      expect(createMock).toHaveBeenLastCalledWith({
        data: {
          tenantId: 'tenant-a',
          userId: 'user-1',
          bookingId: 'booking-1',
          entryType: 'REVERSAL',
          pointsDelta: -85,
          referenceLedgerId: 'ledger-earn-1',
          reason: 'Rezervasyon iptal/iade puan geri alımı',
        },
      });
    });
  });
});
