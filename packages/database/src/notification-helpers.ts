import {
  BookingStatus,
  ConsentAction,
  NotificationCategory,
  NotificationChannel,
  NotificationOutboxStatus,
  NotificationType,
} from "@prisma/client";
import { getLocalDateTimeParts } from "./booking-validator";

export const CURRENT_COMMUNICATION_POLICY_VERSION = "kvkk-iys-v1.0" as const;

export const NOTIFICATION_CHANNEL_LABELS: Readonly<Record<NotificationChannel, string>> = {
  [NotificationChannel.EMAIL]: "E-posta",
  [NotificationChannel.SMS]: "SMS",
  [NotificationChannel.WHATSAPP]: "WhatsApp",
  [NotificationChannel.SYSTEM]: "Uygulama İçi",
};

export const NOTIFICATION_CATEGORY_LABELS: Readonly<Record<NotificationCategory, string>> = {
  [NotificationCategory.TRANSACTIONAL]: "İşlemsel Bildirim",
  [NotificationCategory.REMINDER]: "Maç Hatırlatma",
  [NotificationCategory.MARKETING]: "Kampanya ve Duyuru",
};

export const NOTIFICATION_OUTBOX_STATUS_LABELS: Readonly<Record<NotificationOutboxStatus, string>> = {
  [NotificationOutboxStatus.PENDING]: "Sırada",
  [NotificationOutboxStatus.PROCESSING]: "Gönderiliyor",
  [NotificationOutboxStatus.SENT]: "Teslim Edildi",
  [NotificationOutboxStatus.FAILED]: "Yeniden Denenecek",
  [NotificationOutboxStatus.DEAD_LETTER]: "Kalıcı Başarısız (Dead Letter)",
  [NotificationOutboxStatus.SUPPRESSED]: "Tercih/İzin Nedeniyle Atlandı",
};

export const CONSENT_ACTION_LABELS: Readonly<Record<ConsentAction, string>> = {
  [ConsentAction.GRANTED]: "İzin Verildi",
  [ConsentAction.REVOKED]: "İzin Geri Çekildi",
};

export const NOTIFICATION_TYPE_LABELS: Readonly<Record<NotificationType, string>> = {
  [NotificationType.AUTH_VERIFICATION]: "Hesap Doğrulama Kodu",
  [NotificationType.AUTH_PASSWORD_RESET]: "Parola Sıfırlama",
  [NotificationType.AUTH_INVITATION]: "İşletme Personel / Yönetici Daveti",
  [NotificationType.BOOKING_HOLD]: "Geçici Slot Kilidi (Hold)",
  [NotificationType.DEPOSIT_REQUIRED]: "Kapora Ödemesi Bekleniyor",
  [NotificationType.BOOKING_CONFIRMED]: "Rezervasyon Kesinleşti",
  [NotificationType.BOOKING_CANCELLED]: "Rezervasyon İptal Edildi",
  [NotificationType.BOOKING_EXPIRED]: "Rezervasyon Süresi Doldu",
  [NotificationType.PAYMENT_FAILED]: "Kapora Ödemesi Başarısız",
  [NotificationType.PAYMENT_REFUNDED]: "Kapora İadesi Tamamlandı",
  [NotificationType.WAITLIST_JOINED]: "Bekleme Listesi Kaydı",
  [NotificationType.WAITLIST_OFFER]: "Bekleme Listesi Süreli Teklif",
  [NotificationType.WAITLIST_OFFER_EXPIRED]: "Teklif Süresi Doldu",
  [NotificationType.WAITLIST_CLOSED]: "Bekleme Talebi Kapandı",
  [NotificationType.REMINDER_24H]: "Maça 24 Saat Kala Hatırlatma",
  [NotificationType.REMINDER_2H]: "Maça 2 Saat Kala Hatırlatma",
};

export const MANDATORY_SECURITY_NOTIFICATION_TYPES: ReadonlySet<NotificationType> = new Set([
  NotificationType.AUTH_VERIFICATION,
  NotificationType.AUTH_PASSWORD_RESET,
  NotificationType.AUTH_INVITATION,
]);

export function getNotificationCategoryForType(type: NotificationType): NotificationCategory {
  if (type === NotificationType.REMINDER_24H || type === NotificationType.REMINDER_2H) {
    return NotificationCategory.REMINDER;
  }
  return NotificationCategory.TRANSACTIONAL;
}

export interface DefaultNotificationTemplateDefinition {
  type: NotificationType;
  channel: NotificationChannel;
  subjectTemplate: string | null;
  bodyTemplate: string;
  providerTemplateId: string | null;
  isApproved: boolean;
}

const DEFAULT_TEMPLATES_LIST: readonly DefaultNotificationTemplateDefinition[] = [
  // AUTH_VERIFICATION
  {
    type: NotificationType.AUTH_VERIFICATION,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "Halı Saha Platformu — E-posta Doğrulama Kodunuz",
    bodyTemplate:
      "Merhaba {{userName}}, doğrulama kodunuz: {{otpCode}}. Bu kod {{expiresAt}} saatine kadar geçerlidir.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.AUTH_VERIFICATION,
    channel: NotificationChannel.SMS,
    subjectTemplate: null,
    bodyTemplate:
      "Halı Saha doğrulama kodunuz: {{otpCode}}. Kod {{expiresAt}} tarihine kadar geçerlidir.",
    providerTemplateId: null,
    isApproved: true,
  },
  // AUTH_PASSWORD_RESET
  {
    type: NotificationType.AUTH_PASSWORD_RESET,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "Halı Saha Platformu — Parola Sıfırlama Bağlantısı",
    bodyTemplate:
      "Merhaba {{userName}}, parolanızı sıfırlamak için şu bağlantıyı kullanabilirsiniz: {{actionUrl}} (Geçerlilik sonu: {{expiresAt}}).",
    providerTemplateId: null,
    isApproved: true,
  },
  // AUTH_INVITATION
  {
    type: NotificationType.AUTH_INVITATION,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Yetkili Davetiyeniz",
    bodyTemplate:
      "Merhaba, {{tenantName}} işletmesine {{role}} yetkisiyle davet edildiniz. Daveti kabul etmek için: {{actionUrl}} (Son geçerlilik: {{expiresAt}}).",
    providerTemplateId: null,
    isApproved: true,
  },
  // BOOKING_HOLD
  {
    type: NotificationType.BOOKING_HOLD,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "{{tenantName}} — Geçici Slot Kilidi Oluşturuldu",
    bodyTemplate:
      "{{tenantName}} ({{pitchName}}) için {{businessDate}} {{localStartTime}}-{{localEndTime}} seansı geçici olarak ayrıldı. Son onay zamanı: {{expiresAt}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.BOOKING_HOLD,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Geçici Slot Kilidiniz Hazır ({{businessDate}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) seansı sizin için geçici olarak kilitlendi. Toplam tutar: {{totalPrice}}, kapora: {{depositPrice}}. {{expiresAt}} saatine kadar onaylayabilirsiniz.",
    providerTemplateId: null,
    isApproved: true,
  },
  // DEPOSIT_REQUIRED
  {
    type: NotificationType.DEPOSIT_REQUIRED,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "{{tenantName}} — Kapora Ödemesi Bekleniyor",
    bodyTemplate:
      "{{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) rezervasyonunuz için {{depositPrice}} kapora ödemesini {{expiresAt}} tarihine kadar tamamlayın.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.DEPOSIT_REQUIRED,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Kapora Ödeme Süresi Başladı ({{businessDate}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) rezervasyonunuz Revize aşamasındadır. {{depositPrice}} tutarındaki kaporayı {{expiresAt}} saatine kadar ödeyerek rezervasyonunuzu kesinleştirebilirsiniz.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.DEPOSIT_REQUIRED,
    channel: NotificationChannel.SMS,
    subjectTemplate: null,
    bodyTemplate:
      "{{tenantName}}: {{businessDate}} {{localStartTime}} {{pitchName}} icin {{depositPrice}} kapora odemenizi {{expiresAt}} saatine kadar tamamlayin.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.DEPOSIT_REQUIRED,
    channel: NotificationChannel.WHATSAPP,
    subjectTemplate: null,
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} ({{pitchName}}) {{businessDate}} {{localStartTime}}-{{localEndTime}} rezervasyonunuz için {{depositPrice}} kapora ödemesi {{expiresAt}} saatine kadar beklenmektedir.",
    providerTemplateId: "halisaha_deposit_required_v1",
    isApproved: true,
  },
  // BOOKING_CONFIRMED
  {
    type: NotificationType.BOOKING_CONFIRMED,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "{{tenantName}} — Rezervasyonunuz Kesinleşti!",
    bodyTemplate:
      "{{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) rezervasyonunuz kapora ödemesi ({{depositPrice}}) alınarak kesinleşti. Makbuz: {{receiptNumber}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.BOOKING_CONFIRMED,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Rezervasyon Onayı ve Kapora Makbuzu ({{businessDate}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} ({{branchName}} / {{pitchName}}) için {{businessDate}} {{localStartTime}}-{{localEndTime}} tarihli rezervasyonunuz kesinleşmiştir. Ödenen kapora: {{depositPrice}}, sahada kalan bakiye: {{remainingBalance}}, makbuz no: {{receiptNumber}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.BOOKING_CONFIRMED,
    channel: NotificationChannel.SMS,
    subjectTemplate: null,
    bodyTemplate:
      "{{tenantName}}: {{businessDate}} {{localStartTime}}-{{localEndTime}} {{pitchName}} rezervasyonunuz kesinleşti! Kapora: {{depositPrice}}, Makbuz: {{receiptNumber}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.BOOKING_CONFIRMED,
    channel: NotificationChannel.WHATSAPP,
    subjectTemplate: null,
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} ({{pitchName}}) {{businessDate}} {{localStartTime}}-{{localEndTime}} rezervasyonunuz kesinleşti! Makbuz No: {{receiptNumber}}, Kalan Bakiye: {{remainingBalance}}.",
    providerTemplateId: "halisaha_booking_confirmed_v1",
    isApproved: true,
  },
  // BOOKING_CANCELLED
  {
    type: NotificationType.BOOKING_CANCELLED,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "{{tenantName}} — Rezervasyon İptal Edildi",
    bodyTemplate:
      "{{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) rezervasyonunuz iptal edildi. ({{reason}})",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.BOOKING_CANCELLED,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Rezervasyon İptal Bilgilendirmesi ({{businessDate}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) rezervasyonunuz iptal edilmiştir. Neden: {{reason}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.BOOKING_CANCELLED,
    channel: NotificationChannel.SMS,
    subjectTemplate: null,
    bodyTemplate:
      "{{tenantName}}: {{businessDate}} {{localStartTime}} {{pitchName}} rezervasyonunuz iptal edildi. ({{reason}})",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.BOOKING_CANCELLED,
    channel: NotificationChannel.WHATSAPP,
    subjectTemplate: null,
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) rezervasyonunuz iptal edildi. Neden: {{reason}}.",
    providerTemplateId: "halisaha_booking_cancelled_v1",
    isApproved: true,
  },
  // BOOKING_EXPIRED
  {
    type: NotificationType.BOOKING_EXPIRED,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "Kapora Süresi Doldu — Rezervasyon Sona Erdi",
    bodyTemplate:
      "{{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) rezervasyonunuzun ödeme süresi dolduğu için kayıt sonlandırıldı ve slot serbest bırakıldı/bekleme listesine aktarıldı. ({{reason}})",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.BOOKING_EXPIRED,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Rezervasyon Süresi Doldu ({{businessDate}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) rezervasyonunuz belirlenen sürede tamamlanmadığı için sona erdi. ({{reason}})",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.BOOKING_EXPIRED,
    channel: NotificationChannel.SMS,
    subjectTemplate: null,
    bodyTemplate:
      "{{tenantName}}: {{businessDate}} {{localStartTime}} {{pitchName}} rezervasyonunuzun suresi doldu ve slot serbest birakildi.",
    providerTemplateId: null,
    isApproved: true,
  },
  // PAYMENT_FAILED
  {
    type: NotificationType.PAYMENT_FAILED,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "{{tenantName}} — Kapora Ödemesi Tamamlanamadı",
    bodyTemplate:
      "{{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) rezervasyonunuz için ödeme başarısız oldu: {{reason}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.PAYMENT_FAILED,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Ödeme Başarısız ({{businessDate}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) için {{depositPrice}} kapora ödemeniz tamamlanamadı. Neden: {{reason}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  // PAYMENT_REFUNDED
  {
    type: NotificationType.PAYMENT_REFUNDED,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "{{tenantName}} — Kapora İadesi İşlendi",
    bodyTemplate:
      "{{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) için {{depositPrice}} tutarındaki kapora iadesi gerçekleştirildi. ({{reason}})",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.PAYMENT_REFUNDED,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Kapora İade Dekontu ({{businessDate}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) rezervasyonunuza ait {{depositPrice}} tutarındaki kapora iade edilmiştir. Açıklama: {{reason}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.PAYMENT_REFUNDED,
    channel: NotificationChannel.SMS,
    subjectTemplate: null,
    bodyTemplate:
      "{{tenantName}}: {{businessDate}} {{localStartTime}} {{pitchName}} icin {{depositPrice}} kapora iadeniz isleme alindi.",
    providerTemplateId: null,
    isApproved: true,
  },
  // WAITLIST_JOINED
  {
    type: NotificationType.WAITLIST_JOINED,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "Bekleme Listesine Eklendiniz (Sıra #{{queuePosition}})",
    bodyTemplate:
      "{{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) seansı için yedek sıraya alındınız. Mevcut sıranız: #{{queuePosition}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.WAITLIST_JOINED,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Bekleme Listesi Kaydınız Alındı (Sıra #{{queuePosition}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) seansı için bekleme sırasına (#{{queuePosition}}) eklendiniz. Slot boşa çıkarsa size süreli teklif gönderilecektir.",
    providerTemplateId: null,
    isApproved: true,
  },
  // WAITLIST_OFFER
  {
    type: NotificationType.WAITLIST_OFFER,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "Sıra Size Geldi! Süreli Rezervasyon Teklifiniz Hazır",
    bodyTemplate:
      "{{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) slotu boşa çıktı ve size özel kilitlendi! Saat {{expiresAt}} sonuna kadar teklifi kabul edip kapora ödemesini tamamlayabilirsiniz.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.WAITLIST_OFFER,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Sıra Size Geldi! Süreli Slot Teklifi ({{businessDate}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) seansı sizin için ayrıldı. {{expiresAt}} saatine kadar teklifi kabul edip {{depositPrice}} kapora ödemesini tamamlayabilirsiniz.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.WAITLIST_OFFER,
    channel: NotificationChannel.SMS,
    subjectTemplate: null,
    bodyTemplate:
      "{{tenantName}}: Sira size geldi! {{businessDate}} {{localStartTime}} {{pitchName}} teklifini {{expiresAt}} saatine kadar onaylayip kapora odeyebilirsiniz.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.WAITLIST_OFFER,
    channel: NotificationChannel.WHATSAPP,
    subjectTemplate: null,
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} ({{pitchName}}) {{businessDate}} {{localStartTime}}-{{localEndTime}} için sıranız geldi! Teklifi {{expiresAt}} saatine kadar kabul edebilirsiniz.",
    providerTemplateId: "halisaha_waitlist_offer_v1",
    isApproved: true,
  },
  // WAITLIST_OFFER_EXPIRED
  {
    type: NotificationType.WAITLIST_OFFER_EXPIRED,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "Bekleme Listesi Teklif Süresi Doldu",
    bodyTemplate:
      "{{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) için gönderilen teklifin süresi dolduğu için sıra bir sonraki takıma geçmiştir.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.WAITLIST_OFFER_EXPIRED,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Bekleme Listesi Teklif Süresi Doldu",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) için gönderilen teklifin yanıt süresi dolmuştur.",
    providerTemplateId: null,
    isApproved: true,
  },
  // WAITLIST_CLOSED
  {
    type: NotificationType.WAITLIST_CLOSED,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "Bekleme Talebi Kapandı",
    bodyTemplate:
      "{{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) seansı için bekleme talebiniz kapatıldı. ({{reason}})",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.WAITLIST_CLOSED,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Bekleme Listesi Talebiniz Kapandı",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} — {{pitchName}} ({{businessDate}} {{localStartTime}}-{{localEndTime}}) seansına ait bekleme talebiniz kapatılmıştır. Neden: {{reason}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  // REMINDER_24H
  {
    type: NotificationType.REMINDER_24H,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "{{tenantName}} — Yarınki Maçınız İçin 24 Saat Hatırlatması",
    bodyTemplate:
      "Yarın {{localStartTime}}-{{localEndTime}} saatleri arasında {{tenantName}} ({{pitchName}}) sahasında maçınız var! Tarih: {{businessDate}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.REMINDER_24H,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Maç Hatırlatma: Yarın {{localStartTime}} ({{pitchName}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} ({{branchName}} / {{pitchName}}) sahasında {{businessDate}} {{localStartTime}}-{{localEndTime}} maçınıza yaklaşık 24 saat kaldı. Sahada kalan bakiye: {{remainingBalance}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.REMINDER_24H,
    channel: NotificationChannel.SMS,
    subjectTemplate: null,
    bodyTemplate:
      "Hatirlatma ({{tenantName}}): Yarin {{localStartTime}}-{{localEndTime}} {{pitchName}} maciniz var. Iyi oyunlar!",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.REMINDER_24H,
    channel: NotificationChannel.WHATSAPP,
    subjectTemplate: null,
    bodyTemplate:
      "Merhaba {{userName}}, yarın {{localStartTime}}-{{localEndTime}} saatinde {{tenantName}} ({{pitchName}}) sahasında maçınız bulunmaktadır.",
    providerTemplateId: "halisaha_match_reminder_24h_v1",
    isApproved: true,
  },
  // REMINDER_2H
  {
    type: NotificationType.REMINDER_2H,
    channel: NotificationChannel.SYSTEM,
    subjectTemplate: "{{tenantName}} — Maçınıza 2 Saat Kaldı!",
    bodyTemplate:
      "Bugün {{localStartTime}}-{{localEndTime}} saatleri arasında {{tenantName}} ({{pitchName}}) sahasında maçınız başlıyor. Lütfen maç saatinden 15 dakika önce tesiste olunuz.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.REMINDER_2H,
    channel: NotificationChannel.EMAIL,
    subjectTemplate: "{{tenantName}} — Maçınıza 2 Saat Kaldı ({{localStartTime}})",
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} ({{branchName}} / {{pitchName}}) sahasındaki {{businessDate}} {{localStartTime}}-{{localEndTime}} maçınıza 2 saatten az kaldı. Kalan saha bakiyesi: {{remainingBalance}}.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.REMINDER_2H,
    channel: NotificationChannel.SMS,
    subjectTemplate: null,
    bodyTemplate:
      "{{tenantName}} Hatirlatma: {{localStartTime}} {{pitchName}} maciniza 2 saat kaldi! Iyi maclar.",
    providerTemplateId: null,
    isApproved: true,
  },
  {
    type: NotificationType.REMINDER_2H,
    channel: NotificationChannel.WHATSAPP,
    subjectTemplate: null,
    bodyTemplate:
      "Merhaba {{userName}}, {{tenantName}} ({{pitchName}}) {{localStartTime}}-{{localEndTime}} maçınıza 2 saat kaldı!",
    providerTemplateId: "halisaha_match_reminder_2h_v1",
    isApproved: true,
  },
];

export const DEFAULT_NOTIFICATION_TEMPLATES: ReadonlyMap<
  string,
  DefaultNotificationTemplateDefinition
> = new Map(DEFAULT_TEMPLATES_LIST.map((t) => [`${t.type}:${t.channel}`, t]));

export function getDefaultNotificationTemplate(
  type: NotificationType,
  channel: NotificationChannel
): DefaultNotificationTemplateDefinition | null {
  return DEFAULT_NOTIFICATION_TEMPLATES.get(`${type}:${channel}`) ?? null;
}

export function buildTemplateKey(type: NotificationType, channel: NotificationChannel): string {
  return `${type}:${channel}`;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderNotificationTemplate(
  template: string,
  variables: Record<string, string | number | null | undefined>,
  options?: { escapeValuesForHtml?: boolean }
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const rawValue = variables[key];
    if (rawValue === null || rawValue === undefined) {
      return "";
    }
    const str = String(rawValue);
    return options?.escapeValuesForHtml ? escapeHtml(str) : str;
  });
}

/**
 * Exponential backoff gecikme süresi (saniye): 30s, 60s, 120s, 240s, 480s... (maks 3600s).
 */
export function calculateOutboxRetryDelaySeconds(attemptNumber: number): number {
  const safeAttempt = Math.max(1, Math.floor(attemptNumber));
  const delay = 30 * Math.pow(2, safeAttempt - 1);
  return Math.min(delay, 3600);
}

export function computeNextOutboxAttemptAt(nowUtc: Date, attemptNumber: number): Date {
  const delaySec = calculateOutboxRetryDelaySeconds(attemptNumber);
  return new Date(nowUtc.getTime() + delaySec * 1000);
}

function parseHhMmToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour * 60 + minute;
}

/**
 * Kullanıcının sessiz saatler (quiet hours) ayarını yerel saat dilimine göre denetler.
 * Örneğin 23:00–08:00 aralığında isek inQuietHours=true ve bir sonraki 08:00 UTC zamanını döner.
 */
export function evaluateQuietHours(
  nowUtc: Date,
  timezone: string,
  quietHoursStart: string | null | undefined,
  quietHoursEnd: string | null | undefined
): { inQuietHours: boolean; resumeAtUtc: Date | null } {
  const startMin = parseHhMmToMinutes(quietHoursStart);
  const endMin = parseHhMmToMinutes(quietHoursEnd);
  if (startMin === null || endMin === null || startMin === endMin) {
    return { inQuietHours: false, resumeAtUtc: null };
  }

  const parts = getLocalDateTimeParts(nowUtc, timezone || "Europe/Istanbul");
  const currentMin = parts.hour * 60 + parts.minute;

  const crossesMidnight = startMin > endMin;
  const inQuietHours = crossesMidnight
    ? currentMin >= startMin || currentMin < endMin
    : currentMin >= startMin && currentMin < endMin;

  if (!inQuietHours) {
    return { inQuietHours: false, resumeAtUtc: null };
  }

  let minutesUntilResume: number;
  if (crossesMidnight) {
    if (currentMin >= startMin) {
      minutesUntilResume = 24 * 60 - currentMin + endMin;
    } else {
      minutesUntilResume = endMin - currentMin;
    }
  } else {
    minutesUntilResume = endMin - currentMin;
  }

  const secondsRemainder = parts.second;
  const resumeMs = nowUtc.getTime() + minutesUntilResume * 60 * 1000 - secondsRemainder * 1000;
  return {
    inQuietHours: true,
    resumeAtUtc: new Date(Math.max(nowUtc.getTime() + 60_000, resumeMs)),
  };
}

export interface NotificationPreferenceSnapshot {
  emailTransactional: boolean;
  smsTransactional: boolean;
  whatsappTransactional: boolean;
  emailReminders: boolean;
  smsReminders: boolean;
  whatsappReminders: boolean;
  emailMarketing: boolean;
  smsMarketing: boolean;
  whatsappMarketing: boolean;
  reminder24hEnabled: boolean;
  reminder2hEnabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
}

export const DEFAULT_USER_NOTIFICATION_PREFERENCES: NotificationPreferenceSnapshot = {
  emailTransactional: true,
  smsTransactional: true,
  whatsappTransactional: false,
  emailReminders: true,
  smsReminders: true,
  whatsappReminders: false,
  emailMarketing: false,
  smsMarketing: false,
  whatsappMarketing: false,
  reminder24hEnabled: true,
  reminder2hEnabled: true,
  quietHoursStart: null,
  quietHoursEnd: null,
};

export interface ConsentSnapshotRecord {
  channel: NotificationChannel;
  category: NotificationCategory;
  action: ConsentAction;
  recordedAt: Date;
}

export type DeliveryPolicyDecision =
  | { allowed: true }
  | {
      allowed: false;
      code:
        | "PREFERENCE_DISABLED"
        | "CONSENT_REQUIRED"
        | "WHATSAPP_TEMPLATE_UNAPPROVED"
        | "REMINDER_DISABLED";
      reason: string;
    };

export function hasActiveLegalConsent(
  consents: ReadonlyArray<ConsentSnapshotRecord>,
  channel: NotificationChannel,
  category: NotificationCategory
): boolean {
  const matching = consents
    .filter((c) => c.channel === channel && c.category === category)
    .sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime());
  return matching[0]?.action === ConsentAction.GRANTED;
}

/**
 * Kanal tercihleri, hatırlatma ayarları, WhatsApp şablon onayı ve KVKK/İYS yasal izinlerini değerlendirir.
 */
export function evaluateNotificationDeliveryPolicy(params: {
  type: NotificationType;
  channel: NotificationChannel;
  category: NotificationCategory;
  preferences: NotificationPreferenceSnapshot;
  consents: ReadonlyArray<ConsentSnapshotRecord>;
  templateApproved?: boolean;
  providerTemplateId?: string | null;
}): DeliveryPolicyDecision {
  // Uygulama içi (SYSTEM) bildirimleri her zaman kullanıcı panelinde görünür
  if (params.channel === NotificationChannel.SYSTEM) {
    return { allowed: true };
  }

  // Güvenlik / kimlik doğrulama mesajları kullanıcının talep ettiği doğrulama kanalından gönderilir
  if (MANDATORY_SECURITY_NOTIFICATION_TYPES.has(params.type)) {
    return { allowed: true };
  }

  // WhatsApp Business şablon zorunluluğu
  if (params.channel === NotificationChannel.WHATSAPP) {
    if (!params.templateApproved || !params.providerTemplateId?.trim()) {
      return {
        allowed: false,
        code: "WHATSAPP_TEMPLATE_UNAPPROVED",
        reason: "WhatsApp gönderimi için onaylanmış ve providerTemplateId tanımlı şablon zorunludur.",
      };
    }
  }

  // Hatırlatma türü özel anahtarı (24s / 2s)
  if (params.type === NotificationType.REMINDER_24H && !params.preferences.reminder24hEnabled) {
    return {
      allowed: false,
      code: "REMINDER_DISABLED",
      reason: "Kullanıcı maçtan 24 saat önce hatırlatma bildirimini kapatmış.",
    };
  }
  if (params.type === NotificationType.REMINDER_2H && !params.preferences.reminder2hEnabled) {
    return {
      allowed: false,
      code: "REMINDER_DISABLED",
      reason: "Kullanıcı maçtan 2 saat önce hatırlatma bildirimini kapatmış.",
    };
  }

  // Kanal + kategori tercih kontrolü
  let channelAllowedByPref = false;
  if (params.category === NotificationCategory.TRANSACTIONAL) {
    channelAllowedByPref =
      params.channel === NotificationChannel.EMAIL
        ? params.preferences.emailTransactional
        : params.channel === NotificationChannel.SMS
          ? params.preferences.smsTransactional
          : params.preferences.whatsappTransactional;
  } else if (params.category === NotificationCategory.REMINDER) {
    channelAllowedByPref =
      params.channel === NotificationChannel.EMAIL
        ? params.preferences.emailReminders
        : params.channel === NotificationChannel.SMS
          ? params.preferences.smsReminders
          : params.preferences.whatsappReminders;
  } else {
    channelAllowedByPref =
      params.channel === NotificationChannel.EMAIL
        ? params.preferences.emailMarketing
        : params.channel === NotificationChannel.SMS
          ? params.preferences.smsMarketing
          : params.preferences.whatsappMarketing;
  }

  if (!channelAllowedByPref) {
    return {
      allowed: false,
      code: "PREFERENCE_DISABLED",
      reason: `Kullanıcı ${NOTIFICATION_CHANNEL_LABELS[params.channel]} (${NOTIFICATION_CATEGORY_LABELS[params.category]}) bildirim tercihini kapatmış.`,
    };
  }

  // Pazarlama bildirimleri ve WhatsApp kanalı için açık rıza / İYS yasal izin kaydı zorunludur
  if (
    params.category === NotificationCategory.MARKETING ||
    params.channel === NotificationChannel.WHATSAPP
  ) {
    const consented = hasActiveLegalConsent(params.consents, params.channel, params.category);
    if (!consented) {
      return {
        allowed: false,
        code: "CONSENT_REQUIRED",
        reason: `${NOTIFICATION_CHANNEL_LABELS[params.channel]} (${NOTIFICATION_CATEGORY_LABELS[params.category]}) için aktif KVKK/İYS açık rıza kaydı bulunmuyor.`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Kesinleşmiş (CONFIRMED) rezervasyon için 24 saat ve 2 saat öncesi hatırlatma pencerelerini değerlendirir.
 */
export function evaluateDueMatchReminders(params: {
  status: BookingStatus;
  startTime: Date;
  nowUtc: Date;
}): Array<"REMINDER_24H" | "REMINDER_2H"> {
  if (params.status !== BookingStatus.CONFIRMED) {
    return [];
  }

  const diffMs = params.startTime.getTime() - params.nowUtc.getTime();
  if (diffMs <= 0) {
    return [];
  }

  const hoursUntilMatch = diffMs / (60 * 60 * 1000);
  const due: Array<"REMINDER_24H" | "REMINDER_2H"> = [];

  if (hoursUntilMatch <= 24 && hoursUntilMatch > 2) {
    due.push("REMINDER_24H");
  }
  if (hoursUntilMatch <= 2 && hoursUntilMatch > 0) {
    due.push("REMINDER_2H");
  }

  return due;
}

/**
 * Admin / denetim ekranlarında kimlik doğrulama OTP veya sıfırlama token'larının sızmasını önler.
 */
export function maskSensitiveNotificationBody(type: NotificationType, body: string): string {
  if (MANDATORY_SECURITY_NOTIFICATION_TYPES.has(type)) {
    return "[GİZLİ DOĞRULAMA / BAĞLANTI İÇERİĞİ GÜVENLİK GEREĞİ MASKELENDİ]";
  }
  return body;
}

export function maskRecipientForDisplay(channel: NotificationChannel, recipient: string): string {
  const trimmed = recipient.trim();
  if (channel === NotificationChannel.EMAIL) {
    const atIdx = trimmed.indexOf("@");
    if (atIdx <= 1) return "***";
    const local = trimmed.slice(0, atIdx);
    const domain = trimmed.slice(atIdx);
    return `${local.slice(0, 2)}***${domain}`;
  }
  if (trimmed.length <= 4) return "****";
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-2)}`;
}
