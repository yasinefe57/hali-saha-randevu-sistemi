"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface AuthMeResponse {
  data?: {
    systemRole?: string;
    memberships?: Array<{
      tenantId: string;
      role: "OWNER" | "STAFF";
      isActive: boolean;
      tenantIsActive?: boolean;
    }>;
  };
}

export default function BusinessLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notBusinessAccount, setNotBusinessAccount] = useState(false);
  const [loading, setLoading] = useState(false);

  async function routeAfterAuth() {
    window.dispatchEvent(new Event("auth-changed"));
    const meRes = await fetch("/api/auth/me", {
      credentials: "same-origin",
      cache: "no-store",
    });

    if (!meRes.ok) {
      setErrorMessage("Oturum bilgisi doğrulanamadı. Lütfen tekrar deneyin.");
      return;
    }

    const meJson = (await meRes.json()) as AuthMeResponse;
    const activeMemberships = (meJson.data?.memberships ?? []).filter((m) => m.isActive);

    if (activeMemberships.length > 0) {
      setStatusMessage("İşletme girişi başarılı! İşletme Paneline yönlendiriliyorsunuz...");
      router.push("/yonetim/isletme");
      router.refresh();
      return;
    }

    if (meJson.data?.systemRole === "PLATFORM_ADMIN") {
      setStatusMessage("Platform Yöneticisi girişi başarılı! Yönetim Paneline yönlendiriliyorsunuz...");
      router.push("/yonetim/platform");
      router.refresh();
      return;
    }

    setNotBusinessAccount(true);
    setErrorMessage(
      "Bu hesap müşteri (oyuncu) hesabıdır ve tanımlı bir işletme yetkisi bulunmuyor. İşletme sahibiyseniz yeni işletme hesabı oluşturabilirsiniz."
    );
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);
    setStatusMessage(null);
    setNotBusinessAccount(false);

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
        setErrorMessage(payload.error?.message ?? "İşletme girişi yapılamadı.");
        return;
      }

      if (payload.data?.status === "MFA_REQUIRED" && payload.data.challengeToken) {
        setChallengeToken(payload.data.challengeToken);
        setStatusMessage("İki aşamalı doğrulama (MFA) kodunuzu giriniz.");
        return;
      }

      await routeAfterAuth();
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

      await routeAfterAuth();
    } catch {
      setErrorMessage("Sunucuya bağlanırken bir hata oluştu.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-wrapper">
      <div className="glass-card">
        <div className="section-eyebrow">İşletme &amp; Yönetici Portalı</div>
        <h1 style={{ margin: "0 0 0.4rem", fontSize: "1.65rem" }}>İşletme Girişi</h1>
        <p style={{ margin: "0 0 1.5rem", fontSize: "0.92rem", color: "var(--text-muted)" }}>
          Halı saha takviminizi, rezervasyon onaylarını, kapora ödemelerini ve saha fiyatlarını yönetmek için işletme hesabınızla oturum açın.
        </p>

        {errorMessage && (
          <div role="alert" className="alert-error">
            <div>{errorMessage}</div>
            {!notBusinessAccount && (
              <div style={{ marginTop: "0.65rem" }}>
                <Link
                  href={email.trim() ? `/sifremi-unuttum?email=${encodeURIComponent(email.trim())}` : "/sifremi-unuttum"}
                  className="btn btn-secondary btn-sm"
                >
                  Şifremi Unuttum — Parolamı Sıfırla
                </Link>
              </div>
            )}
            {notBusinessAccount && (
              <div style={{ marginTop: "0.75rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <Link href="/isletme/kayit" className="btn btn-primary btn-sm">
                  Yeni İşletme Hesabı Oluştur
                </Link>
                <Link href="/sahalar" className="btn btn-secondary btn-sm">
                  Müşteri Olarak Devam Et
                </Link>
              </div>
            )}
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
              <label htmlFor="biz-email" className="form-label">
                İşletme / Yönetici E-posta Adresi
              </label>
              <input
                id="biz-email"
                type="email"
                required
                autoComplete="email"
                placeholder="yonetici@tesisiniz.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="biz-password" className="form-label">
                Parola
              </label>
              <input
                id="biz-password"
                type="password"
                required
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ width: "100%" }}
              />
              <div style={{ marginTop: "0.4rem", display: "flex", justifyContent: "flex-end" }}>
                <Link href="/sifremi-unuttum" className="btn btn-secondary btn-sm">
                  Şifremi Unuttum
                </Link>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary"
              style={{ width: "100%", marginTop: "0.25rem" }}
            >
              {loading ? "Kontrol ediliyor..." : "İşletme Paneline Giriş Yap"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleMfaSubmit} className="form-stack">
            <div className="form-field">
              <label htmlFor="biz-mfaCode" className="form-label">
                6 Haneli Authenticator Kodu
              </label>
              <input
                id="biz-mfaCode"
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
              {loading ? "Doğrulanıyor..." : "Doğrula ve İşletme Paneline Git"}
            </button>
          </form>
        )}

        <p style={{ marginTop: "1.25rem", marginBottom: 0, fontSize: "0.9rem", textAlign: "center", color: "var(--text-muted)" }}>
          Henüz işletme hesabınız yok mu?{" "}
          <Link href="/isletme/kayit">Yeni İşletme Hesabı Oluştur</Link>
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
          <span>Saha kiralamak isteyen bir oyuncu musunuz? </span>
          <Link href="/giris">Müşteri Girişine Git</Link>
        </div>
      </div>
    </main>
  );
}
