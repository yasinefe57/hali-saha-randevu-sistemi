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
    <main className="mx-auto max-w-6xl space-y-8 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-2xl font-bold">Platform Yönetimi</h1>
          <p className="text-sm text-slate-600">
            İşletme oluşturma/askıya alma, kullanıcı yönetimi, platform ayarları ve sistem sağlığı
          </p>
        </div>
        <div className="flex gap-3 text-sm">
          <Link href="/yonetim/isletme" className="rounded border px-3 py-1.5 hover:bg-slate-50">
            İşletme Paneli
          </Link>
          <Link href="/" className="rounded border px-3 py-1.5 hover:bg-slate-50">
            Ana Sayfa
          </Link>
        </div>
      </header>

      {error && (
        <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-700">
          {message}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Yükleniyor...</p>
      ) : (
        <>
          {metrics && (
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded border p-4">
                <h2 className="text-xs font-semibold uppercase text-slate-500">İşletmeler</h2>
                <p className="mt-1 text-2xl font-bold">{metrics.tenants.total}</p>
                <p className="text-xs text-slate-600">
                  Aktif: {metrics.tenants.active} · Askıda: {metrics.tenants.suspended}
                </p>
              </div>
              <div className="rounded border p-4">
                <h2 className="text-xs font-semibold uppercase text-slate-500">Kullanıcılar</h2>
                <p className="mt-1 text-2xl font-bold">{metrics.users.total}</p>
                <p className="text-xs text-slate-600">
                  Aktif: {metrics.users.active} · Platform Admin: {metrics.users.platformAdmins}
                </p>
              </div>
              <div className="rounded border p-4">
                <h2 className="text-xs font-semibold uppercase text-slate-500">Sistem Sağlığı</h2>
                <p className="mt-1 text-2xl font-bold">{metrics.health.status.toUpperCase()}</p>
                <p className="text-xs text-slate-600">Uptime: {metrics.health.uptimeSeconds}s</p>
              </div>
            </section>
          )}

          <section className="rounded border p-4 space-y-4">
            <h2 className="text-lg font-semibold">Yeni İşletme Oluştur</h2>
            <form onSubmit={handleCreateTenant} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <input
                type="text"
                placeholder="İşletme Adı"
                value={newTenantName}
                onChange={(e) => setNewTenantName(e.target.value)}
                className="rounded border px-3 py-2 text-sm"
                required
              />
              <input
                type="text"
                placeholder="slug (ör: yildiz-halisaha)"
                value={newTenantSlug}
                onChange={(e) => setNewTenantSlug(e.target.value)}
                className="rounded border px-3 py-2 text-sm"
                required
              />
              <input
                type="text"
                placeholder="İşlem Gerekçesi"
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                className="rounded border px-3 py-2 text-sm"
                required
              />
              <button
                type="submit"
                className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                Oluştur
              </button>
            </form>
          </section>

          <section className="rounded border p-4 space-y-3">
            <h2 className="text-lg font-semibold">İşletmeler</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2">Ad</th>
                    <th className="py-2">Slug</th>
                    <th className="py-2">Durum</th>
                    <th className="py-2 text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {tenants.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2 font-medium">{t.name}</td>
                      <td className="py-2 text-slate-600">{t.slug}</td>
                      <td className="py-2">
                        <span
                          className={`rounded px-2 py-0.5 text-xs ${
                            t.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {t.isActive ? "Aktif" : "Askıda"}
                        </span>
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void toggleTenantStatus(t)}
                          className="rounded border px-3 py-1 text-xs hover:bg-slate-50"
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

          <section className="rounded border p-4 space-y-3">
            <h2 className="text-lg font-semibold">Kullanıcılar</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2">Ad Soyad</th>
                    <th className="py-2">E-posta</th>
                    <th className="py-2">Sistem Rolü</th>
                    <th className="py-2">Durum</th>
                    <th className="py-2 text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2 font-medium">{u.fullName}</td>
                      <td className="py-2 text-slate-600">{u.email}</td>
                      <td className="py-2">{u.systemRole}</td>
                      <td className="py-2">{u.isActive ? "Aktif" : "Pasif"}</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void toggleUserActive(u)}
                          className="rounded border px-3 py-1 text-xs hover:bg-slate-50"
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
            <section className="rounded border p-4 space-y-4">
              <h2 className="text-lg font-semibold">Platform Ayarları</h2>
              <form onSubmit={handleSaveSettings} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={settings.maintenanceMode}
                    onChange={(e) =>
                      setSettings({ ...settings, maintenanceMode: e.target.checked })
                    }
                  />
                  Bakım Modu
                </label>
                <label className="flex items-center gap-2 text-sm">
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
                <label className="text-sm">
                  Varsayılan Kapora (%)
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
                    className="mt-1 w-full rounded border px-3 py-1.5"
                  />
                </label>
                <label className="text-sm">
                  Varsayılan Ön Tutma Süresi (dk)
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
                    className="mt-1 w-full rounded border px-3 py-1.5"
                  />
                </label>
                <label className="text-sm sm:col-span-2">
                  Destek E-postası
                  <input
                    type="email"
                    value={settings.platformSupportEmail}
                    onChange={(e) =>
                      setSettings({ ...settings, platformSupportEmail: e.target.value })
                    }
                    className="mt-1 w-full rounded border px-3 py-1.5"
                  />
                </label>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                  >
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
