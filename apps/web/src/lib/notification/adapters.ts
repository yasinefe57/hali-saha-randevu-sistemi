import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { NotificationChannel, NotificationType } from "@halisaha/database";

export interface NotificationDeliveryPayload {
  outboxId: string;
  channel: NotificationChannel;
  type: NotificationType;
  recipient: string;
  subject: string | null;
  body: string;
  providerTemplateId: string | null;
  templateVariables?: Record<string, string> | undefined;
  dedupeKey: string;
}

export interface NotificationProviderResult {
  provider: string;
  providerMessageId: string;
  sentAt: Date;
}

export class NotificationProviderError extends Error {
  public readonly code: string;
  public readonly isRetryable: boolean;

  constructor(code: string, message: string, isRetryable: boolean) {
    super(message);
    this.name = "NotificationProviderError";
    this.code = code;
    this.isRetryable = isRetryable;
  }
}

export interface NotificationChannelAdapter {
  readonly channel: NotificationChannel;
  readonly providerName: string;
  send(payload: NotificationDeliveryPayload): Promise<NotificationProviderResult>;
}

export interface RecordedMockDelivery {
  outboxId: string;
  channel: NotificationChannel;
  type: NotificationType;
  recipient: string;
  subject: string | null;
  body: string;
  providerTemplateId: string | null;
  dedupeKey: string;
  providerMessageId: string;
  sentAt: Date;
}

// -----------------------------------------------------------------------------
// 1. E-POSTA SAĞLAYICILARI (MOCK / SMTP / RESEND)
// -----------------------------------------------------------------------------

export class MockEmailAdapter implements NotificationChannelAdapter {
  public readonly channel = NotificationChannel.EMAIL;
  public readonly providerName = "mock-email";
  public readonly sentMessages: RecordedMockDelivery[] = [];
  private simulatedFailure: { code: string; message: string; isRetryable: boolean } | null = null;

  public setSimulatedFailure(
    failure: { code: string; message: string; isRetryable: boolean } | null
  ): void {
    this.simulatedFailure = failure;
  }

  public clear(): void {
    this.sentMessages.length = 0;
  }

  async send(payload: NotificationDeliveryPayload): Promise<NotificationProviderResult> {
    if (this.simulatedFailure) {
      throw new NotificationProviderError(
        this.simulatedFailure.code,
        this.simulatedFailure.message,
        this.simulatedFailure.isRetryable
      );
    }

    if (!payload.recipient.includes("@")) {
      throw new NotificationProviderError(
        "INVALID_EMAIL_RECIPIENT",
        "Geçersiz e-posta alıcısı.",
        false
      );
    }

    const now = new Date();
    const providerMessageId = `mock_email_${crypto.randomBytes(6).toString("hex")}`;
    this.sentMessages.push({
      outboxId: payload.outboxId,
      channel: payload.channel,
      type: payload.type,
      recipient: payload.recipient,
      subject: payload.subject,
      body: payload.body,
      providerTemplateId: payload.providerTemplateId,
      dedupeKey: payload.dedupeKey,
      providerMessageId,
      sentAt: now,
    });

    return {
      provider: this.providerName,
      providerMessageId,
      sentAt: now,
    };
  }
}

function encodeSmtpHeaderUtf8(value: string): string {
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

/**
 * Harici npm bağımlılığı gerektirmeyen hafif SMTP istemcisi (Mailpit/MailHog & standart SMTP).
 */
export class SmtpEmailAdapter implements NotificationChannelAdapter {
  public readonly channel = NotificationChannel.EMAIL;
  public readonly providerName = "smtp";

  private getConfig() {
    const host = process.env["SMTP_HOST"]?.trim() || "localhost";
    const port = Number(process.env["SMTP_PORT"] ?? "1025");
    const user = process.env["SMTP_USER"]?.trim() || "";
    const pass = process.env["SMTP_PASS"]?.trim() || "";
    const from = process.env["SMTP_FROM"]?.trim() || "noreply@halisaha.local";
    const secure = process.env["SMTP_SECURE"] === "true" || port === 465;
    return { host, port, user, pass, from, secure };
  }

  async send(payload: NotificationDeliveryPayload): Promise<NotificationProviderResult> {
    const cfg = this.getConfig();
    if (!payload.recipient.includes("@")) {
      throw new NotificationProviderError(
        "INVALID_EMAIL_RECIPIENT",
        "Geçersiz e-posta adresi.",
        false
      );
    }

    const messageId = `<${crypto.randomUUID()}@halisaha.local>`;
    const subject = payload.subject?.trim() || "Halı Saha Randevu Bildirimi";
    const rawMime = [
      `From: ${cfg.from}`,
      `To: ${payload.recipient}`,
      `Subject: ${encodeSmtpHeaderUtf8(subject)}`,
      `Message-ID: ${messageId}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/plain; charset=UTF-8`,
      `Content-Transfer-Encoding: 8bit`,
      "",
      payload.body.replace(/\r?\n/g, "\r\n").replace(/^\./gm, ".."),
      ".",
    ].join("\r\n");

    await new Promise<void>((resolve, reject) => {
      const socket: net.Socket | tls.TLSSocket = cfg.secure
        ? tls.connect({ host: cfg.host, port: cfg.port, timeout: 8000 })
        : net.createConnection({ host: cfg.host, port: cfg.port });

      let buffer = "";
      let step = 0;
      let settled = false;

      const fail = (code: string, message: string, retryable = true) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(new NotificationProviderError(code, message, retryable));
      };

      const sendLine = (line: string) => {
        socket.write(`${line}\r\n`);
      };

      socket.setTimeout(8000);
      socket.on("timeout", () => fail("SMTP_TIMEOUT", "SMTP sunucusu zaman aşımına uğradı.", true));
      socket.on("error", (err) =>
        fail("SMTP_CONNECTION_ERROR", `SMTP bağlantı hatası: ${err.message}`, true)
      );

      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        const lines = buffer.split("\r\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line || /^\d{3}-/.test(line)) continue;
          const code = Number(line.slice(0, 3));
          if (!Number.isFinite(code)) continue;

          if (code >= 500) {
            fail("SMTP_PERMANENT_ERROR", `SMTP kalıcı hata (${code}): ${line}`, false);
            return;
          }
          if (code >= 400) {
            fail("SMTP_TRANSIENT_ERROR", `SMTP geçici hata (${code}): ${line}`, true);
            return;
          }

          if (step === 0 && code === 220) {
            step = 1;
            sendLine("EHLO halisaha.local");
          } else if (step === 1 && code === 250) {
            if (cfg.user && cfg.pass && cfg.host !== "localhost") {
              step = 2;
              const authToken = Buffer.from(`\0${cfg.user}\0${cfg.pass}`, "utf8").toString(
                "base64"
              );
              sendLine(`AUTH PLAIN ${authToken}`);
            } else {
              step = 3;
              sendLine(`MAIL FROM:<${cfg.from}>`);
            }
          } else if (step === 2 && code === 235) {
            step = 3;
            sendLine(`MAIL FROM:<${cfg.from}>`);
          } else if (step === 3 && code === 250) {
            step = 4;
            sendLine(`RCPT TO:<${payload.recipient}>`);
          } else if (step === 4 && code === 250) {
            step = 5;
            sendLine("DATA");
          } else if (step === 5 && code === 354) {
            step = 6;
            socket.write(`${rawMime}\r\n`);
          } else if (step === 6 && code === 250) {
            step = 7;
            sendLine("QUIT");
            if (!settled) {
              settled = true;
              socket.end();
              resolve();
            }
          }
        }
      });
    });

    return {
      provider: this.providerName,
      providerMessageId: messageId,
      sentAt: new Date(),
    };
  }
}

export class ResendEmailAdapter implements NotificationChannelAdapter {
  public readonly channel = NotificationChannel.EMAIL;
  public readonly providerName = "resend";

  async send(payload: NotificationDeliveryPayload): Promise<NotificationProviderResult> {
    const apiKey = process.env["RESEND_API_KEY"]?.trim();
    const from = process.env["SMTP_FROM"]?.trim() || "noreply@halisaha.local";
    if (!apiKey) {
      throw new NotificationProviderError(
        "PROVIDER_NOT_CONFIGURED",
        "RESEND_API_KEY tanımlı değil.",
        true
      );
    }

    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [payload.recipient],
          subject: payload.subject ?? "Halı Saha Bildirimi",
          text: payload.body,
        }),
      });
    } catch (err) {
      throw new NotificationProviderError(
        "RESEND_NETWORK_ERROR",
        err instanceof Error ? err.message : "Resend bağlantı hatası.",
        true
      );
    }

    if (!response.ok) {
      const retryable = response.status >= 500 || response.status === 429;
      throw new NotificationProviderError(
        `RESEND_HTTP_${response.status}`,
        `Resend API hatası (${response.status}).`,
        retryable
      );
    }

    const json = (await response.json()) as { id?: string };
    return {
      provider: this.providerName,
      providerMessageId: json.id ?? `resend_${crypto.randomUUID()}`,
      sentAt: new Date(),
    };
  }
}

// -----------------------------------------------------------------------------
// 2. SMS SAĞLAYICILARI (MOCK / NETGSM / TWILIO)
// -----------------------------------------------------------------------------

export class MockSmsAdapter implements NotificationChannelAdapter {
  public readonly channel = NotificationChannel.SMS;
  public readonly providerName = "mock-sms";
  public readonly sentMessages: RecordedMockDelivery[] = [];
  private simulatedFailure: { code: string; message: string; isRetryable: boolean } | null = null;

  public setSimulatedFailure(
    failure: { code: string; message: string; isRetryable: boolean } | null
  ): void {
    this.simulatedFailure = failure;
  }

  public clear(): void {
    this.sentMessages.length = 0;
  }

  async send(payload: NotificationDeliveryPayload): Promise<NotificationProviderResult> {
    if (this.simulatedFailure) {
      throw new NotificationProviderError(
        this.simulatedFailure.code,
        this.simulatedFailure.message,
        this.simulatedFailure.isRetryable
      );
    }

    if (!/^\+?[0-9]{10,15}$/.test(payload.recipient.replace(/[\s()-]/g, ""))) {
      throw new NotificationProviderError(
        "INVALID_SMS_RECIPIENT",
        "Geçersiz SMS telefon numarası.",
        false
      );
    }

    const now = new Date();
    const providerMessageId = `mock_sms_${crypto.randomBytes(6).toString("hex")}`;
    this.sentMessages.push({
      outboxId: payload.outboxId,
      channel: payload.channel,
      type: payload.type,
      recipient: payload.recipient,
      subject: payload.subject,
      body: payload.body,
      providerTemplateId: payload.providerTemplateId,
      dedupeKey: payload.dedupeKey,
      providerMessageId,
      sentAt: now,
    });

    return {
      provider: this.providerName,
      providerMessageId,
      sentAt: now,
    };
  }
}

export class NetgsmSmsAdapter implements NotificationChannelAdapter {
  public readonly channel = NotificationChannel.SMS;
  public readonly providerName = "netgsm";

  async send(payload: NotificationDeliveryPayload): Promise<NotificationProviderResult> {
    const usercode = process.env["NETGSM_USERCODE"]?.trim();
    const password = process.env["NETGSM_PASSWORD"]?.trim();
    const msgheader = process.env["NETGSM_MSGHEADER"]?.trim();

    if (!usercode || !password || !msgheader) {
      throw new NotificationProviderError(
        "NETGSM_NOT_CONFIGURED",
        "Netgsm SMS kimlik bilgileri tanımlı değil.",
        true
      );
    }

    let response: Response;
    try {
      response = await fetch("https://api.netgsm.com.tr/sms/send/get", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          usercode,
          password,
          gsmno: payload.recipient.replace(/^\+/, ""),
          message: payload.body,
          msgheader,
        }),
      });
    } catch (err) {
      throw new NotificationProviderError(
        "NETGSM_NETWORK_ERROR",
        err instanceof Error ? err.message : "Netgsm ağ hatası.",
        true
      );
    }

    const text = (await response.text()).trim();
    if (!response.ok || (!text.startsWith("00") && !text.startsWith("01") && !text.startsWith("02"))) {
      const retryable = response.status >= 500 || text.startsWith("70");
      throw new NotificationProviderError(
        "NETGSM_SEND_FAILED",
        `Netgsm gönderim hatası: ${text || response.status}`,
        retryable
      );
    }

    const parts = text.split(/\s+/);
    return {
      provider: this.providerName,
      providerMessageId: parts[1] ?? `netgsm_${crypto.randomUUID()}`,
      sentAt: new Date(),
    };
  }
}

export class TwilioSmsAdapter implements NotificationChannelAdapter {
  public readonly channel = NotificationChannel.SMS;
  public readonly providerName = "twilio";

  async send(payload: NotificationDeliveryPayload): Promise<NotificationProviderResult> {
    const accountSid = process.env["TWILIO_ACCOUNT_SID"]?.trim();
    const authToken = process.env["TWILIO_AUTH_TOKEN"]?.trim();
    const fromNumber = process.env["TWILIO_FROM_NUMBER"]?.trim();

    if (!accountSid || !authToken || !fromNumber) {
      throw new NotificationProviderError(
        "TWILIO_NOT_CONFIGURED",
        "Twilio SMS kimlik bilgileri tanımlı değil.",
        true
      );
    }

    const auth = Buffer.from(`${accountSid}:${authToken}`, "utf8").toString("base64");
    let response: Response;
    try {
      response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            To: payload.recipient,
            From: fromNumber,
            Body: payload.body,
          }),
        }
      );
    } catch (err) {
      throw new NotificationProviderError(
        "TWILIO_NETWORK_ERROR",
        err instanceof Error ? err.message : "Twilio ağ hatası.",
        true
      );
    }

    if (!response.ok) {
      const retryable = response.status >= 500 || response.status === 429;
      throw new NotificationProviderError(
        `TWILIO_HTTP_${response.status}`,
        `Twilio API hatası (${response.status}).`,
        retryable
      );
    }

    const json = (await response.json()) as { sid?: string };
    return {
      provider: this.providerName,
      providerMessageId: json.sid ?? `twilio_${crypto.randomUUID()}`,
      sentAt: new Date(),
    };
  }
}

// -----------------------------------------------------------------------------
// 3. WHATSAPP SAĞLAYICILARI (MOCK / META CLOUD API — ŞABLON ZORUNLULUĞU İLE)
// -----------------------------------------------------------------------------

export class MockWhatsAppAdapter implements NotificationChannelAdapter {
  public readonly channel = NotificationChannel.WHATSAPP;
  public readonly providerName = "mock-whatsapp";
  public readonly sentMessages: RecordedMockDelivery[] = [];
  private simulatedFailure: { code: string; message: string; isRetryable: boolean } | null = null;

  public setSimulatedFailure(
    failure: { code: string; message: string; isRetryable: boolean } | null
  ): void {
    this.simulatedFailure = failure;
  }

  public clear(): void {
    this.sentMessages.length = 0;
  }

  async send(payload: NotificationDeliveryPayload): Promise<NotificationProviderResult> {
    if (this.simulatedFailure) {
      throw new NotificationProviderError(
        this.simulatedFailure.code,
        this.simulatedFailure.message,
        this.simulatedFailure.isRetryable
      );
    }

    if (!payload.providerTemplateId || payload.providerTemplateId.trim() === "") {
      throw new NotificationProviderError(
        "WHATSAPP_TEMPLATE_REQUIRED",
        "WhatsApp gönderimi için onaylı providerTemplateId zorunludur.",
        false
      );
    }

    const now = new Date();
    const providerMessageId = `mock_wa_${crypto.randomBytes(6).toString("hex")}`;
    this.sentMessages.push({
      outboxId: payload.outboxId,
      channel: payload.channel,
      type: payload.type,
      recipient: payload.recipient,
      subject: payload.subject,
      body: payload.body,
      providerTemplateId: payload.providerTemplateId,
      dedupeKey: payload.dedupeKey,
      providerMessageId,
      sentAt: now,
    });

    return {
      provider: this.providerName,
      providerMessageId,
      sentAt: now,
    };
  }
}

export class MetaWhatsAppAdapter implements NotificationChannelAdapter {
  public readonly channel = NotificationChannel.WHATSAPP;
  public readonly providerName = "meta-whatsapp";

  async send(payload: NotificationDeliveryPayload): Promise<NotificationProviderResult> {
    const token = process.env["WHATSAPP_ACCESS_TOKEN"]?.trim();
    const phoneNumberId = process.env["WHATSAPP_PHONE_NUMBER_ID"]?.trim();

    if (!token || !phoneNumberId) {
      throw new NotificationProviderError(
        "WHATSAPP_NOT_CONFIGURED",
        "Meta WhatsApp Cloud API kimlik bilgileri tanımlı değil.",
        true
      );
    }

    if (!payload.providerTemplateId) {
      throw new NotificationProviderError(
        "WHATSAPP_TEMPLATE_REQUIRED",
        "WhatsApp Business API yalnızca onaylı şablon kimliği ile mesaj gönderir.",
        false
      );
    }

    let response: Response;
    try {
      response = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: payload.recipient.replace(/^\+/, ""),
            type: "template",
            template: {
              name: payload.providerTemplateId,
              language: { code: "tr" },
            },
          }),
        }
      );
    } catch (err) {
      throw new NotificationProviderError(
        "WHATSAPP_NETWORK_ERROR",
        err instanceof Error ? err.message : "WhatsApp API bağlantı hatası.",
        true
      );
    }

    if (!response.ok) {
      const retryable = response.status >= 500 || response.status === 429;
      throw new NotificationProviderError(
        `WHATSAPP_HTTP_${response.status}`,
        `WhatsApp API hatası (${response.status}).`,
        retryable
      );
    }

    const json = (await response.json()) as { messages?: Array<{ id?: string }> };
    return {
      provider: this.providerName,
      providerMessageId: json.messages?.[0]?.id ?? `wa_${crypto.randomUUID()}`,
      sentAt: new Date(),
    };
  }
}

// -----------------------------------------------------------------------------
// 4. SAĞLAYICI KAYIT DEFTERİ (ADAPTER REGISTRY)
// -----------------------------------------------------------------------------

export class NotificationAdapterRegistry {
  private readonly adapters: Map<NotificationChannel, NotificationChannelAdapter>;

  constructor(overrides?: {
    email?: NotificationChannelAdapter | undefined;
    sms?: NotificationChannelAdapter | undefined;
    whatsapp?: NotificationChannelAdapter | undefined;
  }) {
    this.adapters = new Map();
    this.adapters.set(
      NotificationChannel.EMAIL,
      overrides?.email ?? NotificationAdapterRegistry.resolveEmailAdapterFromEnv()
    );
    this.adapters.set(
      NotificationChannel.SMS,
      overrides?.sms ?? NotificationAdapterRegistry.resolveSmsAdapterFromEnv()
    );
    this.adapters.set(
      NotificationChannel.WHATSAPP,
      overrides?.whatsapp ?? NotificationAdapterRegistry.resolveWhatsAppAdapterFromEnv()
    );
  }

  private static resolveEmailAdapterFromEnv(): NotificationChannelAdapter {
    const provider = process.env["EMAIL_PROVIDER"]?.trim().toLowerCase() ?? "mock";
    if (provider === "resend") return new ResendEmailAdapter();
    if (provider === "smtp") return new SmtpEmailAdapter();
    return new MockEmailAdapter();
  }

  private static resolveSmsAdapterFromEnv(): NotificationChannelAdapter {
    const provider = process.env["SMS_PROVIDER"]?.trim().toLowerCase() ?? "mock";
    if (provider === "netgsm") return new NetgsmSmsAdapter();
    if (provider === "twilio") return new TwilioSmsAdapter();
    return new MockSmsAdapter();
  }

  private static resolveWhatsAppAdapterFromEnv(): NotificationChannelAdapter {
    const provider = process.env["WHATSAPP_PROVIDER"]?.trim().toLowerCase() ?? "mock";
    if (provider === "meta") return new MetaWhatsAppAdapter();
    return new MockWhatsAppAdapter();
  }

  public get(channel: NotificationChannel): NotificationChannelAdapter | null {
    return this.adapters.get(channel) ?? null;
  }
}
