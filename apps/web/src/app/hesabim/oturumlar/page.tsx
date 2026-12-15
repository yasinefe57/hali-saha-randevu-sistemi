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
    <main style={{ maxWidth: 680, margin: "2rem auto", padding: "1.5rem", fontFamily: "sans-serif" }}>
      <h1>Güvenlik ve Aktif Cihaz Oturumları</h1>

      {error && (
        <p role="alert" style={{ color: "#991b1b" }}>
          {error} <Link href="/giris">Giriş Yap</Link>
        </p>
      )}
      {info && (
        <p role="status" style={{ color: "#166534" }}>
          {info}
        </p>
      )}

      <section style={{ marginTop: "1.5rem" }}>
        <h2>Aktif Cihazlar</h2>
        <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: "0.75rem" }}>
          {sessions.map((s) => (
            <li
              key={s.id}
              style={{
                border: "1px solid #d1d5db",
                borderRadius: 6,
                padding: "0.75rem",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <strong>{s.deviceName ?? "Bilinmeyen Cihaz"}</strong>{" "}
                {s.isCurrent && <span>(Bu cihaz)</span>}
                <div style={{ fontSize: "0.85rem", color: "#4b5563" }}>
                  IP: {s.ipAddress ?? "-"} | Son Aktiflik:{" "}
                  {new Date(s.lastActiveAt).toLocaleString("tr-TR")}
                </div>
              </div>
              {!s.isCurrent && (
                <button
                  type="button"
                  onClick={() => void revokeSession(s.id)}
                  style={{ padding: "0.4rem 0.75rem", cursor: "pointer" }}
                >
                  Oturumu Kapat
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section style={{ marginTop: "2rem", borderTop: "1px solid #e5e7eb", paddingTop: "1.5rem" }}>
        <h2>İki Aşamalı Doğrulama (MFA / TOTP)</h2>
        {!mfaSetupUri ? (
          <button
            type="button"
            onClick={() => void startMfaSetup()}
            style={{ padding: "0.5rem 1rem", cursor: "pointer" }}
          >
            MFA Kurulumunu Başlat
          </button>
        ) : (
          <div style={{ display: "grid", gap: "0.75rem" }}>
            <p>
              Kurulum Anahtarı: <code>{mfaSecret}</code>
            </p>
            <p style={{ fontSize: "0.85rem", wordBreak: "break-all" }}>
              URI: <code>{mfaSetupUri}</code>
            </p>
            <div>
              <input
                type="text"
                placeholder="6 haneli kod"
                maxLength={6}
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                style={{ padding: "0.5rem", marginRight: "0.5rem" }}
              />
              <button
                type="button"
                onClick={() => void confirmMfaEnable()}
                style={{ padding: "0.5rem 1rem", cursor: "pointer" }}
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

