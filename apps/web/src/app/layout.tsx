import type { Metadata, Viewport } from "next";
import { AppProviders } from "@/components/providers";
import { BottomNav, Footer, Navbar } from "@/components/layout";
import "./globals.css";

export const metadata: Metadata = {
  title: "SahaSenin — Halı Saha Randevu & Maç Platformu",
  description:
    "Stadyum Gecesi deneyimiyle halı saha rezervasyonu, son dakika fırsatları, kadro kurucu, Alman usulü ödeme ve tesis yönetimi.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b1120" },
    { media: "(prefers-color-scheme: light)", color: "#f1f5f9" },
  ],
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("sahasenin_theme");var m=t==="light"?"light":"dark";document.documentElement.setAttribute("data-theme",m);document.documentElement.style.colorScheme=m;}catch(e){document.documentElement.setAttribute("data-theme","dark");}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="tr" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <AppProviders>
          <a href="#main-content" className="skip-link">
            Ana içeriğe atla
          </a>
          <Navbar />
          <div id="main-content" tabIndex={-1}>
            {children}
          </div>
          <Footer />
          <BottomNav />
        </AppProviders>
      </body>
    </html>
  );
}
