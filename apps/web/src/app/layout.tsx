import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Halı Saha Randevu Platformu",
  description: "Çok işletmeli halı saha rezervasyon ve yönetim platformu",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#15803D",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="tr">
      <body>
        <a href="#main-content" className="skip-link">
          Ana içeriğe atla
        </a>
        <header className="site-header">
          <div className="site-header-inner">
            <Link href="/" className="site-brand">
              Halı Saha Randevu
            </Link>
            <nav className="site-nav" aria-label="Ana menü">
              <Link href="/sahalar">Sahalar</Link>
              <Link href="/rezervasyonlarim">Rezervasyonlarım</Link>
              <Link href="/odemelerim">Ödemelerim</Link>
              <Link href="/destek">Destek & SSS</Link>
              <Link href="/giris">Giriş</Link>
            </nav>
          </div>
        </header>
        <div id="main-content" tabIndex={-1}>
          {children}
        </div>
        <footer className="site-footer">
          <div className="site-footer-inner">
            <span>© 2026 Halı Saha Randevu Platformu</span>
            <span>
              <Link href="/destek">Yardım, İletişim ve Geri Bildirim</Link>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
