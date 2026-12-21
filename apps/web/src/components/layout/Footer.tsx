import React from "react";
import Link from "next/link";

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="footer-brand">
          <strong>SahaSenin · Halı Saha Randevu Platformu</strong>
          <span>© 2026 SahaSenin. Tüm hakları saklıdır. · Stadyum Gecesi 12:00 – 05:00</span>
        </div>
        <div className="footer-links">
          <Link href="/sahalar">Sahalar</Link>
          <Link href="/adam-lazim">Adam Lazım</Link>
          <Link href="/kadro">Kadro Kurucu</Link>
          <Link href="/odemelerim">Ödemelerim</Link>
          <Link href="/yonetim/isletme">İşletme Paneli</Link>
          <Link href="/yonetim/platform">Platform Yönetimi</Link>
          <Link href="/hesabim/oturumlar">Güvenlik</Link>
          <Link href="/destek">Destek & SSS</Link>
          <a href="/api/health">Sistem Durumu</a>
        </div>
      </div>
    </footer>
  );
}
