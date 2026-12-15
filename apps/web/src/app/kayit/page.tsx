"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

export default function RegisterPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [verificationChannel, setVerificationChannel] = useState<"EMAIL" | "PHONE">("EMAIL");
  const [kvkkConsent, setKvkkConsent] = useState(false);

  const [registeredUserId, setRegisteredUserId] = useState<string | null>(null);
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
        data?: { userId?: string; message?: string };
        error?: { message?: string };
      };

      if (!res.ok || !payload.data?.userId) {
        setError(payload.error?.message ?? "Kayıt işlemi başarısız oldu.");
        return;
      }

      setRegisteredUserId(payload.data.userId);
      setMessage(payload.data.message ?? "Doğrulama kodu gönderildi.");
    } catch {
      setError("Sunucu bağlantı hatası.");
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

      setMessage("Hesabınız doğrulandı! Giriş sayfasına geçebilirsiniz.");
    } catch {
      setError("Sunucu bağlantı hatası.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ maxWidth: 460, margin: "3rem auto", padding: "1.5rem", fontFamily: "sans-serif" }}>
      <h1>Müşteri Kaydı</h1>

      {error && (
        <div
          role="alert"
          style={{
            background: "#fee2e2",
            color: "#991b1b",
            padding: "0.75rem",
            borderRadius: 6,
            marginBottom: "1rem",
          }}
        >
          {error}
        </div>
      )}

      {message && (
        <div
          role="status"
          style={{
            background: "#dcfce7",
            color: "#166534",
            padding: "0.75rem",
            borderRadius: 6,
            marginBottom: "1rem",
          }}
        >
          {message}
        </div>
      )}

      {!registeredUserId ? (
        <form onSubmit={handleRegister} style={{ display: "grid", gap: "0.9rem" }}>
          <div>
            <label htmlFor="fullName" style={{ display: "block", marginBottom: 4 }}>
              Ad Soyad
            </label>
            <input
              id="fullName"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              style={{ width: "100%", padding: "0.5rem" }}
            />
          </div>

          <div>
            <label htmlFor="regEmail" style={{ display: "block", marginBottom: 4 }}>
              E-posta
            </label>
            <input
              id="regEmail"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ width: "100%", padding: "0.5rem" }}
            />
          </div>

          <div>
            <label htmlFor="phone" style={{ display: "block", marginBottom: 4 }}>
              Cep Telefonu (05XX XXX XX XX)
            </label>
            <input
              id="phone"
              type="tel"
              required
              placeholder="+905551112233"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              style={{ width: "100%", padding: "0.5rem" }}
            />
          </div>

          <div>
            <label htmlFor="regPassword" style={{ display: "block", marginBottom: 4 }}>
              Parola (En az 8 karakter, büyük/küçük harf ve rakam)
            </label>
            <input
              id="regPassword"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ width: "100%", padding: "0.5rem" }}
            />
          </div>

          <div>
            <label htmlFor="channel" style={{ display: "block", marginBottom: 4 }}>
              Doğrulama Yöntemi
            </label>
            <select
              id="channel"
              value={verificationChannel}
              onChange={(e) => setVerificationChannel(e.target.value === "PHONE" ? "PHONE" : "EMAIL")}
              style={{ width: "100%", padding: "0.5rem" }}
            >
              <option value="EMAIL">E-posta ile Doğrula</option>
              <option value="PHONE">SMS / Telefon ile Doğrula</option>
            </select>
          </div>

          <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", fontSize: "0.9rem" }}>
            <input
              type="checkbox"
              checked={kvkkConsent}
              onChange={(e) => setKvkkConsent(e.target.checked)}
              required
            />
            <span>KVKK Aydınlatma Metnini okudum ve kişisel verilerimin işlenmesini onaylıyorum.</span>
          </label>

          <button type="submit" disabled={loading} style={{ padding: "0.65rem", cursor: "pointer" }}>
            {loading ? "Kaydediliyor..." : "Kayıt Ol"}
          </button>
        </form>
      ) : (
        <form onSubmit={handleVerify} style={{ display: "grid", gap: "1rem" }}>
          <div>
            <label htmlFor="otp" style={{ display: "block", marginBottom: 4 }}>
              6 Haneli Doğrulama Kodu
            </label>
            <input
              id="otp"
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              style={{ width: "100%", padding: "0.5rem" }}
            />
          </div>
          <button type="submit" disabled={loading} style={{ padding: "0.65rem", cursor: "pointer" }}>
            {loading ? "Onaylanıyor..." : "Hesabı Doğrula"}
          </button>
        </form>
      )}

      <p style={{ marginTop: "1rem", fontSize: "0.9rem" }}>
        Zaten üye misiniz? <Link href="/giris">Giriş Yap</Link>
      </p>
    </main>
  );
}

