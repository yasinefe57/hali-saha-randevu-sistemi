"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";

type Channel = "EMAIL" | "PHONE";
type Step = "REQUEST" | "RESET" | "DONE";

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<Step>("REQUEST");
  const [channel, setChannel] = useState<Channel>("EMAIL");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialEmail = params.get("email");
    if (initialEmail) {
      setEmail(initialEmail);
    }
  }, []);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [devOtpCode, setDevOtpCode] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleRequestCode(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);
    setStatusMessage(null);
    setDevOtpCode(null);

    try {
      const body =
        channel === "PHONE"
          ? { channel: "PHONE", phone }
          : { channel: "EMAIL", email };

      const res = await fetch("/api/auth/password/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const payload = (await res.json()) as {
        data?: { devOtpCode?: string; message?: string };
        error?: { message?: string };
      };

      if (!res.ok) {
        setErrorMessage(payload.error?.message ?? "Kod gönderilemedi. Lütfen bilgileri kontrol edin.");
        return;
      }

      if (payload.data?.devOtpCode) {
        setDevOtpCode(payload.data.devOtpCode);
        setCode(payload.data.devOtpCode);
      }

      setStatusMessage(
        payload.data?.message ??
          "Doğrulama kodu gönderildi. Gelen 6 haneli kodu aşağıya girerek yeni parolanızı belirleyebilirsiniz."
      );
      setStep("RESET");
    } catch {
      setErrorMessage("Sunucuya bağlanırken bir hata oluştu.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (newPassword !== confirmPassword) {
      setErrorMessage("Girdiğiniz yeni parolalar birbiriyle eşleşmiyor.");
      return;
    }

    setLoading(true);
    try {
      const body =
        channel === "PHONE"
          ? { channel: "PHONE", phone, code, newPassword }
          : { channel: "EMAIL", email, code, newPassword };

      const res = await fetch("/api/auth/password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const payload = (await res.json()) as {
        data?: { message?: string };
        error?: { message?: string };
      };

      if (!res.ok) {
        setErrorMessage(payload.error?.message ?? "Parola güncellenemedi.");
        return;
      }

      setStatusMessage(
        payload.data?.message ?? "Parolanız başarıyla güncellendi. Yeni parolanızla giriş yapabilirsiniz."
      );
      setStep("DONE");
    } catch {
      setErrorMessage("Sunucuya bağlanırken bir hata oluştu.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-wrapper">
      <div className="glass-card">
        <div className="section-eyebrow">Hesap Güvenliği</div>
        <h1 style={{ margin: "0 0 0.4rem", fontSize: "1.65rem" }}>Şifremi Unuttum</h1>
        <p style={{ margin: "0 0 1.5rem", fontSize: "0.92rem", color: "var(--text-muted)" }}>
          Kayıtlı e-posta adresinize veya telefon numaranıza 6 haneli doğrulama kodu göndererek parolanızı yenileyebilirsiniz.
        </p>

        {errorMessage && (
          <div role="alert" className="alert-error">
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div role="status" className="alert-success">
            {statusMessage}
          </div>
        )}

        {step === "REQUEST" && (
          <form onSubmit={handleRequestCode} className="form-stack">
            <div className="form-field">
              <label htmlFor="reset-channel" className="form-label">
                Doğrulama Kanalı
              </label>
              <select
                id="reset-channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value as Channel)}
                style={{ width: "100%" }}
              >
                <option value="EMAIL">E-posta Adresime Kod Gönder</option>
                <option value="PHONE">Telefon Numarama SMS Kodu Gönder</option>
              </select>
            </div>

            {channel === "EMAIL" ? (
              <div className="form-field">
                <label htmlFor="reset-email" className="form-label">
                  Kayıtlı E-posta Adresi
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="ornek@eposta.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
            ) : (
              <div className="form-field">
                <label htmlFor="reset-phone" className="form-label">
                  Kayıtlı Telefon Numarası
                </label>
                <input
                  id="reset-phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  placeholder="0555 111 22 33"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary"
              style={{ width: "100%", marginTop: "0.25rem" }}
            >
              {loading ? "Kod gönderiliyor..." : "Doğrulama Kodu Gönder"}
            </button>
          </form>
        )}

        {step === "RESET" && (
          <form onSubmit={handleResetPassword} className="form-stack">
            {devOtpCode && (
              <div className="alert-info" style={{ fontSize: "0.88rem" }}>
                Geliştirme modu sıfırlama kodunuz: <strong>{devOtpCode}</strong>
              </div>
            )}

            <div className="form-field">
              <label htmlFor="otp-code" className="form-label">
                6 Haneli Doğrulama Kodu
              </label>
              <input
                id="otp-code"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                style={{ width: "100%", letterSpacing: 6, textAlign: "center", fontSize: "1.1rem" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="new-password" className="form-label">
                Yeni Parola
              </label>
              <input
                id="new-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="En az 8 karakter, büyük/küçük harf ve rakam"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="confirm-password" className="form-label">
                Yeni Parola (Tekrar)
              </label>
              <input
                id="confirm-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="Yeni parolanızı tekrar girin"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary"
              style={{ width: "100%", marginTop: "0.25rem" }}
            >
              {loading ? "Parola güncelleniyor..." : "Parolamı Güncelle"}
            </button>

            <button
              type="button"
              disabled={loading}
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setStep("REQUEST");
                setErrorMessage(null);
                setStatusMessage(null);
                setDevOtpCode(null);
              }}
            >
              Farklı e-posta veya telefon dene
            </button>
          </form>
        )}

        {step === "DONE" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginTop: "0.5rem" }}>
            <Link href="/giris" className="btn btn-primary" style={{ width: "100%", textAlign: "center" }}>
              Müşteri Girişine Git
            </Link>
            <Link href="/isletme/giris" className="btn btn-secondary" style={{ width: "100%", textAlign: "center" }}>
              İşletme Girişine Git
            </Link>
          </div>
        )}

        <p style={{ marginTop: "1.25rem", marginBottom: 0, fontSize: "0.9rem", textAlign: "center", color: "var(--text-muted)" }}>
          Parolanızı hatırladınız mı? <Link href="/giris">Giriş Yap</Link>
        </p>
      </div>
    </main>
  );
}
