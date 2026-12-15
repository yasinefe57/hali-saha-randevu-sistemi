"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const payload = (await res.json()) as {
        data?: { status?: string; challengeToken?: string; message?: string };
        error?: { message?: string };
      };

      if (!res.ok) {
        setErrorMessage(payload.error?.message ?? "Giriş yapılamadı.");
        return;
      }

      if (payload.data?.status === "MFA_REQUIRED" && payload.data.challengeToken) {
        setChallengeToken(payload.data.challengeToken);
        setStatusMessage("İki aşamalı doğrulama (MFA) kodunuzu giriniz.");
        return;
      }

      setStatusMessage("Giriş başarılı! Hesabınıza yönlendiriliyorsunuz...");
      window.location.href = "/hesabim/oturumlar";
    } catch {
      setErrorMessage("Sunucuya bağlanırken bir hata oluştu.");
    } finally {
      setLoading(false);
    }
  }

  async function handleMfaSubmit(e: FormEvent) {
    e.preventDefault();
    if (!challengeToken) return;
    setLoading(true);
    setErrorMessage(null);

    try {
      const res = await fetch("/api/auth/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeToken, code: mfaCode }),
      });
      const payload = (await res.json()) as { error?: { message?: string } };

      if (!res.ok) {
        setErrorMessage(payload.error?.message ?? "Doğrulama kodu geçersiz.");
        return;
      }

      setStatusMessage("MFA doğrulandı, oturum açıldı!");
      window.location.href = "/hesabim/oturumlar";
    } catch {
      setErrorMessage("Sunucuya bağlanırken bir hata oluştu.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ maxWidth: 420, margin: "3rem auto", padding: "1.5rem", fontFamily: "sans-serif" }}>
      <h1>Giriş Yap</h1>

      {errorMessage && (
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
          {errorMessage}
        </div>
      )}

      {statusMessage && (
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
          {statusMessage}
        </div>
      )}

      {!challengeToken ? (
        <form onSubmit={handleLoginSubmit} style={{ display: "grid", gap: "1rem" }}>
          <div>
            <label htmlFor="email" style={{ display: "block", marginBottom: 4 }}>
              E-posta Adresi
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ width: "100%", padding: "0.5rem" }}
            />
          </div>

          <div>
            <label htmlFor="password" style={{ display: "block", marginBottom: 4 }}>
              Parola
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ width: "100%", padding: "0.5rem" }}
            />
          </div>

          <button type="submit" disabled={loading} style={{ padding: "0.65rem", cursor: "pointer" }}>
            {loading ? "Kontrol ediliyor..." : "Giriş Yap"}
          </button>
        </form>
      ) : (
        <form onSubmit={handleMfaSubmit} style={{ display: "grid", gap: "1rem" }}>
          <div>
            <label htmlFor="mfaCode" style={{ display: "block", marginBottom: 4 }}>
              6 Haneli Authenticator Kodu
            </label>
            <input
              id="mfaCode"
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              required
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              style={{ width: "100%", padding: "0.5rem", letterSpacing: 4 }}
            />
          </div>

          <button type="submit" disabled={loading} style={{ padding: "0.65rem", cursor: "pointer" }}>
            {loading ? "Doğrulanıyor..." : "Doğrula ve Devam Et"}
          </button>
        </form>
      )}

      <p style={{ marginTop: "1rem", fontSize: "0.9rem" }}>
        Hesabınız yok mu? <Link href="/kayit">Üye Ol</Link>
      </p>
    </main>
  );
}

