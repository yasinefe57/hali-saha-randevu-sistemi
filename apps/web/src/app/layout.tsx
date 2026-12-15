import type { Metadata, Viewport } from "next";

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
      <body>{children}</body>
    </html>
  );
}

