"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";

interface PlatformMetrics {
  tenants: { total: number; active: number; suspended: number };
  users: { total: number; active: number; platformAdmins: number };
  health: { status: string; uptimeSeconds: number; timestamp: string };
}

interface PlatformTenant {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
}

interface PlatformUser {
  id: string;
  email: string;
  fullName: string;
  systemRole: "USER" | "PLATFORM_ADMIN";
  isActive: boolean;
  isEmailVerified: boolean;
  mfaEnabled: boolean;
  createdAt: string;
}

interface PlatformSettings {
  maintenanceMode: boolean;
  allowNewTenantRegistrations: boolean;
  defaultDepositPercentage: number;
  defaultHoldMinutes: number;
  platformSupportEmail: string;
  updatedAt: string;
}

export default function PlatformAdminPage() {
  const [metrics, setMetrics] = useState<PlatformMetrics | null>(null);
  const [tenants, setTenants] = useState<PlatformTenant[]>([]);
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [newTenantName, setNewTenantName] = useState("");
  const [newTenantSlug, setNewTenantSlug] = useState("");
  const [actionReason, setActionReason] = useState("Platform yönetimi işlemi");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, tRes, uRes, sRes] = await Promise.all([
        fetch("/api/platform/metrics"),
        fetch("/api/platform/tenants"),
        fetch("/api/platform/users"),
        fetch("/api/platform/settings"),
      ]);

      if (!mRes.ok || !tRes.ok || !uRes.ok || !sRes.ok) {
        const failed = [mRes, tRes, uRes, sRes].find((r) => !r.ok);
        const body = failed ? ((await failed.json()) as { error?: { message?: string } }) : null;
        throw new Error(body?.error?.message ?? "Platform verileri yüklenemedi (yetki gerekli).");
      }

      const [mJson, tJson, uJson, sJson] = await Promise.all([
        mRes.json() as Promise<{ data: { metrics: PlatformMetrics } }>,
        tRes.json() as Promise<{ data: { tenants: PlatformTenant[] } }>,
        uRes.json() as Promise<{ data: { users: PlatformUser[] } }>,
        sRes.json() as Promise<{ data: { settings: PlatformSettings } }>,
      ]);

      setMetrics(mJson.data.metrics);
      setTenants(tJson.data.tenants);
      setUsers(uJson.data.users);
      setSettings(sJson.data.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bilinmeyen hata");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateTenant(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    const res = await fetch("/api/platform/tenants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newTenantName,
        slug: newTenantSlug,
        reason: actionReason,
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "İşletme oluşturulamadı.");
      return;
    }
    setNewTenantName("");
    setNewTenantSlug("");
    setMessage("Yeni işletme oluşturuldu.");
    await loadAll();
  }

  async function toggleTenantStatus(tenant: PlatformTenant) {
    setMessage(null);
    setError(null);
    const res = await fetch(`/api/platform/tenants/${tenant.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        isActive: !tenant.isActive,
        reason: actionReason || "Durum değişikliği",
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "İşletme durumu güncellenemedi.");
      return;
    }
    setMessage(`${tenant.name} ${!tenant.isActive ? "aktifleştirildi" : "askıya alındı"}.`);
    await loadAll();
  }

  async function toggleUserActive(user: PlatformUser) {
    setMessage(null);
    setError(null);
    const res = await fetch(`/api/platform/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        isActive: !user.isActive,
        reason: actionReason || "Kullanıcı durumu değişikliği",
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Kullanıcı güncellenemedi.");
      return;
    }
    setMessage(`${user.email} durumu güncellendi.`);
    await loadAll();
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setMessage(null);
    setError(null);
    const res = await fetch("/api/platform/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        maintenanceMode: settings.maintenanceMode,
        allowNewTenantRegistrations: settings.allowNewTenantRegistrations,
        defaultDepositPercentage: settings.defaultDepositPercentage,
        defaultHoldMinutes: settings.defaultHoldMinutes,
        platformSupportEmail: settings.platformSupportEmail,
        reason: actionReason,
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Platform ayarları kaydedilemedi.");
      return;
    }
    setMessage("Platform ayarları güncellendi.");
    await loadAll();
  }

  return (
    <main className="page-shell" style={{ maxWidth: 1120, display: "grid", gap: "1.5rem" }}>
      <header
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: "1rem",
          paddingBottom: "1rem",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <div>
          <div className="section-eyebrow">Süper Yönetici</div>
          <h1 style={{ margin: "0 0 0.35rem", fontSize: "1.9rem" }}>Platform Yönetimi</h1>
          <p style={{ margin: 0, fontSize: "0.94rem", color: "var(--text-muted)" }}>
            İşletme oluşturma/askıya alma, kullanıcı yönetimi, platform ayarları ve sistem sağlığı
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <Link href="/yonetim/isletme" className="btn btn-secondary">
            İşletme Paneli
          </Link>
          <Link href="/" className="btn btn-secondary">
            Ana Sayfa
          </Link>
        </div>
      </header>

      {error && (
        <div role="alert" className="alert-error" style={{ marginBottom: 0 }}>
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="alert-success" style={{ marginBottom: 0 }}>
          {message}
        </div>
      )}

      {loading ? (
        <div className="glass-card" style={{ padding: "1.5rem", color: "var(--text-muted)" }}>
          Yükleniyor...
        </div>
      ) : (
        <>
          {metrics && (
            <section className="stats-grid" style={{ margin: 0 }}>
              <div className="glass-card" style={{ padding: "1.2rem" }}>
                <h2 style={{ margin: 0, fontSize: "0.78rem", textTransform: "uppercase", color: "var(--text-muted)" }}>
                  İşletmeler
                </h2>
                <p className="tabular-nums" style={{ margin: "0.35rem 0 0.25rem", fontSize: "1.75rem", fontWeight: 800, color: "var(--text-strong)" }}>
                  {metrics.tenants.total}
                </p>
                <p className="tabular-nums" style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                  Aktif: {metrics.tenants.active} · Askıda: {metrics.tenants.suspended}
                </p>
              </div>
              <div className="glass-card" style={{ padding: "1.2rem" }}>
                <h2 style={{ margin: 0, fontSize: "0.78rem", textTransform: "uppercase", color: "var(--text-muted)" }}>
                  Kullanıcılar
                </h2>
                <p className="tabular-nums" style={{ margin: "0.35rem 0 0.25rem", fontSize: "1.75rem", fontWeight: 800, color: "var(--text-strong)" }}>
                  {metrics.users.total}
                </p>
                <p className="tabular-nums" style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                  Aktif: {metrics.users.active} · Platform Admin: {metrics.users.platformAdmins}
                </p>
              </div>
              <div className="glass-card" style={{ padding: "1.2rem" }}>
                <h2 style={{ margin: 0, fontSize: "0.78rem", textTransform: "uppercase", color: "var(--text-muted)" }}>
                  Sistem Sağlığı
                </h2>
                <p style={{ margin: "0.35rem 0 0.25rem", fontSize: "1.75rem", fontWeight: 800, color: "var(--primary-bright)" }}>
                  {metrics.health.status.toUpperCase()}
                </p>
                <p className="tabular-nums" style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                  Uptime: {metrics.health.uptimeSeconds}s
                </p>
              </div>
            </section>
          )}

          <section className="glass-card" style={{ padding: "1.35rem" }}>
            <h2 style={{ margin: "0 0 1rem", fontSize: "1.15rem" }}>Yeni İşletme Oluştur</h2>
            <form
              onSubmit={handleCreateTenant}
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                gap: "0.75rem",
                alignItems: "center",
              }}
            >
              <input
                type="text"
                placeholder="İşletme Adı"
                value={newTenantName}
                onChange={(e) => setNewTenantName(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="slug (ör: yildiz-halisaha)"
                value={newTenantSlug}
                onChange={(e) => setNewTenantSlug(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="İşlem Gerekçesi"
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                required
              />
              <button type="submit" className="btn btn-primary">
                Oluştur
              </button>
            </form>
          </section>

          <section className="glass-card" style={{ padding: "1.35rem" }}>
            <h2 style={{ margin: "0 0 1rem", fontSize: "1.15rem" }}>İşletmeler</h2>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "0.9rem" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--border)", color: "var(--text-muted)", fontSize: "0.78rem", textTransform: "uppercase" }}>
                    <th style={{ padding: "0.6rem 0.5rem" }}>Ad</th>
                    <th style={{ padding: "0.6rem 0.5rem" }}>Slug</th>
                    <th style={{ padding: "0.6rem 0.5rem" }}>Durum</th>
                    <th style={{ padding: "0.6rem 0.5rem", textAlign: "right" }}>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {tenants.map((t) => (
                    <tr key={t.id} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                      <td style={{ padding: "0.65rem 0.5rem", fontWeight: 600, color: "var(--text-strong)" }}>
                        {t.name}
                      </td>
                      <td className="font-mono" style={{ padding: "0.65rem 0.5rem", color: "var(--text-secondary)", fontSize: "0.84rem" }}>
                        {t.slug}
                      </td>
                      <td style={{ padding: "0.65rem 0.5rem" }}>
                        <span className={`ui-badge ${t.isActive ? "ui-badge-emerald" : "ui-badge-amber"}`}>
                          {t.isActive ? "Aktif" : "Askıda"}
                        </span>
                      </td>
                      <td style={{ padding: "0.65rem 0.5rem", textAlign: "right" }}>
                        <button
                          type="button"
                          onClick={() => void toggleTenantStatus(t)}
                          className="btn btn-secondary"
                          style={{ padding: "0.35rem 0.75rem", fontSize: "0.8rem" }}
                        >
                          {t.isActive ? "Askıya Al" : "Aktifleştir"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="glass-card" style={{ padding: "1.35rem" }}>
            <h2 style={{ margin: "0 0 1rem", fontSize: "1.15rem" }}>Kullanıcılar</h2>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "0.9rem" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--border)", color: "var(--text-muted)", fontSize: "0.78rem", textTransform: "uppercase" }}>
                    <th style={{ padding: "0.6rem 0.5rem" }}>Ad Soyad</th>
                    <th style={{ padding: "0.6rem 0.5rem" }}>E-posta</th>
                    <th style={{ padding: "0.6rem 0.5rem" }}>Sistem Rolü</th>
                    <th style={{ padding: "0.6rem 0.5rem" }}>Durum</th>
                    <th style={{ padding: "0.6rem 0.5rem", textAlign: "right" }}>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                      <td style={{ padding: "0.65rem 0.5rem", fontWeight: 600, color: "var(--text-strong)" }}>
                        {u.fullName}
                      </td>
                      <td style={{ padding: "0.65rem 0.5rem", color: "var(--text-secondary)" }}>
                        {u.email}
                      </td>
                      <td className="font-mono" style={{ padding: "0.65rem 0.5rem", fontSize: "0.82rem" }}>
                        {u.systemRole}
                      </td>
                      <td style={{ padding: "0.65rem 0.5rem" }}>
                        <span className={`ui-badge ${u.isActive ? "ui-badge-emerald" : "ui-badge-neutral"}`}>
                          {u.isActive ? "Aktif" : "Pasif"}
                        </span>
                      </td>
                      <td style={{ padding: "0.65rem 0.5rem", textAlign: "right" }}>
                        <button
                          type="button"
                          onClick={() => void toggleUserActive(u)}
                          className="btn btn-secondary"
                          style={{ padding: "0.35rem 0.75rem", fontSize: "0.8rem" }}
                        >
                          {u.isActive ? "Pasifleştir" : "Aktifleştir"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {settings && (
            <section className="glass-card" style={{ padding: "1.35rem" }}>
              <h2 style={{ margin: "0 0 1rem", fontSize: "1.15rem" }}>Platform Ayarları</h2>
              <form
                onSubmit={handleSaveSettings}
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                  gap: "1rem",
                }}
              >
                <label style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontSize: "0.9rem", color: "var(--text-secondary)" }}>
                  <input
                    type="checkbox"
                    checked={settings.maintenanceMode}
                    onChange={(e) =>
                      setSettings({ ...settings, maintenanceMode: e.target.checked })
                    }
                  />
                  Bakım Modu
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontSize: "0.9rem", color: "var(--text-secondary)" }}>
                  <input
                    type="checkbox"
                    checked={settings.allowNewTenantRegistrations}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        allowNewTenantRegistrations: e.target.checked,
                      })
                    }
                  />
                  Yeni İşletme Kayıtlarına İzin Ver
                </label>
                <label className="form-field">
                  <span className="form-label">Varsayılan Kapora (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={settings.defaultDepositPercentage}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        defaultDepositPercentage: Number(e.target.value),
                      })
                    }
                  />
                </label>
                <label className="form-field">
                  <span className="form-label">Varsayılan Ön Tutma Süresi (dk)</span>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={settings.defaultHoldMinutes}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        defaultHoldMinutes: Number(e.target.value),
                      })
                    }
                  />
                </label>
                <label className="form-field" style={{ gridColumn: "1 / -1" }}>
                  <span className="form-label">Destek E-postası</span>
                  <input
                    type="email"
                    value={settings.platformSupportEmail}
                    onChange={(e) =>
                      setSettings({ ...settings, platformSupportEmail: e.target.value })
                    }
                  />
                </label>
                <div style={{ gridColumn: "1 / -1" }}>
                  <button type="submit" className="btn btn-primary">
                    Ayarları Kaydet
                  </button>
                </div>
              </form>
            </section>
          )}
        </>
      )}
    </main>
  );
}
