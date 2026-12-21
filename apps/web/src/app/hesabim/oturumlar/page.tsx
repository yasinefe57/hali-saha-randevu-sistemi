"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface SessionItem {
  id: string;
  deviceName: string | null;
  ipAddress: string | null;
  lastActiveAt: string;
  isCurrent: boolean;
}

export default function SessionsSecurityPage() {
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [mfaSetupUri, setMfaSetupUri] = useState<string | null>(null);
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [info, setInfo] = useState<string | null>(null);

  async function loadSessions() {
    const res = await fetch("/api/auth/sessions");
    if (!res.ok) {
      setError("Oturum bilgilerini görüntülemek için giriş yapmalısınız.");
      return;
    }
    const payload = (await res.json()) as { data?: { sessions?: SessionItem[] } };
    setSessions(payload.data?.sessions ?? []);
  }

  useEffect(() => {
    void loadSessions();
  }, []);

  async function revokeSession(sessionId: string) {
    const res = await fetch(`/api/auth/sessions?sessionId=${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setInfo("Oturum sonlandırıldı.");
      await loadSessions();
    }
  }

  async function startMfaSetup() {
    const res = await fetch("/api/auth/mfa/setup", { method: "POST" });
    const payload = (await res.json()) as {
      data?: { secret?: string; otpauthUri?: string };
      error?: { message?: string };
    };
    if (!res.ok) {
      setError(payload.error?.message ?? "MFA kurulumu başlatılamadı.");
      return;
    }
    setMfaSecret(payload.data?.secret ?? null);
    setMfaSetupUri(payload.data?.otpauthUri ?? null);
  }

  async function confirmMfaEnable() {
    const res = await fetch("/api/auth/mfa/enable", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: mfaCode }),
    });
    const payload = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(payload.error?.message ?? "MFA etkinleştirilemedi.");
      return;
    }
    setInfo("İki aşamalı doğrulama (MFA) etkinleştirildi!");
    setMfaSetupUri(null);
    setMfaSecret(null);
    setMfaCode("");
  }

  return (
    <main className="page-shell" style={{ maxWidth: 740 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "1rem",
          marginBottom: "1.25rem",
        }}
      >
        <div>
          <div className="section-eyebrow">Hesap Güvenliği</div>
          <h1 style={{ margin: "0 0 0.35rem", fontSize: "1.85rem" }}>
            Güvenlik ve Aktif Cihaz Oturumları
          </h1>
          <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.94rem" }}>
            Hesabınıza bağlı cihazları yönetin ve iki aşamalı doğrulamayı (TOTP) etkinleştirin.
          </p>
        </div>
        <Link href="/profil" className="btn btn-secondary">
          Oyuncu Profilim
        </Link>
      </div>

      {error && (
        <div role="alert" className="alert-error">
          {error}{" "}
          <Link href="/giris" style={{ fontWeight: 700, marginLeft: "0.35rem", textDecoration: "underline" }}>
            Giriş Yap →
          </Link>
        </div>
      )}
      {info && (
        <div role="status" className="alert-success">
          {info}
        </div>
      )}

      <section className="glass-card" style={{ padding: "1.4rem", marginBottom: "1.25rem" }}>
        <h2 style={{ margin: "0 0 1rem", fontSize: "1.15rem" }}>Aktif Cihazlar</h2>
        {sessions.length === 0 ? (
          <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.92rem" }}>
            Aktif oturum bulunamadı.
          </p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.75rem" }}>
            {sessions.map((s) => (
              <li
                key={s.id}
                style={{
                  border: "1px solid var(--border)",
                  background: "var(--bg-elevated)",
                  borderRadius: "var(--radius-md)",
                  padding: "0.9rem 1rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "0.75rem",
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    <strong style={{ color: "var(--text-strong)" }}>
                      {s.deviceName ?? "Bilinmeyen Cihaz"}
                    </strong>
                    {s.isCurrent && <span className="ui-badge ui-badge-emerald">Bu Cihaz</span>}
                  </div>
                  <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>
                    IP: <span className="font-mono">{s.ipAddress ?? "-"}</span> • Son Aktiflik:{" "}
                    <span className="tabular-nums">
                      {new Date(s.lastActiveAt).toLocaleString("tr-TR")}
                    </span>
                  </div>
                </div>
                {!s.isCurrent && (
                  <button
                    type="button"
                    onClick={() => void revokeSession(s.id)}
                    className="btn btn-danger"
                  >
                    Oturumu Kapat
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="glass-card" style={{ padding: "1.4rem" }}>
        <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.15rem" }}>
          İki Aşamalı Doğrulama (MFA / TOTP)
        </h2>
        <p style={{ margin: "0 0 1rem", color: "var(--text-muted)", fontSize: "0.9rem" }}>
          Google Authenticator veya benzeri bir TOTP uygulamasıyla hesabınızı ek koruma altına alın.
        </p>
        {!mfaSetupUri ? (
          <button
            type="button"
            onClick={() => void startMfaSetup()}
            className="btn btn-primary"
          >
            MFA Kurulumunu Başlat
          </button>
        ) : (
          <div className="form-stack">
            <div
              style={{
                padding: "0.85rem 1rem",
                borderRadius: "var(--radius-sm)",
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-subtle)",
                fontSize: "0.88rem",
              }}
            >
              <div style={{ marginBottom: "0.4rem" }}>
                Kurulum Anahtarı: <code className="font-mono" style={{ color: "var(--primary-bright)" }}>{mfaSecret}</code>
              </div>
              <div style={{ wordBreak: "break-all", color: "var(--text-muted)" }}>
                URI: <code className="font-mono">{mfaSetupUri}</code>
              </div>
            </div>
            <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="text"
                inputMode="numeric"
                placeholder="6 haneli kod"
                maxLength={6}
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                style={{ maxWidth: 180, textAlign: "center", letterSpacing: 4 }}
              />
              <button
                type="button"
                onClick={() => void confirmMfaEnable()}
                className="btn btn-primary"
              >
                Etkinleştir
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

