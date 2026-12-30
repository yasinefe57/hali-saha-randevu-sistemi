"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

export default function CustomerRegisterPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [verificationChannel, setVerificationChannel] = useState<"EMAIL" | "PHONE">("EMAIL");
  const [kvkkConsent, setKvkkConsent] = useState(false);

  const [registeredUserId, setRegisteredUserId] = useState<string | null>(null);
  const [devOtpCode, setDevOtpCode] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          password,
          kvkkConsent,
          verificationChannel,
        }),
      });
      const payload = (await res.json()) as {
        data?: { userId?: string; devOtpCode?: string; message?: string };
        error?: { message?: string };
      };

      if (!res.ok || !payload.data?.userId) {
        setError(payload.error?.message ?? "Kayıt işlemi başarısız oldu.");
        return;
      }

      setRegisteredUserId(payload.data.userId);
      if (payload.data.devOtpCode) {
        setDevOtpCode(payload.data.devOtpCode);
        setOtpCode(payload.data.devOtpCode);
      }
      setMessage(payload.data.message ?? "Doğrulama kodu gönderildi.");
    } catch {
      setError("Sunucu bağlantı hatası. Lütfen tekrar deneyin.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    if (!registeredUserId) return;
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: registeredUserId,
          channel: verificationChannel,
          code: otpCode,
        }),
      });
      const payload = (await res.json()) as { error?: { message?: string } };

      if (!res.ok) {
        setError(payload.error?.message ?? "Doğrulama başarısız.");
        return;
      }

      setMessage("Hesabınız doğrulandı! Artık müşteri girişi yapabilirsiniz.");
    } catch {
      setError("Doğrulama sırasında bağlantı hatası oluştu.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-wrapper">
      <div className="glass-card" style={{ maxWidth: 500 }}>
        <div className="section-eyebrow">Müşteri / Oyuncu Üyeliği</div>
        <h1 style={{ margin: "0 0 0.4rem", fontSize: "1.65rem" }}>Üye Ol</h1>
        <p style={{ margin: "0 0 1.35rem", fontSize: "0.92rem", color: "var(--text-muted)" }}>
          Hızlı rezervasyon, kadro kurma ve bekleme listesi fırsatları için oyuncu hesabı oluştur.
        </p>

        {error && (
          <div role="alert" className="alert-error">
            {error}
          </div>
        )}

        {message && (
          <div role="status" className="alert-success">
            {message}
          </div>
        )}

        {!registeredUserId ? (
          <form onSubmit={handleRegister} className="form-stack">
            <div className="form-field">
              <label htmlFor="fullName" className="form-label">
                Ad Soyad
              </label>
              <input
                id="fullName"
                type="text"
                required
                minLength={2}
                placeholder="Ahmet Yılmaz"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="email" className="form-label">
                E-posta
              </label>
              <input
                id="email"
                type="email"
                required
                placeholder="ahmet@ornek.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="phone" className="form-label">
                Telefon (TR)
              </label>
              <input
                id="phone"
                type="tel"
                required
                placeholder="05551234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="password" className="form-label">
                Parola (En az 8 karakter, büyük/küçük harf ve rakam)
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={8}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="channel" className="form-label">
                Doğrulama Kanalı
              </label>
              <select
                id="channel"
                value={verificationChannel}
                onChange={(e) => setVerificationChannel(e.target.value as "EMAIL" | "PHONE")}
                style={{ width: "100%" }}
              >
                <option value="EMAIL">E-posta ile doğrula</option>
                <option value="PHONE">SMS (Telefon) ile doğrula</option>
              </select>
            </div>

            <label style={{ display: "flex", gap: "0.55rem", alignItems: "flex-start", fontSize: "0.86rem", color: "var(--text-muted)" }}>
              <input
                type="checkbox"
                checked={kvkkConsent}
                onChange={(e) => setKvkkConsent(e.target.checked)}
                required
                style={{ marginTop: "0.2rem" }}
              />
              <span>KVKK Aydınlatma Metni ve Kullanıcı Sözleşmesi&apos;ni onaylıyorum.</span>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary"
              style={{ width: "100%", marginTop: "0.25rem" }}
            >
              {loading ? "Kaydediliyor..." : "Müşteri Hesabı Oluştur"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="form-stack">
            {devOtpCode && (
              <div className="alert-success" style={{ fontSize: "0.86rem" }}>
                Geliştirme modu doğrulama kodunuz: <strong>{devOtpCode}</strong>
              </div>
            )}

            <div className="form-field">
              <label htmlFor="otpCode" className="form-label">
                6 Haneli Doğrulama Kodu
              </label>
              <input
                id="otpCode"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                placeholder="123456"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                style={{ width: "100%", letterSpacing: 6, textAlign: "center", fontSize: "1.1rem" }}
              />
            </div>

            <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: "100%" }}>
              {loading ? "Doğrulanıyor..." : "Kodu Onayla"}
            </button>

            <Link href="/giris" className="btn btn-secondary" style={{ width: "100%", textAlign: "center" }}>
              Müşteri Girişine Git
            </Link>
          </form>
        )}

        <p style={{ marginTop: "1.25rem", marginBottom: 0, fontSize: "0.9rem", textAlign: "center", color: "var(--text-muted)" }}>
          Zaten müşteri hesabınız var mı? <Link href="/giris">Giriş Yap</Link>
        </p>

        <div
          style={{
            marginTop: "1.25rem",
            paddingTop: "1rem",
            borderTop: "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
            textAlign: "center",
            fontSize: "0.85rem",
            color: "var(--text-muted)",
          }}
        >
          <div style={{ marginBottom: "0.45rem" }}>Halı saha tesisi mi ekleyeceksiniz?</div>
          <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap" }}>
            <Link href="/isletme/kayit" className="btn btn-secondary btn-sm">
              Yeni İşletme Hesabı Oluştur
            </Link>
            <Link href="/isletme/giris" className="btn btn-ghost btn-sm">
              İşletme Girişi
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
