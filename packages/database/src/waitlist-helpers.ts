import { OfferStatus, WaitlistStatus } from "@prisma/client";

export const MAX_WAITLIST_ENTRIES_PER_SLOT = 3;

export const WAITLIST_STATUS_LABELS: Readonly<Record<WaitlistStatus, string>> = {
  [WaitlistStatus.WAITING]: "Sırada Bekliyor",
  [WaitlistStatus.OFFERED]: "Teklif Gönderildi",
  [WaitlistStatus.ACCEPTED]: "Teklif Kabul Edildi",
  [WaitlistStatus.EXPIRED]: "Süresi Doldu",
  [WaitlistStatus.CANCELLED]: "İptal / Kapandı",
};

export const OFFER_STATUS_LABELS: Readonly<Record<OfferStatus, string>> = {
  [OfferStatus.PENDING]: "Yanıt Bekleniyor",
  [OfferStatus.ACCEPTED]: "Kabul Edildi",
  [OfferStatus.EXPIRED]: "Süresi Doldu",
  [OfferStatus.REJECTED]: "Reddedildi",
};

export const ACTIVE_WAITLIST_STATUSES: readonly WaitlistStatus[] = [
  WaitlistStatus.WAITING,
  WaitlistStatus.OFFERED,
] as const;

export function isActiveWaitlistStatus(status: WaitlistStatus): boolean {
  return status === WaitlistStatus.WAITING || status === WaitlistStatus.OFFERED;
}

export function isOfferExpired(
  offer: { status: OfferStatus; expiresAt: Date },
  nowUtc: Date
): boolean {
  return offer.status === OfferStatus.PENDING && offer.expiresAt.getTime() <= nowUtc.getTime();
}

export function buildWaitlistSlotKey(
  tenantId: string,
  pitchId: string,
  startTime: Date,
  endTime: Date
): string {
  return `${tenantId}:${pitchId}:${startTime.toISOString()}:${endTime.toISOString()}`;
}

export function computeActiveQueuePosition(
  entry: { id: string; queuePosition: number; status: WaitlistStatus },
  slotEntries: ReadonlyArray<{ id: string; queuePosition: number; status: WaitlistStatus }>
): number | null {
  if (!isActiveWaitlistStatus(entry.status)) {
    return null;
  }

  const ordered = slotEntries
    .filter((item) => isActiveWaitlistStatus(item.status))
    .sort((a, b) => a.queuePosition - b.queuePosition);

  const index = ordered.findIndex((item) => item.id === entry.id);
  return index >= 0 ? index + 1 : null;
}
