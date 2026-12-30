"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme, useToast } from "@/components/providers";
import {
  LogoutIcon,
  MoonIcon,
  PitchIcon,
  SunIcon,
} from "@/components/ui";

interface AuthMeUser {
  userId: string;
  email: string;
  fullName: string;
  systemRole: string;
}

const NAV_ITEMS = [
  { href: "/sahalar", label: "Sahalar" },
  { href: "/rezervasyonlarim", label: "Maçlarım" },
  { href: "/adam-lazim", label: "Adam Lazım", badge: "Canlı" },
  { href: "/kadro", label: "Kadro" },
  { href: "/profil", label: "Profil" },
  { href: "/yonetim/isletme", label: "İşletme Paneli" },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  if (!first) return "SS";
  const last = parts[parts.length - 1];
  if (parts.length === 1 || !last) return first.slice(0, 2).toUpperCase();
  return `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase() || "SS";
}

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, mounted, toggleTheme } = useTheme();
  const toast = useToast();
  const [user, setUser] = useState<AuthMeUser | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadSession() {
      try {
        const res = await fetch("/api/auth/me", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!active) return;
        if (res.ok) {
          const json = await res.json();
          setUser(json?.data ?? null);
        } else {
          setUser(null);
        }
      } catch {
        if (active) setUser(null);
      }
    }

    void loadSession();

    const handleAuthChanged = () => {
      void loadSession();
    };
    window.addEventListener("auth-changed", handleAuthChanged);

    return () => {
      active = false;
      window.removeEventListener("auth-changed", handleAuthChanged);
    };
  }, []);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const res = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      if (res.ok) {
        setUser(null);
        window.dispatchEvent(new Event("auth-changed"));
        toast.success("Çıkış yapıldı", "Oturumunuz güvenli bir şekilde sonlandırıldı.");
        router.refresh();
      } else {
        toast.error("Çıkış yapılamadı", "Lütfen tekrar deneyin.");
      }
    } catch {
      toast.error("Bağlantı hatası", "Oturum sonlandırılırken bir hata oluştu.");
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="site-brand" aria-label="SahaSenin Ana Sayfa">
          <span className="brand-mark" aria-hidden="true">
            <PitchIcon size={20} />
          </span>
          <span>
            <span className="brand-title-row">
              Saha<span className="brand-accent">Senin</span>
            </span>
            <span className="brand-sub">Stadium Night · 12:00 – 05:00</span>
          </span>
        </Link>

        <nav className="site-nav" aria-label="Ana menü">
          {NAV_ITEMS.map((item) => {
            const isActive =
              pathname === item.href ||
              (item.href !== "/" && pathname.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-link${isActive ? " nav-link-active" : ""}`}
                aria-current={isActive ? "page" : undefined}
              >
                <span>{item.label}</span>
                {item.badge ? <span className="nav-link-badge">{item.badge}</span> : null}
              </Link>
            );
          })}
        </nav>

        <div className="header-actions">
          <button
            type="button"
            className="icon-btn interactive-press"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Aydınlık temaya geç" : "Karanlık temaya geç"}
            title={theme === "dark" ? "Aydınlık Tema" : "Stadyum Gecesi Teması"}
          >
            {mounted && theme === "light" ? <MoonIcon size={17} /> : <SunIcon size={17} />}
          </button>

          {user ? (
            <>
              <Link href="/profil" className="user-pill" title={user.email}>
                <span className="user-avatar" aria-hidden="true">
                  {getInitials(user.fullName || user.email)}
                </span>
                <span className="hide-mobile">
                  {user.fullName ? user.fullName.split(" ")[0] : "Hesabım"}
                </span>
              </Link>
              <button
                type="button"
                className="icon-btn interactive-press"
                onClick={handleLogout}
                disabled={loggingOut}
                aria-label="Çıkış yap"
                title="Çıkış Yap"
              >
                <LogoutIcon size={16} />
              </button>
            </>
          ) : (
            <>
              <Link href="/giris" className="btn btn-ghost btn-sm">
                Giriş Yap
              </Link>
              <Link href="/kayit" className="btn btn-secondary btn-sm hide-mobile">
                Üye Ol
              </Link>
              <Link href="/isletme/giris" className="btn btn-primary btn-sm hide-mobile">
                İşletme Girişi
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
