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
    <main className="auth-wrapper">
      <div className="glass-card">
        <div className="section-eyebrow">Oyuncu & İşletme Girişi</div>
        <h1 style={{ margin: "0 0 0.4rem", fontSize: "1.65rem" }}>Giriş Yap</h1>
        <p style={{ margin: "0 0 1.5rem", fontSize: "0.92rem", color: "var(--text-muted)" }}>
          Rezervasyonlarını ve saha operasyonlarını yönetmek için oturum aç.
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

        {!challengeToken ? (
          <form onSubmit={handleLoginSubmit} className="form-stack">
            <div className="form-field">
              <label htmlFor="email" className="form-label">
                E-posta Adresi
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                placeholder="ornek@halisaha.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="password" className="form-label">
                Parola
              </label>
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: "100%", marginTop: "0.25rem" }}>
              {loading ? "Kontrol ediliyor..." : "Giriş Yap"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleMfaSubmit} className="form-stack">
            <div className="form-field">
              <label htmlFor="mfaCode" className="form-label">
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
                style={{ width: "100%", letterSpacing: 6, textAlign: "center", fontSize: "1.1rem" }}
              />
            </div>

            <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: "100%" }}>
              {loading ? "Doğrulanıyor..." : "Doğrula ve Devam Et"}
            </button>
          </form>
        )}

        <p style={{ marginTop: "1.35rem", marginBottom: 0, fontSize: "0.9rem", textAlign: "center", color: "var(--text-muted)" }}>
          Hesabınız yok mu? <Link href="/kayit">Üye Ol</Link>
        </p>
      </div>
    </main>
  );
}

